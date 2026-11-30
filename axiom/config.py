"""Runtime configuration. All paths are local; secrets come from data/.env or the environment."""
from __future__ import annotations

import os
import secrets
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("AXIOM_DATA_DIR", ROOT / "data")).resolve()
UPLOAD_DIR = DATA_DIR / "uploads"
EXPORT_DIR = DATA_DIR / "exports"
BACKUP_DIR = DATA_DIR / "backups"
DB_PATH = DATA_DIR / "axiom.db"
ENV_PATH = DATA_DIR / ".env"
STATIC_DIR = Path(__file__).resolve().parent / "static"

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
HTTP_TIMEOUT = 25
USER_AGENT = "AxiomCareers/1.0 (personal job-search tool; low-volume)"


def ensure_dirs() -> None:
    for d in (DATA_DIR, UPLOAD_DIR, EXPORT_DIR, BACKUP_DIR):
        d.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(d, 0o700)
        except OSError:
            pass


def load_env() -> None:
    """Load KEY=VALUE pairs from data/.env without overriding real env vars."""
    if not ENV_PATH.exists():
        return
    for line in ENV_PATH.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def set_env_value(key: str, value: str) -> None:
    """Persist a secret to data/.env (0600)."""
    ensure_dirs()
    lines = ENV_PATH.read_text().splitlines() if ENV_PATH.exists() else []
    lines = [ln for ln in lines if not ln.startswith(f"{key}=")]
    if value:
        lines.append(f"{key}={value}")
    ENV_PATH.write_text("\n".join(lines) + "\n")
    os.chmod(ENV_PATH, 0o600)
    if value:
        os.environ[key] = value
    else:
        os.environ.pop(key, None)


def session_secret() -> str:
    s = os.environ.get("AXIOM_SESSION_SECRET")
    if not s:
        s = secrets.token_hex(32)
        set_env_value("AXIOM_SESSION_SECRET", s)
    return s


def secret_status() -> dict:
    return {
        "anthropic": bool(os.environ.get("ANTHROPIC_API_KEY")),
        "reed": bool(os.environ.get("REED_API_KEY")),
        "adzuna": bool(os.environ.get("ADZUNA_APP_ID") and os.environ.get("ADZUNA_APP_KEY")),
        "password": bool(os.environ.get("AXIOM_PASSWORD_HASH")),
    }
