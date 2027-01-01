
"""
=========================================================
Report Service
=========================================================

Generates administrative reports for the
AI-Based Maize Disease Detection System.

Responsibilities:
    - Reuse AdminService statistics.
    - Prepare report data.
    - Generate PDF reports.
    - Generate CSV reports.

Important:
    This service does NOT duplicate database/statistics
    queries already implemented in AdminService.
=========================================================
"""

from __future__ import annotations

import csv
from datetime import datetime, timezone
from io import BytesIO, StringIO
from typing import Any

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from backend.app.services.admin_service import (
    AdminService,
    InvalidDateFilterError,
)


class ReportServiceError(Exception):
    """Base exception for report-generation errors."""


class ReportService:
    """
    Service responsible for generating administrator reports.

    Statistics are obtained from AdminService so that report
    generation does not introduce duplicate business logic.
    """

    REPORT_TITLE = "AI-Based Maize Disease Detection System"
    REPORT_SUBTITLE = "Administrative Report"

    # -----------------------------------------------------
    # REPORT DATA
    # -----------------------------------------------------

    @classmethod
    def get_report_data(
        cls,
        disease_class: str | None = None,
        start_date: str | None = None,
        end_date: str | None = None,
        kebele_id: str | None = None,
        kebele: str | None = None,
        woreda: str | None = None,
        zone: str | None = None,
        region: str | None = None,
        agent_name: str | None = None,
        is_kebele_report: bool = False,
    ) -> dict[str, Any]:
        """
        Build the complete report dataset.

        All statistical calculations are delegated to
        AdminService.

        When ``kebele_id`` is supplied the report is scoped to
        that single kebele (extension-agent reports).
        ``woreda``, ``zone``, ``region``, and ``agent_name``
        are used only for the report header metadata.

        When ``is_kebele_report`` is True, the report is
        strictly scoped and privacy-masked for extension agents.
        """

        try:
            # For kebele reports, use kebele_id for strict FK-based filtering
            if is_kebele_report:
                # Get kebele-scoped statistics
                regional_statistics = AdminService.get_regional_statistics(
                    disease_class=disease_class,
                    start_date=start_date,
                    end_date=end_date,
                    kebele_id=kebele_id,
                )

                geo_disease_cases = AdminService.get_geo_disease_cases(
                    disease_class=disease_class,
                    start_date=start_date,
                    end_date=end_date,
                    kebele_id=kebele_id,
                )

                # For kebele reports, get kebele-specific user counts
                # by querying farmers in this kebele
                from backend.app.models.farmer_profile import FarmerProfile
                from backend.app.models.user import User
                from backend.app.extensions import db

                kebele_farmers = (
                    db.session.query(User)
                    .join(FarmerProfile, FarmerProfile.user_id == User.id)
                    .filter(User.role == "farmer")
                    .filter(FarmerProfile.kebele_id == kebele_id)
                    .all()
                )
                total_kebele_farmers = len(kebele_farmers)
                active_kebele_farmers = sum(1 for f in kebele_farmers if f.is_active)

                # Get diagnoses summary from regional stats
                diagnosis_summary = {
                    "total": regional_statistics.get("summary", {}).get(
                        "total_diagnoses", 0
                    ),
                    "healthy": regional_statistics.get("summary", {}).get(
                        "healthy_cases", 0
                    ),
                    "diseased": regional_statistics.get("summary", {}).get(
                        "diseased_cases", 0
                    ),
                    "by_disease": regional_statistics.get("by_disease", []),
                }

                dashboard = {
                    "users": {
                        "total": total_kebele_farmers,
                        "farmers": total_kebele_farmers,
                        "extension_agents": 0,
                        "admins": 0,
                        "active": active_kebele_farmers,
                        "inactive": total_kebele_farmers - active_kebele_farmers,
                    },
                    "advisories": {},  # Not shown in kebele reports
                    "extension_comments": {},  # Not shown in kebele reports
                }
            else:
                # Admin report - full system statistics
                dashboard = AdminService.get_dashboard_statistics()

                regional_statistics = AdminService.get_regional_statistics(
                    disease_class=disease_class,
                    start_date=start_date,
                    end_date=end_date,
                    kebele=kebele,
                    woreda=woreda,
                    region=region,
                )

                geo_disease_cases = AdminService.get_geo_disease_cases(
                    disease_class=disease_class,
                    start_date=start_date,
                    end_date=end_date,
                    kebele=kebele,
                    woreda=woreda,
                    region=region,
                )

                diagnoses = dashboard.get("diagnoses", {})

                # The dashboard contains overall statistics.
                # When filters are supplied, the regional/geo methods
                # provide the filtered diagnosis statistics.
                has_filters = any(
                    value is not None and str(value).strip()
                    for value in (
                        disease_class,
                        start_date,
                        end_date,
                    )
                )

                if has_filters:
                    diagnosis_summary = {
                        "total": regional_statistics.get("summary", {}).get(
                            "total_diagnoses",
                            0,
                        ),
                        "healthy": regional_statistics.get("summary", {}).get(
                            "healthy_cases",
                            0,
                        ),
                        "diseased": regional_statistics.get("summary", {}).get(
                            "diseased_cases",
                            0,
                        ),
                        "by_disease": regional_statistics.get(
                            "by_disease",
                            [],
                        ),
                    }
                else:
                    # Convert dict to list format for by_disease
                    by_disease_dict = diagnoses.get("by_disease", {})
                    if isinstance(by_disease_dict, dict):
                        by_disease_list = [
                            {"disease_class": k, "count": v}
                            for k, v in by_disease_dict.items()
                        ]
                    else:
                        by_disease_list = by_disease_dict

                    diagnosis_summary = {
                        "total": diagnoses.get("total", 0),
                        "healthy": diagnoses.get("healthy", 0),
                        "diseased": diagnoses.get("diseased", 0),
                        "by_disease": by_disease_list,
                    }

        except InvalidDateFilterError:
            raise

        except Exception as exc:
            raise ReportServiceError(
                f"Failed to collect report data: {exc}"
            ) from exc

        users = dashboard.get("users", {})
        advisories = dashboard.get("advisories", {})
        extension_comments = dashboard.get("extension_comments", {})

        # Generate timestamp in EAT (UTC+3)
        from datetime import timedelta
        now_utc = datetime.now(timezone.utc)
        now_eat = now_utc + timedelta(hours=3)
        generated_at = now_eat.isoformat()

        return {
            "report": {
                "title": cls.REPORT_TITLE,
                "subtitle": "Kebele Report" if is_kebele_report else cls.REPORT_SUBTITLE,
                "generated_at": generated_at,
                "generated_at_utc": now_utc.isoformat(),
                "agent_name": agent_name,
                "is_kebele_report": is_kebele_report,
                "filters": {
                    "disease_class": disease_class,
                    "start_date": start_date,
                    "end_date": end_date,
                },
                "geography": {
                    "kebele_id": kebele_id,
                    "kebele": kebele,
                    "woreda": woreda,
                    "zone": zone,
                    "region": region,
                },
            },
            "users": users,
            "diagnoses": diagnosis_summary,
            "advisories": advisories,
            "extension_comments": extension_comments,
            "regional_statistics": regional_statistics,
            "geo_disease_cases": geo_disease_cases,
            "recent_diagnoses": (
                dashboard.get("recent_diagnoses", [])
                if not is_kebele_report
                else []
            ),
            "recent_users": (
                dashboard.get("recent_users", [])
                if not is_kebele_report
                else []
            ),
        }

    # -----------------------------------------------------
    # HELPERS
    # -----------------------------------------------------

    @staticmethod
    def _safe_value(value: Any) -> str:
        """Convert a value safely to displayable text."""

        if value is None:
            return ""

        if isinstance(value, bool):
            return "Yes" if value else "No"

        return str(value)

    @classmethod
    def _format_date(cls, value: Any) -> str:
        """Format ISO datetime/date values for PDF output."""

        if value is None:
            return ""

        text = str(value)

        if "T" in text:
            text = text.split("T", 1)[0]

        return text

    @classmethod
    def _add_section_title(
        cls,
        story: list[Any],
        title: str,
        styles: Any,
    ) -> None:
        """Add a consistent PDF section heading."""

        story.append(
            Paragraph(
                title,
                styles["Heading2"],
            )
        )
        story.append(Spacer(1, 4 * mm))

    @classmethod
    def _build_table(
        cls,
        headers: list[str],
        rows: list[list[Any]],
        column_widths: list[float] | None = None,
    ) -> Table:
        """
        Build a consistently styled ReportLab table.
        """

        formatted_rows = [
            [
                cls._safe_value(value)
                for value in row
            ]
            for row in rows
        ]

        table_data = [
            headers,
            *formatted_rows,
        ]

        table = Table(
            table_data,
            colWidths=column_widths,
            repeatRows=1,
            hAlign="LEFT",
        )

        table.setStyle(
            TableStyle(
                [
                    (
                        "BACKGROUND",
                        (0, 0),
                        (-1, 0),
                        colors.HexColor("#2F5597"),
                    ),
                    (
                        "TEXTCOLOR",
                        (0, 0),
                        (-1, 0),
                        colors.white,
                    ),
                    (
                        "FONTNAME",
                        (0, 0),
                        (-1, 0),
                        "Helvetica-Bold",
                    ),
                    (
                        "GRID",
                        (0, 0),
                        (-1, -1),
                        0.5,
                        colors.grey,
                    ),
                    (
                        "VALIGN",
                        (0, 0),
                        (-1, -1),
                        "TOP",
                    ),
                    (
                        "FONTNAME",
                        (0, 1),
                        (-1, -1),
                        "Helvetica",
                    ),
                    (
                        "FONTSIZE",
                        (0, 0),
                        (-1, -1),
                        8,
                    ),
                    (
                        "BOTTOMPADDING",
                        (0, 0),
                        (-1, 0),
                        6,
                    ),
                    (
                        "TOPPADDING",
                        (0, 0),
                        (-1, 0),
                        6,
                    ),
                ]
            )
        )

        return table

    # -----------------------------------------------------
    # PDF GENERATION
    # -----------------------------------------------------

    @classmethod
    def generate_pdf(
        cls,
        disease_class: str | None = None,
        start_date: str | None = None,
        end_date: str | None = None,
        kebele_id: str | None = None,
        kebele: str | None = None,
        woreda: str | None = None,
        zone: str | None = None,
        region: str | None = None,
        agent_name: str | None = None,
        is_kebele_report: bool = False,
        level: str | None = None,
        region_id: str | None = None,
        zone_id: str | None = None,
        woreda_id: str | None = None,
    ) -> BytesIO:
        """
        Generate a PDF report.

        When ``is_kebele_report`` is True, the report is scoped to
        a single kebele with privacy masking (extension-agent reports).

        Returns:
            BytesIO containing the generated PDF.
        """

        report_data = cls.get_report_data(
            disease_class=disease_class,
            start_date=start_date,
            end_date=end_date,
            kebele_id=kebele_id,
            kebele=kebele,
            woreda=woreda,
            zone=zone,
            region=region,
            agent_name=agent_name,
            is_kebele_report=is_kebele_report,
        )

        # Attach hierarchical stats for admin reports when a level is requested
        hierarchical_data = None
        if not is_kebele_report and level:
            try:
                hierarchical_data = AdminService.get_hierarchical_stats(
                    level=level,
                    region_id=region_id,
                    zone_id=zone_id,
                    woreda_id=woreda_id,
                    disease_class=disease_class,
                    start_date=start_date,
                    end_date=end_date,
                )
            except Exception:
                pass  # hierarchical section is best-effort in PDF

        output = BytesIO()

        document = SimpleDocTemplate(
            output,
            pagesize=A4,
            rightMargin=15 * mm,
            leftMargin=15 * mm,
            topMargin=15 * mm,
            bottomMargin=15 * mm,
            title=cls.REPORT_TITLE,
            author="AI-Based Maize Disease Detection System",
        )

        base_styles = getSampleStyleSheet()

        title_style = ParagraphStyle(
            "ReportTitle",
            parent=base_styles["Title"],
            alignment=TA_CENTER,
            fontSize=18,
            leading=22,
            spaceAfter=5 * mm,
        )

        subtitle_style = ParagraphStyle(
            "ReportSubtitle",
            parent=base_styles["Normal"],
            alignment=TA_CENTER,
            fontSize=11,
            leading=14,
            spaceAfter=8 * mm,
        )

        story: list[Any] = []

        report_info = report_data["report"]

        story.append(
            Paragraph(
                report_info["title"],
                title_style,
            )
        )

        story.append(
            Paragraph(
                report_info["subtitle"],
                subtitle_style,
            )
        )

        story.append(
            Paragraph(
                "Generated (EAT): "
                + cls._safe_value(
                    report_info["generated_at"]
                ),
                base_styles["Normal"],
            )
        )

        # -------------------------------------------------
        # GEOGRAPHY HEADER (extension-agent reports)
        # -------------------------------------------------

        geography = report_info.get("geography", {})
        geo_rows = []

        if report_info.get("agent_name"):
            geo_rows.append(["Extension Agent", report_info["agent_name"]])

        if geography.get("kebele"):
            geo_rows.append(["Kebele", geography["kebele"]])

        if geography.get("woreda"):
            geo_rows.append(["Woreda", geography["woreda"]])

        if geography.get("zone"):
            geo_rows.append(["Zone", geography["zone"]])

        if geography.get("region"):
            geo_rows.append(["Region", geography["region"]])

        if geo_rows:
            story.append(Spacer(1, 4 * mm))
            story.append(
                cls._build_table(
                    ["Location", "Value"],
                    geo_rows,
                    [45 * mm, 100 * mm],
                )
            )

        filters = report_info["filters"]

        filter_rows = []

        if filters.get("disease_class"):
            filter_rows.append(
                [
                    "Disease",
                    filters["disease_class"],
                ]
            )

        if filters.get("start_date"):
            filter_rows.append(
                [
                    "Start Date",
                    filters["start_date"],
                ]
            )

        if filters.get("end_date"):
            filter_rows.append(
                [
                    "End Date",
                    filters["end_date"],
                ]
            )

        if filter_rows:
            story.append(Spacer(1, 4 * mm))
            story.append(
                cls._build_table(
                    ["Filter", "Value"],
                    filter_rows,
                    [45 * mm, 100 * mm],
                )
            )

        story.append(Spacer(1, 8 * mm))

        # -------------------------------------------------
        # KEBELE-SPECIFIC REPORT (7 sections, privacy-masked)
        # -------------------------------------------------

        if is_kebele_report:
            # Section 1: Kebele Overview
            cls._add_section_title(
                story,
                "1. Kebele Overview",
                base_styles,
            )

            users = report_data["users"]

            overview_rows = [
                ["Registered Farmers", users.get("farmers", 0)],
                ["Active Farmers", users.get("active", 0)],
            ]

            story.append(
                cls._build_table(
                    ["Metric", "Value"],
                    overview_rows,
                    [100 * mm, 45 * mm],
                )
            )

            story.append(Spacer(1, 8 * mm))

            # Section 2: Diagnosis Summary
            cls._add_section_title(
                story,
                "2. Diagnosis Summary",
                base_styles,
            )

            diagnoses = report_data["diagnoses"]

            diagnosis_summary_rows = [
                ["Total Diagnoses", diagnoses.get("total", 0)],
                ["Healthy Cases", diagnoses.get("healthy", 0)],
                ["Diseased Cases", diagnoses.get("diseased", 0)],
            ]

            story.append(
                cls._build_table(
                    ["Metric", "Value"],
                    diagnosis_summary_rows,
                    [100 * mm, 45 * mm],
                )
            )

            story.append(Spacer(1, 4 * mm))

            disease_rows = diagnoses.get("by_disease", [])

            if disease_rows:
                formatted_disease_rows = []

                for item in disease_rows:
                    if isinstance(item, dict):
                        formatted_disease_rows.append(
                            [
                                item.get("disease_class", ""),
                                item.get("count", 0),
                            ]
                        )

                if formatted_disease_rows:
                    story.append(
                        Paragraph(
                            "Cases by Disease",
                            base_styles["Heading3"],
                        )
                    )
                    story.append(
                        cls._build_table(
                            ["Disease Class", "Cases"],
                            formatted_disease_rows,
                            [100 * mm, 45 * mm],
                        )
                    )

            story.append(Spacer(1, 8 * mm))

            # Section 3: Temporal Analysis
            cls._add_section_title(
                story,
                "3. Temporal Analysis",
                base_styles,
            )

            regional = report_data["regional_statistics"]
            trends = regional.get("trends", [])

            if trends:
                trend_rows = []

                for item in trends:
                    trend_rows.append(
                        [
                            item.get("date", ""),
                            item.get("count", 0),
                        ]
                    )

                story.append(
                    cls._build_table(
                        ["Date", "Diagnoses"],
                        trend_rows,
                        [100 * mm, 45 * mm],
                    )
                )
            else:
                story.append(
                    Paragraph(
                        "No diagnosis trends available for the selected period.",
                        base_styles["Normal"],
                    )
                )

            story.append(Spacer(1, 8 * mm))

            # Section 4: Field Coverage Status
            cls._add_section_title(
                story,
                "4. Field Coverage Status",
                base_styles,
            )

            geo = report_data["geo_disease_cases"]

            if isinstance(geo, dict):
                geo_cases = geo.get("cases", [])
                mapped_total = geo.get("mapped_cases", len(geo_cases))
                summary = geo.get("summary", {})
                missing_coords = summary.get("missing_coordinates", 0)
                total_farmer_diagnoses = summary.get("total_farmer_diagnoses", 0)
            else:
                geo_cases = geo if isinstance(geo, list) else []
                mapped_total = len(geo_cases)
                missing_coords = 0
                total_farmer_diagnoses = mapped_total

            coverage_rate = (
                round((mapped_total / total_farmer_diagnoses) * 100, 1)
                if total_farmer_diagnoses > 0
                else 0
            )

            coverage_rows = [
                ["Total Diagnoses", total_farmer_diagnoses],
                ["Cases with GPS Coordinates", mapped_total],
                ["Missing Coordinates", missing_coords],
                ["GPS Capture Rate", f"{coverage_rate}%"],
            ]

            story.append(
                cls._build_table(
                    ["Metric", "Value"],
                    coverage_rows,
                    [100 * mm, 45 * mm],
                )
            )

            story.append(Spacer(1, 8 * mm))

            # Section 5: Farmer Anonymized Diagnosis Log
            cls._add_section_title(
                story,
                "5. Farmer Anonymized Diagnosis Log",
                base_styles,
            )

            if geo_cases:
                # Anonymize farmer data: use FRM-XXX code instead of name
                anonymized_rows = []

                for item in geo_cases:
                    # Generate anonymized farmer code
                    farmer_id = item.get("farmer_id", "")
                    farmer_code = f"FRM-{str(farmer_id).zfill(4)}" if farmer_id else "FRM-????"

                    # Get gott/sub-village from kebele
                    gott = item.get("kebele", "—")

                    anonymized_rows.append(
                        [
                            item.get("diagnosis_id", ""),
                            farmer_code,
                            gott,
                            item.get("disease_class", ""),
                            f"{item.get('confidence', 0):.1f}%" if item.get("confidence") else "—",
                            cls._format_date(item.get("created_at", "")),
                        ]
                    )

                story.append(
                    cls._build_table(
                        [
                            "ID",
                            "Farmer Code",
                            "Gott",
                            "Disease",
                            "Confidence",
                            "Date",
                        ],
                        anonymized_rows,
                        [
                            14 * mm,
                            22 * mm,
                            25 * mm,
                            32 * mm,
                            22 * mm,
                            30 * mm,
                        ],
                    )
                )
            else:
                story.append(
                    Paragraph(
                        "No diagnosis records with geographic data available.",
                        base_styles["Normal"],
                    )
                )

            story.append(Spacer(1, 8 * mm))

            # Section 6: Quality Assurance Notes
            cls._add_section_title(
                story,
                "6. Quality Assurance Notes",
                base_styles,
            )

            qa_notes = []

            # Check for low confidence cases
            low_confidence_count = 0
            for item in geo_cases:
                conf = item.get("confidence")
                if conf is not None and conf < 75:
                    low_confidence_count += 1

            if low_confidence_count > 0:
                qa_notes.append(
                    f"• {low_confidence_count} diagnosis(es) with confidence below 75% require field verification."
                )

            # Check for missing GPS
            if missing_coords > 0:
                qa_notes.append(
                    f"• {missing_coords} diagnosis(es) missing GPS coordinates."
                )

            if qa_notes:
                for note in qa_notes:
                    story.append(Paragraph(note, base_styles["Normal"]))
            else:
                story.append(
                    Paragraph(
                        "All diagnoses meet quality thresholds. No immediate action required.",
                        base_styles["Normal"],
                    )
                )

            story.append(Spacer(1, 8 * mm))

            # Section 7: Data Privacy Notice
            cls._add_section_title(
                story,
                "7. Data Privacy Notice",
                base_styles,
            )

            privacy_notice = (
                "This report contains anonymized farmer data for privacy protection. "
                "Farmer identities are represented by unique codes (FRM-XXXX) rather than "
                "names or phone numbers. Location data is limited to kebele and gott levels. "
                "This report is intended solely for official agricultural extension work."
            )

            story.append(Paragraph(privacy_notice, base_styles["Normal"]))

        else:
            # -------------------------------------------------
            # ADMIN REPORT (full system-wide statistics)
            # -------------------------------------------------

            # Section 1: User Statistics
            cls._add_section_title(
                story,
                "1. User Statistics",
                base_styles,
            )

            users = report_data["users"]

            user_summary_rows = [
                ["Total Users", users.get("total", 0)],
                ["Farmers", users.get("farmers", 0)],
                ["Extension Agents", users.get("extension_agents", 0)],
                ["Administrators", users.get("admins", 0)],
                ["Active Users", users.get("active", 0)],
                ["Inactive Users", users.get("inactive", 0)],
            ]

            story.append(
                cls._build_table(
                    ["Metric", "Value"],
                    user_summary_rows,
                    [100 * mm, 45 * mm],
                )
            )

            story.append(Spacer(1, 8 * mm))

            # Section 2: Diagnosis Statistics
            cls._add_section_title(
                story,
                "2. Diagnosis Statistics",
                base_styles,
            )

            diagnoses = report_data["diagnoses"]

            diagnosis_summary_rows = [
                ["Total Diagnoses", diagnoses.get("total", 0)],
                ["Healthy Cases", diagnoses.get("healthy", 0)],
                ["Diseased Cases", diagnoses.get("diseased", 0)],
            ]

            story.append(
                cls._build_table(
                    ["Metric", "Value"],
                    diagnosis_summary_rows,
                    [100 * mm, 45 * mm],
                )
            )

            story.append(Spacer(1, 4 * mm))

            disease_rows = diagnoses.get("by_disease", [])

            if disease_rows:
                formatted_disease_rows = []

                for item in disease_rows:
                    if isinstance(item, dict):
                        formatted_disease_rows.append(
                            [
                                item.get("disease_class", ""),
                                item.get("count", 0),
                            ]
                        )

                if formatted_disease_rows:
                    story.append(
                        cls._build_table(
                            ["Disease Class", "Cases"],
                            formatted_disease_rows,
                            [100 * mm, 45 * mm],
                        )
                    )

            story.append(Spacer(1, 8 * mm))

            # Section 3: Advisory and Communication Statistics
            cls._add_section_title(
                story,
                "3. Advisory and Communication Statistics",
                base_styles,
            )

            advisories = report_data["advisories"]
            comments = report_data["extension_comments"]

            communication_rows = [
                ["Advisories", advisories.get("total", 0)],
                ["Extension Comments", comments.get("total", 0)],
            ]

            story.append(
                cls._build_table(
                    ["Metric", "Value"],
                    communication_rows,
                    [100 * mm, 45 * mm],
                )
            )

            story.append(Spacer(1, 8 * mm))

            # Section 4: Regional Statistics
            cls._add_section_title(
                story,
                "4. Regional Statistics",
                base_styles,
            )

            regional = report_data["regional_statistics"]

            regional_summary = regional.get("summary", {})

            regional_summary_rows = [
                ["Total Diagnoses", regional_summary.get("total_diagnoses", 0)],
                ["Healthy Cases", regional_summary.get("healthy_cases", 0)],
                ["Diseased Cases", regional_summary.get("diseased_cases", 0)],
            ]

            story.append(
                cls._build_table(
                    ["Metric", "Value"],
                    regional_summary_rows,
                    [100 * mm, 45 * mm],
                )
            )

            story.append(Spacer(1, 4 * mm))

            # By region
            by_region = regional.get("by_region", [])

            if by_region:
                rows = []

                for item in by_region:
                    rows.append(
                        [
                            item.get("region", ""),
                            item.get("count", 0),
                        ]
                    )

                story.append(
                    Paragraph(
                        "Cases by Region",
                        base_styles["Heading3"],
                    )
                )

                story.append(
                    cls._build_table(
                        ["Region", "Cases"],
                        rows,
                        [100 * mm, 45 * mm],
                    )
                )

                story.append(Spacer(1, 4 * mm))

            # By woreda
            by_woreda = regional.get("by_woreda", [])

            if by_woreda:
                rows = []

                for item in by_woreda:
                    rows.append(
                        [
                            item.get("woreda", ""),
                            item.get("count", 0),
                        ]
                    )

                story.append(
                    Paragraph(
                        "Cases by Woreda",
                        base_styles["Heading3"],
                    )
                )

                story.append(
                    cls._build_table(
                        ["Woreda", "Cases"],
                        rows,
                        [100 * mm, 45 * mm],
                    )
                )

                story.append(Spacer(1, 4 * mm))

            # By kebele
            by_kebele = regional.get("by_kebele", [])

            if by_kebele:
                rows = []

                for item in by_kebele:
                    rows.append(
                        [
                            item.get("region", ""),
                            item.get("woreda", ""),
                            item.get("kebele", ""),
                            item.get("count", 0),
                        ]
                    )

                story.append(
                    Paragraph(
                        "Cases by Kebele",
                        base_styles["Heading3"],
                    )
                )

                story.append(
                    cls._build_table(
                        [
                            "Region",
                            "Woreda",
                            "Kebele",
                            "Cases",
                        ],
                        rows,
                        [
                            38 * mm,
                            38 * mm,
                            35 * mm,
                            34 * mm,
                        ],
                    )
                )

            story.append(Spacer(1, 8 * mm))

            # Section 5: Diagnosis Trends
            trends = regional.get("trends", [])

            if trends:
                cls._add_section_title(
                    story,
                    "5. Diagnosis Trends",
                    base_styles,
                )

                trend_rows = []

                for item in trends:
                    trend_rows.append(
                        [
                            item.get("date", ""),
                            item.get("count", 0),
                        ]
                    )

                story.append(
                    cls._build_table(
                        ["Date", "Diagnoses"],
                        trend_rows,
                        [100 * mm, 45 * mm],
                    )
                )

                story.append(Spacer(1, 8 * mm))

            # Section 6: Geographic Disease Cases
            geo = report_data["geo_disease_cases"]

            if isinstance(geo, dict):
                geo_cases = geo.get("cases", [])
                mapped_total = geo.get("total_mapped_cases", len(geo_cases))
            else:
                geo_cases = geo if isinstance(geo, list) else []
                mapped_total = len(geo_cases)

            cls._add_section_title(
                story,
                "6. Geographic Disease Cases",
                base_styles,
            )

            story.append(
                Paragraph(
                    f"Mapped cases: {mapped_total}",
                    base_styles["Normal"],
                )
            )

            story.append(Spacer(1, 4 * mm))

            if geo_cases:
                geo_rows = []

                for item in geo_cases:
                    geo_rows.append(
                        [
                            item.get("diagnosis_id", ""),
                            item.get("disease_class", ""),
                            item.get("region", ""),
                            item.get("woreda", ""),
                            item.get("kebele", ""),
                            item.get("latitude", ""),
                            item.get("longitude", ""),
                        ]
                    )

                story.append(
                    cls._build_table(
                        [
                            "ID",
                            "Disease",
                            "Region",
                            "Woreda",
                            "Kebele",
                            "Latitude",
                            "Longitude",
                        ],
                        geo_rows,
                        [
                            12 * mm,
                            28 * mm,
                            27 * mm,
                            27 * mm,
                            23 * mm,
                            25 * mm,
                            25 * mm,
                        ],
                    )
                )
            else:
                story.append(
                    Paragraph(
                        "No diagnosis cases with valid geographic "
                        "coordinates are currently available.",
                        base_styles["Normal"],
                    )
                )

            story.append(Spacer(1, 8 * mm))

            # Section 7: Recent Diagnoses
            recent_diagnoses = report_data.get("recent_diagnoses", [])

            if recent_diagnoses:
                cls._add_section_title(
                    story,
                    "7. Recent Diagnoses",
                    base_styles,
                )

                recent_rows = []

                for item in recent_diagnoses:
                    recent_rows.append(
                        [
                            item.get("id", ""),
                            item.get("disease_class", ""),
                            item.get("confidence", ""),
                            cls._format_date(
                                item.get("created_at", "")
                            ),
                        ]
                    )

                story.append(
                    cls._build_table(
                        [
                            "ID",
                            "Disease",
                            "Confidence",
                            "Date",
                        ],
                        recent_rows,
                        [
                            18 * mm,
                            55 * mm,
                            35 * mm,
                            37 * mm,
                        ],
                    )
                )

            # Section 8: Recent Users (admin only)
            recent_users = report_data.get("recent_users", [])

            if recent_users:
                story.append(Spacer(1, 8 * mm))

                cls._add_section_title(
                    story,
                    "8. Recent Users",
                    base_styles,
                )

                recent_user_rows = []

                for item in recent_users:
                    recent_user_rows.append(
                        [
                            item.get("id", ""),
                            item.get("full_name", ""),
                            item.get("role", ""),
                            item.get("phone_number", ""),
                            cls._format_date(
                                item.get("created_at", "")
                            ),
                        ]
                    )

                story.append(
                    cls._build_table(
                        [
                            "ID",
                            "Name",
                            "Role",
                            "Phone",
                            "Created",
                        ],
                        recent_user_rows,
                        [
                            12 * mm,
                            42 * mm,
                            30 * mm,
                            38 * mm,
                            25 * mm,
                        ],
                    )
                )

        # -------------------------------------------------
        # FOOTER
        # -------------------------------------------------

        # Optional: Hierarchical drill-down table (admin only)
        if hierarchical_data and not is_kebele_report:
            story.append(Spacer(1, 8 * mm))
            h_level = (hierarchical_data.get("level") or "").capitalize()
            cls._add_section_title(story, f"Hierarchical Breakdown — by {h_level}", base_styles)
            h_rows_data = hierarchical_data.get("rows", [])
            if h_rows_data:
                h_rows = [
                    [
                        r.get("name", ""),
                        r.get("parent_name", "") or "",
                        r.get("total_diagnoses", 0),
                        r.get("healthy_cases", 0),
                        r.get("diseased_cases", 0),
                        r.get("total_farmers", 0),
                        r.get("active_agents", 0),
                        r.get("last_activity", "") or "",
                    ]
                    for r in h_rows_data
                ]
                story.append(
                    cls._build_table(
                        [h_level, "Parent", "Total Diag.", "Healthy", "Diseased",
                         "Farmers", "Agents", "Last Activity"],
                        h_rows,
                        [28*mm, 28*mm, 20*mm, 18*mm, 20*mm, 18*mm, 16*mm, 27*mm],
                    )
                )

        story.append(Spacer(1, 10 * mm))

        footer_text = (
            "AI-Based Maize Disease Detection System — "
            + ("Kebele Report" if is_kebele_report else "Administrative Report")
        )

        story.append(
            Paragraph(
                footer_text,
                ParagraphStyle(
                    "Footer",
                    parent=base_styles["Normal"],
                    alignment=TA_CENTER,
                    fontSize=8,
                ),
            )
        )

        document.build(story)

        output.seek(0)

        return output

    # -----------------------------------------------------
    # CSV GENERATION
    # -----------------------------------------------------

    @classmethod
    def generate_csv(
        cls,
        disease_class: str | None = None,
        start_date: str | None = None,
        end_date: str | None = None,
        kebele_id: str | None = None,
        kebele: str | None = None,
        woreda: str | None = None,
        zone: str | None = None,
        region: str | None = None,
        agent_name: str | None = None,
        is_kebele_report: bool = False,
        level: str | None = None,
        region_id: str | None = None,
        zone_id: str | None = None,
        woreda_id: str | None = None,
    ) -> BytesIO:
        """
        Generate a CSV report.

        When ``is_kebele_report`` is True, the report is scoped to
        a single kebele with privacy masking (extension-agent reports).

        The CSV contains summary statistics followed by
        regional, disease, trend, and geographic records.
        """

        report_data = cls.get_report_data(
            disease_class=disease_class,
            start_date=start_date,
            end_date=end_date,
            kebele_id=kebele_id,
            kebele=kebele,
            woreda=woreda,
            zone=zone,
            region=region,
            agent_name=agent_name,
            is_kebele_report=is_kebele_report,
        )

        text_output = StringIO(
            newline="",
        )

        writer = csv.writer(text_output)

        # -------------------------------------------------
        # REPORT INFORMATION
        # -------------------------------------------------

        writer.writerow(
            [
                "AI-Based Maize Disease Detection System"
            ]
        )

        report_subtitle = "Kebele Report" if is_kebele_report else "Administrative Report"
        writer.writerow([report_subtitle])

        writer.writerow(
            [
                "Generated At (EAT)",
                report_data["report"]["generated_at"],
            ]
        )

        # -------------------------------------------------
        # GEOGRAPHY HEADER (extension-agent reports)
        # -------------------------------------------------

        _geo = report_data["report"].get("geography", {})
        if report_data["report"].get("agent_name"):
            writer.writerow(["Extension Agent", report_data["report"]["agent_name"]])
        if _geo.get("kebele"):
            writer.writerow(["Kebele", _geo["kebele"]])
        if _geo.get("woreda"):
            writer.writerow(["Woreda", _geo["woreda"]])
        if _geo.get("zone"):
            writer.writerow(["Zone", _geo["zone"]])
        if _geo.get("region"):
            writer.writerow(["Region", _geo["region"]])

        filters = report_data["report"]["filters"]

        writer.writerow(
            [
                "Disease Filter",
                filters.get(
                    "disease_class",
                    "",
                ),
            ]
        )

        writer.writerow(
            [
                "Start Date",
                filters.get(
                    "start_date",
                    "",
                ),
            ]
        )

        writer.writerow(
            [
                "End Date",
                filters.get(
                    "end_date",
                    "",
                ),
            ]
        )

        writer.writerow([])

        if is_kebele_report:
            # -------------------------------------------------
            # KEBELE-SPECIFIC CSV (anonymized, privacy-masked)
            # -------------------------------------------------

            writer.writerow(["KEBELE OVERVIEW"])
            users = report_data["users"]
            writer.writerow(["Metric", "Value"])
            writer.writerow(["Registered Farmers", users.get("farmers", 0)])
            writer.writerow(["Active Farmers", users.get("active", 0)])
            writer.writerow([])

            writer.writerow(["DIAGNOSIS SUMMARY"])
            diagnoses = report_data["diagnoses"]
            writer.writerow(["Metric", "Value"])
            writer.writerow(["Total Diagnoses", diagnoses.get("total", 0)])
            writer.writerow(["Healthy Cases", diagnoses.get("healthy", 0)])
            writer.writerow(["Diseased Cases", diagnoses.get("diseased", 0)])
            writer.writerow([])

            writer.writerow(["Disease Class", "Cases"])
            for item in diagnoses.get("by_disease", []):
                if isinstance(item, dict):
                    writer.writerow([
                        item.get("disease_class", ""),
                        item.get("count", 0),
                    ])
            writer.writerow([])

            # Temporal analysis
            writer.writerow(["TEMPORAL ANALYSIS"])
            writer.writerow(["Date", "Diagnoses"])
            regional = report_data["regional_statistics"]
            for item in regional.get("trends", []):
                writer.writerow([
                    item.get("date", ""),
                    item.get("count", 0),
                ])
            writer.writerow([])

            # Field coverage
            writer.writerow(["FIELD COVERAGE STATUS"])
            geo = report_data["geo_disease_cases"]
            if isinstance(geo, dict):
                geo_cases = geo.get("cases", [])
                mapped_total = geo.get("mapped_cases", len(geo_cases))
                summary = geo.get("summary", {})
                missing_coords = summary.get("missing_coordinates", 0)
                total_farmer_diagnoses = summary.get("total_farmer_diagnoses", 0)
            else:
                geo_cases = geo if isinstance(geo, list) else []
                mapped_total = len(geo_cases)
                missing_coords = 0
                total_farmer_diagnoses = mapped_total

            coverage_rate = (
                round((mapped_total / total_farmer_diagnoses) * 100, 1)
                if total_farmer_diagnoses > 0
                else 0
            )

            writer.writerow(["Metric", "Value"])
            writer.writerow(["Total Diagnoses", total_farmer_diagnoses])
            writer.writerow(["Cases with GPS Coordinates", mapped_total])
            writer.writerow(["Missing Coordinates", missing_coords])
            writer.writerow(["GPS Capture Rate", f"{coverage_rate}%"])
            writer.writerow([])

            # Anonymized farmer diagnosis log
            writer.writerow(["FARMER ANONYMIZED DIAGNOSIS LOG"])
            writer.writerow([
                "ID",
                "Farmer Code",
                "Gott",
                "Disease",
                "Confidence",
                "Date",
            ])

            for item in geo_cases:
                farmer_id = item.get("farmer_id", "")
                farmer_code = f"FRM-{str(farmer_id).zfill(4)}" if farmer_id else "FRM-????"
                gott = item.get("kebele", "—")
                confidence = f"{item.get('confidence', 0):.1f}%" if item.get("confidence") else "—"

                writer.writerow([
                    item.get("diagnosis_id", ""),
                    farmer_code,
                    gott,
                    item.get("disease_class", ""),
                    confidence,
                    item.get("created_at", ""),
                ])

            writer.writerow([])

            # Quality assurance notes
            writer.writerow(["QUALITY ASSURANCE NOTES"])
            low_confidence_count = sum(
                1 for item in geo_cases
                if item.get("confidence") is not None and item.get("confidence") < 75
            )

            if low_confidence_count > 0:
                writer.writerow([f"{low_confidence_count} diagnosis(es) with confidence below 75% require field verification."])
            if missing_coords > 0:
                writer.writerow([f"{missing_coords} diagnosis(es) missing GPS coordinates."])
            if low_confidence_count == 0 and missing_coords == 0:
                writer.writerow(["All diagnoses meet quality thresholds. No immediate action required."])
            writer.writerow([])

            # Privacy notice
            writer.writerow(["DATA PRIVACY NOTICE"])
            writer.writerow(["This report contains anonymized farmer data. Farmer identities are represented by unique codes (FRM-XXXX)."])
            writer.writerow([])

        else:
            # -------------------------------------------------
            # ADMIN CSV (full system-wide statistics)
            # -------------------------------------------------

            writer.writerow(
                ["USER STATISTICS"]
            )

            users = report_data["users"]

            writer.writerow(
                ["Metric", "Value"]
            )

            writer.writerow(
                [
                    "Total Users",
                    users.get("total", 0),
                ]
            )

            writer.writerow(
                [
                    "Farmers",
                    users.get("farmers", 0),
                ]
            )

            writer.writerow(
                [
                    "Extension Agents",
                    users.get(
                        "extension_agents",
                        0,
                    ),
                ]
            )

            writer.writerow(
                [
                    "Administrators",
                    users.get("admins", 0),
                ]
            )

            writer.writerow(
                [
                    "Active Users",
                    users.get("active", 0),
                ]
            )

            writer.writerow(
                [
                    "Inactive Users",
                    users.get("inactive", 0),
                ]
            )

            writer.writerow([])

            writer.writerow(
                ["DIAGNOSIS STATISTICS"]
            )

            diagnoses = report_data["diagnoses"]

            writer.writerow(
                ["Metric", "Value"]
            )

            writer.writerow(
                [
                    "Total Diagnoses",
                    diagnoses.get("total", 0),
                ]
            )

            writer.writerow(
                [
                    "Healthy Cases",
                    diagnoses.get("healthy", 0),
                ]
            )

            writer.writerow(
                [
                    "Diseased Cases",
                    diagnoses.get("diseased", 0),
                ]
            )

            writer.writerow([])

            writer.writerow(
                [
                    "Disease Class",
                    "Cases",
                ]
            )

            for item in diagnoses.get(
                "by_disease",
                [],
            ):
                if isinstance(item, dict):
                    writer.writerow(
                        [
                            item.get(
                                "disease_class",
                                "",
                            ),
                            item.get(
                                "count",
                                0,
                            ),
                        ]
                    )

            writer.writerow([])

            writer.writerow(
                ["ADVISORY AND COMMUNICATION"]
            )

            writer.writerow(
                [
                    "Advisories",
                    report_data["advisories"].get(
                        "total",
                        0,
                    ),
                ]
            )

            writer.writerow(
                [
                    "Extension Comments",
                    report_data[
                        "extension_comments"
                    ].get(
                        "total",
                        0,
                    ),
                ]
            )

            writer.writerow([])

            regional = report_data[
                "regional_statistics"
            ]

            writer.writerow(
                ["REGIONAL SUMMARY"]
            )

            regional_summary = regional.get(
                "summary",
                {},
            )

            writer.writerow(
                [
                    "Total Diagnoses",
                    regional_summary.get(
                        "total_diagnoses",
                        0,
                    ),
                ]
            )

            writer.writerow(
                [
                    "Healthy Cases",
                    regional_summary.get(
                        "healthy_cases",
                        0,
                    ),
                ]
            )

            writer.writerow(
                [
                    "Diseased Cases",
                    regional_summary.get(
                        "diseased_cases",
                        0,
                    ),
                ]
            )

            writer.writerow([])

            writer.writerow(
                ["CASES BY REGION"]
            )

            writer.writerow(
                [
                    "Region",
                    "Cases",
                ]
            )

            for item in regional.get(
                "by_region",
                [],
            ):
                writer.writerow(
                    [
                        item.get(
                            "region",
                            "",
                        ),
                        item.get(
                            "count",
                            0,
                        ),
                    ]
                )

            writer.writerow([])

            writer.writerow(
                ["CASES BY WOREDA"]
            )

            writer.writerow(
                [
                    "Woreda",
                    "Cases",
                ]
            )

            for item in regional.get(
                "by_woreda",
                [],
            ):
                writer.writerow(
                    [
                        item.get(
                            "woreda",
                            "",
                        ),
                        item.get(
                            "count",
                            0,
                        ),
                    ]
                )

            writer.writerow([])

            writer.writerow(
                ["CASES BY KEBELE"]
            )

            writer.writerow(
                [
                    "Region",
                    "Woreda",
                    "Kebele",
                    "Cases",
                ]
            )

            for item in regional.get(
                "by_kebele",
                [],
            ):
                writer.writerow(
                    [
                        item.get(
                            "region",
                            "",
                        ),
                        item.get(
                            "woreda",
                            "",
                        ),
                        item.get(
                            "kebele",
                            "",
                        ),
                        item.get(
                            "count",
                            0,
                        ),
                    ]
                )

            writer.writerow([])

            writer.writerow(
                ["DIAGNOSIS TRENDS"]
            )

            writer.writerow(
                [
                    "Date",
                    "Diagnoses",
                ]
            )

            for item in regional.get(
                "trends",
                [],
            ):
                writer.writerow(
                    [
                        item.get(
                            "date",
                            "",
                        ),
                        item.get(
                            "count",
                            0,
                        ),
                    ]
                )

            writer.writerow([])

            writer.writerow(
                ["GEOGRAPHIC DISEASE CASES"]
            )

            writer.writerow(
                [
                    "Diagnosis ID",
                    "Disease",
                    "Region",
                    "Woreda",
                    "Kebele",
                    "Latitude",
                    "Longitude",
                ]
            )

            geo = report_data[
                "geo_disease_cases"
            ]

            if isinstance(geo, dict):
                geo_cases = geo.get(
                    "cases",
                    [],
                )
            else:
                geo_cases = (
                    geo
                    if isinstance(geo, list)
                    else []
                )

            for item in geo_cases:
                writer.writerow(
                    [
                        item.get(
                            "diagnosis_id",
                            "",
                        ),
                        item.get(
                            "disease_class",
                            "",
                        ),
                        item.get(
                            "region",
                            "",
                        ),
                        item.get(
                            "woreda",
                            "",
                        ),
                        item.get(
                            "kebele",
                            "",
                        ),
                        item.get(
                            "latitude",
                            "",
                        ),
                        item.get(
                            "longitude",
                            "",
                        ),
                    ]
                )

        # -------------------------------------------------
        # HIERARCHICAL BREAKDOWN (admin, when level given)
        # -------------------------------------------------

        if not is_kebele_report and level:
            try:
                h_data = AdminService.get_hierarchical_stats(
                    level=level,
                    region_id=region_id,
                    zone_id=zone_id,
                    woreda_id=woreda_id,
                    disease_class=disease_class,
                    start_date=start_date,
                    end_date=end_date,
                )
                h_level = (h_data.get("level") or "").capitalize()
                writer.writerow([])
                writer.writerow([f"HIERARCHICAL BREAKDOWN — BY {h_level.upper()}"])
                writer.writerow([
                    h_level, "Parent", "Total Diagnoses", "Healthy",
                    "Diseased", "Farmers", "Active Agents", "Reporting Rate %",
                    "Last Activity",
                ])
                for r in h_data.get("rows", []):
                    writer.writerow([
                        cls._safe_value(r.get("name")),
                        cls._safe_value(r.get("parent_name")),
                        r.get("total_diagnoses", 0),
                        r.get("healthy_cases", 0),
                        r.get("diseased_cases", 0),
                        r.get("total_farmers", 0),
                        r.get("active_agents", 0),
                        h_data.get("summary", {}).get("reporting_rate", 0),
                        cls._safe_value(r.get("last_activity")),
                    ])
            except Exception:
                pass  # hierarchical section is best-effort in CSV

        # -------------------------------------------------
        # FINALIZE
        # -------------------------------------------------

        output = BytesIO(
            text_output.getvalue().encode(
                "utf-8-sig"
            )
        )

        output.seek(0)

        return output

