"""
=========================================================
Discussion & Agricultural Communication Routes
=========================================================

Provides communication between farmers and extension agents.

Post types:
    - question
    - advisory
    - announcement
    - alert

Farmers:
    - view posts
    - create questions
    - reply to posts

Extension agents:
    - view posts
    - create advisories, announcements, and alerts
    - reply to posts

Location targeting is supported for extension-agent posts.
=========================================================
"""

from __future__ import annotations

import io
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

from flask import Blueprint, current_app, jsonify, request, send_file, send_from_directory, url_for
from flask_jwt_extended import get_jwt, get_jwt_identity, jwt_required
from sqlalchemy import and_, or_
from sqlalchemy.exc import IntegrityError
from PIL import Image, UnidentifiedImageError
from werkzeug.utils import secure_filename
from werkzeug.exceptions import RequestEntityTooLarge

from backend.app.extensions import db
from backend.app.models import (
    DiscussionPost,
    DiscussionReply,
    DiscussionPostLike,
    DiagnosisRecord,
    ExtensionAgent,
    FarmerProfile,
    User,
    GeographyKebele,
    FarmerNotification,
    PrivateConversation,
    PrivateMessage,
)
from backend.app.routes.extension import _get_authenticated_agent
from backend.app.routes.auth import roles_required


discussion_bp = Blueprint(
    "discussion",
    __name__,
    url_prefix="/api/discussion",
)


# =========================================================
# Constants
# =========================================================

FARMER_POST_TYPES = {"question"}

EXTENSION_POST_TYPES = {
    "advisory",
    "announcement",
    "alert",
}

ALL_POST_TYPES = FARMER_POST_TYPES | EXTENSION_POST_TYPES

VALID_PRIORITIES = {
    "normal",
    "important",
    "urgent",
}

MAX_TITLE_LENGTH = 200
MAX_CONTENT_LENGTH = 10000
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_IMAGE_PIXELS = 20_000_000
IMAGE_FORMATS = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}
DISCUSSION_IMAGE_NAME = re.compile(r"^\d+_[a-f0-9]{32}\.(?:jpg|png|webp)$")
COMMUNITY_ATTACHMENT_TYPES = {
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
    ".pdf": "application/pdf", ".txt": "text/plain", ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}
COMMUNITY_ATTACHMENT_NAME = re.compile(r"^\d+_[a-f0-9]{32}\.(?:jpg|jpeg|png|webp|pdf|txt|doc|docx)$")


# =========================================================
# Response Helpers
# =========================================================

def success_response(data, status_code=200):
    return jsonify({
        "success": True,
        "data": data,
    }), status_code


def error_response(code, message, status_code):
    return jsonify({
        "success": False,
        "error": {
            "code": code,
            "message": message,
        },
    }), status_code


@discussion_bp.app_errorhandler(RequestEntityTooLarge)
def request_too_large(_error):
    return error_response("REQUEST_TOO_LARGE", "The request exceeds the configured upload limit.", 413)


# =========================================================
# Authentication Helpers
# =========================================================

def _get_authenticated_user():
    """
    Return the currently authenticated active user.
    """

    identity = get_jwt_identity()

    try:
        user_id = int(identity)
    except (TypeError, ValueError):
        return None

    user = db.session.get(User, user_id)

    if user is None or not user.is_active:
        return None

    return user


def _get_user_role():
    """
    Get normalized role from the JWT claims.
    """

    claims = get_jwt()

    return str(
        claims.get("role", "")
    ).strip().lower()


# =========================================================
# Serialization
# =========================================================

def _serialize_post(post: DiscussionPost, current_user: User | None = None):
    author = post.author

    replies = sorted(
        post.replies,
        key=lambda reply: reply.created_at or datetime.min.replace(
            tzinfo=timezone.utc
        ),
    )

    author_profile = getattr(author, "extension_agent_profile", None) if author else None
    image_filename = Path(post.image_path).name if post.image_path else None
    image_url = None
    if image_filename and DISCUSSION_IMAGE_NAME.fullmatch(image_filename):
        image_url = url_for("discussion.serve_post_image", filename=image_filename)
    attachment = None
    attachment_filename = Path(post.attachment_path).name if post.attachment_path else None
    if attachment_filename and COMMUNITY_ATTACHMENT_NAME.fullmatch(attachment_filename):
        attachment = {
            "name": post.attachment_name,
            "mime_type": post.attachment_mime_type,
            "size": post.attachment_size,
            "url": url_for("discussion.serve_post_attachment", filename=attachment_filename),
        }

    return {
        "id": post.id,
        "author_id": author.id if author else None,
        "author_name": author.full_name if author else None,
        "author_role": author.role if author else None,
        # The current schema stores certification numbers but has no reviewed
        # verification state, so a certification value alone must not earn a badge.
        "author_verified": False,
        "author": {
            "id": author.id if author else None,
            "full_name": author.full_name if author else None,
            "role": author.role if author else None,
        },
        "post_type": post.post_type,
        "title": post.title,
        "content": post.content,
        "image_path": post.image_path,
        "image_url": image_url,
        "attachment": attachment,
        "diagnosis_id": post.diagnosis_id,
        "target_location": {
            "region": post.target_region,
            "woreda": post.target_woreda,
            "kebele": post.target_kebele,
        },
        "priority": post.priority,
        "reply_count": len(replies),
        "replies_count": len(replies),
        "likes_count": len(post.likes),
        "liked_by_current_user": bool(
            current_user and any(like.user_id == current_user.id for like in post.likes)
        ),
        "region": (
            author_profile.region if author_profile
            else getattr(getattr(author, "farmer_profile", None), "region", None)
        ) if author else None,
        "woreda": (
            author_profile.woreda if author_profile
            else getattr(getattr(author, "farmer_profile", None), "woreda", None)
        ) if author else None,
        "created_at": (
            post.created_at.isoformat()
            if post.created_at
            else None
        ),
        "updated_at": (
            post.updated_at.isoformat()
            if post.updated_at
            else None
        ),
    }


def _serialize_reply(reply: DiscussionReply):
    if reply.extension_agent_id is not None:
        author = reply.extension_agent
        author_role = "extension_agent"
    else:
        author = reply.farmer
        author_role = "farmer"

    return {
        "id": reply.id,
        "post_id": reply.post_id,
        "author_id": author.id if author else None,
        "author_name": author.full_name if author else None,
        "author": {
            "id": author.id if author else None,
            "full_name": author.full_name if author else None,
            "role": author_role,
        },
        "content": reply.content,
        "created_at": (
            reply.created_at.isoformat()
            if reply.created_at
            else None
        ),
        "updated_at": (
            reply.updated_at.isoformat()
            if reply.updated_at
            else None
        ),
    }


def _owned_post_or_error(post_id: int, user: User):
    post = db.session.get(DiscussionPost, post_id)
    if post is None:
        return None, error_response("NOT_FOUND", "Discussion post not found.", 404)
    if post.author_id != user.id:
        return None, error_response("FORBIDDEN", "You can only change your own posts.", 403)
    return post, None


