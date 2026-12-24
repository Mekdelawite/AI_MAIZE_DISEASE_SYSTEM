"""Add community attachment metadata and private farmer-agent messaging."""

from alembic import op
import sqlalchemy as sa


revision = "20261115_private_communication"
down_revision = "20261114_kebele"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("discussion_posts", sa.Column("target_kebele_id", sa.String(length=32), nullable=True))
    op.create_foreign_key(
        "fk_discussion_posts_target_kebele_id", "discussion_posts", "geography_kebeles",
        ["target_kebele_id"], ["id"], ondelete="SET NULL",
    )
    op.create_index("ix_discussion_posts_target_kebele_id", "discussion_posts", ["target_kebele_id"])
    op.add_column("discussion_posts", sa.Column("attachment_path", sa.String(length=500), nullable=True))
    op.add_column("discussion_posts", sa.Column("attachment_name", sa.String(length=255), nullable=True))
    op.add_column("discussion_posts", sa.Column("attachment_mime_type", sa.String(length=120), nullable=True))
    op.add_column("discussion_posts", sa.Column("attachment_size", sa.Integer(), nullable=True))

    op.create_table(
        "private_conversations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("farmer_id", sa.Integer(), nullable=False),
        sa.Column("extension_agent_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["farmer_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["extension_agent_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("farmer_id", "extension_agent_id", name="uq_private_conversation_participants"),
    )
    op.create_index("ix_private_conversations_farmer_updated", "private_conversations", ["farmer_id", "updated_at"])
    op.create_index("ix_private_conversations_agent_updated", "private_conversations", ["extension_agent_id", "updated_at"])

    op.create_table(
        "private_messages",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("conversation_id", sa.Integer(), nullable=False),
        sa.Column("sender_id", sa.Integer(), nullable=False),
        sa.Column("recipient_id", sa.Integer(), nullable=False),
        sa.Column("client_message_id", sa.String(length=80), nullable=False),
        sa.Column("content", sa.Text(), nullable=True),
        sa.Column("attachment_path", sa.String(length=500), nullable=True),
        sa.Column("attachment_name", sa.String(length=255), nullable=True),
        sa.Column("attachment_mime_type", sa.String(length=120), nullable=True),
        sa.Column("attachment_kind", sa.String(length=16), nullable=True),
        sa.Column("attachment_size", sa.Integer(), nullable=True),
        sa.Column("notification_created", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["conversation_id"], ["private_conversations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["sender_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["recipient_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("sender_id", "client_message_id", name="uq_private_message_idempotency"),
    )
    op.create_index("ix_private_messages_conversation_created", "private_messages", ["conversation_id", "created_at"])
    op.create_index("ix_private_messages_recipient_read", "private_messages", ["recipient_id", "read_at"])

    op.add_column("farmer_notifications", sa.Column("conversation_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_farmer_notifications_conversation_id", "farmer_notifications", "private_conversations",
        ["conversation_id"], ["id"], ondelete="CASCADE",
    )
    op.create_index("ix_farmer_notifications_conversation_id", "farmer_notifications", ["conversation_id"])


def downgrade():
    op.drop_index("ix_farmer_notifications_conversation_id", table_name="farmer_notifications")
    op.drop_constraint("fk_farmer_notifications_conversation_id", "farmer_notifications", type_="foreignkey")
    op.drop_column("farmer_notifications", "conversation_id")
    op.drop_index("ix_private_messages_recipient_read", table_name="private_messages")
    op.drop_index("ix_private_messages_conversation_created", table_name="private_messages")
    op.drop_table("private_messages")
    op.drop_index("ix_private_conversations_agent_updated", table_name="private_conversations")
    op.drop_index("ix_private_conversations_farmer_updated", table_name="private_conversations")
    op.drop_table("private_conversations")
    op.drop_column("discussion_posts", "attachment_size")
    op.drop_column("discussion_posts", "attachment_mime_type")
    op.drop_column("discussion_posts", "attachment_name")
    op.drop_column("discussion_posts", "attachment_path")
    op.drop_index("ix_discussion_posts_target_kebele_id", table_name="discussion_posts")
    op.drop_constraint("fk_discussion_posts_target_kebele_id", "discussion_posts", type_="foreignkey")
    op.drop_column("discussion_posts", "target_kebele_id")
