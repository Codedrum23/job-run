"""Explainable, deterministic compatibility scoring (0-100).

Components (weights sum to 100):
  domain        25  asset class / business alignment to CV evidence
  function      15  front office (structuring, investing, origination, financing) vs middle/back office
  seniority     18  title level + stated years vs candidate's full-time experience
  technical     12  skills the JD asks for that the CV evidences
  transactions  15  JD deal/structure vocabulary that matches CV deal experience
  eligibility    5  hard requirements (languages, clearances, charters) — deductions
  strategic     10  employer value for a buy-side / IB-structuring path
The score is a relative suitability indicator, not a probability of an offer.
"""
from __future__ import annotations

import re

from . import db
from .taxonomy import (BACK_OFFICE, CATEGORY_VALUE, DOMAINS, ELIGIBILITY, FRONT_OFFICE_STRONG, FUNCTION_FIT,
                       FUNCTION_LABEL, MIDDLE_OFFICE, OFF_UNIVERSE_TITLE, SENIORITY, SIDE, SKILLS)

# Bump whenever scoring rules change: existing vacancies are re-scored automatically on next start.
SCORING_VERSION = 5
WEIGHTS = dict(domain=25, function=15, seniority=18, technical=12, transactions=15, eligibility=5, strategic=10)
DEFAULT_THRESHOLDS = {"exceptional": 90, "strong": 75, "credible": 60, "stretch": 40}

DEAL_TERMS = {
    "waterfall": "waterfall", "securiti": "securitisation", "warehouse": "warehouse facilities",
    "forward flow": "forward flow", "forward-flow": "forward flow", "rating agenc": "rating agencies",
    "investor report": "investor reporting", "irr": "IRR", "loan tape": "loan tapes", "loan-level": "loan-level data",
    "loan level": "loan-level data", "cash flow": "cash-flow modelling", "cash-flow": "cash-flow modelling",
    "collateral": "collateral analysis", "cpr": "CPR", "cdr": "CDR", "prepayment": "prepayments",
    "structuring": "structuring", "trustee": "trustees", "advance rate": "advance rates",
    "borrowing base": "borrowing base", "credit enhancement": "credit enhancement", "trigger": "performance triggers",
    "tranche": "tranching", "portfolio acquisition": "portfolio acquisitions", "refinanc": "refinancing",
    "amortis": "amortisation", "amortiz": "amortisation", "funding facilit": "funding facilities",
    "senior notes": "senior notes", "stress": "stress scenarios", "pricing": "pricing",
}
ASSET_CLASSES = [
    ("CLO", r"\bclos?\b|collateral(?:ised|ized) loan"), ("RMBS", r"\brmbs\b|residential mortgage"),
    ("CMBS", r"\bcmbs\b"), ("ABS", r"\babs\b|asset[- ]backed"), ("Consumer credit", r"consumer (?:credit|loan|lending)"),
    ("Student loans", r"student loan"), ("Auto", r"\bauto (?:loan|abs|lease)"), ("SME lending", r"\bsme\b"),
    ("Mortgages", r"mortgage"), ("Real estate debt", r"real estate (?:debt|finance|lending)|\bcre\b"),
    ("Infrastructure", r"infrastructure"), ("Data centres", r"data cent(?:re|er)"), ("Fund finance", r"fund finance|nav (?:facilit|lending)"),
    ("Leveraged loans", r"leveraged (?:loan|finance)"), ("Private credit", r"private (?:credit|debt)|direct lending"),
    ("Investment grade", r"investment[- ]grade"), ("High yield", r"high[- ]yield"), ("SRT", r"significant risk transfer|\bsrt\b"),
]
_NUMW = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
         "ten": 10, "eleven": 11, "twelve": 12, "fifteen": 15}
_NUM = r"(\d{1,2}|" + "|".join(_NUMW) + r")"
YEARS_RE = re.compile(
    r"(?:(?:at least|minimum(?: of)?|min\.?|over|more than|>|≥)\s*)?" + _NUM +
    r"\s*(?:\+|plus)?\s*(?:\(?\s*(?:-|–|—|to)\s*" + _NUM + r"\s*\)?)?\s*\+?\s*(?:years?|yrs?)(?:'|’)?(?![\w-])", re.I)
# Words after "N years" that make it a candidate requirement ("5+ years in credit", "3 years as a trader", "of experience").
_REQ_AFTER = re.compile(r"^\W{0,3}(?:of\s+)?(?:[\w\-/&’']+\s+){0,4}?(?:experience|exp\b)|^\W{0,3}(?:in|within|as|at|on|working|work|post|out of|"
                        r"of\s+(?:private|investment|banking|credit|structured|relevant|proven|professional|prior|direct|hands|"
                        r"buy|sell|trading|financial|industry|work|leveraged|fixed|equity|quant))\b", re.I)
