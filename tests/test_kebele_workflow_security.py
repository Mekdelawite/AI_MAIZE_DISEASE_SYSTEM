from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
import uuid

import pytest
from flask_jwt_extended import create_access_token

from backend.app.extensions import db
from backend.app.models.administrative_division import GeographyKebele, GeographyRegion, GeographyWoreda, GeographyZone
from backend.app.models.user import User
from backend.app.services.kebele_registry_service import (
    KebeleRegistryError,
    create_or_get_verified_kebele,
    find_or_create_farmer_request,
    review_kebele_request,
)


def _geo(prefix):
    region = GeographyRegion(id=f"r-{prefix}", name_en=f"Region {prefix}")
    zone = GeographyZone(id=f"z-{prefix}", region_id=region.id, name_en=f"Zone {prefix}")
    woreda = GeographyWoreda(id=f"w-{prefix}", zone_id=zone.id, name_en=f"Woreda {prefix}")
    db.session.add_all([region, zone, woreda])
    return woreda


def _admin():
    user = User(phone_number=f"09{uuid.uuid4().int % 10**8:08d}", full_name="Kebele Reviewer", role="admin", password_hash="unused")
    db.session.add(user)
    db.session.flush()
    return user


def _headers(user):
    token = create_access_token(identity=str(user.id), additional_claims={"role": user.role})
    return {"Authorization": f"Bearer {token}"}


def test_pending_request_reuse_and_cross_woreda_independence(app, database):
    first = _geo("reuse-a")
    second = _geo("reuse-b")
    db.session.commit()
    one, created = find_or_create_farmer_request(name="  New   Kebele ", woreda_id=first.id)
    db.session.commit()
    reused, created_again = find_or_create_farmer_request(name="new kebele", woreda_id=first.id)
    separate, created_other = find_or_create_farmer_request(name="NEW KEBELE", woreda_id=second.id)
    assert created and not created_again and created_other
    assert reused.id == one.id
    assert separate.id != one.id and separate.woreda_id == second.id
    assert one.verification_status == "pending"


def test_rejection_reason_and_audit_are_persisted(client, database):
    woreda = _geo("reject")
    admin = _admin()
    request, _ = find_or_create_farmer_request(name="Requested Place", woreda_id=woreda.id)
    db.session.commit()
    response = client.patch(f"/api/admin/kebele-requests/{request.id}", headers=_headers(admin), json={"decision": "rejected", "verification_notes": "Not an official Kebele"})
    assert response.status_code == 200
    db.session.expire_all()
    saved = db.session.get(GeographyKebele, request.id)
    assert saved.verification_status == "rejected"
    assert saved.reviewed_by_user_id == admin.id
    assert saved.reviewed_at is not None
    assert saved.verification_notes == "Not an official Kebele"


def test_rejection_requires_reason_and_non_admin_cannot_review(client, database):
    woreda = _geo("auth")
    admin = _admin()
    farmer = User(phone_number="09900000001", full_name="Farmer", role="farmer", password_hash="unused")
    db.session.add(farmer)
    request, _ = find_or_create_farmer_request(name="Request Place", woreda_id=woreda.id)
    db.session.commit()
    path = f"/api/admin/kebele-requests/{request.id}"
    assert client.patch(path, headers=_headers(farmer), json={"decision": "verified"}).status_code == 403
    assert client.patch(path, headers=_headers(admin), json={"decision": "rejected"}).status_code == 400
    assert db.session.get(GeographyKebele, request.id).verification_status == "pending"


def test_duplicate_approval_is_rejected_and_second_review_is_blocked(database):
    woreda = _geo("duplicate")
    db.session.add(GeographyKebele(id="verified-dupe", woreda_id=woreda.id, name_en="Green Valley", verification_status="verified"))
    request = GeographyKebele(id="pending-dupe", woreda_id=woreda.id, name_en="green valley", normalized_name="green valley", requested_name="green valley", verification_status="pending")
    db.session.add(request)
    db.session.commit()
    with pytest.raises(KebeleRegistryError, match="verified Kebele"):
        review_kebele_request(kebele_id=request.id, admin_id=1, decision="verified")
    db.session.rollback()
    assert db.session.get(GeographyKebele, request.id).verification_status == "pending"


@pytest.mark.parametrize("status", ["pending", "rejected"])
def test_unverified_kebele_cannot_be_reused_for_agent_assignment(database, status):
    woreda = _geo(f"agent-{status}")
    db.session.add(GeographyKebele(id=f"agent-{status}-kebele", woreda_id=woreda.id, name_en="Requested Place", verification_status=status))
    db.session.commit()
    with pytest.raises(KebeleRegistryError):
        create_or_get_verified_kebele(name="Requested Place", woreda_id=woreda.id, admin_id=1)
    db.session.rollback()


def test_postgresql_concurrent_duplicate_approvals_serialize(app, database):
    woreda = _geo("parallel")
    first, _ = find_or_create_farmer_request(name="Concurrent Place", woreda_id=woreda.id)
    second = GeographyKebele(id="parallel-second", woreda_id=woreda.id, name_en=" concurrent   place ", verification_status="pending", normalized_name="concurrent place", requested_name="concurrent place")
    db.session.add(second)
    admin = _admin()
    db.session.commit()
    gate = Barrier(2)

    def approve(kebele_id):
        with app.app_context():
            gate.wait(timeout=10)
            try:
                review_kebele_request(kebele_id=kebele_id, admin_id=admin.id, decision="verified")
                db.session.commit()
                return "approved"
            except KebeleRegistryError:
                db.session.rollback()
                return "duplicate-blocked"
            finally:
                db.session.remove()

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(approve, [first.id, second.id]))
    assert sorted(outcomes) == ["approved", "duplicate-blocked"]
    db.session.expire_all()
    verified = GeographyKebele.query.filter_by(woreda_id=woreda.id, normalized_name="concurrent place", verification_status="verified").count()
    assert verified == 1
    approved = GeographyKebele.query.filter_by(woreda_id=woreda.id, normalized_name="concurrent place", verification_status="verified").one()
    assert approved.reviewed_by_user_id == admin.id
    assert approved.reviewed_at is not None and approved.verified_at is not None


def test_review_route_rolls_back_unexpected_mid_transaction_failure(client, database, monkeypatch):
    from backend.app.routes import admin as admin_routes

    woreda = _geo("rollback")
    admin = _admin()
    request, _ = find_or_create_farmer_request(name="Rollback Place", woreda_id=woreda.id)
    db.session.commit()

    def fail_after_mutation(**kwargs):
        record = db.session.get(GeographyKebele, kwargs["kebele_id"])
        record.verification_status = "verified"
        record.reviewed_by_user_id = kwargs["admin_id"]
        db.session.flush()
        raise RuntimeError("simulated failure after status mutation")

    monkeypatch.setattr(admin_routes, "review_kebele_request", fail_after_mutation)
    response = client.patch(f"/api/admin/kebele-requests/{request.id}", headers=_headers(admin), json={"decision": "verified"})
    assert response.status_code == 500
    db.session.expire_all()
    saved = db.session.get(GeographyKebele, request.id)
    assert saved.verification_status == "pending"
    assert saved.reviewed_by_user_id is None
