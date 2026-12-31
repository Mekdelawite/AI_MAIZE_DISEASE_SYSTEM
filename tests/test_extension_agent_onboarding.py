import re
from datetime import datetime, timedelta, timezone

from flask_jwt_extended import create_access_token

from backend.app.extensions import db
from backend.app.models.administrative_division import (
    GeographyKebele,
    GeographyRegion,
    GeographyWoreda,
    GeographyZone,
)
from backend.app.models.diagnosis_record import DiagnosisRecord
from backend.app.models.extension_agent import ExtensionAgent
from backend.app.models.extension_agent_activation import ExtensionAgentActivation
from backend.app.models.extension_agent_assignment_history import (
    ExtensionAgentAssignmentHistory,
)
from backend.app.models.farmer_profile import FarmerProfile
from backend.app.models.user import User
from backend.app.models.sms_record import SMSRecord
from backend.app.services.email_service import EmailService
from backend.app.services.sms_service import SMSService
import backend.app.services.sms_service as sms_service_module


def _create_user(role, phone, *, active=True):
    user = User(
        phone_number=phone,
        full_name=f"{role} Test",
        role=role,
        preferred_language="en",
        is_active=active,
        password_hash="unused",
    )
    db.session.add(user)
    db.session.flush()
    return user


def _create_location(region_id, region_name, zone_id, zone_name, woreda_id, woreda_name):
    region = GeographyRegion(id=region_id, name_en=region_name)
    zone = GeographyZone(
        id=zone_id,
        region_id=region_id,
        name_en=zone_name,
    )
    woreda = GeographyWoreda(
        id=woreda_id,
        zone_id=zone_id,
        name_en=woreda_name,
    )
    kebele = GeographyKebele(id=f"kebele-{woreda_id}", woreda_id=woreda_id, name_en="Kebele 01", verification_status="verified")
    db.session.add_all([region, zone, woreda, kebele])
    db.session.flush()
    return region, zone, woreda, kebele


def _token(user):
    return create_access_token(
        identity=str(user.id),
        additional_claims={"role": user.role},
    )


def _agent_payload(*, professional_info_verified=True):
    return {
        "phone_number": "0910112233",
        "full_name": "Maize Extension Agent",
        "email": "agent@example.org",
        "employee_id": "EA-001",
        "organization": "Agricultural Office",
        "region_id": "region-a",
        "zone_id": "zone-a",
        "woreda_id": "woreda-a",
        "kebele_id": "kebele-woreda-a",
        "verification_method": "sms",
        "professional_info_verified": professional_info_verified,
    }


