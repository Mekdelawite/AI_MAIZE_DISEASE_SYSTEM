"""
=========================================================
Admin Routes
=========================================================

Administrator-only API endpoints for the AI Maize Disease
Detection System.

Responsibilities:
    - Extension agent management
    - User management
    - Farmer management
    - Diagnosis monitoring
    - Extension comment monitoring
    - Global dashboard statistics
    - Regional statistics
    - Geo-disease map data

Authorization:
    All endpoints require:
        1. Valid JWT
        2. admin role

The route layer delegates business logic to AdminService
and other existing services.

No duplicate business logic is implemented here.
=========================================================
"""

from __future__ import annotations

from flask import (
    Blueprint,
    current_app,
    request,
)

from flask_jwt_extended import get_jwt_identity, jwt_required
from sqlalchemy import func

from backend.app.extensions import db
from backend.app.models.administrative_division import (
    GeographyKebele,
    GeographyRegion,
    GeographyZone,
    GeographyWoreda,
)
from backend.app.models.extension_agent import ExtensionAgent
from backend.app.models.extension_agent_activation import ExtensionAgentActivation
from backend.app.models.extension_agent_assignment_history import ExtensionAgentAssignmentHistory
from backend.app.models.user import User
from backend.app.models.extension_comment import ExtensionComment
from backend.app.models.discussion_post import DiscussionPost
from backend.app.models.discussion_reply import DiscussionReply
from backend.app.models.offline_sync_record import OfflineSyncRecord
from backend.app.models.diagnosis_record import DiagnosisRecord
from backend.app.models.advisory_record import AdvisoryRecord

from backend.app.routes.auth import roles_required

from backend.app.services.admin_service import (
    AdminService,
    InvalidDateFilterError,
    InvalidUserStatusError,
)

from backend.app.services.auth_service import (
    AuthServiceError,
    InvalidCredentialsError,
    UserAlreadyExistsError,
)
from backend.app.services.extension_agent_service import (
    ExtensionAgentAlreadyExistsError,
    ExtensionAgentService,
)
from backend.app.services.registration_otp_service import (
    RegistrationOTPService,
    RegistrationOTPError,
    RegistrationOTPCooldownError,
    RegistrationOTPDeliveryError,
    RegistrationOTPValidationError,
)
from backend.app.services.kebele_registry_service import (
    KebeleRegistryError,
    find_or_create_farmer_request,
    list_pending_kebele_requests,
    review_kebele_request,
)

# =========================================================
# BLUEPRINT
# =========================================================

admin_bp = Blueprint(
    "admin",
    __name__,
    url_prefix="/api/admin",
)


@admin_bp.get("/kebele-requests")
@jwt_required()
@roles_required("admin")
def list_kebele_requests():
    return success_response([{
        "id": row.id,
        "requested_name": row.requested_name or row.name_en,
        "woreda_id": row.woreda_id,
        "woreda": row.woreda.name_en,
        "zone": row.woreda.zone.name_en,
        "region": row.woreda.zone.region.name_en,
    } for row in list_pending_kebele_requests()])


@admin_bp.post("/kebele-requests")
@jwt_required()
@roles_required("admin")
def create_kebele_request():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return error_response("INVALID_REQUEST", "Request body must contain valid JSON.", 400)
    try:
        row, created = find_or_create_farmer_request(
            name=payload.get("name"), woreda_id=payload.get("woreda_id"),
            created_by_user_id=int(get_jwt_identity()),
        )
        db.session.commit()
        return success_response({"id": row.id, "woreda_id": row.woreda_id,
                                 "verification_status": row.verification_status,
                                 "created": created}, 201 if created else 200)
    except (KebeleRegistryError, TypeError) as exc:
        db.session.rollback()
        return error_response("INVALID_KEBELE_REQUEST", str(exc), 400)


@admin_bp.patch("/kebele-requests/<string:kebele_id>")
@jwt_required()
@roles_required("admin")
def review_kebele(kebele_id: str):
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return error_response("INVALID_REQUEST", "Request body must contain valid JSON.", 400)
    try:
        result = review_kebele_request(
            kebele_id=kebele_id, admin_id=int(get_jwt_identity()),
            decision=payload.get("decision"), verification_notes=payload.get("verification_notes"),
            canonical_kebele_id=payload.get("canonical_kebele_id"),
            expected_farmer_count=payload.get("expected_farmer_count"),
            expected_agent_count=payload.get("expected_agent_count"),
        )
        db.session.commit()
        return success_response(result)
    except KebeleRegistryError as exc:
        db.session.rollback()
        return error_response("INVALID_KEBELE_REVIEW", str(exc), 400)
    except Exception:
        db.session.rollback()
        current_app.logger.exception("Kebele review transaction failed for %s.", kebele_id)
        return error_response("KEBELE_REVIEW_ERROR", "Unable to complete Kebele review.", 500)


