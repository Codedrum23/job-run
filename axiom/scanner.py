"""Market scan orchestration: fetch -> London filter -> dedup/merge -> score -> lifecycle -> health log."""
from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
import time
import traceback
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone

from . import cv, db, matching
from .sources import ADAPTERS, RawJob, SourceError, SourceNotConfigured

log = logging.getLogger("axiom.scan")
_scan_lock = threading.Lock()
_state = {"running": False, "run_id": None, "progress": "", "started": None}

LEGAL_SUFFIX = re.compile(r"\b(ltd|limited|llp|plc|inc|llc|l\.p\.|lp|group|holdings|uk|europe|international|"
                          r"capital management|asset management|investment management|management|& co|and co)\b\.?", re.I)


def state() -> dict:
    return dict(_state)


def norm_employer(s: str) -> str:
    s = (s or "").lower().replace("&", " and ")
    s = LEGAL_SUFFIX.sub(" ", s)
    s = re.sub(r"[^a-z0-9 ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def norm_title(s: str) -> str:
    s = (s or "").lower()
    s = re.sub(r"\(.*?\)", " ", s)
    s = re.sub(r"\s[-–|,]\s*(london|uk|united kingdom|emea|europe).*$", " ", s)
    s = re.sub(r"\b(london|uk|m/f/d|f/m/d|h/f)\b", " ", s)
    s = s.replace("snr", "senior").replace("sr.", "senior").replace("assoc.", "associate")
    s = re.sub(r"[^a-z0-9 ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def city_of(loc: str) -> str:
    l = (loc or "").lower()
    return "london" if "london" in l else (re.sub(r"[^a-z ]", "", l.split(",")[0]).strip() or "unknown")


def is_target_location(loc: str, desc: str = "") -> bool:
    locs = [x.lower() for x in db.get_setting("locations", ["london"])]
    l = (loc or "").lower()
    if any(x in l for x in locs):
        return True
    if db.get_setting("include_uk_remote", True) and re.search(r"\b(uk|united kingdom|england)\b", l) and "remote" in l:
        return True
    return False


def _jaccard(a: str, b: str) -> float:
    sa, sb = set(a.split()), set(b.split())
    return len(sa & sb) / len(sa | sb) if sa and sb else 0.0


def _chash(r: RawJob) -> str:
    return hashlib.sha256(f"{r.title}|{r.description}|{r.salary}".encode()).hexdigest()[:20]


def run_scan(trigger: str = "manual", only: list[str] | None = None) -> dict:
    if not _scan_lock.acquire(blocking=False):
        return {"error": "A scan is already running", "run_id": _state["run_id"]}
    try:
        return _run(trigger, only)
    finally:
        _state.update(running=False, progress="")
        _scan_lock.release()


def run_scan_async(trigger="manual", only=None) -> dict:
    if _state["running"]:
        return {"error": "A scan is already running", "run_id": _state["run_id"]}
    threading.Thread(target=run_scan, args=(trigger, only), daemon=True, name="scan").start()
    time.sleep(0.2)
    return {"started": True}


def _run(trigger, only):
    started = db.now()
    with db.tx() as c:
        run_id = c.execute("INSERT INTO scan_runs(started_at,trigger,status) VALUES(?,?,?)",
                           (started, trigger, "running")).lastrowid
    _state.update(running=True, run_id=run_id, started=started, progress="Starting")
    db.audit("scan.start", f"run={run_id} trigger={trigger}", actor="system" if trigger != "manual" else "user")

    sql = "SELECT * FROM sources WHERE enabled=1 AND kind!='manual'"
    sources = db.q(sql)
    if only:
        sources = [s for s in sources if s["key"] in only]
    profile = cv.get_profile()
    matcher = matching.Matcher(profile)
    totals = dict(ok=0, failed=0, new=0, updated=0, closed=0)
    new_job_ids: list[int] = []

    def fetch(src):
        cfg = json.loads(src["config"] or "{}")
        known = {r["external_id"] for r in db.q("SELECT external_id FROM job_sources WHERE source_key=?", (src["key"],))}
        adapter = ADAPTERS[src["kind"]](src, cfg, known)
        t0 = time.time()
        jobs = adapter.fetch()
        return jobs, time.time() - t0

    with ThreadPoolExecutor(max_workers=6) as ex:
        futs = {ex.submit(fetch, s): s for s in sources}
        done = 0
        for fut in as_completed(futs):
            src = futs[fut]
            done += 1
            _state["progress"] = f"{done}/{len(sources)} sources — {src['name']}"
            s_started = db.now()
            try:
                raw, secs = fut.result()
                prev = src["jobs_last"] or 0
                if not raw and prev >= 5:
                    raise SourceError(f"Returned 0 vacancies (previously {prev}) — treating as failure, nothing closed")
                kept = [r for r in raw if r.title and is_target_location(r.location, r.description)]
                n_new, n_upd = _ingest(src, kept, matcher, new_job_ids)
                n_closed = _close_missing(src, {r.external_id for r in raw}, started)
                totals["ok"] += 1; totals["new"] += n_new; totals["updated"] += n_upd; totals["closed"] += n_closed
                with db.tx() as c:
                    c.execute("UPDATE sources SET status='ok', last_scan_at=?, last_success_at=?, last_error=NULL,"
                              " scans_total=scans_total+1, scans_ok=scans_ok+1, jobs_last=?, london_last=? WHERE key=?",
                              (db.now(), db.now(), len(raw), len(kept), src["key"]))
                    c.execute("INSERT INTO source_scans(run_id,source_key,started_at,finished_at,ok,fetched,kept,new_jobs)"
                              " VALUES(?,?,?,?,1,?,?,?)", (run_id, src["key"], s_started, db.now(), len(raw), len(kept), n_new))
            except Exception as e:  # every failure is recorded and surfaced
                status = "not_configured" if isinstance(e, SourceNotConfigured) else "error"
                msg = str(e) if isinstance(e, SourceError) else f"{type(e).__name__}: {e}"
                if not isinstance(e, SourceError):
                    log.error("source %s crashed: %s", src["key"], traceback.format_exc())
                if status == "error":
                    totals["failed"] += 1
                with db.tx() as c:
                    c.execute("UPDATE sources SET status=?, last_scan_at=?, last_error=?, scans_total=scans_total+?"
                              " WHERE key=?", (status, db.now(), msg[:500], 0 if status == "not_configured" else 1, src["key"]))
                    c.execute("INSERT INTO source_scans(run_id,source_key,started_at,finished_at,ok,error)"
                              " VALUES(?,?,?,?,0,?)", (run_id, src["key"], s_started, db.now(), msg[:500]))

    _mark_stale()
    # Re-score everything so all vacancies reflect the current rules/profile (fast: ~1s per 1,000 roles).
    _state["progress"] = "Re-scoring"
    rescore_all()
    top = db.q("SELECT id,employer,title,score,score_label FROM jobs WHERE id IN (%s) ORDER BY score DESC LIMIT 10"
               % ",".join("?" * len(new_job_ids)), tuple(new_job_ids)) if new_job_ids else []
    summary = {"top_new": top, **totals}
    with db.tx() as c:
        c.execute("UPDATE scan_runs SET finished_at=?, status=?, sources_ok=?, sources_failed=?, new_jobs=?,"
                  " updated_jobs=?, closed_jobs=?, summary=? WHERE id=?",
                  (db.now(), "ok" if totals["failed"] == 0 else "partial", totals["ok"], totals["failed"],
                   totals["new"], totals["updated"], totals["closed"], json.dumps(summary), run_id))
    db.set_setting("last_scan_finished", db.now())
    db.audit("scan.finish", json.dumps(totals), actor="system")
    return {"run_id": run_id, **totals}


def _ingest(src: dict, raws: list[RawJob], matcher: matching.Matcher, new_ids: list) -> tuple[int, int]:
    n_new = n_upd = 0
    ts = db.now()
    direct_kind = src["kind"] not in ("reed", "adzuna")
    for r in raws:
        url = r.url if re.match(r"^https?://", r.url or "") else ""
        link = db.q1("SELECT job_id FROM job_sources WHERE source_key=? AND external_id=?", (src["key"], r.external_id))
        h = _chash(r)
        with db.tx() as c:
            if link:
                job = db.q1("SELECT id,content_hash,status,primary_source FROM jobs WHERE id=?", (link["job_id"],))
                c.execute("UPDATE job_sources SET last_seen_at=?, url=? WHERE source_key=? AND external_id=?",
                          (ts, url, src["key"], r.external_id))
                c.execute("UPDATE jobs SET last_seen_at=?, last_verified_at=?, status=CASE WHEN status IN ('closed','stale') THEN 'active' ELSE status END WHERE id=?",
                          (ts, ts, job["id"]))
                if job["content_hash"] != h and r.description and job["primary_source"] == src["key"] \
                        and norm_title(r.title) == norm_title(db.q1("SELECT title FROM jobs WHERE id=?", (job["id"],))["title"]):
                    _update_content(c, job["id"], r, src, matcher, h, url, direct_kind)
                    n_upd += 1
                continue
            emp_norm = norm_employer(r.employer)
            fp = f"{emp_norm}|{norm_title(r.title)}|{city_of(r.location)}"
            existing = db.q1("SELECT id, apply_is_direct, description FROM jobs WHERE fingerprint=?", (fp,))
            if not existing:
                nt = norm_title(r.title)
                for cand in db.q("SELECT id,title,apply_is_direct,description FROM jobs WHERE employer_norm=? AND status='active'", (emp_norm,)):
                    if _jaccard(nt, norm_title(cand["title"])) >= 0.85:
                        existing = cand
                        break
            if existing and db.q1("SELECT 1 FROM job_sources WHERE job_id=? AND source_key=?", (existing["id"], src["key"])):
                # Same board already lists a role with this title: a distinct vacancy, not a cross-source duplicate.
                existing = None
                fp = f"{fp}#{src['key']}:{r.external_id}"
            if existing:
                c.execute("INSERT OR IGNORE INTO job_sources(job_id,source_key,external_id,url,first_seen_at,last_seen_at)"
                          " VALUES(?,?,?,?,?,?)", (existing["id"], src["key"], r.external_id, url, ts, ts))
                # Prefer the employer's own application URL; fill missing description.
                if (direct_kind and r.direct and not existing["apply_is_direct"] and url):
                    c.execute("UPDATE jobs SET apply_url=?, apply_is_direct=1, primary_source=? WHERE id=?",
                              (url, src["key"], existing["id"]))
                if r.description and len(r.description) > len(existing.get("description") or ""):
                    _update_content(c, existing["id"], r, src, matcher, h, None, direct_kind)
                c.execute("UPDATE jobs SET last_seen_at=?, last_verified_at=? WHERE id=?", (ts, ts, existing["id"]))
                continue
            detail = matcher.score({"title": r.title, "description": r.description, "department": r.department,
                                    "employer": r.employer}, src.get("category"))
            f = matching.extract_fields({"description": r.description, "department": r.department}, detail)
            jid = c.execute(
                "INSERT INTO jobs(fingerprint,employer,employer_norm,title,location,seniority,division,asset_class,description,"
                "qualifications,experience_req,salary,posted_at,first_seen_at,last_seen_at,last_verified_at,deadline,apply_url,"
                "primary_source,apply_is_direct,status,content_hash,score,score_label,score_detail,recommended_action,adjacent,updated_at)"
                " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'active',?,?,?,?,?,?,?)",
                (fp, r.employer, emp_norm, r.title, r.location[:300], f["seniority"], f["division"], f["asset_class"],
                 r.description, f["qualifications"], f["experience_req"], r.salary, r.posted_at, ts, ts, ts, r.deadline,
                 url, src["key"], 1 if (direct_kind and r.direct) else 0, h, detail["score"], detail["label"],
                 json.dumps(detail), detail["action"], 1 if detail["adjacent"] else 0, ts)).lastrowid
            c.execute("INSERT INTO job_sources(job_id,source_key,external_id,url,first_seen_at,last_seen_at) VALUES(?,?,?,?,?,?)",
                      (jid, src["key"], r.external_id, url, ts, ts))
            new_ids.append(jid)
            n_new += 1
    return n_new, n_upd


def _update_content(c, job_id, r: RawJob, src, matcher, h, url, direct_kind):
    cat = src.get("category")
    detail = matcher.score({"title": r.title, "description": r.description, "department": r.department,
                            "employer": r.employer}, cat)
    f = matching.extract_fields({"description": r.description, "department": r.department}, detail)
    c.execute("UPDATE jobs SET title=?, location=?, description=?, salary=COALESCE(?,salary), content_hash=?, score=?,"
              " score_label=?, score_detail=?, recommended_action=?, adjacent=?, seniority=?, division=?, asset_class=?,"
              " qualifications=?, experience_req=?, updated_at=? WHERE id=?",
              (r.title, r.location[:300], r.description, r.salary, h, detail["score"], detail["label"], json.dumps(detail),
               detail["action"], 1 if detail["adjacent"] else 0, f["seniority"], f["division"], f["asset_class"],
               f["qualifications"], f["experience_req"], db.now(), job_id))
    if url:
        c.execute("UPDATE jobs SET apply_url=? WHERE id=? AND primary_source=?", (url, job_id, src["key"]))


def _close_missing(src: dict, seen_ids: set[str], run_started: str) -> int:
    """Jobs from a successfully scanned source that no longer appear are closed —
    unless another source still lists them (seen in the last 3 days)."""
    rows = db.q("SELECT js.job_id, js.external_id FROM job_sources js JOIN jobs j ON j.id=js.job_id "
                "WHERE js.source_key=? AND j.status='active'", (src["key"],))
    cutoff = (datetime.now(timezone.utc) - timedelta(days=3)).replace(microsecond=0).isoformat()
    n = 0
    with db.tx() as c:
        for r in rows:
            if r["external_id"] in seen_ids:
                continue
            other = db.q1("SELECT 1 FROM job_sources WHERE job_id=? AND source_key!=? AND last_seen_at>=?",
                          (r["job_id"], src["key"], cutoff))
            if other:
                continue
            c.execute("UPDATE jobs SET status='closed', updated_at=? WHERE id=?", (db.now(), r["job_id"]))
            n += 1
    return n


def _mark_stale():
    days = int(db.get_setting("stale_days", 10))
    cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).replace(microsecond=0).isoformat()
    with db.tx() as c:
        c.execute("UPDATE jobs SET status='stale' WHERE status='active' AND last_seen_at < ?", (cutoff,))


def ensure_current_scoring() -> int:
    """Re-score all vacancies once after an upgrade that changed the scoring rules."""
    if db.get_setting("scoring_version") == matching.SCORING_VERSION:
        return 0
    n = rescore_all()
    db.set_setting("scoring_version", matching.SCORING_VERSION)
    db.audit("scoring.upgrade", f"version={matching.SCORING_VERSION} rescored={n}", actor="system")
    return n


def rescore_all() -> int:
    matcher = matching.Matcher(cv.get_profile())
    cats = {s["key"]: s["category"] for s in db.q("SELECT key,category FROM sources")}
    rows = db.q("SELECT id,title,description,division,employer,primary_source FROM jobs")
    with db.tx() as c:
        for j in rows:
            d = matcher.score({"title": j["title"], "description": j["description"], "department": j["division"],
                               "employer": j["employer"]}, cats.get(j["primary_source"]))
            c.execute("UPDATE jobs SET score=?, score_label=?, score_detail=?, recommended_action=?, adjacent=? WHERE id=?",
                      (d["score"], d["label"], json.dumps(d), d["action"], 1 if d["adjacent"] else 0, j["id"]))
    return len(rows)


# ---------------------------------------------------------------- scheduler
class Scheduler(threading.Thread):
    """Checks once a minute; runs a scan at each configured local time (default 07:30 and 13:30)."""

    def __init__(self):
        super().__init__(daemon=True, name="scheduler")
        self.stop = threading.Event()

    def run(self):
        while not self.stop.wait(60):
            try:
                self.tick()
            except Exception:
                log.error("scheduler tick failed: %s", traceback.format_exc())

    def tick(self, now: datetime | None = None):
        if not db.get_setting("schedule_enabled", True):
            return
        now = now or datetime.now()
        times = db.get_setting("scan_times", ["07:30", "13:30"])
        done = db.get_setting("scheduled_done", {}) or {}
        today = now.date().isoformat()
        for t in times:
            hh, mm = map(int, t.split(":"))
            slot = f"{today} {t}"
            if done.get(slot):
                continue
            due = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
            if due <= now <= due + timedelta(hours=3):
                done[slot] = True
                done = {k: v for k, v in done.items() if k >= (now.date() - timedelta(days=3)).isoformat()}
                db.set_setting("scheduled_done", done)
                run_scan("scheduled")