def _post_visibility_error(post: DiscussionPost, user: User):
    """Enforce global, public-area, and private Kebele/diagnosis visibility."""
    if user.role == "admin":
        return None

    is_global = not any((post.target_region, post.target_woreda, post.target_kebele, post.target_kebele_id, post.diagnosis_id))
    if is_global:
        return None

    profile = FarmerProfile.query.filter_by(user_id=user.id).first() if user.role == "farmer" else None
    agent = db.session.get(ExtensionAgent, user.id) if user.role == "extension_agent" else None

    if user.role == "extension_agent" and (agent is None or not user.is_active or agent.account_status != "active"):
        return error_response("FORBIDDEN", "An active Extension Agent account is required.", 403)

    area_region = profile.region if profile else agent.region if agent else None
    area_woreda = profile.woreda if profile else agent.woreda if agent else None
    area_kebele_id = profile.kebele_id if profile else agent.kebele_id if agent else None
    area_kebele_name = profile.kebele if profile else agent.kebele_record.name_en if agent and agent.kebele_record else None

    if post.diagnosis_id:
        diagnosis = db.session.get(DiagnosisRecord, post.diagnosis_id)
        farmer = diagnosis.user if diagnosis else None
        farmer_profile = farmer.farmer_profile if farmer else None
        if user.role == "farmer":
            allowed = diagnosis is not None and diagnosis.user_id == user.id
        else:
            _, assigned_agent = _get_authenticated_agent()
            allowed = bool(
                assigned_agent
                and farmer is not None
                and farmer.role == "farmer"
                and farmer_profile is not None
                and farmer_profile.kebele_id == assigned_agent.kebele_id
            )
        if not allowed:
            return error_response("NOT_FOUND", "Discussion not found.", 404)

    if post.target_region and area_region != post.target_region:
        return error_response("NOT_FOUND", "Discussion not found.", 404)
    if post.target_woreda and area_woreda != post.target_woreda:
        return error_response("NOT_FOUND", "Discussion not found.", 404)
    if post.target_kebele_id:
        if area_kebele_id != post.target_kebele_id:
            return error_response("NOT_FOUND", "Discussion not found.", 404)
    elif post.target_kebele:
        if area_kebele_name != post.target_kebele or not area_kebele_id:
            return error_response("NOT_FOUND", "Discussion not found.", 404)
    return None


def _visible_posts_query(query, user: User):
    """Apply visibility in SQL so pagination and counts cannot leak other cases."""
    if user.role == "admin":
        return query

    global_scope = and_(
        DiscussionPost.target_region.is_(None),
        DiscussionPost.target_woreda.is_(None),
        DiscussionPost.target_kebele.is_(None),
        DiscussionPost.target_kebele_id.is_(None),
        DiscussionPost.diagnosis_id.is_(None),
    )
    scopes = [global_scope]

    if user.role == "farmer":
        profile = FarmerProfile.query.filter_by(user_id=user.id).first()
        if profile is None:
            return query.filter(global_scope)
        scopes.append(and_(
            DiscussionPost.target_region == profile.region,
            DiscussionPost.target_woreda.is_(None),
            DiscussionPost.target_kebele.is_(None),
            DiscussionPost.target_kebele_id.is_(None),
            DiscussionPost.diagnosis_id.is_(None),
        ))
        if profile.woreda:
            scopes.append(and_(
                DiscussionPost.target_region == profile.region,
                DiscussionPost.target_woreda == profile.woreda,
                DiscussionPost.target_kebele.is_(None),
                DiscussionPost.target_kebele_id.is_(None),
                DiscussionPost.diagnosis_id.is_(None),
            ))
        if profile.kebele_id:
            scopes.extend([
                DiscussionPost.target_kebele_id == profile.kebele_id,
                and_(DiscussionPost.target_region == profile.region, DiscussionPost.target_woreda == profile.woreda,
                     DiscussionPost.target_kebele == profile.kebele, DiscussionPost.target_kebele_id.is_(None)),
                DiscussionPost.diagnosis.has(DiagnosisRecord.user.has(User.id == user.id)),
            ])
        return query.filter(or_(*scopes))

    if user.role == "extension_agent":
        agent = db.session.get(ExtensionAgent, user.id)
        if agent is None or not user.is_active or agent.account_status != "active":
            return query.filter(global_scope)
        scopes.append(and_(
            DiscussionPost.target_region == agent.region,
            DiscussionPost.target_woreda.is_(None),
            DiscussionPost.target_kebele.is_(None),
            DiscussionPost.target_kebele_id.is_(None),
            DiscussionPost.diagnosis_id.is_(None),
        ))
        if agent.woreda:
            scopes.append(and_(
                DiscussionPost.target_region == agent.region,
                DiscussionPost.target_woreda == agent.woreda,
                DiscussionPost.target_kebele.is_(None),
                DiscussionPost.target_kebele_id.is_(None),
                DiscussionPost.diagnosis_id.is_(None),
            ))
        if agent.kebele_id:
            scopes.extend([
                DiscussionPost.target_kebele_id == agent.kebele_id,
                and_(DiscussionPost.target_region == agent.region, DiscussionPost.target_woreda == agent.woreda,
                     DiscussionPost.target_kebele == (agent.kebele_record.name_en if agent.kebele_record else None),
                     DiscussionPost.target_kebele_id.is_(None)),
                DiscussionPost.diagnosis.has(DiagnosisRecord.user.has(User.farmer_profile.has(FarmerProfile.kebele_id == agent.kebele_id))),
            ])
        return query.filter(or_(*scopes))

    return query.filter(global_scope)


def _valid_owned_image(image_path: str | None, user: User) -> bool:
    if not image_path:
        return True
    filename = Path(image_path).name
    if not filename.startswith(f"{user.id}_") or not DISCUSSION_IMAGE_NAME.fullmatch(filename):
        return False
    return (Path(current_app.config["UPLOAD_DIR"]) / "community" / filename).is_file()


def _valid_owned_attachment(path: str | None, user: User) -> bool:
    if not path:
        return True
    filename = Path(path).name
    if not filename.startswith(f"{user.id}_") or not COMMUNITY_ATTACHMENT_NAME.fullmatch(filename):
        return False
    return (Path(current_app.config["UPLOAD_DIR"]) / "community_attachments" / filename).is_file()


def _active_private_participant(user: User | None) -> bool:
    if user is None or not user.is_active or user.role not in {"farmer", "extension_agent"}:
        return False
    if user.role == "farmer":
        profile = db.session.get(FarmerProfile, user.id)
        return bool(profile and profile.kebele_id)
    _, agent = _get_authenticated_agent() if str(get_jwt_identity()) == str(user.id) else (None, None)
    return bool(agent and agent.kebele_id and agent.kebele_record)


def _conversation_authorized(conversation: PrivateConversation, user: User) -> bool:
    if not _active_private_participant(user):
        return False
    farmer = db.session.get(User, conversation.farmer_id)
    agent_user = db.session.get(User, conversation.extension_agent_id)
    farmer_profile = db.session.get(FarmerProfile, conversation.farmer_id)
    agent = db.session.get(ExtensionAgent, conversation.extension_agent_id)
    if (
        farmer is None or farmer.role != "farmer" or not farmer.is_active
        or farmer_profile is None or not farmer_profile.kebele_id
        or agent_user is None or agent_user.role != "extension_agent" or not agent_user.is_active
        or agent is None or agent.account_status != "active" or not agent.kebele_id
        or farmer_profile.kebele_id != agent.kebele_id
    ):
        return False
    return user.id in {conversation.farmer_id, conversation.extension_agent_id}


def _serialize_private_message(message: PrivateMessage, user_id: int) -> dict:
    if message.attachment_path:
        attachment_url = url_for("discussion.private_message_attachment", message_id=message.id)
    else:
        attachment_url = None
    return {
        "id": message.id,
        "conversation_id": message.conversation_id,
        "sender_id": message.sender_id,
        "recipient_id": message.recipient_id,
        "content": message.content,
        "created_at": message.created_at.isoformat() if message.created_at else None,
        "status": "read" if message.read_at else "delivered" if message.delivered_at else "sent",
        "delivered_at": message.delivered_at.isoformat() if message.delivered_at else None,
        "read_at": message.read_at.isoformat() if message.read_at else None,
        "attachment": ({
            "name": message.attachment_name,
            "mime_type": message.attachment_mime_type,
            "kind": message.attachment_kind,
            "size": message.attachment_size,
            "url": attachment_url,
        } if message.attachment_path else None),
        "is_mine": message.sender_id == user_id,
    }


