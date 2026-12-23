#!/usr/bin/env python3
"""Interactive environment setup script for Meridian EMS.

Run this script from the project root (alongside index.html) before starting
the application locally:

    python envsetup.py
    python envsetup.py --defaults

Uses only the Python standard library so it works before installing any
dependencies. Writes .env (and optionally python_ems/.env), generates strong
random session secrets, validates settings, and prepares local storage folders.
"""

from __future__ import annotations

import argparse
import getpass
import os
import re
import secrets
import shutil
import socket
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple
from urllib.parse import urlparse

try:
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
except ImportError:  # Python 3.8 fallback
    ZoneInfo = None  # type: ignore[assignment]
    ZoneInfoNotFoundError = Exception  # type: ignore[assignment,misc]

SECRET_KEYS = {"EMS_SESSION_SECRET", "EMS_SECRET_KEY", "SMTP_PASS"}
COOKIE_SECURE_CHOICES = {"auto", "true", "false"}
ENV_LINE_RE = re.compile(r"^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$")


def parse_env_value(raw: str) -> str:
    value = raw.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
        quote = value[0]
        inner = value[1:-1]
        if quote == '"':
            inner = inner.replace(r"\"", '"').replace(r"\\", "\\")
        return inner
    return value


def format_env_value(value: str) -> str:
    cleaned = value.replace("\r", "").replace("\n", "")
    if cleaned == "":
        return ""
    if re.search(r'[\s#"\'`\\]', cleaned):
        escaped = cleaned.replace("\\", "\\\\").replace('"', '\\"')
        return f'"{escaped}"'
    return cleaned


def load_env_file(path: Path) -> Dict[str, str]:
    values: Dict[str, str] = {}
    if not path.is_file():
        return values
    for line in path.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        match = ENV_LINE_RE.match(line)
        if match:
            values[match.group(1)] = parse_env_value(match.group(2))
    return values


def render_env_from_template(template_path: Path, values: Dict[str, str]) -> str:
    lines: List[str] = []
    seen_keys = set()

    if template_path.is_file():
        for line in template_path.read_text(encoding="utf-8").splitlines():
            match = ENV_LINE_RE.match(line)
            if match:
                key = match.group(1)
                seen_keys.add(key)
                if key in values:
                    lines.append(f"{key}={format_env_value(values[key])}")
                else:
                    lines.append(line)
            else:
                lines.append(line)

    extra_keys = [k for k in values.keys() if k not in seen_keys]
    if extra_keys:
        if lines and lines[-1].strip() != "":
            lines.append("")
        lines.append("# Additional values")
        for key in extra_keys:
            lines.append(f"{key}={format_env_value(values[key])}")

    return "\n".join(lines).rstrip("\n") + "\n"


def chmod_safe(path: Path, mode: int) -> None:
    try:
        os.chmod(path, mode)
    except OSError:
        # Ignore on filesystems that do not support POSIX permissions (e.g. Windows).
        pass


def write_env_file(path: Path, content: str, dry_run: bool = False) -> Optional[Path]:
    backup_path: Optional[Path] = None
    if dry_run:
        return None
    if path.exists():
        backup_path = path.with_suffix(path.suffix + ".bak")
        shutil.copy2(path, backup_path)
        chmod_safe(backup_path, 0o600)
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    tmp_path.write_text(content, encoding="utf-8")
    chmod_safe(tmp_path, 0o600)
    os.replace(tmp_path, path)
    chmod_safe(path, 0o600)
    return backup_path


def detect_lan_ip() -> Optional[str]:
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("10.255.255.255", 1))
        ip = sock.getsockname()[0]
        if ip and not ip.startswith("127."):
            return ip
    except OSError:
        return None
    finally:
        sock.close()
    return None


def validate_port(raw: str, allow_empty: bool = False) -> Tuple[bool, str]:
    val = raw.strip()
    if allow_empty and val == "":
        return True, ""
    if not val.isdigit():
        return False, "Port must be a number between 1 and 65535."
    num = int(val)
    if num < 1 or num > 65535:
        return False, "Port must be between 1 and 65535."
    return True, str(num)


