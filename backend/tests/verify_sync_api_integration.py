"""
=========================================================
Sprint 1 - Real POST /api/sync Integration Evidence
=========================================================

Runs the real Flask app against the real MobileNetV2 model
(ml_model/models/best_model.h5) and the real offline sync
service. No AI mocking.

It uses the testing configuration, which points at the
separate `ai_maize_disease_test` database.

Usage:
    venv/Scripts/python.exe backend/tests/verify_sync_api_integration.py

=========================================================
"""

import json
import uuid

from pathlib import Path

from flask_jwt_extended import create_access_token

from backend.app.extensions import db
from backend.app.main import create_app
from backend.app.models import User


PROJECT_ROOT = Path(__file__).resolve().parents[2]

TEST_IMAGE = (
    PROJECT_ROOT
    / "ml_model"
    / "inference"
    / "test_images"
    / "sample.jpg"
)


def summarise(body: dict) -> dict:
    """Return the response body without the large Grad-CAM payload."""

    data = body.get("data") or {}
    result = data.get("result") or {}
    diagnosis = result.get("diagnosis") or {}
    prediction = diagnosis.get("prediction") or {}
    top_predictions = diagnosis.get("top_predictions")
    explainability = diagnosis.get("explainability") or {}

    return {
        "success": body.get("success"),
        "error": body.get("error"),
        "operation_id": data.get("operation_id"),
        "status": data.get("status"),
        "attempts": data.get("attempts"),
        "diagnosis_id": data.get("diagnosis_id"),
        "class_name": prediction.get("class_name"),
        "confidence": prediction.get("confidence"),
        "model_name": prediction.get("model_name"),
        "prediction_time": prediction.get("prediction_time"),
        "top_predictions": top_predictions,
        "advisory_keys": sorted((result.get("advisory") or {}).keys()),
        "database": result.get("database"),
        "explainability_keys": sorted(explainability.keys()),
        "has_overlay": bool(
            explainability.get("overlay")
            or explainability.get("overlay_url")
            or explainability.get("heatmap")
        ),
    }


def submit(client, headers, explain: bool) -> dict:
    operation_id = f"verify-{uuid.uuid4().hex}"

    with TEST_IMAGE.open("rb") as image_handle:
        response = client.post(
            "/api/sync",
            data={
                "operation_id": operation_id,
                "image": (image_handle, TEST_IMAGE.name),
                "operation_type": "diagnosis",
                "language": "en",
                "explain": "true" if explain else "false",
            },
            headers=headers,
            content_type="multipart/form-data",
        )

    print(f"\nPOST /api/sync (explain={explain}) -> HTTP {response.status_code}")

    body = response.get_json()
    summary = summarise(body or {})

    print(json.dumps(summary, indent=2, default=str))

    return {"status": response.status_code, "summary": summary}


def main() -> None:

    print("=" * 70)
    print("SPRINT 1 - REAL /api/sync INTEGRATION VERIFICATION")
    print("=" * 70)
    print(f"Test image: {TEST_IMAGE} (exists={TEST_IMAGE.exists()})")

    app = create_app("testing")

    with app.app_context():
        db.create_all()

        user = User.query.filter_by(
            phone_number="0911009999"
        ).first()

        if user is None:
            user = User(
                phone_number="0911009999",
                full_name="Sprint 1 Verification Farmer",
                password_hash="test-hash",
                role="farmer",
                preferred_language="en",
            )
            db.session.add(user)
            db.session.commit()

        token = create_access_token(
            identity=str(user.id),
            additional_claims={"role": user.role},
        )

    client = app.test_client()
    headers = {"Authorization": f"Bearer {token}"}

    print("\nGET /health ->", client.get("/health").get_json())

    without_gradcam = submit(client, headers, explain=False)
    with_gradcam = submit(client, headers, explain=True)

    unauthorized = client.post(
        "/api/sync",
        data={"operation_id": "verify-unauthorized"},
        content_type="multipart/form-data",
    )
    print(f"\nPOST /api/sync without JWT -> HTTP {unauthorized.status_code}")

    print("\n" + "=" * 70)
    print("VERIFICATION OUTCOME")
    print("=" * 70)

    checks = {
        "normal diagnosis 200": without_gradcam["status"] == 200,
        "prediction returned": bool(
            without_gradcam["summary"]["class_name"]
        ),
        "top predictions returned": bool(
            without_gradcam["summary"]["top_predictions"]
        ),
        "advisory returned": bool(
            without_gradcam["summary"]["advisory_keys"]
        ),
        "gradcam request 200": with_gradcam["status"] == 200,
        "gradcam overlay returned": bool(
            with_gradcam["summary"]["has_overlay"]
        ),
        "unauthorized rejected": unauthorized.status_code == 401,
    }

    for name, passed in checks.items():
        print(f"{'PASS' if passed else 'FAIL'}  {name}")


if __name__ == "__main__":
    main()
