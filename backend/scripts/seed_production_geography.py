"""Preview or add missing geography rows. Existing rows are never updated or deleted.

Run from the repository root with DATABASE_URL set in the process environment.
The optional Kebele snapshot must have been reviewed by the geography owner.
"""
from __future__ import annotations

import argparse
import os
import sys

from flask import Flask
from sqlalchemy import text
from sqlalchemy.engine import make_url

from backend.app.extensions import db
from backend.scripts import import_geography as source


def load_data(kebele_path=None):
    regions = source.fetch_level("regions")
    zones = source.fetch_level("zones")
    woredas = source.fetch_level("woredas")
    if kebele_path:
        return source.validate_dataset(regions, zones, woredas, source.load_kebele_document(kebele_path))
    data = {level: source._normalize_level(level, rows) for level, rows in
            (("regions", regions), ("zones", zones), ("woredas", woredas))}
    data["kebeles"] = []
    if any(row["parent_id"] for row in data["regions"]):
        raise source.GeographyImportError("Regions must not have parents.")
    for level, parent in (("zones", "regions"), ("woredas", "zones")):
        ids = {row["id"] for row in data[parent]}
        if any(row["parent_id"] not in ids for row in data[level]):
            raise source.GeographyImportError(f"{level} contains an unknown parent.")
    return data


def seed(data, *, apply=False, reviewed_kebeles=False):
    """Insert missing rows atomically. Abort on conflicting IDs or names."""
    summary = {}
    with db.session.begin_nested():
        for level in source.LEVELS:
            model = source.MODELS[level]
            existing = {row.id: row for row in model.query.all()}
            names = {}
            parent_field = {"zones": "region_id", "woredas": "zone_id", "kebeles": "woreda_id"}.get(level)
            for row in existing.values():
                names[(getattr(row, parent_field) if parent_field else None, row.name_en.casefold())] = row.id
            created = skipped = 0
            for record in data[level]:
                values = source._row_values(level, record)
                key = (record["parent_id"], record["name_en"].casefold())
                row = existing.get(record["id"])
                if row is not None:
                    if row.name_en != values["name_en"] or (parent_field and getattr(row, parent_field) != values[parent_field]):
                        raise source.GeographyImportError(f"Conflicting existing {level} ID {record['id']}; review manually.")
                    skipped += 1
                    continue
                if key in names:
                    raise source.GeographyImportError(f"Conflicting existing {level} name {record['name_en']}; review manually.")
                if apply:
                    if level == "kebeles" and reviewed_kebeles:
                        values["verification_status"] = "verified"
                    db.session.add(model(**values))
                names[key] = record["id"]
                created += 1
            if apply:
                db.session.flush()
            summary[level] = {"insert" if not apply else "inserted": created, "unchanged": skipped}
    return summary


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Insert missing rows after preview.")
    parser.add_argument("--confirm-database", help="Exact database name required with --apply.")
    parser.add_argument("--kebele-data", help="Reviewed, attributed Kebele JSON snapshot.")
    args = parser.parse_args(argv)
    uri = os.environ.get("DATABASE_URL")
    if not uri:
        parser.error("DATABASE_URL is required.")
    url = make_url(uri)
    if url.get_backend_name() != "postgresql" or not url.database:
        parser.error("A PostgreSQL database is required.")
    if url.drivername == "postgresql":
        url = url.set(drivername="postgresql+psycopg")
    if args.apply and args.confirm_database != url.database:
        parser.error("--confirm-database must match the configured database name.")
    try:
        data = load_data(args.kebele_data)
        app = Flask(__name__)
        app.config["SQLALCHEMY_DATABASE_URI"] = url
        app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
        db.init_app(app)
        with app.app_context():
            actual = db.session.execute(text("SELECT current_database()")).scalar_one()
            if actual != url.database:
                raise source.GeographyImportError("Connected database differs from configured database.")
            result = seed(data, apply=args.apply, reviewed_kebeles=bool(args.kebele_data))
            if args.apply:
                db.session.commit()
            else:
                db.session.rollback()
            print(f"Database: {actual}; mode: {'apply' if args.apply else 'dry-run'}; {result}")
        return 0
    except Exception as exc:
        # Connection exceptions can contain connection details.
        reason = str(exc) if isinstance(exc, source.GeographyImportError) else type(exc).__name__
        print(f"Geography seed failed: {reason}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
