"""user country flag and chosen game language

Revision ID: 5c1f0e2a7b31
Revises: 96dd026e8974
Create Date: 2026-12-14 12:00:00
"""
from alembic import op
import sqlalchemy as sa

revision = "5c1f0e2a7b31"
down_revision = "96dd026e8974"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("country", sa.String(length=2), server_default="", nullable=False))
    op.add_column("users", sa.Column("ui_language", sa.String(length=8), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "ui_language")
    op.drop_column("users", "country")
