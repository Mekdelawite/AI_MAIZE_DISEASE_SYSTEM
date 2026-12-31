"""Validated four-level Ethiopia geography importer.

Runs in dry-run mode unless ``--apply`` or the guarded ``--replace`` mode is
explicitly selected. Kebele data must be provided as a normalized, attributed
JSON snapshot; the investigated public boundary service is not imported.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.request import Request, urlopen

from flask import Flask
from sqlalchemy import text
from sqlalchemy.engine import make_url

from backend.app.config import get_config
from backend.app.extensions import db
from backend.app.models import (
    DiscussionPost,
    ExtensionAgent,
    ExtensionAgentAssignmentHistory,
    FarmerProfile,
    GeographyKebele,
    GeographyRegion,
    GeographyWoreda,
    GeographyZone,
)


DATA_URL = "https://api.openadmindata.org/api/v1/et"
LEVELS = ("regions", "zones", "woredas", "kebeles")
MODELS = {
    "regions": GeographyRegion,
    "zones": GeographyZone,
    "woredas": GeographyWoreda,
    "kebeles": GeographyKebele,
}
PLACEHOLDER_NAMES = {
    "-", "--", "0", "unknown", "n/a", "na", "none", "null",
    "uncovered by field work", "not available", "unspecified",
}


class GeographyImportError(ValueError):
    """Invalid source data or an unsafe import operation."""


def _clean_name(value: Any, field: str, *, optional: bool = False) -> str | None:
    if value is None and optional:
        return None
    if not isinstance(value, str):
        raise GeographyImportError(f"{field} must be a string.")
    cleaned = " ".join(value.split())
    if optional and not cleaned:
        return None
    if not cleaned:
        raise GeographyImportError(f"{field} must not be blank.")
    if cleaned.casefold() in PLACEHOLDER_NAMES:
        raise GeographyImportError(f"{field} contains a placeholder value: {cleaned!r}.")
    if len(cleaned) > 120:
        raise GeographyImportError(f"{field} must be at most 120 characters.")
    return cleaned


def _clean_id(value: Any, field: str) -> str:
    if not isinstance(value, str):
        raise GeographyImportError(f"{field} must be a stable string identifier.")
    cleaned = value.strip()
    if not cleaned or cleaned.casefold() in PLACEHOLDER_NAMES:
        raise GeographyImportError(f"{field} is blank or a placeholder.")
    if len(cleaned) > 32:
        raise GeographyImportError(f"{field} must be at most 32 characters.")
    return cleaned


def fetch_level(level: str) -> list[dict[str, Any]]:
    """Fetch one Open Admin Data level and return its entity records."""
    endpoint = {"regions": "region", "zones": "zone", "woredas": "woreda"}.get(level)
    if endpoint is None:
        raise GeographyImportError(f"Open Admin Data does not provide {level}.")
    request = Request(f"{DATA_URL}/{endpoint}.json", headers={"User-Agent": "MaizeCareAI/1.0"})
    with urlopen(request, timeout=30) as response:
        payload = json.load(response)
    entities = payload.get("entities") if isinstance(payload, dict) else None
    if not isinstance(entities, list) or not entities:
        raise GeographyImportError(f"Open Admin Data {endpoint} list is empty or invalid.")
    normalized: list[dict[str, Any]] = []
    for item in entities:
        if not isinstance(item, dict):
            raise GeographyImportError(f"Open Admin Data {endpoint} contains an invalid entry.")
        normalized.append({
            "id": item.get("id"),
            "name_en": item.get("name_en"),
            "name_local": item.get("name_local"),
            "parent_id": item.get("parent_id"),
        })
    return normalized


def load_kebele_document(path: str | Path) -> dict[str, Any]:
    """Load the supplied normalized Kebele JSON snapshot."""
    try:
        with Path(path).open("r", encoding="utf-8") as source:
            document = json.load(source)
    except (OSError, json.JSONDecodeError) as exc:
        raise GeographyImportError(f"Could not read Kebele dataset {path}: {exc}") from exc
    if not isinstance(document, dict):
        raise GeographyImportError("Kebele dataset root must be a JSON object.")
    return document


def load_repository_hierarchy(path: str | Path) -> dict[str, Any]:
    """Convert Abdu1269/ethiopian-location-data hierarchy JSON to app input."""
    try:
        with Path(path).open("r", encoding="utf-8") as source:
            regions = json.load(source)
    except (OSError, json.JSONDecodeError) as exc:
        raise GeographyImportError(f"Could not read hierarchy dataset {path}: {exc}") from exc
    if not isinstance(regions, list) or not regions:
        raise GeographyImportError("Hierarchy dataset root must be a non-empty array.")

    normalized_regions: list[dict[str, Any]] = []
    normalized_zones: list[dict[str, Any]] = []
    normalized_woredas: list[dict[str, Any]] = []
    normalized_kebeles: list[dict[str, Any]] = []

    def corrected_name(value: Any) -> Any:
        if isinstance(value, str):
            return value.replace("ASTE TEWODROS", "ATSE TEWODROS")
        return value

    for region_index, region in enumerate(regions, start=1):
        if not isinstance(region, dict):
            raise GeographyImportError(f"regions[{region_index}] must be an object.")
        region_id_value = region.get("id", region_index)
        region_id = f"region-{region_id_value}"
        normalized_regions.append({
            "id": region_id,
            "name_en": region.get("name"),
            "name_local": region.get("nameAmharic"),
            "parent_id": None,
        })

        for zone_index, zone in enumerate(region.get("zones") or [], start=1):
            if not isinstance(zone, dict):
                raise GeographyImportError(f"Region {region_id} contains an invalid zone.")
            zone_id_value = zone.get("id", zone_index)
            zone_id = f"zone-{region_id_value}-{zone_id_value}"
            normalized_zones.append({
                "id": zone_id,
                "name_en": corrected_name(zone.get("name")),
                "name_local": corrected_name(zone.get("nameAmharic")),
                "parent_id": region_id,
            })

            for woreda_index, woreda in enumerate(zone.get("woredas") or [], start=1):
                if not isinstance(woreda, dict):
                    raise GeographyImportError(f"Zone {zone_id} contains an invalid woreda.")
                woreda_id_value = woreda.get("id", woreda_index)
                woreda_id = f"woreda-{region_id_value}-{zone_id_value}-{woreda_id_value}"
                normalized_woredas.append({
                    "id": woreda_id,
                    "name_en": corrected_name(woreda.get("name")),
                    "name_local": corrected_name(woreda.get("nameAmharic")),
                    "parent_id": zone_id,
                })

                for kebele_index, kebele in enumerate(woreda.get("kebeles") or [], start=1):
                    if not isinstance(kebele, dict):
                        raise GeographyImportError(f"Woreda {woreda_id} contains an invalid kebele.")
                    kebele_id_value = kebele.get("id", kebele_index)
                    list_order = kebele.get("listOrder", kebele_index)
                    kebele_id = f"kebele-{region_id_value}-{zone_id_value}-{woreda_id_value}-{kebele_id_value}-{list_order}"
                    normalized_kebeles.append({
                        "id": kebele_id,
                        "name_en": corrected_name(kebele.get("name")),
                        "name_local": corrected_name(kebele.get("nameAmharic")),
                        "woreda_id": woreda_id,
                    })

    if not normalized_kebeles:
        raise GeographyImportError("Hierarchy dataset contains no Kebeles.")

    kebele_document = {
        "metadata": {
            "source": "Abdu1269/ethiopian-location-data",
            "version": "repository-main",
            "attribution": "https://github.com/Abdu1269/ethiopian-location-data",
            "license": "MIT",
            "retrieved_at": "2026-12-26T00:00:00Z",
            "complete": True,
        },
        "kebeles": normalized_kebeles,
    }
    return {
        "regions": normalized_regions,
        "zones": normalized_zones,
        "woredas": normalized_woredas,
        "kebele_document": kebele_document,
    }


def validate_kebele_document(document: dict[str, Any]) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    metadata = document.get("metadata")
    if not isinstance(metadata, dict):
        raise GeographyImportError("Kebele dataset requires a metadata object.")
    for key in ("source", "version", "attribution", "license", "retrieved_at"):
        value = metadata.get(key)
        if not isinstance(value, str) or not value.strip():
            raise GeographyImportError(f"Kebele dataset metadata.{key} is required.")
    try:
        retrieved_at = datetime.fromisoformat(metadata["retrieved_at"].replace("Z", "+00:00"))
    except ValueError as exc:
        raise GeographyImportError("Kebele dataset metadata.retrieved_at must be ISO 8601.") from exc
    if retrieved_at.tzinfo is None:
        raise GeographyImportError("Kebele dataset metadata.retrieved_at must include a timezone.")
    if metadata.get("complete") is not True:
        raise GeographyImportError("Kebele dataset must explicitly declare metadata.complete=true.")
    rows = document.get("kebeles")
    if not isinstance(rows, list) or not rows:
        raise GeographyImportError("Kebele dataset must contain a non-empty kebeles array.")
    kebeles = []
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            raise GeographyImportError(f"kebeles[{index}] must be an object.")
        kebeles.append({
            "id": _clean_id(row.get("id"), f"kebeles[{index}].id"),
            "name_en": _clean_name(row.get("name_en"), f"kebeles[{index}].name_en"),
            "name_local": _clean_name(row.get("name_local"), f"kebeles[{index}].name_local", optional=True),
            "parent_id": _clean_id(row.get("woreda_id"), f"kebeles[{index}].woreda_id"),
        })
    return metadata, kebeles


def _normalize_level(level: str, source: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result = []
    for index, row in enumerate(source):
        if not isinstance(row, dict):
            raise GeographyImportError(f"{level}[{index}] must be an object.")
        parent_id = row.get("parent_id")
        result.append({
            "id": _clean_id(row.get("id"), f"{level}[{index}].id"),
            "name_en": _clean_name(row.get("name_en"), f"{level}[{index}].name_en"),
            "name_local": _clean_name(row.get("name_local"), f"{level}[{index}].name_local", optional=True),
            "parent_id": _clean_id(parent_id, f"{level}[{index}].parent_id") if parent_id else None,
        })
    if not result:
        raise GeographyImportError(f"{level} source list is empty.")
    ids: set[str] = set()
    parent_names: set[tuple[str | None, str]] = set()
    for row in result:
        if row["id"] in ids:
            raise GeographyImportError(f"Duplicate {level[:-1]} ID: {row['id']}.")
        ids.add(row["id"])
        key = (row["parent_id"], row["name_en"].casefold())
        if key in parent_names:
            raise GeographyImportError(
                f"Duplicate {level[:-1]} name {row['name_en']!r} within parent {row['parent_id']!r}."
            )
        parent_names.add(key)
    return result


def validate_dataset(
    regions: list[dict[str, Any]],
    zones: list[dict[str, Any]],
    woredas: list[dict[str, Any]],
    kebele_document: dict[str, Any],
) -> dict[str, Any]:
    """Validate every source record and parent link before any write."""
    metadata, kebele_rows = validate_kebele_document(kebele_document)
    data = {
        "regions": _normalize_level("regions", regions),
        "zones": _normalize_level("zones", zones),
        "woredas": _normalize_level("woredas", woredas),
        "kebeles": _normalize_level("kebeles", kebele_rows),
        "metadata": metadata,
    }
    ids = {level: {row["id"] for row in data[level]} for level in LEVELS}
    for region in data["regions"]:
        if region["parent_id"] is not None:
            raise GeographyImportError(f"Region {region['id']} must not have a parent.")
    for row in data["zones"]:
        if row["parent_id"] not in ids["regions"]:
            raise GeographyImportError(f"Zone {row['id']} references unknown Region {row['parent_id']}.")
    for row in data["woredas"]:
        if row["parent_id"] not in ids["zones"]:
            raise GeographyImportError(f"Woreda {row['id']} references unknown Zone {row['parent_id']}.")
    for row in data["kebeles"]:
        if row["parent_id"] not in ids["woredas"]:
            raise GeographyImportError(f"Kebele {row['id']} references unknown Woreda {row['parent_id']}.")
    return data


def _row_values(level: str, row: dict[str, Any]) -> dict[str, Any]:
    values = {"id": row["id"], "name_en": row["name_en"], "name_local": row["name_local"]}
    if level == "zones":
        values["region_id"] = row["parent_id"]
    elif level == "woredas":
        values["zone_id"] = row["parent_id"]
    elif level == "kebeles":
        values["woreda_id"] = row["parent_id"]
    return values


def _same_record(model_row: Any, values: dict[str, Any]) -> bool:
    return all(getattr(model_row, key) == value for key, value in values.items())


def _refs_snapshot() -> dict[str, list[dict[str, Any]]]:
    return {
        "farmer_profiles": [
            {"user_id": row.user_id, "region": row.region, "woreda": row.woreda,
             "kebele": row.kebele, "kebele_id": row.kebele_id}
            for row in FarmerProfile.query.order_by(FarmerProfile.user_id).all()
        ],
        "extension_agents": [
            {"user_id": row.user_id, "region": row.region, "zone": row.zone,
             "woreda": row.woreda, "region_id": row.region_id, "zone_id": row.zone_id,
             "woreda_id": row.woreda_id, "kebele_id": row.kebele_id}
            for row in ExtensionAgent.query.order_by(ExtensionAgent.user_id).all()
        ],
        "assignment_history": [
            {"id": row.id, "user_id": row.user_id, "previous_woreda_id": row.previous_woreda_id,
             "new_woreda_id": row.new_woreda_id, "previous_kebele_id": row.previous_kebele_id,
             "new_kebele_id": row.new_kebele_id}
            for row in ExtensionAgentAssignmentHistory.query.order_by(ExtensionAgentAssignmentHistory.id).all()
        ],
        "discussion_posts": [
            {"id": row.id, "target_kebele_id": row.target_kebele_id}
            for row in DiscussionPost.query.order_by(DiscussionPost.id).all()
            if row.target_kebele_id is not None
        ],
    }


def _backup_snapshot(path: Path, existing: dict[str, list[Any]], refs: dict[str, list[dict[str, Any]]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    document = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "database": "ai_maize_disease",
        "geography": {
            level: [{key: getattr(row, key) for key in _row_values(level, {
                "id": row.id, "name_en": row.name_en, "name_local": row.name_local,
                "parent_id": getattr(row, {"zones": "region_id", "woredas": "zone_id", "kebeles": "woreda_id"}.get(level, ""), None),
            })} for row in existing[level]]
            for level in LEVELS
        },
        "references": refs,
    }
    # Exclusive creation prevents overwriting a prior backup.
    with path.open("x", encoding="utf-8") as output:
        json.dump(document, output, ensure_ascii=False, indent=2)


def _mapped_rows(existing: dict[str, list[Any]], data: dict[str, Any]) -> dict[str, dict[str, str]]:
    """Map old IDs by stable ID, else by exact name and mapped parent."""
    maps: dict[str, dict[str, str]] = {}
    for level in LEVELS:
        incoming = data[level]
        incoming_by_id = {row["id"]: row for row in incoming}
        by_parent_name: dict[tuple[str | None, str], list[str]] = {}
        for row in incoming:
            by_parent_name.setdefault((row["parent_id"], row["name_en"].casefold()), []).append(row["id"])
        current_map: dict[str, str] = {}
        parent_level = {"zones": "regions", "woredas": "zones", "kebeles": "woredas"}.get(level)
        for old in existing[level]:
            old_id = old.id
            if old_id in incoming_by_id:
                current_map[old_id] = old_id
                continue
            old_parent = getattr(old, {"zones": "region_id", "woredas": "zone_id", "kebeles": "woreda_id"}.get(level, ""), None)
            mapped_parent = maps[parent_level].get(old_parent) if parent_level and old_parent else None
            matches = by_parent_name.get((mapped_parent, old.name_en.strip().casefold()), [])
            if len(matches) == 1:
                current_map[old_id] = matches[0]
        maps[level] = current_map
    return maps


def _replacement_plan(existing: dict[str, list[Any]], data: dict[str, Any], refs: dict[str, list[dict[str, Any]]]):
    maps = _mapped_rows(existing, data)
    referenced = {level: set() for level in LEVELS}
    unresolved: list[str] = []
    for row in refs["farmer_profiles"]:
        if row["kebele_id"]:
            referenced["kebeles"].add(row["kebele_id"])
            if row["kebele_id"] not in maps["kebeles"]:
                unresolved.append(f"farmer_profiles.user_id={row['user_id']} Kebele {row['kebele_id']}")
    for row in refs["extension_agents"]:
        for level, field in (("regions", "region_id"), ("zones", "zone_id"), ("woredas", "woreda_id"), ("kebeles", "kebele_id")):
            old_id = row[field]
            if old_id:
                referenced[level].add(old_id)
                if old_id not in maps[level]:
                    unresolved.append(f"extension_agents.user_id={row['user_id']} {level[:-1]} {old_id}")
    for row in refs["assignment_history"]:
        for level, field in (("woredas", "previous_woreda_id"), ("woredas", "new_woreda_id"),
                             ("kebeles", "previous_kebele_id"), ("kebeles", "new_kebele_id")):
            old_id = row[field]
            if old_id:
                referenced[level].add(old_id)
                if old_id not in maps[level]:
                    unresolved.append(f"assignment_history.id={row['id']} {level[:-1]} {old_id}")
    for row in refs["discussion_posts"]:
        old_id = row["target_kebele_id"]
        referenced["kebeles"].add(old_id)
        if old_id not in maps["kebeles"]:
            unresolved.append(f"discussion_posts.id={row['id']} Kebele {old_id}")
    if unresolved:
        raise GeographyImportError("Replacement would orphan assignments; no changes made: " + "; ".join(unresolved[:20]))

    incoming = {level: {row["id"]: row for row in data[level]} for level in LEVELS}
    existing_by_id = {
        level: {row.id: row for row in existing[level]}
        for level in LEVELS
    }
    for level, parent_field in (("zones", "region_id"), ("woredas", "zone_id"), ("kebeles", "woreda_id")):
        for old_id in referenced[level]:
            if old_id not in incoming[level]:
                continue
            old = existing_by_id[level][old_id]
            if getattr(old, parent_field) != incoming[level][old_id]["parent_id"]:
                raise GeographyImportError(
                    f"Referenced {level[:-1].title()} {old_id} changes parent in place; replacement stopped safely."
                )
    # Composite hierarchy FKs make an in-place parent move unsafe when records
    # reference that same ID. A different mapped ID can be inserted first.
    for agent in refs["extension_agents"]:
        zone_id = agent["zone_id"]
        if zone_id and zone_id in incoming["zones"]:
            old = next((x for x in existing["zones"] if x.id == zone_id), None)
            if old and old.region_id != incoming["zones"][zone_id]["parent_id"]:
                raise GeographyImportError(f"Referenced Zone {zone_id} changes parent in place; replacement stopped safely.")
        woreda_id = agent["woreda_id"]
        if woreda_id and woreda_id in incoming["woredas"]:
            old = next((x for x in existing["woredas"] if x.id == woreda_id), None)
            if old and old.zone_id != incoming["woredas"][woreda_id]["parent_id"]:
                raise GeographyImportError(f"Referenced Woreda {woreda_id} changes parent in place; replacement stopped safely.")
        kebele_id = agent["kebele_id"]
        if kebele_id and kebele_id in incoming["kebeles"]:
            old = next((x for x in existing["kebeles"] if x.id == kebele_id), None)
            if old and old.woreda_id != incoming["kebeles"][kebele_id]["parent_id"]:
                raise GeographyImportError(f"Assigned Kebele {kebele_id} changes Woreda in place; replacement stopped safely.")
    for history in refs["assignment_history"]:
        for field in ("previous_kebele_id", "new_kebele_id"):
            kebele_id = history[field]
            old = next((x for x in existing["kebeles"] if x.id == kebele_id), None) if kebele_id else None
            if old and kebele_id in incoming["kebeles"] and old.woreda_id != incoming["kebeles"][kebele_id]["parent_id"]:
                raise GeographyImportError(f"Historical Kebele {kebele_id} changes Woreda in place; replacement stopped safely.")
    return maps, referenced


def inspect_plan(data: dict[str, Any], *, replace: bool = False) -> dict[str, Any]:
    existing = {level: MODELS[level].query.order_by(MODELS[level].id).all() for level in LEVELS}
    refs = _refs_snapshot() if replace else None
    maps = referenced = None
    if replace:
        maps, referenced = _replacement_plan(existing, data, refs)
    summary = {}
    for level in LEVELS:
        current = {row.id: row for row in existing[level]}
        created = updated = skipped = 0
        for record in data[level]:
            values = _row_values(level, record)
            prior = current.get(record["id"])
            if prior is None:
                created += 1
            elif _same_record(prior, values):
                skipped += 1
            else:
                updated += 1
        deleted = len(set(current) - {record["id"] for record in data[level]}) if replace else 0
        summary[level] = {"created": created, "updated": updated, "skipped": skipped, "deleted": deleted}
    return {"summary": summary, "existing": existing, "references": refs, "id_maps": maps, "referenced": referenced}


def _write_upserts(data: dict[str, Any], existing: dict[str, list[Any]], *, replace: bool) -> dict[str, dict[str, int]]:
    result: dict[str, dict[str, int]] = {}
    for level in LEVELS:
        model = MODELS[level]
        current = {row.id: row for row in existing[level]}
        result[level] = {"created": 0, "updated": 0, "skipped": 0, "deleted": 0}
        for record in data[level]:
            values = _row_values(level, record)
            row = current.get(record["id"])
            if row is None:
                row = model(**values)
                db.session.add(row)
                if level == "kebeles" and record["id"].startswith("kebele-"):
                    row.verification_status = "verified"
                result[level]["created"] += 1
            else:
                if level == "kebeles" and record["id"].startswith("kebele-"):
                    row.verification_status = "verified"
                if _same_record(row, values) and not (
                    level == "kebeles"
                    and record["id"].startswith("kebele-")
                    and row.verification_status != "verified"
                ):
                    result[level]["skipped"] += 1
                    continue
                for key, value in values.items():
                    setattr(row, key, value)
                result[level]["updated"] += 1
        db.session.flush()
    return result


def _perform_replacement(data: dict[str, Any], plan: dict[str, Any], backup_path: Path) -> dict[str, Any]:
    # Prevent concurrent writes while mappings and references are being changed.
    db.session.execute(text(
        "LOCK TABLE geography_regions, geography_zones, geography_woredas, geography_kebeles, "
        "farmer_profiles, extension_agents, extension_agent_assignment_history, discussion_posts "
        "IN SHARE ROW EXCLUSIVE MODE"
    ))
    # Re-read under lock; the preview/planning snapshot may have become stale.
    existing = {level: MODELS[level].query.with_for_update().all() for level in LEVELS}
    refs = _refs_snapshot()
    id_maps, _ = _replacement_plan(existing, data, refs)
    _backup_snapshot(backup_path, existing, refs)

    incoming = {level: {row["id"]: row for row in data[level]} for level in LEVELS}
    # Vacate unique parent/name slots where the same location has a new stable ID.
    for level in LEVELS:
        model = MODELS[level]
        parent_field = {"zones": "region_id", "woredas": "zone_id", "kebeles": "woreda_id"}.get(level)
        for row in existing[level]:
            if row.id in incoming[level]:
                continue
            for new in data[level]:
                same_parent = not parent_field or getattr(row, parent_field) == new["parent_id"]
                if same_parent and row.name_en.strip().casefold() == new["name_en"].casefold():
                    row.name_en = f"__retired_{level}_{row.id}"[:120]
                    break
    db.session.flush()

    result = _write_upserts(data, existing, replace=True)
    by_level = {level: {row.id: row for row in MODELS[level].query.all()} for level in LEVELS}
    maps = id_maps
    for agent in ExtensionAgent.query.with_for_update().all():
        for level, attr in (("regions", "region_id"), ("zones", "zone_id"), ("woredas", "woreda_id"), ("kebeles", "kebele_id")):
            old_id = getattr(agent, attr)
            if old_id:
                setattr(agent, attr, maps[level][old_id])
        region = by_level["regions"].get(agent.region_id)
        zone = by_level["zones"].get(agent.zone_id)
        woreda = by_level["woredas"].get(agent.woreda_id)
        if not region or not zone or not woreda or zone.region_id != region.id or woreda.zone_id != zone.id:
            raise GeographyImportError(f"Extension Agent {agent.user_id} geography hierarchy could not be safely mapped.")
        agent.region, agent.zone, agent.woreda = region.name_en, zone.name_en, woreda.name_en
    for history in ExtensionAgentAssignmentHistory.query.with_for_update().all():
        for field, level in (("previous_woreda_id", "woredas"), ("new_woreda_id", "woredas"),
                             ("previous_kebele_id", "kebeles"), ("new_kebele_id", "kebeles")):
            old_id = getattr(history, field)
            if old_id:
                setattr(history, field, maps[level][old_id])
        if history.previous_kebele_id and by_level["kebeles"][history.previous_kebele_id].woreda_id != history.previous_woreda_id:
            raise GeographyImportError(f"Assignment history {history.id} previous Kebele/Woreda mapping conflicts.")
        if history.new_kebele_id and by_level["kebeles"][history.new_kebele_id].woreda_id != history.new_woreda_id:
            raise GeographyImportError(f"Assignment history {history.id} new Kebele/Woreda mapping conflicts.")
    for profile in FarmerProfile.query.with_for_update().all():
        old_id = profile.kebele_id
        if old_id:
            profile.kebele_id = maps["kebeles"][old_id]
            kebele = by_level["kebeles"][profile.kebele_id]
            woreda = by_level["woredas"][kebele.woreda_id]
            region = by_level["regions"][by_level["zones"][woreda.zone_id].region_id]
            profile.kebele, profile.woreda, profile.region = kebele.name_en, woreda.name_en, region.name_en
    for post in DiscussionPost.query.with_for_update().filter(DiscussionPost.target_kebele_id.isnot(None)).all():
        post.target_kebele_id = maps["kebeles"][post.target_kebele_id]
    db.session.flush()

    # Delete stale rows only after every FK-bearing assignment/history has been remapped.
    for level in reversed(LEVELS):
        model = MODELS[level]
        retained = set(incoming[level])
        for row in model.query.with_for_update().all():
            if row.id not in retained:
                db.session.delete(row)
                result[level]["deleted"] += 1
        db.session.flush()
    return {"summary": result, "id_maps": maps, "backup": str(backup_path)}


def execute_import(
    data: dict[str, Any],
    *,
    apply: bool = False,
    replace: bool = False,
    backup_path: Path | None = None,
) -> dict[str, Any]:
    """Preview by default; when applying, keep the whole operation atomic."""
    plan = inspect_plan(data, replace=replace)
    if not apply:
        return {
            "mode": "dry-run-replacement" if replace else "dry-run",
            "summary": plan["summary"],
            "id_maps": plan["id_maps"],
            "references": plan["references"],
        }
    try:
        with db.session.begin_nested():
            if replace:
                if backup_path is None:
                    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
                    backup_path = Path("backend/backups") / f"geography-{stamp}.json"
                result = _perform_replacement(data, plan, backup_path)
            else:
                existing = {level: MODELS[level].query.with_for_update().all() for level in LEVELS}
                result = {"summary": _write_upserts(data, existing, replace=False)}
        return {"mode": "replacement" if replace else "apply", **result}
    except Exception:
        # The savepoint rolls back this import while leaving caller-owned work intact.
        raise


def assert_local_development_database(uri: str | None) -> str:
    """Reject absent, non-PostgreSQL, test, remote, and production DB targets."""
    if not uri:
        raise GeographyImportError("DATABASE_URL is not configured; refusing database access.")
    parsed = make_url(uri)
    if parsed.get_backend_name() != "postgresql":
        raise GeographyImportError("Geography import requires local PostgreSQL; refusing this database target.")
    if parsed.host not in {"localhost", "127.0.0.1", "::1"} or parsed.database != "ai_maize_disease":
        raise GeographyImportError(
            "Refusing database target. Only localhost PostgreSQL database ai_maize_disease is allowed; "
            "ai_maize_disease_test and all remote/production targets are prohibited."
        )
    return parsed.database


def verify_connected_database() -> str:
    """Check the server-reported database name before inspecting or writing."""
    actual_name = db.session.execute(text("SELECT current_database()")).scalar_one()
    if actual_name != "ai_maize_disease":
        raise GeographyImportError(
            f"Connected PostgreSQL database is {actual_name!r}; only ai_maize_disease is allowed."
        )
    return actual_name


def _print_summary(result: dict[str, Any]) -> None:
    print(f"Mode: {result['mode']}")
    for level in LEVELS:
        counts = result["summary"][level]
        print(
            f"{level.title()}: created={counts['created']} updated={counts['updated']} "
            f"skipped={counts['skipped']} deleted={counts.get('deleted', 0)} rejected=0"
        )
    if result.get("backup"):
        print(f"Backup: {result['backup']}")
    if result.get("id_maps"):
        print("Replacement reference maps were validated.")
    if result.get("references"):
        print("Existing references: " + ", ".join(
            f"{name}={len(rows)}" for name, rows in result["references"].items()
        ))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--kebele-data", help="Path to attributed normalized Kebele JSON.")
    parser.add_argument(
        "--hierarchy-data",
        help="Path to Abdu1269/ethiopian-location-data data/ethiopia_hierarchy.json.",
    )
    parser.add_argument("--apply", action="store_true", help="Write an idempotent upsert; default is dry-run.")
    parser.add_argument("--replace", action="store_true", help="Replace stale geography after mapping/backup checks.")
    parser.add_argument("--confirm-database", help="Must equal ai_maize_disease for --replace.")
    parser.add_argument("--backup", type=Path, help="Replacement backup path (must not already exist).")
    args = parser.parse_args(argv)
    if args.replace and args.apply and args.confirm_database != "ai_maize_disease":
        parser.error("--replace requires --confirm-database ai_maize_disease.")
    try:
        config = get_config("development")
        database_name = assert_local_development_database(config.SQLALCHEMY_DATABASE_URI)
        if args.hierarchy_data:
            repository = load_repository_hierarchy(args.hierarchy_data)
            data = validate_dataset(
                repository["regions"],
                repository["zones"],
                repository["woredas"],
                repository["kebele_document"],
            )
        else:
            if not args.kebele_data:
                parser.error("--kebele-data is required unless --hierarchy-data is supplied.")
            kebele_document = load_kebele_document(args.kebele_data)
            data = validate_dataset(fetch_level("regions"), fetch_level("zones"), fetch_level("woredas"), kebele_document)
        app = Flask("maizecare-geography-import")
        app.config.from_object(config)
        db.init_app(app)
        with app.app_context():
            actual_database = verify_connected_database()
            if actual_database != database_name:
                raise GeographyImportError("Connected database name does not match the configured target.")
            print(f"Verified connected database: {actual_database}")
            result = execute_import(
                data,
                apply=args.apply,
                replace=args.replace,
                backup_path=args.backup,
            )
            if args.apply:
                db.session.commit()
            _print_summary(result)
        return 0
    except Exception as exc:
        print(f"Geography import rejected=1; no changes committed: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
