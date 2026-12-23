# Meridian EMS — Standalone Local Python + JSON Package

This directory provides the standalone Python 3.12+ / FastAPI / Uvicorn / Argon2id reference server using the same local JSON repository design, atomic writes, OS-level file locking, WAL rollback recovery, and corruption quarantine.

## Installation

```bash
cd python_ems
python -m venv .venv
# Linux/macOS: source .venv/bin/activate
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env
python setup_admin.py
python run.py
```

## Single-Worker Default & JSON Limitations

`run.py` launches Uvicorn with `workers=1` by default. OS-level file locks (`fcntl` on Linux/macOS, `msvcrt` on Windows) protect concurrent operations across processes, and write-ahead journals recover interrupted multi-file transactions on startup. JSON storage is designed for small-to-medium internal LAN teams with modest concurrent write throughput; monitor file growth in `./data/` and keep automated backups active.

## LAN Access & Firewall Notes

- Bind `EMS_HOST=0.0.0.0` only on a trusted internal network.
- Allow inbound TCP traffic for `EMS_PORT` (default `8000`) exclusively from your private LAN subnet (e.g., Windows Firewall Private profile rule, or `sudo ufw allow from 192.168.1.0/24 to any port 8000 proto tcp`).
- Enable HTTPS with a local CA certificate whenever credentials traverse shared Wi-Fi or untrusted network segments.