def _ensure_private_message_notification(message: PrivateMessage) -> None:
    """Persist a recipient-only inbox notification; message persistence is independent."""
    if message.notification_created:
        return
    recipient = db.session.get(User, message.recipient_id)
    sender = db.session.get(User, message.sender_id)
    if recipient is None or sender is None:
        return
    preview = (message.content or "Sent an attachment").strip().replace("\n", " ")[:180]
    region = ""
    profile = db.session.get(FarmerProfile, recipient.id)
    agent = db.session.get(ExtensionAgent, recipient.id)
    if profile:
        region = profile.region or ""
    elif agent:
        region = agent.region or ""
    notification = FarmerNotification(
        user_id=recipient.id,
        title_en=f"New message from {sender.full_name}",
        title_am=f"ከ{sender.full_name} አዲስ መልዕክት",
        message_en=preview,
        message_am=preview,
        region=region,
        notification_type="private_message",
        dedupe_key=f"private-message:{message.id}",
        conversation_id=message.conversation_id,
    )
    try:
        db.session.add(notification)
        message.notification_created = True
        db.session.commit()
        # Existing Web Push checks the farmer's explicit subscription, preference,
        # and quiet hours. Agents receive the persistent in-app notification.
        if recipient.role == "farmer":
            from backend.app.services.web_push_service import WebPushService
            WebPushService.enqueue_notification(notification)
    except Exception:
        db.session.rollback()
        current_app.logger.exception("Could not persist private-message notification %s", message.id)


def _message_attachment(upload):
    if upload is None or not upload.filename:
        return None
    name = Path(upload.filename).name
    safe_name = secure_filename(name)
    if not safe_name or len(safe_name) > 255:
        raise ValueError("Choose a valid attachment filename.")
    extension = Path(safe_name).suffix.lower()
    content_type = (upload.mimetype or "").lower().split(";")[0].strip()
    max_bytes = int(current_app.config.get("PRIVATE_MESSAGE_MAX_ATTACHMENT_BYTES", 25 * 1024 * 1024))
    data = upload.stream.read(max_bytes + 1)
    if not data or len(data) > max_bytes:
        raise ValueError(f"Attachments must be smaller than {max_bytes // (1024 * 1024)} MB.")

    mime_by_extension = {
        ".jpg": ("image/jpeg", "image"), ".jpeg": ("image/jpeg", "image"),
        ".png": ("image/png", "image"), ".webp": ("image/webp", "image"),
        ".pdf": ("application/pdf", "document"), ".txt": ("text/plain", "document"),
        ".doc": ("application/msword", "document"),
        ".docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "document"),
        ".mp3": ("audio/mpeg", "audio"), ".wav": ("audio/wav", "audio"),
        ".m4a": ("audio/mp4", "audio"), ".ogg": ("audio/ogg", "audio"),
        ".oga": ("audio/ogg", "audio"), ".webm": ("audio/webm", "audio"),
        ".mp4": ("video/mp4", "video"), ".mov": ("video/quicktime", "video"),
    }
    expected = mime_by_extension.get(extension)
    if extension == ".webm" and content_type == "video/webm":
        expected = ("video/webm", "video")
    if expected is None or content_type != expected[0]:
        raise ValueError("Unsupported attachment type or MIME type does not match its file extension.")
    kind = expected[1]
    if kind == "image":
        try:
            with Image.open(io.BytesIO(data)) as image:
                if image.format not in IMAGE_FORMATS or image.width * image.height > MAX_IMAGE_PIXELS:
                    raise ValueError("Use a valid JPG, PNG, or WEBP image under 20 megapixels.")
                image.verify()
        except (UnidentifiedImageError, OSError) as error:
            raise ValueError("The uploaded image is invalid.") from error
    elif extension == ".pdf" and not data.startswith(b"%PDF-"):
        raise ValueError("The uploaded PDF is invalid.")
    elif extension == ".docx" and not data.startswith(b"PK"):
        raise ValueError("The uploaded Word document is invalid.")
    elif extension == ".doc" and not data.startswith(bytes.fromhex("D0CF11E0A1B11AE1")):
        raise ValueError("The uploaded Word document is invalid.")
    elif extension == ".txt" and b"\x00" in data:
        raise ValueError("Text attachments cannot contain binary data.")
    elif extension == ".mp3" and not (
        data.startswith(b"ID3") or (len(data) > 1 and data[0] == 0xFF and data[1] & 0xE0 == 0xE0)
    ):
        raise ValueError("The uploaded MP3 audio is invalid.")
    elif extension == ".wav" and not (data.startswith(b"RIFF") and data[8:12] == b"WAVE"):
        raise ValueError("The uploaded WAV audio is invalid.")
    elif extension in {".ogg", ".oga"} and not data.startswith(b"OggS"):
        raise ValueError("The uploaded OGG audio is invalid.")
    elif extension in {".m4a", ".mp4", ".mov"} and not (len(data) >= 12 and data[4:8] == b"ftyp"):
        raise ValueError("The uploaded MP4 or QuickTime media is invalid.")
    elif extension == ".webm" and not data.startswith(bytes.fromhex("1A45DFA3")):
        raise ValueError("The uploaded WebM media is invalid.")
    return {"name": name, "safe_name": safe_name, "mime_type": content_type,
            "kind": kind, "size": len(data), "data": data, "extension": extension}


# =========================================================
# Location Helpers
# =========================================================

def _normalize_location(value):
    """
    Normalize optional location values.

    Empty strings are converted to None.
    """

    if value is None:
        return None

    value = str(value).strip()

    return value if value else None


def _validate_extension_targeting(data):
    """
    Validate location targeting supplied by an extension agent.

    A lower-level location requires the higher-level location.

    Examples:
        kebele requires woreda and region
        woreda requires region
    """

    region = _normalize_location(data.get("target_region"))
    woreda = _normalize_location(data.get("target_woreda"))
    kebele = _normalize_location(data.get("target_kebele"))

    if woreda and not region:
        return None, None, (
            "INVALID_LOCATION",
            "target_region is required when target_woreda is provided.",
        )

    if kebele and not woreda:
        return None, None, (
            "INVALID_LOCATION",
            "target_woreda is required when target_kebele is provided.",
        )

    return (
        region,
        woreda,
        kebele,
    ), None, None


# =========================================================
# Community Post Notifications
# =========================================================

