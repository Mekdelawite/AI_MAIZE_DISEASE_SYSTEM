from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from flask import Flask
from sqlalchemy import event

from backend.app.extensions import db
from backend.app.models import (
    DiagnosisRecord,
    ExtensionAgent,
    FarmerNotification,
    FarmerProfile,
    GeographyKebele,
    GeographyRegion,
    GeographyWoreda,
    GeographyZone,
    OutbreakAlert,
    User,
)
from backend.app.services.diagnosis_advisory_service import (
    DiagnosisAdvisoryIntegrationService,
)
from backend.app.services.diagnosis_service import DiagnosisIntegrationService
from backend.app.services.offline_sync_service import (
    OfflineSyncService,
    SyncStorageService,
)
from backend.app.services.outbreak_alert_service import OutbreakAlertService
from backend.app.services.outbreak_job_service import OutbreakJobService


@pytest.fixture
def app():
    test_app = Flask(__name__)
    test_app.config.update(
        SQLALCHEMY_DATABASE_URI="sqlite:///:memory:",
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
        KEBELE_POSSIBLE_OUTBREAK_MIN_FARMERS=3,
        KEBELE_POSSIBLE_OUTBREAK_WINDOW_DAYS=7,
    )
    db.init_app(test_app)

    with test_app.app_context():
        @event.listens_for(db.engine, "connect")
        def enable_foreign_keys(connection, _):
            connection.execute("PRAGMA foreign_keys=ON")

        db.create_all()
        yield test_app
        db.session.remove()
        db.drop_all()


def create_geography(suffix="one"):
    region = GeographyRegion(id=f"region-{suffix}", name_en="Amhara")
    zone = GeographyZone(
        id=f"zone-{suffix}",
        region_id=region.id,
        name_en="Bahir Dar",
    )
    woreda = GeographyWoreda(
        id=f"woreda-{suffix}",
        zone_id=zone.id,
        name_en="Bahir Dar Zuria",
    )
    kebele = GeographyKebele(
        id=f"kebele-{suffix}",
        woreda_id=woreda.id,
        name_en=f"Kebele {suffix}",
        name_local=f"ኬበሌ {suffix}",
        normalized_name=f"kebele {suffix}",
        verification_status="verified",
    )
    db.session.add_all([region, zone, woreda, kebele])
    db.session.flush()
    return region, zone, woreda, kebele


def create_farmer(index, kebele, diagnoses=(), is_active=True, days_ago=0):
    user = User(
        phone_number=f"09110000{index:03d}",
        full_name=f"Farmer {index}",
        role="farmer",
        password_hash="test-hash",
        is_active=is_active,
    )
    db.session.add(user)
    db.session.flush()
    db.session.add(
        FarmerProfile(
            user_id=user.id,
            region=kebele.woreda.zone.region.name_en,
            woreda=kebele.woreda.name_en,
            kebele=kebele.name_en,
            kebele_id=kebele.id,
        )
    )
    for disease_class in diagnoses:
        db.session.add(
            DiagnosisRecord(
                user_id=user.id,
                disease_class=disease_class,
                confidence=90,
                created_at=datetime.now(timezone.utc) - timedelta(days=days_ago),
            )
        )
    db.session.flush()
    return user


def create_agent(
    index,
    kebele,
    *,
    account_status="active",
    is_active=True,
    language="en",
):
    user = User(
        phone_number=f"09220000{index:03d}",
        full_name=f"Agent {index}",
        role="extension_agent",
        password_hash="test-hash",
        is_active=is_active,
        preferred_language=language,
    )
    db.session.add(user)
    db.session.flush()
    db.session.add(
        ExtensionAgent(
            user_id=user.id,
            region=kebele.woreda.zone.region.name_en,
            zone=kebele.woreda.zone.name_en,
            woreda=kebele.woreda.name_en,
            region_id=kebele.woreda.zone.region.id,
            zone_id=kebele.woreda.zone.id,
            woreda_id=kebele.woreda.id,
            kebele_id=kebele.id,
            account_status=account_status,
        )
    )
    db.session.flush()
    return user


def create_alert_service():
    return OutbreakAlertService()


