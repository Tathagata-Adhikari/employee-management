"""Launch the local LAN Meridian EMS Python server (single worker by default for JSON safety)."""
from __future__ import annotations

import os
import uvicorn
from dotenv import load_dotenv

load_dotenv()

if __name__ == "__main__":
    host = os.getenv("EMS_HOST", "0.0.0.0")
    port = int(os.getenv("EMS_PORT", "8000"))
    uvicorn.run("app.main:app", host=host, port=port, workers=1)
