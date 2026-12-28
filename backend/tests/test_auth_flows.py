"""End-to-end tests for Google-only authentication, refresh rotation, logout blacklist,
and confirmation that retired legacy auth endpoints are gone."""
from __future__ import annotations

import asyncio
from datetime import timedelta
import uuid

import pytest
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.api.v1 import auth as auth_api
from backend.app.core.config import settings
from backend.app.core.redis import set_redis_client
from backend.app.core.security import (
    TokenValidationError,
    create_access_token,
    create_refresh_token,
    decode_access_token,
    decode_refresh_token,
)
from backend.app.models.audit import SecurityAuditLog
from backend.app.models.user import User
from backend.app.services import audit_log
from backend.app.services.auth_state import (
    _sessions_key,
    _token_key,
    is_session_revoked,
    revoke_all_sessions,
)
from backend.app.services.firebase_auth import FirebaseIdentity
from backend.tests.conftest import _CleanupSessionLocal, purge_test_users


class _BrokenRedis:
    async def exists(self, *_args, **_kwargs):
        raise RedisConnectionError("redis down")

    async def set(self, *_args, **_kwargs):
        raise RedisConnectionError("redis down")


async def _make_firebase_user(
    db: AsyncSession,
    *,
    role: str = "user",
    is_verified: bool = True,
    is_deleted: bool = False,
) -> User:
    uid = uuid.uuid4()
    user = User(
        id=uid,
        email=f"authflow-{uid.hex[:8]}@example.com",
        firebase_uid=f"fb-{uid.hex}",
        hashed_password=None,
        full_name="Auth Flow User",
        role=role,
        is_verified=is_verified,
        is_deleted=is_deleted,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


async def _firebase_login(async_client, user: User, monkeypatch):
    async def _fake_verify(_token: str) -> FirebaseIdentity:
        return FirebaseIdentity(
            uid=user.firebase_uid,
            email=user.email,
            full_name=user.full_name,
            email_verified=True,
        )

    monkeypatch.setattr(auth_api, "verify_firebase_id_token", _fake_verify)
    return await async_client.post("/api/v1/auth/firebase", json={"id_token": "valid-token"})


# --- 1. Retired legacy endpoints are gone -------------------------------------------


@pytest.mark.asyncio
async def test_legacy_auth_endpoints_are_removed(async_client):
    assert (await async_client.post("/api/v1/auth/register", json={})).status_code == 404
    assert (await async_client.post("/api/v1/auth/login", json={})).status_code == 404
    assert (await async_client.get("/api/v1/auth/verify-email", params={"token": "x"})).status_code == 404
    assert (await async_client.post("/api/v1/auth/resend-verification", json={})).status_code == 404
    assert (await async_client.post("/api/v1/users", json={})).status_code == 405


# --- 2. Refresh tokens & rotation ---------------------------------------------------


@pytest.mark.asyncio
async def test_firebase_login_returns_access_and_refresh_tokens_with_type_separation(
    async_client, db_session, monkeypatch
):
    user = await _make_firebase_user(db_session)
    try:
        res = await _firebase_login(async_client, user, monkeypatch)
        assert res.status_code == 200
        body = res.json()
        access_tok = body["access_token"]
        refresh_tok = body["refresh_token"]

        assert decode_access_token(access_tok)["user_id"] == user.id
        assert decode_refresh_token(refresh_tok)["user_id"] == user.id

        # Access token cannot be decoded as refresh token and vice versa
        with pytest.raises(TokenValidationError):
            decode_refresh_token(access_tok)
        with pytest.raises(TokenValidationError):
            decode_access_token(refresh_tok)
    finally:
        await purge_test_users(user.id)


@pytest.mark.asyncio
async def test_refresh_rotates_token_and_picks_up_updated_role(
    async_client, db_session, monkeypatch
):
    user = await _make_firebase_user(db_session, role="user")
    try:
        login = await _firebase_login(async_client, user, monkeypatch)
        refresh_1 = login.json()["refresh_token"]

        # Promote user in DB; refresh should re-read role from PostgreSQL
        user.role = "admin"
        await db_session.commit()

        refreshed = await async_client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_1})
        assert refreshed.status_code == 200
        body = refreshed.json()
        assert decode_access_token(body["access_token"])["role"] == "admin"
        assert body["refresh_token"] != refresh_1

        # Consumed refresh token is blacklisted
        reused = await async_client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_1})
        assert reused.status_code == 401
    finally:
        await purge_test_users(user.id)