def validate_positive_int(raw: str, minimum: int = 1, label: str = "Value") -> Tuple[bool, str]:
    val = raw.strip()
    if not val.isdigit():
        return False, f"{label} must be an integer >= {minimum}."
    num = int(val)
    if num < minimum:
        return False, f"{label} must be >= {minimum}."
    return True, str(num)


def validate_url(raw: str) -> Tuple[bool, str]:
    val = raw.strip().rstrip("/")
    parsed = urlparse(val)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return False, "URL must start with http:// or https:// and include a host."
    return True, val


def validate_timezone(raw: str) -> Tuple[bool, str]:
    val = raw.strip()
    if not val:
        return False, "Timezone cannot be empty (example: UTC, America/New_York)."
    if ZoneInfo is None:
        return True, val
    try:
        ZoneInfo(val)
        return True, val
    except ZoneInfoNotFoundError:
        return False, f"Unknown IANA timezone '{val}'. Try UTC or e.g. America/Los_Angeles."
    except Exception:
        return True, val


def validate_cookie_secure(raw: str) -> Tuple[bool, str]:
    val = raw.strip().lower()
    if val not in COOKIE_SECURE_CHOICES:
        return False, "Must be one of: auto, true, false."
    return True, val


def prompt_text(label: str, default: str, validator=None, allow_empty: bool = False) -> str:
    while True:
        suffix = f" [{default}]" if default != "" else ""
        answer = input(f"  {label}{suffix}: ").strip()
        candidate = default if answer == "" else answer
        if not allow_empty and candidate == "":
            print("    This value is required.")
            continue
        if validator is not None:
            ok, result = validator(candidate)
            if not ok:
                print(f"    {result}")
                continue
            return result
        return candidate


def prompt_yes_no(label: str, default: bool = True) -> bool:
    hint = "Y/n" if default else "y/N"
    while True:
        answer = input(f"  {label} [{hint}]: ").strip().lower()
        if answer == "":
            return default
        if answer in ("y", "yes"):
            return True
        if answer in ("n", "no"):
            return False
        print("    Please enter y or n.")


def prompt_secret(label: str, existing: str) -> str:
    status = "press Enter to keep current value" if existing else "leave blank to skip"
    entered = getpass.getpass(f"  {label} ({status}): ")
    return existing if entered == "" else entered


def mask_value(key: str, value: str) -> str:
    if value == "":
        return "(empty)"
    if key in SECRET_KEYS:
        return f"*** (set, {len(value)} chars)"
    return value


def ensure_directories(root_dir: Path, values: Dict[str, str], dry_run: bool = False) -> List[Path]:
    data_dir = (root_dir / (values.get("EMS_DATA_DIR") or "./data")).resolve()
    uploads_dir = (root_dir / (values.get("EMS_UPLOADS_DIR") or "./uploads")).resolve()
    backups_dir = (root_dir / (values.get("EMS_BACKUPS_DIR") or "./backups")).resolve()
    logs_dir = (root_dir / (values.get("EMS_LOGS_DIR") or "./logs")).resolve()

    dirs = [
        data_dir,
        data_dir / ".wal",
        data_dir / ".locks",
        uploads_dir,
        uploads_dir / "profile_photos",
        uploads_dir / "certificates",
        backups_dir,
        logs_dir,
        logs_dir / "temp_exports",
    ]
    if not dry_run:
        for d in dirs:
            d.mkdir(parents=True, exist_ok=True)
            chmod_safe(d, 0o700)
    return dirs


def merge_defaults(template_vals: Dict[str, str], existing_vals: Dict[str, str]) -> Dict[str, str]:
    merged = dict(template_vals)
    for k, v in existing_vals.items():
        if v != "" or k not in merged:
            merged[k] = v
    return merged


