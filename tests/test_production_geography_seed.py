import pytest

from backend.app.extensions import db
from backend.app.models import GeographyRegion, GeographyZone, GeographyWoreda, GeographyKebele
from backend.scripts.import_geography import GeographyImportError
from backend.scripts.seed_production_geography import seed


def geography():
    return {
        "regions": [{"id": "r1", "name_en": "Amhara", "name_local": None, "parent_id": None}],
        "zones": [{"id": "z1", "name_en": "Zone A", "name_local": None, "parent_id": "r1"}],
        "woredas": [{"id": "w1", "name_en": "Woreda A", "name_local": None, "parent_id": "z1"}],
        "kebeles": [{"id": "k1", "name_en": "Kebele A", "name_local": None, "parent_id": "w1"}],
    }


def test_preview_and_additive_seed_are_idempotent(database):
    data = geography()
    assert seed(data)["regions"]["insert"] == 1
    assert GeographyRegion.query.count() == 0
    assert seed(data, apply=True, reviewed_kebeles=True)["kebeles"]["inserted"] == 1
    db.session.commit()
    again = seed(data, apply=True, reviewed_kebeles=True)
    db.session.commit()
    assert all(again[level]["unchanged"] == 1 for level in data)
    assert db.session.get(GeographyZone, "z1").region_id == "r1"
    assert db.session.get(GeographyWoreda, "w1").zone_id == "z1"
    assert db.session.get(GeographyKebele, "k1").verification_status == "verified"


def test_seed_rejects_conflicts_and_rolls_back(database):
    db.session.add(GeographyRegion(id="r1", name_en="Existing"))
    db.session.commit()
    data = geography()
    with pytest.raises(GeographyImportError, match="Conflicting"):
        seed(data, apply=True)
    assert db.session.get(GeographyRegion, "r1").name_en == "Existing"
    assert GeographyZone.query.count() == 0


def test_seed_preserves_existing_kebele_status(database):
    seed(geography(), apply=True)
    db.session.commit()
    seed(geography(), apply=True, reviewed_kebeles=True)
    db.session.commit()
    assert db.session.get(GeographyKebele, "k1").verification_status == "pending"


def test_empty_region_database_returns_empty_list(client, database):
    response = client.get("/api/auth/geography?level=regions")
    assert response.status_code == 200
    assert response.get_json()["data"] == []
