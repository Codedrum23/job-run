"""Application pipeline, package preparation, approval control and guided submission.

Approval is bound to a SHA-256 of the canonical package JSON (which embeds the job id, employer, title and
apply URL). Any edit changes the hash and voids the approval. Nothing is marked Submitted unless the approved
hash equals the current hash AND submission is verified by a submitter or manually confirmed by the user.
"""
from __future__ import annotations

import hashlib
import json
import re

from . import cv, db, matching
from .taxonomy import SKILLS

STAGES = ["discovered", "shortlisted", "preparing", "awaiting_approval", "approved", "submitted",
          "interview", "offer", "rejected", "withdrawn"]
MANUAL_STAGES = {"discovered", "shortlisted", "preparing", "interview", "offer", "rejected", "withdrawn"}

# Reusable application profile. sensitive=1 -> never inferred, never auto-filled.
QA_DEFAULTS = [
    ("full_name", "Full name", 0), ("email", "Email address", 0), ("phone", "Phone number", 0),
    ("linkedin", "LinkedIn profile URL", 0), ("location", "Current location", 0),
    ("right_to_work_uk", "Do you have the right to work in the UK?", 0),
    ("requires_sponsorship", "Will you now or in future require visa sponsorship?", 0),
    ("notice_period", "Notice period", 0), ("earliest_start", "Earliest start date", 0),
    ("current_salary", "Current base salary (only if you choose to disclose)", 0),
    ("salary_expectation", "Salary expectation", 0),
    ("current_employer", "Current employer", 0), ("current_title", "Current job title", 0),
    ("years_experience", "Years of relevant experience", 0),
    ("highest_education", "Highest qualification", 0), ("cfa_status", "CFA status", 0),
    ("degree_classification", "Degree classification / grade", 0),
    ("gender", "Gender (diversity monitoring)", 1), ("ethnicity", "Ethnicity (diversity monitoring)", 1),
    ("disability", "Disability / adjustments", 1), ("criminal_record", "Unspent criminal convictions", 1),
    ("sexual_orientation", "Sexual orientation (diversity monitoring)", 1), ("age", "Age / date of birth", 1),
]
REQUIRED_FOR_APPLY = ["full_name", "email", "phone", "right_to_work_uk", "requires_sponsorship", "notice_period"]


def seed_qa() -> None:
    p = cv.get_profile() or {}
    pre = {}
    emp = (p.get("employment") or [{}])[0] if p.get("employment") else {}
    if p.get("name", {}).get("value"):
        pre["full_name"] = p["name"]["value"]
    if emp.get("current"):
        pre["current_employer"] = emp.get("employer")
        pre["current_title"] = emp.get("title")
    for e in p.get("education", []):
        for d in e.get("details", []):
            if re.search(r"bachelor|master|bsc|msc|ba |ma |phd", d, re.I):
                pre.setdefault("highest_education", f"{d}, {e['institution']}" + (f" ({e['dates']})" if e.get("dates") else ""))
    for q in p.get("qualifications", []):
        if "cfa" in q["value"].lower():
            pre["cfa_status"] = q["value"]
    with db.tx() as c:
        for key, question, sens in QA_DEFAULTS:
            c.execute("INSERT OR IGNORE INTO qa_profile(key,question,answer,status,sensitive,updated_at) VALUES(?,?,?,?,?,?)",
                      (key, question, pre.get(key), "from_cv" if key in pre else ("sensitive" if sens else "needs_confirmation"),
                       sens, db.now()))
            if key in pre:
                c.execute("UPDATE qa_profile SET answer=?, updated_at=? WHERE key=? AND status IN ('needs_confirmation','from_cv')",
                          (pre[key], db.now(), key))


def _event(c, app_id, event, detail=""):
    c.execute("INSERT INTO app_events(application_id,ts,event,detail) VALUES(?,?,?,?)", (app_id, db.now(), event, detail[:2000]))


def ensure(job_id: int, stage: str = "shortlisted") -> dict:
    job = db.q1("SELECT id FROM jobs WHERE id=?", (job_id,))
    if not job:
        raise ValueError("Unknown job")
    app = db.q1("SELECT * FROM applications WHERE job_id=?", (job_id,))
    if app:
        return app
    with db.tx() as c:
        aid = c.execute("INSERT INTO applications(job_id,stage,created_at,updated_at) VALUES(?,?,?,?)",
                        (job_id, stage, db.now(), db.now())).lastrowid
        _event(c, aid, "created", f"stage={stage}")
    db.audit("app.create", f"job={job_id} stage={stage}")
    return db.q1("SELECT * FROM applications WHERE id=?", (aid,))


