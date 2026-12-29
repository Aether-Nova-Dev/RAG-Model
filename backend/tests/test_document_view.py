"""Document Viewer — GET /api/v1/documents/{id}/content (inline streaming; owner gets the file, others only a public document's safe preview)."""
import io
import os
import uuid
import zipfile

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.security import create_access_token
from backend.app.models.audit import SecurityAuditLog
from backend.app.models.document import Document
from backend.app.models.user import User
from backend.app.services import audit_log
from backend.app.services.document_previews import preview_file_path
from backend.tests.conftest import _CleanupSessionLocal

MINIMAL_PDF = (
    b"%PDF-1.4\n"
    b"1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n"
    b"2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n"
    b"3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R>>endobj\n"
    b"xref\n0 4\n0000000000 65535 f \n"
    b"trailer<</Size 4/Root 1 0 R>>\nstartxref\n0\n%%EOF\n"
)


def _minimal_docx() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("[Content_Types].xml", "<Types/>")
        zf.writestr("word/document.xml", "<document/>")
    return buf.getvalue()


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.id, role=user.role)}"}


async def _upload(
    client,
    user: User,
    body: bytes,
    *,
    visibility: str = "private",
    name: str = "notes.txt",
    mime: str = "text/plain",
) -> str:
    response = await client.post(
        "/api/v1/documents",
        headers=_headers(user),
        files={"file": (name, io.BytesIO(body), mime)},
        data={"visibility": visibility},
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


def _url(doc_id: str) -> str:
    return f"/api/v1/documents/{doc_id}/content"


async def test_owner_views_private_pdf_inline_with_security_headers(async_client, test_user: User):
    doc_id = await _upload(
        async_client,
        test_user,
        MINIMAL_PDF,
        name="report.pdf",
        mime="application/pdf",
    )

    response = await async_client.get(_url(doc_id), headers=_headers(test_user))

    assert response.status_code == 200
    assert response.content == MINIMAL_PDF
    assert response.headers["content-type"] == "application/pdf"
    disposition = response.headers.get("content-disposition", "")
    assert disposition.startswith("inline;") and "report.pdf" in disposition
    assert response.headers.get("content-length") == str(len(MINIMAL_PDF))
    cache_control = response.headers.get("cache-control", "").lower()
    assert "private" in cache_control and "no-store" in cache_control
    assert response.headers.get("x-content-type-options") == "nosniff"


async def test_owner_views_private_txt_inline(async_client, test_user: User):
    body = "Hello Aether-Link\nLine 2".encode("utf-8")
    doc_id = await _upload(async_client, test_user, body, name="notes.txt", mime="text/plain")

    response = await async_client.get(_url(doc_id), headers=_headers(test_user))

    assert response.status_code == 200
    assert response.content == body
    assert response.headers["content-type"].startswith("text/plain")
    assert "charset=utf-8" in response.headers["content-type"].lower()
    assert response.headers.get("content-disposition", "").startswith("inline;")
    assert response.headers.get("x-content-type-options") == "nosniff"


async def test_owner_views_own_public_document_inline(async_client, test_user: User):
    doc_id = await _upload(
        async_client,
        test_user,
        b"my public notes",
        visibility="public",
        name="public-notes.txt",
    )

    response = await async_client.get(_url(doc_id), headers=_headers(test_user))

    assert response.status_code == 200
    assert response.content == b"my public notes"
    assert response.headers.get("content-disposition", "").startswith("inline;")


async def test_unicode_filename_uses_rfc5987_inline_disposition(async_client, test_user: User):
    doc_id = await _upload(
        async_client,
        test_user,
        b"unicode content",
        name="résumé-日本語.txt",
    )

    response = await async_client.get(_url(doc_id), headers=_headers(test_user))

    assert response.status_code == 200
    disposition = response.headers.get("content-disposition", "")
    assert disposition.startswith("inline; filename*=utf-8''")


async def test_owner_views_private_docx_inline(async_client, test_user: User):
    body = _minimal_docx()
    doc_id = await _upload(
        async_client,
        test_user,
        body,
        name="spec.docx",
        mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )

    response = await async_client.get(_url(doc_id), headers=_headers(test_user))

    assert response.status_code == 200
    assert response.content == body
    assert (
        response.headers["content-type"]
        == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
    assert response.headers.get("content-disposition", "").startswith("inline;")
    cache_control = response.headers.get("cache-control", "").lower()
    assert "private" in cache_control and "no-store" in cache_control
    assert response.headers.get("x-content-type-options") == "nosniff"


async def test_owner_gets_415_for_unsupported_mime_type(async_client, test_user: User):
    doc_id = await _upload(async_client, test_user, b"binary payload", name="notes.txt")
    async with _CleanupSessionLocal() as admin_session:
        await admin_session.execute(
            update(Document)
            .where(Document.id == uuid.UUID(doc_id))
            .values(mime_type="application/octet-stream")
        )
        await admin_session.commit()

    response = await async_client.get(_url(doc_id), headers=_headers(test_user))

    assert response.status_code == 415
    assert "PDF, TXT, PNG, JPG, DOCX and PPTX" in response.json()["detail"]


async def test_other_users_private_document_is_404(async_client, test_user: User, test_user_2: User):
    doc_id = await _upload(async_client, test_user, b"top secret body")

    response = await async_client.get(_url(doc_id), headers=_headers(test_user_2))

    assert response.status_code == 404
    assert b"top secret body" not in response.content


async def _audit_events(user: User, event_type: str, filename: str) -> list[SecurityAuditLog]:
    async with _CleanupSessionLocal() as admin_session:
        return (
            await admin_session.execute(
                select(SecurityAuditLog).where(
                    SecurityAuditLog.user_id == user.id,
                    SecurityAuditLog.event_type == event_type,
                    SecurityAuditLog.filename == filename,
                )
            )
        ).scalars().all()


async def _give_preview(owner: User, doc_id: str, body: bytes, ext: str, mime: str) -> None:
    """Store a safe preview copy, as the real indexer does after the sandbox (FR-091)."""
    async with _CleanupSessionLocal() as admin_session:
        document = await admin_session.get(Document, uuid.UUID(doc_id))
        visibility = "public" if document.visibility == "public" else "private"
        path = preview_file_path(owner.id, doc_id, ext, visibility=visibility)
        os.makedirs(path.parent, exist_ok=True)
        path.write_bytes(body)
        document.preview_path = str(path)
        document.preview_mime_type = mime
        await admin_session.commit()


async def test_other_user_views_only_the_safe_preview_of_a_public_document(
    async_client,
    test_user: User,
    test_user_2: User,
):
    """A citation to someone else's public file can be checked in its safe preview copy."""
    doc_id = await _upload(
        async_client,
        test_user,
        b"original upload bytes",
        visibility="public",
        name="handbook.txt",
    )
    await _give_preview(test_user, doc_id, b"cleaned preview text", "txt", "text/plain")

    response = await async_client.get(_url(doc_id), headers=_headers(test_user_2))

    assert response.status_code == 200
    assert response.content == b"cleaned preview text"
    assert b"original upload bytes" not in response.content
    assert response.headers["content-type"].startswith("text/plain")
    disposition = response.headers.get("content-disposition", "")
    assert disposition.startswith("inline;") and "handbook.txt" in disposition
    cache_control = response.headers.get("cache-control", "").lower()
    assert "private" in cache_control and "no-store" in cache_control
    assert response.headers.get("x-content-type-options") == "nosniff"
    assert len(await _audit_events(test_user_2, audit_log.PUBLIC_DOCUMENT_VIEWED, "handbook.txt")) == 1


async def test_other_user_sees_a_public_docx_as_its_pdf_preview(
    async_client,
    test_user: User,
    test_user_2: User,
):
    doc_id = await _upload(
        async_client,
        test_user,
        _minimal_docx(),
        visibility="public",
        name="spec.docx",
        mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    await _give_preview(test_user, doc_id, MINIMAL_PDF, "pdf", "application/pdf")

    response = await async_client.get(_url(doc_id), headers=_headers(test_user_2))

    assert response.status_code == 200
    assert response.content == MINIMAL_PDF
    assert response.headers["content-type"] == "application/pdf"
    assert "spec.pdf" in response.headers.get("content-disposition", "")


async def test_owner_still_gets_the_original_and_is_not_audited(async_client, test_user: User):
    doc_id = await _upload(
        async_client, test_user, b"mine", visibility="public", name="own-public.txt"
    )
    await _give_preview(test_user, doc_id, b"preview", "txt", "text/plain")

    response = await async_client.get(_url(doc_id), headers=_headers(test_user))

    assert response.status_code == 200
    assert response.content == b"mine"
    assert await _audit_events(test_user, audit_log.PUBLIC_DOCUMENT_VIEWED, "own-public.txt") == []


async def test_other_users_public_document_is_still_not_downloadable(
    async_client,
    test_user: User,
    test_user_2: User,
):
    """Viewing the preview is allowed, downloading the original stays owner-only."""
    doc_id = await _upload(
        async_client,
        test_user,
        b"public handbook content",
        visibility="public",
        name="handbook.txt",
    )
    await _give_preview(test_user, doc_id, b"preview", "txt", "text/plain")

    response = await async_client.get(
        f"/api/v1/documents/{doc_id}/download", headers=_headers(test_user_2)
    )

    assert response.status_code == 404
    assert b"public handbook content" not in response.content


async def test_public_document_without_a_preview_is_404_for_other_users(
    async_client,
    test_user: User,
    test_user_2: User,
):
    """No preview copy means no view: the original is never served instead."""
    doc_id = await _upload(
        async_client,
        test_user,
        b"no preview original",
        visibility="public",
        name="no-preview.txt",
    )

    response = await async_client.get(_url(doc_id), headers=_headers(test_user_2))

    assert response.status_code == 404
    assert b"no preview original" not in response.content
    missing = await async_client.get(_url(str(uuid.uuid4())), headers=_headers(test_user_2))
    assert response.json() == missing.json()
    assert len(await _audit_events(test_user_2, audit_log.ACCESS_DENIED, "no-preview.txt")) >= 1


async def test_other_user_cannot_view_public_document_that_is_not_indexed(
    async_client,
    test_user: User,
    test_user_2: User,
):
    doc_id = await _upload(
        async_client,
        test_user,
        b"not ready yet",
        visibility="public",
        name="unready.txt",
    )
    await _give_preview(test_user, doc_id, b"preview of unready", "txt", "text/plain")
    async with _CleanupSessionLocal() as admin_session:
        await admin_session.execute(
            update(Document).where(Document.id == uuid.UUID(doc_id)).values(status="processing")
        )
        await admin_session.commit()

    response = await async_client.get(_url(doc_id), headers=_headers(test_user_2))

    assert response.status_code == 404
    assert b"preview of unready" not in response.content


async def test_other_user_gets_404_not_415_for_private_docx(
    async_client,
    test_user: User,
    test_user_2: User,
):
    """Access is checked before MIME validation, so other users never learn the file type."""
    doc_id = await _upload(
        async_client,
        test_user,
        _minimal_docx(),
        name="private-spec.docx",
        mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    await _give_preview(test_user, doc_id, MINIMAL_PDF, "pdf", "application/pdf")
    async with _CleanupSessionLocal() as admin_session:
        await admin_session.execute(
            update(Document)
            .where(Document.id == uuid.UUID(doc_id))
            .values(mime_type="application/octet-stream")
        )
        await admin_session.commit()

    response = await async_client.get(_url(doc_id), headers=_headers(test_user_2))

    assert response.status_code == 404
    assert response.json() == {"detail": "Document not found"}


async def test_admin_can_view_the_preview_of_other_users_public_document(
    async_client,
    test_user: User,
    admin_user: User,
):
    doc_id = await _upload(
        async_client,
        test_user,
        MINIMAL_PDF,
        visibility="public",
        name="public.pdf",
        mime="application/pdf",
    )
    await _give_preview(test_user, doc_id, MINIMAL_PDF + b"%preview", "pdf", "application/pdf")

    response = await async_client.get(_url(doc_id), headers=_headers(admin_user))

    assert response.status_code == 200
    assert response.content == MINIMAL_PDF + b"%preview"


async def test_admin_cannot_view_other_users_private_document(
    async_client,
    test_user: User,
    admin_user: User,
):
    doc_id = await _upload(
        async_client,
        test_user,
        MINIMAL_PDF,
        name="private.pdf",
        mime="application/pdf",
    )
    await _give_preview(test_user, doc_id, MINIMAL_PDF, "pdf", "application/pdf")

    response = await async_client.get(_url(doc_id), headers=_headers(admin_user))

    assert response.status_code == 404
    assert MINIMAL_PDF not in response.content


async def test_unknown_document_is_404(async_client, test_user: User):
    response = await async_client.get(_url(str(uuid.uuid4())), headers=_headers(test_user))
    assert response.status_code == 404


async def test_missing_token_is_401(async_client, test_user: User):
    doc_id = await _upload(async_client, test_user, b"auth required")
    response = await async_client.get(_url(doc_id))
    assert response.status_code == 401


async def test_file_missing_on_disk_is_404(
    async_client,
    test_user: User,
    db_session: AsyncSession,
):
    doc_id = await _upload(async_client, test_user, b"will disappear")
    document = await db_session.get(Document, uuid.UUID(doc_id))
    os.remove(document.file_path)

    response = await async_client.get(_url(doc_id), headers=_headers(test_user))
    assert response.status_code == 404


async def test_stored_path_outside_upload_dir_is_never_served(
    async_client,
    test_user: User,
    tmp_path,
):
    doc_id = await _upload(async_client, test_user, b"normal body")
    outside = tmp_path / "outside_secret.txt"
    outside.write_text("must never be viewed", encoding="utf-8")

    async with _CleanupSessionLocal() as admin_session:
        await admin_session.execute(
            update(Document).where(Document.id == uuid.UUID(doc_id)).values(file_path=str(outside))
        )
        await admin_session.commit()

    response = await async_client.get(_url(doc_id), headers=_headers(test_user))
    assert response.status_code == 404
    assert b"must never be viewed" not in response.content
