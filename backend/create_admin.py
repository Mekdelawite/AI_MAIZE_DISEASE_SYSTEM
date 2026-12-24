"""Safely create the first administrator using the configured Flask database."""

from __future__ import annotations

import getpass
import sys

from backend.app.main import app
from backend.app.extensions import db
from backend.app.models.user import User
from backend.app.services.auth_service import AuthService, AuthServiceError


def create_first_admin(phone_number: str, full_name: str, password: str) -> User:
    """Create exactly one initial admin; callers must supply a validated password."""
    phone = AuthService.normalize_phone(phone_number)
    name = AuthService.validate_full_name(full_name)
    AuthService.validate_password(password)
    try:
        # Serialize competing bootstrap invocations on PostgreSQL. The unique
        # phone constraint remains the final duplicate-account guard.
        if db.engine.dialect.name == "postgresql":
            db.session.execute(db.text("SELECT pg_advisory_xact_lock(1312902465)"))
        if User.query.filter_by(role="admin").first() is not None:
            raise RuntimeError("An administrator already exists; bootstrap refused.")
        if User.query.filter_by(phone_number=phone).first() is not None:
            raise RuntimeError("A user with that phone number already exists.")
        user = User(phone_number=phone, full_name=name, role="admin", is_active=True)
        user.set_password(password)
        db.session.add(user)
        db.session.commit()
        return user
    except Exception:
        db.session.rollback()
        raise


def main() -> int:
    print("Create the first MaizeCare administrator")
    phone = input("Admin phone number (+251...): ").strip()
    name = input("Admin full name: ").strip()
    password = getpass.getpass("Admin password (hidden): ")
    confirm = getpass.getpass("Confirm password (hidden): ")
    if password != confirm:
        print("ERROR: Passwords do not match.", file=sys.stderr)
        return 1
    try:
        with app.app_context():
            user = create_first_admin(phone, name, password)
    except (RuntimeError, AuthServiceError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    except Exception:
        # Never print database exception details, which can contain connection data.
        print("ERROR: Admin creation failed. Check database availability and schema.", file=sys.stderr)
        return 1
    print(f"Administrator created (ID {user.id}, phone {user.phone_number}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
