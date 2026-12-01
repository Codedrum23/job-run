"""CLI: python -m axiom [serve|scan|rescore|backup|restore ZIP|set-password|import-cv FILE]"""
from __future__ import annotations

import argparse
import getpass
import logging
import os
import sys
import threading
import webbrowser


def main(argv=None):
    p = argparse.ArgumentParser(prog="axiom", description="Axiom Careers — personal recruitment intelligence terminal")
    sub = p.add_subparsers(dest="cmd")
    s = sub.add_parser("serve", help="Run the dashboard (default)")
    s.add_argument("--host", default=os.environ.get("AXIOM_HOST", "127.0.0.1"))
    s.add_argument("--port", type=int, default=int(os.environ.get("AXIOM_PORT", 8765)))
    s.add_argument("--no-browser", action="store_true")
    s.add_argument("--no-scheduler", action="store_true")
    st = sub.add_parser("stop", help="Stop a running Axiom server")
    st.add_argument("--port", type=int, default=int(os.environ.get("AXIOM_PORT", 8765)))
    rs = sub.add_parser("restart", help="Stop any running Axiom server and start the current version")
    rs.add_argument("--port", type=int, default=int(os.environ.get("AXIOM_PORT", 8765)))
    rs.add_argument("--no-browser", action="store_true")
    sub.add_parser("scan", help="Run a full market scan now (headless)")
    sub.add_parser("rescore", help="Re-score all vacancies against the current profile")
    sub.add_parser("backup", help="Create a backup zip in data/backups")
    r = sub.add_parser("restore", help="Restore from a backup zip (stop the server first)")
    r.add_argument("zip")
    sub.add_parser("set-password", help="Enable login (required for non-localhost access)")
    i = sub.add_parser("import-cv", help="Import a CV file (PDF/DOCX)")
    i.add_argument("file")
    a = p.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    from . import config
    config.ensure_dirs()
    config.load_env()

    cmd = a.cmd or "serve"
    if cmd in ("stop", "restart"):
        stopped = stop_server(a.port)
        print(f"Stopped Axiom (pid {stopped})." if stopped else "No running Axiom server found.")
        if cmd == "stop":
            return
        import time
        time.sleep(1.0)
        cmd = "serve"
        a.host = os.environ.get("AXIOM_HOST", "127.0.0.1")
        a.no_scheduler = False
    if cmd == "serve":
        host = getattr(a, "host", "127.0.0.1")
        port = getattr(a, "port", 8765)
        if host not in ("127.0.0.1", "localhost", "::1") and not os.environ.get("AXIOM_PASSWORD_HASH"):
            sys.exit("Refusing to bind to a non-local interface without a password. Run: python -m axiom set-password")
        import uvicorn
        from .scanner import Scheduler
        from .web import create_app
        if port_in_use(host, port):
            running = running_version(port)
            from . import __version__
            if running == __version__:
                sys.exit(f"Axiom {running} is already running → http://127.0.0.1:{port}/  (stop it with ./run.sh stop)")
            sys.exit(f"Port {port} is busy — an older Axiom ({running or 'unknown version'}) is still running, "
                     f"so this update would not take effect.\nRun:  ./run.sh restart")
        app = create_app(host, port)
        pid_file().write_text(str(os.getpid()))
        if not getattr(a, "no_scheduler", False):
            Scheduler().start()
        url = f"http://{'127.0.0.1' if host in ('0.0.0.0', '::') else host}:{port}/"
        print(f"\n  AXIOM CAREERS  →  {url}\n")
        if not getattr(a, "no_browser", False):
            threading.Timer(1.2, lambda: webbrowser.open(url)).start()
        uvicorn.run(app, host=host, port=port, log_level="warning", proxy_headers=False, server_header=False)
    elif cmd in ("scan", "rescore", "import-cv"):
        from . import applications, db, registry, scanner, cv
        from .web import _defaults
        db.get(); registry.seed(); _defaults(); scanner.ensure_current_scoring()
        if cmd == "scan":
            print(scanner.run_scan("cli"))
        elif cmd == "rescore":
            print({"rescored": scanner.rescore_all()})
        else:
            with open(a.file, "rb") as f:
                print(cv.store_cv(os.path.basename(a.file), f.read()))
            applications.seed_qa()
            print({"rescored": scanner.rescore_all()})
    elif cmd == "backup":
        from . import backup
        print(backup.create_backup())
    elif cmd == "restore":
        from . import backup
        backup.restore_backup(a.zip)
        print("Restored.")
    elif cmd == "set-password":
        from . import security
        pw = getpass.getpass("New password (min 12 chars): ")
        if pw != getpass.getpass("Repeat: "):
            sys.exit("Passwords do not match")
        config.set_env_value("AXIOM_PASSWORD_HASH", security.hash_password(pw))
        config.session_secret()
        print("Password set. Login is now required.")


def pid_file():
    from . import config
    return config.DATA_DIR / "axiom.pid"


def port_in_use(host: str, port: int) -> bool:
    import socket
    with socket.socket() as s_:
        s_.settimeout(0.5)
        return s_.connect_ex(("127.0.0.1" if host in ("0.0.0.0", "::") else host, port)) == 0


def running_version(port: int) -> str | None:
    import json
    import urllib.request
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{port}/api/version", headers={"Host": f"127.0.0.1:{port}"})
        with urllib.request.urlopen(req, timeout=2) as r:
            return json.loads(r.read()).get("version")
    except Exception:
        return None


def stop_server(port: int) -> int | None:
    """Stop the Axiom server: pid file first, then whatever listens on the port (lsof, macOS/Linux)."""
    import signal
    import subprocess
    import time
    pids = []
    pf = pid_file()
    if pf.exists():
        try:
            pids.append(int(pf.read_text().strip()))
        except ValueError:
            pass
    try:
        out = subprocess.run(["lsof", "-ti", f"tcp:{port}", "-sTCP:LISTEN"], capture_output=True, text=True, timeout=5).stdout
        pids += [int(x) for x in out.split() if x.isdigit()]
    except (OSError, subprocess.SubprocessError):
        pass
    stopped = None
    for pid in dict.fromkeys(pids):
        if pid == os.getpid():
            continue
        try:
            os.kill(pid, signal.SIGTERM)
            stopped = pid
        except ProcessLookupError:
            continue
    for _ in range(20):
        if not port_in_use("127.0.0.1", port):
            break
        time.sleep(0.25)
    pf.unlink(missing_ok=True)
    return stopped


if __name__ == "__main__":
    main()