def _notify_community_post(post: DiscussionPost) -> None:
    """
    After a discussion post is committed, create in-app notifications for all
    area-matched recipients — excluding the post author.

    Rules
    -----
    - Extension Agent post  →  notify all Farmers in the same kebele_id.
    - Farmer post           →  notify all active Extension Agents in the same kebele_id.
    - Falls back to woreda/region matching when kebele_id is unavailable.
    - Each (recipient_id, post_id) pair is deduped via ``dedupe_key``.
    - Failures are silent (logged only) so post creation always succeeds.
    """
    try:
        author = db.session.get(User, post.author_id)
        if author is None:
            return

        # ── Resolve the kebele / area of the author ──────────────────────
        kebele_id:  str  | None = None
        woreda:     str  | None = None
        region_str: str  | None = None

        if author.role == "extension_agent":
            agent = db.session.get(ExtensionAgent, author.id)
            if agent is None:
                return
            kebele_id  = agent.kebele_id
            woreda     = agent.woreda
            region_str = agent.region
        elif author.role == "farmer":
            profile = db.session.get(FarmerProfile, author.id)
            if profile is None:
                return
            kebele_id  = profile.kebele_id
            woreda     = profile.woreda
            region_str = profile.region
        else:
            return  # admin posts do not trigger notifications

        if not region_str:
            return

        # ── Build author label (privacy-masked for farmers) ──────────────
        if author.role == "farmer":
            farmer_id = author.id
            author_label = f"FMR-{str(farmer_id).zfill(4)}"
        else:
            author_label = author.full_name or "Extension Agent"

        # ── Select recipients ─────────────────────────────────────────────
        recipients: list[User] = []

        if author.role == "extension_agent":
            # Farmers in the same kebele
            farmer_q = (
                db.session.query(User)
                .join(FarmerProfile, FarmerProfile.user_id == User.id)
                .filter(User.role == "farmer", User.is_active.is_(True))
                .filter(User.id != author.id)
            )
            if kebele_id:
                farmer_q = farmer_q.filter(FarmerProfile.kebele_id == kebele_id)
            elif woreda:
                farmer_q = farmer_q.filter(
                    FarmerProfile.region == region_str,
                    FarmerProfile.woreda == woreda,
                )
            else:
                farmer_q = farmer_q.filter(FarmerProfile.region == region_str)
            recipients = farmer_q.all()

        elif author.role == "farmer":
            # Active agents in the same kebele
            agent_q = (
                db.session.query(User)
                .join(ExtensionAgent, ExtensionAgent.user_id == User.id)
                .filter(
                    User.role == "extension_agent",
                    User.is_active.is_(True),
                    ExtensionAgent.account_status == "active",
                )
                .filter(User.id != author.id)
            )
            if kebele_id:
                agent_q = agent_q.filter(ExtensionAgent.kebele_id == kebele_id)
            elif woreda:
                agent_q = agent_q.filter(
                    ExtensionAgent.region == region_str,
                    ExtensionAgent.woreda == woreda,
                )
            else:
                agent_q = agent_q.filter(ExtensionAgent.region == region_str)
            recipients = agent_q.all()

        if not recipients:
            return

        # ── Kebele display name for the notification body ─────────────────
        kebele_display = "your Kebele"
        if kebele_id:
            keb_record = db.session.get(GeographyKebele, kebele_id)
            if keb_record and keb_record.name_en:
                kebele_display = keb_record.name_en

        # ── Build bilingual titles / messages ─────────────────────────────
        topic = post.post_type or "post"
        topic_am_map = {
            "question":     "ጥያቄ",
            "advisory":     "ምክር",
            "announcement": "ማስታወቂያ",
            "alert":        "ማስጠንቀቂያ",
        }
        topic_am = topic_am_map.get(topic, "ልጥፍ")

        if author.role == "extension_agent":
            title_en = f"New {topic} in {kebele_display}"
            title_am = f"አዲስ {topic_am} ፣ {kebele_display}"
            msg_en   = (
                f"{author_label} shared a new {topic} in {kebele_display}: "
                f"{post.title[:120]}"
            )
            msg_am   = (
                f"{author_label} አዲስ {topic_am} አጋርቷል ({kebele_display}): "
                f"{post.title[:120]}"
            )
        else:
            title_en = f"New farmer post in {kebele_display}"
            title_am = f"አዲስ የአርሶ አደር ልጥፍ — {kebele_display}"
            msg_en   = (
                f"Farmer {author_label} posted a {topic} in {kebele_display}: "
                f"{post.title[:120]}"
            )
            msg_am   = (
                f"አርሶ አደር {author_label} {topic_am} ተለጠፈ ({kebele_display}): "
                f"{post.title[:120]}"
            )

        # ── Create one notification per recipient (deduped) ───────────────
        created: list[FarmerNotification] = []
        for recipient in recipients:
            dedupe = f"community-post:{post.id}:{recipient.id}"
            # Check if already exists (retry-safe)
            exists = (
                FarmerNotification.query
                .filter_by(dedupe_key=dedupe)
                .first()
            )
            if exists:
                continue
            notif = FarmerNotification(
                user_id=recipient.id,
                title_en=title_en,
                title_am=title_am,
                message_en=msg_en,
                message_am=msg_am,
                region=region_str,
                notification_type="community_post",
                dedupe_key=dedupe,
                discussion_post_id=post.id,
            )
            db.session.add(notif)
            created.append(notif)

        if not created:
            return

        db.session.commit()

        # ── Optional Web Push to farmers ──────────────────────────────────
        for notif in created:
            recipient = db.session.get(User, notif.user_id)
            if recipient and recipient.role == "farmer":
                try:
                    from backend.app.services.web_push_service import WebPushService
                    WebPushService.enqueue_notification(notif)
                except Exception:
                    pass  # best-effort

    except Exception:
        db.session.rollback()
        current_app.logger.exception(
            "Could not create community-post notifications for post %s",
            getattr(post, "id", "?"),
        )


# =========================================================
# Create Post
# =========================================================

@discussion_bp.route("/posts", methods=["POST"])
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def create_post():
    """
    Create a farmer question or extension-agent communication post.
    """

    user = _get_authenticated_user()

    if user is None:
        return error_response(
            "UNAUTHORIZED",
            "Authenticated user was not found or is inactive.",
            401,
        )

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return error_response(
            "INVALID_REQUEST",
            "Request body must be a JSON object.",
            400,
        )

    post_type = str(
        data.get("post_type", "")
    ).strip().lower()

    title = str(
        data.get("title", "")
    ).strip()

    content = str(
        data.get("content", "")
    ).strip()

    if not post_type:
        return error_response(
            "VALIDATION_ERROR",
            "post_type is required.",
            400,
        )

    if post_type not in ALL_POST_TYPES:
        return error_response(
            "INVALID_POST_TYPE",
            (
                "post_type must be one of: "
                "question, advisory, announcement, alert."
            ),
            400,
        )

    if user.role == "farmer" and post_type not in FARMER_POST_TYPES:
        return error_response(
            "FORBIDDEN",
            "Farmers can only create question posts.",
            403,
        )

    if (
        user.role == "extension_agent"
        and post_type not in EXTENSION_POST_TYPES
    ):
        return error_response(
            "FORBIDDEN",
            (
                "Extension agents can create advisory, "
                "announcement, or alert posts."
            ),
            403,
        )

    if not title:
        return error_response(
            "VALIDATION_ERROR",
            "title is required.",
            400,
        )

    if len(title) > MAX_TITLE_LENGTH:
        return error_response(
            "VALIDATION_ERROR",
            f"title cannot exceed {MAX_TITLE_LENGTH} characters.",
            400,
        )

    if not content:
        return error_response(
            "VALIDATION_ERROR",
            "content is required.",
            400,
        )

    if len(content) > MAX_CONTENT_LENGTH:
        return error_response(
            "VALIDATION_ERROR",
            f"content cannot exceed {MAX_CONTENT_LENGTH} characters.",
            400,
        )

    image_path = _normalize_location(
        data.get("image_path")
    )

    if not _valid_owned_image(image_path, user):
        return error_response(
            "INVALID_IMAGE",
            "Choose an image uploaded by your account.",
            400,
        )

    attachment_path = _normalize_location(data.get("attachment_path"))
    if not _valid_owned_attachment(attachment_path, user):
        return error_response("INVALID_ATTACHMENT", "Choose a file uploaded by your account.", 400)
    attachment_file = (Path(current_app.config["UPLOAD_DIR"]) / "community_attachments" / Path(attachment_path).name) if attachment_path else None
    attachment_name = secure_filename(str(data.get("attachment_name") or ""))[:255] if attachment_file else None
    if attachment_file and not attachment_name:
        attachment_name = attachment_file.name

    diagnosis_id = data.get("diagnosis_id")

    if diagnosis_id is not None:
        try:
            diagnosis_id = int(diagnosis_id)
        except (TypeError, ValueError):
            return error_response(
                "VALIDATION_ERROR",
                "diagnosis_id must be an integer.",
                400,
            )

        diagnosis = db.session.get(
            DiagnosisRecord,
            diagnosis_id,
        )

        if diagnosis is None:
            return error_response(
                "NOT_FOUND",
                "The specified diagnosis was not found.",
                404,
            )

        # A farmer may only link their own diagnosis.
        if user.role == "farmer" and diagnosis.user_id != user.id:
            return error_response(
                "FORBIDDEN",
                "You can only link your own diagnosis.",
                403,
            )
        if user.role == "extension_agent":
            _, agent = _get_authenticated_agent()
            farmer_profile = (
                diagnosis.user.farmer_profile
                if diagnosis.user
                else None
            )
            if (
                agent is None
                or farmer_profile is None
                or diagnosis.user is None
                or diagnosis.user.role != "farmer"
                or farmer_profile.kebele_id != agent.kebele_id
            ):
                return error_response(
                    "FORBIDDEN",
                    "You can only link diagnoses from farmers in your assigned Kebele.",
                    403,
                )

    priority = str(
        data.get("priority", "normal")
    ).strip().lower()

    if priority not in VALID_PRIORITIES:
        return error_response(
            "INVALID_PRIORITY",
            "priority must be normal, important, or urgent.",
            400,
        )

    target_region = None
    target_woreda = None
    target_kebele = None
    target_kebele_id = None

    if user.role == "extension_agent":
        location_result, _, location_error = (
            _validate_extension_targeting(data)
        )

        if location_error:
            code, message = location_error

            return error_response(
                code,
                message,
                400,
            )

        (
            target_region,
            target_woreda,
            target_kebele,
        ) = location_result
        agent = db.session.get(ExtensionAgent, user.id)
        if agent is None or not user.is_active or agent.account_status != "active":
            return error_response(
                "FORBIDDEN",
                "An active Extension Agent account is required.",
                403,
            )
        if target_region and target_region != agent.region:
            return error_response("FORBIDDEN", "Posts cannot target another Region.", 403)
        if target_woreda and target_woreda != agent.woreda:
            return error_response("FORBIDDEN", "Posts cannot target another Woreda.", 403)
        if target_kebele:
            _, assigned_agent = _get_authenticated_agent()
            if (
                assigned_agent is None
                or assigned_agent.kebele_record is None
                or target_kebele != assigned_agent.kebele_record.name_en
            ):
                return error_response("FORBIDDEN", "Posts cannot target another Kebele.", 403)
            target_kebele_id = assigned_agent.kebele_id

    else:
        # Farmers do not define the audience of their question.
        target_region = None
        target_woreda = None
        target_kebele = None

    post = DiscussionPost(
        author_id=user.id,
        post_type=post_type,
        title=title,
        content=content,
        image_path=image_path,
        attachment_path=attachment_path,
        attachment_name=attachment_name,
        attachment_mime_type=COMMUNITY_ATTACHMENT_TYPES.get(attachment_file.suffix.lower()) if attachment_file else None,
        attachment_size=attachment_file.stat().st_size if attachment_file else None,
        diagnosis_id=diagnosis_id,
        target_region=target_region,
        target_woreda=target_woreda,
        target_kebele=target_kebele,
        target_kebele_id=target_kebele_id,
        priority=priority,
    )

    db.session.add(post)
    db.session.commit()

    # Fire-and-forget: notify area recipients after the post is committed.
    # Failures are logged and suppressed — post creation always succeeds.
    _notify_community_post(post)

    return success_response(
        _serialize_post(post, user),
        201,
    )


