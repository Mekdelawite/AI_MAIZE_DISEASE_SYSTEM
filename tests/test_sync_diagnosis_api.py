"""
=========================================================
Sprint 1 - POST /api/sync Diagnosis API Tests
=========================================================

These tests verify the real HTTP contract the frontend uses for
online AI diagnosis:

    Frontend  ->  POST /api/sync (multipart)  ->  OfflineSyncService
             ->  Diagnosis + Advisory result  ->  JSON envelope

The AI service is replaced by a stub so the tests do not load
TensorFlow or require a trained model file. Routing, JWT handling,
image handling and error mapping are exercised for real.

=========================================================
"""

import io

import pytest

from flask_jwt_extended import create_access_token
from PIL import Image

from backend.app.models import User
from backend.app.routes import sync as sync_routes
from backend.app.services.offline_sync_service import OfflineSyncError
from backend.app.services.upload_rate_limit_service import (
    UploadRateLimitService,
)
from ml_model.inference.exceptions import InvalidImageError


# =========================================================
# FIXTURES
# =========================================================

@pytest.fixture(autouse=True)
def reset_upload_rate_limit():
    """Keep the in-memory upload limiter from leaking between tests."""

    UploadRateLimitService._records.clear()
    yield
    UploadRateLimitService._records.clear()


@pytest.fixture
def farmer(database):
    user = User(
        phone_number="0911000123",
        full_name="Sync API Farmer",
        password_hash="test-hash",
        role="farmer",
        preferred_language="en",
    )
    database.session.add(user)
    database.session.commit()
    return user


def auth_headers(app, user):
    with app.app_context():
        token = create_access_token(
            identity=str(user.id),
            additional_claims={"role": user.role},
        )
    return {"Authorization": f"Bearer {token}"}


def png_upload():
    buffer = io.BytesIO()
    Image.new("RGB", (16, 16), (40, 140, 60)).save(
        buffer,
        format="PNG",
    )
    buffer.seek(0)
    return buffer


def post_sync(client, headers, **form):
    data = dict(form)
    data.setdefault("operation_id", "sync-op-1")
    data.setdefault(
        "image",
        (png_upload(), "leaf.png"),
    )
    return client.post(
        "/api/sync",
        data=data,
        headers=headers,
        content_type="multipart/form-data",
    )


# The shape returned by DiagnosisAdvisoryIntegrationService.
SYNC_RESULT = {
    "operation_id": "sync-op-1",
    "operation_type": "diagnosis",
    "status": "completed",
    "attempts": 1,
    "diagnosis_id": 12,
    "result": {
        "diagnosis": {
            "prediction": {
                "class_name": "Common_Rust",
                "confidence": 93.61,
                "model_name": "MobileNetV2",
                "prediction_time": 0.42,
            },
            "top_predictions": [
                {
                    "class_id": 2,
                    "class_name": "Common_Rust",
                    "display_name": "Common Rust",
                    "confidence": 93.61,
                },
                {
                    "class_id": 1,
                    "class_name": "Blight",
                    "display_name": "Blight",
                    "confidence": 4.12,
                },
            ],
            "database_id": 12,
            "outbreak": {"status": "queued"},
        },
        "advisory": {
            "language": "en",
            "description": "Remove affected leaves.",
        },
        "database": {
            "diagnosis_id": 12,
            "advisory_id": 9,
        },
    },
}


class StubSyncService:
    """Stand-in for OfflineSyncService."""

    def __init__(self, result=None, error=None):
        self.result = result
        self.error = error
        self.calls = []

    def synchronize_diagnosis(self, **kwargs):
        self.calls.append(kwargs)

        if self.error is not None:
            raise self.error

        return self.result


def use_sync_service(monkeypatch, service):
    monkeypatch.setattr(
        sync_routes,
        "get_sync_service",
        lambda: service,
    )


# =========================================================
# AUTHENTICATION
# =========================================================

def test_sync_requires_jwt(client):
    response = post_sync(client, headers={})

    assert response.status_code == 401


def test_sync_rejects_invalid_token(client):
    response = post_sync(
        client,
        headers={"Authorization": "Bearer not-a-real-token"},
    )

    # Flask-JWT-Extended answers a malformed token with 422 and an
    # unreadable/expired token with 401; both reject the request.
    assert response.status_code in (401, 422)


# =========================================================
# REQUEST VALIDATION
# =========================================================

def test_sync_requires_operation_id(client, app, farmer):
    response = post_sync(
        client,
        headers=auth_headers(app, farmer),
        operation_id="",
    )
    body = response.get_json()

    assert response.status_code == 400
    assert body["error"]["code"] == "OPERATION_ID_REQUIRED"


def test_sync_requires_image(client, app, farmer):
    response = client.post(
        "/api/sync",
        data={"operation_id": "sync-op-no-image"},
        headers=auth_headers(app, farmer),
        content_type="multipart/form-data",
    )
    body = response.get_json()

    assert response.status_code == 400
    assert body["success"] is False
    assert body["error"]["code"] == "IMAGE_REQUIRED"