# Phrases about the employer / benefits / age, never a requirement.
_NOT_REQ = re.compile(r"years? old|year olds|sabbatical|after \d+ years|years? after|in the last|over the (?:last|past)|"
                      r"track record|anniversar|founded|history|heritage|we've|we have|has grown|for over|been (?:in|around)|"
                      r"\\bour (?:firm|company|team|business|platform|group|founders?)\\b|(?:firm|company|business|group) has|"
                      r"\\bvest(?:ing|ed)?\\b|tenure|fixed[- ]term|contract|programme|program\b|rotation|maternity|parental|leave", re.I)
# Experience tolerance vs the candidate's full-time years.
YEARS_OK_GAP = 1.5       # e.g. 1.7y candidate: asks of up to ~3y are fine
YEARS_STRETCH_GAP = 2.5  # asks of ~4y: stretch (capped 60); beyond: out of reach (capped 35, Skip)


def age_days(posted_at: str | None, today=None) -> int | None:
    """Days since the employer published the vacancy (None if the source didn't say)."""
    if not posted_at:
        return None
    from datetime import date
    try:
        d = date.fromisoformat(str(posted_at)[:10])
    except ValueError:
        return None
    return max(0, ((today or date.today()) - d).days)


def within_window(posted_at: str | None, first_seen_at: str | None, days: int | None,
                  baseline: str | None = None) -> bool:
    """Visibility window on posting age (days falsy/0 = no limit).
    Undated listings count only if Axiom saw them appear after its first-ever scan (`baseline` date) —
    anything already present on day one may be arbitrarily old, so it is treated as outside the window."""
    if not days:
        return True
    a = age_days(posted_at)
    if a is None:
        if not first_seen_at or (baseline and str(first_seen_at)[:10] <= str(baseline)[:10]):
            return False
        a = age_days(first_seen_at)
    return a is not None and a <= int(days)


def freshness_penalty(age: int | None) -> int:
    """Priority = fit score − penalty. Fit stays a pure suitability measure; this only orders the to-do list.
    Older postings are more likely evergreen talent pools or near-filled."""
    if age is None:
        return 5
    return 0 if age <= 14 else 3 if age <= 30 else 7 if age <= 60 else 12 if age <= 90 else 20


def priority(score: int | None, posted_at: str | None) -> int:
    return (score or 0) - freshness_penalty(age_days(posted_at))


def thresholds() -> dict:
    return {**DEFAULT_THRESHOLDS, **(db.get_setting("thresholds", {}) or {})}


def label_for(score: int, th: dict | None = None) -> str:
    th = th or thresholds()
    if score >= th["exceptional"]:
        return "Exceptional"
    if score >= th["strong"]:
        return "Strong"
    if score >= th["credible"]:
        return "Credible"
    if score >= th["stretch"]:
        return "Stretch"
    return "Low"


def _count(text: str, term: str) -> int:
    t = term.strip()
    if len(t) <= 4:  # short acronyms need word boundaries (abs, clo, dcm)
        return len(re.findall(rf"(?<![a-z]){re.escape(t)}(?![a-z])", text))
    return text.count(t)


def detect_seniority(title: str) -> tuple[str | None, str | None, float]:
    t = title.lower()
    for key, label, pats, fit in SENIORITY:
        if any(re.search(p, t) for p in pats):
            return key, label, fit
    return None, None, 0.65


def classify_function(title: str, department: str = "") -> str:
    t = f" {title.lower()} "
    d = f" {(department or '').lower()} "
    strong = any(k in t for k in FRONT_OFFICE_STRONG)
    if any(k in t for k in BACK_OFFICE):
        return "back"
    if any(k in t for k in MIDDLE_OFFICE):
        # e.g. "Assistant Controller — CLO Products": the control term wins; product name is not the function.
        return "middle"
    if strong:
        return "front"
    if re.search(r"\b(quant(itative)? (research|analyst|strategist)|research analyst)", t):
        return "front_adjacent"
    if any(k in d for k in FRONT_OFFICE_STRONG) and not any(k in d for k in MIDDLE_OFFICE + BACK_OFFICE):
        return "front"
    if any(k in d for k in MIDDLE_OFFICE):
        return "middle"
    if any(k in d for k in BACK_OFFICE):
        return "back"
    return "unclear"


