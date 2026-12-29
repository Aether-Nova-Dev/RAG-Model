"""add collection_id to conversations with owner-scoped composite FK

Revision ID: c9e4a2b7d1f6
Revises: b8d3f1a2c4e5
Create Date: 2026-12-28 23:35:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "c9e4a2b7d1f6"
down_revision: Union[str, Sequence[str], None] = "b8d3f1a2c4e5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "conversations",
        sa.Column("collection_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_index("ix_conversations_collection_id", "conversations", ["collection_id"])
    # Composite FK: a conversation can only be locked to a collection owned by the same user.
    # Deleting a collection clears only collection_id while preserving the conversation.
    op.execute(
        """
        ALTER TABLE conversations
        ADD CONSTRAINT fk_conversations_collection_owner
        FOREIGN KEY (collection_id, user_id)
        REFERENCES collections (id, user_id)
        ON DELETE SET NULL (collection_id);
        """
    )


def downgrade() -> None:
    op.execute("ALTER TABLE conversations DROP CONSTRAINT IF EXISTS fk_conversations_collection_owner;")
    op.drop_index("ix_conversations_collection_id", table_name="conversations")
    op.drop_column("conversations", "collection_id")