def set_stage(app_id: int, stage: str, note: str = "") -> dict:
    if stage not in MANUAL_STAGES:
        raise ValueError(f"Stage '{stage}' can only be reached via the approval/submission workflow")
    app = db.q1("SELECT * FROM applications WHERE id=?", (app_id,))
    if not app:
        raise ValueError("Unknown application")
    if stage in ("interview", "offer") and app["stage"] not in ("submitted", "interview", "offer"):
        raise ValueError("Mark the application as submitted before recording interviews/offers")
    with db.tx() as c:
        c.execute("UPDATE applications SET stage=?, updated_at=? WHERE id=?", (stage, db.now(), app_id))
        _event(c, app_id, "stage", f"{app['stage']} → {stage}" + (f" | {note}" if note else ""))
    db.audit("app.stage", f"app={app_id} {app['stage']}->{stage}")
    return db.q1("SELECT * FROM applications WHERE id=?", (app_id,))


def add_note(app_id: int, note: str) -> None:
    with db.tx() as c:
        c.execute("UPDATE applications SET notes = notes || ? , updated_at=? WHERE id=?",
                  (f"[{db.now()[:16]}] {note.strip()}\n", db.now(), app_id))
        _event(c, app_id, "note", note[:500])


def package_hash(pkg: dict) -> str:
    return hashlib.sha256(json.dumps(pkg, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def _first_person(bullet: str) -> str:
    b = bullet.strip().rstrip(".")
    return "I " + b[0].lower() + b[1:] if b else b


def generate_package(app_id: int) -> dict:
    app = db.q1("SELECT * FROM applications WHERE id=?", (app_id,))
    job = db.q1("SELECT * FROM jobs WHERE id=?", (app["job_id"],))
    profile = cv.get_profile()
    if not profile:
        raise ValueError("Upload your CV first")
    primary = cv.primary_cv()
    detail = json.loads(job["score_detail"] or "{}")
    if not detail.get("evidence"):
        detail = matching.Matcher(profile).score({"title": job["title"], "description": job["description"],
                                                  "department": job["division"], "employer": job["employer"]})
    evidence = detail.get("evidence", [])
    emp = next((r for r in profile.get("employment", []) if r.get("current")), (profile.get("employment") or [{}])[0])
    body = (job["description"] or "").lower()

    # CV amendment suggestions: reorder/emphasise only — never add unevidenced claims.
    amendments = []
    all_bullets = cv.cv_bullets(profile)
    if evidence:
        top = evidence[0]["text"]
        if all_bullets and all_bullets[0]["text"] != top:
            amendments.append(f"Move this bullet to the top of your current role: “{top[:140]}…”")
    for k in [s["key"] for s in profile.get("skills_detected", [])]:
        label, pats = SKILLS[k]
        if any(p in body for p in pats):
            amendments.append(f"The advert asks for {label}; it is evidenced on your CV — keep it prominent (mirror their wording).")
    for g in detail.get("gaps", []):
        if "not on CV" in g["gap"]:
            amendments.append(f"Do NOT add “{g['gap'].split(' requested')[0]}” unless you genuinely have it — address in cover letter/interview instead.")
    amendments = amendments[:8]

    qa = {r["key"]: r for r in db.q("SELECT * FROM qa_profile")}
    screening = []
    for key in REQUIRED_FOR_APPLY + ["salary_expectation", "earliest_start", "highest_education", "cfa_status", "years_experience"]:
        r = qa.get(key)
        if not r:
            continue
        screening.append({"key": key, "question": r["question"], "answer": r["answer"] or "",
                          "status": r["status"] if r["answer"] else "missing"})
    screening.append({"key": "why_role", "question": f"Why are you interested in this role at {job['employer']}?",
                      "answer": _why_answer(job, detail, emp), "status": "draft_review"})
    screening.append({"key": "sensitive", "question": "Diversity / disability / criminal-record questions",
                      "answer": "", "status": "answer_yourself"})
    missing = [s["question"] for s in screening if s["key"] in REQUIRED_FOR_APPLY and not s["answer"]]

    pkg = {
        "job": {"id": job["id"], "employer": job["employer"], "title": job["title"], "apply_url": job["apply_url"],
                "location": job["location"]},
        "cv_version": {"id": primary["id"], "label": primary["label"], "filename": primary["filename"],
                       "sha256": primary["sha256"][:16], "note": "Original CV — unmodified"} if primary else None,
        "cv_amendments": amendments,
        "cover_letter": _cover_letter(job, detail, evidence, emp, profile),
        "transaction_examples": [{"source": e["source"], "text": e["text"]} for e in evidence[:4]],
        "selling_points": detail.get("why", []),
        "gaps": detail.get("gaps", []),
        "positioning": detail.get("positioning"),
        "screening_answers": screening,
        "missing_info": missing,
        "generator": "deterministic-template",
    }
    h = package_hash(pkg)
    with db.tx() as c:
        c.execute("UPDATE applications SET package=?, package_hash=?, approved_hash=NULL, approved_at=NULL,"
                  " stage=CASE WHEN stage IN ('discovered','shortlisted','preparing','approved','awaiting_approval') THEN 'awaiting_approval' ELSE stage END,"
                  " updated_at=? WHERE id=?", (json.dumps(pkg), h, db.now(), app_id))
        _event(c, app_id, "package_generated", f"hash={h[:12]} missing={len(missing)}")
    db.audit("app.package", f"app={app_id} hash={h[:12]}")
    return pkg


def _why_answer(job, detail, emp) -> str:
    dom = detail.get("primary_domain") or "credit and capital markets"
    return (f"[DRAFT — personalise] The role sits squarely in {dom}, where I already work day-to-day as "
            f"{emp.get('title', 'an analyst')} at {emp.get('employer', 'my current firm')}. "
            f"I am interested in {job['employer']} because [add a specific, genuine reason — team, platform, asset class].")


def _cover_letter(job, detail, evidence, emp, profile) -> str:
    name = (profile.get("name") or {}).get("value") or ""
    ctx = (emp.get("context") or "").split(",")[0]
    paras = [
        "Dear Hiring Team,",
        f"I am writing to apply for the {job['title']} position at {job['employer']}. I am currently "
        f"{'a ' + emp['title'] if emp.get('title') else 'working'} at {emp.get('employer', '')}"
        + (f" ({ctx.strip()})" if ctx else "") + ".",
    ]
    ev = [_first_person(e["text"]) for e in evidence[:3] if e["source"].startswith(emp.get("employer", "~"))] or \
         [_first_person(e["text"]) for e in evidence[:3]]
    if ev:
        paras.append("Most relevant to this role:\n" + "\n".join(f"• {x}." for x in ev))
    if detail.get("primary_domain"):
        paras.append(f"I am keen to deepen my work in {detail['primary_domain'].lower()} and believe my hands-on "
                     f"modelling and transaction experience would allow me to contribute quickly. "
                     f"[Add one sentence on why {job['employer']} specifically.]")
    paras.append("I would welcome the opportunity to discuss the role further.\n\nKind regards,\n" + name)
    return "[DRAFT — every factual statement below is taken from your CV; review before use]\n\n" + "\n\n".join(paras)


def update_package(app_id: int, pkg: dict) -> dict:
    """User edits. Recomputes hash; any change after approval voids the approval."""
    app = db.q1("SELECT * FROM applications WHERE id=?", (app_id,))
    if not app or not app["package"]:
        raise ValueError("No package to update")
    old = json.loads(app["package"])
    pkg["job"] = old["job"]  # binding to the specific vacancy is not editable
    pkg["cv_version"] = old["cv_version"]
    qa_keys = {s["key"] for s in pkg.get("screening_answers", [])}
    pkg["missing_info"] = [s["question"] for s in pkg.get("screening_answers", [])
                           if s["key"] in REQUIRED_FOR_APPLY and not (s.get("answer") or "").strip()]
    pkg["generator"] = old.get("generator", "") + "+user-edited" if "user-edited" not in old.get("generator", "") else old["generator"]
    h = package_hash(pkg)
    voided = app["approved_hash"] and app["approved_hash"] != h
    with db.tx() as c:
        c.execute("UPDATE applications SET package=?, package_hash=?, updated_at=?,"
                  " approved_hash=CASE WHEN approved_hash=? THEN approved_hash ELSE NULL END,"
                  " approved_at=CASE WHEN approved_hash=? THEN approved_at ELSE NULL END,"
                  " stage=CASE WHEN stage='approved' AND approved_hash!=? THEN 'awaiting_approval' ELSE stage END WHERE id=?",
                  (json.dumps(pkg), h, db.now(), h, h, h, app_id))
        _event(c, app_id, "package_edited", f"hash={h[:12]}" + (" — APPROVAL VOIDED" if voided else ""))
    del qa_keys
    return {"package_hash": h, "approval_voided": bool(voided)}


def approve(app_id: int, expected_hash: str) -> dict:
    app = db.q1("SELECT * FROM applications WHERE id=?", (app_id,))
    if not app or not app["package"]:
        raise ValueError("Nothing to approve")
    if app["package_hash"] != expected_hash:
        raise ValueError("Package changed since you reviewed it — review the current version")
    if app["stage"] in ("submitted", "interview", "offer"):
        raise ValueError("Already submitted")
    pkg = json.loads(app["package"])
    if pkg.get("missing_info"):
        raise ValueError("Missing required information: " + "; ".join(pkg["missing_info"]))
    with db.tx() as c:
        c.execute("UPDATE applications SET approved_hash=?, approved_at=?, stage='approved', updated_at=? WHERE id=?",
                  (expected_hash, db.now(), db.now(), app_id))
        _event(c, app_id, "approved", f"hash={expected_hash[:12]} employer={pkg['job']['employer']} title={pkg['job']['title']}")
    db.audit("app.approve", f"app={app_id} hash={expected_hash[:12]}")
    return db.q1("SELECT * FROM applications WHERE id=?", (app_id,))


def confirm_submitted(app_id: int, method: str, confirmation: str) -> dict:
    """Manual confirmation path (guided workflow). Requires a valid, current approval."""
    app = db.q1("SELECT * FROM applications WHERE id=?", (app_id,))
    if not app:
        raise ValueError("Unknown application")
    if not app["approved_hash"] or app["approved_hash"] != app["package_hash"]:
        raise ValueError("Application must be approved (current version) before it can be recorded as submitted")
    if not confirmation.strip():
        raise ValueError("Provide confirmation evidence (e.g. confirmation email ref or 'submitted via portal at HH:MM')")
    with db.tx() as c:
        c.execute("UPDATE applications SET stage='submitted', submitted_at=?, submission_method=?, submission_verified=1,"
                  " updated_at=? WHERE id=?", (db.now(), method, db.now(), app_id))
        _event(c, app_id, "submitted", f"method={method} confirmation={confirmation[:300]}")
    db.audit("app.submitted", f"app={app_id} method={method}")
    return db.q1("SELECT * FROM applications WHERE id=?", (app_id,))


# ---- Submitter architecture (Phase 3 hook) -----------------------------------
class Submitter:
    """Base for permitted automated submitters (e.g. an employer API or user-supervised browser automation).
    Must: check approval hash, never solve CAPTCHAs, return verifiable evidence, and call confirm_submitted."""
    name = "base"

    def supports(self, job: dict) -> bool:
        return False

    def submit(self, app: dict, package: dict) -> dict:  # pragma: no cover
        raise NotImplementedError


SUBMITTERS: list[Submitter] = []  # none enabled in this release — guided manual workflow only


def export_package(app_id: int) -> dict:
    """Write cover letter (.docx/.txt) and full package (.md) to data/exports/app-<id>/."""
    from docx import Document
    from docx.shared import Pt
    from . import config
    app = db.q1("SELECT * FROM applications WHERE id=?", (app_id,))
    pkg = json.loads(app["package"])
    out = config.EXPORT_DIR / f"app-{app_id}"
    out.mkdir(parents=True, exist_ok=True)
    slug = re.sub(r"[^A-Za-z0-9]+", "_", f"{pkg['job']['employer']}_{pkg['job']['title']}")[:60]
    letter = re.sub(r"^\[DRAFT[^\]]*\]\s*", "", pkg["cover_letter"])
    doc = Document()
    st = doc.styles["Normal"]; st.font.name = "Calibri"; st.font.size = Pt(11)
    for para in letter.split("\n\n"):
        doc.add_paragraph(para)
    docx_path = out / f"CoverLetter_{slug}.docx"
    doc.save(docx_path)
    (out / f"CoverLetter_{slug}.txt").write_text(letter)
    md = [f"# Application package — {pkg['job']['title']} @ {pkg['job']['employer']}",
          f"Apply: {pkg['job']['apply_url']}", f"Package hash: {app['package_hash']}", "",
          "## CV", json.dumps(pkg["cv_version"]), "", "## Suggested CV amendments", *[f"- {a}" for a in pkg["cv_amendments"]],
          "", "## Selling points", *[f"- {a}" for a in pkg["selling_points"]], "", "## Transaction examples",
          *[f"- ({e['source']}) {e['text']}" for e in pkg["transaction_examples"]], "", "## Gaps",
          *[f"- {'[MATERIAL] ' if g['material'] else ''}{g['gap']} — {g['note']}" for g in pkg["gaps"]], "",
          "## Screening answers", *[f"**{s['question']}**\n\n{s['answer'] or '(missing)'}\n" for s in pkg["screening_answers"]],
          "", "## Cover letter", letter]
    md_path = out / f"Package_{slug}.md"
    md_path.write_text("\n".join(md))
    db.audit("app.export", f"app={app_id}")
    return {"files": [p.name for p in (docx_path, md_path, out / f"CoverLetter_{slug}.txt")], "dir": str(out)}
