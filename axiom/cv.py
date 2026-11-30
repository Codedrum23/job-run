"""CV ingestion: validation, text extraction and deterministic structured-profile extraction.

Provenance rules:
  verified            -> text taken verbatim from the uploaded CV
  inferred            -> derived by rules from verified text (e.g. skills, seniority)
  needs_confirmation  -> not present in the CV; must be supplied by the candidate
The original upload is stored once, read-only, and never modified.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import re
import secrets
from datetime import date

from . import config, db
from .taxonomy import DOMAINS, SKILLS

MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], start=1)}
DATE_RANGE = re.compile(
    r"((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4}|\d{4})\s*[-–—]+\s*"
    r"((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4}|\d{4}|present|current|now)", re.I)
SECTION_RE = re.compile(r"^(work experience|professional experience|experience|employment|education|"
                        r"projects?(?: and leadership experience)?|leadership|skills|technical skills|"
                        r"certifications|qualifications|interests)\b", re.I)


class UploadError(ValueError):
    pass


def validate_upload(filename: str, data: bytes) -> str:
    if not data:
        raise UploadError("Empty file")
    if len(data) > config.MAX_UPLOAD_BYTES:
        raise UploadError("File exceeds 10MB limit")
    ext = os.path.splitext(filename.lower())[1]
    if ext == ".pdf" and data[:5] == b"%PDF-":
        return "application/pdf"
    if ext == ".docx" and data[:2] == b"PK":
        return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    raise UploadError("Only PDF or DOCX files are accepted (content must match extension)")


def extract_text(data: bytes, mime: str) -> str:
    if mime == "application/pdf":
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(data))
        if len(reader.pages) > 20:
            raise UploadError("CV has more than 20 pages")
        return "\n".join((p.extract_text() or "") for p in reader.pages)
    import docx
    d = docx.Document(io.BytesIO(data))
    return "\n".join(p.text for p in d.paragraphs)


def _parse_month(s: str) -> date | None:
    s = s.strip().lower()
    if s in ("present", "current", "now"):
        return date.today()
    m = re.match(r"([a-z]+)\.?\s+(\d{4})", s)
    if m and m.group(1)[:3] in MONTHS:
        return date(int(m.group(2)), MONTHS[m.group(1)[:3]], 1)
    if re.fullmatch(r"\d{4}", s):
        return date(int(s), 1, 1)
    return None


def _clean_lines(text: str) -> list[str]:
    return [re.sub(r"\s+", " ", ln).strip() for ln in text.splitlines() if ln.strip()]


def _merge_bullets(lines: list[str]) -> list[str]:
    """PDF extraction wraps bullets across lines; join continuation lines onto the previous bullet."""
    out: list[str] = []
    for ln in lines:
        is_bullet = ln[:1] in "•●▪-*–"
        if is_bullet:
            out.append("• " + ln.lstrip("•●▪-*– ").strip())
        elif out and out[-1].startswith("• ") and not DATE_RANGE.search(ln) and not SECTION_RE.match(ln) \
                and (ln[:1].islower() or not out[-1].rstrip().endswith(".")):
            out[-1] = out[-1] + " " + ln
        else:
            out.append(ln)
    return out


def parse_profile(text: str) -> dict:
    lines = _merge_bullets(_clean_lines(text))
    name = lines[0].title() if lines and len(lines[0].split()) <= 5 else None
    sections: dict[str, list[str]] = {}
    current = "header"
    for ln in lines[1:]:
        m = SECTION_RE.match(ln)
        if m and len(ln) < 60:
            current = m.group(1).lower()
            sections.setdefault(current, [])
            rest = ln[m.end():].strip(" :|")
            if rest:
                sections[current].append(rest)
            continue
        sections.setdefault(current, []).append(ln)

    def find(prefixes):
        for k, v in sections.items():
            if any(k.startswith(p) for p in prefixes):
                return v
        return []

    # Employment: header line "Employer | Title  Date – Date", followed by optional italic blurb + bullets.
    roles = []
    for ln in find(["work experience", "professional experience", "experience", "employment"]):
        dr = DATE_RANGE.search(ln)
        if dr and not ln.startswith("•"):
            head = ln[:dr.start()].strip(" |,-")
            emp, _, title = head.partition("|")
            start, end = _parse_month(dr.group(1)), _parse_month(dr.group(2))
            roles.append(dict(employer=emp.strip(), title=title.strip() or None,
                              start=start.isoformat() if start else None,
                              end=None if dr.group(2).lower() in ("present", "current", "now") else (end.isoformat() if end else None),
                              current=dr.group(2).lower() in ("present", "current", "now"),
                              context=None, bullets=[], provenance="verified"))
        elif roles:
            if ln.startswith("• "):
                roles[-1]["bullets"].append(ln[2:])
            elif not roles[-1]["bullets"]:
                roles[-1]["context"] = ((roles[-1]["context"] or "") + " " + ln).strip()

    education = []
    for ln in find(["education"]):
        if ln.startswith("• "):
            if education:
                education[-1]["details"].append(ln[2:])
            continue
        dr = DATE_RANGE.search(ln)
        if dr or not education or (education and education[-1]["details"]):
            education.append(dict(institution=(ln[:dr.start()] if dr else ln).strip(" ,|"),
                                  dates=dr.group(0) if dr else None, details=[], provenance="verified"))
        else:
            education[-1]["details"].append(ln)

    projects = []
    for ln in find(["project"]):
        if ln.lower().startswith("technical skills"):
            break
        if ln.startswith("• "):
            if projects:
                projects[-1]["bullets"].append(ln[2:])
        elif ln.lower().startswith(("technical skills", "interests", "leadership")):
            continue
        else:
            projects.append(dict(name=re.sub(r"\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\s+\d{4}$", "", ln, flags=re.I),
                                 bullets=[], provenance="verified"))

    flat = " ".join(text.split())
    low = flat.lower()
    stated_skills = []
    m = re.search(r"technical skills\s*:\s*(.*?)(?:\||leadership\s*:|interests\s*:|$)", flat, re.I)
    if m:
        stated_skills = [s.strip() for s in re.split(r",(?![^()]*\))", m.group(1)) if s.strip()]
    skills_detected = sorted({k for k, (_, pats) in SKILLS.items() if any(p in low for p in pats)})

    # Full-time experience = sum of non-intern roles.
    months = 0
    for r in roles:
        if r["start"] and "intern" not in (r["title"] or "").lower():
            s = date.fromisoformat(r["start"])
            e = date.fromisoformat(r["end"]) if r["end"] else date.today()
            months += max(0, (e.year - s.year) * 12 + e.month - s.month + 1)
    years = round(months / 12, 1)
    seniority = ("Graduate / Analyst" if years < 1 else "Analyst" if years < 3 else
                 "Senior Analyst / Associate" if years < 5 else "Associate / VP")

    quals = [d for e in education for d in e["details"] if re.search(r"cfa|acca|aca|frm|level", d, re.I)]
    domain_strength = {}
    for k, d in DOMAINS.items():
        hits = sum(low.count(t.strip()) for t in d["body"] + d["title"] if len(t.strip()) > 2)
        domain_strength[k] = hits

    return {
        "name": {"value": name, "provenance": "verified"},
        "employment": roles,
        "education": education,
        "projects": projects,
        "qualifications": [{"value": q, "provenance": "verified"} for q in quals],
        "technical_skills_stated": [{"value": s, "provenance": "verified"} for s in stated_skills],
        "skills_detected": [{"key": k, "label": SKILLS[k][0], "provenance": "inferred"} for k in skills_detected],
        "experience_years_fulltime": {"value": years, "provenance": "inferred"},
        "seniority": {"value": seniority, "provenance": "inferred"},
        "domain_evidence": {"value": domain_strength, "provenance": "inferred"},
        "transferable_skills": {"value": _transferable(skills_detected, low), "provenance": "inferred"},
        "career_objectives": {"value": "Front-office Analyst/Associate roles — buy-side (private credit, ABF, structured credit, "
                                       "credit funds) and IB structuring / financing desks — London.", "provenance": "needs_confirmation"},
        "geography": {"value": "London", "provenance": "needs_confirmation"},
        "target_levels": {"value": ["Analyst", "Senior Analyst", "Associate"], "provenance": "needs_confirmation"},
        "work_authorisation": {"value": None, "provenance": "needs_confirmation"},
        "notice_period": {"value": None, "provenance": "needs_confirmation"},
        "salary_expectation": {"value": None, "provenance": "needs_confirmation"},
        "excluded_employers": {"value": [r["employer"] for r in roles if r.get("current")], "provenance": "inferred"},
    }


def _transferable(skills: list[str], low: str) -> list[str]:
    t = []
    if "waterfall" in skills or "cashflow_modelling" in skills:
        t.append("Cash-flow & waterfall modelling → structured credit, CLO, ABF, project & real-estate finance")
    if "loan_tape" in skills or "prepay_default" in skills:
        t.append("Loan-level credit analytics → credit risk, underwriting, rating agency, private credit")
    if "irr_returns" in skills:
        t.append("Return attribution / pricing to target IRR → investing roles (credit funds, ABF, PE-style credit)")
    if "rating_agency" in skills:
        t.append("Rating-agency engagement → rating agency analyst, DCM/securitisation execution")
    if "python" in skills and "automation" in skills:
        t.append("Python automation → analytics, quant-adjacent, data-driven credit platforms")
    if "trustee" in low or "cash manager" in low:
        t.append("Transaction execution with trustees/cash managers → securitisation execution & agency roles")
    if "physics" in low:
        t.append("Quantitative degree (Theoretical Physics) → quantitative analysis and modelling roles")
    return t


def store_cv(filename: str, data: bytes, label: str | None = None, make_primary: bool = True) -> dict:
    mime = validate_upload(filename, data)
    text = extract_text(data, mime)
    if len(text.strip()) < 200:
        raise UploadError("Could not extract text from CV (scanned image?). Upload a text-based PDF or DOCX.")
    sha = hashlib.sha256(data).hexdigest()
    existing = db.q1("SELECT id FROM cv_documents WHERE sha256=?", (sha,))
    stored_name = secrets.token_hex(12) + (".pdf" if mime.endswith("pdf") else ".docx")
    if not existing:
        path = config.UPLOAD_DIR / stored_name
        path.write_bytes(data)
        os.chmod(path, 0o400)  # original is read-only, never overwritten
    with db.tx() as c:
        if make_primary:
            c.execute("UPDATE cv_documents SET is_primary=0")
        if existing:
            cid = existing["id"]
            if make_primary:
                c.execute("UPDATE cv_documents SET is_primary=1 WHERE id=?", (cid,))
        else:
            cur = c.execute("INSERT INTO cv_documents(filename,stored_name,sha256,mime,size,text,uploaded_at,is_primary,label)"
                            " VALUES(?,?,?,?,?,?,?,?,?)",
                            (os.path.basename(filename)[:200], stored_name, sha, mime, len(data), text, db.now(),
                             1 if make_primary else 0, label or "Original CV"))
            cid = cur.lastrowid
    if make_primary:
        rebuild_profile_from_cv(cid)
    db.audit("cv.upload", f"{filename} sha={sha[:12]} primary={make_primary}")
    return db.q1("SELECT id,filename,sha256,size,uploaded_at,is_primary,label FROM cv_documents WHERE id=?", (cid,))


USER_FIELDS = ("career_objectives", "geography", "target_levels", "work_authorisation", "notice_period",
               "salary_expectation", "excluded_employers")


def rebuild_profile_from_cv(cv_id: int) -> dict:
    row = db.q1("SELECT text FROM cv_documents WHERE id=?", (cv_id,))
    parsed = parse_profile(row["text"])
    old = get_profile()
    # Preserve anything the user has confirmed/edited.
    for f in USER_FIELDS:
        if old and f in old and old[f].get("provenance") == "verified":
            parsed[f] = old[f]
    if old and old.get("user_notes"):
        parsed["user_notes"] = old["user_notes"]
    save_profile(parsed)
    return parsed


def get_profile() -> dict | None:
    r = db.q1("SELECT data FROM candidate_profile WHERE id=1")
    return json.loads(r["data"]) if r else None


def save_profile(p: dict) -> None:
    with db.tx() as c:
        c.execute("INSERT INTO candidate_profile(id,data,updated_at) VALUES(1,?,?) "
                  "ON CONFLICT(id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at",
                  (json.dumps(p), db.now()))


def primary_cv() -> dict | None:
    return db.q1("SELECT * FROM cv_documents WHERE is_primary=1 ORDER BY id DESC LIMIT 1")


def cv_bullets(profile: dict) -> list[dict]:
    """Flatten verified CV evidence for matching/packaging."""
    out = []
    for r in profile.get("employment", []):
        for b in r.get("bullets", []):
            out.append({"source": f"{r['employer']} — {r.get('title') or ''}".strip(" —"), "text": b})
    for p in profile.get("projects", []):
        for b in p.get("bullets", []):
            out.append({"source": f"Project: {p['name']}", "text": b})
    return out
