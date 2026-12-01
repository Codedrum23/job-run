# Axiom Careers — Design System (Institutional Terminal)

**Status: mandatory.** Every page, component, feature and future redesign must comply. This document overrides
personal taste, framework defaults and "modern SaaS" conventions. If a change cannot comply, stop and raise it —
do not ship a deviation.

Reference: the information density and discipline of an institutional trading terminal (Bloomberg-style fixed-income
monitors, bank execution software, PM systems). Reference only — never reproduce any vendor's branding, logos,
assets or proprietary layouts.

One sentence governs everything: **this is an operational tool for identifying opportunities and executing on them.**
Every pixel must serve a function.

---

## 1. Non-negotiable rules

| Never | Instead |
|---|---|
| Gradients (linear, radial, mesh) | Flat token colours |
| Glassmorphism, `backdrop-filter`, translucency for effect | Opaque panels (`--bg-1/2`) |
| Border radius > 2px; pill badges | Square corners; compact text status labels |
| Floating cards, drop shadows for depth | 1px `--line` borders; panels tile edge-to-edge |
| Oversized type, hero headings, welcome messages | 12–13px data, 16–20px page headings max |
| Decorative whitespace, illustrations, icons-as-decoration, emoji | Data |
| Purple / pastel palettes, light theme | The colour tokens below (dark only) |
| Animations beyond functional feedback (cursor blink, none on navigation) | Instant state changes |
| Mock / placeholder data in production views | Real data, or an explicit empty / "not built" state |
| Simulated functionality (buttons or commands that do nothing real) | Only wire controls to real endpoints |

## 2. Colour tokens (`axiom/static/app.css :root`)

All colours MUST be referenced via tokens. Hard-coded hex values outside `:root` are a review failure
(exception: `#000` text on amber, SVG stroke mirroring `--acc`).

| Token | Value | Use |
|---|---|---|
| `--bg-0` | `#080808` | Primary background, workspace, inputs |
| `--bg-1` | `#111111` | Secondary background: command bar, nav, panel headers, grid headers |
| `--bg-2` | `#161616` | Panel background, intel panel |
| `--bg-3` | `#1d1d1d` | Row hover |
| `--line` | `#303030` | Borders & dividers |
| `--line-soft` | `#222222` | Row separators |
| `--tx-0` | `#E0E0E0` | Primary text |
| `--tx-1` | `#909090` | Secondary text, labels |
| `--tx-2` / `--ina` | `#555555` | Inactive, disabled, tertiary |
| `--acc` | `#FF9900` | **Identity.** Page/panel titles, selection, primary action, focus |
| `--acc-dim` | `#3a2600` | Selected row / active nav background (solid) |
| `--pos` | `#00C853` | Positive state only (OK, interview, offer, high match) |
| `--neg` | `#FF4444` | Negative state only (failure, rejection, material gap) |
| `--inf` | `#40A9FF` | Informational (review, applied, links, estimates) |

Green and red communicate **meaningful status changes** — never decoration, never brand colour.

## 3. Typography

- **IBM Plex Mono** (bundled in `axiom/static/fonts/`, OFL) — data, numbers, tables, commands, metrics, labels, UI chrome.
- **IBM Plex Sans** — reading-intensive prose only: job descriptions, CV bullets, cover letters, recommendations.
- No CDN fonts (CSP is `'self'` only). Fallbacks: `ui-monospace, Menlo` / system sans.

| Role | Size | Notes |
|---|---|---|
| Data / table cell | 12px (13px expanded density) | `font-variant-numeric: tabular-nums` globally |
| Small / meta / status | 10–11px | Uppercase for labels |
| Panel heading (`.pnl > .ph`) | 12px, 600, uppercase, `letter-spacing:.06em`, `--acc` | |
| Page heading (`.ptitle h1`) | 16px, 600, `--acc` | Max 20px anywhere |
| Metric value (`.m .v`) | 18px, 500 | The largest number on screen |
| Line height | 1.35 (prose 1.45–1.5) | Compact |

Numbers right-aligned in numeric columns (`.n`). Column alignment must be consistent across rows.

## 4. Layout architecture (persistent workspace)

```
┌ #cmdbar  IDENT │ CMD> command line │ FIND global search │ SYNC │ HEALTH │ ALRT │ LONDON CLOCK ┐
├ #lnav ─┬─ #ws (central workspace) ────────────────┬─ #split ─┬─ #intel (contextual panel) ──┤
│ HOME 1 │ .ptitle  PAGE CODE · description · acts  │  drag to │ Selected job / app / firm /  │
│ JOBS 2 │ .tbar    filters                         │  resize  │ prep sheet. Updates in place │
│ …      │ data grid / panels                       │          │ — never navigates away.      │
├────────┴──────────────────────────────────────────┴──────────┴──────────────────────────────┤
└ #status  LAST SCAN │ SOURCES OK/FAIL/KEY/MAN │ NEW / LIVE │ PENDING │ ERR │ KEYS              ┘
```

