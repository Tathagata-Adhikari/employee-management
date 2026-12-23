# Meridian EMS — Local / Offline Setup Guide

**Meridian EMS** is a local-only Employee Management System with separate **Admin** and **Employee** dashboards. All records, attendance sessions, uploads, logs, and checksum-verified backups stay on your machine inside local folders (`data/`, `uploads/`, `backups/`, `logs/`). Fonts and charts (`Chart.js`) are bundled locally so the app works offline on a home PC or private office LAN once dependencies are installed.

## Prerequisites

- **Node.js 20+ (LTS recommended)** with `npm` (check with `node -v` and `npm -v`)
- **Python 3.8+** (standard library only) to run `envsetup.py`
- **Optional:** Python 3.12+ if you also want to run the standalone FastAPI backend in `python_ems/`

---

## Quick Start (Download & Run Locally)

### 1. Run `envsetup.py` first

From the project root folder (the folder containing `index.html` and `envsetup.py`):

```bash
# Interactive setup (recommended)
python envsetup.py

# Or accept safe defaults and auto-generate secrets
python envsetup.py --defaults
```

*(On macOS/Linux, use `python3` if `python` is not linked.)*

This script:
- Creates/updates `.env` (and optionally `python_ems/.env`)
- Generates a strong 64-character random `EMS_SESSION_SECRET` without printing it
- Validates port, URL, and timezone values
- Creates `data/`, `uploads/`, `backups/`, and `logs/` folders
- Backs up any previous `.env` to `.env.bak`

### 2. Install Node.js dependencies

```bash
npm install
```

*(Requires internet once to download packages into `node_modules/`. After that, the app runs completely offline.)*

> **If you hit a peer dependency error (`ERESOLVE`)** from a cached or older lockfile:
> `package.json` has been updated to use `"esbuild": "^0.28.0"` so it matches both `vite@8` and `tsx`. If npm still reports a stale conflict, delete `node_modules` and `package-lock.json`, then run `npm install` again (or `npm install --legacy-peer-deps` as a last resort).

### 3. Start the server

**Development mode:**
```bash
npm run dev
```

**Production build (faster, recommended for daily local use):**
```bash
npm run build
```

Then start the built app:
- **macOS / Linux:**
  ```bash
  NODE_ENV=production npm start
  ```
- **Windows (PowerShell):**
  ```powershell
  $env:NODE_ENV="production"
  npm start
  ```
- **Windows (Command Prompt):**
  ```cmd
  set NODE_ENV=production && npm start
  ```

### 4. Complete First-Run Administrator Setup

Open **`http://localhost:3000`** in your browser (or the port you picked in `envsetup.py`).

1. Enter your organization name, timezone, administrator name, email, and a strong password.
2. Optionally check the box to load sample departments, employees, attendance history, and achievements (with a sample employee password you choose).
3. Submit to lock setup permanently and enter the Admin Dashboard.

---

## Accessing from Your Local Network (LAN)

When `HOST=0.0.0.0` in `.env`, the server prints your LAN address on startup (for example, `http://192.168.1.50:3000`).

- Add your LAN IP to `EMS_TRUSTED_HOSTS` in `.env` (for example, `localhost,127.0.0.1,192.168.1.50`).
- Only allow inbound access on port `3000` (or your custom port) from your private network in your OS firewall.

---

## Local Data & Backups

All runtime files live in folders ignored by Git:

| Folder | Contents |
| --- | --- |
| `./data/` | JSON collections, `.wal/` write-ahead journal, `.locks/` lock files |
| `./uploads/` | Profile photos and achievement certificates |
| `./backups/` | SHA-256 checksum-verified JSON + uploads snapshots |
| `./logs/` | Runtime logs and temporary export files |

To reset the app to a completely blank first-run state, stop the server and delete `./data/`, `./uploads/`, `./backups/`, and `./logs/`.

---

## Optional: Standalone Python FastAPI Backend (`python_ems/`)

The main preview app runs on Node.js/Express + React. If you prefer the standalone Python 3.12+ / FastAPI / Argon2id server package included in `python_ems/`, follow `python_ems/README.md`:

```bash
cd python_ems
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS / Linux:      source .venv/bin/activate
pip install -r requirements.txt
python setup_admin.py
python run.py
```

If you answered `y` in `envsetup.py`, `python_ems/.env` is already configured with a generated `EMS_SECRET_KEY`.

---

## Troubleshooting

- **`esbuild` peer dependency conflict during `npm install`**: Fixed in `package.json` (`"esbuild": "^0.28.0"`). Delete `node_modules` and `package-lock.json` if retrying in an older folder, then run `npm install`.
- **Port 3000 already in use**: Re-run `python envsetup.py` and choose another port (e.g., `3001` or `4000`), then restart.
- **`Cannot set property fetch of #<Window> which has only a getter`**: This comes from a third-party browser extension trying to override `window.fetch`, not from Meridian EMS. Test in an Incognito window or disable the extension for `localhost`.
- **Offline check**: After `npm install` finishes once, no internet connection is required—UI fonts (`@fontsource`) and charts (`Chart.js`) are served locally.
