"""Canonical, audited Kebele creation and review operations."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from backend.app.extensions import db
from backend.app.models.administrative_division import GeographyKebele, GeographyWoreda
from backend.app.models.extension_agent import ExtensionAgent
from backend.app.models.extension_agent_assignment_history import ExtensionAgentAssignmentHistory
from backend.app.models.farmer_profile import FarmerProfile


class KebeleRegistryError(ValueError):
    """A Kebele request cannot be safely created, reviewed, or merged."""


def normalize_kebele_name(value: str) -> str:
    return " ".join(value.split()).casefold()


def validate_kebele_name(value: object, *, maximum_length: int = 50) -> tuple[str, str]:
    if not isinstance(value, str):
        raise KebeleRegistryError("Kebele name must be text.")
    name = " ".join(value.split())
    normalized = normalize_kebele_name(name)
    if not normalized:
        raise KebeleRegistryError("Kebele name is required.")
    if len(name) > maximum_length:
        raise KebeleRegistryError(f"Kebele name must not exceed {maximum_length} characters.")
    if normalized in {"-", "--", "unknown", "n/a", "na", "none", "null", "0"}:
        raise KebeleRegistryError("Enter a valid Kebele name.")
    return name, normalized


def _matching_kebeles(woreda_id: str, normalized_name: str) -> list[GeographyKebele]:
    return GeographyKebele.query.filter_by(
        woreda_id=woreda_id,
        normalized_name=normalized_name,
    ).order_by(GeographyKebele.id).all()


def find_or_create_farmer_request(
    *,
    name: str,
    woreda_id: str,
    created_by_user_id: int | None = None,
) -> tuple[GeographyKebele, bool]:
    """Return a verified match or persist a pending Kebele request in-session."""
    cleaned_name, normalized_name = validate_kebele_name(name)
    if len(name.strip()) > 50:
        raise KebeleRegistryError("Kebele request must not exceed 50 characters.")
    woreda = GeographyWoreda.query.filter_by(id=woreda_id).with_for_update().first()
    if woreda is None:
        raise KebeleRegistryError("Selected Woreda does not exist.")
    matches = _matching_kebeles(woreda.id, normalized_name)
    if len(matches) > 1:
        raise KebeleRegistryError("This Kebele name has duplicate records in the selected Woreda. Ask an administrator to review them.")
    if matches:
        existing = matches[0]
        if existing.verification_status == "rejected":
            raise KebeleRegistryError("This Kebele request was rejected. Contact an administrator before registering it again.")
        return existing, False
    kebele = GeographyKebele(
        id=uuid.uuid4().hex,
        woreda_id=woreda.id,
        name_en=cleaned_name,
        normalized_name=normalized_name,
        requested_name=name.strip(),
        verification_status="pending",
        created_by_user_id=created_by_user_id,
    )
    db.session.add(kebele)
    db.session.flush()
    return kebele, True


def create_or_get_verified_kebele(
    *,
    name: str,
    woreda_id: str,
    admin_id: int,
) -> tuple[GeographyKebele, bool]:
    """Create a verified admin-entered Kebele or return its existing verified ID."""
    cleaned_name, normalized_name = validate_kebele_name(name, maximum_length=120)
    woreda = GeographyWoreda.query.filter_by(id=woreda_id).with_for_update().first()
    if woreda is None:
        raise KebeleRegistryError("Selected Woreda does not exist.")
    matches = _matching_kebeles(woreda.id, normalized_name)
    if len(matches) > 1:
        raise KebeleRegistryError("Duplicate Kebele records exist in this Woreda. Resolve them before assigning an agent.")
    if matches:
        existing = matches[0]
        if existing.verification_status == "verified":
            return existing, False
        if existing.verification_status == "pending":
            raise KebeleRegistryError("A farmer has already requested this Kebele. Review and verify that request before assigning an agent.")
        raise KebeleRegistryError("This Kebele name has a rejected request. Review it before creating another record.")
    now = datetime.now(timezone.utc)
    kebele = GeographyKebele(
        id=uuid.uuid4().hex,
        woreda_id=woreda.id,
        name_en=cleaned_name,
        normalized_name=normalized_name,
        verification_status="verified",
        created_by_user_id=admin_id,
        reviewed_by_user_id=admin_id,
        reviewed_at=now,
        verified_at=now,
    )
    db.session.add(kebele)
    db.session.flush()
    return kebele, True


def list_pending_kebele_requests() -> list[GeographyKebele]:
    """Return pending requests with their full parent hierarchy available."""
    return (
        GeographyKebele.query.filter_by(verification_status="pending")
        .join(GeographyWoreda)
        .order_by(GeographyKebele.woreda_id, GeographyKebele.normalized_name)
        .all()
    )


def review_kebele_request(
    *,
    kebele_id: str,
    admin_id: int,
    decision: str,
    verification_notes: str | None = None,
    canonical_kebele_id: str | None = None,
    expected_farmer_count: int | None = None,
    expected_agent_count: int | None = None,
) -> dict[str, int | str | bool]:
    """Verify/reject a request or explicitly merge it into a verified same-Woreda Kebele."""
    if decision not in {"verified", "rejected"}:
        raise KebeleRegistryError("Decision must be verified or rejected.")
    request_record = GeographyKebele.query.filter_by(id=kebele_id).with_for_update().first()
    if request_record is None:
        raise KebeleRegistryError("Kebele request not found.")
    if request_record.verification_status != "pending":
        raise KebeleRegistryError("Only pending Kebele requests can be reviewed.")
    note = (verification_notes or "").strip() or None
    if decision == "rejected" and not note:
        raise KebeleRegistryError("A rejection reason is required.")
    if note and len(note) > 500:
        raise KebeleRegistryError("Review notes must not exceed 500 characters.")

    # Serialize reviews within a Woreda, then re-check normalized duplicates
    # before approval so two pending spellings cannot both become verified.
    woreda = GeographyWoreda.query.filter_by(id=request_record.woreda_id).with_for_update().first()
    if woreda is None:
        raise KebeleRegistryError("The request's Woreda no longer exists.")
    if decision == "verified" and not canonical_kebele_id:
        duplicate = GeographyKebele.query.filter(
            GeographyKebele.woreda_id == woreda.id,
            GeographyKebele.normalized_name == request_record.normalized_name,
            GeographyKebele.verification_status == "verified",
            GeographyKebele.id != request_record.id,
        ).with_for_update().first()
        if duplicate:
            raise KebeleRegistryError(
                f"A verified Kebele with this name already exists ({duplicate.id}). Merge or reject this request."
            )

    farmers = FarmerProfile.query.filter_by(kebele_id=request_record.id).with_for_update().all()
    agents = ExtensionAgent.query.filter_by(kebele_id=request_record.id).with_for_update().all()
    if canonical_kebele_id:
        canonical = GeographyKebele.query.filter_by(id=canonical_kebele_id).with_for_update().first()
        if (
            decision != "verified"
            or canonical is None
            or canonical.verification_status != "verified"
            or canonical.id == request_record.id
            or canonical.woreda_id != request_record.woreda_id
        ):
            raise KebeleRegistryError("Merge target must be a different verified Kebele in the same Woreda.")
        if expected_farmer_count != len(farmers) or expected_agent_count != len(agents):
            raise KebeleRegistryError("Assignments changed since review. Reload the request and review affected accounts again.")
        woreda = canonical.woreda
        region = woreda.zone.region
        for profile in farmers:
            profile.kebele_id = canonical.id
            profile.kebele = canonical.name_en
            profile.woreda = woreda.name_en
            profile.region = region.name_en
        for agent in agents:
            db.session.add(ExtensionAgentAssignmentHistory(
                user_id=agent.user_id,
                previous_woreda_id=agent.woreda_id,
                new_woreda_id=agent.woreda_id,
                previous_kebele_id=request_record.id,
                new_kebele_id=canonical.id,
                changed_by_admin_id=admin_id,
            ))
            agent.kebele_id = canonical.id
        request_record.verification_status = "rejected"
        request_record.merged_into_kebele_id = canonical.id
        request_record.verification_notes = note or f"Merged into Kebele {canonical.id} after assignment review."
    else:
        request_record.verification_status = decision
        request_record.verification_notes = note
        if decision == "verified":
            request_record.verified_at = datetime.now(timezone.utc)
    request_record.reviewed_by_user_id = admin_id
    request_record.reviewed_at = datetime.now(timezone.utc)
    db.session.flush()
    return {
        "farmer_count": len(farmers),
        "agent_count": len(agents),
        "merged": bool(canonical_kebele_id),
        "verification_status": request_record.verification_status,
    }
