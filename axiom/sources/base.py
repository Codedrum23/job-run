"""Adapter contract. Each adapter returns RawJob dicts; the scanner handles filtering, dedup and scoring.

Adding a source type = subclass Adapter, implement fetch(), register in sources/__init__.py.
Adapters must only use official APIs / public job feeds. No CAPTCHA bypass, no authenticated scraping.
"""
from __future__ import annotations

import html
import re
import time
from dataclasses import dataclass, field

import requests
from bs4 import BeautifulSoup

from .. import config


class SourceError(Exception):
    """Raised when a source cannot be scanned. Message is shown in Source Intelligence."""


class SourceNotConfigured(SourceError):
    pass


@dataclass
class RawJob:
    external_id: str
    title: str
    employer: str
    location: str = ""
    url: str = ""                  # application / posting URL
    description: str = ""          # plain text only
    department: str = ""
    posted_at: str | None = None   # ISO date if the source states it
    salary: str | None = None
    deadline: str | None = None
    direct: bool = True            # True when URL is the employer's own ATS
    extra: dict = field(default_factory=dict)


class Adapter:
    kind = "base"
    requires: tuple[str, ...] = ()

    def __init__(self, source: dict, cfg: dict, known_ids: set[str] | None = None):
        self.source = source
        self.cfg = cfg
        self.known_ids = known_ids or set()
        self.session = requests.Session()
        self.session.headers.update({"User-Agent": config.USER_AGENT, "Accept": "application/json"})
        self.requests_made = 0

    # -- helpers ---------------------------------------------------------
    def get(self, url, **kw):
        return self._req("GET", url, **kw)

    def post(self, url, **kw):
        return self._req("POST", url, **kw)

    def _req(self, method, url, retries=2, **kw):
        kw.setdefault("timeout", config.HTTP_TIMEOUT)
        last = None
        for attempt in range(retries + 1):
            self.requests_made += 1
            try:
                r = self.session.request(method, url, **kw)
            except requests.RequestException as e:
                last = SourceError(f"Network error: {type(e).__name__}: {str(e)[:160]}")
                time.sleep(1.5 * (attempt + 1))
                continue
            if r.status_code == 429:
                last = SourceError("Rate limited by source (HTTP 429) — will retry next scan")
                time.sleep(3 * (attempt + 1))
                continue
            if r.status_code in (401, 403):
                raise SourceError(f"Access denied (HTTP {r.status_code}) — source restricts automated access")
            if r.status_code == 404:
                raise SourceError("Board not found (HTTP 404) — token/tenant may have changed")
            if r.status_code >= 500:
                last = SourceError(f"Source server error HTTP {r.status_code}")
                time.sleep(2)
                continue
            if r.status_code >= 400:
                raise SourceError(f"HTTP {r.status_code}: {r.text[:160]}")
            return r
        raise last or SourceError("Unknown error")

    def fetch(self) -> list[RawJob]:  # pragma: no cover
        raise NotImplementedError


def html_to_text(s: str | None) -> str:
    if not s:
        return ""
    s = html.unescape(s)
    if "<" in s:
        soup = BeautifulSoup(s, "lxml")
        for br in soup.find_all(["br"]):
            br.replace_with("\n")
        for li in soup.find_all("li"):
            li.insert_before("\n• ")
        for blk in soup.find_all(["p", "div", "h1", "h2", "h3", "h4", "ul", "ol"]):
            blk.insert_after("\n")
        s = soup.get_text()
    s = re.sub(r"[ \t\xa0]+", " ", s)
    s = re.sub(r"\n\s*\n+", "\n\n", s)
    return s.strip()[:40000]


def iso_from_ms(ms) -> str | None:
    if not ms:
        return None
    from datetime import datetime, timezone
    return datetime.fromtimestamp(int(ms) / 1000, tz=timezone.utc).date().isoformat()
