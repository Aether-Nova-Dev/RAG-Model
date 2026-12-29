"""Redis-backed auth state: JWT token blacklist (FR-003) and "sign out of all devices" (FR-118).

Fails closed. If Redis cannot be reached, callers get `AuthStateUnavailableError`
and must refuse the request (503) instead of skipping the check.
"""
from __future__ import annotations

import hashlib
import time
import uuid

from redis.exceptions import RedisError

from backend.app.core.config import settings
from backend.app.core.redis import get_redis

BLACKLIST_PREFIX = "auth:blacklist:"
# FR-118: per-user cutoff (epoch seconds). Tokens issued at or before it are refused.
SESSIONS_REVOKED_PREFIX = "auth:sessions_revoked_before:"


class AuthStateUnavailableError(RuntimeError):
    """Redis is unreachable, so auth state cannot be checked."""


def _token_key(token: str) -> str:
    # Store a digest, never the token itself.
    return BLACKLIST_PREFIX + hashlib.sha256(token.encode("utf-8")).hexdigest()


async def blacklist_token(token: str, expires_at: int) -> None:
    """Blacklist `token` until its own expiry (`exp`, epoch seconds)."""
    ttl = int(expires_at - time.time())
    if ttl <= 0:
        return  # already expired, nothing to revoke
    try:
        await get_redis().set(_token_key(token), "1", ex=ttl)
    except RedisError as exc:
        raise AuthStateUnavailableError("Token blacklist is unavailable.") from exc


async def is_token_blacklisted(token: str) -> bool:
    try:
        return bool(await get_redis().exists(_token_key(token)))
    except RedisError as exc:
        raise AuthStateUnavailableError("Token blacklist is unavailable.") from exc


def _sessions_key(user_id: uuid.UUID | str) -> str:
    return SESSIONS_REVOKED_PREFIX + str(user_id)


def _longest_token_lifetime_seconds() -> int:
    return max(settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60, settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400)


async def revoke_all_sessions(user_id: uuid.UUID | str) -> int:
    """FR-118: end every session of `user_id` on every device. Returns the cutoff.

    Every access and refresh token issued up to this second is refused from now on. `iat`
    has whole-second precision, so a token issued in this same second is refused too: safe,
    and a new Google sign-in takes longer than that. The key expires once the longest-lived
    token issued before the cutoff would have expired anyway.
    """
    cutoff = int(time.time())
    try:
        await get_redis().set(
            _sessions_key(user_id), str(cutoff), ex=_longest_token_lifetime_seconds() + 60
        )
    except RedisError as exc:
        raise AuthStateUnavailableError("Session revocation is unavailable.") from exc
    return cutoff


async def is_session_revoked(user_id: uuid.UUID | str, issued_at: int) -> bool:
    """True when the user signed out of all devices at or after `issued_at` (the token's `iat`)."""
    try:
        raw = await get_redis().get(_sessions_key(user_id))
    except RedisError as exc:
        raise AuthStateUnavailableError("Session revocation is unavailable.") from exc
    if raw is None:
        return False
    try:
        return int(issued_at) <= int(raw)
    except (TypeError, ValueError):
        return True  # an unreadable cutoff fails closed
