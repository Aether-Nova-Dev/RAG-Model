"""Metadata filters for retrieval (FR-025 / AL-227).

Filters are resolved in PostgreSQL to the set of document ids the caller may already
read *and* that match. Search is then restricted to that set on top of the existing
owner/visibility rules, so a filter can only narrow results, never widen access
(AL-228). Every returned chunk still passes authorize_retrieved_chunks (AL-128).
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Optional, Sequence

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.config import settings
from backend.app.models.collection import Collection
from backend.app.models.document import Document
from backend.app.schemas.retrieval import RetrievalFilters


class CollectionNotFoundError(LookupError):
    """The collection does not exist or belongs to someone else (reported alike)."""


@dataclass(frozen=True)
class ScopeContext:
    """Resolved workspace, collection, document, and visibility metadata for prompt grounding."""

    collection_names: tuple[str, ...] = ()
    document_names: tuple[str, ...] = ()
    total_documents: int = 0
    visibility_label: str = "private & public"
    explicit_document_names: tuple[str, ...] = ()
    available_collections: tuple[tuple[str, int], ...] = ()


def _visibility_label(include_private: bool, include_public: bool) -> str:
    if include_private and include_public:
        return "private & public"
    if include_private:
        return "private"
    if include_public:
        return "public"
    return "none"


def _clean_name(value: Optional[str]) -> str:
    return " ".join((value or "").split()).strip()


def _start_of_day(value) -> datetime:
    return datetime(value.year, value.month, value.day, tzinfo=timezone.utc)


async def resolve_document_ids(
    db: AsyncSession,
    user_id: uuid.UUID,
    filters: Optional[RetrievalFilters],
) -> Optional[frozenset[str]]:
    """Ids of readable documents matching every filter; None when no filter applies."""
    if filters is None or filters.is_empty():
        return None

    conditions = [
        Document.status == "indexed",
        or_(Document.user_id == user_id, Document.visibility == "public"),
    ]
    if filters.collection_id is not None:
        owned = await db.execute(
            select(Collection.id).where(
                Collection.id == filters.collection_id, Collection.user_id == user_id
            )
        )
        if owned.scalar_one_or_none() is None:
            raise CollectionNotFoundError("Collection not found")
        conditions.append(Document.collection_id == filters.collection_id)
    if filters.document_ids is not None:
        conditions.append(Document.id.in_(filters.document_ids))
    if filters.uploaded_from is not None:
        conditions.append(Document.created_at >= _start_of_day(filters.uploaded_from))
    if filters.uploaded_to is not None:  # inclusive: up to the end of that day (UTC)
        conditions.append(Document.created_at < _start_of_day(filters.uploaded_to) + timedelta(days=1))
    if filters.file_types is not None:
        conditions.append(
            or_(*(func.lower(Document.filename).like(f"%.{kind}") for kind in filters.file_types))
        )

    result = await db.execute(select(Document.id).where(*conditions))
    return frozenset(str(document_id) for document_id in result.scalars())


async def resolve_scoped_document_ids(
    db: AsyncSession,
    user_id: uuid.UUID,
    collection_ids: Optional[Sequence[uuid.UUID]] = None,
    document_ids: Optional[Sequence[uuid.UUID]] = None,
    include_public: bool = True,
    include_private: bool = True,
) -> Optional[frozenset[str]]:
    """Resolve collection_ids + document_ids + visibility + status=='indexed' to document IDs.

    Returns None when neither collection_ids nor document_ids is provided (unscoped).
    Validates that every requested collection_id exists and belongs to `user_id`
    (raising CollectionNotFoundError otherwise). Returns an empty frozenset() when
    0 indexed documents match — callers must fail closed and never coerce to None.
    """
    if collection_ids is None and document_ids is None:
        return None

    unique_collection_ids: Optional[set[uuid.UUID]] = None
    if collection_ids is not None:
        unique_collection_ids = set(collection_ids)
        if not unique_collection_ids:
            return frozenset()
        owned = await db.execute(
            select(Collection.id).where(
                Collection.id.in_(unique_collection_ids),
                Collection.user_id == user_id,
            )
        )
        owned_ids = set(owned.scalars().all())
        if len(owned_ids) != len(unique_collection_ids):
            raise CollectionNotFoundError("Collection not found")

    if not include_public and not include_private:
        return frozenset()

    unique_document_ids: Optional[set[uuid.UUID]] = None
    if document_ids is not None:
        unique_document_ids = set(document_ids)
        if not unique_document_ids:
            return frozenset()

    if include_private and include_public:
        visibility_filter = or_(
            and_(Document.user_id == user_id, Document.visibility == "private"),
            Document.visibility == "public",
        )
    elif include_private:
        visibility_filter = and_(Document.user_id == user_id, Document.visibility == "private")
    else:
        visibility_filter = Document.visibility == "public"

    conditions = [
        Document.status == "indexed",
        visibility_filter,
    ]
    if unique_collection_ids is not None:
        conditions.append(Document.collection_id.in_(unique_collection_ids))
    if unique_document_ids is not None:
        conditions.append(Document.id.in_(unique_document_ids))

    result = await db.execute(select(Document.id).where(*conditions))
    return frozenset(str(document_id) for document_id in result.scalars())


async def resolve_scope_context(
    db: AsyncSession,
    user_id: uuid.UUID,
    collection_ids: Optional[Sequence[uuid.UUID]] = None,
    document_ids: Optional[Sequence[uuid.UUID]] = None,
    include_public: bool = True,
    include_private: bool = True,
    *,
    max_document_names: Optional[int] = None,
) -> tuple[Optional[frozenset[str]], ScopeContext]:
    """Resolve scoped document IDs alongside a lightweight ScopeContext for prompt grounding.

    Returns `(scoped_document_ids, scope_context)` where `scoped_document_ids` matches
    `resolve_scoped_document_ids` semantics (None when neither collection_ids nor document_ids
    is provided; empty frozenset() when scoped and 0 indexed documents match; raises
    CollectionNotFoundError if any requested collection_id is missing or not owned by user_id).
    """
    vis_label = _visibility_label(include_private, include_public)
    cap = max(1, max_document_names if max_document_names is not None else settings.ROUTER_DOC_LIST_LIMIT)
    is_scoped = collection_ids is not None or document_ids is not None

    unique_collection_ids: Optional[set[uuid.UUID]] = None
    collection_names: tuple[str, ...] = ()
    if collection_ids is not None:
        unique_collection_ids = set(collection_ids)
        if not unique_collection_ids:
            return frozenset(), ScopeContext(visibility_label=vis_label)
        owned_rows = (
            await db.execute(
                select(Collection.id, Collection.name).where(
                    Collection.id.in_(unique_collection_ids),
                    Collection.user_id == user_id,
                )
            )
        ).all()
        owned_by_id = {row.id: _clean_name(row.name) for row in owned_rows}
        if len(owned_by_id) != len(unique_collection_ids):
            raise CollectionNotFoundError("Collection not found")
        ordered_names: list[str] = []
        seen_col_ids: set[uuid.UUID] = set()
        for col_id in collection_ids:
            if col_id not in seen_col_ids:
                seen_col_ids.add(col_id)
                name = owned_by_id.get(col_id, "")
                if name:
                    ordered_names.append(name)
        collection_names = tuple(ordered_names)

    if not include_public and not include_private:
        return (
            frozenset() if is_scoped else None,
            ScopeContext(
                collection_names=collection_names,
                document_names=(),
                total_documents=0,
                visibility_label=vis_label,
                explicit_document_names=(),
            ),
        )

    available_collections: tuple[tuple[str, int], ...] = ()
    if collection_ids is None and include_private:
        col_rows = (
            await db.execute(
                select(Collection.name, func.count(Document.id).label("doc_count"))
                .outerjoin(
                    Document,
                    and_(
                        Document.collection_id == Collection.id,
                        Document.user_id == user_id,
                        Document.status == "indexed",
                        Document.visibility == "private",
                    ),
                )
                .where(Collection.user_id == user_id)
                .group_by(Collection.id, Collection.name)
                .order_by(func.lower(Collection.name))
            )
        ).all()
        available_collections = tuple(
            (cleaned, int(row.doc_count or 0))
            for row in col_rows
            if (cleaned := _clean_name(row.name))
        )

    unique_document_ids: Optional[set[uuid.UUID]] = None
    if document_ids is not None:
        unique_document_ids = set(document_ids)
        if not unique_document_ids:
            return frozenset(), ScopeContext(
                collection_names=collection_names,
                document_names=(),
                total_documents=0,
                visibility_label=vis_label,
                explicit_document_names=(),
                available_collections=available_collections,
            )

    if include_private and include_public:
        visibility_filter = or_(
            and_(Document.user_id == user_id, Document.visibility == "private"),
            Document.visibility == "public",
        )
    elif include_private:
        visibility_filter = and_(Document.user_id == user_id, Document.visibility == "private")
    else:
        visibility_filter = Document.visibility == "public"

    conditions = [
        Document.status == "indexed",
        visibility_filter,
    ]
    if unique_collection_ids is not None:
        conditions.append(Document.collection_id.in_(unique_collection_ids))
    if unique_document_ids is not None:
        conditions.append(Document.id.in_(unique_document_ids))

    if is_scoped:
        rows = (
            await db.execute(
                select(Document.id, Document.filename)
                .where(*conditions)
                .order_by(Document.created_at.desc())
            )
        ).all()
        scoped_ids = frozenset(str(row.id) for row in rows)
        seen_names: list[str] = []
        for row in rows:
            cleaned = _clean_name(row.filename)
            if cleaned and cleaned not in seen_names:
                seen_names.append(cleaned)
                if len(seen_names) >= cap:
                    break
        doc_names = tuple(seen_names)
        explicit_names = doc_names if unique_document_ids is not None else ()
        return scoped_ids, ScopeContext(
            collection_names=collection_names,
            document_names=doc_names,
            total_documents=len(rows),
            visibility_label=vis_label,
            explicit_document_names=explicit_names,
            available_collections=available_collections,
        )

    rows = (
        await db.execute(
            select(Document.filename, func.count(Document.id).over().label("total_count"))
            .where(*conditions)
            .order_by(Document.created_at.desc())
            .limit(cap)
        )
    ).all()
    if not rows:
        return None, ScopeContext(
            collection_names=(),
            document_names=(),
            total_documents=0,
            visibility_label=vis_label,
            explicit_document_names=(),
            available_collections=available_collections,
        )
    total_count = int(rows[0].total_count or 0)
    seen_names = []
    for row in rows:
        cleaned = _clean_name(row.filename)
        if cleaned and cleaned not in seen_names:
            seen_names.append(cleaned)
    return None, ScopeContext(
        collection_names=(),
        document_names=tuple(seen_names),
        total_documents=total_count,
        visibility_label=vis_label,
        explicit_document_names=(),
        available_collections=available_collections,
    )