@pytest.mark.asyncio
async def test_refresh_rejects_bad_expired_and_deleted_users(async_client, db_session):
    user = await _make_firebase_user(db_session, is_deleted=True)
    try:
        assert (await async_client.post("/api/v1/auth/refresh", json={"refresh_token": "garbage"})).status_code == 401
        expired = create_refresh_token(user.id, expires_delta=timedelta(seconds=-5))
        assert (await async_client.post("/api/v1/auth/refresh", json={"refresh_token": expired})).status_code == 401
        deleted_tok = create_refresh_token(user.id)
        assert (await async_client.post("/api/v1/auth/refresh", json={"refresh_token": deleted_tok})).status_code == 401
    finally:
        await purge_test_users(user.id)


# --- 3. Logout & Redis token blacklist ----------------------------------------------


@pytest.mark.asyncio
async def test_logout_revokes_access_and_refresh_tokens_with_matching_ttl(
    async_client, db_session, fake_redis, monkeypatch
):
    user = await _make_firebase_user(db_session)
    try:
        login = await _firebase_login(async_client, user, monkeypatch)
        access_tok = login.json()["access_token"]
        refresh_tok = login.json()["refresh_token"]

        res = await async_client.post(
            "/api/v1/auth/logout",
            headers={"Authorization": f"Bearer {access_tok}"},
            json={"refresh_token": refresh_tok},
        )
        assert res.status_code == 200

        # Both tokens are blacklisted with positive TTL
        assert await fake_redis.ttl(_token_key(access_tok)) > 0
        assert await fake_redis.ttl(_token_key(refresh_tok)) > 0

        # Revoked access token rejected on /users/me; revoked refresh token rejected on /auth/refresh
        assert (
            await async_client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {access_tok}"})
        ).status_code == 401
        assert (
            await async_client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_tok})
        ).status_code == 401
    finally:
        await purge_test_users(user.id)


@pytest.mark.asyncio
async def test_logout_cannot_revoke_another_users_refresh_token(async_client, db_session):
    alice = await _make_firebase_user(db_session)
    bob = await _make_firebase_user(db_session)
    try:
        alice_access = create_access_token(alice.id, role=alice.role)
        bob_refresh = create_refresh_token(bob.id)

        res = await async_client.post(
            "/api/v1/auth/logout",
            headers={"Authorization": f"Bearer {alice_access}"},
            json={"refresh_token": bob_refresh},
        )
        assert res.status_code == 200

        # Bob's refresh token must still work
        bob_res = await async_client.post("/api/v1/auth/refresh", json={"refresh_token": bob_refresh})
        assert bob_res.status_code == 200
    finally:
        await purge_test_users(alice.id, bob.id)


@pytest.mark.asyncio
async def test_logout_requires_authentication(async_client):
    assert (await async_client.post("/api/v1/auth/logout", json={})).status_code == 401