def configure_root_env(
    root_dir: Path,
    interactive: bool,
    force_secrets: bool,
    dry_run: bool,
) -> Dict[str, str]:
    example_path = root_dir / ".env.example"
    env_path = root_dir / ".env"

    if not example_path.is_file():
        raise FileNotFoundError(f"Missing template file: {example_path}")

    template_vals = load_env_file(example_path)
    existing_vals = load_env_file(env_path)
    values = merge_defaults(template_vals, existing_vals)

    lan_ip = detect_lan_ip()
    default_trusted = values.get("EMS_TRUSTED_HOSTS") or "localhost,127.0.0.1"
    if lan_ip and lan_ip not in [h.strip() for h in default_trusted.split(",")]:
        suggested_trusted = f"{default_trusted},{lan_ip}"
    else:
        suggested_trusted = default_trusted

    if interactive:
        print("\n1. Local Server Configuration")
        values["HOST"] = prompt_text("Bind host (0.0.0.0 for LAN, 127.0.0.1 for this machine only)", values.get("HOST") or "0.0.0.0")
        values["PORT"] = prompt_text("Server port", values.get("PORT") or "3000", validator=validate_port)
        default_url = values.get("APP_BASE_URL") or f"http://localhost:{values['PORT']}"
        if existing_vals.get("APP_BASE_URL", "") == "" and f":{values['PORT']}" not in default_url:
            default_url = f"http://localhost:{values['PORT']}"
        values["APP_BASE_URL"] = prompt_text("Base URL", default_url, validator=validate_url)

        print("\n2. Local Storage Directories")
        values["EMS_DATA_DIR"] = prompt_text("JSON data directory", values.get("EMS_DATA_DIR") or "./data")
        values["EMS_UPLOADS_DIR"] = prompt_text("Uploads directory", values.get("EMS_UPLOADS_DIR") or "./uploads")
        values["EMS_BACKUPS_DIR"] = prompt_text("Backups directory", values.get("EMS_BACKUPS_DIR") or "./backups")
        values["EMS_LOGS_DIR"] = prompt_text("Logs directory", values.get("EMS_LOGS_DIR") or "./logs")

        print("\n3. Security, Sessions & Organization Defaults")
        if force_secrets or not values.get("EMS_SESSION_SECRET"):
            values["EMS_SESSION_SECRET"] = secrets.token_hex(32)
            print("  Generated new 64-character random EMS_SESSION_SECRET.")
        else:
            if prompt_yes_no("Regenerate EMS_SESSION_SECRET (logs out existing sessions)?", default=False):
                values["EMS_SESSION_SECRET"] = secrets.token_hex(32)
                print("  Regenerated EMS_SESSION_SECRET.")

        values["EMS_SESSION_TTL_HOURS"] = prompt_text(
            "Session lifetime (hours)",
            values.get("EMS_SESSION_TTL_HOURS") or "24",
            validator=lambda v: validate_positive_int(v, 1, "Session TTL"),
        )
        values["EMS_SESSION_IDLE_MINUTES"] = prompt_text(
            "Session idle timeout (minutes)",
            values.get("EMS_SESSION_IDLE_MINUTES") or "60",
            validator=lambda v: validate_positive_int(v, 5, "Idle timeout"),
        )
        values["EMS_COOKIE_SECURE"] = prompt_text(
            "Secure cookie mode (auto/true/false)",
            values.get("EMS_COOKIE_SECURE") or "auto",
            validator=validate_cookie_secure,
        )
        values["EMS_TRUSTED_HOSTS"] = prompt_text(
            "Trusted hosts (comma-separated)",
            suggested_trusted,
        )
        values["EMS_BACKUP_RETENTION_COUNT"] = prompt_text(
            "Backup retention count",
            values.get("EMS_BACKUP_RETENTION_COUNT") or "14",
            validator=lambda v: validate_positive_int(v, 1, "Backup retention count"),
        )
        values["EMS_AUTO_BACKUP_INTERVAL_HOURS"] = prompt_text(
            "Auto-backup interval (hours)",
            values.get("EMS_AUTO_BACKUP_INTERVAL_HOURS") or "24",
            validator=lambda v: validate_positive_int(v, 1, "Auto-backup interval"),
        )
        values["EMS_COMPANY_TZ"] = prompt_text(
            "Default company timezone (IANA)",
            values.get("EMS_COMPANY_TZ") or "UTC",
            validator=validate_timezone,
        )

        print("\n4. Optional Local SMTP (for email password resets)")
        configure_smtp = prompt_yes_no("Configure SMTP now?", default=bool(values.get("SMTP_HOST")))
        if configure_smtp:
            values["SMTP_HOST"] = prompt_text("SMTP host", values.get("SMTP_HOST") or "", allow_empty=True)
            values["SMTP_PORT"] = prompt_text(
                "SMTP port",
                values.get("SMTP_PORT") or "587",
                validator=lambda v: validate_port(v, allow_empty=True),
                allow_empty=True,
            )
            values["SMTP_USER"] = prompt_text("SMTP username", values.get("SMTP_USER") or "", allow_empty=True)
            values["SMTP_PASS"] = prompt_secret("SMTP password", values.get("SMTP_PASS") or "")
            values["SMTP_FROM"] = prompt_text("SMTP sender address", values.get("SMTP_FROM") or "", allow_empty=True)
    else:
        values["HOST"] = values.get("HOST") or "0.0.0.0"
        values["PORT"] = values.get("PORT") or "3000"
        values["APP_BASE_URL"] = values.get("APP_BASE_URL") or f"http://localhost:{values['PORT']}"
        values["EMS_DATA_DIR"] = values.get("EMS_DATA_DIR") or "./data"
        values["EMS_UPLOADS_DIR"] = values.get("EMS_UPLOADS_DIR") or "./uploads"
        values["EMS_BACKUPS_DIR"] = values.get("EMS_BACKUPS_DIR") or "./backups"
        values["EMS_LOGS_DIR"] = values.get("EMS_LOGS_DIR") or "./logs"
        values["EMS_SESSION_TTL_HOURS"] = values.get("EMS_SESSION_TTL_HOURS") or "24"
        values["EMS_SESSION_IDLE_MINUTES"] = values.get("EMS_SESSION_IDLE_MINUTES") or "60"
        values["EMS_COOKIE_SECURE"] = values.get("EMS_COOKIE_SECURE") or "auto"
        values["EMS_TRUSTED_HOSTS"] = values.get("EMS_TRUSTED_HOSTS") or "localhost,127.0.0.1"
        values["EMS_BACKUP_RETENTION_COUNT"] = values.get("EMS_BACKUP_RETENTION_COUNT") or "14"
        values["EMS_AUTO_BACKUP_INTERVAL_HOURS"] = values.get("EMS_AUTO_BACKUP_INTERVAL_HOURS") or "24"
        values["EMS_COMPANY_TZ"] = values.get("EMS_COMPANY_TZ") or "UTC"
        if force_secrets or not values.get("EMS_SESSION_SECRET"):
            values["EMS_SESSION_SECRET"] = secrets.token_hex(32)

    rendered = render_env_from_template(example_path, values)
    backup_path = write_env_file(env_path, rendered, dry_run=dry_run)
    ensure_directories(root_dir, values, dry_run=dry_run)

    action = "Would write" if dry_run else "Updated"
    print(f"\n{action} {env_path}")
    if backup_path:
        print(f"Previous file backed up to {backup_path}")
    for key in sorted(values.keys()):
        print(f"  {key}={mask_value(key, values[key])}")

    return values


