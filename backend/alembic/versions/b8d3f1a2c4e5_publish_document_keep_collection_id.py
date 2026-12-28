"""Preserve collection_id in publish_document() SECURITY DEFINER function.

When a user publishes a private document that belongs to one of their collections,
the newly inserted public row must retain `v_row.collection_id` (the composite FK
`fk_documents_collection_owner` allows this because `user_id` is unchanged).

Revision ID: b8d3f1a2c4e5
Revises: a6c2e9f4b8d1
Create Date: 2026-12-28 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op

from backend.app.db.rls_policies import app_role

revision: str = "b8d3f1a2c4e5"
down_revision: Union[str, Sequence[str], None] = "a6c2e9f4b8d1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_PUBLISH_FN_WITH_COLLECTION = """
CREATE OR REPLACE FUNCTION publish_document(
    p_doc_id uuid,
    p_new_id uuid,
    p_new_file_path varchar
)
RETURNS documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid  text := NULLIF(current_setting('app.user_id', true), '');
    v_row  documents%ROWTYPE;
    v_new  documents%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_row
      FROM documents
     WHERE id = p_doc_id AND visibility = 'private'
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'document not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_row.user_id::text <> v_uid THEN
        RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
    END IF;

    IF v_row.status <> 'indexed' THEN
        RAISE EXCEPTION 'document not indexed' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO documents (
        id, user_id, filename, file_path, mime_type, file_size,
        file_hash, status, error_message, created_at, updated_at, visibility,
        collection_id
    ) VALUES (
        p_new_id, v_row.user_id, v_row.filename, p_new_file_path, v_row.mime_type,
        v_row.file_size, v_row.file_hash, v_row.status, v_row.error_message,
        now(), now(), 'public', v_row.collection_id
    )
    RETURNING * INTO v_new;

    DELETE FROM documents WHERE id = v_row.id;

    RETURN v_new;
END;
$$;
"""

_PUBLISH_FN_PRIOR = """
CREATE OR REPLACE FUNCTION publish_document(
    p_doc_id uuid,
    p_new_id uuid,
    p_new_file_path varchar
)
RETURNS documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid  text := NULLIF(current_setting('app.user_id', true), '');
    v_row  documents%ROWTYPE;
    v_new  documents%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_row
      FROM documents
     WHERE id = p_doc_id AND visibility = 'private'
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'document not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_row.user_id::text <> v_uid THEN
        RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
    END IF;

    IF v_row.status <> 'indexed' THEN
        RAISE EXCEPTION 'document not indexed' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO documents (
        id, user_id, filename, file_path, mime_type, file_size,
        file_hash, status, error_message, created_at, updated_at, visibility
    ) VALUES (
        p_new_id, v_row.user_id, v_row.filename, p_new_file_path, v_row.mime_type,
        v_row.file_size, v_row.file_hash, v_row.status, v_row.error_message,
        now(), now(), 'public'
    )
    RETURNING * INTO v_new;

    DELETE FROM documents WHERE id = v_row.id;

    RETURN v_new;
END;
$$;
"""


def upgrade() -> None:
    op.execute(_PUBLISH_FN_WITH_COLLECTION)
    op.execute(
        "REVOKE ALL ON FUNCTION publish_document(uuid, uuid, varchar) FROM PUBLIC"
    )
    op.execute(
        f"GRANT EXECUTE ON FUNCTION publish_document(uuid, uuid, varchar) TO {app_role()}"
    )


def downgrade() -> None:
    op.execute(_PUBLISH_FN_PRIOR)
    op.execute(
        "REVOKE ALL ON FUNCTION publish_document(uuid, uuid, varchar) FROM PUBLIC"
    )
    op.execute(
        f"GRANT EXECUTE ON FUNCTION publish_document(uuid, uuid, varchar) TO {app_role()}"
    )
