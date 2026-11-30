"""SQLite persistence. All queries are parameterised; never interpolate user/external data into SQL."""
from __future__ import annotations

import json
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone

from . import config

_lock = threading.RLock()

SCHEMA = """
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS candidate_profile (id INTEGER PRIMARY KEY CHECK (id=1), data TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cv_documents (
  id INTEGER PRIMARY KEY, filename TEXT NOT NULL, stored_name TEXT NOT NULL, sha256 TEXT NOT NULL,
  mime TEXT NOT NULL, size INTEGER NOT NULL, text TEXT, uploaded_at TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0, label TEXT);
CREATE TABLE IF NOT EXISTS qa_profile (
  key TEXT PRIMARY KEY, question TEXT NOT NULL, answer TEXT, status TEXT NOT NULL DEFAULT 'needs_confirmation',
  sensitive INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY, key TEXT UNIQUE NOT NULL, name TEXT NOT NULL, employer TEXT, category TEXT,
  kind TEXT NOT NULL, config TEXT NOT NULL DEFAULT '{}', careers_url TEXT, enabled INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'never_scanned', last_scan_at TEXT, last_success_at TEXT, last_error TEXT,
  scans_total INTEGER NOT NULL DEFAULT 0, scans_ok INTEGER NOT NULL DEFAULT 0,
  jobs_last INTEGER NOT NULL DEFAULT 0, london_last INTEGER NOT NULL DEFAULT 0,
  access_note TEXT, manual_checked_at TEXT);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, fingerprint TEXT UNIQUE NOT NULL, employer TEXT NOT NULL, employer_norm TEXT NOT NULL,
  title TEXT NOT NULL, location TEXT, seniority TEXT, division TEXT, asset_class TEXT, description TEXT,
  qualifications TEXT, experience_req TEXT, salary TEXT, posted_at TEXT, first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL, last_verified_at TEXT, deadline TEXT, apply_url TEXT, primary_source TEXT,
  apply_is_direct INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', content_hash TEXT,
  score INTEGER, score_label TEXT, score_detail TEXT, recommended_action TEXT, adjacent INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL, dismissed INTEGER NOT NULL DEFAULT 0, ai_analysis TEXT);
CREATE INDEX IF NOT EXISTS ix_jobs_status ON jobs(status);
CREATE INDEX IF NOT EXISTS ix_jobs_score ON jobs(score);
CREATE INDEX IF NOT EXISTS ix_jobs_emp ON jobs(employer_norm);
CREATE TABLE IF NOT EXISTS job_sources (
  id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, source_key TEXT NOT NULL,
  external_id TEXT NOT NULL, url TEXT, first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL,
  UNIQUE(source_key, external_id));
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY, job_id INTEGER UNIQUE NOT NULL REFERENCES jobs(id), stage TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '', package TEXT, package_hash TEXT, approved_hash TEXT, approved_at TEXT,
  submitted_at TEXT, submission_method TEXT, submission_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS app_events (
  id INTEGER PRIMARY KEY, application_id INTEGER NOT NULL, ts TEXT NOT NULL, event TEXT NOT NULL, detail TEXT);
CREATE TABLE IF NOT EXISTS scan_runs (
  id INTEGER PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT, trigger TEXT NOT NULL, status TEXT NOT NULL,
  sources_ok INTEGER DEFAULT 0, sources_failed INTEGER DEFAULT 0, new_jobs INTEGER DEFAULT 0,
  updated_jobs INTEGER DEFAULT 0, closed_jobs INTEGER DEFAULT 0, summary TEXT);
CREATE TABLE IF NOT EXISTS source_scans (
  id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL, source_key TEXT NOT NULL, started_at TEXT NOT NULL,
  finished_at TEXT, ok INTEGER NOT NULL DEFAULT 0, fetched INTEGER DEFAULT 0, kept INTEGER DEFAULT 0,
  new_jobs INTEGER DEFAULT 0, error TEXT);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT, ip TEXT);
"""


def now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(config.DB_PATH, timeout=30, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


_conn: sqlite3.Connection | None = None


def get() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        config.ensure_dirs()
        _conn = connect()
        _conn.executescript(SCHEMA)
        _migrate(_conn)
        try:
            import os
            os.chmod(config.DB_PATH, 0o600)
        except OSError:
            pass
    return _conn


def _migrate(c: sqlite3.Connection) -> None:
    cols = {r[1] for r in c.execute("PRAGMA table_info(jobs)")}
    if "ai_analysis" not in cols:
        c.execute("ALTER TABLE jobs ADD COLUMN ai_analysis TEXT")
    c.commit()


def reset_connection() -> None:
    global _conn
    if _conn is not None:
        _conn.close()
    _conn = None


@contextmanager
def tx():
    with _lock:
        c = get()
        try:
            yield c
            c.commit()
        except Exception:
            c.rollback()
            raise


def q(sql: str, params: tuple | dict = ()) -> list[dict]:
    with _lock:
        return [dict(r) for r in get().execute(sql, params).fetchall()]


def q1(sql: str, params: tuple | dict = ()) -> dict | None:
    with _lock:
        r = get().execute(sql, params).fetchone()
        return dict(r) if r else None


def get_setting(key: str, default=None):
    r = q1("SELECT value FROM settings WHERE key=?", (key,))
    return json.loads(r["value"]) if r else default


def set_setting(key: str, value) -> None:
    with tx() as c:
        c.execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                  (key, json.dumps(value)))


def audit(action: str, detail: str = "", actor: str = "user", ip: str | None = None) -> None:
    with tx() as c:
        c.execute("INSERT INTO audit_log(ts,actor,action,detail,ip) VALUES(?,?,?,?,?)",
                  (now(), actor, action, detail[:2000], ip))
