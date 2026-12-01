# Axiom Careers

Personal recruitment intelligence & execution workspace with a light, minimal "liquid glass" UI (dark mode via
Appearance / `t`) and a command palette (`Ctrl+K`). Design rules: `DESIGN_SYSTEM.md` (mandatory for UI work). Discovers London vacancies from employer job boards,
scores them against your CV with an explainable engine, tracks your pipeline, and prepares approval-gated
application packages. Runs locally on your Mac. No paid services required.

---

## Install & launch (macOS)

Requirements: Python 3.10+ (`python3 --version`). Nothing else.

```bash
cd axiom-careers
./run.sh
```

First run creates `.venv/` and installs dependencies (~30s), then opens **http://127.0.0.1:8765**.
Stop with `Ctrl+C`. Data lives in `data/` and survives restarts.

First 3 minutes:
1. **Profile (6)** → upload your CV (PDF/DOCX). Confirm work authorisation, notice period, salary.
2. **Scan Now** (or `R`) → ~45s market scan across 58 boards.
3. **Radar (2)** → `j`/`k` to move, `Enter` to open analysis, `o` to open the application page, `s` shortlist, `p` prepare.

**Command palette** — `Ctrl+K` / `⌘K` or `:` (or the "Type a command" pill):
`JOBS clo` · `FIRM pimco` · `NEW` · `FRESH` · `STRONG` · `SCAN` · `PIPE` · `APR` · `SOURCES` · `CV` · `SYS` · `THEME` · `HELP`.
Typing anything else lists matching vacancies; Enter opens one.

**After `git pull`, restart the server** (`./run.sh restart`). If you forget, the app shows a red "Axiom needs a restart" banner.

Other commands:

```bash
./run.sh restart                 # stop any running Axiom and start the current version (use after git pull)
./run.sh stop                    # stop a running Axiom
./run.sh scan                    # headless scan (cron-able)
./run.sh import-cv ~/CV.pdf      # import CV from the terminal
./run.sh backup                  # snapshot to data/backups/
./run.sh restore data/backups/axiom-backup-YYYYMMDD-HHMMSS.zip   # server stopped
./run.sh set-password            # enable login (required before any non-localhost exposure)
./run.sh rescore                 # re-score everything after taxonomy edits
./run.sh serve --no-browser --port 8765
```

Tests: `.venv/bin/python -m pytest -q tests` (synthetic fixtures, isolated temp DB).

---

## Architecture

```
axiom/
  __main__.py        CLI (serve / scan / backup / restore / set-password / import-cv)
  web.py             FastAPI JSON API + static SPA; Pydantic validation on every write
  security.py        localhost-only, Host allowlist, CSRF header+Origin check, PBKDF2 auth, CSP
  db.py              SQLite (WAL), parameterised queries only, audit log
  cv.py              CV validation, text extraction, structured profile w/ provenance tags
  taxonomy.py        Domain knowledge: asset classes, skills, seniority, eligibility, discovery queries
  matching.py        Deterministic 0–100 compatibility engine + explanations
  scanner.py         Scan orchestration, London filter, dedup, close/stale lifecycle, scheduler
  registry.py        Seed registry: automated boards + manual-sweep institutions + recruiters
  applications.py    Pipeline, package generation, hash-bound approval, guided submission, exports
  ai.py              Optional Claude deep analysis (official SDK, injection-hardened)
  backup.py          Consistent SQLite snapshot + uploads/exports → zip; staged restore
  sources/           Adapter per source type (Greenhouse, Lever, Ashby, SmartRecruiters, Workday, Reed, Adzuna)
  static/            index.html, app.css (design tokens), app.js (vanilla JS, no build step, no CDN)
```

Data flow: `adapter.fetch()` → London filter → cross-source dedup (normalised employer + title + city, then fuzzy
title match; direct employer URL wins) → deterministic score → upsert → close vacancies missing from a
*successful* scan (only if no other source still lists them) → mark stale after N days unseen → per-source health log.

Incremental: unchanged postings are only touch-verified; Workday/Reed/SmartRecruiters detail calls are made only
for vacancies not seen before.

### Matching engine

Target: **front-office buy-side (private credit, ABF, structured credit, credit funds) and IB structuring / financing desks.**

| Component | Weight | What it measures |
|---|---|---|
| Domain | 25 | Asset class / business alignment vs CV evidence (securitisation, structured credit, ABF/private credit, DCM & financing desks, CRE/infra debt, FI investing…) |
| Function | 15 | Front office (structuring, investing, origination, financing, trading) vs middle office (risk, control, valuations, treasury) vs back office |
| Seniority | 18 | Title level + stated years vs your full-time experience |
| Technical | 12 | Skills requested that your CV evidences |
| Transactions | 15 | Deal vocabulary (waterfalls, warehouses, rating agencies, CPR/CDR, triggers…) you've done hands-on |
| Eligibility | 5 | Hard requirements (languages, clearance, qualifications) — deductions |
| Strategic | 10 | Employer value for the path: credit funds & IB 1.0 › asset managers › hedge funds › advisory › lenders › agencies › prop/fintech |