# =========================================================
# RESPONSE HELPERS
# =========================================================

def success_response(
    data,
    status_code=200,
):
    """
    Return a standard successful API response.
    """

    return {
        "success": True,
        "data": data,
    }, status_code


def error_response(
    code,
    message,
    status_code,
):
    """
    Return a standard API error response.
    """

    return {
        "success": False,
        "error": {
            "code": code,
            "message": message,
        },
    }, status_code


# =========================================================
# EXTENSION AGENT MANAGEMENT
# =========================================================

@admin_bp.post("/extension-agents")
@jwt_required()
@roles_required("admin")
def create_extension_agent():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return error_response(
            "INVALID_REQUEST",
            "Request body must contain valid JSON.",
            400,
        )

    try:
        admin_id = int(get_jwt_identity())
        user = ExtensionAgentService.create_pending_agent(
            phone_number=payload.get("phone_number"),
            full_name=payload.get("full_name"),
            email=payload.get("email"),
            employee_id=payload.get("employee_id"),
            organization=payload.get("organization"),
            region_id=payload.get("region_id"),
            zone_id=payload.get("zone_id"),
            woreda_id=payload.get("woreda_id"),
            kebele_id=payload.get("kebele_id"),
            kebele=payload.get("kebele"),
            create_kebele=payload.get("create_kebele", False),
            verify_new_kebele=payload.get("verify_new_kebele", False),
            verification_method=payload.get("verification_method"),
            professional_info_verified=payload.get(
                "professional_info_verified"
            ),
            verified_by_admin_id=admin_id,
            specialization=payload.get("specialization"),
            certification_number=payload.get("certification_number"),
            preferred_language=payload.get("preferred_language", "en"),
        )
    except UserAlreadyExistsError as exc:
        db.session.rollback()
        return error_response("USER_ALREADY_EXISTS", str(exc), 409)
    except ExtensionAgentAlreadyExistsError as exc:
        db.session.rollback()
        return error_response("EXTENSION_AGENT_ALREADY_EXISTS", str(exc), 409)
    except (AuthServiceError, ValueError, TypeError) as exc:
        db.session.rollback()
        return error_response("VALIDATION_ERROR", str(exc), 400)
    except Exception:
        db.session.rollback()
        current_app.logger.exception("Failed to provision extension agent.")
        return error_response(
            "EXTENSION_AGENT_CREATE_ERROR",
            "Unable to create extension agent.",
            500,
        )
    current_app.logger.info(
        "Created pending extension-agent account user_id=%s",
        user.id,
    )

    try:
        delivery = RegistrationOTPService.send_extension_agent_activation_code(
            user.id
        )
    except RegistrationOTPCooldownError as exc:
        return error_response(
            "EXTENSION_AGENT_CREATED_DELIVERY_FAILED",
            f"Agent account is pending activation, but code delivery was rate limited: {exc}",
            503,
        )
    except (RegistrationOTPDeliveryError, RegistrationOTPError) as exc:
        current_app.logger.warning(
            "Extension-agent account %s was created, but activation delivery failed: %s",
            user.id,
            exc,
            exc_info=True,
        )
        return error_response(
            "EXTENSION_AGENT_CREATED_DELIVERY_FAILED",
            "Agent account is pending activation, but the code could not be delivered. Use the resend action.",
            503,
        )

    profile = ExtensionAgentService.get_agent_by_user_id(user.id)
    agent = ExtensionAgentService.agent_to_dict(profile) if profile else None
    if agent is None:
        current_app.logger.error(
            "Created extension-agent account %s has no profile.",
            user.id,
        )
        return error_response(
            "EXTENSION_AGENT_CREATE_ERROR",
            "Unable to load the newly created extension-agent profile.",
            500,
        )
    agent["activation_delivery"] = {
        "status": "submitted",
        "channel": (
            "email"
            if payload.get("verification_method") == "email"
            else "sms"
        ),
        "expires_in_seconds": delivery["expires_in_seconds"],
        "resend_after_seconds": delivery["resend_after_seconds"],
    }
    return success_response(agent, 201)