def test_admin_activation_transfer_and_woreda_scoping(
    app,
    client,
    database,
    monkeypatch,
):
    admin = _create_user("admin", "0900000101")
    region_a, zone_a, woreda_a, kebele_a = _create_location(
        "region-a", "Amhara", "zone-a", "Bahir Dar", "woreda-a", "Bahir Dar Zuria"
    )
    region_b, zone_b, woreda_b, kebele_b = _create_location(
        "region-b", "Oromia", "zone-b", "Adama", "woreda-b", "Adama"
    )
    db.session.commit()

    sent_messages = []
    monkeypatch.setitem(app.config, "ACTIVATION_FRONTEND_URL", "https://maizecare.example")

    def fake_send_sms(phone, message, **kwargs):
        sent_messages.append((phone, message, kwargs))
        return {"success": True, "status": "sent", "sms_record_id": None}

    monkeypatch.setattr(SMSService, "send_sms", staticmethod(fake_send_sms))
    admin_headers = {"Authorization": f"Bearer {_token(admin)}"}

    rejected = client.post(
        "/api/admin/extension-agents",
        headers=admin_headers,
        json=_agent_payload(professional_info_verified=False),
    )
    assert rejected.status_code == 400
    assert User.query.filter_by(role="extension_agent").count() == 0

    missing_kebele_payload = _agent_payload()
    missing_kebele_payload.pop("kebele_id")
    assert client.post(
        "/api/admin/extension-agents",
        headers=admin_headers,
        json=missing_kebele_payload,
    ).status_code == 400
    mismatched_kebele_payload = _agent_payload()
    mismatched_kebele_payload["kebele_id"] = kebele_b.id
    assert client.post(
        "/api/admin/extension-agents",
        headers=admin_headers,
        json=mismatched_kebele_payload,
    ).status_code == 400
    assert User.query.filter_by(role="extension_agent").count() == 0

    created = client.post(
        "/api/admin/extension-agents",
        headers=admin_headers,
        json=_agent_payload(),
    )
    assert created.status_code == 201
    agent_id = created.get_json()["data"]["agent_id"]
    agent_user = db.session.get(User, agent_id)
    agent = db.session.get(ExtensionAgent, agent_id)
    assert agent_user.is_active is False
    assert agent.account_status == "pending_activation"
    assert agent.professional_info_verified is True
    assert agent.professional_info_verified_by_id == admin.id
    assert created.get_json()["data"]["professional_info_verified_by"] == admin.full_name
    assert agent.woreda_id == woreda_a.id
    assert agent.kebele_id == kebele_a.id
    assert "password" not in created.get_json()["data"]
    assert "code" not in created.get_json()["data"]
    assert "otp" not in created.get_json()["data"]
    assert len(sent_messages) == 1
    assert sent_messages[0][2]["user_id"] == agent_id
    assert sent_messages[0][2]["region"] == region_a.name_en
    assert sent_messages[0][2]["woreda"] == woreda_a.name_en
    assert sent_messages[0][2]["kebele"] == kebele_a.name_en
    assert sent_messages[0][2]["redact_message"] is True
    assert "https://maizecare.example/activate-extension-agent" in sent_messages[0][1]
    assert "Expires in" in sent_messages[0][1]
    assert re.search(r"activation code:\s*\d{6}", sent_messages[0][1])
    activation = db.session.get(ExtensionAgentActivation, agent_id)
    assert activation.notification_status == "submitted"
    assert activation.notification_channel == "sms"
    assert activation.notification_provider == "africas_talking"

    pending_login = client.post(
        "/api/auth/login",
        json={
            "phone_number": agent_user.phone_number,
            "password": "unactivated-password",
        },
    )
    assert pending_login.status_code == 403

    resend = client.post(
        f"/api/admin/extension-agents/{agent_id}/activation-code",
        headers=admin_headers,
        json={},
    )
    assert resend.status_code == 429

    code = re.search(r"code:\s*(\d{6})", sent_messages[0][1]).group(1)
    wrong_contact_method = client.post(
        "/api/auth/extension-agent/activation/verify",
        json={"contact": agent.email, "code": code},
    )
    assert wrong_contact_method.status_code == 400
    wrong_code = "000000" if code != "000000" else "000001"
    invalid = client.post(
        "/api/auth/extension-agent/activation/verify",
        json={"contact": agent_user.phone_number, "code": wrong_code},
    )
    assert invalid.status_code == 400

    verified = client.post(
        "/api/auth/extension-agent/activation/verify",
        json={"contact": agent_user.phone_number, "code": code},
    )
    assert verified.status_code == 200
    activation_token = verified.get_json()["data"]["activation_token"]
    activated = client.post(
        "/api/auth/extension-agent/activation/complete",
        json={
            "activation_token": activation_token,
            "password": "MaizeCareAgent2026!",
        },
    )
    assert activated.status_code == 200
    assert db.session.get(ExtensionAgent, agent_id).account_status == "active"

    reused_code = client.post(
        "/api/auth/extension-agent/activation/verify",
        json={"contact": agent_user.phone_number, "code": code},
    )
    assert reused_code.status_code == 400

    login = client.post(
        "/api/auth/login",
        json={
            "phone_number": agent_user.phone_number,
            "password": "MaizeCareAgent2026!",
        },
    )
    assert login.status_code == 200
    agent_headers = {
        "Authorization": f"Bearer {login.get_json()['data']['access_token']}"
    }

    assigned_farmer = _create_user("farmer", "0900000102")
    foreign_farmer = _create_user("farmer", "0900000103")
    db.session.add_all(
        [
            FarmerProfile(
                user_id=assigned_farmer.id,
                region=region_a.name_en,
                woreda=woreda_a.name_en,
                kebele=kebele_a.name_en,
                kebele_id=kebele_a.id,
            ),
            FarmerProfile(
                user_id=foreign_farmer.id,
                region=region_b.name_en,
                woreda=woreda_b.name_en,
                kebele=kebele_b.name_en,
                kebele_id=kebele_b.id,
            ),
        ]
    )
    same_woreda_farmer = _create_user("farmer", "0900000104")
    other_kebele = GeographyKebele(
        id="kebele-woreda-a-02", woreda_id=woreda_a.id, name_en="Kebele 02"
    )
    db.session.add_all([
        other_kebele,
        FarmerProfile(
            user_id=same_woreda_farmer.id,
            region=region_a.name_en,
            woreda=woreda_a.name_en,
            kebele=other_kebele.name_en,
            kebele_id=other_kebele.id,
        ),
    ])
    assigned_diagnosis = DiagnosisRecord(
        user_id=assigned_farmer.id,
        disease_class="Common Rust",
        confidence=0.9,
    )
    foreign_diagnosis = DiagnosisRecord(
        user_id=foreign_farmer.id,
        disease_class="Gray Leaf Spot",
        confidence=0.8,
    )
    db.session.add_all([assigned_diagnosis, foreign_diagnosis])
    db.session.commit()

    visible = client.get("/api/extension/diagnoses", headers=agent_headers)
    assert visible.status_code == 200
    assert [
        item["id"] for item in visible.get_json()["data"]["diagnoses"]
    ] == [assigned_diagnosis.id]
    same_woreda_diagnosis = DiagnosisRecord(
        user_id=same_woreda_farmer.id,
        disease_class="Northern Leaf Blight",
        confidence=0.7,
    )
    db.session.add(same_woreda_diagnosis)
    db.session.commit()
    still_scoped = client.get("/api/extension/diagnoses", headers=agent_headers)
    assert [item["id"] for item in still_scoped.get_json()["data"]["diagnoses"]] == [assigned_diagnosis.id]
    changed_parameter = client.get(
        f"/api/extension/diagnoses?farmer_id={foreign_farmer.id}",
        headers=agent_headers,
    )
    assert changed_parameter.status_code == 200
    assert changed_parameter.get_json()["data"]["diagnoses"] == []

    invalid_transfer = client.patch(
        f"/api/admin/extension-agents/{agent_id}/assignment",
        headers=admin_headers,
        json={
            "region_id": region_b.id,
            "zone_id": zone_b.id,
            "woreda_id": woreda_b.id,
            "kebele_id": kebele_a.id,
        },
    )
    assert invalid_transfer.status_code == 400

    transfer = client.patch(
        f"/api/admin/extension-agents/{agent_id}/assignment",
        headers=admin_headers,
        json={
            "region_id": region_b.id,
            "zone_id": zone_b.id,
            "woreda_id": woreda_b.id,
            "kebele_id": kebele_b.id,
        },
    )
    assert transfer.status_code == 200
    assert transfer.get_json()["data"]["kebele_id"] == kebele_b.id
    after_transfer = client.get("/api/extension/diagnoses", headers=agent_headers)
    assert after_transfer.status_code == 200
    assert [
        item["id"] for item in after_transfer.get_json()["data"]["diagnoses"]
    ] == [foreign_diagnosis.id]
    history = ExtensionAgentAssignmentHistory.query.filter_by(
        user_id=agent_id
    ).order_by(ExtensionAgentAssignmentHistory.id).all()
    assert [(item.previous_woreda_id, item.new_woreda_id) for item in history] == [
        (None, woreda_a.id),
        (woreda_a.id, woreda_b.id),
    ]
    assert [(item.previous_kebele_id, item.new_kebele_id) for item in history] == [
        (None, kebele_a.id),
        (kebele_a.id, kebele_b.id),
    ]

    invalid_status = client.patch(
        f"/api/admin/extension-agents/{agent_id}/status",
        headers=admin_headers,
        json={"account_status": "invalid"},
    )
    assert invalid_status.status_code in {400, 409}

    suspended = client.patch(
        f"/api/admin/extension-agents/{agent_id}/status",
        headers=admin_headers,
        json={"account_status": "suspended"},
    )
    assert suspended.status_code == 200
    assert client.get("/api/extension/diagnoses", headers=agent_headers).status_code == 401
    suspended_login = client.post(
        "/api/auth/login",
        json={
            "phone_number": agent_user.phone_number,
            "password": "MaizeCareAgent2026!",
        },
    )
    assert suspended_login.status_code == 403

    reactivated = client.patch(
        f"/api/admin/extension-agents/{agent_id}/status",
        headers=admin_headers,
        json={"account_status": "active"},
    )
    assert reactivated.status_code == 200
    reactivated_access = client.get(
        "/api/extension/diagnoses",
        headers=agent_headers,
    )
    assert reactivated_access.status_code == 200


