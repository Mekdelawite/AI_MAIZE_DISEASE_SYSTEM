from flask_jwt_extended import create_access_token

from backend.app.models.user import User


def _create_user(database, phone_number, role, *, is_active=True):
    user = User(
        phone_number=phone_number,
        full_name=f"Test {role}",
        role=role,
        password_hash="test-password-hash",
        is_active=is_active,
    )
    database.session.add(user)
    database.session.flush()
    return user


def _admin_headers(app, user_id):
    with app.app_context():
        token = create_access_token(
            identity=str(user_id),
            additional_claims={"role": "admin"},
        )
    return {"Authorization": f"Bearer {token}"}


def test_admin_cannot_deactivate_own_account(client, database, app):
    admin = _create_user(database, "0900000801", "admin")
    _create_user(database, "0900000806", "admin")
    database.session.commit()

    response = client.patch(
        f"/api/admin/users/{admin.id}/status",
        json={"is_active": False},
        headers=_admin_headers(app, admin.id),
    )

    assert response.status_code == 403
    assert response.get_json()["error"]["message"] == (
        "You cannot deactivate your own administrator account."
    )
    assert database.session.get(User, admin.id).is_active is True


def test_admin_cannot_deactivate_last_active_admin(client, database, app):
    last_active_admin = _create_user(database, "0900000802", "admin")
    database.session.commit()

    response = client.patch(
        f"/api/admin/users/{last_active_admin.id}/status",
        json={"is_active": False},
        headers=_admin_headers(app, last_active_admin.id),
    )

    assert response.status_code == 403
    assert response.get_json()["error"]["message"] == (
        "You cannot deactivate the last active administrator account."
    )
    assert database.session.get(User, last_active_admin.id).is_active is True


def test_admin_can_still_deactivate_other_accounts(client, database, app):
    admin = _create_user(database, "0900000804", "admin")
    farmer = _create_user(database, "0900000805", "farmer")
    database.session.commit()

    response = client.patch(
        f"/api/admin/users/{farmer.id}/status",
        json={"is_active": False},
        headers=_admin_headers(app, admin.id),
    )

    assert response.status_code == 200
    assert database.session.get(User, farmer.id).is_active is False
