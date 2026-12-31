from copy import deepcopy

import pytest

from backend.app.extensions import db
from backend.app.models import (
    ExtensionAgent,
    ExtensionAgentAssignmentHistory,
    FarmerProfile,
    GeographyKebele,
    GeographyRegion,
    GeographyWoreda,
    GeographyZone,
    User,
)
from backend.scripts import import_geography as importer


def _sources():
    return (
        [{"id": "ET01", "name_en": "Tigray", "name_local": "ትግራይ", "parent_id": None}],
        [{"id": "ET0101", "name_en": "North West", "name_local": None, "parent_id": "ET01"}],
        [{"id": "ET010101", "name_en": "Sample Woreda", "name_local": None, "parent_id": "ET0101"}],
    )


def _document(kebeles=None):
    return {
        "metadata": {
            "source": "Test geography authority",
            "version": "2026-test-1",
            "attribution": "Test attribution",
            "license": "CC BY 4.0",
            "retrieved_at": "2026-11-15T00:00:00Z",
            "complete": True,
        },
        "kebeles": kebeles or [
            {"id": "ET01010101", "name_en": "Sample Kebele", "name_local": "ምሳሌ", "woreda_id": "ET010101"}
        ],
    }


def _validated(kebeles=None):
    return importer.validate_dataset(*_sources(), _document(kebeles))


def test_load_repository_hierarchy_normalizes_nested_records(tmp_path):
    source = tmp_path / "hierarchy.json"
    source.write_text(
        '[{"id": 1, "name": "Region", "nameAmharic": "ክልል", "zones": ['
        '{"id": 2, "name": "Zone", "woredas": ['
        '{"id": 3, "name": "Woreda", "kebeles": ['
        '{"id": 4, "name": "ASTE TEWODROS", "nameAmharic": "ASTe", "listOrder": 5}'
        ']}]}]}]',
        encoding="utf-8",
    )

    hierarchy = importer.load_repository_hierarchy(source)
    data = importer.validate_dataset(
        hierarchy["regions"],
        hierarchy["zones"],
        hierarchy["woredas"],
        hierarchy["kebele_document"],
    )

    assert data["regions"][0]["id"] == "region-1"
    assert data["zones"][0]["id"] == "zone-1-2"
    assert data["zones"][0]["parent_id"] == "region-1"
    assert data["woredas"][0]["id"] == "woreda-1-2-3"
    assert data["woredas"][0]["parent_id"] == "zone-1-2"
    assert data["kebeles"][0]["id"] == "kebele-1-2-3-4-5"
    assert data["kebeles"][0]["name_en"] == "ATSE TEWODROS"
    assert data["kebeles"][0]["parent_id"] == "woreda-1-2-3"


def test_four_level_import_is_idempotent_and_links_parents(database):
    data = _validated()
    first = importer.execute_import(data, apply=True)
    db.session.commit()
    assert all(first["summary"][level]["created"] == 1 for level in importer.LEVELS)

    second = importer.execute_import(data, apply=True)
    db.session.commit()
    assert all(second["summary"][level]["skipped"] == 1 for level in importer.LEVELS)
    kebele = db.session.get(GeographyKebele, "ET01010101")
    assert kebele.woreda_id == "ET010101"
    assert kebele.woreda.zone_id == "ET0101"
    assert kebele.woreda.zone.region_id == "ET01"