def test_expired_agent_activation_code_is_rejected(
    client,
    database,
    monkeypatch,
):
    admin = _create_user("admin", "0900000201")
    _create_location(
        "region-a", "Amhara", "zone-a", "Bahir Dar", "woreda-a", "Bahir Dar Zuria"
    )
    db.session.commit()
    sent_messages = []
    monkeypatch.setattr(
        SMSService,
        "send_sms",
        staticmethod(
            lambda phone, message, **kwargs: (
                sent_messages.append(message)
                or {"success": True, "status": "sent", "sms_record_id": None}
            )
        ),
    )

    created = client.post(
        "/api/admin/extension-agents",
        headers={"Authorization": f"Bearer {_token(admin)}"},
        json=_agent_payload(),
    )
    assert created.status_code == 201
    user_id = created.get_json()["data"]["agent_id"]
    code = re.search(r"code:\s*(\d{6})", sent_messages[0]).group(1)

    activation = db.session.get(ExtensionAgentActivation, user_id)
    activation.otp_expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db.session.commit()

    expired = client.post(
        "/api/auth/extension-agent/activation/verify",
        json={
            "contact": "0910112233",
            "code": code,
        },
    )
    assert expired.status_code == 400


def test_admin_can_create_agent_with_manually_entered_kebele(
    client,
    database,
    monkeypatch,
):
    admin = _create_user("admin", "0900000301")
    _, _, woreda, _ = _create_location(
        "region-manual", "Amhara", "zone-manual", "Bahir Dar",
        "woreda-manual", "Bahir Dar Zuria",
    )
    db.session.commit()
    sent_messages = []
    monkeypatch.setattr(
        SMSService,
        "send_sms",
        staticmethod(
            lambda phone, message, **kwargs: (
                sent_messages.append(message)
                or {"success": True, "status": "sent", "sms_record_id": None}
            )
        ),
    )
    payload = _agent_payload()
    payload.update({
        "phone_number": "0910112244",
        "email": "manual-agent@example.org",
        "employee_id": "EA-MANUAL",
        "region_id": "region-manual",
        "zone_id": "zone-manual",
        "woreda_id": woreda.id,
        "kebele": "Manual Entry Kebele",
    })
    payload.pop("kebele_id")

    response = client.post(
        "/api/admin/kebele-requests",
        headers={"Authorization": f"Bearer {_token(admin)}"},
        json={"name": payload["kebele"], "woreda_id": woreda.id},
    )
    assert response.status_code == 201, response.get_json()
    kebele = GeographyKebele.query.filter_by(woreda_id=woreda.id, name_en="Manual Entry Kebele").one()
    assert kebele.verification_status == "pending"
    payload["kebele_id"] = kebele.id
    assert client.post("/api/admin/extension-agents", headers={"Authorization": f"Bearer {_token(admin)}"}, json=payload).status_code == 400
    assert ExtensionAgent.query.count() == 0
    assert not sent_messages


