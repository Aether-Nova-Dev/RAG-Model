"""Unit tests for the Document Publish Pipeline Sync.

Covers:
1. Alembic migration preserving `collection_id` in `publish_document()` and clean downgrade.
2. `vector_store.copy_private_chunks_to_public()` updating `metadata["chunk_id"]`,
   falling back cleanly when `chunk_index` is missing/invalid, and returning `CopiedChunk`
   payloads when `return_chunks=True` while preserving `int` return compatibility.
3. `document_publish` recreating PostgreSQL `DocumentChunk` rows (including OCR metadata
   and remapped `image_id`) when copying private chunks to public without re-embedding,
   plus failure cleanup and zero-chunk fallback.
"""
from __future__ import annotations

import importlib.util
import json
import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest

from backend.app.core.config import settings
from backend.app.db.chroma import get_public_collection
from backend.app.models.document import Document
from backend.app.models.document_chunk import DocumentChunk
from backend.app.models.document_image import DocumentImage
from backend.app.services import audit_log, document_publish, vector_store
from backend.app.services.storage_paths import user_storage_dir
from backend.app.services.vector_store import CopiedChunk, copy_private_chunks_to_public, upsert_chunks


# ---------------------------------------------------------------------------
# 1. Alembic migration verification
# ---------------------------------------------------------------------------