def test_duplicate_ids_names_parents_and_placeholders_are_rejected():
    regions, zones, woredas = _sources()
    duplicated_id = _document([
        {"id": "same", "name_en": "First", "woreda_id": "ET010101"},
        {"id": "same", "name_en": "Second", "woreda_id": "ET010101"},
    ])
    with pytest.raises(importer.GeographyImportError, match="Duplicate kebele ID"):
        importer.validate_dataset(regions, zones, woredas, duplicated_id)

    duplicate_name = _document([
        {"id": "k1", "name_en": "Same Name", "woreda_id": "ET010101"},
        {"id": "k2", "name_en": " same   name ", "woreda_id": "ET010101"},
    ])
    with pytest.raises(importer.GeographyImportError, match="Duplicate kebele name"):
        importer.validate_dataset(regions, zones, woredas, duplicate_name)

    bad_parent = _document([
        {"id": "k1", "name_en": "A Kebele", "woreda_id": "missing-woreda"},
    ])
    with pytest.raises(importer.GeographyImportError, match="unknown Woreda"):
        importer.validate_dataset(regions, zones, woredas, bad_parent)

    placeholder = _document([
        {"id": "k1", "name_en": "Uncovered by Field Work", "woreda_id": "ET010101"},
    ])
    with pytest.raises(importer.GeographyImportError, match="placeholder"):
        importer.validate_dataset(regions, zones, woredas, placeholder)


def test_missing_attribution_or_incomplete_dataset_is_rejected():
    document = deepcopy(_document())
    document["metadata"]["attribution"] = ""
    with pytest.raises(importer.GeographyImportError, match="metadata.attribution"):
        importer.validate_dataset(*_sources(), document)
    document = _document()
    document["metadata"]["complete"] = False
    with pytest.raises(importer.GeographyImportError, match="complete=true"):
        importer.validate_dataset(*_sources(), document)


def test_dry_run_does_not_write(database):
    result = importer.execute_import(_validated())
    assert result["mode"] == "dry-run"
    assert GeographyRegion.query.count() == 0
    assert GeographyKebele.query.count() == 0


def test_replacement_dry_run_reports_mapping_without_writing(database):
    region = GeographyRegion(id="ET01", name_en="Tigray")
    zone = GeographyZone(id="ET0101", region_id=region.id, name_en="North West")
    woreda = GeographyWoreda(id="ET010101", zone_id=zone.id, name_en="Sample Woreda")
    old_kebele = GeographyKebele(id="old-kebele", woreda_id=woreda.id, name_en="Sample Kebele")
    db.session.add_all([region, zone, woreda, old_kebele])
    db.session.commit()

    result = importer.execute_import(
        _validated([{"id": "new-kebele", "name_en": "Sample Kebele", "woreda_id": woreda.id}]),
        replace=True,
    )

    assert result["mode"] == "dry-run-replacement"
    assert result["id_maps"]["kebeles"][old_kebele.id] == "new-kebele"
    assert GeographyKebele.query.count() == 1
    assert db.session.get(GeographyKebele, old_kebele.id) is not None


def test_failure_during_write_rolls_back_the_import_savepoint(database, monkeypatch):
    def fail_after_first_flush(data, existing, *, replace):
        db.session.add(GeographyRegion(id="temporary", name_en="Temporary"))
        db.session.flush()
        raise RuntimeError("simulated write failure")

    monkeypatch.setattr(importer, "_write_upserts", fail_after_first_flush)
    with pytest.raises(RuntimeError, match="simulated write failure"):
        importer.execute_import(_validated(), apply=True)
    db.session.expire_all()
    assert db.session.get(GeographyRegion, "temporary") is None


