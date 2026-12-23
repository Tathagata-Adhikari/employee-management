"""Standalone FastAPI entry point for local LAN deployment."""
from __future__ import annotations

import os
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr

from .core.security import generate_token, hash_password, hash_token, verify_password
from .storage.json_repository import JsonRepository

DATA_DIR = Path(os.getenv("EMS_DATA_DIR", "./data"))
repo = JsonRepository(DATA_DIR)

app = FastAPI(title="Meridian EMS (Local Python + JSON)", docs_url="/api/docs")


@app.on_event("startup")
def on_startup() -> None:
    repo.initialize()


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


def require_session(request: Request) -> dict[str, Any]:
    token = request.cookies.get("ems_sid")
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required")
    th = hash_token(token)
    sessions = repo.read("sessions")
    session = next((s for s in sessions if s.get("token_hash") == th and not s.get("revoked_at")), None)
    if not session:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    if datetime.fromisoformat(session["expires_at"]) <= datetime.now(timezone.utc):
        raise HTTPException(status_code=401, detail="Session expired")
    users = repo.read("users")
    user = next((u for u in users if u["id"] == session["user_id"] and u["status"] == "active"), None)
    if not user:
        raise HTTPException(status_code=401, detail="Account inactive")
    return {"user": user, "session": session}


@app.get("/api/health")
def health_check() -> dict[str, Any]:
    return {
        "status": "degraded" if repo.quarantined else "ok",
        "quarantined": repo.quarantined,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.post("/api/auth/login")
def login(payload: LoginRequest, response: Response) -> dict[str, Any]:
    users = repo.read("users")
    user = next((u for u in users if u["email"].lower() == payload.email.lower() and not u.get("deleted_at")), None)
    if not user or user["status"] != "active" or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    raw_token = generate_token(32)
    csrf_token = generate_token(24)
    now = datetime.now(timezone.utc)
    session = {
        "id": str(uuid.uuid4()),
        "user_id": user["id"],
        "token_hash": hash_token(raw_token),
        "csrf_token": csrf_token,
        "expires_at": (now + timedelta(hours=24)).isoformat(),
        "last_active_at": now.isoformat(),
        "revoked_at": None,
        "created_at": now.isoformat(),
        "updated_at": now.isoformat(),
    }
    repo.mutate("sessions", lambda items: (items + [session], None))
    response.set_cookie(
        "ems_sid",
        raw_token,
        httponly=True,
        samesite="lax",
        secure=os.getenv("EMS_HTTPS", "false").lower() == "true",
        max_age=86400,
    )
    return {"csrf_token": csrf_token, "user_type": user["user_type"], "email": user["email"]}


@app.get("/api/employees")
def list_employees(ctx: dict[str, Any] = Depends(require_session)) -> dict[str, Any]:
    if ctx["user"]["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Administrator access required")
    profiles = [p for p in repo.read("employee_profiles") if not p.get("deleted_at")]
    return {"items": profiles, "total": len(profiles)}
