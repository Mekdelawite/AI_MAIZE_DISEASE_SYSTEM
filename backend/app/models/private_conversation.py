

from __future__ import annotations

from datetime import datetime, timezone

from backend.app.extensions import db


class PrivateConversation(db.Model):
    __tablename__ = "private_conversations"
    __table_args__ = (
        db.UniqueConstraint("farmer_id", "extension_agent_id", name="uq_private_conversation_participants"),
        db.Index("ix_private_conversations_farmer_updated", "farmer_id", "updated_at"),
        db.Index("ix_private_conversations_agent_updated", "extension_agent_id", "updated_at"),
    )

    id = db.Column(db.Integer, primary_key=True)
    farmer_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    extension_agent_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc), server_default=db.func.now())
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc), server_default=db.func.now())

    farmer = db.relationship("User", foreign_keys=[farmer_id])
    extension_agent = db.relationship("User", foreign_keys=[extension_agent_id])


class PrivateMessage(db.Model):
    __tablename__ = "private_messages"
    __table_args__ = (
        db.UniqueConstraint("sender_id", "client_message_id", name="uq_private_message_idempotency"),
        db.Index("ix_private_messages_conversation_created", "conversation_id", "created_at"),
        db.Index("ix_private_messages_recipient_read", "recipient_id", "read_at"),
    )

    id = db.Column(db.Integer, primary_key=True)
    conversation_id = db.Column(db.Integer, db.ForeignKey("private_conversations.id", ondelete="CASCADE"), nullable=False)
    sender_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    recipient_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    client_message_id = db.Column(db.String(80), nullable=False)
    content = db.Column(db.Text, nullable=True)
    attachment_path = db.Column(db.String(500), nullable=True)
    attachment_name = db.Column(db.String(255), nullable=True)
    attachment_mime_type = db.Column(db.String(120), nullable=True)
    attachment_kind = db.Column(db.String(16), nullable=True)
    attachment_size = db.Column(db.Integer, nullable=True)
    notification_created = db.Column(db.Boolean, nullable=False, default=False, server_default=db.false())
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc), server_default=db.func.now())
    delivered_at = db.Column(db.DateTime(timezone=True), nullable=True)
    read_at = db.Column(db.DateTime(timezone=True), nullable=True)

    conversation = db.relationship("PrivateConversation", backref=db.backref("messages", lazy=True, cascade="all, delete-orphan"))
    sender = db.relationship("User", foreign_keys=[sender_id])
    recipient = db.relationship("User", foreign_keys=[recipient_id])
