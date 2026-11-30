"""Security controls.

* Local-only by default (127.0.0.1). Binding to any other interface requires a password to be set.
* Host-header allowlist (blocks DNS-rebinding), Origin check + custom header on state-changing requests (CSRF).
* Optional password auth: PBKDF2-SHA256 (600k iterations), hash stored in data/.env; HMAC-signed session cookie.
* Strict security headers / CSP (no inline scripts).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
import time

from fastapi import Request
from fastapi.responses import JSONResponse, RedirectResponse
from starlette.middleware.base import BaseHTTPMiddleware

from . import config

ITER = 600_000
COOKIE = "axiom_session"
SESSION_TTL = 12 * 3600


def hash_password(pw: str) -> str:
    if len(pw) < 12:
        raise ValueError("Password must be at least 12 characters")
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, ITER)
    return f"pbkdf2_sha256${ITER}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(pw: str, stored: str) -> bool:
    try:
        _, it, salt, dk = stored.split("$")
        calc = hashlib.pbkdf2_hmac("sha256", pw.encode(), base64.b64decode(salt), int(it))
        return hmac.compare_digest(calc, base64.b64decode(dk))
    except Exception:
        return False


def make_session() -> str:
    exp = str(int(time.time()) + SESSION_TTL)
    sig = hmac.new(config.session_secret().encode(), exp.encode(), hashlib.sha256).hexdigest()
    return f"{exp}.{sig}"


def valid_session(tok: str | None) -> bool:
    if not tok or "." not in tok:
        return False
    exp, sig = tok.split(".", 1)
    good = hmac.new(config.session_secret().encode(), exp.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(sig, good) and exp.isdigit() and int(exp) > time.time()


def auth_required() -> bool:
    return bool(os.environ.get("AXIOM_PASSWORD_HASH"))


class SecurityMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, allowed_hosts: set[str]):
        super().__init__(app)
        self.allowed_hosts = allowed_hosts

    async def dispatch(self, request: Request, call_next):
        host = (request.headers.get("host") or "").lower()
        if host not in self.allowed_hosts:
            return JSONResponse({"error": "Host not allowed"}, status_code=400)
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            origin = request.headers.get("origin")
            if origin and origin.split("://", 1)[-1].lower() not in self.allowed_hosts:
                return JSONResponse({"error": "Cross-origin request blocked"}, status_code=403)
            if request.headers.get("x-axiom") != "1" and request.url.path != "/login":
                return JSONResponse({"error": "Missing CSRF header"}, status_code=403)
        path = request.url.path
        if auth_required() and path not in ("/login", "/static/app.css", "/favicon.ico") \
                and not valid_session(request.cookies.get(COOKIE)):
            if path.startswith("/api/"):
                return JSONResponse({"error": "Authentication required"}, status_code=401)
            return RedirectResponse("/login")
        resp = await call_next(request)
        resp.headers["Content-Security-Policy"] = ("default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
                                                   "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["X-Frame-Options"] = "DENY"
        resp.headers["Referrer-Policy"] = "no-referrer"
        resp.headers["Cache-Control"] = "no-store"
        return resp