def test_replacement_remaps_farmer_agent_and_history_and_backs_up(database, tmp_path):
    region = GeographyRegion(id="ET01", name_en="Tigray")
    zone = GeographyZone(id="ET0101", region_id=region.id, name_en="North West")
    woreda = GeographyWoreda(id="ET010101", zone_id=zone.id, name_en="Sample Woreda")
    old_kebele = GeographyKebele(id="old-kebele", woreda_id=woreda.id, name_en="Sample Kebele")
    farmer = User(phone_number="0900000101", full_name="Farmer", role="farmer", password_hash="x")
    agent_user = User(phone_number="0900000102", full_name="Agent", role="extension_agent", password_hash="x")
    db.session.add_all([region, zone, woreda, old_kebele, farmer, agent_user])
    db.session.flush()
    db.session.add_all([
        FarmerProfile(user_id=farmer.id, region=region.name_en, woreda=woreda.name_en,
                      kebele=old_kebele.name_en, kebele_id=old_kebele.id),
        ExtensionAgent(user_id=agent_user.id, region=region.name_en, zone=zone.name_en,
                       woreda=woreda.name_en, region_id=region.id, zone_id=zone.id,
                       woreda_id=woreda.id, kebele_id=old_kebele.id, account_status="active"),
        ExtensionAgentAssignmentHistory(user_id=agent_user.id, new_woreda_id=woreda.id,
                                        new_kebele_id=old_kebele.id),
    ])
    db.session.commit()

    backup = tmp_path / "geography-backup.json"
    result = importer.execute_import(
        _validated([{"id": "new-kebele", "name_en": "Sample Kebele", "woreda_id": woreda.id}]),
        apply=True,
        replace=True,
        backup_path=backup,
    )
    db.session.commit()

    assert backup.exists()
    assert result["id_maps"]["kebeles"][old_kebele.id] == "new-kebele"
    assert db.session.get(User, farmer.id) is not None
    assert db.session.get(User, agent_user.id) is not None
    assert db.session.get(FarmerProfile, farmer.id).kebele_id == "new-kebele"
    assert db.session.get(ExtensionAgent, agent_user.id).kebele_id == "new-kebele"
    assert ExtensionAgentAssignmentHistory.query.first().new_kebele_id == "new-kebele"
    assert db.session.get(GeographyKebele, old_kebele.id) is None


def test_replacement_stops_on_unresolved_assignment_without_deleting(database, tmp_path):
    region = GeographyRegion(id="ET01", name_en="Tigray")
    zone = GeographyZone(id="ET0101", region_id=region.id, name_en="North West")
    woreda = GeographyWoreda(id="ET010101", zone_id=zone.id, name_en="Sample Woreda")
    old_kebele = GeographyKebele(id="old-kebele", woreda_id=woreda.id, name_en="Old Kebele")
    user = User(phone_number="0900000201", full_name="Farmer", role="farmer", password_hash="x")
    db.session.add_all([region, zone, woreda, old_kebele, user])
    db.session.flush()
    db.session.add(FarmerProfile(user_id=user.id, region=region.name_en,
                                 woreda=woreda.name_en, kebele=old_kebele.name_en,
                                 kebele_id=old_kebele.id))
    db.session.commit()

    with pytest.raises(importer.GeographyImportError, match="would orphan assignments"):
        importer.execute_import(
            _validated([{"id": "unrelated", "name_en": "Different Kebele", "woreda_id": woreda.id}]),
            apply=True,
            replace=True,
            backup_path=tmp_path / "must-not-exist.json",
        )
    assert db.session.get(GeographyKebele, old_kebele.id) is not None
    assert db.session.get(FarmerProfile, user.id).kebele_id == old_kebele.id
    assert not (tmp_path / "must-not-exist.json").exists()


@pytest.mark.parametrize("uri", [
    "postgresql+psycopg://user:pass@remote.example/ai_maize_disease",
    "postgresql+psycopg://user:pass@localhost/ai_maize_disease_test",
    "sqlite:///ai_maize_disease.db",
])
def test_importer_rejects_nonlocal_or_nondevelopment_database(uri):
    with pytest.raises(importer.GeographyImportError):
        importer.assert_local_development_database(uri)


def test_importer_accepts_only_local_development_database():
    assert importer.assert_local_development_database(
        "postgresql+psycopg://user:pass@localhost/ai_maize_disease"
    ) == "ai_maize_disease"


def test_connected_database_name_must_match_development_target(database, monkeypatch):
    class Result:
        @staticmethod
        def scalar_one():
            return "ai_maize_disease_test"

    monkeypatch.setattr(db.session, "execute", lambda statement: Result())
    with pytest.raises(importer.GeographyImportError, match="only ai_maize_disease is allowed"):
        importer.verify_connected_database()
