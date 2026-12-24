import pytest

from backend.app.models import User
from backend.create_admin import create_first_admin


def test_first_admin_creation_and_login(client, database):
    admin = create_first_admin("0910112233", "First Admin", "SafePass123!")
    assert admin.role == "admin"
    assert admin.password_hash != "SafePass123!"
    assert admin.check_password("SafePass123!")
    response = client.post("/api/auth/login", json={
        "phone_number": "0910112233", "password": "SafePass123!",
    })
    assert response.status_code == 200
    assert response.get_json()["data"]["access_token"]


def test_refuses_when_admin_exists(database):
    create_first_admin("0910112233", "First Admin", "SafePass123!")
    with pytest.raises(RuntimeError, match="already exists"):
        create_first_admin("0910112244", "Second Admin", "SafePass123!")


def test_duplicate_phone_is_refused(database):
    farmer = User(phone_number="+251911112233", full_name="Farmer", role="farmer", password_hash="x")
    database.session.add(farmer)
    database.session.commit()
    with pytest.raises(RuntimeError, match="phone number already exists"):
        create_first_admin("0911112233", "Admin", "SafePass123!")


def test_public_registration_cannot_set_admin_role(client, database):
    response = client.post("/api/auth/register", json={
        "phone_number": "0910112233", "full_name": "Attacker",
        "password": "SafePass123!", "role": "admin", "region": "Amhara",
        "woreda": "Bahir Dar",
    })
    assert response.status_code != 201
    assert User.query.filter_by(role="admin").count() == 0