# =========================================================
# List Posts
# =========================================================

@discussion_bp.route("/posts", methods=["GET"])
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def list_posts():
    """
    List discussion posts.

    Supports:
        page
        per_page
        search
        post_type
        priority
    """

    user = _get_authenticated_user()

    if user is None:
        return error_response(
            "UNAUTHORIZED",
            "Authenticated user was not found or is inactive.",
            401,
        )

    try:
        page = max(
            int(request.args.get("page", 1)),
            1,
        )
    except (TypeError, ValueError):
        return error_response(
            "VALIDATION_ERROR",
            "page must be an integer.",
            400,
        )

    try:
        per_page = int(
            request.args.get("per_page", 20)
        )
    except (TypeError, ValueError):
        return error_response(
            "VALIDATION_ERROR",
            "per_page must be an integer.",
            400,
        )

    per_page = min(
        max(per_page, 1),
        100,
    )

    search = request.args.get(
        "search",
        "",
    ).strip()

    post_type = request.args.get(
        "post_type",
        "",
    ).strip().lower()

    priority = request.args.get(
        "priority",
        "",
    ).strip().lower()
    mine = request.args.get("mine", "false").strip().lower() in {"1", "true", "yes"}

    query = DiscussionPost.query

    if mine:
        query = query.filter(DiscussionPost.author_id == user.id)

    if search:
        pattern = f"%{search}%"

        query = query.filter(
            or_(
                DiscussionPost.title.ilike(pattern),
                DiscussionPost.content.ilike(pattern),
            )
        )

    if post_type:
        if post_type not in ALL_POST_TYPES:
            return error_response(
                "INVALID_POST_TYPE",
                "Invalid post_type filter.",
                400,
            )

        query = query.filter(
            DiscussionPost.post_type == post_type
        )

    if priority:
        if priority not in VALID_PRIORITIES:
            return error_response(
                "INVALID_PRIORITY",
                "Invalid priority filter.",
                400,
            )

        query = query.filter(
            DiscussionPost.priority == priority
        )

    query = _visible_posts_query(query, user)

    pagination = query.order_by(
        DiscussionPost.created_at.desc()
    ).paginate(
        page=page,
        per_page=per_page,
        error_out=False,
    )

    posts = [
        _serialize_post(post, user)
        for post in pagination.items
    ]

    return success_response({
        "items": posts,
        "pagination": {
            "page": pagination.page,
            "per_page": pagination.per_page,
            "total_items": pagination.total,
            "total_pages": pagination.pages,
            "has_next": pagination.has_next,
            "has_previous": pagination.has_prev,
        },
    })


# =========================================================
# Get Single Post
# =========================================================

@discussion_bp.route(
    "/posts/<int:post_id>",
    methods=["GET"],
)
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def get_post(post_id):
    """
    Return one discussion post with all replies.
    """

    user = _get_authenticated_user()

    if user is None:
        return error_response(
            "UNAUTHORIZED",
            "Authenticated user was not found or is inactive.",
            401,
        )

    post = db.session.get(
        DiscussionPost,
        post_id,
    )

    if post is None:
        return error_response(
            "NOT_FOUND",
            "Discussion post not found.",
            404,
        )

    visibility_error = _post_visibility_error(post, user)
    if visibility_error:
        return visibility_error

    response = _serialize_post(post, user)

    response["replies"] = [
        _serialize_reply(reply)
        for reply in sorted(
            post.replies,
            key=lambda item: (
                item.created_at
                or datetime.min.replace(
                    tzinfo=timezone.utc
                )
            ),
        )
    ]

    return success_response(response)


# =========================================================
# Create Reply
# =========================================================

@discussion_bp.route(
    "/posts/<int:post_id>/replies",
    methods=["POST"],
)
@jwt_required()
@roles_required("farmer", "extension_agent")
def create_reply(post_id):
    """
    Add a farmer or extension-agent reply.
    """

    user = _get_authenticated_user()

    if user is None:
        return error_response(
            "UNAUTHORIZED",
            "Authenticated user was not found or is inactive.",
            401,
        )

    post = db.session.get(
        DiscussionPost,
        post_id,
    )

    if post is None:
        return error_response(
            "NOT_FOUND",
            "Discussion post not found.",
            404,
        )

    visibility_error = _post_visibility_error(post, user)
    if visibility_error:
        return visibility_error

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return error_response(
            "INVALID_REQUEST",
            "Request body must be a JSON object.",
            400,
        )

    content = str(
        data.get("content", "")
    ).strip()

    if not content:
        return error_response(
            "VALIDATION_ERROR",
            "content is required.",
            400,
        )

    if len(content) > MAX_CONTENT_LENGTH:
        return error_response(
            "VALIDATION_ERROR",
            f"content cannot exceed {MAX_CONTENT_LENGTH} characters.",
            400,
        )

    reply = DiscussionReply(
        post_id=post.id,
        content=content,
    )

    if user.role == "farmer":
        reply.farmer_id = user.id
    else:
        reply.extension_agent_id = user.id

    db.session.add(reply)
    db.session.commit()

    return success_response(
        _serialize_reply(reply),
        201,
    )


@discussion_bp.route("/posts/<int:post_id>", methods=["PATCH"])
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def update_post(post_id):
    user = _get_authenticated_user()
    if user is None:
        return error_response("UNAUTHORIZED", "Authenticated user was not found or is inactive.", 401)
    post, error = _owned_post_or_error(post_id, user)
    if error:
        return error
    visibility_error = _post_visibility_error(post, user)
    if visibility_error:
        return visibility_error

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return error_response("INVALID_REQUEST", "Request body must be a JSON object.", 400)

    if "title" in data:
        title = str(data["title"]).strip()
        if not title or len(title) > MAX_TITLE_LENGTH:
            return error_response("VALIDATION_ERROR", f"title must be between 1 and {MAX_TITLE_LENGTH} characters.", 400)
        post.title = title
    if "content" in data:
        content = str(data["content"]).strip()
        if not content or len(content) > MAX_CONTENT_LENGTH:
            return error_response("VALIDATION_ERROR", f"content must be between 1 and {MAX_CONTENT_LENGTH} characters.", 400)
        post.content = content
    if "image_path" in data:
        image_path = _normalize_location(data.get("image_path"))
        if not _valid_owned_image(image_path, user):
            return error_response("INVALID_IMAGE", "Choose an image uploaded by your account.", 400)
        post.image_path = image_path

    db.session.commit()
    return success_response(_serialize_post(post, user))


