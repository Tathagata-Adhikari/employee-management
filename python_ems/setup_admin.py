"""Secure first-run CLI script to create the initial administrator account."""
from __future__ import annotations

import getpass
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv

from app.core.security import hash_password, validate_password_strength
from app.storage.json_repository import JsonRepository

load_dotenv()


def main() -> None:
    repo = JsonRepository(Path(os.getenv("EMS_DATA_DIR", "./data")))
    repo.initialize()

    users = repo.read("users")
    if any(u.get("user_type") == "admin" and not u.get("deleted_at") for u in users):
        print("An administrator account already exists. Setup locked.")
        return

    name = input("Administrator full name: ").strip()
    email = input("Administrator email: ").strip().lower()
    password = getpass.getpass("Strong password (10+ chars, upper/lower/digit/symbol): ")
    ok, msg = validate_password_strength(password)
    if not ok:
        raise SystemExit(f"Password rejected: {msg}")

    now = datetime.now(timezone.utc).isoformat()
    with repo.transaction(["users", "employee_profiles"]) as tx:
        uid = str(uuid.uuid4())
        pid = str(uuid.uuid4())
        tx["users"].append(
            {
                "id": uid,
                "email": email,
                "password_hash": hash_password(password),
                "user_type": "admin",
                "role_id": "role-super-admin",
                "employee_id": pid,
                "status": "active",
                "created_at": now,
                "updated_at": now,
                "deleted_at": None,
            }
        )
        tx["employee_profiles"].append(
            {
                "id": pid,
                "user_id": uid,
                "employee_code": "ADM-0001",
                "full_name": name,
                "email": email,
                "designation": "System Administrator",
                "date_of_joining": now[:10],
                "created_at": now,
                "updated_at": now,
                "deleted_at": None,
            }
        )
    print(f"Administrator {email} created successfully.")


if __name__ == "__main__":
    main()