Caps: middle office ≤50 and back office ≤35 (when Role focus = front office; switch in Settings), little credit /
structured content ≤58, non-finance ≤25, intern ≤35, VP ≤35, Director/MD ≤20.

**Experience gate** (vs your full-time years, internships excluded): asks up to ~1.5y above you are fine; up to ~2.5y
above → capped 60 (Stretch); beyond that → capped 35 and marked *Skip* ("out of reach"), hidden at the default
Radar minimum of 40, labelled **Too senior — skip**. VP/Director/MD titles get the same treatment; "Senior …" or
"… Manager" titles with no stated years are capped in Stretch. The years reader handles digits and words ("two to five
years"), "5+ years in …", "as a …", ">2 years post-graduate", ranges (lower bound used), and ignores employer/benefit
phrases ("25-year track record", "sabbatical after 4 years", "18 years old"). Scores are recomputed after every scan
and automatically after an upgrade that changes the rules, so labels never go stale. Tolerances live in
`axiom/matching.py` (`YEARS_OK_GAP`, `YEARS_STRETCH_GAP`). Every vacancy is tagged with
**Side** (Buy-side / Sell-side / Lender / Prop trading / Agency / Fintech) and **Function**; Radar defaults to
"Front office only". Bands (editable in Settings):
90+ Exceptional · 75 Strong · 60 Credible · 40 Stretch · <40 Low. Stretch roles are never hidden.
"Adjacent" flags credible roles outside your core domain — the discovery engine for roles you hadn't considered.
**Score = relative suitability indicator, not offer probability.**

**Posting window (default 14 days).** Roles posted longer ago than *Settings › Posting age* are hidden everywhere:
Radar (default filter, override per view with "Any time"), Top opportunities, Posted this week and the headline counts.
Nothing is deleted — widen the window anytime (0 = no limit). Undated listings count only if Axiom saw them appear
after its first scan; anything undated that was already there on day one is treated as old.

**Posting date.** The fit score never uses posting age — it measures suitability only. Freshness is layered on top:
Radar has a colour-coded *Posted* column (green ≤7d · neutral ≤30d · amber ≤90d · grey older), a *Posted within*
filter and date sort; the Command Centre ranks *Top opportunities* by **priority = fit − freshness penalty**
(0 ≤14d · 3 ≤30d · 7 ≤60d · 12 ≤90d · 20 older · 5 if the source gives no date) and lists *Posted this week*.
Listings older than 90 days get a warning (often evergreen / talent-pool or close to filled). Discovery date is
tracked separately.

Edit `axiom/taxonomy.py` to tune domains/skills, then `./run.sh rescore`.

---

## Sources

**Automated (verified live 30 Nov 2026):** 58 boards via official public job APIs (~735 London roles per scan).

| Type | Employers |
|---|---|
| Greenhouse — credit / private markets | HPS, Redding Ridge (CLO), TPG (incl. ABF), EQT, StepStone (Private Debt), Lexington, Arini, Aksia, General Atlantic |
| Greenhouse — other | Man Group, Point72, Schonfeld, Squarepoint, AQR, Winton, ExodusPoint, Magnetar, Jane Street, Tower Research, Jump, IMC, Flow Traders, XTX, Virtu, Mako, HPS, General Atlantic, Rothesay, Monzo, Pagaya, Affirm, Ebury, GoCardless, Stripe, Coinbase, Ripple, B2C2, Flowdesk, dv01, Numerix, Carta, Nasdaq, Lincoln International |
| Ashby | Pemberton, Funding Circle, OakNorth, Wayflyer, Abound, Lendable, Zilch, Moneybox, Ramp, Plaid, 9fin |
| Greenhouse — lenders | Liberis, Capital on Tap |
| Lever | Zopa |
| Workday (public careers JSON) | BlackRock, PIMCO, Morgan Stanley |
| Aggregator APIs (free key) | Reed.co.uk, Adzuna UK — keyword queries editable in Settings |

**Manual sweep (106 active):** GS, JPM, Barclays, HSBC, Citi, DB, BNP, SocGen, UBS, Nomura, Mizuho, MUFG, SMBC, BofA,
NatWest, Lloyds, Santander, Lazard, Rothschild, Evercore, PJT, Big 4 debt advisory, Moody's, S&P, Fitch, KBRA,
DBRS, Scope, Intex, Blackstone, Apollo, KKR, Carlyle, Ares, Oaktree, Sixth Street, Blue Owl, Fortress,
Castlelake, ICG, Hayfin, Arcmont, Pemberton, TwentyFour, M&G, L&G, Pollen Street, OakNorth, Shawbrook,
Paragon, OSB, Funding Circle, iwoca, specialist recruiters (Selby Jennings, Dartmouth, Walker Hamill, …),
plus pre-filtered LinkedIn / eFinancialCareers / Indeed search links. These are **never reported as scanned** —
Source Intelligence shows a direct link and a "✓ Checked" button with last-checked date.

**Add employers:** Sources → Add source. Find the board token from the careers URL
(`job-boards.greenhouse.io/<token>`, `jobs.lever.co/<token>`, `jobs.ashbyhq.com/<token>`,
`<tenant>.wdN.myworkdayjobs.com/<site>`). It is tested immediately and failures show in red.

---

## Known limitations

- **LinkedIn, eFinancialCareers, Indeed**: no permitted API; scraping breaches ToS / CAPTCHAs → manual links only.
- **Most bulge-bracket banks** (GS, JPM, Barclays, Citi, HSBC…) run custom portals with no public feed → manual sweep.
- **Workday** tenants rate-limit (HTTP 429) on rapid repeat scans; Morgan Stanley returned 429 consistently from the
  build environment's cloud IP — expected to work from a residential IP. Failures are logged, never hidden; nothing is closed on a failed scan.
- **Reed / Adzuna** adapters are implemented to their official APIs but **untested against live data** (no keys in build env).
- **SmartRecruiters** adapter implemented; no seeded employer verified yet.
- **Publication date**: Greenhouse/Lever/Ashby give real dates; Workday gives relative ("Posted 3 days ago" → converted; "30+ days" left blank). Discovery date is always recorded separately.
- **Scheduler** runs only while the app is open. For scans with the app closed, use macOS `cron`/`launchd` with `./run.sh scan`.
- **Submission**: no automated submission in this release — guided workflow only (by design, see Phase 3).
- CV parsing is heuristic; check Profile after upload and correct via the confirm fields.

---

## Configuration

Settings (7) in the UI covers thresholds, scan times (default 07:30 & 13:30 local), stale window, locations,
UK-remote toggle, aggregator keyword queries, and API keys. Keys are written to `data/.env` (mode 0600) and
never returned by the API.

| Key | Purpose | Get it |
|---|---|---|
| `REED_API_KEY` | Reed aggregator | reed.co.uk/developers/jobseeker (free) |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | Adzuna aggregator | developer.adzuna.com (free) |
| `ANTHROPIC_API_KEY` | Optional AI deep analysis | console.anthropic.com |
| `AXIOM_AI_MODEL` | Override AI model (default `claude-opus-5-5`) | — |

AI is **off by default** and only runs when you click "Run AI analysis" on a single vacancy (result cached).
It sends CV bullets, skills and experience only — never your name, contact details or application answers.
The advert is wrapped as untrusted data, tag-escape attempts are neutralised, output is schema-constrained,
and the model has no tools: it cannot approve, submit or read anything.

Env vars: `AXIOM_DATA_DIR`, `AXIOM_HOST`, `AXIOM_PORT`, `AXIOM_ALLOWED_HOSTS` (comma list, for a reverse proxy),
`AXIOM_SECURE_COOKIE=1` (behind HTTPS).

---

## Security model

- Binds to 127.0.0.1. Refuses any other interface until `./run.sh set-password` is run.
- Host-header allowlist (DNS-rebinding), Origin check + `X-Axiom` header on every write (CSRF).
- PBKDF2-SHA256 (600k) password hash; HMAC-signed, HttpOnly, SameSite=Strict session cookie.
- CSP `default-src 'self'`, no inline script, `frame-ancestors 'none'`; all external text rendered via `textContent`;
  links restricted to http(s).
- Uploads: 10MB cap, extension + magic-byte check, random filename, stored 0400 (original never modified).
- Approval bound to SHA-256 of exact package (employer, vacancy, URL, CV version, letter, answers). Any edit voids it.
  "Submitted" requires current approval + verification/confirmation evidence. Sensitive questions (diversity,
  disability, criminal record, age) are never inferred or auto-filled.
- Audit log of uploads, scans, approvals, submissions, settings, secrets (names only), logins.

## Backup

`./run.sh backup` or Settings → Create backup. Produces `data/backups/axiom-backup-<ts>.zip` (DB snapshot via SQLite
online backup + CVs + exports). Restore stages and integrity-checks the archive and takes a safety backup first.
Recommended: copy `data/backups/` to iCloud/Time Machine weekly.

## Future hosting (evaluated)

Cloudflare Workers/Pages can't run this Python+SQLite backend as-is (would need a D1/Workers rewrite).
Recommended path when needed: keep the app local and expose it via **Cloudflare Tunnel + Cloudflare Access**
(zero open ports, SSO in front, free tier) — set a password, `AXIOM_ALLOWED_HOSTS=<your-hostname>`,
`AXIOM_SECURE_COOKIE=1`. Alternative: a small Fly.io / Railway VM with a persistent volume.

## Roadmap

See `PROGRESS.md`.