def test_admin_extension_agent_email_invitation_mock_delivery(
    app,
    client,
    database,
    monkeypatch,
):
    admin = _create_user("admin", "0900000401")
    _create_location(
        "region-email",
        "Amhara",
        "zone-email",
        "Bahir Dar",
        "woreda-email",
        "Bahir Dar Zuria",
    )
    db.session.commit()

    sent_emails = []

    def fake_send_email(*, recipient, subject, message, html_message=None):
        sent_emails.append(
            {
                "recipient": recipient,
                "subject": subject,
                "message": message,
                "html_message": html_message,
            }
        )
        return {"provider": "smtp", "status": "submitted"}

    monkeypatch.setattr(EmailService, "send_email", staticmethod(fake_send_email))

    payload = _agent_payload()
    payload.update({
        "phone_number": "0910112255",
        "email": "email-agent@example.org",
        "employee_id": "EA-EMAIL",
        "region_id": "region-email",
        "zone_id": "zone-email",
        "woreda_id": "woreda-email",
        "kebele_id": "kebele-woreda-email",
        "verification_method": "email",
    })

    response = client.post(
        "/api/admin/extension-agents",
        headers={"Authorization": f"Bearer {_token(admin)}"},
        json=payload,
    )

    assert response.status_code == 201
    assert len(sent_emails) == 1
    assert sent_emails[0]["recipient"] == "email-agent@example.org"
    assert "verify-extension-agent?token=" in sent_emails[0]["message"]
    activation = db.session.get(
        ExtensionAgentActivation,
        response.get_json()["data"]["agent_id"],
    )
    assert activation.notification_status == "submitted"
    assert activation.notification_channel == "email"
    assert activation.notification_provider == "smtp"


