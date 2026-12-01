# Development progress

_Last updated: 2026-11-30_

## Phase 0 — Working foundation ✅
- [x] Local web dashboard (FastAPI + vanilla SPA, dark/light, keyboard-driven)
- [x] Persistent SQLite database (survives restarts — tested)
- [x] CV upload (PDF/DOCX, validated), structured profile with verified / inferred / needs-confirmation provenance
- [x] Employer & source registry — 43 automated boards + 2 aggregator APIs + 109 manual-sweep sources
- [x] Opportunity table (sort/search/filter, 600+ rows client-side)
- [x] Application tracker (pipeline board + table, notes, audit trail)
- [x] Direct application links (employer ATS URL preferred over aggregator listings)

## Phase 1 — Live recruitment intelligence ✅
- [x] Real adapters: Greenhouse, Lever, Ashby, Workday (live-verified); SmartRecruiters, Reed, Adzuna (implemented, not live-verified)
- [x] Vacancy discovery: ~627 London roles per full scan, ~45s
- [x] Cross-source dedup; same-board same-title roles kept distinct
- [x] Explainable compatibility engine (6 components, caps, gaps w/ materiality, positioning, recommendation)
- [x] Source monitoring: status, last scan/success, fetched/London counts, success rate, errors, access limitations
- [x] Manual + scheduled scans (07:30 / 13:30 default, configurable), incremental detail fetching
- [x] New / updated / closed / stale lifecycle; zero-result guard (never mass-closes on a glitch)
- [x] Daily summary on Command Centre

## Update — design restored + command palette ✅
- [x] Restored the light liquid-glass UI (owner preference: more trusted, easier to read); terminal redesign archived on branch `archive/terminal-ui`
- [x] Command palette (Ctrl/⌘+K or `:`) with real commands + vacancy search
- [x] Stale-server protection: `/api/version` handshake + restart banner; `./run.sh restart|stop`; busy-port guard; dependency re-sync
- [x] DESIGN_SYSTEM.md / CLAUDE.md now govern the glass design

## Archived — institutional terminal redesign (branch `archive/terminal-ui`)
- [x] Persistent workspace: command bar (CMD line, global FIND, sync, health, alerts, London clock), text nav HOME/JOBS/SCAN/PIPE/FIRM/NET/CV/INT/RPT/SYS/TODAY, resizable intelligence panel, status bar
- [x] JOBS monitor: resizable & sortable columns, saved views, bulk shortlist/dismiss, duplicate (×N) indicator, EST tagging, compact/expanded density, keyboard navigation
- [x] New read-only APIs: /api/analytics (HOME, RPT, TODAY), /api/firms (FIRM)
- [x] New modules: FIRM, INT (from verified data), RPT, TODAY; NET shows an honest 'not built' state
- [x] DESIGN_SYSTEM.md + CLAUDE.md governance; IBM Plex bundled locally
- [ ] NET: contact registry & outreach log (backend not built)

## Update — front-office targeting, coverage & redesign ✅
- [x] +15 verified boards: Pemberton, Redding Ridge, TPG, EQT, StepStone Private Debt, Lexington, Arini, Aksia, Funding Circle, OakNorth, Liberis, Capital on Tap, Wayflyer, Abound, Moneybox (58 automated total, ~735 London roles)
- [x] Function classifier (front / FO-adjacent / middle / back) + Side tagging; scoring re-weighted to buy-side & IB structuring; middle/back-office capped; Settings › Role focus
- [x] Radar: Side + Function columns, Side filter, Front-office-only toggle (default on)
- [x] Aggregator keyword queries re-pointed to front-office buy-side & structuring titles
- [x] Experience gate: 5y+ asks and VP+ titles capped as out of reach; years parser ignores employer-history phrases
- [x] Posting window: roles older than 14 days (configurable) hidden across Radar & Command Centre; strict handling of undated listings
- [x] Seniority fix: 'Too senior — skip' action; years parser covers word numbers / 'N years in' / ranges; unstated 'Senior'/'Manager' titles capped; auto re-score on upgrade & after scans
- [x] Posting date: Posted column + filter + sort, freshness-adjusted priority on Command Centre, 'Posted this week', 90d+ stale warning
- [x] Command Centre tables fixed-layout (no overlap at 1280–1680px or mobile); long multi-city locations condensed
- [x] Light liquid-glass UI (frosted surfaces, system type, sentence case), dark glass variant — current design
- [ ] Workday tenants for large credit managers & banks (KKR, Ares, Carlyle, Barings, Nuveen, Jefferies…) — not discoverable via search; add via Sources once the tenant URL is known

## Phase 2 — Application productivity ✅ (first cut)
- [x] Package: CV version, CV amendment suggestions, cover letter (CV facts only), transaction examples, selling points, gaps, screening answers
- [x] Reusable application-answer profile; sensitive questions never inferred
- [x] Approval Centre with hash-bound approval; edits void approval
- [x] Export: cover letter .docx/.txt, full package .md
- [x] Guided submission workflow (link, CV download, copy buttons, checklist, confirmation evidence)
- [ ] Tailored CV *document* generation (currently suggestions only — by design, never alters CV without you)
- [ ] Employer-specific screening question capture

## Phase 3 — Controlled execution ⏳
- [x] Submitter interface + approval/verification gates in place (`applications.Submitter`)
- [ ] Permitted integrations (e.g. user-supervised Playwright fill for specific ATSs, never CAPTCHA-solving)
- [ ] Notifications (email / macOS / push) for new Strong+ roles

## Phase 4 — Expansion 📋
- Employer hiring-trend analytics (data already accumulating: first/last seen per vacancy)
- Interview prep packs from vacancy + CV
- Email integration (auto-detect confirmations / rejections)
- Secure remote access (Cloudflare Tunnel + Access)
- Axiom OS integration, relationship intelligence

## Tested
- 21 automated tests (`tests/test_core.py`): upload validation, CV parsing/provenance, scoring ranks & caps,
  current-employer exclusion, adapter HTML→text, dedup + direct-URL priority + close logic, same-board distinctness,
  failure recording + zero-result guard, full approval/void/submit flow, scheduler once-per-slot, password hashing,
  AI delimiter sanitiser, backup/restore round-trip, HTTP security (CSRF, Origin, Host, path traversal, upload, auth).
- Live: 3 full scans against real boards; restart persistence; Playwright E2E across all 7 views (0 console errors, no mobile h-scroll).

## Blockers / open items
- Reed & Adzuna need free API keys (user action) — then verify live.
- Morgan Stanley Workday returns HTTP 429 from cloud IP; re-check from home network.
- Big-bank portals remain manual sweep — no compliant automated path.
- Grow automated coverage: find Greenhouse/Lever/Ashby/Workday tokens for more credit funds & lenders (Sources → Add).
