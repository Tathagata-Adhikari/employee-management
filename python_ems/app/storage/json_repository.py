"""Single reusable JSON repository with atomic writes, WAL transactions, and corruption quarantine."""
from __future__ import annotations

import json
import os
import shutil
import tempfile
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Iterator

from .file_lock import acquire_os_lock

COLLECTIONS: tuple[str, ...] = (
    "users",
    "employee_profiles",
    "departments",
    "roles",
    "permissions",
    "role_permissions",
    "attendance",
    "attendance_sessions",
    "attendance_audit_logs",
    "achievements",
    "employee_achievements",
    "notifications",
    "activity_logs",
    "leave_requests",
    "announcements",
    "company_settings",
    "password_reset_tokens",
    "sessions",
    "schema_version",
)


class StorageCorruptionError(RuntimeError):
    """Raised when a JSON collection is quarantined due to invalid JSON."""


def atomic_write_json(target: Path, payload: Any) -> None:
    target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    serialized = json.dumps(payload, indent=2, ensure_ascii=False)
    # Validate round-trip before replacing disk state
    json.loads(serialized)

    fd, tmp_name = tempfile.mkstemp(prefix=f".{target.stem}.", suffix=".tmp", dir=str(target.parent))
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(serialized)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_path, target)
        try:
            os.chmod(target, 0o600)
        except OSError:
            pass
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


class JsonRepository:
    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir.resolve()
        self.locks_dir = self.data_dir / ".locks"
        self.wal_dir = self.data_dir / ".wal"
        self.quarantined: dict[str, str] = {}

    def _path(self, collection: str) -> Path:
        if collection not in COLLECTIONS:
            raise ValueError(f"Unknown collection: {collection}")
        resolved = (self.data_dir / f"{collection}.json").resolve()
        if self.data_dir not in resolved.parents:
            raise ValueError("Resolved path escapes data directory")
        return resolved

    def _lock_path(self, collection: str) -> Path:
        return self.locks_dir / f"{collection}.lock"

    def initialize(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.locks_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.wal_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.recover_incomplete_transactions()

        for col in COLLECTIONS:
            path = self._path(col)
            if not path.exists():
                default: Any = (
                    {"version": 1, "updated_at": datetime.now(timezone.utc).isoformat(), "history": []}
                    if col == "schema_version"
                    else []
                )
                atomic_write_json(path, default)
                continue
            try:
                parsed = json.loads(path.read_text(encoding="utf-8"))
                expected = dict if col == "schema_version" else list
                if not isinstance(parsed, expected):
                    raise ValueError(f"Expected {expected.__name__} root in {col}.json")
            except Exception as exc:
                quarantine = path.with_suffix(f".json.corrupt.{int(datetime.now(timezone.utc).timestamp())}")
                shutil.copy2(path, quarantine)
                self.quarantined[col] = f"{exc} (preserved at {quarantine.name})"

    def recover_incomplete_transactions(self) -> None:
        for wal_file in sorted(self.wal_dir.glob("*.wal.json")):
            try:
                entry = json.loads(wal_file.read_text(encoding="utf-8"))
                if entry.get("status") == "prepared":
                    for col, snap in entry.get("snapshots", {}).items():
                        atomic_write_json(self._path(col), snap)
                wal_file.unlink(missing_ok=True)
            except Exception:
                continue

    def _assert_healthy(self, collection: str) -> None:
        if collection in self.quarantined:
            raise StorageCorruptionError(f"Collection '{collection}' is quarantined: {self.quarantined[collection]}")

    def read(self, collection: str) -> Any:
        self._assert_healthy(collection)
        with acquire_os_lock(self._lock_path(collection)):
            return json.loads(self._path(collection).read_text(encoding="utf-8"))

    def mutate(self, collection: str, fn: Callable[[Any], tuple[Any, Any]]) -> Any:
        self._assert_healthy(collection)
        with acquire_os_lock(self._lock_path(collection)):
            path = self._path(collection)
            current = json.loads(path.read_text(encoding="utf-8"))
            updated, result = fn(current)
            atomic_write_json(path, updated)
            return result

    @contextmanager
    def transaction(self, collections: list[str]) -> Iterator[dict[str, Any]]:
        unique_sorted = sorted(set(collections))
        for col in unique_sorted:
            self._assert_healthy(col)

        # Nested deterministic OS locks avoid deadlocks
        stack = [acquire_os_lock(self._lock_path(c)) for c in unique_sorted]
        entered = []
        try:
            for ctx in stack:
                ctx.__enter__()
                entered.append(ctx)

            snapshots: dict[str, Any] = {
                col: json.loads(self._path(col).read_text(encoding="utf-8")) for col in unique_sorted
            }
            working: dict[str, Any] = json.loads(json.dumps(snapshots))
            yield working

            wal_path = self.wal_dir / f"{uuid.uuid4()}.wal.json"
            atomic_write_json(
                wal_path,
                {
                    "status": "prepared",
                    "started_at": datetime.now(timezone.utc).isoformat(),
                    "snapshots": snapshots,
                },
            )
            written: list[str] = []
            try:
                for col in unique_sorted:
                    atomic_write_json(self._path(col), working[col])
                    written.append(col)
                wal_path.unlink(missing_ok=True)
            except Exception:
                for col in written:
                    atomic_write_json(self._path(col), snapshots[col])
                wal_path.unlink(missing_ok=True)
                raise
        finally:
            for ctx in reversed(entered):
                ctx.__exit__(None, None, None)
