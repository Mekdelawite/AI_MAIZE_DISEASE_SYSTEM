from io import BytesIO

import pytest
from werkzeug.datastructures import FileStorage

from backend.app.routes.discussion import _message_attachment
from backend.app.models import User
from flask_jwt_extended import create_access_token


def test_jwt_access_token_expiration(app):
    assert app.config["JWT_ACCESS_TOKEN_EXPIRES"] == 900


def test_max_upload_size(app):
    private_limit = 25 * 1024 * 1024
    community_limit = 20 * 1024 * 1024
    framing_overhead = 1 * 1024 * 1024
    assert app.config["PRIVATE_MESSAGE_MAX_ATTACHMENT_BYTES"] == private_limit
    assert app.config["COMMUNITY_ATTACHMENT_MAX_BYTES"] == community_limit
    assert app.config["MAX_CONTENT_LENGTH"] == max(5 * 1024 * 1024, private_limit, community_limit) + framing_overhead


def test_private_message_attachment_rejects_over_configured_limit(app, monkeypatch):
    monkeypatch.setitem(app.config, "PRIVATE_MESSAGE_MAX_ATTACHMENT_BYTES", 8)
    upload = FileStorage(stream=BytesIO(b"123456789"), filename="note.txt", content_type="text/plain")
    with app.app_context():
        with pytest.raises(ValueError, match="Attachments must be smaller"):
            _message_attachment(upload)


def test_private_message_attachment_rejects_forged_video_mime(app, monkeypatch):
    monkeypatch.setitem(app.config, "PRIVATE_MESSAGE_MAX_ATTACHMENT_BYTES", 25 * 1024 * 1024)
    upload = FileStorage(stream=BytesIO(b"not an mp4"), filename="clip.mp4", content_type="video/mp4")
    with app.app_context():
        with pytest.raises(ValueError, match="MP4 or QuickTime media is invalid"):
            _message_attachment(upload)


def test_community_attachment_rejects_over_configured_limit(app, client, database, monkeypatch):
    monkeypatch.setitem(app.config, "COMMUNITY_ATTACHMENT_MAX_BYTES", 8)
    monkeypatch.setitem(app.config, "MAX_CONTENT_LENGTH", 1024 * 1024)
    user = User(phone_number="0900000961", full_name="Upload Farmer", role="farmer",
                preferred_language="en", is_active=True, password_hash="unused")
    database.session.add(user)
    database.session.commit()
    token = create_access_token(identity=str(user.id), additional_claims={"role": user.role})

    response = client.post(
        "/api/discussion/posts/attachments",
        headers={"Authorization": f"Bearer {token}"},
        data={"attachment": (BytesIO(b"123456789"), "notes.txt", "text/plain")},
        content_type="multipart/form-data",
    )

    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "INVALID_ATTACHMENT"


def test_community_attachment_rejects_invalid_pdf_signature(app, client, database, monkeypatch):
    monkeypatch.setitem(app.config, "COMMUNITY_ATTACHMENT_MAX_BYTES", 1024)
    user = User(phone_number="0900000962", full_name="Upload Farmer", role="farmer",
                preferred_language="en", is_active=True, password_hash="unused")
    database.session.add(user)
    database.session.commit()
    token = create_access_token(identity=str(user.id), additional_claims={"role": user.role})

    response = client.post(
        "/api/discussion/posts/attachments",
        headers={"Authorization": f"Bearer {token}"},
        data={"attachment": (BytesIO(b"not a PDF"), "notes.pdf", "application/pdf")},
        content_type="multipart/form-data",
    )

    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "INVALID_ATTACHMENT"