def test_oversized_upload_returns_json_error(client, app, farmer):
    # The app-wide cap is raised to cover community attachments, so lower it
    # for this test to exercise the 413 JSON envelope cheaply.
    original_limit = app.config.get("MAX_CONTENT_LENGTH")
    app.config["MAX_CONTENT_LENGTH"] = 1024 * 1024

    try:
        response = client.post(
            "/api/sync",
            data={
                "operation_id": "sync-op-too-large",
                "image": (io.BytesIO(b"0" * (2 * 1024 * 1024)), "leaf.png"),
            },
            headers=auth_headers(app, farmer),
            content_type="multipart/form-data",
        )
    finally:
        app.config["MAX_CONTENT_LENGTH"] = original_limit

    body = response.get_json()

    assert response.status_code == 413
    assert body["success"] is False
    assert body["error"]["code"] == "IMAGE_TOO_LARGE"


def test_sync_rejects_image_above_sync_limit(client, app, farmer, monkeypatch):
    # /api/sync has its own 500 KB compressed-image limit.
    use_sync_service(monkeypatch, StubSyncService(result=SYNC_RESULT))

    response = client.post(
        "/api/sync",
        data={
            "operation_id": "sync-op-over-sync-limit",
            "image": (io.BytesIO(b"0" * (700 * 1024)), "leaf.png"),
        },
        headers=auth_headers(app, farmer),
        content_type="multipart/form-data",
    )
    body = response.get_json()

    assert response.status_code == 400
    assert body["error"]["code"] == "INVALID_SYNC_IMAGE"


def test_sync_rejects_unsupported_image_type(client, app, farmer):
    response = post_sync(
        client,
        headers=auth_headers(app, farmer),
        image=(png_upload(), "leaf.txt"),
    )
    body = response.get_json()

    assert response.status_code == 400
    assert body["error"]["code"] == "INVALID_IMAGE_TYPE"


# =========================================================
# SUCCESSFUL DIAGNOSIS
# =========================================================

def test_sync_returns_diagnosis_advisory_contract(
    client,
    app,
    farmer,
    monkeypatch,
):
    service = StubSyncService(result=SYNC_RESULT)
    use_sync_service(monkeypatch, service)

    response = post_sync(
        client,
        headers=auth_headers(app, farmer),
        operation_id="sync-op-1",
        language="en",
        explain="true",
        operation_type="diagnosis",
    )
    body = response.get_json()

    assert response.status_code == 200
    assert body["success"] is True

    data = body["data"]
    assert data["operation_id"] == "sync-op-1"
    assert data["status"] == "completed"

    diagnosis = data["result"]["diagnosis"]
    assert diagnosis["prediction"]["class_name"] == "Common_Rust"
    assert diagnosis["prediction"]["confidence"] == 93.61
    assert diagnosis["top_predictions"][0]["class_name"] == "Common_Rust"
    assert diagnosis["top_predictions"][0]["display_name"] == "Common Rust"
    assert data["result"]["advisory"]["language"] == "en"
    assert data["result"]["database"]["diagnosis_id"] == 12

    # The route must forward the exact multipart contract.
    assert len(service.calls) == 1
    call = service.calls[0]
    assert call["operation_id"] == "sync-op-1"
    assert call["operation_type"] == "diagnosis"
    assert call["language"] == "en"
    assert call["explain"] is True
    assert call["user_id"] == farmer.id
    assert str(call["image_path"]).endswith(".png")


# =========================================================
# ERROR HANDLING
# =========================================================

def chained_sync_error():
    """Build the real nested error the AI layer produces."""

    try:
        try:
            raise InvalidImageError(
                "The image does not appear to show a maize leaf. "
                "Please select a clear photo of a maize leaf."
            )
        except InvalidImageError as validation_error:
            raise OfflineSyncError(
                "Diagnosis synchronization failed: "
                f"AI diagnosis failed: {validation_error}"
            ) from validation_error
    except OfflineSyncError as sync_error:
        return sync_error


def test_sync_reports_invalid_maize_image(client, app, farmer, monkeypatch):
    use_sync_service(
        monkeypatch,
        StubSyncService(error=chained_sync_error()),
    )

    response = post_sync(
        client,
        headers=auth_headers(app, farmer),
    )
    message = response.get_json()["error"]["message"]

    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "INVALID_IMAGE"
    assert message == (
        "The image does not appear to show a maize leaf. "
        "Please select a clear photo of a maize leaf."
    )


def test_sync_does_not_leak_filesystem_paths(
    client,
    app,
    farmer,
    monkeypatch,
):
    internal_error = OfflineSyncError(
        "Diagnosis synchronization failed: AI diagnosis failed: "
        "Image file not found: "
        "D:\\Projects\\AI_MAIZE_DISEASE_SYSTEM\\uploads\\sync_abc.png"
    )
    use_sync_service(
        monkeypatch,
        StubSyncService(error=internal_error),
    )

    response = post_sync(
        client,
        headers=auth_headers(app, farmer),
    )
    body = response.get_json()

    assert response.status_code == 400
    assert body["error"]["code"] == "OFFLINE_SYNC_ERROR"

    message = body["error"]["message"]
    assert "D:" not in message
    assert "uploads" not in message
    assert "AI diagnosis failed" not in message
    assert message == (
        "The diagnosis could not be completed. "
        "Please try again with a different image."
    )


def test_sync_hides_unexpected_prediction_failure(
    client,
    app,
    farmer,
    monkeypatch,
):
    use_sync_service(
        monkeypatch,
        StubSyncService(
            error=RuntimeError("TensorFlow graph execution failed")
        ),
    )

    response = post_sync(
        client,
        headers=auth_headers(app, farmer),
    )
    body = response.get_json()

    assert response.status_code == 500
    assert body["error"]["code"] == "INTERNAL_ERROR"
    assert "TensorFlow" not in body["error"]["message"]