@admin_bp.get("/extension-agents")
@jwt_required()
@roles_required("admin")
def get_extension_agents():
    """
    Return all extension agents.
    """

    try:

        search = request.args.get("search", "").strip() or None
        region = request.args.get("region", "").strip() or None
        woreda = request.args.get("woreda", "").strip() or None
        account_status = request.args.get("account_status", "").strip() or None
        if account_status not in {
            None,
            "pending_activation",
            "active",
            "suspended",
        }:
            return error_response(
                "INVALID_ACCOUNT_STATUS_FILTER",
                "account_status must be pending_activation, active, or suspended.",
                400,
            )
        verified_value = request.args.get("professional_info_verified")
        professional_info_verified = None
        if verified_value is not None:
            if verified_value not in {"true", "false"}:
                return error_response(
                    "INVALID_VERIFICATION_FILTER",
                    "professional_info_verified must be true or false.",
                    400,
                )
            professional_info_verified = verified_value == "true"

        agents = (
            AdminService
            .get_all_extension_agents(
                search=search,
                region=region,
                woreda=woreda,
                account_status=account_status,
                professional_info_verified=professional_info_verified,
            )
        )

        return success_response(agents)

    except Exception:

        current_app.logger.exception(
            "Failed to retrieve extension agents."
        )

        return error_response(
            "EXTENSION_AGENT_LIST_ERROR",
            "Unable to retrieve extension agents.",
            500,
        )


@admin_bp.get("/extension-agent-geography")
@jwt_required()
@roles_required("admin")
def get_extension_agent_geography():
    level = request.args.get("level", "").strip().lower()
    parent_id = request.args.get("parent_id", "").strip()
    if level not in {"regions", "zones", "woredas", "kebeles"}:
        return error_response(
            "INVALID_GEOGRAPHY_LEVEL",
            "level must be regions, zones, woredas, or kebeles.",
            400,
        )

    if level == "regions":
        rows = GeographyRegion.query.order_by(GeographyRegion.name_en).all()
        data = [
            {"id": row.id, "name_en": row.name_en, "name_local": row.name_local}
            for row in rows
        ]
    elif level == "zones":
        if not parent_id:
            return error_response(
                "MISSING_GEOGRAPHY_PARENT",
                "parent_id is required for zones.",
                400,
            )
        rows = (
            GeographyZone.query
            .filter_by(region_id=parent_id)
            .order_by(GeographyZone.name_en)
            .all()
        )
        data = [
            {
                "id": row.id,
                "name_en": row.name_en,
                "name_local": row.name_local,
                "parent_id": row.region_id,
            }
            for row in rows
        ]
    elif level == "woredas":
        if not parent_id:
            return error_response(
                "MISSING_GEOGRAPHY_PARENT",
                "parent_id is required for woredas.",
                400,
            )
        rows = (
            GeographyWoreda.query
            .filter_by(zone_id=parent_id)
            .order_by(GeographyWoreda.name_en)
            .all()
        )
        data = [
            {
                "id": row.id,
                "name_en": row.name_en,
                "name_local": row.name_local,
                "parent_id": row.zone_id,
            }
            for row in rows
        ]
    else:
        if not parent_id:
            return error_response(
                "MISSING_GEOGRAPHY_PARENT",
                "parent_id (Woreda ID) is required for kebeles.",
                400,
            )
        if db.session.get(GeographyWoreda, parent_id) is None:
            return error_response(
                "INVALID_GEOGRAPHY_PARENT",
                "The specified Woreda does not exist.",
                400,
            )
        rows = (
            GeographyKebele.query
            .filter(
                GeographyKebele.woreda_id == parent_id,
                GeographyKebele.verification_status == "verified",
            )
            .order_by(GeographyKebele.name_en)
            .all()
        )
        data = [
            {
                "id": row.id,
                "name_en": row.name_en,
                "name_local": row.name_local,
                "parent_id": row.woreda_id,
            }
            for row in rows
        ]
    return success_response(data)