def years_required(text: str) -> tuple[int | None, str | None]:
    """Smallest candidate-experience requirement stated in the advert (lower bound of ranges), per line."""
    best = None
    for line in re.split(r"[\n•▪●]|(?<=[.;])\s+", text or ""):
        for m in YEARS_RE.finditer(line):
            lo = m.group(1).lower()
            lo = _NUMW.get(lo, None) if not lo.isdigit() else int(lo)
            if lo is None or lo > 25:
                continue
            window = line[max(0, m.start() - 40): m.end() + 40]
            if _NOT_REQ.search(window):
                continue
            if not _REQ_AFTER.search(line[m.end(): m.end() + 70]):
                continue
            snippet = line[m.start(): m.end() + 45].strip()
            if best is None or lo < best[0]:
                best = (lo, re.sub(r"\s+", " ", snippet)[:70])
    return best if best else (None, None)


class Matcher:
    def __init__(self, profile: dict | None):
        self.profile = profile or {}
        self.th = thresholds()
        self.cand_skills = {s["key"] for s in self.profile.get("skills_detected", [])}
        self.years = float((self.profile.get("experience_years_fulltime") or {}).get("value") or 0)
        ev = (self.profile.get("domain_evidence") or {}).get("value") or {}
        self.domain_evidence = ev
        from .cv import cv_bullets
        self.bullets = cv_bullets(self.profile) if self.profile else []
        self.cv_text = " ".join(b["text"] for b in self.bullets).lower()
        excl = (self.profile.get("excluded_employers") or {}).get("value") or []
        self.excluded = {e.lower().replace(" ltd", "").strip() for e in excl if e}

    def affinity(self, dkey: str) -> float:
        base = DOMAINS[dkey]["affinity"]
        ev = self.domain_evidence.get(dkey, 0)
        if not self.profile:
            return base
        return min(1.0, base + (0.06 if ev >= 8 else 0.03 if ev >= 3 else -0.05 if ev == 0 else 0))

    def score(self, job: dict, category: str | None = None) -> dict:
        title = job.get("title") or ""
        tl = title.lower()
        body = " ".join([title, job.get("department") or "", job.get("description") or ""]).lower()
        body = re.sub(r"\s+", " ", body)

        # --- domain -----------------------------------------------------
        dom_scores = {}
        for k, d in DOMAINS.items():
            th_ = sum(1 for t in d["title"] if _count(f" {tl} ", t))
            bh = sum(min(3, _count(body, t)) for t in d["body"])
            presence = min(1.0, (3 * th_ + bh) / 7)
            dom_scores[k] = presence
        ranked = sorted(dom_scores, key=lambda k: dom_scores[k] * self.affinity(k), reverse=True)
        primary = ranked[0]
        domain_val = dom_scores[primary] * self.affinity(primary)
        # secondary domains add a little breadth
        domain_val = min(1.0, domain_val + 0.15 * sum(dom_scores[k] * self.affinity(k) for k in ranked[1:3]))
        core_title = any(_count(f" {tl} ", t) for d in DOMAINS.values() for t in d["title"] if d["affinity"] >= 0.9)
        off_universe = any(t in f" {tl} " for t in OFF_UNIVERSE_TITLE) and not core_title
        if dom_scores[primary] < 0.15:
            primary = None

        # --- seniority ---------------------------------------------------
        skey, slabel, sfit = detect_seniority(title)
        yreq, ytext = years_required(body)
        yfit = None
        if yreq is not None:
            gap = yreq - self.years
            yfit = 1.0 if gap <= 0.5 else 0.8 if gap <= YEARS_OK_GAP else 0.4 if gap <= YEARS_STRETCH_GAP else 0.0
        seniority_val = sfit if yfit is None else 0.55 * sfit + 0.45 * yfit

        # --- technical ---------------------------------------------------
        req = {k for k, (_, pats) in SKILLS.items() if any(_count(body, p) for p in pats)}
        have = req & self.cand_skills
        missing = sorted(req - self.cand_skills)
        technical_val = (len(have) / len(req)) if req else 0.4

        # --- transactions --------------------------------------------------
        jd_terms = {lbl for term, lbl in DEAL_TERMS.items() if term in body}
        cv_terms = {lbl for term, lbl in DEAL_TERMS.items() if term in self.cv_text}
        deal_match = sorted(jd_terms & cv_terms)
        trans_val = min(1.0, len(deal_match) / 4) if jd_terms else 0.1

        # --- eligibility ---------------------------------------------------
        elig_flags, material = [], 0
        for kind, pat, label in ELIGIBILITY:
            m = re.search(pat, body, re.I)
            if not m:
                continue
            snippet = m.group(0)
            if kind == "visa":
                auth = (self.profile.get("work_authorisation") or {})
                ok = auth.get("provenance") == "verified" and auth.get("value") and "sponsor" not in str(auth.get("value")).lower()
                elig_flags.append({"label": label, "evidence": snippet,
                                   "material": False if ok else None,
                                   "note": "Your right to work is confirmed" if ok else "Confirm your UK right-to-work status in Profile"})
                continue
            if "cfa" in snippet.lower():
                if re.search(r"cfa[^.]{0,40}(progress|candidate|pursuing|desirable|preferred|plus|advantage)", body):
                    continue
                elig_flags.append({"label": label, "evidence": snippet, "material": False,
                                   "note": "Charter mentioned; you have Level I — usually acceptable at analyst level"})
                continue
            if re.search(r"(desirable|preferred|advantage|a plus|nice to have)", body[max(0, m.start() - 80): m.end() + 80]):
                elig_flags.append({"label": label, "evidence": snippet, "material": False, "note": "Stated as preferred, not mandatory"})
                continue
            material += 1
            elig_flags.append({"label": label, "evidence": snippet, "material": True, "note": "Not evidenced on your CV"})
        eligibility_val = max(0.0, 1 - 0.6 * material)

        # --- function (front / middle / back office) -----------------------
        fclass = classify_function(title, job.get("department") or "")
        function_val = FUNCTION_FIT[fclass]
        focus = db.get_setting("function_focus", "front_office")

        # --- strategic ---------------------------------------------------
        strat_val = CATEGORY_VALUE.get(category or "other", 0.5) * (0.4 + 0.6 * domain_val)

        comps = dict(domain=domain_val, function=function_val, seniority=seniority_val, technical=technical_val,
                     transactions=trans_val, eligibility=eligibility_val, strategic=strat_val)
        raw = sum(WEIGHTS[k] * v for k, v in comps.items())
        caps = []
        caps_soft = []  # seniority stretch notes: shown as gaps but not material
        if off_universe:
            raw = min(raw, 25); caps.append("Role is outside the finance search universe (title signals non-finance function)")
        if skey == "intern":
            raw = min(raw, 35); caps.append("Internship / placement — below your level")
        credit_presence = max(dom_scores[k] for k in ("securitisation", "structured_credit", "abf_private_credit",
                                                       "dcm_financing", "real_assets_debt", "credit_research", "fixed_income_pm"))
        if credit_presence < 0.25 and not off_universe:
            raw = min(raw, 58)
            caps.append("Little credit / structured-finance content — off the buy-side credit & IB structuring target")
        if focus == "front_office" and fclass in ("middle", "back") and not off_universe:
            raw = min(raw, 50 if fclass == "middle" else 35)
            caps.append(f"{FUNCTION_LABEL[fclass]} role — outside your front-office target (buy-side / IB structuring)")
        too_senior = False
        if yreq is not None and self.profile:
            ygap = yreq - self.years
            if ygap > YEARS_STRETCH_GAP:
                raw = min(raw, 35); too_senior = True
                caps.append(f"Asks for {ytext.split(' exp')[0].strip()} vs your ~{self.years:g}y full-time — out of reach for now")
            elif ygap > YEARS_OK_GAP:
                raw = min(raw, 60)
        if skey == "vp":
            raw = min(raw, 35); too_senior = True; caps.append(f"{slabel} — typically 6+ years; out of reach at your level")
        if skey in ("md", "director"):
            raw = min(raw, 20); too_senior = True; caps.append(f"{slabel} — materially above your experience")
        if skey in ("senior", "manager") and yreq is None:
            raw = min(raw, 52)
            gaps_extra = f"{slabel} title with no stated years — these usually want 4–6+ years"
            caps_soft.append(gaps_extra)
        if domain_val < 0.12 and not off_universe:
            raw = min(raw, 45); caps.append("Little evidence of credit / capital-markets content in the description")
        if material >= 2:
            raw = min(raw, 45)
        score = int(round(max(0, min(100, raw))))

        # --- explanation ---------------------------------------------------
        why, gaps = [], []
        if primary:
            why.append(f"{DOMAINS[primary]['label']} role — {'core' if self.affinity(primary) >= 0.85 else 'adjacent'} to your ABS / structured funding experience")
        if fclass == "front":
            why.append(f"Front-office seat{' on the buy-side' if SIDE.get(category or '') == 'Buy-side' else ' in IB / sell-side' if SIDE.get(category or '') == 'Sell-side' else ''}")
        if deal_match:
            why.append("Deal vocabulary you have done hands-on: " + ", ".join(deal_match[:8]))
        if have:
            why.append("Skills evidenced on CV: " + ", ".join(SKILLS[k][0] for k in sorted(have)))
        if skey and sfit >= 0.8:
            why.append(f"Level fits: {slabel}")
        if yreq is not None:
            if yfit >= 0.75:
                why.append(f"Experience ask ('{ytext}') is within reach of your ~{self.years:g}y full-time")
            else:
                if yfit > 0:
                    gaps.append({"gap": f"Experience ask '{ytext}' vs your ~{self.years:g}y full-time",
                                 "material": False, "note": "Stretch — offset with depth of ABS model ownership and live deal work"})
        if skey and sfit < 0.5:
            gaps.append({"gap": f"Seniority: {slabel}", "material": sfit < 0.3, "note": "Title level above/below target band"})
        for k in missing:
            gaps.append({"gap": f"{SKILLS[k][0]} requested — not on CV", "material": k in ("accounting", "intex") and False,
                         "note": "Learnable / mention adjacent experience" if k not in ("accounting",) else "Professional qualification gap"})
        for f in elig_flags:
            gaps.append({"gap": f"{f['label']}: “{f['evidence']}”", "material": f["material"], "note": f["note"]})
        for c in caps:
            gaps.append({"gap": c, "material": True, "note": ""})
        for c in caps_soft:
            gaps.append({"gap": c, "material": False, "note": "Check the advert/recruiter for the real level before investing time"})

        evidence = self._evidence(body)
        material_gaps = any(g["material"] for g in gaps)
        if score >= self.th["strong"] and not material_gaps:
            action = "Apply now"
        elif score >= self.th["credible"]:
            action = "Apply — tailor"
        elif score >= self.th["stretch"]:
            action = "Stretch — review"
        else:
            action = "Skip"
        if too_senior:
            action = "Too senior — skip"
        elif caps_soft and action.startswith("Apply"):
            action = "Stretch — review"
        emp_l = (job.get("employer") or "").lower()
        if any(e and e in emp_l for e in self.excluded):
            action = "Current employer"

        return {
            "score": score, "label": label_for(score, self.th), "action": action,
            "components": {k: round(v * WEIGHTS[k], 1) for k, v in comps.items()},
            "primary_domain": DOMAINS[primary]["label"] if primary else None,
            "function": fclass, "function_label": FUNCTION_LABEL[fclass], "side": SIDE.get(category or "", "Other"),
            "adjacent": bool(primary and self.affinity(primary) < 0.85 and score >= self.th["credible"]),
            "seniority": slabel, "years_required": ytext, "why": why, "gaps": gaps,
            "material_gaps": material_gaps, "evidence": evidence,
            "positioning": DOMAINS[primary]["hint"] if primary else "Position around modelling rigour and capital-markets execution.",
            "asset_classes": [a for a, p in ASSET_CLASSES if re.search(p, body)],
            "recommendation": _rec_text(action, score, material_gaps), "too_senior": too_senior,
        }

    def _evidence(self, body: str) -> list[dict]:
        toks = set(re.findall(r"[a-z]{4,}", body))
        scored = []
        for b in self.bullets:
            bt = set(re.findall(r"[a-z]{4,}", b["text"].lower()))
            ov = len(bt & toks)
            if ov:
                scored.append((ov, b))
        scored.sort(key=lambda x: -x[0])
        return [dict(b, overlap=o) for o, b in scored[:4]]