@pytest.mark.asyncio
async def test_protected_routes_fail_closed_503_when_redis_is_down(async_client, db_session):
    user = await _make_firebase_user(db_session)
    token = create_access_token(user.id, role=user.role)
    set_redis_client(_BrokenRedis())
    try:
        res = await async_client.get(
            "/api/v1/users/me",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 503
    finally:
        await purge_test_users(user.id)


# --- 4. Sign out of all devices (FR-118) ------------------------------------------------


class _RedisWithoutWrites:
    """Reads work (nothing revoked), writes fail: the cutoff cannot be stored."""

    async def exists(self, *_args, **_kwargs):
        return 0

    async def get(self, *_args, **_kwargs):
        return None

    async def set(self, *_args, **_kwargs):
        raise RedisConnectionError("redis down")


class _RedisWithoutSessionReads:
    """The blacklist check works, the session cutoff cannot be read."""

    async def exists(self, *_args, **_kwargs):
        return 0

    async def get(self, *_args, **_kwargs):
        raise RedisConnectionError("redis down")


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _clear_audit(*user_ids: uuid.UUID) -> None:
    async with _CleanupSessionLocal() as session:
        for uid in user_ids:
            await session.execute(
                text("DELETE FROM security_audit_log WHERE user_id = :uid"), {"uid": uid}
            )
        await session.commit()


@pytest.mark.asyncio
async def test_logout_all_ends_every_session_of_the_user(async_client, db_session, monkeypatch):
    user = await _make_firebase_user(db_session)
    try:
        laptop = (await _firebase_login(async_client, user, monkeypatch)).json()
        phone = (await _firebase_login(async_client, user, monkeypatch)).json()

        res = await async_client.post("/api/v1/auth/logout-all", headers=_bearer(laptop["access_token"]))
        assert res.status_code == 200
        assert res.json()["message"] == "Signed out of all devices."

        # Every device is signed out, the one that asked included.
        for device in (laptop, phone):
            me = await async_client.get("/api/v1/users/me", headers=_bearer(device["access_token"]))
            assert me.status_code == 401
            refreshed = await async_client.post(
                "/api/v1/auth/refresh", json={"refresh_token": device["refresh_token"]}
            )
            assert refreshed.status_code == 401

        # Signing in again afterwards gives working tokens (iat has whole-second precision).
        await asyncio.sleep(1.1)
        fresh = (await _firebase_login(async_client, user, monkeypatch)).json()
        assert (
            await async_client.get("/api/v1/users/me", headers=_bearer(fresh["access_token"]))
        ).status_code == 200
        assert (
            await async_client.post("/api/v1/auth/refresh", json={"refresh_token": fresh["refresh_token"]})
        ).status_code == 200
    finally:
        await _clear_audit(user.id)
        await purge_test_users(user.id)


@pytest.mark.asyncio
async def test_logout_all_does_not_sign_out_other_users(async_client, db_session):
    alice = await _make_firebase_user(db_session)
    bob = await _make_firebase_user(db_session)
    try:
        alice_access = create_access_token(alice.id, role=alice.role)
        bob_access = create_access_token(bob.id, role=bob.role)
        bob_refresh = create_refresh_token(bob.id)

        res = await async_client.post("/api/v1/auth/logout-all", headers=_bearer(alice_access))
        assert res.status_code == 200

        assert (await async_client.get("/api/v1/users/me", headers=_bearer(bob_access))).status_code == 200
        assert (
            await async_client.post("/api/v1/auth/refresh", json={"refresh_token": bob_refresh})
        ).status_code == 200
    finally:
        await _clear_audit(alice.id, bob.id)
        await purge_test_users(alice.id, bob.id)


@pytest.mark.asyncio
async def test_logout_all_records_an_audit_event(async_client, db_session):
    user = await _make_firebase_user(db_session)
    try:
        token = create_access_token(user.id, role=user.role)
        assert (await async_client.post("/api/v1/auth/logout-all", headers=_bearer(token))).status_code == 200

        async with _CleanupSessionLocal() as session:
            events = (
                await session.execute(
                    select(SecurityAuditLog).where(
                        SecurityAuditLog.user_id == user.id,
                        SecurityAuditLog.event_type == audit_log.AUTH_SIGNED_OUT_EVERYWHERE,
                    )
                )
            ).scalars().all()
        assert len(events) == 1
    finally:
        await _clear_audit(user.id)
        await purge_test_users(user.id)


@pytest.mark.asyncio
async def test_logout_all_requires_authentication(async_client):
    assert (await async_client.post("/api/v1/auth/logout-all")).status_code == 401


@pytest.mark.asyncio
async def test_logout_all_fails_closed_503_when_the_cutoff_cannot_be_stored(async_client, db_session):
    user = await _make_firebase_user(db_session)
    token = create_access_token(user.id, role=user.role)
    set_redis_client(_RedisWithoutWrites())
    try:
        res = await async_client.post("/api/v1/auth/logout-all", headers=_bearer(token))
        assert res.status_code == 503
    finally:
        await purge_test_users(user.id)


@pytest.mark.asyncio
async def test_protected_routes_fail_closed_503_when_the_session_cutoff_cannot_be_read(
    async_client, db_session
):
    user = await _make_firebase_user(db_session)
    token = create_access_token(user.id, role=user.role)
    set_redis_client(_RedisWithoutSessionReads())
    try:
        assert (await async_client.get("/api/v1/users/me", headers=_bearer(token))).status_code == 503
        refresh = create_refresh_token(user.id)
        assert (
            await async_client.post("/api/v1/auth/refresh", json={"refresh_token": refresh})
        ).status_code == 503
    finally:
        await purge_test_users(user.id)


@pytest.mark.asyncio
async def test_session_cutoff_compares_issued_at_and_expires_with_the_longest_token(fake_redis):
    user_id = uuid.uuid4()
    assert await is_session_revoked(user_id, 1) is False  # never signed out everywhere

    cutoff = await revoke_all_sessions(user_id)
    assert await is_session_revoked(user_id, cutoff - 60) is True
    assert await is_session_revoked(user_id, cutoff) is True  # same second: refused (safe side)
    assert await is_session_revoked(user_id, cutoff + 1) is False

    longest = max(settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60, settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400)
    ttl = await fake_redis.ttl(_sessions_key(user_id))
    assert longest < ttl <= longest + 60

    await fake_redis.set(_sessions_key(user_id), "not-a-number")
    assert await is_session_revoked(user_id, cutoff + 1) is True  # unreadable cutoff fails closed
