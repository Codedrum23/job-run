"""Employer ATS adapters — official public job-board APIs."""
from __future__ import annotations

import re
import time
from datetime import date, timedelta

from .base import Adapter, RawJob, SourceError, html_to_text, iso_from_ms


class Greenhouse(Adapter):
    """https://developers.greenhouse.io/job-board.html (public Job Board API)."""
    kind = "greenhouse"

    def fetch(self):
        token = self.cfg["token"]
        r = self.get(f"https://boards-api.greenhouse.io/v1/boards/{token}/jobs", params={"content": "true"})
        out = []
        for j in r.json().get("jobs", []):
            offices = ", ".join(o.get("name", "") for o in j.get("offices", []) or [])
            loc = (j.get("location") or {}).get("name", "")
            if offices and offices.lower() not in loc.lower():
                loc = f"{loc} | {offices}" if loc else offices
            out.append(RawJob(
                external_id=str(j["id"]), title=j.get("title", "").strip(), employer=self.source["employer"],
                location=loc, url=j.get("absolute_url", ""), description=html_to_text(j.get("content")),
                department=", ".join(d.get("name", "") for d in j.get("departments", []) or []),
                posted_at=(j.get("first_published") or "")[:10] or None))
        return out


class Lever(Adapter):
    """https://github.com/lever/postings-api (public Postings API)."""
    kind = "lever"

    def fetch(self):
        token = self.cfg["token"]
        host = self.cfg.get("host", "api.lever.co")
        r = self.get(f"https://{host}/v0/postings/{token}", params={"mode": "json"})
        out = []
        for j in r.json():
            cat = j.get("categories") or {}
            locs = [cat.get("location") or ""] + list(cat.get("allLocations") or [])
            lists = "\n".join(f"{l.get('text','')}\n{html_to_text(l.get('content',''))}" for l in j.get("lists", []) or [])
            desc = "\n\n".join(x for x in [j.get("descriptionPlain", ""), lists, j.get("additionalPlain", "")] if x)
            sal = j.get("salaryRange") or {}
            out.append(RawJob(
                external_id=j["id"], title=j.get("text", "").strip(), employer=self.source["employer"],
                location=" | ".join(dict.fromkeys(l for l in locs if l)), url=j.get("hostedUrl") or j.get("applyUrl", ""),
                description=desc[:40000], department=" / ".join(x for x in [cat.get("department"), cat.get("team")] if x),
                posted_at=iso_from_ms(j.get("createdAt")),
                salary=(f"{sal.get('currency','')} {sal.get('min')}–{sal.get('max')} {sal.get('interval','')}".strip()
                        if sal.get("min") else None)))
        return out


class Ashby(Adapter):
    """https://developers.ashbyhq.com/docs/public-job-posting-api"""
    kind = "ashby"

    def fetch(self):
        token = self.cfg["token"]
        r = self.get(f"https://api.ashbyhq.com/posting-api/job-board/{token}", params={"includeCompensation": "true"})
        out = []
        for j in r.json().get("jobs", []):
            if j.get("isListed") is False:
                continue
            locs = [j.get("location") or ""] + [s.get("location", "") for s in j.get("secondaryLocations") or []]
            comp = (j.get("compensation") or {}).get("compensationTierSummary")
            out.append(RawJob(
                external_id=j["id"], title=j.get("title", "").strip(), employer=self.source["employer"],
                location=" | ".join(dict.fromkeys(l for l in locs if l)), url=j.get("jobUrl") or j.get("applyUrl", ""),
                description=(j.get("descriptionPlain") or html_to_text(j.get("descriptionHtml")))[:40000],
                department=" / ".join(x for x in [j.get("department"), j.get("team")] if x),
                posted_at=(j.get("publishedAt") or "")[:10] or None, salary=comp))
        return out


