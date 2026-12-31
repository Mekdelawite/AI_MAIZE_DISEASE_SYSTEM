from flask_jwt_extended import create_access_token

from backend.app.models import DiagnosisRecord, OfflineSyncRecord, User


def test_delete_farmer_removes_own_offline_sync_before_diagnosis(client, database, app):
    owner = User(phone_number="0900000201", full_name="Owner", role="farmer")
    owner.set_password("test-password")
    other = User(phone_number="0900000202", full_name="Other", role="farmer")
    other.set_password("test-password")
    database.session.add_all([owner, other])
    database.session.flush()
    owner_id, other_id = owner.id, other.id

    diagnoses = [
        DiagnosisRecord(user_id=user_id, disease_class="Healthy", confidence=0.9)
        for user_id in (owner_id, other_id)
    ]
    database.session.add_all(diagnoses)
    database.session.flush()
    owner_diagnosis_id, other_diagnosis_id = (record.id for record in diagnoses)
    database.session.add_all([
        OfflineSyncRecord(operation_id="owner-operation", user_id=owner_id,
                          operation_type="diagnosis", diagnosis_id=owner_diagnosis_id),
        OfflineSyncRecord(operation_id="other-operation", user_id=other_id,
                          operation_type="diagnosis", diagnosis_id=other_diagnosis_id),
    ])
    database.session.commit()

    with app.app_context():
        token = create_access_token(identity=str(owner_id))
    response = client.delete("/api/profile/account", json={"password": "test-password"},
                             headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    assert database.session.get(User, owner_id) is None
    assert database.session.get(DiagnosisRecord, owner_diagnosis_id) is None
    assert OfflineSyncRecord.query.filter_by(user_id=owner_id).count() == 0
    assert database.session.get(User, other_id) is not None
    assert database.session.get(DiagnosisRecord, other_diagnosis_id) is not None
    assert OfflineSyncRecord.query.filter_by(user_id=other_id, diagnosis_id=other_diagnosis_id).count() == 1
