from __future__ import annotations

from datetime import datetime, timezone

from backend.app.extensions import db


class ExtensionAgentAssignmentHistory(db.Model):
    __tablename__ = "extension_agent_assignment_history"
    __table_args__ = (
        db.ForeignKeyConstraint(
            ["previous_kebele_id", "previous_woreda_id"],
            ["geography_kebeles.id", "geography_kebeles.woreda_id"],
            name="fk_agent_history_previous_kebele_woreda",
        ),
        db.ForeignKeyConstraint(
            ["new_kebele_id", "new_woreda_id"],
            ["geography_kebeles.id", "geography_kebeles.woreda_id"],
            name="fk_agent_history_new_kebele_woreda",
        ),
    )

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer,
        db.ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    previous_woreda_id = db.Column(
        db.String(32),
        db.ForeignKey("geography_woredas.id", ondelete="RESTRICT"),
        nullable=True,
    )
    new_woreda_id = db.Column(
        db.String(32),
        db.ForeignKey("geography_woredas.id", ondelete="RESTRICT"),
        nullable=False,
    )
    previous_kebele_id = db.Column(
        db.String(32),
        db.ForeignKey("geography_kebeles.id", name="fk_extension_agent_assignment_history_previous_kebele", ondelete="RESTRICT"),
        nullable=True,
    )
    new_kebele_id = db.Column(
        db.String(32),
        db.ForeignKey("geography_kebeles.id", name="fk_extension_agent_assignment_history_new_kebele", ondelete="RESTRICT"),
        nullable=True,
    )
    changed_by_admin_id = db.Column(
        db.Integer,
        db.ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=True,
    )
    changed_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=db.func.now(),
    )

    agent = db.relationship("User", foreign_keys=[user_id])
    changed_by_admin = db.relationship("User", foreign_keys=[changed_by_admin_id])
    previous_woreda = db.relationship(
        "GeographyWoreda",
        foreign_keys=[previous_woreda_id],
    )
    new_woreda = db.relationship(
        "GeographyWoreda",
        foreign_keys=[new_woreda_id],
    )
    previous_kebele = db.relationship(
        "GeographyKebele",
        foreign_keys=[previous_kebele_id],
    )
    new_kebele = db.relationship(
        "GeographyKebele",
        foreign_keys=[new_kebele_id],
    )