@admin_bp.post("/extension-agents/<int:user_id>/activation-code")
@jwt_required()
@roles_required("admin")
def resend_extension_agent_activation(user_id: int):
    profile = ExtensionAgentService.get_agent_by_user_id(user_id)
    if profile is None:
        return error_response(
            "EXTENSION_AGENT_NOT_FOUND",
            "Extension agent not found.",
            404,
        )

    try:
        result = RegistrationOTPService.send_extension_agent_activation_code(
            user_id
        )
        return success_response(
            {
                "message": "Activation code submitted for delivery.",
                "expires_in_seconds": result["expires_in_seconds"],
                "resend_after_seconds": result["resend_after_seconds"],
            }
        )
    except RegistrationOTPCooldownError as exc:
        return error_response(
            "EXTENSION_AGENT_ACTIVATION_COOLDOWN",
            str(exc),
            429,
        )
    except RegistrationOTPValidationError as exc:
        return error_response(
            "EXTENSION_AGENT_ACTIVATION_INVALID",
            str(exc),
            400,
        )
    except RegistrationOTPDeliveryError as exc:
        current_app.logger.warning(
            "Could not resend activation code for extension agent %s: %s",
            user_id,
            exc,
            exc_info=True,
        )
        return error_response(
            "EXTENSION_AGENT_ACTIVATION_DELIVERY_FAILED",
            "Unable to deliver the activation code.",
            503,
        )
    except RegistrationOTPError:
        current_app.logger.warning(
            "Could not prepare activation code for extension agent %s.",
            user_id,
        )
        return error_response(
            "EXTENSION_AGENT_ACTIVATION_ERROR",
            "Unable to prepare the activation code.",
            500,
        )


@admin_bp.patch("/extension-agents/<int:user_id>/status")
@jwt_required()
@roles_required("admin")
def update_extension_agent_status(user_id: int):
    payload = request.get_json(silent=True)
    status = payload.get("account_status") if isinstance(payload, dict) else None

    try:
        result = AdminService.set_extension_agent_status(
            user_id,
            account_status=status,
        )
        return success_response(result)
    except InvalidUserStatusError as exc:
        return error_response("INVALID_ACCOUNT_STATUS", str(exc), 409)
    except ValueError as exc:
        return error_response("INVALID_ACCOUNT_STATUS", str(exc), 400)
    except Exception as exc:
        if "not found" in str(exc).lower():
            return error_response("EXTENSION_AGENT_NOT_FOUND", str(exc), 404)
        if "status" in str(exc).lower() or "reactivated" in str(exc).lower():
            return error_response("INVALID_ACCOUNT_STATUS", str(exc), 400)
        current_app.logger.exception(
            "Failed to update extension-agent status for %s.",
            user_id,
        )
        return error_response(
            "EXTENSION_AGENT_STATUS_UPDATE_ERROR",
            "Unable to update extension-agent status.",
            500,
        )


@admin_bp.patch("/extension-agents/<int:user_id>")
@jwt_required()
@roles_required("admin")
def update_extension_agent(user_id: int):
    """Update an extension agent account and assigned area."""
    payload = request.get_json(silent=True) or {}

    try:
        profile = ExtensionAgentService.update_agent(user_id, payload)
        return success_response(ExtensionAgentService.agent_to_dict(profile))
    except ValueError as exc:
        message = str(exc)
        status = 404 if "not found" in message.lower() else 400
        return error_response("EXTENSION_AGENT_UPDATE_ERROR", message, status)
    except Exception:
        current_app.logger.exception(
            "Failed to update extension agent %s.",
            user_id,
        )
        return error_response(
            "EXTENSION_AGENT_UPDATE_ERROR",
            "Unable to update extension agent.",
            500,
        )


@admin_bp.patch("/extension-agents/<int:user_id>/assignment")
@jwt_required()
@roles_required("admin")
def transfer_extension_agent(user_id: int):
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return error_response(
            "INVALID_REQUEST",
            "Request body must contain valid JSON.",
            400,
        )

    try:
        admin_id = int(get_jwt_identity())
        result = AdminService.transfer_extension_agent(
            user_id=user_id,
            region_id=payload.get("region_id"),
            zone_id=payload.get("zone_id"),
            woreda_id=payload.get("woreda_id"),
            kebele_id=payload.get("kebele_id"),
            admin_id=admin_id,
        )
        return success_response(result)
    except ValueError as exc:
        return error_response("INVALID_ASSIGNMENT", str(exc), 400)
    except Exception as exc:
        if "not found" in str(exc).lower():
            return error_response("EXTENSION_AGENT_NOT_FOUND", str(exc), 404)
        current_app.logger.exception(
            "Failed to transfer extension agent %s.",
            user_id,
        )
        return error_response(
            "EXTENSION_AGENT_TRANSFER_ERROR",
            "Unable to transfer extension agent.",
            500,
        )