def test_three_distinct_farmers_trigger_possible_outbreak(app):
    with app.app_context():
        _, _, _, kebele = create_geography()
        for index in range(1, 4):
            create_farmer(index, kebele, ["Common_Rust"])
        agent = create_agent(1, kebele, language="am")
        db.session.commit()

        result = create_alert_service().process_kebele_possible_alert(
            disease_class="Common_Rust",
            kebele_id=kebele.id,
        )

        assert result["alert_created"] is True
        assert result["distinct_farmers"] == 3
        assert result["window_days"] == 7
        alert = OutbreakAlert.query.filter_by(
            trigger_type="kebele_possible",
            kebele_id=kebele.id,
        ).one()
        notification = FarmerNotification.query.one()
        assert notification.user_id == agent.id
        assert notification.title_en == "Possible Maize Disease Outbreak"
        assert notification.title_am == "ሊኖር የሚችል የበቆሎ በሽታ ወረርሽኝ"
        assert "3 distinct farmers" in notification.message_en
        assert kebele.name_local in notification.message_am
        assert "3" in notification.message_am
        assert "7 ቀናት" in notification.message_am
        assert kebele.name_en in notification.message_en
        assert "past 7 days" in notification.message_en
        assert "investigate" in notification.message_en.lower()
        assert alert.episode_active is True
        assert alert.registered_farmers == 3
        assert alert.sms_sent == 0
        assert all(f"Farmer {index}" not in notification.message_en for index in range(1, 4))
        assert all(f"09110000{index:03d}" not in notification.message_en for index in range(1, 4))


def test_repeated_diagnoses_from_one_farmer_do_not_meet_threshold(app):
    with app.app_context():
        _, _, _, kebele = create_geography()
        create_farmer(1, kebele, ["Common_Rust"] * 3)
        db.session.commit()

        result = create_alert_service().process_kebele_possible_alert(
            disease_class="Common_Rust",
            kebele_id=kebele.id,
        )

        assert result["distinct_farmers"] == 1
        assert result["alert_created"] is False
        assert OutbreakAlert.query.filter_by(trigger_type="kebele_possible").count() == 0


def test_diagnoses_outside_the_rolling_seven_day_window_do_not_count(app):
    with app.app_context():
        _, _, _, kebele = create_geography()
        create_farmer(1, kebele, ["Common_Rust"])
        create_farmer(2, kebele, ["Common_Rust"])
        create_farmer(3, kebele, ["Common_Rust"], days_ago=8)
        db.session.commit()

        result = create_alert_service().process_kebele_possible_alert(
            disease_class="Common_Rust",
            kebele_id=kebele.id,
        )

        assert result["distinct_farmers"] == 2
        assert result["alert_created"] is False


def test_diseases_and_kebeles_are_counted_separately(app):
    with app.app_context():
        _, _, _, first_kebele = create_geography()
        second_kebele = GeographyKebele(
            id="kebele-two",
            woreda_id=first_kebele.woreda_id,
            name_en="Kebele Two",
            normalized_name="kebele two",
            verification_status="verified",
        )
        db.session.add(second_kebele)
        db.session.flush()
        create_farmer(1, first_kebele, ["Common_Rust"])
        create_farmer(2, first_kebele, ["Common_Rust"])
        create_farmer(3, first_kebele, ["Gray_Leaf_Spot"])
        create_farmer(4, second_kebele, ["Common_Rust"])
        db.session.commit()

        service = create_alert_service()
        results = [
            service.process_kebele_possible_alert(
                disease_class="Common_Rust",
                kebele_id=first_kebele.id,
            ),
            service.process_kebele_possible_alert(
                disease_class="Gray_Leaf_Spot",
                kebele_id=first_kebele.id,
            ),
            service.process_kebele_possible_alert(
                disease_class="Common_Rust",
                kebele_id=second_kebele.id,
            ),
        ]

        assert all(result["alert_created"] is False for result in results)
        assert OutbreakAlert.query.filter_by(trigger_type="kebele_possible").count() == 0


def test_healthy_diagnoses_are_excluded(app):
    with app.app_context():
        _, _, _, kebele = create_geography()
        farmer = create_farmer(1, kebele, ["Healthy"])
        db.session.commit()
        diagnosis = DiagnosisRecord.query.filter_by(user_id=farmer.id).one()

        result = OutbreakJobService().process_diagnosis(diagnosis.id)

        assert result["evaluated"] is False
        assert OutbreakAlert.query.filter_by(trigger_type="kebele_possible").count() == 0