@discussion_bp.route("/posts/<int:post_id>", methods=["DELETE"])
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def delete_post(post_id):
    user = _get_authenticated_user()
    if user is None:
        return error_response("UNAUTHORIZED", "Authenticated user was not found or is inactive.", 401)
    post, error = _owned_post_or_error(post_id, user)
    if error:
        return error
    visibility_error = _post_visibility_error(post, user)
    if visibility_error:
        return visibility_error

    image_path = post.image_path
    db.session.delete(post)
    db.session.commit()
    if image_path:
        filename = Path(image_path).name
        if DISCUSSION_IMAGE_NAME.fullmatch(filename):
            upload_dir = Path(current_app.config["UPLOAD_DIR"]) / "community"
            try:
                (upload_dir / filename).unlink(missing_ok=True)
            except OSError:
                current_app.logger.warning("Could not remove discussion image %s", filename)
    return success_response({"deleted": True, "id": post_id})


@discussion_bp.route("/posts/<int:post_id>/like", methods=["POST"])
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def like_post(post_id):
    user = _get_authenticated_user()
    if user is None:
        return error_response("UNAUTHORIZED", "Authenticated user was not found or is inactive.", 401)
    post = db.session.get(DiscussionPost, post_id)
    if post is None:
        return error_response("NOT_FOUND", "Discussion post not found.", 404)
    visibility_error = _post_visibility_error(post, user)
    if visibility_error:
        return visibility_error

    like = DiscussionPostLike.query.filter_by(post_id=post.id, user_id=user.id).first()
    if like is None:
        db.session.add(DiscussionPostLike(post_id=post.id, user_id=user.id))
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
    count = DiscussionPostLike.query.filter_by(post_id=post.id).count()
    return success_response({"liked": True, "likes_count": count})


@discussion_bp.route("/posts/<int:post_id>/like", methods=["DELETE"])
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def unlike_post(post_id):
    user = _get_authenticated_user()
    if user is None:
        return error_response("UNAUTHORIZED", "Authenticated user was not found or is inactive.", 401)
    post = db.session.get(DiscussionPost, post_id)
    if post is None:
        return error_response("NOT_FOUND", "Discussion post not found.", 404)
    visibility_error = _post_visibility_error(post, user)
    if visibility_error:
        return visibility_error

    like = DiscussionPostLike.query.filter_by(post_id=post.id, user_id=user.id).first()
    if like is not None:
        db.session.delete(like)
        db.session.commit()
    count = DiscussionPostLike.query.filter_by(post_id=post.id).count()
    return success_response({"liked": False, "likes_count": count})


@discussion_bp.route("/posts/images", methods=["POST"])
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def upload_post_image():
    user = _get_authenticated_user()
    if user is None:
        return error_response("UNAUTHORIZED", "Authenticated user was not found or is inactive.", 401)
    upload = request.files.get("image")
    if upload is None:
        return error_response("IMAGE_REQUIRED", "Choose an image to upload.", 400)

    content = upload.stream.read(MAX_IMAGE_BYTES + 1)
    if not content or len(content) > MAX_IMAGE_BYTES:
        return error_response("INVALID_IMAGE", "Images must be smaller than 5 MB.", 400)
    try:
        with Image.open(io.BytesIO(content)) as check_image:
            image_format = check_image.format
            width, height = check_image.size
            check_image.verify()
        if image_format not in IMAGE_FORMATS or width * height > MAX_IMAGE_PIXELS:
            return error_response("INVALID_IMAGE", "Use a valid JPG, PNG, or WEBP image under 20 megapixels.", 400)

        with Image.open(io.BytesIO(content)) as source:
            source.load()
            if image_format == "JPEG":
                output_image = source.convert("RGB")
            else:
                output_image = source.copy()
            output = io.BytesIO()
            output_image.save(output, format=image_format, optimize=True)
    except (UnidentifiedImageError, OSError, ValueError):
        return error_response("INVALID_IMAGE", "The uploaded file is not a valid supported image.", 400)

    filename = f"{user.id}_{uuid.uuid4().hex}.{IMAGE_FORMATS[image_format]}"
    upload_dir = Path(current_app.config["UPLOAD_DIR"]) / "community"
    upload_dir.mkdir(parents=True, exist_ok=True)
    (upload_dir / filename).write_bytes(output.getvalue())
    return success_response({
        "image_path": filename,
        "image_url": url_for("discussion.serve_post_image", filename=filename),
    }, 201)


@discussion_bp.route("/posts/images/<filename>", methods=["GET"])
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def serve_post_image(filename):
    user = _get_authenticated_user()
    if user is None:
        return error_response("UNAUTHORIZED", "Authenticated user was not found or is inactive.", 401)
    if not DISCUSSION_IMAGE_NAME.fullmatch(filename):
        return error_response("NOT_FOUND", "Community image not found.", 404)
    post = DiscussionPost.query.filter_by(image_path=filename).first()
    if post is None or _post_visibility_error(post, user):
        return error_response("NOT_FOUND", "Community image not found.", 404)
    upload_dir = Path(current_app.config["UPLOAD_DIR"]) / "community"
    if not (upload_dir / filename).is_file():
        return error_response("NOT_FOUND", "Community image not found.", 404)
    return send_from_directory(upload_dir, filename, conditional=True, max_age=0)


@discussion_bp.post("/posts/attachments")
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def upload_post_attachment():
    user = _get_authenticated_user()
    upload = request.files.get("attachment")
    if user is None:
        return error_response("UNAUTHORIZED", "Authenticated user was not found or is inactive.", 401)
    if upload is None or not upload.filename:
        return error_response("ATTACHMENT_REQUIRED", "Choose a document or image to upload.", 400)
    safe_name = secure_filename(Path(upload.filename).name)
    extension = Path(safe_name).suffix.lower()
    expected_type = COMMUNITY_ATTACHMENT_TYPES.get(extension)
    content_type = (upload.mimetype or "").lower().split(";")[0].strip()
    maximum = int(current_app.config.get("COMMUNITY_ATTACHMENT_MAX_BYTES", 20 * 1024 * 1024))
    payload = upload.stream.read(maximum + 1)
    if not safe_name or expected_type is None or content_type != expected_type or not payload or len(payload) > maximum:
        return error_response("INVALID_ATTACHMENT", "Use a supported image or document under 20 MB.", 400)
    if extension in {".jpg", ".jpeg", ".png", ".webp"}:
        try:
            with Image.open(io.BytesIO(payload)) as image:
                image.verify()
        except (UnidentifiedImageError, OSError, ValueError):
            return error_response("INVALID_ATTACHMENT", "The image file is invalid.", 400)
    elif extension == ".pdf" and not payload.startswith(b"%PDF-"):
        return error_response("INVALID_ATTACHMENT", "The PDF file is invalid.", 400)
    elif extension == ".docx" and not payload.startswith(b"PK"):
        return error_response("INVALID_ATTACHMENT", "The Word document is invalid.", 400)
    elif extension == ".doc" and not payload.startswith(bytes.fromhex("D0CF11E0A1B11AE1")):
        return error_response("INVALID_ATTACHMENT", "The Word document is invalid.", 400)
    elif extension == ".txt" and b"\x00" in payload:
        return error_response("INVALID_ATTACHMENT", "Text attachments cannot contain binary data.", 400)
    filename = f"{user.id}_{uuid.uuid4().hex}{extension}"
    folder = Path(current_app.config["UPLOAD_DIR"]) / "community_attachments"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / filename).write_bytes(payload)
    return success_response({"attachment_path": filename, "name": safe_name, "mime_type": expected_type,
                             "size": len(payload)}, 201)