@admin_bp.get("/extension-agents/<int:user_id>/assignment-history")
@jwt_required()
@roles_required("admin")
def get_extension_agent_assignment_history(user_id: int):
    profile = ExtensionAgentService.get_agent_by_user_id(user_id)
    if profile is None:
        return error_response(
            "EXTENSION_AGENT_NOT_FOUND",
            "Extension agent not found.",
            404,
        )

    return success_response(
        AdminService.get_extension_agent_assignment_history(user_id)
    )


@admin_bp.delete("/extension-agents/<int:user_id>")
@jwt_required()
@roles_required("admin")
def delete_extension_agent(user_id: int):
    """Permanently delete an extension-agent account."""
    user = User.query.filter_by(id=user_id, role="extension_agent").first()
    if not user:
        return error_response(
            "EXTENSION_AGENT_NOT_FOUND",
            "Extension agent was not found.",
            404,
        )

    try:
        # Assignment history is protected by a RESTRICT foreign key.
        if ExtensionAgentAssignmentHistory.query.filter_by(user_id=user_id).first():
            return error_response(
                "EXTENSION_AGENT_HISTORY_EXISTS",
                "This agent has assignment history and cannot be permanently deleted.",
                409,
            )

        ExtensionAgentActivation.query.filter_by(
            user_id=user_id
        ).delete(synchronize_session=False)

        # Remove authored material whose ownership cannot be left null.
        DiscussionReply.query.filter_by(
            extension_agent_id=user_id
        ).delete(synchronize_session=False)
        DiscussionPost.query.filter_by(
            author_id=user_id
        ).delete(synchronize_session=False)
        ExtensionComment.query.filter_by(
            extension_agent_id=user_id
        ).delete(synchronize_session=False)
        OfflineSyncRecord.query.filter_by(
            user_id=user_id
        ).delete(synchronize_session=False)
        AdvisoryRecord.query.filter_by(
            user_id=user_id
        ).delete(synchronize_session=False)
        DiagnosisRecord.query.filter_by(
            user_id=user_id
        ).delete(synchronize_session=False)
        ExtensionAgent.query.filter_by(
            user_id=user_id
        ).delete(synchronize_session=False)

        db.session.delete(user)
        db.session.commit()
        return success_response({"deleted": True, "user_id": user_id})
    except Exception:
        db.session.rollback()
        current_app.logger.exception(
            "Failed to delete extension agent %s.",
            user_id,
        )
        return error_response(
            "EXTENSION_AGENT_DELETE_ERROR",
            "Unable to delete extension agent.",
            500,
        )



# =========================================================
# USER MANAGEMENT
# =========================================================

@admin_bp.get("/users")
@jwt_required()
@roles_required("admin")
def get_users():
    """
    Return users filtered by optional role, region, kebele, and text search.
    """

    role = request.args.get("role", "").strip().lower()
    region = request.args.get("region", "").strip()
    kebele = request.args.get("kebele", "").strip()
    search = request.args.get("search", "").strip()

    if role and role not in {"farmer", "extension_agent", "admin"}:
        return error_response(
            "INVALID_ROLE_FILTER",
            "Role must be farmer, extension_agent, or admin.",
            400,
        )

    try:

        users = (
            AdminService
            .get_all_users(
                role=role or None,
                region=region or None,
                kebele=kebele or None,
                search=search or None,
            )
        )

        return success_response(users)

    except Exception:

        current_app.logger.exception(
            "Failed to retrieve users."
        )

        return error_response(
            "USER_LIST_ERROR",
            "Unable to retrieve users.",
            500,
        )


