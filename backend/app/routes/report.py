"""
=========================================================
Report Routes
=========================================================

API endpoints for generating reports.

Access:
    - Administrators: full system-wide report.
    - Extension agents: report scoped to their assigned
      kebele only. The restriction is enforced here in
      the route layer, not on the frontend.

Business logic is delegated to ReportService.
=========================================================
"""

from __future__ import annotations

from flask import Blueprint, request, send_file
from flask_jwt_extended import get_jwt, get_jwt_identity, jwt_required

from backend.app.extensions import db
from backend.app.models.extension_agent import ExtensionAgent
from backend.app.models.user import User
from backend.app.routes.auth import error_response
from backend.app.services.admin_service import InvalidDateFilterError
from backend.app.services.report_service import (
    ReportService,
    ReportServiceError,
)


report_bp = Blueprint(
    "report",
    __name__,
    url_prefix="/api/admin/reports",
)


# =========================================================
# Helpers
# =========================================================

def _get_report_filters() -> dict[str, str | None]:
    """Read optional report filters from the query string."""
    return {
        "disease_class": request.args.get("disease_class", default=None, type=str),
        "start_date": request.args.get("start_date", default=None, type=str),
        "end_date": request.args.get("end_date", default=None, type=str),
        # Hierarchical scope (admin only — extension agents use server-side scoping)
        "level": request.args.get("level", default=None, type=str),
        "region_id": request.args.get("region_id", default=None, type=str) or None,
        "zone_id": request.args.get("zone_id", default=None, type=str) or None,
        "woreda_id": request.args.get("woreda_id", default=None, type=str) or None,
        "kebele_id_scope": request.args.get("kebele_id_scope", default=None, type=str) or None,
    }


def _resolve_caller() -> tuple[str, dict | None]:
    """
    Identify the calling role and, for extension agents,
    load their assignment geography.

    Returns
    -------
    role : str
        'admin' or 'extension_agent'
    agent_geo : dict or None
        None for admins.  For agents: a dict with keys
        kebele_id, kebele, woreda, zone, region, agent_name.
        Returns None when the agent profile is missing or
        their assignment is incomplete, which the caller
        must treat as a 403.
    """
    claims = get_jwt()
    role = str(claims.get("role", "")).strip().lower()

    if role == "admin":
        return "admin", None

    if role != "extension_agent":
        return role, None          # will 403 in caller

    user_id = get_jwt_identity()
    try:
        user_id = int(user_id)
    except (TypeError, ValueError):
        return role, None

    user = db.session.get(User, user_id)
    if user is None or not user.is_active:
        return role, None

    agent = db.session.get(ExtensionAgent, user_id)
    if agent is None or agent.account_status != "active":
        return role, None

    # Require a complete assignment all the way down to kebele.
    if not (agent.region_id and agent.zone_id and agent.woreda_id and agent.kebele_id):
        return role, None

    kebele_record = agent.kebele_record   # lazy-loaded relationship
    woreda_record = agent.woreda_record
    zone_record = agent.zone_record

    return "extension_agent", {
        "kebele_id": agent.kebele_id,  # Use ID for strict scoping
        "kebele": kebele_record.name_en if kebele_record else agent.woreda,
        "woreda": agent.woreda or (woreda_record.name_en if woreda_record else None),
        "zone": agent.zone or (zone_record.name_en if zone_record else None),
        "region": agent.region,
        "agent_name": user.full_name or user.phone_number,
    }


# =========================================================
# PDF REPORT
# =========================================================