def _rec_text(action, score, material):
    return {
        "Apply now": "Recommended — strong fit with no material gaps identified.",
        "Apply — tailor": "Worth applying; tailor the CV to the domain points above." + (" Address the material gap explicitly." if material else ""),
        "Stretch — review": "Stretch — apply only if the role is strategically valuable; expect screening risk.",
        "Skip": "Not recommended on current evidence.",
        "Too senior — skip": "Not recommended — the role asks for materially more experience / seniority than you have today. Revisit in 2–3 years.",
        "Current employer": "Listed by your current employer — excluded from recommendations.",
    }.get(action, "")


def extract_fields(job: dict, detail: dict) -> dict:
    text = job.get("description") or ""
    quals = []
    for s in re.split(r"(?<=[.\n•])\s+", text):
        if re.search(r"\b(degree|cfa|acca|aca|qualification|bachelor|master|phd|mba)\b", s, re.I) and len(s) < 300:
            quals.append(s.strip(" •\n"))
    return {
        "seniority": detail.get("seniority"),
        "division": job.get("department") or detail.get("primary_domain"),
        "asset_class": ", ".join(detail.get("asset_classes") or []) or None,
        "qualifications": "\n".join(quals[:5]) or None,
        "experience_req": detail.get("years_required"),
    }