@admin_bp.patch("/users/<int:user_id>/status")
@jwt_required()
@roles_required("admin")
def update_user_status(
    user_id: int,
):
    """
    Activate or deactivate a user.

    Expected JSON:

    {
        "is_active": true
    }
    """

    payload = request.get_json(
        silent=True
    ) or {}

    if "is_active" not in payload:

        return error_response(
            "MISSING_IS_ACTIVE",
            "is_active is required.",
            400,
        )

    is_active = payload["is_active"]

    if not isinstance(
        is_active,
        bool,
    ):

        return error_response(
            "INVALID_IS_ACTIVE",
            "is_active must be a boolean.",
            400,
        )

    try:

        account = AdminService.get_user_by_id(user_id)
        if not is_active and account.role == "admin":
            if account.is_active:
                active_admins = (
                    User.query
                    .filter_by(role="admin", is_active=True)
                    .order_by(User.id)
                    .with_for_update()
                    .all()
                )
                if len(active_admins) <= 1:
                    return error_response(
                        "LAST_ACTIVE_ADMIN_FORBIDDEN",
                        "You cannot deactivate the last active administrator account.",
                        403,
                    )

            if str(get_jwt_identity()) == str(user_id):
                return error_response(
                    "ADMIN_SELF_DEACTIVATION_FORBIDDEN",
                    "You cannot deactivate your own administrator account.",
                    403,
                )

        if account.role == "extension_agent":
            user = AdminService.set_extension_agent_status(
                user_id,
                account_status="active" if is_active else "suspended",
            )
        else:
            user = AdminService.set_user_status(
                user_id=user_id,
                is_active=is_active,
            )

        return success_response(user)

    except InvalidUserStatusError as exc:
        return error_response("INVALID_USER_STATUS", str(exc), 409)
    except Exception as exc:

        message = str(exc)

        if "not found" in message.lower():

            return error_response(
                "USER_NOT_FOUND",
                message,
                404,
            )

        current_app.logger.exception(
            "Failed to update user status."
        )

        return error_response(
            "USER_STATUS_UPDATE_ERROR",
            "Unable to update user status.",
            500,
        )


# =========================================================
# FARMER MANAGEMENT
# =========================================================

@admin_bp.get("/farmers")
@jwt_required()
@roles_required("admin")
def get_farmers():
    """
    Return all farmers together with their farmer
    profiles, including regional and coordinate data.
    """

    try:

        search = request.args.get("search", "").strip() or None
        region = request.args.get("region", "").strip() or None
        woreda = request.args.get("woreda", "").strip() or None
        kebele = request.args.get("kebele", "").strip() or None

        farmers = (
            AdminService
            .get_all_farmers(
                search=search,
                region=region,
                woreda=woreda,
                kebele=kebele,
            )
        )

        return success_response(farmers)

    except Exception:

        current_app.logger.exception(
            "Failed to retrieve farmers."
        )

        return error_response(
            "FARMER_LIST_ERROR",
            "Unable to retrieve farmers.",
            500,
        )


# =========================================================
# DIAGNOSIS MONITORING
# =========================================================

@admin_bp.get("/diagnoses")
@jwt_required()
@roles_required("admin")
def get_diagnoses():
    """
    Return all diagnosis records.
    """

    try:

        diagnoses = (
            AdminService
            .get_all_diagnoses()
        )

        return success_response(diagnoses)

    except Exception:

        current_app.logger.exception(
            "Failed to retrieve diagnoses."
        )

        return error_response(
            "DIAGNOSIS_LIST_ERROR",
            "Unable to retrieve diagnoses.",
            500,
        )


# =========================================================
# EXTENSION COMMENT MONITORING
# =========================================================

@admin_bp.get("/comments")
@jwt_required()
@roles_required("admin")
def get_comments():
    """
    Return all extension comments.

    This endpoint is retained for existing
    administrative functionality.
    """

    try:

        comments = (
            AdminService
            .get_all_extension_comments()
        )

        return success_response(comments)

    except Exception:

        current_app.logger.exception(
            "Failed to retrieve extension comments."
        )

        return error_response(
            "COMMENT_LIST_ERROR",
            "Unable to retrieve extension comments.",
            500,
        )


# =========================================================
# ADMIN DASHBOARD
# =========================================================

@admin_bp.get("/dashboard")
@jwt_required()
@roles_required("admin")
def get_dashboard():
    """
    Return the complete administrator dashboard.

    The dashboard includes:

        - User statistics
        - Diagnosis statistics
        - Healthy/diseased summary
        - Disease distribution
        - Advisory count
        - Extension comment count
        - Regional statistics
        - Geo-disease statistics
        - Recent diagnoses
        - Recent users
    """

    try:

        dashboard = (
            AdminService
            .get_dashboard_statistics()
        )

        return success_response(
            dashboard
        )

    except Exception:

        current_app.logger.exception(
            "Failed to retrieve admin dashboard."
        )

        return error_response(
            "DASHBOARD_ERROR",
            "Unable to retrieve admin dashboard statistics.",
            500,
        )