def configure_python_ems_env(
    root_dir: Path,
    root_values: Dict[str, str],
    interactive: bool,
    force_secrets: bool,
    dry_run: bool,
) -> bool:
    py_dir = root_dir / "python_ems"
    example_path = py_dir / ".env.example"
    env_path = py_dir / ".env"

    if not example_path.is_file():
        return False

    if interactive:
        if not prompt_yes_no("\nAlso generate python_ems/.env for the standalone Python FastAPI package?", default=True):
            return False

    template_vals = load_env_file(example_path)
    existing_vals = load_env_file(env_path)
    values = merge_defaults(template_vals, existing_vals)

    values["EMS_HOST"] = values.get("EMS_HOST") or root_values.get("HOST") or "0.0.0.0"
    values["EMS_PORT"] = values.get("EMS_PORT") or "8000"
    values["EMS_DATA_DIR"] = values.get("EMS_DATA_DIR") or root_values.get("EMS_DATA_DIR") or "./data"
    values["EMS_UPLOADS_DIR"] = values.get("EMS_UPLOADS_DIR") or root_values.get("EMS_UPLOADS_DIR") or "./uploads"
    values["EMS_BACKUPS_DIR"] = values.get("EMS_BACKUPS_DIR") or root_values.get("EMS_BACKUPS_DIR") or "./backups"
    values["EMS_LOGS_DIR"] = values.get("EMS_LOGS_DIR") or root_values.get("EMS_LOGS_DIR") or "./logs"
    values["EMS_TRUSTED_HOSTS"] = root_values.get("EMS_TRUSTED_HOSTS") or values.get("EMS_TRUSTED_HOSTS") or "localhost,127.0.0.1"
    values["EMS_COMPANY_TZ"] = root_values.get("EMS_COMPANY_TZ") or values.get("EMS_COMPANY_TZ") or "UTC"
    values["EMS_BACKUP_RETENTION"] = root_values.get("EMS_BACKUP_RETENTION_COUNT") or values.get("EMS_BACKUP_RETENTION") or "14"
    values["EMS_SESSION_IDLE_MINUTES"] = root_values.get("EMS_SESSION_IDLE_MINUTES") or values.get("EMS_SESSION_IDLE_MINUTES") or "60"

    if force_secrets or not values.get("EMS_SECRET_KEY"):
        values["EMS_SECRET_KEY"] = secrets.token_hex(32)

    rendered = render_env_from_template(example_path, values)
    backup_path = write_env_file(env_path, rendered, dry_run=dry_run)

    action = "Would write" if dry_run else "Updated"
    print(f"\n{action} {env_path}")
    if backup_path:
        print(f"Previous file backed up to {backup_path}")
    for key in sorted(values.keys()):
        print(f"  {key}={mask_value(key, values[key])}")

    return True


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Configure .env files, secrets, and local storage directories for Meridian EMS."
    )
    parser.add_argument(
        "--defaults",
        action="store_true",
        help="Run non-interactively using existing/default values and auto-generated secrets.",
    )
    parser.add_argument(
        "--force-secrets",
        action="store_true",
        help="Regenerate EMS_SESSION_SECRET / EMS_SECRET_KEY even if already set.",
    )
    parser.add_argument(
        "--skip-python-ems",
        action="store_true",
        help="Skip configuring python_ems/.env.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Preview changes without creating or modifying files/directories.",
    )
    parser.add_argument(
        "--root",
        type=Path,
        default=None,
        help="Override project root directory (defaults to the directory containing envsetup.py).",
    )
    return parser.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)
    root_dir = (args.root or Path(__file__).resolve().parent).resolve()

    print("Meridian EMS — Environment Setup")
    print(f"Project root: {root_dir}")
    if args.dry_run:
        print("Mode: dry-run (no files or directories will be modified)")

    try:
        root_values = configure_root_env(
            root_dir=root_dir,
            interactive=not args.defaults,
            force_secrets=args.force_secrets,
            dry_run=args.dry_run,
        )

        configured_py = False
        if not args.skip_python_ems:
            configured_py = configure_python_ems_env(
                root_dir=root_dir,
                root_values=root_values,
                interactive=not args.defaults,
                force_secrets=args.force_secrets,
                dry_run=args.dry_run,
            )
    except FileNotFoundError as exc:
        print(f"\nError: {exc}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("\nSetup cancelled. No further changes were made.")
        return 130

    port = root_values.get("PORT", "3000")
    print("\nSetup complete. Next steps:")
    print("  Web app (Node.js + React):")
    print("    npm install")
    print("    npm run dev")
    print(f"    Open http://localhost:{port} to complete First-Run Administrator Setup.")
    if configured_py:
        py_port = load_env_file(root_dir / "python_ems" / ".env").get("EMS_PORT", "8000")
        print("  Optional standalone Python backend (python_ems/):")
        print("    cd python_ems")
        print("    python -m venv .venv")
        print("    pip install -r requirements.txt")
        print("    python setup_admin.py")
        print(f"    python run.py   (serves on port {py_port})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
