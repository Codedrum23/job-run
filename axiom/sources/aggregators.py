"""Keyword aggregators with official APIs (free keys). Queries come from Settings, not a fixed list."""
from __future__ import annotations

import os
import time
from datetime import datetime

from .. import db
from ..taxonomy import DEFAULT_QUERIES
from .base import Adapter, RawJob, SourceNotConfigured, html_to_text


def _queries(cfg) -> list[str]:
    return cfg.get("queries") or db.get_setting("discovery_queries", DEFAULT_QUERIES)


class Reed(Adapter):
    """https://www.reed.co.uk/developers/jobseeker — free API key, HTTP Basic (key as username)."""
    kind = "reed"
    requires = ("REED_API_KEY",)

    def fetch(self):
        key = os.environ.get("REED_API_KEY")
        if not key:
            raise SourceNotConfigured("REED_API_KEY not set — register free at reed.co.uk/developers")
        out, seen = [], set()
        for qy in _queries(self.cfg):
            r = self.get("https://www.reed.co.uk/api/1.0/search", auth=(key, ""),
                         params={"keywords": qy, "locationName": "London", "distanceFromLocation": 15,
                                 "resultsToTake": 100})
            for j in r.json().get("results", []):
                jid = str(j["jobId"])
                if jid in seen:
                    continue
                seen.add(jid)
                sal = None
                if j.get("minimumSalary"):
                    sal = f"£{int(j['minimumSalary']):,}" + (f"–£{int(j['maximumSalary']):,}" if j.get("maximumSalary") else "")
                out.append(RawJob(
                    external_id=jid, title=j.get("jobTitle", "").strip(), employer=j.get("employerName") or "Unknown",
                    location=j.get("locationName", ""), url=j.get("jobUrl", ""),
                    description=html_to_text(j.get("jobDescription")), posted_at=_dmy(j.get("date")),
                    deadline=_dmy(j.get("expirationDate")), salary=sal, direct=False))
            time.sleep(0.5)
        # Fetch full descriptions only for unseen vacancies (incremental), capped.
        n = 0
        for job in out:
            if job.external_id in self.known_ids or n >= 40:
                continue
            try:
                d = self.get(f"https://www.reed.co.uk/api/1.0/jobs/{job.external_id}", auth=(key, "")).json()
                job.description = html_to_text(d.get("jobDescription")) or job.description
                job.url = d.get("externalUrl") or job.url
                job.direct = bool(d.get("externalUrl"))
                n += 1
            except Exception:
                pass
        return out


class Adzuna(Adapter):
    """https://developer.adzuna.com — free app_id/app_key."""
    kind = "adzuna"
    requires = ("ADZUNA_APP_ID", "ADZUNA_APP_KEY")

    def fetch(self):
        aid, akey = os.environ.get("ADZUNA_APP_ID"), os.environ.get("ADZUNA_APP_KEY")
        if not (aid and akey):
            raise SourceNotConfigured("ADZUNA_APP_ID / ADZUNA_APP_KEY not set — register free at developer.adzuna.com")
        out, seen = [], set()
        for qy in _queries(self.cfg):
            r = self.get("https://api.adzuna.com/v1/api/jobs/gb/search/1",
                         params={"app_id": aid, "app_key": akey, "what": qy, "where": "London",
                                 "results_per_page": 50, "max_days_old": 30, "content-type": "application/json"})
            for j in r.json().get("results", []):
                jid = str(j["id"])
                if jid in seen:
                    continue
                seen.add(jid)
                sal = None
                if j.get("salary_min"):
                    sal = f"£{int(j['salary_min']):,}" + (f"–£{int(j['salary_max']):,}" if j.get("salary_max") else "")
                    if j.get("salary_is_predicted") == "1":
                        sal += " (Adzuna estimate)"
                out.append(RawJob(
                    external_id=jid, title=html_to_text(j.get("title")), employer=(j.get("company") or {}).get("display_name") or "Unknown",
                    location=(j.get("location") or {}).get("display_name", ""), url=j.get("redirect_url", ""),
                    description=html_to_text(j.get("description")), posted_at=(j.get("created") or "")[:10] or None,
                    salary=sal, direct=False))
            time.sleep(0.5)
        return out


def _dmy(s):
    if not s:
        return None
    try:
        return datetime.strptime(s, "%d/%m/%Y").date().isoformat()
    except ValueError:
        return None
