"""Add verification and audit fields to the existing Kebele registry.

Revision ID: 20261127_kebele_verification
Revises: 20261116_webpush_schema
"""

from datetime import datetime, timezone

from alembic import op
import sqlalchemy as sa


revision = "20261127_kebele_verification"
down_revision = "20261116_webpush_schema"
branch_labels = None
depends_on = None


def _normalized_name(value: str) -> str:
    return " ".join(value.split()).casefold()


def upgrade():
    op.add_column(
        "geography_kebeles",
        sa.Column("normalized_name", sa.String(length=120), nullable=True),
    )
    op.add_column(
        "geography_kebeles",
        sa.Column(
            "verification_status",
            sa.String(length=16),
            nullable=False,
            server_default="pending",
        ),
    )
    op.add_column(
        "geography_kebeles",
        sa.Column("requested_name", sa.String(length=50), nullable=True),
    )
    op.add_column(
        "geography_kebeles",
        sa.Column("created_by_user_id", sa.Integer(), nullable=True),
    )
    op.add_column(
        "geography_kebeles",
        sa.Column("reviewed_by_user_id", sa.Integer(), nullable=True),
    )
    op.add_column(
        "geography_kebeles",
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "geography_kebeles",
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "geography_kebeles",
        sa.Column("verification_notes", sa.String(length=500), nullable=True),
    )
    op.add_column(
        "geography_kebeles",
        sa.Column("merged_into_kebele_id", sa.String(length=32), nullable=True),
    )

    bind = op.get_bind()
    kebeles = sa.table(
        "geography_kebeles",
        sa.column("id", sa.String(length=32)),
        sa.column("name_en", sa.String(length=120)),
        sa.column("normalized_name", sa.String(length=120)),
    )
    for row in bind.execute(sa.select(kebeles.c.id, kebeles.c.name_en)):
        bind.execute(
            kebeles.update()
            .where(kebeles.c.id == row.id)
            .values(normalized_name=_normalized_name(row.name_en))
        )

    op.alter_column(
        "geography_kebeles",
        "normalized_name",
        existing_type=sa.String(length=120),
        nullable=False,
    )
    op.create_foreign_key(
        "fk_geography_kebeles_created_by_user",
        "geography_kebeles",
        "users",
        ["created_by_user_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_foreign_key(
        "fk_geography_kebeles_reviewed_by_user",
        "geography_kebeles",
        "users",
        ["reviewed_by_user_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_foreign_key(
        "fk_geography_kebeles_merged_into",
        "geography_kebeles",
        "geography_kebeles",
        ["merged_into_kebele_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_check_constraint(
        "ck_geography_kebele_verification_status",
        "geography_kebeles",
        "verification_status IN ('pending', 'verified', 'rejected')",
    )
    op.create_index(
        "ix_geography_kebeles_normalized_name",
        "geography_kebeles",
        ["normalized_name"],
    )
    op.create_index(
        "ix_geography_kebeles_created_by_user_id",
        "geography_kebeles",
        ["created_by_user_id"],
    )
    op.create_index(
        "ix_geography_kebeles_woreda_normalized",
        "geography_kebeles",
        ["woreda_id", "normalized_name"],
    )
    op.create_index(
        "ix_geography_kebeles_status_woreda",
        "geography_kebeles",
        ["verification_status", "woreda_id"],
    )


def downgrade():
    op.drop_index("ix_geography_kebeles_status_woreda", table_name="geography_kebeles")
    op.drop_index("ix_geography_kebeles_woreda_normalized", table_name="geography_kebeles")
    op.drop_index("ix_geography_kebeles_created_by_user_id", table_name="geography_kebeles")
    op.drop_index("ix_geography_kebeles_normalized_name", table_name="geography_kebeles")
    op.drop_constraint(
        "ck_geography_kebele_verification_status", "geography_kebeles", type_="check"
    )
    op.drop_constraint(
        "fk_geography_kebeles_merged_into", "geography_kebeles", type_="foreignkey"
    )
    op.drop_constraint(
        "fk_geography_kebeles_reviewed_by_user", "geography_kebeles", type_="foreignkey"
    )
    op.drop_constraint(
        "fk_geography_kebeles_created_by_user", "geography_kebeles", type_="foreignkey"
    )
    for column in (
        "merged_into_kebele_id",
        "verification_notes",
        "verified_at",
        "reviewed_at",
        "reviewed_by_user_id",
        "created_by_user_id",
        "requested_name",
        "verification_status",
        "normalized_name",
    ):
        op.drop_column("geography_kebeles", column)