def test_episode_and_agent_notification_are_deduplicated_on_retries(app):
    with app.app_context():
        _, _, _, kebele = create_geography()
        for index in range(1, 4):
            create_farmer(index, kebele, ["Common_Rust"])
        agent = create_agent(1, kebele)
        db.session.commit()
        service = create_alert_service()

        first = service.process_kebele_possible_alert(
            disease_class="Common_Rust",
            kebele_id=kebele.id,
        )
        second = service.process_kebele_possible_alert(
            disease_class="Common_Rust",
            kebele_id=kebele.id,
        )

        assert first["alert_created"] is True
        assert second["alert_created"] is False
        assert second["duplicate"] is True
        assert second["alert_id"] == first["alert_id"]
        assert second["notifications_created"] == 0
        assert OutbreakAlert.query.filter_by(trigger_type="kebele_possible").count() == 1
        assert FarmerNotification.query.filter_by(user_id=agent.id).count() == 1


def test_only_active_agents_assigned_to_the_same_kebele_are_notified(app):
    with app.app_context():
        _, _, _, first_kebele = create_geography()
        second_kebele = GeographyKebele(
            id="kebele-two",
            woreda_id=first_kebele.woreda_id,
            name_en="Kebele Two",
            normalized_name="kebele two",
            verification_status="verified",
        )
        db.session.add(second_kebele)
        db.session.flush()
        for index in range(1, 4):
            create_farmer(index, first_kebele, ["Common_Rust"])
        active_agent = create_agent(1, first_kebele)
        create_agent(2, second_kebele)
        create_agent(3, first_kebele, account_status="pending_activation")
        create_agent(4, first_kebele, is_active=False)
        db.session.commit()

        create_alert_service().process_kebele_possible_alert(
            disease_class="Common_Rust",
            kebele_id=first_kebele.id,
        )

        notifications = FarmerNotification.query.all()
        assert [item.user_id for item in notifications] == [active_agent.id]


def test_offline_synchronized_diagnosis_runs_possible_outbreak_evaluation(
    app, monkeypatch, tmp_path
):
    with app.app_context():
        _, _, _, kebele = create_geography()
        for index in range(1, 3):
            create_farmer(index, kebele, ["Common_Rust"])
        offline_farmer = create_farmer(3, kebele)
        agent = create_agent(1, kebele)
        db.session.commit()

        image = tmp_path / "leaf.png"
        image.write_bytes(b"test image")
        monkeypatch.setattr(
            SyncStorageService,
            "store",
            lambda **_kwargs: image,
        )
        monkeypatch.setattr(
            SyncStorageService,
            "delete",
            lambda _path: None,
        )
        monkeypatch.setattr(
            OutbreakAlertService,
            "process_automatic_alert",
            lambda self, **_kwargs: {"success": True, "alert_created": False},
        )

        advisory_service = object.__new__(DiagnosisAdvisoryIntegrationService)
        diagnosis_service = object.__new__(DiagnosisIntegrationService)

        class FakeDiagnosisModel:
            @staticmethod
            def is_ready():
                return True

            @staticmethod
            def diagnose(**_kwargs):
                return {
                    "prediction": {
                        "class_name": "Common_Rust",
                        "confidence": 91,
                    }
                }

        class FakeAdvisor:
            @staticmethod
            def is_ready():
                return True

            @staticmethod
            def get_advisory_from_diagnosis(**_kwargs):
                return {"description": "Test advisory"}

        diagnosis_service._diagnosis_service = FakeDiagnosisModel()
        diagnosis_service._queue_outbreak_job = (
            lambda diagnosis_id: OutbreakJobService().process_diagnosis(diagnosis_id)
        )
        advisory_service._diagnosis_service = diagnosis_service
        advisory_service._advisor_service = FakeAdvisor()
        advisory_service._save_advisory_record = (
            lambda **_kwargs: SimpleNamespace(id=1)
        )

        sync_service = OfflineSyncService()
        sync_service._diagnosis_advisory_service = advisory_service
        sync_service._create_history_image_copy = (
            lambda **_kwargs: image
        )
        result = sync_service.synchronize_diagnosis(
            operation_id="offline-outbreak-test",
            operation_type="diagnosis",
            user_id=offline_farmer.id,
            image_path=image,
        )

        alert = OutbreakAlert.query.filter_by(
            trigger_type="kebele_possible",
            kebele_id=kebele.id,
        ).one()
        assert result["status"] == "completed"
        synced_diagnosis = db.session.get(DiagnosisRecord, result["diagnosis_id"])
        assert synced_diagnosis.user_id == offline_farmer.id
        assert alert.episode_active is True
        assert FarmerNotification.query.filter_by(user_id=agent.id).count() == 1
