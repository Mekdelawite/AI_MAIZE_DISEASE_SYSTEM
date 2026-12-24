from backend.app.extensions import db
from backend.app.models.administrative_division import (
    GeographyRegion,
    GeographyKebele,
    GeographyWoreda,
    GeographyZone,
)


def test_public_geography_returns_database_ids_and_parent_links(client, database):
    region = GeographyRegion(id="db-region-1", name_en="Amhara", name_local="አማራ")
    zone = GeographyZone(
        id="db-zone-1", region_id=region.id, name_en="Bahir Dar", name_local="ባህር ዳር"
    )
    woreda = GeographyWoreda(
        id="db-woreda-1", zone_id=zone.id, name_en="Bahir Dar Zuria"
    )
    kebele = GeographyKebele(id="db-kebele-1", woreda_id=woreda.id, name_en="Kebele 01", verification_status="verified")
    other_woreda = GeographyWoreda(
        id="db-woreda-2", zone_id=zone.id, name_en="Mecha"
    )
    other_kebele = GeographyKebele(
        id="db-kebele-2", woreda_id=other_woreda.id, name_en="Kebele 02", verification_status="verified"
    )
    db.session.add_all([region, zone, woreda, kebele, other_woreda, other_kebele])
    db.session.commit()

    regions = client.get("/api/auth/geography?level=regions")
    zones = client.get(f"/api/auth/geography?level=zones&parent_id={region.id}")
    woredas = client.get(f"/api/auth/geography?level=woredas&parent_id={zone.id}")
    kebeles = client.get(f"/api/auth/geography?level=kebeles&parent_id={woreda.id}")
    other_woredas_kebeles = client.get(
        f"/api/auth/geography?level=kebeles&parent_id={other_woreda.id}"
    )

    assert (
        regions.status_code
        == zones.status_code
        == woredas.status_code
        == kebeles.status_code
        == other_woredas_kebeles.status_code
        == 200
    )
    assert regions.get_json()["data"] == [
        {"id": region.id, "name_en": region.name_en, "name_local": region.name_local}
    ]
    assert zones.get_json()["data"] == [
        {
            "id": zone.id,
            "name_en": zone.name_en,
            "name_local": zone.name_local,
            "parent_id": region.id,
        }
    ]
    assert woredas.get_json()["data"] == [
        {
            "id": woreda.id,
            "name_en": woreda.name_en,
            "name_local": woreda.name_local,
            "parent_id": zone.id,
        },
        {
            "id": other_woreda.id,
            "name_en": other_woreda.name_en,
            "name_local": other_woreda.name_local,
            "parent_id": zone.id,
        },
    ]
    assert kebeles.get_json()["data"] == [
        {"id": kebele.id, "name_en": kebele.name_en, "name_local": None, "parent_id": woreda.id}
    ]
    assert other_woredas_kebeles.get_json()["data"] == [
        {
            "id": other_kebele.id,
            "name_en": other_kebele.name_en,
            "name_local": None,
            "parent_id": other_woreda.id,
        }
    ]


def test_public_geography_rejects_invalid_or_missing_parameters(client, database):
    invalid_level = client.get("/api/auth/geography?level=unknown")
    missing_level = client.get("/api/auth/geography")
    missing_zone_parent = client.get("/api/auth/geography?level=zones")
    invalid_zone_parent = client.get("/api/auth/geography?level=zones&parent_id=missing-region")
    missing_woreda_parent = client.get("/api/auth/geography?level=woredas")
    invalid_woreda_parent = client.get("/api/auth/geography?level=woredas&parent_id=missing-zone")
    missing_kebele_parent = client.get("/api/auth/geography?level=kebeles")
    invalid_kebele_parent = client.get("/api/auth/geography?level=kebeles&parent_id=missing-woreda")

    assert invalid_level.status_code == 400
    assert invalid_level.get_json()["error"]["code"] == "INVALID_GEOGRAPHY_LEVEL"
    assert missing_level.status_code == 400
    assert missing_level.get_json()["error"]["code"] == "INVALID_GEOGRAPHY_LEVEL"
    assert missing_zone_parent.status_code == 400
    assert missing_zone_parent.get_json()["error"]["code"] == "MISSING_GEOGRAPHY_PARENT"
    assert invalid_zone_parent.status_code == 400
    assert invalid_zone_parent.get_json()["error"]["code"] == "INVALID_GEOGRAPHY_PARENT"
    assert missing_woreda_parent.status_code == 400
    assert missing_woreda_parent.get_json()["error"]["code"] == "MISSING_GEOGRAPHY_PARENT"
    assert invalid_woreda_parent.status_code == 400
    assert invalid_woreda_parent.get_json()["error"]["code"] == "INVALID_GEOGRAPHY_PARENT"
    assert missing_kebele_parent.status_code == 400
    assert missing_kebele_parent.get_json()["error"]["code"] == "MISSING_GEOGRAPHY_PARENT"
    assert invalid_kebele_parent.status_code == 400
    assert invalid_kebele_parent.get_json()["error"]["code"] == "INVALID_GEOGRAPHY_PARENT"


def test_public_geography_is_read_only(client):
    assert client.post("/api/auth/geography", json={}).status_code == 405


def test_admin_geography_remains_protected_and_supports_kebeles(client, database):
    from flask_jwt_extended import create_access_token
    from backend.app.models.user import User

    region = GeographyRegion(id="protected-region", name_en="Amhara")
    zone = GeographyZone(id="protected-zone", region_id=region.id, name_en="Bahir Dar")
    woreda = GeographyWoreda(id="protected-woreda", zone_id=zone.id, name_en="Test Woreda")
    kebele = GeographyKebele(id="protected-kebele", woreda_id=woreda.id, name_en="Test Kebele", verification_status="verified")
    admin = User(phone_number="0900000001", full_name="Admin Test", role="admin", password_hash="unused")
    farmer = User(phone_number="0900000002", full_name="Farmer Test", role="farmer", password_hash="unused")
    db.session.add_all([region, zone, woreda, kebele, admin, farmer])
    db.session.flush()

    def headers(user):
        token = create_access_token(identity=str(user.id), additional_claims={"role": user.role})
        return {"Authorization": f"Bearer {token}"}

    path = f"/api/admin/extension-agent-geography?level=kebeles&parent_id={woreda.id}"
    assert client.get(path).status_code == 401
    assert client.get(path, headers=headers(farmer)).status_code == 403
    response = client.get(path, headers=headers(admin))
    assert response.status_code == 200
    assert response.get_json()["data"] == [
        {"id": kebele.id, "name_en": kebele.name_en, "name_local": None, "parent_id": woreda.id}
    ]