def _load_publish_migration():
    migration_path = (
        Path(__file__).resolve().parents[1]
        / "alembic"
        / "versions"
        / "b8d3f1a2c4e5_publish_document_keep_collection_id.py"
    )
    assert migration_path.is_file(), f"Missing migration file: {migration_path}"
    spec = importlib.util.spec_from_file_location("publish_keep_collection_migration", migration_path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def test_migration_preserves_collection_id_and_permissions(monkeypatch):
    migration = _load_publish_migration()
    assert migration.revision == "b8d3f1a2c4e5"
    assert migration.down_revision == "a6c2e9f4b8d1"

    executed_up: list[str] = []
    monkeypatch.setattr(migration.op, "execute", lambda sql: executed_up.append(str(sql)))
    migration.upgrade()

    assert len(executed_up) == 3
    fn_sql, revoke_sql, grant_sql = executed_up
    assert "CREATE OR REPLACE FUNCTION publish_document" in fn_sql
    assert "collection_id" in fn_sql
    assert "v_row.collection_id" in fn_sql
    assert "REVOKE ALL ON FUNCTION publish_document(uuid, uuid, varchar) FROM PUBLIC" in revoke_sql
    assert "GRANT EXECUTE ON FUNCTION publish_document(uuid, uuid, varchar) TO" in grant_sql

    executed_down: list[str] = []
    monkeypatch.setattr(migration.op, "execute", lambda sql: executed_down.append(str(sql)))
    migration.downgrade()

    assert len(executed_down) == 3
    down_fn_sql, down_revoke_sql, down_grant_sql = executed_down
    assert "CREATE OR REPLACE FUNCTION publish_document" in down_fn_sql
    assert "collection_id" not in down_fn_sql
    assert "REVOKE ALL ON FUNCTION publish_document(uuid, uuid, varchar) FROM PUBLIC" in down_revoke_sql
    assert "GRANT EXECUTE ON FUNCTION publish_document(uuid, uuid, varchar) TO" in down_grant_sql


# ---------------------------------------------------------------------------
# 2. vector_store.copy_private_chunks_to_public()
# ---------------------------------------------------------------------------

def test_copy_private_chunks_updates_chunk_id_and_returns_payloads(chroma_client):
    owner_id = uuid.uuid4()
    old_doc_id = uuid.uuid4()
    new_doc_id = uuid.uuid4()

    upsert_chunks(
        user_id=owner_id,
        ids=[f"{old_doc_id}:1", f"{old_doc_id}:0"],
        embeddings=[[0.1, 0.2, 0.3], [0.4, 0.5, 0.6]],
        documents=["second chunk text", "first chunk text"],
        metadatas=[
            {
                "document_id": str(old_doc_id),
                "chunk_id": f"{old_doc_id}:1",
                "chunk_index": 1,
                "page": 2,
                "section": "Methods",
                "context_summary": "Paper > Methods",
                "source_type": "text",
                "embedding_model": "nomic-embed-text",
            },
            {
                "document_id": str(old_doc_id),
                "chunk_id": f"{old_doc_id}:0",
                "chunk_index": 0,
                "page": 1,
                "section": "",
                "context_summary": "doc.pdf — page 1",
                "source_type": "text",
                "embedding_model": "nomic-embed-text",
            },
        ],
        visibility="private",
    )

    copied = copy_private_chunks_to_public(
        user_id=owner_id,
        old_document_id=old_doc_id,
        new_document_id=new_doc_id,
        return_chunks=True,
    )

    assert isinstance(copied, list)
    assert len(copied) == 2
    assert [c.chunk_index for c in copied] == [0, 1]
    assert [c.chroma_id for c in copied] == [f"{new_doc_id}:0", f"{new_doc_id}:1"]
    assert [c.content for c in copied] == ["first chunk text", "second chunk text"]

    for chunk in copied:
        assert isinstance(chunk, CopiedChunk)
        assert chunk.metadata["document_id"] == str(new_doc_id)
        assert chunk.metadata["chunk_id"] == f"{new_doc_id}:{chunk.chunk_index}"
        assert chunk.metadata["chunk_index"] == chunk.chunk_index
        assert chunk.metadata["visibility"] == "public"
        assert chunk.metadata["user_id"] == owner_id.hex

    # Verify ChromaDB public_knowledge has the updated metadata too.
    stored = get_public_collection().get(
        where={"document_id": {"$eq": str(new_doc_id)}},
        include=["documents", "metadatas"],
    )
    assert set(stored["ids"]) == {f"{new_doc_id}:0", f"{new_doc_id}:1"}
    by_id = dict(zip(stored["ids"], stored["metadatas"]))
    assert by_id[f"{new_doc_id}:0"]["chunk_id"] == f"{new_doc_id}:0"
    assert by_id[f"{new_doc_id}:1"]["chunk_id"] == f"{new_doc_id}:1"
    assert by_id[f"{new_doc_id}:0"]["visibility"] == "public"
    assert by_id[f"{new_doc_id}:0"]["document_id"] == str(new_doc_id)


def test_copy_private_chunks_default_returns_int_and_handles_missing_chunk_index(chroma_client):
    owner_id = uuid.uuid4()
    old_doc_id = uuid.uuid4()
    new_doc_id = uuid.uuid4()

    # Empty private collection -> 0 / []
    assert copy_private_chunks_to_public(
        user_id=owner_id, old_document_id=old_doc_id, new_document_id=new_doc_id
    ) == 0
    assert copy_private_chunks_to_public(
        user_id=owner_id,
        old_document_id=old_doc_id,
        new_document_id=new_doc_id,
        return_chunks=True,
    ) == []

    # Upsert chunks missing `chunk_index` or with invalid `chunk_index`
    upsert_chunks(
        user_id=owner_id,
        ids=[f"{old_doc_id}:a", f"{old_doc_id}:b"],
        embeddings=[[0.1, 0.2], [0.3, 0.4]],
        documents=["chunk a", "chunk b"],
        metadatas=[
            {"document_id": str(old_doc_id), "chunk_id": f"{old_doc_id}:a"},
            {"document_id": str(old_doc_id), "chunk_id": f"{old_doc_id}:b", "chunk_index": "bad"},
        ],
        visibility="private",
    )

    count = copy_private_chunks_to_public(
        user_id=owner_id,
        old_document_id=old_doc_id,
        new_document_id=new_doc_id,
    )
    assert count == 2
    assert isinstance(count, int)

    stored = get_public_collection().get(
        where={"document_id": {"$eq": str(new_doc_id)}},
        include=["metadatas"],
    )
    assert set(stored["ids"]) == {f"{new_doc_id}:0", f"{new_doc_id}:1"}
    for cid, meta in zip(stored["ids"], stored["metadatas"]):
        assert meta["chunk_id"] == cid
        assert meta["document_id"] == str(new_doc_id)
        assert meta["visibility"] == "public"


# ---------------------------------------------------------------------------
# 3. document_publish Postgres DocumentChunk recreation & collection_id preservation
# ---------------------------------------------------------------------------

class _FakeScalarResult:
    def __init__(self, values):
        self._values = values

    def scalar_one_or_none(self):
        return self._values[0] if self._values else None

    def scalar_one(self):
        assert len(self._values) == 1
        return self._values[0]

    def scalars(self):
        return self

    def all(self):
        return list(self._values)


class _FakePublishSession:
    """In-memory AsyncSession double for `_publish_private_document_locked`."""

    def __init__(self, old_doc: Document, *, images: list[DocumentImage] | None = None):
        self.old_doc = old_doc
        self.new_doc: Document | None = None
        self.images = list(images or [])
        self.added_objects: list[object] = []
        self.committed_objects: list[object] = []
        self._pending: list[object] = []
        self.commits = 0
        self.rollbacks = 0

    def add(self, obj):
        self._pending.append(obj)
        self.added_objects.append(obj)

    def add_all(self, objs):
        for obj in objs:
            self.add(obj)

    async def execute(self, stmt, params=None):
        sql = str(stmt)
        if "publish_document(" in sql:
            assert params is not None
            # Simulate the updated SQL function preserving collection_id
            self.new_doc = Document(
                id=params["new_id"],
                user_id=self.old_doc.user_id,
                filename=self.old_doc.filename,
                file_path=params["new_path"],
                mime_type=self.old_doc.mime_type,
                file_size=self.old_doc.file_size,
                file_hash=self.old_doc.file_hash,
                status=self.old_doc.status,
                visibility="public",
                collection_id=self.old_doc.collection_id,
            )
            return _FakeScalarResult([self.new_doc])

        if "document_fingerprints" in sql:
            return _FakeScalarResult([])
        if "document_images" in sql:
            return _FakeScalarResult(self.images)
        if "documents" in sql:
            if self.new_doc is not None:
                return _FakeScalarResult([self.new_doc])
            return _FakeScalarResult([self.old_doc])
        return _FakeScalarResult([])

    async def commit(self):
        self.commits += 1
        self.committed_objects.extend(self._pending)
        self._pending.clear()

    async def rollback(self):
        self.rollbacks += 1
        self._pending.clear()

    async def refresh(self, obj):
        return None


@pytest.mark.asyncio
async def test_publish_preserves_collection_id_and_recreates_postgres_document_chunks(
    chroma_client, monkeypatch
):
    owner_id = uuid.uuid4()
    collection_id = uuid.uuid4()
    old_doc_id = uuid.uuid4()
    old_image_id = uuid.uuid4()

    # Create a real private source file inside isolated test storage.
    private_dir = user_storage_dir(owner_id)
    private_dir.mkdir(parents=True, exist_ok=True)
    old_file = private_dir / f"{old_doc_id}_spec.pdf"
    old_file.write_bytes(b"course specification content")

    old_doc = Document(
        id=old_doc_id,
        user_id=owner_id,
        filename="Course Specification.pdf",
        file_path=str(old_file),
        mime_type="application/pdf",
        file_size=28,
        file_hash="a" * 64,
        status="indexed",
        visibility="private",
        collection_id=collection_id,
    )
    old_image = DocumentImage(
        id=old_image_id,
        document_id=old_doc_id,
        user_id=owner_id,
        page=1,
        image_index=0,
        file_path=str(private_dir / "img_0.png"),
        size_bytes=512,
        width=100,
        height=100,
        ocr_status="done",
    )

    # Seed private chunks in in-memory Chroma (1 text chunk + 1 OCR chunk).
    upsert_chunks(
        user_id=owner_id,
        ids=[f"{old_doc_id}:0", f"{old_doc_id}:1"],
        embeddings=[[0.1, 0.2, 0.3], [0.4, 0.5, 0.6]],
        documents=["Course syllabus overview", "Diagram OCR text\x00cleaned"],
        metadatas=[
            {
                "document_id": str(old_doc_id),
                "chunk_id": f"{old_doc_id}:0",
                "chunk_index": 0,
                "page": 1,
                "section": "",
                "context_summary": "Course Specification.pdf — page 1",
                "source_type": "text",
                "embedding_model": "nomic-embed-text",
            },
            {
                "document_id": str(old_doc_id),
                "chunk_id": f"{old_doc_id}:1",
                "chunk_index": 1,
                "page": 2,
                "section": "Architecture",
                "context_summary": "Architecture",
                "source_type": "ocr",
                "image_id": str(old_image_id),
                "bbox": json.dumps([10, 20, 300, 400]),
                "ocr_confidence": 0.94,
                "embedding_model": "nomic-embed-text",
            },
        ],
        visibility="private",
    )

    async def _noop_audit(**kwargs):
        return None

    async def _should_not_reindex(*args, **kwargs):
        raise AssertionError("index_document must not be called when chunks are copied")

    monkeypatch.setattr(audit_log, "record_security_event", _noop_audit)
    monkeypatch.setattr(document_publish, "index_document", _should_not_reindex)

    db = _FakePublishSession(old_doc, images=[old_image])
    result = await document_publish._publish_private_document_locked(
        db,
        caller_id=owner_id,
        document_id=old_doc_id,
    )

    new_doc = result.document
    assert new_doc.id != old_doc_id
    assert new_doc.visibility == "public"
    assert new_doc.collection_id == collection_id
    assert result.warning is None

    # Verify moved DocumentImage got a new ID and DocumentChunk rows were recreated cleanly.
    committed_images = [o for o in db.committed_objects if isinstance(o, DocumentImage)]
    assert len(committed_images) == 1
    new_image_id = committed_images[0].id
    assert new_image_id != old_image_id

    committed_chunks = [o for o in db.committed_objects if isinstance(o, DocumentChunk)]
    assert len(committed_chunks) == 2

    text_chunk, ocr_chunk = sorted(committed_chunks, key=lambda c: c.chunk_index)
    assert text_chunk.document_id == new_doc.id
    assert text_chunk.user_id == owner_id
    assert text_chunk.visibility == "public"
    assert text_chunk.chunk_index == 0
    assert text_chunk.chroma_id == f"{new_doc.id}:0"
    assert text_chunk.content == "Course syllabus overview"
    assert text_chunk.page == 1
    assert text_chunk.section is None  # empty string in Chroma normalized to None in Postgres
    assert text_chunk.context_summary == "Course Specification.pdf — page 1"
    assert text_chunk.source_type == "text"
    assert text_chunk.image_id is None
    assert text_chunk.embedding_model == "nomic-embed-text"

    assert ocr_chunk.document_id == new_doc.id
    assert ocr_chunk.user_id == owner_id
    assert ocr_chunk.visibility == "public"
    assert ocr_chunk.chunk_index == 1
    assert ocr_chunk.chroma_id == f"{new_doc.id}:1"
    assert ocr_chunk.content == "Diagram OCR textcleaned"  # NUL stripped
    assert ocr_chunk.page == 2
    assert ocr_chunk.section == "Architecture"
    assert ocr_chunk.source_type == "ocr"
    assert ocr_chunk.image_id == new_image_id  # remapped to new DocumentImage.id
    assert ocr_chunk.bbox == [10, 20, 300, 400]
    assert ocr_chunk.ocr_confidence == pytest.approx(0.94)


@pytest.mark.asyncio
async def test_publish_chunk_recreation_failure_clears_public_chroma_and_marks_failed(
    chroma_client, monkeypatch
):
    owner_id = uuid.uuid4()
    old_doc_id = uuid.uuid4()

    private_dir = user_storage_dir(owner_id)
    private_dir.mkdir(parents=True, exist_ok=True)
    old_file = private_dir / f"{old_doc_id}_doc.txt"
    old_file.write_bytes(b"hello world")

    old_doc = Document(
        id=old_doc_id,
        user_id=owner_id,
        filename="doc.txt",
        file_path=str(old_file),
        mime_type="text/plain",
        file_size=11,
        file_hash="b" * 64,
        status="indexed",
        visibility="private",
        collection_id=None,
    )

    upsert_chunks(
        user_id=owner_id,
        ids=[f"{old_doc_id}:0"],
        embeddings=[[0.2, 0.3, 0.4]],
        documents=["hello world"],
        metadatas=[{"document_id": str(old_doc_id), "chunk_id": f"{old_doc_id}:0", "chunk_index": 0}],
        visibility="private",
    )

    async def _noop_audit(**kwargs):
        return None

    async def _boom_recreate(*args, **kwargs):
        raise RuntimeError("postgres insert failed")

    monkeypatch.setattr(audit_log, "record_security_event", _noop_audit)
    monkeypatch.setattr(document_publish, "_recreate_document_chunks", _boom_recreate)

    db = _FakePublishSession(old_doc)
    result = await document_publish._publish_private_document_locked(
        db,
        caller_id=owner_id,
        document_id=old_doc_id,
    )

    assert result.document.status == "failed"
    assert db.rollbacks >= 1
    # Partial public chunks in Chroma must be cleared on failure.
    stored = get_public_collection().get(
        where={"document_id": {"$eq": str(result.document.id)}},
        include=[],
    )
    assert stored["ids"] == []
    # Old file stays on disk so indexing can be retried.
    assert old_file.exists()


@pytest.mark.asyncio
async def test_recreate_document_chunks_drops_unmapped_image_id():
    owner_id = uuid.uuid4()
    new_doc = SimpleNamespace(id=uuid.uuid4())
    db = _FakePublishSession(
        Document(
            id=new_doc.id,
            user_id=owner_id,
            filename="scan.pdf",
            file_path="/tmp/scan.pdf",
            mime_type="application/pdf",
            file_size=10,
            file_hash="c" * 64,
            status="indexed",
            visibility="public",
        )
    )
    orphan_image_id = uuid.uuid4()
    chunks = [
        CopiedChunk(
            chroma_id=f"{new_doc.id}:0",
            chunk_index=0,
            content="ocr text",
            metadata={
                "source_type": "ocr",
                "image_id": str(orphan_image_id),
                "ocr_confidence": 1.5,  # out of [0, 1] range -> clamped to None
                "bbox": "not-json",
            },
        )
    ]

    await document_publish._recreate_document_chunks(
        db, new_doc, owner_id, chunks, image_id_map={}
    )

    committed_chunks = [o for o in db.committed_objects if isinstance(o, DocumentChunk)]
    assert len(committed_chunks) == 1
    chunk = committed_chunks[0]
    assert chunk.image_id is None
    assert chunk.ocr_confidence is None
    assert chunk.bbox is None
    assert chunk.embedding_model == settings.EMBEDDING_MODEL_VERSION
