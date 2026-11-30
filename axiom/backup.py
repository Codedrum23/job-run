"""Backup / restore: consistent SQLite snapshot (online backup API) + uploads + exports -> zip."""
from __future__ import annotations

import shutil
import sqlite3
import zipfile
from datetime import datetime
from pathlib import Path

from . import config, db


def create_backup() -> Path:
    config.ensure_dirs()
    ts = datetime.now().strftime("%Y%m%d-%H%M%S")
    tmp = config.BACKUP_DIR / f".snap-{ts}.db"
    src = db.get()
    dst = sqlite3.connect(tmp)
    with db._lock:
        src.backup(dst)
    dst.close()
    out = config.BACKUP_DIR / f"axiom-backup-{ts}.zip"
    n = 1
    while out.exists():
        out = config.BACKUP_DIR / f"axiom-backup-{ts}-{n}.zip"; n += 1
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(tmp, "axiom.db")
        for d in (config.UPLOAD_DIR, config.EXPORT_DIR):
            for f in d.rglob("*"):
                if f.is_file():
                    z.write(f, f"{d.name}/{f.relative_to(d)}")
    tmp.unlink()
    out.chmod(0o600)
    db.audit("backup.create", out.name, actor="system")
    return out


def restore_backup(zip_path: Path) -> None:
    """Restores into the data dir. Archive is validated and staged first; current state is backed up. Stop the server first."""
    import tempfile
    zip_path = Path(zip_path).resolve()
    stage = Path(tempfile.mkdtemp(prefix="axiom-restore-", dir=config.DATA_DIR))
    try:
        with zipfile.ZipFile(zip_path) as z:
            names = z.namelist()
            if "axiom.db" not in names:
                raise ValueError("Not an Axiom backup (axiom.db missing)")
            for n in names:  # zip-slip guard
                if n.startswith("/") or ".." in Path(n).parts:
                    raise ValueError(f"Unsafe path in archive: {n}")
            z.extractall(stage)
        chk = sqlite3.connect(stage / "axiom.db")
        if chk.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValueError("Backup database failed integrity check")
        chk.close()
        if config.DB_PATH.exists():
            create_backup()
        db.reset_connection()
        for f in (config.DB_PATH, Path(str(config.DB_PATH) + "-wal"), Path(str(config.DB_PATH) + "-shm")):
            if f.exists():
                f.unlink()
        for d in (config.UPLOAD_DIR, config.EXPORT_DIR):
            if d.exists():
                shutil.rmtree(d)
        shutil.move(str(stage / "axiom.db"), config.DB_PATH)
        for d in (config.UPLOAD_DIR, config.EXPORT_DIR):
            if (stage / d.name).exists():
                shutil.move(str(stage / d.name), d)
        config.ensure_dirs()
    finally:
        shutil.rmtree(stage, ignore_errors=True)
    db.reset_connection()
    db.get()