def test_extension_agent_sms_is_redacted_in_sms_record(app, database, monkeypatch):
    user = _create_user("extension_agent", "0900000501", active=False)
    db.session.commit()

    monkeypatch.setitem(app.config, "AFRICASTALKING_USERNAME", "test-user")
    monkeypatch.setitem(app.config, "AFRICASTALKING_API_KEY", "test-key")
    monkeypatch.setitem(app.config, "AFRICASTALKING_ENVIRONMENT", "sandbox")

    class ProviderResponse:
        status = 201

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, traceback):
            return False

        def read(self):
            return (
                b"<SMSMessageData><Message>Sent</Message><Recipients>"
                b"<Recipient><number>+25190000501</number><cost>0</cost>"
                b"<status>Success</status><statusCode>101</statusCode>"
                b"<messageId>test-message-id</messageId></Recipient>"
                b"</Recipients></SMSMessageData>"
            )

    monkeypatch.setattr(sms_service_module, "urlopen", lambda *args, **kwargs: ProviderResponse())

    result = SMSService.send_sms(
        user.phone_number,
        "MaizeCare activation code: 123456. Expires in 5 minutes.",
        recipient_type="extension_agent",
        notification_type="extension_agent_activation",
        user_id=user.id,
        redact_message=True,
    )

    record = db.session.get(SMSRecord, result["sms_record_id"])
    assert result["success"] is True
    assert result["http_status"] == 201
    assert result["provider_status_code"] == "101"
    assert result["status"] == "submitted"
    assert record.status == "submitted"
    assert record.message == "Sensitive verification message redacted"
    assert "123456" not in record.message


def test_extension_agent_sms_provider_failure_keeps_account_pending(
    client,
    database,
    monkeypatch,
):
    admin = _create_user("admin", "0900000601")
    _create_location(
        "region-failure",
        "Amhara",
        "zone-failure",
        "Bahir Dar",
        "woreda-failure",
        "Bahir Dar Zuria",
    )
    db.session.commit()

    monkeypatch.setattr(
        SMSService,
        "send_sms",
        staticmethod(
            lambda *args, **kwargs: {
                "success": False,
                "status": "failed",
                "http_status": 403,
                "error": "provider rejected",
            }
        ),
    )

    payload = _agent_payload()
    payload.update({
        "phone_number": "0910112266",
        "email": "sms-failure@example.org",
        "employee_id": "EA-SMS-FAILURE",
        "region_id": "region-failure",
        "zone_id": "zone-failure",
        "woreda_id": "woreda-failure",
        "kebele_id": "kebele-woreda-failure",
    })

    response = client.post(
        "/api/admin/extension-agents",
        headers={"Authorization": f"Bearer {_token(admin)}"},
        json=payload,
    )

    assert response.status_code == 503
    agent = ExtensionAgent.query.filter_by(employee_id="EA-SMS-FAILURE").one()
    assert agent.account_status == "pending_activation"