@discussion_bp.get("/posts/attachments/<filename>")
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def serve_post_attachment(filename):
    user = _get_authenticated_user()
    if user is None or not COMMUNITY_ATTACHMENT_NAME.fullmatch(filename):
        return error_response("NOT_FOUND", "Community attachment not found.", 404)
    post = DiscussionPost.query.filter_by(attachment_path=filename).first()
    if post is None or _post_visibility_error(post, user):
        return error_response("NOT_FOUND", "Community attachment not found.", 404)
    folder = Path(current_app.config["UPLOAD_DIR"]) / "community_attachments"
    if not (folder / filename).is_file():
        return error_response("NOT_FOUND", "Community attachment not found.", 404)
    return send_from_directory(folder, filename, as_attachment=True, download_name=post.attachment_name,
                               conditional=True, max_age=0)


def _conversation_or_404(conversation_id: int, user: User):
    conversation = db.session.get(PrivateConversation, conversation_id)
    if conversation is None or not _conversation_authorized(conversation, user):
        return None, error_response("NOT_FOUND", "Conversation not found.", 404)
    return conversation, None


def _conversation_counterpart(conversation: PrivateConversation, user_id: int) -> User:
    return conversation.extension_agent if user_id == conversation.farmer_id else conversation.farmer


@discussion_bp.get("/private/contacts")
@jwt_required()
@roles_required("farmer", "extension_agent")
def private_message_contacts():
    user = _get_authenticated_user()
    if user is None:
        return error_response("UNAUTHORIZED", "Authenticated user was not found or is inactive.", 401)
    if user.role == "farmer":
        profile = db.session.get(FarmerProfile, user.id)
        if profile is None or not profile.kebele_id:
            return success_response({"contacts": []})
        rows = (db.session.query(User, ExtensionAgent)
                .join(ExtensionAgent, ExtensionAgent.user_id == User.id)
                .filter(User.role == "extension_agent", User.is_active.is_(True),
                        ExtensionAgent.account_status == "active",
                        ExtensionAgent.kebele_id == profile.kebele_id)
                .order_by(User.full_name).all())
        contacts = [{"id": agent.user_id, "name": contact.full_name, "role": "extension_agent"}
                    for contact, agent in rows]
    else:
        _, agent = _get_authenticated_agent()
        if agent is None:
            return error_response("FORBIDDEN", "An active Kebele assignment is required.", 403)
        rows = (db.session.query(User, FarmerProfile)
                .join(FarmerProfile, FarmerProfile.user_id == User.id)
                .filter(User.role == "farmer", User.is_active.is_(True),
                        FarmerProfile.kebele_id == agent.kebele_id)
                .order_by(User.full_name).all())
        contacts = [{"id": farmer.id, "name": farmer.full_name, "role": "farmer"}
                    for farmer, _ in rows]
    return success_response({"contacts": contacts})


@discussion_bp.get("/private/conversations")
@jwt_required()
@roles_required("farmer", "extension_agent")
def private_message_conversations():
    user = _get_authenticated_user()
    if user is None or not _active_private_participant(user):
        return error_response("FORBIDDEN", "An active Kebele assignment is required.", 403)
    if user.role == "farmer":
        rows = PrivateConversation.query.filter_by(farmer_id=user.id).order_by(PrivateConversation.updated_at.desc()).all()
    else:
        _, agent = _get_authenticated_agent()
        if agent is None:
            return error_response("FORBIDDEN", "An active Kebele assignment is required.", 403)
        rows = PrivateConversation.query.filter_by(extension_agent_id=user.id).order_by(PrivateConversation.updated_at.desc()).all()
    result = []
    for conversation in rows:
        if not _conversation_authorized(conversation, user):
            continue
        last_message = (PrivateMessage.query.filter_by(conversation_id=conversation.id)
                        .order_by(PrivateMessage.id.desc()).first())
        unread = PrivateMessage.query.filter_by(
            conversation_id=conversation.id, recipient_id=user.id, read_at=None
        ).count()
        counterpart = _conversation_counterpart(conversation, user.id)
        result.append({
            "id": conversation.id,
            "participant": {"id": counterpart.id, "name": counterpart.full_name, "role": counterpart.role},
            "last_message": _serialize_private_message(last_message, user.id) if last_message else None,
            "unread_count": unread,
            "updated_at": conversation.updated_at.isoformat() if conversation.updated_at else None,
        })
    return success_response({"conversations": result})


@discussion_bp.post("/private/conversations")
@jwt_required()
@roles_required("farmer", "extension_agent")
def create_private_conversation():
    user = _get_authenticated_user()
    if user is None or not _active_private_participant(user):
        return error_response("FORBIDDEN", "An active Kebele assignment is required.", 403)
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return error_response("INVALID_REQUEST", "Request body must be a JSON object.", 400)
    try:
        participant_id = int(data.get("participant_id"))
    except (TypeError, ValueError):
        return error_response("INVALID_PARTICIPANT", "participant_id must be a valid account ID.", 400)
    if user.role == "farmer":
        farmer_id = user.id
        agent_user_id = participant_id
        profile = db.session.get(FarmerProfile, farmer_id)
        agent_user = db.session.get(User, agent_user_id)
        agent = db.session.get(ExtensionAgent, agent_user_id)
        valid = bool(profile and profile.kebele_id and agent_user and agent_user.role == "extension_agent"
                     and agent_user.is_active and agent and agent.account_status == "active"
                     and agent.kebele_id == profile.kebele_id)
    else:
        farmer_id = participant_id
        agent_user_id = user.id
        _, agent = _get_authenticated_agent()
        farmer = db.session.get(User, farmer_id)
        profile = db.session.get(FarmerProfile, farmer_id)
        valid = bool(agent and farmer and farmer.role == "farmer" and farmer.is_active
                     and profile and profile.kebele_id == agent.kebele_id)
    if not valid:
        return error_response("NOT_FOUND", "No assigned participant was found.", 404)
    conversation = PrivateConversation.query.filter_by(
        farmer_id=farmer_id, extension_agent_id=agent_user_id
    ).first()
    if conversation is None:
        conversation = PrivateConversation(farmer_id=farmer_id, extension_agent_id=agent_user_id)
        db.session.add(conversation)
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            conversation = PrivateConversation.query.filter_by(
                farmer_id=farmer_id, extension_agent_id=agent_user_id
            ).first()
    return success_response({"id": conversation.id}, 201)


@discussion_bp.get("/private/conversations/<int:conversation_id>/messages")
@jwt_required()
@roles_required("farmer", "extension_agent")
def get_private_messages(conversation_id: int):
    user = _get_authenticated_user()
    if user is None:
        return error_response("UNAUTHORIZED", "Authenticated user was not found or is inactive.", 401)
    conversation, error = _conversation_or_404(conversation_id, user)
    if error:
        return error
    before_id = request.args.get("before_id", type=int)
    query = PrivateMessage.query.filter_by(conversation_id=conversation.id)
    if before_id:
        query = query.filter(PrivateMessage.id < before_id)
    messages = query.order_by(PrivateMessage.id.desc()).limit(50).all()
    messages.reverse()
    changed = False
    now = datetime.now(timezone.utc)
    for message in messages:
        if message.recipient_id == user.id and message.delivered_at is None:
            message.delivered_at = now
            changed = True
    if changed:
        db.session.commit()
    for message in messages:
        _ensure_private_message_notification(message)
    return success_response({"messages": [_serialize_private_message(message, user.id) for message in messages]})


