"""Add extension-agent notification status fields.

Revision ID: 20261224_agent_notify
Revises: 20261127_kebele_verification
Create Date: 2026-12-24
"""

from alembic import op
import sqlalchemy as sa


revision = "20261224_agent_notify"
down_revision = "20261127_kebele_verification"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "extension_agent_activations",
        sa.Column("notification_status", sa.String(length=20), server_default="pending", nullable=False),
    )
    op.add_column("extension_agent_activations", sa.Column("notification_provider", sa.String(length=30), nullable=True))
    op.add_column("extension_agent_activations", sa.Column("notification_channel", sa.String(length=10), nullable=True))
    op.add_column("extension_agent_activations", sa.Column("notification_error", sa.String(length=200), nullable=True))
    op.add_column("extension_agent_activations", sa.Column("notification_updated_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("extension_agent_activations", "notification_updated_at")
    op.drop_column("extension_agent_activations", "notification_error")
    op.drop_column("extension_agent_activations", "notification_channel")
    op.drop_column("extension_agent_activations", "notification_provider")
    op.drop_column("extension_agent_activations", "notification_status")
