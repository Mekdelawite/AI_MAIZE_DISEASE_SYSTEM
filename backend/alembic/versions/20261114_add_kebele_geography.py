"""Add nullable Kebele links for farmers and extension agents.

Revision ID: 20261114_kebele
Revises: 6d849efb287f
Create Date: 2026-11-14
"""

from alembic import op
import sqlalchemy as sa


revision = "20261114_kebele"
down_revision = "6d849efb287f"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "geography_kebeles",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("woreda_id", sa.String(length=32), nullable=False),
        sa.Column("name_en", sa.String(length=120), nullable=False),
        sa.Column("name_local", sa.String(length=120), nullable=True),
        sa.ForeignKeyConstraint(
            ["woreda_id"], ["geography_woredas.id"], ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "woreda_id", "name_en", name="uq_geography_kebele_woreda_name"
        ),
        sa.UniqueConstraint("id", "woreda_id", name="uq_geography_kebele_id_woreda"),
    )
    op.create_index(
        "ix_geography_kebeles_woreda_id", "geography_kebeles", ["woreda_id"]
    )

    op.add_column(
        "farmer_profiles", sa.Column("kebele_id", sa.String(length=32), nullable=True)
    )
    op.create_foreign_key(
        "fk_farmer_profiles_kebele_id",
        "farmer_profiles",
        "geography_kebeles",
        ["kebele_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index("ix_farmer_profiles_kebele_id", "farmer_profiles", ["kebele_id"])

    op.add_column(
        "extension_agents", sa.Column("kebele_id", sa.String(length=32), nullable=True)
    )
    op.create_foreign_key(
        "fk_extension_agents_kebele_id",
        "extension_agents",
        "geography_kebeles",
        ["kebele_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_foreign_key(
        "fk_extension_agent_kebele_woreda",
        "extension_agents",
        "geography_kebeles",
        ["kebele_id", "woreda_id"],
        ["id", "woreda_id"],
    )
    op.create_index("ix_extension_agents_kebele_id", "extension_agents", ["kebele_id"])
    op.add_column(
        "extension_agent_assignment_history",
        sa.Column("previous_kebele_id", sa.String(length=32), nullable=True),
    )
    op.add_column(
        "extension_agent_assignment_history",
        sa.Column("new_kebele_id", sa.String(length=32), nullable=True),
    )
    op.create_foreign_key(
        "fk_extension_agent_assignment_history_previous_kebele",
        "extension_agent_assignment_history",
        "geography_kebeles",
        ["previous_kebele_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_foreign_key(
        "fk_extension_agent_assignment_history_new_kebele",
        "extension_agent_assignment_history",
        "geography_kebeles",
        ["new_kebele_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_foreign_key(
        "fk_agent_history_previous_kebele_woreda",
        "extension_agent_assignment_history",
        "geography_kebeles",
        ["previous_kebele_id", "previous_woreda_id"],
        ["id", "woreda_id"],
    )
    op.create_foreign_key(
        "fk_agent_history_new_kebele_woreda",
        "extension_agent_assignment_history",
        "geography_kebeles",
        ["new_kebele_id", "new_woreda_id"],
        ["id", "woreda_id"],
    )


def downgrade():
    op.drop_constraint(
        "fk_agent_history_new_kebele_woreda",
        "extension_agent_assignment_history",
        type_="foreignkey",
    )
    op.drop_constraint(
        "fk_agent_history_previous_kebele_woreda",
        "extension_agent_assignment_history",
        type_="foreignkey",
    )
    op.drop_constraint(
        "fk_extension_agent_assignment_history_new_kebele",
        "extension_agent_assignment_history",
        type_="foreignkey",
    )
    op.drop_constraint(
        "fk_extension_agent_assignment_history_previous_kebele",
        "extension_agent_assignment_history",
        type_="foreignkey",
    )
    op.drop_column("extension_agent_assignment_history", "new_kebele_id")
    op.drop_column("extension_agent_assignment_history", "previous_kebele_id")

    op.drop_index("ix_extension_agents_kebele_id", table_name="extension_agents")
    op.drop_constraint(
        "fk_extension_agent_kebele_woreda", "extension_agents", type_="foreignkey"
    )
    op.drop_constraint(
        "fk_extension_agents_kebele_id", "extension_agents", type_="foreignkey"
    )
    op.drop_column("extension_agents", "kebele_id")

    op.drop_index("ix_farmer_profiles_kebele_id", table_name="farmer_profiles")
    op.drop_constraint(
        "fk_farmer_profiles_kebele_id", "farmer_profiles", type_="foreignkey"
    )
    op.drop_column("farmer_profiles", "kebele_id")
    op.drop_index("ix_geography_kebeles_woreda_id", table_name="geography_kebeles")
    op.drop_table("geography_kebeles")