# =========================================================
# REGIONAL STATISTICS
# =========================================================

@admin_bp.get("/regional-statistics")
@jwt_required()
@roles_required("admin")
def get_regional_statistics():
    """
    Return global regional disease statistics.

    Optional query parameters:

        disease_class
            Example:
                Blight

        start_date
            Format:
                YYYY-MM-DD

        end_date
            Format:
                YYYY-MM-DD
    """

    disease_class = request.args.get(
        "disease_class"
    )

    start_date = request.args.get(
        "start_date"
    )

    end_date = request.args.get(
        "end_date"
    )
    try:

        statistics = (
            AdminService
            .get_regional_statistics(
                disease_class=disease_class,
                start_date=start_date,
                end_date=end_date,
            )
        )

        return success_response(
            statistics
        )

    except InvalidDateFilterError as exc:

        return error_response(
            "INVALID_DATE_FILTER",
            str(exc),
            400,
        )

    except ValueError as exc:

        return error_response(
            "INVALID_FILTER",
            str(exc),
            400,
        )

    except Exception:

        current_app.logger.exception(
            "Failed to retrieve regional statistics."
        )

        return error_response(
            "REGIONAL_STATISTICS_ERROR",
            "Unable to retrieve regional statistics.",
            500,
        )


# =========================================================
# GEO-DISEASE MAP
# =========================================================

# =========================================================
# HIERARCHICAL STATISTICS
# =========================================================

@admin_bp.get("/hierarchical-stats")
@jwt_required()
@roles_required("admin")
def get_hierarchical_stats():
    """
    Return aggregated statistics for every administrative
    unit at the requested level.

    Required query parameter:
        level   — region | zone | woreda | kebele

    Optional scope parameters (cascade top-down):
        region_id
        zone_id
        woreda_id

    Optional filters:
        disease_class
        start_date   (YYYY-MM-DD)
        end_date     (YYYY-MM-DD)
    """
    level = (request.args.get("level") or "").strip().lower()
    region_id = request.args.get("region_id") or None
    zone_id = request.args.get("zone_id") or None
    woreda_id = request.args.get("woreda_id") or None
    disease_class = request.args.get("disease_class") or None
    start_date = request.args.get("start_date") or None
    end_date = request.args.get("end_date") or None

    try:
        data = AdminService.get_hierarchical_stats(
            level=level,
            region_id=region_id,
            zone_id=zone_id,
            woreda_id=woreda_id,
            disease_class=disease_class,
            start_date=start_date,
            end_date=end_date,
        )
        return success_response(data)
    except InvalidDateFilterError as exc:
        return error_response("INVALID_DATE_FILTER", str(exc), 400)
    except ValueError as exc:
        return error_response("INVALID_FILTER", str(exc), 400)
    except Exception:
        current_app.logger.exception("Failed to retrieve hierarchical statistics.")
        return error_response(
            "HIERARCHICAL_STATS_ERROR",
            "Unable to retrieve hierarchical statistics.",
            500,
        )


@admin_bp.get("/geo-diseases")
@jwt_required()
@roles_required("admin")
def get_geo_diseases():
    """
    Return diagnosis cases that contain valid farmer
    latitude and longitude coordinates.

    Optional query parameters:

        disease_class
            Example:
                Blight

        start_date
            Format:
                YYYY-MM-DD

        end_date
            Format:
                YYYY-MM-DD

    Cases without coordinates are intentionally excluded.
    """

    disease_class = request.args.get(
        "disease_class"
    )

    start_date = request.args.get(
        "start_date"
    )

    end_date = request.args.get(
        "end_date"
    )
    include_coverage = request.args.get(
        "include_coverage", "false"
    ).strip().lower() in {"1", "true", "yes"}

    try:

        cases = (
            AdminService
            .get_geo_disease_cases(
                disease_class=disease_class,
                start_date=start_date,
                end_date=end_date,
                include_coverage=include_coverage,
            )
        )

        return success_response(cases)

    except InvalidDateFilterError as exc:

        return error_response(
            "INVALID_DATE_FILTER",
            str(exc),
            400,
        )

    except ValueError as exc:

        return error_response(
            "INVALID_FILTER",
            str(exc),
            400,
        )

    except Exception:

        current_app.logger.exception(
            "Failed to retrieve geo-disease cases."
        )

        return error_response(
            "GEO_DISEASE_ERROR",
            "Unable to retrieve geo-disease cases.",
            500,
        )