class SmartRecruiters(Adapter):
    """https://developers.smartrecruiters.com/docs/posting-api (public Posting API)."""
    kind = "smartrecruiters"

    def fetch(self):
        cid = self.cfg["token"]
        out, offset = [], 0
        while True:
            r = self.get(f"https://api.smartrecruiters.com/v1/companies/{cid}/postings",
                         params={"limit": 100, "offset": offset, "city": self.cfg.get("city", "London")})
            data = r.json()
            for j in data.get("content", []):
                loc = j.get("location") or {}
                jid = j["id"]
                desc = ""
                if jid not in self.known_ids:
                    try:
                        d = self.get(f"https://api.smartrecruiters.com/v1/companies/{cid}/postings/{jid}").json()
                        secs = (d.get("jobAd") or {}).get("sections") or {}
                        desc = "\n\n".join(html_to_text((secs.get(k) or {}).get("text")) for k in
                                           ("companyDescription", "jobDescription", "qualifications", "additionalInformation"))
                    except SourceError:
                        pass
                out.append(RawJob(
                    external_id=jid, title=j.get("name", "").strip(), employer=self.source["employer"],
                    location=", ".join(x for x in [loc.get("city"), loc.get("country", "").upper()] if x),
                    url=f"https://jobs.smartrecruiters.com/{cid}/{jid}", description=desc,
                    department=(j.get("department") or {}).get("label", ""),
                    posted_at=(j.get("releasedDate") or "")[:10] or None))
            offset += 100
            if offset >= data.get("totalFound", 0) or offset > 1000:
                break
        return out


_POSTED = re.compile(r"posted\s+(today|yesterday|(\d+)\+?\s+days?\s+ago)", re.I)


def _workday_posted(s: str | None) -> str | None:
    if not s:
        return None
    m = _POSTED.search(s)
    if not m:
        return None
    if m.group(1).lower() == "today":
        d = 0
    elif m.group(1).lower() == "yesterday":
        d = 1
    else:
        if "+" in m.group(0):
            return None  # "30+ days ago" is not a real date
        d = int(m.group(2))
    return (date.today() - timedelta(days=d)).isoformat()


class Workday(Adapter):
    """Public Workday candidate-experience JSON that powers the employer's own careers site.
    Low volume: paginated listing + detail fetch only for vacancies not seen before."""
    kind = "workday"
    MAX_DETAILS = 60

    def fetch(self):
        host, tenant, site = self.cfg["host"], self.cfg["tenant"], self.cfg["site"]
        base = f"https://{host}/wday/cxs/{tenant}/{site}"
        out, offset, total = [], 0, None
        while True:
            r = self.post(f"{base}/jobs", json={"appliedFacets": {}, "limit": 20, "offset": offset,
                                                 "searchText": self.cfg.get("search", "London")})
            data = r.json()
            if total is None:
                total = data.get("total", 0)
            for j in data.get("jobPostings", []):
                path = j.get("externalPath", "")
                out.append(RawJob(external_id=path, title=j.get("title", "").strip(), employer=self.source["employer"],
                                  location=j.get("locationsText", ""), url=f"https://{host}/en-US/{site}{path}",
                                  posted_at=_workday_posted(j.get("postedOn"))))
            offset += 20
            if offset >= min(total or 0, 400) or not data.get("jobPostings"):
                break
            time.sleep(0.4)
        details = 0
        for job in out:
            if job.external_id in self.known_ids or details >= self.MAX_DETAILS:
                continue
            if "london" not in job.location.lower() and "location" not in job.location.lower():
                continue
            try:
                d = self.get(f"{base}{job.external_id}").json().get("jobPostingInfo", {})
                job.description = html_to_text(d.get("jobDescription"))
                job.location = d.get("location") or job.location
                if d.get("additionalLocations"):
                    job.location += " | " + " | ".join(d["additionalLocations"])
                job.posted_at = d.get("startDate") or job.posted_at
                job.url = d.get("externalUrl") or job.url
                details += 1
                time.sleep(0.3)
            except SourceError:
                continue
        return out
