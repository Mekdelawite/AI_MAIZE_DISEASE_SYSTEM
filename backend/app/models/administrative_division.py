from __future__ import annotations

from sqlalchemy import event

from backend.app.extensions import db


class GeographyRegion(db.Model):
    __tablename__ = "geography_regions"

    id = db.Column(db.String(32), primary_key=True)
    name_en = db.Column(db.String(120), nullable=False, unique=True)
    name_local = db.Column(db.String(120), nullable=True)

    zones = db.relationship("GeographyZone", back_populates="region")


class GeographyZone(db.Model):
    __tablename__ = "geography_zones"
    __table_args__ = (
        db.UniqueConstraint("region_id", "name_en", name="uq_geography_zone_region_name"),
        db.UniqueConstraint("id", "region_id", name="uq_geography_zone_id_region"),
    )

    id = db.Column(db.String(32), primary_key=True)
    region_id = db.Column(
        db.String(32),
        db.ForeignKey("geography_regions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    name_en = db.Column(db.String(120), nullable=False)
    name_local = db.Column(db.String(120), nullable=True)

    region = db.relationship("GeographyRegion", back_populates="zones")
    woredas = db.relationship("GeographyWoreda", back_populates="zone")


class GeographyWoreda(db.Model):
    __tablename__ = "geography_woredas"
    __table_args__ = (
        db.UniqueConstraint("zone_id", "name_en", name="uq_geography_woreda_zone_name"),
        db.UniqueConstraint("id", "zone_id", name="uq_geography_woreda_id_zone"),
    )

    id = db.Column(db.String(32), primary_key=True)
    zone_id = db.Column(
        db.String(32),
        db.ForeignKey("geography_zones.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    name_en = db.Column(db.String(120), nullable=False)
    name_local = db.Column(db.String(120), nullable=True)

    zone = db.relationship("GeographyZone", back_populates="woredas")
    kebeles = db.relationship("GeographyKebele", back_populates="woreda")


class GeographyKebele(db.Model):
    __tablename__ = "geography_kebeles"
    __table_args__ = (
        db.UniqueConstraint("woreda_id", "name_en", name="uq_geography_kebele_woreda_name"),
        db.UniqueConstraint("id", "woreda_id", name="uq_geography_kebele_id_woreda"),
        db.CheckConstraint(
            "verification_status IN ('pending', 'verified', 'rejected')",
            name="ck_geography_kebele_verification_status",
        ),
        db.Index("ix_geography_kebeles_woreda_normalized", "woreda_id", "normalized_name"),
        db.Index("ix_geography_kebeles_status_woreda", "verification_status", "woreda_id"),
    )

    id = db.Column(db.String(32), primary_key=True)
    woreda_id = db.Column(
        db.String(32),
        db.ForeignKey("geography_woredas.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    name_en = db.Column(db.String(120), nullable=False)
    name_local = db.Column(db.String(120), nullable=True)
    normalized_name = db.Column(db.String(120), nullable=False, index=True)
    verification_status = db.Column(
        db.String(16), nullable=False, default="pending", server_default="pending"
    )
    requested_name = db.Column(db.String(50), nullable=True)
    created_by_user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    reviewed_by_user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at = db.Column(db.DateTime(timezone=True), nullable=True)
    verified_at = db.Column(db.DateTime(timezone=True), nullable=True)
    verification_notes = db.Column(db.String(500), nullable=True)
    merged_into_kebele_id = db.Column(
        db.String(32), db.ForeignKey("geography_kebeles.id", ondelete="RESTRICT"), nullable=True
    )

    woreda = db.relationship("GeographyWoreda", back_populates="kebeles")
    created_by = db.relationship("User", foreign_keys=[created_by_user_id])
    reviewed_by = db.relationship("User", foreign_keys=[reviewed_by_user_id])


@event.listens_for(GeographyKebele, "before_insert")
@event.listens_for(GeographyKebele, "before_update")
def _set_normalized_kebele_name(_mapper, _connection, target):
    if isinstance(target.name_en, str):
        target.name_en = " ".join(target.name_en.split())
        target.normalized_name = target.name_en.casefold()