@discussion_bp.post("/private/conversations/<int:conversation_id>/messages")
@jwt_required()
@roles_required("farmer", "extension_agent")
def send_private_message(conversation_id: int):
    user = _get_authenticated_user()
    if user is None:
        return error_response("UNAUTHORIZED", "Authenticated user was not found or is inactive.", 401)
    conversation, error = _conversation_or_404(conversation_id, user)
    if error:
        return error
    upload = request.files.get("attachment")
    if request.is_json:
        data = request.get_json(silent=True) or {}
        content = str(data.get("content") or "").strip()
        client_message_id = str(data.get("client_message_id") or request.headers.get("Idempotency-Key", "")).strip()
    else:
        content = str(request.form.get("content") or "").strip()
        client_message_id = str(request.form.get("client_message_id") or request.headers.get("Idempotency-Key", "")).strip()
    if not client_message_id or len(client_message_id) > 80:
        return error_response("IDEMPOTENCY_KEY_REQUIRED", "A client_message_id of at most 80 characters is required.", 400)
    existing = PrivateMessage.query.filter_by(sender_id=user.id, client_message_id=client_message_id).first()
    if existing:
        _ensure_private_message_notification(existing)
        return success_response(_serialize_private_message(existing, user.id))
    if len(content) > MAX_CONTENT_LENGTH:
        return error_response("VALIDATION_ERROR", f"Message cannot exceed {MAX_CONTENT_LENGTH} characters.", 400)
    if not content and upload is None:
        return error_response("EMPTY_MESSAGE", "Write a message or attach a file.", 400)
    try:
        attachment = _message_attachment(upload)
    except ValueError as cause:
        return error_response("INVALID_ATTACHMENT", str(cause), 400)
    recipient_id = conversation.extension_agent_id if user.id == conversation.farmer_id else conversation.farmer_id
    stored_path = None
    if attachment:
        filename = f"{uuid.uuid4().hex}{attachment['extension']}"
        private_dir = Path(current_app.config["UPLOAD_DIR"]) / "private_messages"
        private_dir.mkdir(parents=True, exist_ok=True)
        stored_path = f"{filename}"
        (private_dir / filename).write_bytes(attachment["data"])
    message = PrivateMessage(
        conversation_id=conversation.id, sender_id=user.id, recipient_id=recipient_id,
        client_message_id=client_message_id, content=content or None, attachment_path=stored_path,
        attachment_name=attachment["name"] if attachment else None,
        attachment_mime_type=attachment["mime_type"] if attachment else None,
        attachment_kind=attachment["kind"] if attachment else None,
        attachment_size=attachment["size"] if attachment else None,
    )
    db.session.add(message)
    conversation.updated_at = datetime.now(timezone.utc)
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        if stored_path:
            (Path(current_app.config["UPLOAD_DIR"]) / "private_messages" / stored_path).unlink(missing_ok=True)
        existing = PrivateMessage.query.filter_by(sender_id=user.id, client_message_id=client_message_id).first()
        if existing:
            _ensure_private_message_notification(existing)
            return success_response(_serialize_private_message(existing, user.id))
        return error_response("MESSAGE_SAVE_FAILED", "Message could not be saved.", 409)
    except Exception:
        db.session.rollback()
        if stored_path:
            (Path(current_app.config["UPLOAD_DIR"]) / "private_messages" / stored_path).unlink(missing_ok=True)
        current_app.logger.exception("Could not save private message")
        return error_response("MESSAGE_SAVE_FAILED", "Message could not be saved.", 500)
    _ensure_private_message_notification(message)
    return success_response(_serialize_private_message(message, user.id), 201)


@discussion_bp.post("/private/conversations/<int:conversation_id>/read")
@jwt_required()
@roles_required("farmer", "extension_agent")
def mark_private_conversation_read(conversation_id: int):
    user = _get_authenticated_user()
    if user is None:
        return error_response("UNAUTHORIZED", "Authenticated user was not found or is inactive.", 401)
    conversation, error = _conversation_or_404(conversation_id, user)
    if error:
        return error
    now = datetime.now(timezone.utc)
    rows = PrivateMessage.query.filter_by(conversation_id=conversation.id, recipient_id=user.id, read_at=None).all()
    for message in rows:
        message.delivered_at = message.delivered_at or now
        message.read_at = now
    db.session.commit()
    return success_response({"updated": len(rows)})


@discussion_bp.get("/private/messages/<int:message_id>/attachment")
@jwt_required()
@roles_required("farmer", "extension_agent")
def private_message_attachment(message_id: int):
    user = _get_authenticated_user()
    message = db.session.get(PrivateMessage, message_id)
    if user is None or message is None:
        return error_response("NOT_FOUND", "Attachment not found.", 404)
    conversation = db.session.get(PrivateConversation, message.conversation_id)
    if conversation is None or not _conversation_authorized(conversation, user):
        return error_response("NOT_FOUND", "Attachment not found.", 404)
    private_dir = Path(current_app.config["UPLOAD_DIR"]) / "private_messages"
    path = (private_dir / Path(message.attachment_path or "").name).resolve()
    if path.parent != private_dir.resolve() or not path.is_file():
        return error_response("NOT_FOUND", "Attachment not found.", 404)
    inline = message.attachment_kind in {"image", "audio", "video"}
    response = send_file(path, mimetype=message.attachment_mime_type, as_attachment=not inline,
                         download_name=secure_filename(message.attachment_name or path.name), conditional=True)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "private, no-store"
    return response


def _private_notification_payload(item: FarmerNotification, language: str) -> dict:
    return {
        "id": item.id,
        "title": item.title_am if language.startswith("am") else item.title_en,
        "message": item.message_am if language.startswith("am") else item.message_en,
        "region": item.region,
        "notification_type": item.notification_type,
        "discussion_post_id": item.discussion_post_id,
        "conversation_id": item.conversation_id,
        "is_read": item.is_read,
        "created_at": item.created_at.isoformat() if item.created_at else None,
    }


def _private_notification_is_enabled(item: FarmerNotification, user: User) -> bool:
    if user.role != "farmer":
        return True
    profile = db.session.get(FarmerProfile, user.id)
    if profile is None:
        return False
    from backend.app.services.crop_calendar_notification_service import CropCalendarNotificationService
    preferences = CropCalendarNotificationService.preferences(profile)
    category = CropCalendarNotificationService.CATEGORY_MAP.get(
        item.notification_type, "important_alerts"
    )
    return bool(preferences["categories"].get(category, {}).get("in_app", True))


@discussion_bp.get("/private/notifications")
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def list_private_notifications():
    user = _get_authenticated_user()
    if user is None:
        return error_response("UNAUTHORIZED", "Authenticated user was not found or is inactive.", 401)
    rows = FarmerNotification.query.filter_by(user_id=user.id).order_by(
        FarmerNotification.created_at.desc(), FarmerNotification.id.desc()
    ).limit(250).all()
    rows = [item for item in rows if _private_notification_is_enabled(item, user)][:100]
    return success_response({"notifications": [_private_notification_payload(row, user.preferred_language or "en") for row in rows]})


@discussion_bp.get("/private/notifications/unread-count")
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def count_private_notifications():
    user = _get_authenticated_user()
    if user is None:
        return error_response("UNAUTHORIZED", "Authenticated user was not found or inactive.", 401)
    rows = FarmerNotification.query.filter_by(user_id=user.id, is_read=False).all()
    count = sum(_private_notification_is_enabled(item, user) for item in rows)
    return success_response({"count": count})


@discussion_bp.patch("/private/notifications/<int:notification_id>/read")
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def read_private_notification(notification_id: int):
    user = _get_authenticated_user()
    item = FarmerNotification.query.filter_by(id=notification_id, user_id=user.id if user else -1).first()
    if item is None:
        return error_response("NOT_FOUND", "Notification not found.", 404)
    item.is_read = True
    item.read_at = item.read_at or datetime.now(timezone.utc)
    db.session.commit()
    return success_response({"id": item.id, "is_read": True})


@discussion_bp.patch("/private/notifications/read-all")
@jwt_required()
@roles_required("farmer", "extension_agent", "admin")
def read_all_private_notifications():
    user = _get_authenticated_user()
    if user is None:
        return error_response("UNAUTHORIZED", "Authenticated user was not found or inactive.", 401)
    updated = FarmerNotification.query.filter_by(user_id=user.id, is_read=False).update(
        {"is_read": True, "read_at": db.func.now()}, synchronize_session=False
    )
    db.session.commit()
    return success_response({"updated": updated})