@report_bp.get("/pdf")
@jwt_required()
def generate_pdf_report():
    """
    Generate and return a PDF report.

    Admins receive the full system-wide report.
    Extension agents receive a report scoped to their
    assigned kebele; the scope is enforced server-side.
    """

    role, agent_geo = _resolve_caller()

    if role not in ("admin", "extension_agent"):
        return error_response("FORBIDDEN", "You do not have permission to access this resource.", 403)

    if role == "extension_agent" and agent_geo is None:
        return error_response(
            "AGENT_ASSIGNMENT_REQUIRED",
            "A complete active kebele assignment is required to download a report.",
            403,
        )

    filters = _get_report_filters()

    # Extension agents may not override the kebele scope by
    # supplying their own geography parameters.
    # Use kebele_id for strict database-level scoping.
    if role == "extension_agent":
        kebele_id  = agent_geo["kebele_id"]
        kebele     = agent_geo["kebele"]
        woreda     = agent_geo["woreda"]
        zone       = agent_geo["zone"]
        region     = agent_geo["region"]
        agent_name = agent_geo["agent_name"]
        download_name = "maize_kebele_report.pdf"
    else:
        kebele_id = filters.get("kebele_id_scope")
        kebele = woreda = zone = region = agent_name = None
        download_name = "maize_admin_report.pdf"

    try:
        pdf_file = ReportService.generate_pdf(
            disease_class=filters["disease_class"],
            start_date=filters["start_date"],
            end_date=filters["end_date"],
            kebele_id=kebele_id,
            kebele=kebele,
            woreda=woreda,
            zone=zone,
            region=region,
            agent_name=agent_name,
            is_kebele_report=(role == "extension_agent"),
            # Admin hierarchical scope
            level=filters.get("level") if role == "admin" else None,
            region_id=filters.get("region_id") if role == "admin" else None,
            zone_id=filters.get("zone_id") if role == "admin" else None,
            woreda_id=filters.get("woreda_id") if role == "admin" else None,
        )

        return send_file(
            pdf_file,
            mimetype="application/pdf",
            as_attachment=True,
            download_name=download_name,
        )

    except InvalidDateFilterError as exc:
        return error_response("INVALID_DATE_FILTER", str(exc), 400)

    except ReportServiceError:
        return error_response(
            "REPORT_GENERATION_ERROR",
            "Unable to generate the PDF report.",
            500,
        )

    except Exception:
        return error_response(
            "REPORT_GENERATION_ERROR",
            "Unable to generate the PDF report.",
            500,
        )


# =========================================================
# CSV REPORT
# =========================================================

@report_bp.get("/csv")
@jwt_required()
def generate_csv_report():
    """
    Generate and return a CSV report.

    Admins receive the full system-wide report.
    Extension agents receive a report scoped to their
    assigned kebele; the scope is enforced server-side.
    """

    role, agent_geo = _resolve_caller()

    if role not in ("admin", "extension_agent"):
        return error_response("FORBIDDEN", "You do not have permission to access this resource.", 403)

    if role == "extension_agent" and agent_geo is None:
        return error_response(
            "AGENT_ASSIGNMENT_REQUIRED",
            "A complete active kebele assignment is required to download a report.",
            403,
        )

    filters = _get_report_filters()

    if role == "extension_agent":
        kebele_id  = agent_geo["kebele_id"]
        kebele     = agent_geo["kebele"]
        woreda     = agent_geo["woreda"]
        zone       = agent_geo["zone"]
        region     = agent_geo["region"]
        agent_name = agent_geo["agent_name"]
        download_name = "maize_kebele_report.csv"
    else:
        kebele_id = filters.get("kebele_id_scope")
        kebele = woreda = zone = region = agent_name = None
        download_name = "maize_admin_report.csv"

    try:
        csv_file = ReportService.generate_csv(
            disease_class=filters["disease_class"],
            start_date=filters["start_date"],
            end_date=filters["end_date"],
            kebele_id=kebele_id,
            kebele=kebele,
            woreda=woreda,
            zone=zone,
            region=region,
            agent_name=agent_name,
            is_kebele_report=(role == "extension_agent"),
            level=filters.get("level") if role == "admin" else None,
            region_id=filters.get("region_id") if role == "admin" else None,
            zone_id=filters.get("zone_id") if role == "admin" else None,
            woreda_id=filters.get("woreda_id") if role == "admin" else None,
        )

        return send_file(
            csv_file,
            mimetype="text/csv; charset=utf-8",
            as_attachment=True,
            download_name=download_name,
        )

    except InvalidDateFilterError as exc:
        return error_response("INVALID_DATE_FILTER", str(exc), 400)

    except ReportServiceError:
        return error_response(
            "REPORT_GENERATION_ERROR",
            "Unable to generate the CSV report.",
            500,
        )

    except Exception:
        return error_response(
            "REPORT_GENERATION_ERROR",
            "Unable to generate the CSV report.",
            500,
        )
