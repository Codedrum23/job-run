"""FastAPI application: JSON API + static single-page terminal UI."""

import json
import logging
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from . import ai, applications, backup, config, cv, db, matching, registry, scanner, security
from .sources import ADAPTERS

log = logging.getLogger("axiom")


def create_app(host: str = "127.0.0.1", port: int = 8765) -> FastAPI:
    config.ensure_dirs()
    config.load_env()
    config.session_secret()
    db.get()
    registry.seed()
    applications.seed_qa()
    _defaults()
    scanner.ensure_current_scoring()

    app = FastAPI(title="Axiom Careers", docs_url=None, redoc_url=None, openapi_url=None)
    allowed = {f"127.0.0.1:{port}", f"localhost:{port}", f"{host}:{port}"}
    extra = os.environ.get("AXIOM_ALLOWED_HOSTS", "")
    allowed |= {h.strip().lower() for h in extra.split(",") if h.strip()}
    app.add_middleware(security.SecurityMiddleware, allowed_hosts=allowed)
    app.mount("/static", StaticFiles(directory=config.STATIC_DIR), name="static")

    @app.exception_handler(ValueError)
    async def _ve(_, exc: ValueError):
        return JSONResponse({"error": str(exc)}, status_code=400)

    # ------------------------------------------------------------------ pages / auth
    @app.get("/", response_class=HTMLResponse)
    def index():
        return FileResponse(config.STATIC_DIR / "index.html")

    @app.get("/login", response_class=HTMLResponse)
    def login_page():
        return HTMLResponse(LOGIN_HTML)

    @app.post("/login")
    def login(request: Request, password: str = Form(...)):
        stored = os.environ.get("AXIOM_PASSWORD_HASH", "")
        if stored and security.verify_password(password, stored):
            db.audit("auth.login", "ok", ip=request.client.host if request.client else None)
            r = RedirectResponse("/", status_code=303)
            r.set_cookie(security.COOKIE, security.make_session(), httponly=True, samesite="strict",
                         secure=os.environ.get("AXIOM_SECURE_COOKIE") == "1", max_age=security.SESSION_TTL)
            return r
        db.audit("auth.login", "failed", ip=request.client.host if request.client else None)
        return HTMLResponse(LOGIN_HTML.replace("<!--err-->", "<p class=err>Invalid password</p>"), status_code=401)

    @app.post("/api/logout")
    def logout():
        r = JSONResponse({"ok": True})
        r.delete_cookie(security.COOKIE)
        return r

    # ------------------------------------------------------------------ overview
    @app.get("/api/version")
    def version():
        from . import __version__
        return {"version": __version__, "scoring": matching.SCORING_VERSION}

    @app.get("/api/overview")
    def overview():
        today = datetime.now(timezone.utc).date().isoformat()
        th = matching.thresholds()
        one = lambda sql, p=(): (db.q1(sql, p) or {}).get("n", 0)  # noqa: E731
        last = db.q1("SELECT * FROM scan_runs WHERE status!='running' ORDER BY id DESC LIMIT 1")
        last_ok = db.q1("SELECT finished_at FROM scan_runs WHERE status IN ('ok','partial') ORDER BY id DESC LIMIT 1")
        cand = db.q("SELECT id,employer,title,score,score_label,recommended_action,first_seen_at,posted_at,"
                    "json_extract(score_detail,'$.side') side, json_extract(score_detail,'$.function') function FROM jobs "
                    "WHERE status='active' AND dismissed=0 AND recommended_action!='Current employer' AND score>=?", (th["stretch"],))
        if db.get_setting("function_focus", "front_office") == "front_office":
            cand = [j for j in cand if j["function"] in ("front", "front_adjacent")]
        window = int(db.get_setting("max_posting_age_days", 14) or 0)
        baseline = (db.q1("SELECT min(first_seen_at) b FROM jobs") or {}).get("b")
        cand = [j for j in cand if matching.within_window(j["posted_at"], j["first_seen_at"], window, baseline)]
        in_window = sum(1 for r in db.q("SELECT posted_at, first_seen_at FROM jobs WHERE status='active' AND dismissed=0")
                        if matching.within_window(r["posted_at"], r["first_seen_at"], window, baseline))
        for j in cand:
            j["age_days"] = matching.age_days(j["posted_at"])
            j["priority"] = matching.priority(j["score"], j["posted_at"])
        top = sorted(cand, key=lambda j: (-j["priority"], -j["score"]))[:12]
        fresh_all = [j for j in cand if j["age_days"] is not None and j["age_days"] <= 7]
        fresh = sorted(fresh_all, key=lambda j: -j["score"])[:10]
        return {
            "new_today": one("SELECT count(*) n FROM jobs WHERE first_seen_at>=? AND status='active' AND dismissed=0", (today,)),
            "new_today_relevant": one("SELECT count(*) n FROM jobs WHERE first_seen_at>=? AND status='active' AND score>=? AND dismissed=0", (today, th["stretch"])),
            "high_alignment": sum(1 for j in cand if j["score"] >= th["strong"]),
            "credible": sum(1 for j in cand if j["score"] >= th["credible"]),
            "active": one("SELECT count(*) n FROM jobs WHERE status='active'"),
            "awaiting_approval": one("SELECT count(*) n FROM applications WHERE stage='awaiting_approval'"),
            "approved": one("SELECT count(*) n FROM applications WHERE stage='approved'"),
            "submitted": one("SELECT count(*) n FROM applications WHERE stage='submitted'"),
            "interviews": one("SELECT count(*) n FROM applications WHERE stage='interview'"),
            "offers": one("SELECT count(*) n FROM applications WHERE stage='offer'"),
            "sources_ok": one("SELECT count(*) n FROM sources WHERE kind!='manual' AND enabled=1 AND status='ok'"),
            "sources_failed": one("SELECT count(*) n FROM sources WHERE kind!='manual' AND enabled=1 AND status='error'"),
            "sources_unconfigured": one("SELECT count(*) n FROM sources WHERE enabled=1 AND status='not_configured'"),
            "sources_manual": one("SELECT count(*) n FROM sources WHERE kind='manual' AND enabled=1"),
            "last_scan": last, "last_success": last_ok["finished_at"] if last_ok else None,
            "last_summary": json.loads(last["summary"]) if last and last["summary"] else None,
            "scan_state": scanner.state(), "has_cv": bool(cv.primary_cv()), "thresholds": th,
            "ai_enabled": ai.enabled(), "schedule": {"enabled": db.get_setting("schedule_enabled", True),
                                                     "times": db.get_setting("scan_times", [])},
            "top": top, "fresh": fresh, "posted_7d": len(fresh_all), "max_age": window, "in_window": in_window,
            "baseline": baseline,
        }

    # ------------------------------------------------------------------ jobs
    @app.get("/api/jobs")
    def jobs(status: str = "active", include_dismissed: bool = False):
        if status not in ("active", "closed", "stale", "all"):
            raise HTTPException(400, "bad status")
        sql = ("SELECT j.id,j.employer,j.employer_norm,j.title,j.location,j.division,j.seniority,j.asset_class,j.salary,j.posted_at,"
               "j.first_seen_at,j.last_seen_at,j.status,j.score,j.score_label,j.recommended_action,j.adjacent,j.apply_url,"
               "j.apply_is_direct,j.dismissed,j.primary_source,a.stage, a.id app_id, j.score_detail, "
               "(SELECT count(*) FROM job_sources s WHERE s.job_id=j.id) n_sources "
               "FROM jobs j LEFT JOIN applications a ON a.job_id=j.id WHERE 1=1")
        p: list = []
        if status != "all":
            sql += " AND j.status=?"; p.append(status)
        if not include_dismissed:
            sql += " AND j.dismissed=0"
        sql += " ORDER BY j.score DESC, j.first_seen_at DESC LIMIT 5000"
        rows = db.q(sql, tuple(p))
        for r in rows:
            d = json.loads(r.pop("score_detail") or "{}")
            r["function"] = d.get("function", "unclear")
            r["side"] = d.get("side", "Other")
            r["domain"] = d.get("primary_domain")
            r["too_senior"] = bool(d.get("too_senior"))
        return rows

    @app.get("/api/jobs/{job_id}")
    def job(job_id: int):
        j = db.q1("SELECT * FROM jobs WHERE id=?", (job_id,))
        if not j:
            raise HTTPException(404)
        j["score_detail"] = json.loads(j["score_detail"] or "{}")
        j["ai_analysis"] = json.loads(j["ai_analysis"]) if j.get("ai_analysis") else None
        j["sources"] = db.q("SELECT js.source_key, js.url, js.first_seen_at, js.last_seen_at, s.name, s.kind "
                            "FROM job_sources js LEFT JOIN sources s ON s.key=js.source_key WHERE job_id=?", (job_id,))
        j["application"] = db.q1("SELECT id,stage,notes,approved_at,submitted_at FROM applications WHERE job_id=?", (job_id,))
        return j

    @app.post("/api/jobs/{job_id}/shortlist")
    def shortlist(job_id: int):
        a = applications.ensure(job_id, "shortlisted")
        if a["stage"] == "discovered":
            a = applications.set_stage(a["id"], "shortlisted")
        return a

    @app.post("/api/jobs/{job_id}/dismiss")
    def dismiss(job_id: int, undo: bool = False):
        with db.tx() as c:
            c.execute("UPDATE jobs SET dismissed=? WHERE id=?", (0 if undo else 1, job_id))
        return {"ok": True}

    @app.post("/api/jobs/{job_id}/ai")
    def ai_analyse(job_id: int):
        try:
            return ai.analyse_job(job_id)
        except ai.AIUnavailable as e:
            raise HTTPException(400, str(e))

    # ------------------------------------------------------------------ scans
    class ScanReq(BaseModel):
        sources: list[str] | None = Field(default=None, max_length=500)

    @app.post("/api/scan")
    def scan(req: ScanReq):
        db.audit("scan.request", json.dumps(req.sources or "all"))
        return scanner.run_scan_async("manual", req.sources)

    @app.get("/api/scan/state")
    def scan_state():
        return scanner.state()

    @app.get("/api/scans")
    def scans():
        return db.q("SELECT * FROM scan_runs ORDER BY id DESC LIMIT 30")

    @app.post("/api/rescore")
    def rescore():
        return {"rescored": scanner.rescore_all()}

    # ------------------------------------------------------------------ applications
    @app.get("/api/applications")
    def apps():
        return db.q("SELECT a.id,a.job_id,a.stage,a.notes,a.package_hash,a.approved_hash,a.approved_at,a.submitted_at,"
                    "a.submission_method,a.updated_at,a.created_at,j.employer,j.title,j.score,j.score_label,j.apply_url,j.status job_status "
                    "FROM applications a JOIN jobs j ON j.id=a.job_id ORDER BY a.updated_at DESC")

    @app.get("/api/applications/{app_id}")
    def app_detail(app_id: int):
        a = db.q1("SELECT a.*, j.employer, j.title, j.apply_url, j.location FROM applications a JOIN jobs j ON j.id=a.job_id WHERE a.id=?", (app_id,))
        if not a:
            raise HTTPException(404)
        a["package"] = json.loads(a["package"]) if a["package"] else None
        a["events"] = db.q("SELECT ts,event,detail FROM app_events WHERE application_id=? ORDER BY id DESC", (app_id,))
        a["approval_current"] = bool(a["approved_hash"] and a["approved_hash"] == a["package_hash"])
        return a

    class StageReq(BaseModel):
        stage: str = Field(max_length=30)
        note: str = Field(default="", max_length=2000)

    @app.post("/api/applications/{app_id}/stage")
    def stage(app_id: int, req: StageReq):
        return applications.set_stage(app_id, req.stage, req.note)

    class NoteReq(BaseModel):
        note: str = Field(min_length=1, max_length=4000)

    @app.post("/api/applications/{app_id}/note")
    def note(app_id: int, req: NoteReq):
        applications.add_note(app_id, req.note)
        return {"ok": True}

    @app.post("/api/applications/{app_id}/prepare")
    def prepare(app_id: int):
        return applications.generate_package(app_id)

    class PkgReq(BaseModel):
        package: dict

        @field_validator("package")
        @classmethod
        def size(cls, v):
            if len(json.dumps(v)) > 200_000:
                raise ValueError("Package too large")
            return v

    @app.put("/api/applications/{app_id}/package")
    def put_pkg(app_id: int, req: PkgReq):
        return applications.update_package(app_id, req.package)

    class ApproveReq(BaseModel):
        package_hash: str = Field(pattern=r"^[0-9a-f]{64}$")

    @app.post("/api/applications/{app_id}/approve")
    def approve(app_id: int, req: ApproveReq):
        return applications.approve(app_id, req.package_hash)

    class SubmittedReq(BaseModel):
        method: Literal["manual_portal", "manual_email", "recruiter", "other"] = "manual_portal"
        confirmation: str = Field(min_length=3, max_length=1000)

    @app.post("/api/applications/{app_id}/submitted")
    def submitted(app_id: int, req: SubmittedReq):
        return applications.confirm_submitted(app_id, req.method, req.confirmation)

    @app.post("/api/applications/{app_id}/export")
    def export(app_id: int):
        return applications.export_package(app_id)

    @app.get("/api/applications/{app_id}/export/{fname}")
    def export_file(app_id: int, fname: str):
        if not re.fullmatch(r"[A-Za-z0-9_.\-]+\.(docx|md|txt)", fname):
            raise HTTPException(400)
        p = (config.EXPORT_DIR / f"app-{app_id}" / fname).resolve()
        if not str(p).startswith(str(config.EXPORT_DIR.resolve())) or not p.exists():
            raise HTTPException(404)
        return FileResponse(p, filename=fname)

    # ------------------------------------------------------------------ sources
    @app.get("/api/sources")
    def sources():
        rows = db.q("SELECT * FROM sources ORDER BY kind='manual', status, name")
        for r in rows:
            r["config"] = json.loads(r["config"] or "{}")
            r["success_rate"] = round(100 * r["scans_ok"] / r["scans_total"]) if r["scans_total"] else None
        return rows

    @app.get("/api/sources/{key}/history")
    def source_history(key: str):
        return db.q("SELECT * FROM source_scans WHERE source_key=? ORDER BY id DESC LIMIT 20", (key,))

    class SourceReq(BaseModel):
        employer: str = Field(min_length=1, max_length=120)
        kind: Literal["greenhouse", "lever", "ashby", "smartrecruiters", "workday", "manual"]
        category: str = Field(default="other", max_length=40)
        token: str = Field(default="", max_length=120, pattern=r"^[A-Za-z0-9_.\-]*$")
        host: str = Field(default="", max_length=120, pattern=r"^([a-z0-9\-]+\.)*myworkdayjobs\.com$|^$")
        tenant: str = Field(default="", max_length=80, pattern=r"^[A-Za-z0-9_\-]*$")
        site: str = Field(default="", max_length=80, pattern=r"^[A-Za-z0-9_\-]*$")
        careers_url: str = Field(default="", max_length=500)

    @app.post("/api/sources")
    def add_source(req: SourceReq):
        if req.careers_url and not re.match(r"^https?://", req.careers_url):
            raise HTTPException(400, "careers_url must be http(s)")
        if req.kind == "workday":
            if not (req.host and req.tenant and req.site):
                raise HTTPException(400, "Workday needs host, tenant and site")
            cfg = {"host": req.host, "tenant": req.tenant, "site": req.site}
            key = f"workday:{req.tenant}:{req.site}"
        elif req.kind == "manual":
            if not req.careers_url:
                raise HTTPException(400, "Manual source needs a careers URL")
            cfg, key = {}, f"manual:{registry._slug(req.employer)}"
        else:
            if not req.token:
                raise HTTPException(400, "Board token required")
            cfg, key = {"token": req.token}, f"{req.kind}:{req.token}"
        with db.tx() as c:
            c.execute("INSERT INTO sources(key,name,employer,category,kind,config,careers_url,access_note,status) VALUES(?,?,?,?,?,?,?,?,?)",
                      (key, f"{req.employer} ({req.kind.title()})", req.employer, req.category, req.kind, json.dumps(cfg),
                       req.careers_url or None, "Added by user", "manual_only" if req.kind == "manual" else "never_scanned"))
        db.audit("source.add", key)
        return {"key": key}

    class SourcePatch(BaseModel):
        enabled: bool

    @app.patch("/api/sources/{key}")
    def patch_source(key: str, req: SourcePatch):
        with db.tx() as c:
            c.execute("UPDATE sources SET enabled=? WHERE key=?", (1 if req.enabled else 0, key))
        db.audit("source.toggle", f"{key} enabled={req.enabled}")
        return {"ok": True}

    @app.post("/api/sources/{key}/checked")
    def manual_checked(key: str):
        with db.tx() as c:
            c.execute("UPDATE sources SET manual_checked_at=? WHERE key=? AND kind='manual'", (db.now(), key))
        return {"ok": True}

    # ------------------------------------------------------------------ profile / CV
    @app.get("/api/profile")
    def profile():
        return {"profile": cv.get_profile(),
                "cvs": db.q("SELECT id,filename,sha256,size,uploaded_at,is_primary,label FROM cv_documents ORDER BY id DESC")}

    class ProfilePatch(BaseModel):
        field: Literal["career_objectives", "geography", "target_levels", "work_authorisation", "notice_period",
                       "salary_expectation", "excluded_employers", "user_notes"]
        value: str | list[str] | None = None

        @field_validator("value")
        @classmethod
        def lim(cls, v):
            if v is not None and len(json.dumps(v)) > 5000:
                raise ValueError("too long")
            return v

    @app.put("/api/profile")
    def put_profile(req: ProfilePatch):
        p = cv.get_profile()
        if not p:
            raise HTTPException(400, "Upload a CV first")
        p[req.field] = {"value": req.value, "provenance": "verified", "confirmed_at": db.now()}
        cv.save_profile(p)
        db.audit("profile.update", req.field)
        if req.field in ("excluded_employers", "work_authorisation"):
            scanner.rescore_all()
        return p

    @app.post("/api/cv")
    async def upload_cv(file: UploadFile = File(...), label: str = Form("Original CV")):
        data = await file.read(config.MAX_UPLOAD_BYTES + 1)
        try:
            rec = cv.store_cv(file.filename or "cv", data, label=label[:80])
        except cv.UploadError as e:
            raise HTTPException(400, str(e))
        applications.seed_qa()
        n = scanner.rescore_all()
        return {"cv": rec, "rescored": n}

    @app.get("/api/cv/{cv_id}/download")
    def cv_download(cv_id: int):
        r = db.q1("SELECT * FROM cv_documents WHERE id=?", (cv_id,))
        if not r:
            raise HTTPException(404)
        db.audit("cv.download", str(cv_id))
        return FileResponse(config.UPLOAD_DIR / r["stored_name"], filename=r["filename"], media_type=r["mime"])

    @app.post("/api/cv/{cv_id}/primary")
    def cv_primary(cv_id: int):
        with db.tx() as c:
            c.execute("UPDATE cv_documents SET is_primary=CASE WHEN id=? THEN 1 ELSE 0 END", (cv_id,))
        cv.rebuild_profile_from_cv(cv_id)
        scanner.rescore_all()
        return {"ok": True}

    # ------------------------------------------------------------------ Q&A profile
    @app.get("/api/qa")
    def qa():
        return db.q("SELECT * FROM qa_profile ORDER BY sensitive, rowid")

    class QAReq(BaseModel):
        answer: str = Field(default="", max_length=3000)

    @app.put("/api/qa/{key}")
    def put_qa(key: str, req: QAReq):
        r = db.q1("SELECT sensitive FROM qa_profile WHERE key=?", (key,))
        if not r:
            raise HTTPException(404)
        status = ("sensitive" if r["sensitive"] else "needs_confirmation") if not req.answer.strip() else "verified"
        with db.tx() as c:
            c.execute("UPDATE qa_profile SET answer=?, status=?, updated_at=? WHERE key=?",
                      (req.answer.strip() or None, status, db.now(), key))
        db.audit("qa.update", key)
        return {"ok": True}

    # ------------------------------------------------------------------ settings / secrets
    @app.get("/api/settings")
    def settings():
        return {"thresholds": matching.thresholds(), "scan_times": db.get_setting("scan_times"),
                "schedule_enabled": db.get_setting("schedule_enabled"), "locations": db.get_setting("locations"),
                "include_uk_remote": db.get_setting("include_uk_remote"), "stale_days": db.get_setting("stale_days"),
                "discovery_queries": db.get_setting("discovery_queries"), "secrets": config.secret_status(),
                "function_focus": db.get_setting("function_focus", "front_office"),
                "max_posting_age_days": db.get_setting("max_posting_age_days", 14),
                "adapters": sorted(ADAPTERS)}

    class SettingsReq(BaseModel):
        thresholds: dict[str, int] | None = None
        scan_times: list[str] | None = Field(default=None, max_length=12)
        schedule_enabled: bool | None = None
        locations: list[str] | None = Field(default=None, max_length=20)
        include_uk_remote: bool | None = None
        stale_days: int | None = Field(default=None, ge=1, le=90)
        discovery_queries: list[str] | None = Field(default=None, max_length=80)
        function_focus: Literal["front_office", "any"] | None = None
        max_posting_age_days: int | None = Field(default=None, ge=0, le=3650)

    @app.put("/api/settings")
    def put_settings(req: SettingsReq):
        if req.thresholds is not None:
            t = {**matching.DEFAULT_THRESHOLDS, **{k: v for k, v in req.thresholds.items() if k in matching.DEFAULT_THRESHOLDS}}
            if not (100 >= t["exceptional"] > t["strong"] > t["credible"] > t["stretch"] >= 0):
                raise HTTPException(400, "Thresholds must be strictly descending within 0–100")
            db.set_setting("thresholds", t)
            scanner.rescore_all()
        if req.scan_times is not None:
            if not all(re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", t) for t in req.scan_times):
                raise HTTPException(400, "Times must be HH:MM")
            db.set_setting("scan_times", sorted(set(req.scan_times)))
        for k in ("schedule_enabled", "include_uk_remote", "stale_days"):
            if getattr(req, k) is not None:
                db.set_setting(k, getattr(req, k))
        if req.max_posting_age_days is not None:
            db.set_setting("max_posting_age_days", req.max_posting_age_days)
        if req.function_focus is not None:
            db.set_setting("function_focus", req.function_focus)
            scanner.rescore_all()
        if req.locations is not None:
            db.set_setting("locations", [l.strip().lower()[:60] for l in req.locations if l.strip()])
        if req.discovery_queries is not None:
            db.set_setting("discovery_queries", [q.strip()[:80] for q in req.discovery_queries if q.strip()])
        db.audit("settings.update", req.model_dump_json(exclude_none=True)[:1000])
        return settings()

    class SecretReq(BaseModel):
        name: Literal["ANTHROPIC_API_KEY", "REED_API_KEY", "ADZUNA_APP_ID", "ADZUNA_APP_KEY", "AXIOM_AI_MODEL"]
        value: str = Field(default="", max_length=300, pattern=r"^[A-Za-z0-9_\-.]*$")

    @app.put("/api/secrets")
    def put_secret(req: SecretReq):
        config.set_env_value(req.name, req.value)
        db.audit("secret.set", f"{req.name} {'set' if req.value else 'cleared'}")
        return config.secret_status()

    # ------------------------------------------------------------------ backup / audit
    @app.post("/api/backup")
    def make_backup():
        p = backup.create_backup()
        return {"name": p.name, "size": p.stat().st_size}

    @app.get("/api/backups")
    def list_backups():
        return [{"name": p.name, "size": p.stat().st_size} for p in sorted(config.BACKUP_DIR.glob("axiom-backup-*.zip"), reverse=True)]

    @app.get("/api/backup/{name}")
    def get_backup(name: str):
        if not re.fullmatch(r"axiom-backup-\d{8}-\d{6}(-\d+)?\.zip", name):
            raise HTTPException(400)
        p = config.BACKUP_DIR / name
        if not p.exists():
            raise HTTPException(404)
        return FileResponse(p, filename=name)

    @app.get("/api/audit")
    def audit_log():
        return db.q("SELECT * FROM audit_log ORDER BY id DESC LIMIT 300")

    # ------------------------------------------------------------------ analytics (read-only aggregates)
    def _window():
        window = int(db.get_setting("max_posting_age_days", 14) or 0)
        baseline = (db.q1("SELECT min(first_seen_at) b FROM jobs") or {}).get("b")
        return window, baseline

    @app.get("/api/analytics")
    def analytics():
        from collections import Counter
        window, baseline = _window()
        th = matching.thresholds()
        rows = db.q("SELECT id,employer,title,score,posted_at,first_seen_at,primary_source,dismissed,score_detail "
                    "FROM jobs WHERE status='active'")
        for r in rows:
            d = json.loads(r.pop("score_detail") or "{}")
            r["domain"] = d.get("primary_domain") or "Unclassified"
            r["function"] = d.get("function", "unclear")
            r["side"] = d.get("side", "Other")
            r["in_window"] = matching.within_window(r["posted_at"], r["first_seen_at"], window, baseline)
            r["age"] = matching.age_days(r["posted_at"])
        live = [r for r in rows if r["in_window"] and not r["dismissed"]]
        fo = db.get_setting("function_focus", "front_office") == "front_office"
        relevant = [r for r in live if (r["score"] or 0) >= th["stretch"] and (not fo or r["function"] in ("front", "front_adjacent"))]
        today = datetime.now(timezone.utc).date().isoformat()

        def top_counts(items, key, n=10):
            return [{"label": k, "n": v} for k, v in Counter(key(r) for r in items).most_common(n)]

        def bucket(a):
            if a is None:
                return "Undated"
            return "0–1d" if a <= 1 else "2–7d" if a <= 7 else "8–14d" if a <= 14 else "15–30d" if a <= 30 else "31–90d" if a <= 90 else "90d+"

        age_order = ["0–1d", "2–7d", "8–14d", "15–30d", "31–90d", "90d+", "Undated"]
        age_c = Counter(bucket(r["age"]) for r in rows)
        hist = Counter(min(9, (r["score"] or 0) // 10) for r in live)
        apps = db.q("SELECT a.id,a.stage,a.submitted_at,a.updated_at,a.approved_at,j.employer,j.title,j.id job_id FROM applications a JOIN jobs j ON j.id=a.job_id")
        stage_c = Counter(a["stage"] for a in apps)
        submitted_ever = sum(1 for a in apps if a["submitted_at"])
        interviewed = {r["application_id"] for r in db.q("SELECT DISTINCT application_id FROM app_events WHERE event='stage' AND detail LIKE '%→ interview%'")}
        interviewed |= {a["id"] for a in apps if a["stage"] in ("interview", "offer")}
        cutoff = (datetime.now(timezone.utc) - timedelta(days=7)).replace(microsecond=0).isoformat()
        followups = [a for a in apps if a["stage"] == "submitted" and (a["submitted_at"] or "") < cutoff and (a["updated_at"] or "") < cutoff]
        interviews = [a for a in apps if a["stage"] == "interview"]
        scans = list(reversed(db.q("SELECT id,started_at,finished_at,trigger,status,sources_ok,sources_failed,new_jobs,updated_jobs,closed_jobs "
                                   "FROM scan_runs WHERE status!='running' ORDER BY id DESC LIMIT 30")))
        srcs = db.q("SELECT key,name,kind,status,jobs_last,london_last,enabled,manual_checked_at FROM sources")
        live_by_src = Counter(r["primary_source"] for r in live)
        rel_by_src = Counter(r["primary_source"] for r in relevant)
        yield_rows = sorted(({"name": s["name"], "kind": s["kind"], "status": s["status"], "fetched": s["jobs_last"],
                              "london": s["london_last"], "live": live_by_src.get(s["key"], 0), "relevant": rel_by_src.get(s["key"], 0)}
                             for s in srcs if s["kind"] != "manual" and s["enabled"]), key=lambda x: (-x["relevant"], -x["live"]))
        shortlisted_ids = {a["job_id"] for a in apps}
        actions = []
        for a in apps:
            if a["stage"] == "awaiting_approval":
                actions.append({"kind": "APPROVE", "label": f"Review & approve: {a['title']} — {a['employer']}", "app": a["id"], "job": a["job_id"]})
            elif a["stage"] == "approved":
                actions.append({"kind": "SUBMIT", "label": f"Approved, not yet submitted: {a['title']} — {a['employer']}", "app": a["id"], "job": a["job_id"]})
        for a in followups:
            actions.append({"kind": "FOLLOW-UP", "label": f"No response 7d+: {a['title']} — {a['employer']}", "app": a["id"], "job": a["job_id"]})
        for a in interviews:
            actions.append({"kind": "INTERVIEW", "label": f"Prepare: {a['title']} — {a['employer']}", "app": a["id"], "job": a["job_id"]})
        for r in sorted(relevant, key=lambda r: -(r["score"] or 0)):
            if (r["score"] or 0) >= th["credible"] and r["id"] not in shortlisted_ids and r["function"] in ("front", "front_adjacent"):
                actions.append({"kind": "REVIEW", "label": f"Fit {r['score']}: {r['title']} — {r['employer']}", "job": r["id"]})
        unchecked = sum(1 for s in srcs if s["kind"] == "manual" and s["enabled"] and not (s["manual_checked_at"] or "").startswith(today))
        if unchecked:
            actions.append({"kind": "SWEEP", "label": f"{unchecked} manual-sweep sources not checked today", "view": "scan"})
        failing = [s["name"] for s in srcs if s["enabled"] and s["status"] == "error"]
        if failing:
            actions.append({"kind": "SOURCE", "label": f"{len(failing)} source(s) failing: " + ", ".join(failing[:4]), "view": "scan"})
        return {
            "window": window, "active": len(rows), "live": len(live), "relevant": len(relevant),
            "new_today": sum(1 for r in rows if (r["first_seen_at"] or "").startswith(today)),
            "high": sum(1 for r in live if (r["score"] or 0) >= th["strong"]),
            "employers": top_counts(relevant, lambda r: r["employer"], 12),
            "domains": top_counts(relevant, lambda r: r["domain"], 10),
            "functions": top_counts(live, lambda r: r["function"], 6),
            "sides": top_counts(relevant, lambda r: r["side"], 8),
            "age": [{"label": k, "n": age_c.get(k, 0)} for k in age_order],
            "score_hist": [{"label": f"{i*10}–{i*10+9}", "n": hist.get(i, 0)} for i in range(10)],
            "pipeline": [{"label": st, "n": stage_c.get(st, 0)} for st in applications.STAGES],
            "submitted": submitted_ever, "interviewed": len(interviewed),
            "conversion": round(100 * len(interviewed) / submitted_ever) if submitted_ever else None,
            "followups": followups, "interviews": interviews, "scans": scans, "yield": yield_rows,
            "actions": actions, "thresholds": th,
        }

    @app.get("/api/firms")
    def firms():
        from collections import defaultdict
        window, baseline = _window()
        th = matching.thresholds()
        srcs = db.q("SELECT key,name,employer,category,kind,status,careers_url,enabled,manual_checked_at,last_success_at FROM sources")
        src_by_key = {s["key"]: s for s in srcs}
        firms_: dict = defaultdict(lambda: {"names": defaultdict(int), "active": 0, "live": 0, "relevant": 0, "best": 0,
                                            "scores": [], "sources": {}, "apps": 0, "last_seen": None, "category": None})
        fo = db.get_setting("function_focus", "front_office") == "front_office"
        for j in db.q("SELECT j.id,j.employer,j.employer_norm,j.score,j.posted_at,j.first_seen_at,j.last_seen_at,j.primary_source,"
                      "json_extract(j.score_detail,'$.function') fn,"
                      "(SELECT count(*) FROM applications a WHERE a.job_id=j.id) napp FROM jobs j WHERE j.status='active'"):
            f = firms_[j["employer_norm"]]
            f["names"][j["employer"]] += 1
            f["active"] += 1
            f["apps"] += j["napp"]
            if matching.within_window(j["posted_at"], j["first_seen_at"], window, baseline):
                f["live"] += 1
                if (j["score"] or 0) >= th["stretch"] and (not fo or j["fn"] in ("front", "front_adjacent")):
                    f["relevant"] += 1
            f["best"] = max(f["best"], j["score"] or 0)
            f["scores"].append(j["score"] or 0)
            f["last_seen"] = max(f["last_seen"] or "", j["last_seen_at"] or "")
            s = src_by_key.get(j["primary_source"])
            if s:
                f["sources"][s["key"]] = s
                f["category"] = f["category"] or s["category"]
        for s in srcs:
            if not s["employer"]:
                continue
            f = firms_[scanner.norm_employer(s["employer"])]
            f["names"][s["employer"]] += 0
            f["sources"][s["key"]] = s
            f["category"] = f["category"] or s["category"]
        out = []
        from .taxonomy import SIDE
        for norm, f in firms_.items():
            name = max(f["names"].items(), key=lambda kv: kv[1])[0] if f["names"] else norm
            top = sorted(f["scores"], reverse=True)[:5]
            srcl = list(f["sources"].values())
            out.append({"norm": norm, "name": name, "category": f["category"] or "other", "side": SIDE.get(f["category"] or "", "Other"),
                        "active": f["active"], "live": f["live"], "relevant": f["relevant"], "best": f["best"],
                        "avg_top": round(sum(top) / len(top)) if top else None, "apps": f["apps"], "last_seen": f["last_seen"],
                        "coverage": "AUTO" if any(x["kind"] != "manual" for x in srcl) else ("MANUAL" if srcl else "AGGREGATOR"),
                        "sources": [{"key": x["key"], "kind": x["kind"], "status": x["status"], "url": x["careers_url"],
                                     "enabled": x["enabled"], "checked": x["manual_checked_at"]} for x in srcl]})
        out.sort(key=lambda f: (-f["relevant"], -f["best"], f["name"]))
        return out

    return app


def _defaults():
    from .taxonomy import DEFAULT_QUERIES
    for k, v in {"scan_times": ["07:30", "13:30"], "schedule_enabled": True, "locations": ["london"],
                 "include_uk_remote": True, "stale_days": 10, "discovery_queries": DEFAULT_QUERIES,
                 "function_focus": "front_office", "max_posting_age_days": 14}.items():
        if db.get_setting(k) is None:
            db.set_setting(k, v)


LOGIN_HTML = """<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>Axiom Careers — Sign in</title><link rel=stylesheet href=/static/app.css></head>
<body class=login><form method=post action=/login class=loginbox><div class=ident>AXIOM<span>CAREERS</span></div>
<!--err--><input type=password name=password placeholder=Password autofocus required><button>Sign in</button></form></body></html>"""
