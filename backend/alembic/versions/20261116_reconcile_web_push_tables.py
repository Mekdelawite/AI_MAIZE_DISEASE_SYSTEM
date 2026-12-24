"""Restore missing Web Push tables on legacy development schemas.

The initial schema revision includes these tables, but the configured
development database predates them and has no Alembic revision recorded.
Create only missing tables so an existing database stamped at the initial
baseline can advance without attempting to recreate its existing schema.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "20261116_webpush_schema"
down_revision = "20261115_private_communication"
branch_labels = None
depends_on = None


def upgrade():
    existing = set(inspect(op.get_bind()).get_table_names())
    if "farmer_push_subscriptions" not in existing:
        op.create_table(
            "farmer_push_subscriptions",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("endpoint", sa.Text(), nullable=False),
            sa.Column("p256dh", sa.String(length=200), nullable=False),
            sa.Column("auth", sa.String(length=100), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("endpoint"),
        )
        op.create_index(
            "ix_farmer_push_subscriptions_user_id",
            "farmer_push_subscriptions",
            ["user_id"],
        )

    existing = set(inspect(op.get_bind()).get_table_names())
    if "farmer_push_deliveries" not in existing:
        op.create_table(
            "farmer_push_deliveries",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("notification_id", sa.Integer(), nullable=False),
            sa.Column("subscription_id", sa.Integer(), nullable=False),
            sa.Column("status", sa.String(length=16), nullable=False),
            sa.Column("attempts", sa.Integer(), nullable=False),
            sa.Column("next_attempt_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("last_error", sa.String(length=80), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(
                ["notification_id"], ["farmer_notifications.id"], ondelete="CASCADE"
            ),
            sa.ForeignKeyConstraint(
                ["subscription_id"], ["farmer_push_subscriptions.id"], ondelete="CASCADE"
            ),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint(
                "notification_id",
                "subscription_id",
                name="uq_farmer_push_delivery_notification_subscription",
            ),
        )
        op.create_index(
            "ix_farmer_push_deliveries_status", "farmer_push_deliveries", ["status"]
        )
        op.create_index(
            "ix_farmer_push_delivery_due",
            "farmer_push_deliveries",
            ["status", "next_attempt_at"],
        )


def downgrade():
    # These tables predate this repair logically and may hold live subscriptions
    # or delivery receipts. Keep them on downgrade rather than risk deleting data.
    pass