- Grid: `#term` CSS grid, heights `--cmd-h` 30px / `--status-h` 22px; nav `--nav-w`; intel `--intel-w` (user-resizable, persisted).
- Navigation is text codes + label + shortcut: `HOME JOBS SCAN PIPE FIRM NET CV INT RPT SYS` (keys 1–0) and `TODAY` (T). Collapsible (`[`).
- Intel panel toggles with `]`; on ≤900px it becomes a full-screen overlay opened by selection.
- New modules get a nav code (≤5 uppercase letters), a route, a `ptitle`, and must render into `#ws` / `#intel` — never modal pages.

## 5. Components

| Component | Class | Rules |
|---|---|---|
| Panel | `.pnl > .ph + .pb` | 1px border, 22px header, uppercase amber title, optional `.sub` and right actions. Panels tile in `.grid.g2/.g3/.g4` with 6px gaps. |
| Page title | `.ptitle` | Sticky, 28px, code in amber + description + right-aligned actions. |
| Metric strip | `.mstrip > .m` | Dense label / value / detail cells; sparklines inline. No large KPI cards. |
| Data grid | `.dg` (via `dg()` helper or the JOBS grid) | Fixed layout, sticky header, 21px rows (27px expanded), zebra `#0c0c0c`, selected row = `--acc-dim` + 2px amber inset. Ellipsis, never wrap (except `.wrap` text cells). |
| Toolbar | `.tbar > .grp` | Compact 20px controls, grouped with dividers. |
| Button | `.btn` / `.btn.pri` / `.btn.ghost` | 20px, square, uppercase 11px. One `.pri` (amber) per context. |
| Input | native inputs | 20px, `--bg-0`, 1px `--line`, amber focus border. |
| Bars / charts | `.hb`, `.vbars`, `spark()` | Flat fills, no gradients, no animation, axis labels in `--tx-2`. |
| Notes | `.note(.neg/.pos/.inf)` | 2px left rule, used for warnings/recommendations only. |
| Intel section | `.is > .ish + .isb` | Uppercase amber heading, dense key/value (`.kv`). |

### Status system (compact uppercase text — never pills)

| Label | Colour | Mapping |
|---|---|---|
| NEW | amber | First seen today, no application |
| REVIEW | blue | preparing / awaiting approval / approved |
| SHORTLISTED | amber | shortlisted |
| APPLIED | blue | submitted (verified/confirmed) |
| INTERVIEW | green | interview |
| OFFER | green | offer |
| REJECTED | red | rejected |
| ARCHIVED | grey | withdrawn / dismissed / closed |

Source health uses the same vocabulary: OK (green) · FAIL (red) · NEEDS KEY (amber) · PENDING / MANUAL (grey).

### Data provenance (truthfulness is a design requirement)

- Never fabricate missing compensation, dates, seniority or details — render `—` / "Not stated by source".
- Aggregator-estimated values carry an `EST` tag (blue). AI output is labelled **AI-GENERATED**.
- Merged duplicates show `×N` in SOURCE. Undated postings show `N/A`, not a guessed age.
- Modules without a backend show an explicit **MODULE NOT BUILT** state (see NET) — never simulated content.

## 6. Interaction

- Keyboard-first: `Ctrl+K`/`:` command line · `/` filter or find · `1–0` nav · `T` today · `J/K`/arrows rows (intel follows) ·
  `Enter` open · `Space` bulk select · `O` open application · `S` shortlist · `P` prepare · `X` dismiss · `R` scan ·
  `D` density · `[` nav · `]` intel · `?` help · `Esc` close.
- Commands must execute real functionality: `HOME`, `JOBS <terms>`, `SCAN` (runs a scan), `PIPE [BOARD|TRACK|APR]`, `APR`,
  `FIRM <name>`, `NET`, `CV`, `INT`, `RPT`, `SYS`, `TODAY`, `DENSITY`, `HELP`. Unknown commands error visibly.
- Persistent per-viewer state (filters, sort, column widths, saved views, density, panel widths) lives in `localStorage` only.
- Loading state: single-line `LOADING …` with cursor blink. No skeletons, spinners, or page transitions.

## 7. Responsiveness

Desktop-first (≥1280px). ≤1180px: narrower nav/intel, sync/health move to status bar only. ≤900px: single column,
horizontal nav strip, intel as overlay, toolbars wrap; grids scroll horizontally inside their container — the page
itself never scrolls sideways.

## 8. Security constraints that shape UI code

- CSP `default-src 'self'`: no inline scripts, no inline `style=""` attributes (use the `h()` helper's CSSOM `style`),
  no external fonts/scripts/images.
- All external text is rendered as text nodes (`h()`), links pass `safeUrl()` (http/https only).

## 9. Review checklist (every PR / change)

- [ ] Only tokens used for colour; no gradient, blur, shadow-for-depth, radius > 2px, pill
- [ ] Plex Mono for data/UI, Plex Sans only for prose; sizes within §3
- [ ] Renders inside the persistent workspace; selection updates `#intel` in place
- [ ] Status labels use §5 vocabulary and colours
- [ ] No mock data, no simulated controls; missing data shown as missing
- [ ] Keyboard path exists for the primary action
- [ ] Verified at 1600, 1280, 1024 and 390px with zero console errors and no page-level horizontal scroll
