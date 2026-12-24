from backend.app.models import User
from backend.app.models import FarmerProfile
from backend.app.models.administrative_division import GeographyKebele, GeographyRegion, GeographyWoreda, GeographyZone
from backend.app.services.registration_otp_service import RegistrationOTPService
from backend.app.services.sms_service import SMSService


def test_register_login_and_me(client, database, monkeypatch):
    region = GeographyRegion(id="region-auth", name_en="Amhara")
    zone = GeographyZone(id="zone-auth", region_id=region.id, name_en="Bahir Dar")
    woreda = GeographyWoreda(id="woreda-auth", zone_id=zone.id, name_en="Bahir Dar Zuria")
    kebele = GeographyKebele(id="kebele-auth", woreda_id=woreda.id, name_en="Kebele 01")
    database.session.add_all([region, zone, woreda, kebele])
    database.session.commit()
    monkeypatch.setattr(RegistrationOTPService, "_generate_otp", staticmethod(lambda: "123456"))
    monkeypatch.setattr(SMSService, "send_sms", staticmethod(lambda *args, **kwargs: {"success": True}))

    otp_response = client.post("/api/auth/registration-otp/request", json={
        "phone_number": "0900000010",
    })
    assert otp_response.status_code == 200

    verify_response = client.post("/api/auth/registration-otp/verify", json={
        "phone_number": "+251900000010",
        "otp": "123456",
    })
    assert verify_response.status_code == 200

    register_response = client.post("/api/auth/register", json={
        "phone_number": "0900000010",
        "full_name": "Test Farmer",
        "password": "TestPassword123!",
        "role": "farmer",
        "preferred_language": "en",
        "region": "Amhara",
        "woreda": "Bahir Dar Zuria",
        "woreda_id": woreda.id,
        "kebele": kebele.name_en,
    })

    assert register_response.status_code in (200, 201)
    register_data = register_response.get_json()
    assert register_data["success"] is True

    user = User.query.filter_by(phone_number="+251900000010").first()
    assert user is not None
    profile = database.session.get(FarmerProfile, user.id)
    assert profile.kebele_id == kebele.id
    assert profile.kebele == kebele.name_en
    assert user.password_hash != "TestPassword123!"
    assert user.check_password("TestPassword123!") is True

    login_response = client.post("/api/auth/login", json={
        "phone_number": "0900000010",
        "password": "TestPassword123!",
    })

    assert login_response.status_code == 200
    login_data = login_response.get_json()
    assert login_data["success"] is True
    assert "data" in login_data
    assert "access_token" in login_data["data"]

    token = login_data["data"]["access_token"]
    me_response = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert me_response.status_code == 200
    me_data = me_response.get_json()
    assert me_data["success"] is True

    duplicate_response = client.post("/api/auth/registration-otp/request", json={
        "phone_number": "0900000010",
    })
    assert duplicate_response.status_code == 409


def test_registration_requires_valid_kebele_and_matching_woreda(client, database, monkeypatch):
    monkeypatch.setattr(RegistrationOTPService, "_generate_otp", staticmethod(lambda: "123456"))
    monkeypatch.setattr(SMSService, "send_sms", staticmethod(lambda *args, **kwargs: {"success": True}))
    region = GeographyRegion(id="region-auth", name_en="Amhara")
    zone = GeographyZone(id="zone-auth", region_id=region.id, name_en="Bahir Dar")
    woreda = GeographyWoreda(id="woreda-auth", zone_id=zone.id, name_en="Bahir Dar Zuria")
    other_woreda = GeographyWoreda(id="woreda-other", zone_id=zone.id, name_en="Other Woreda")
    kebele = GeographyKebele(id="kebele-auth", woreda_id=woreda.id, name_en="Kebele 01")
    database.session.add_all([region, zone, woreda, other_woreda, kebele])
    database.session.commit()

    for phone in ("0900000011", "0900000012"):
        assert client.post("/api/auth/registration-otp/request", json={"phone_number": phone}).status_code == 200
        assert client.post("/api/auth/registration-otp/verify", json={"phone_number": phone, "otp": "123456"}).status_code == 200

    base_payload = {
        "full_name": "Kebele Test Farmer",
        "password": "TestPassword123!",
        "region": region.name_en,
        "woreda": woreda.name_en,
        "woreda_id": woreda.id,
        "kebele": kebele.name_en,
        "kebele_id": kebele.id,
    }
    missing = client.post("/api/auth/register", json={**base_payload, "phone_number": "0900000011", "kebele": "", "kebele_id": ""})
    assert missing.status_code == 400
    invalid = client.post("/api/auth/register", json={**base_payload, "phone_number": "0900000012", "woreda_id": other_woreda.id})
    assert invalid.status_code == 400
    assert User.query.filter_by(role="farmer").count() == 0


def test_farmer_registration_creates_and_assigns_pending_manual_kebele(client, database, monkeypatch):
    monkeypatch.setattr(RegistrationOTPService, "_generate_otp", staticmethod(lambda: "123456"))
    monkeypatch.setattr(SMSService, "send_sms", staticmethod(lambda *args, **kwargs: {"success": True}))
    region = GeographyRegion(id="region-manual-reg", name_en="Amhara")
    zone = GeographyZone(id="zone-manual-reg", region_id=region.id, name_en="Bahir Dar")
    woreda = GeographyWoreda(id="woreda-manual-reg", zone_id=zone.id, name_en="Bahir Dar Zuria")
    database.session.add_all([region, zone, woreda])
    database.session.commit()
    phone = "0900000044"
    assert client.post("/api/auth/registration-otp/request", json={"phone_number": phone}).status_code == 200
    assert client.post("/api/auth/registration-otp/verify", json={"phone_number": phone, "otp": "123456"}).status_code == 200
    response = client.post("/api/auth/register", json={
        "phone_number": phone, "full_name": "Manual Farmer", "password": "TestPassword123!",
        "region": region.name_en, "woreda": woreda.name_en, "woreda_id": woreda.id,
        "kebele": " New Manual Kebele ",
    })
    assert response.status_code in (200, 201), response.get_json()
    user = User.query.filter_by(phone_number="+251900000044").one()
    profile = database.session.get(FarmerProfile, user.id)
    requested = database.session.get(GeographyKebele, profile.kebele_id)
    assert requested.woreda_id == woreda.id
    assert requested.verification_status == "pending"
    assert requested.normalized_name == "new manual kebele"
    assert profile.kebele == requested.name_en


def test_auth_me_requires_token(client, database):
    response = client.get("/api/auth/me")
    assert response.status_code == 401
