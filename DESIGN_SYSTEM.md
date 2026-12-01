# Axiom Careers — Design System (Light Minimal · Liquid Glass)

**Status: mandatory for all UI work.** This is the owner's chosen design (restored 2 Dec 2026 after trialling an
institutional-terminal redesign, which is archived on branch `archive/terminal-ui`). Do not drift towards a different
visual language — including the terminal look — unless the owner explicitly asks.

Guiding idea: **calm, readable, Apple-like clarity over a dense, finance-grade data model.** Readability first;
density second; decoration never.

---

## 1. Principles

1. **Readable first.** System sans type, sentence case labels, comfortable line height. Data stays dense (tables, not cards of prose).
2. **Glass is a surface, not an effect.** Frosted panels separate layers; they never carry meaning on their own.
3. **Colour means something.** Blue = action/selection; green/amber/red = status and fit; everything else is neutral.
4. **Truthful UI.** Never fabricate data. Missing values show as missing ("Not stated", "—"). Mock data only in tests.
   No simulated controls: every button and command calls real functionality.
5. **Keyboard-capable.** Every primary action has a shortcut or a command-palette route.

## 2. Tokens (`axiom/static/app.css :root`, dark variant in `:root[data-theme=dark]`)

| Token | Light | Use |
|---|---|---|
| `--wash` + `--bg` | soft multi-radial wash over `#f4f5f8` | Page background only (subtle, fixed) |
| `--glass` | `rgba(255,255,255,.58)` | Panels, cards, tables |
| `--glass-strong` | `rgba(255,255,255,.80)` | Header, sheet, palette, sticky table headers |
| `--glass-edge` / `--glass-hi` | white edge + inset highlight | Glass edge definition |
| `--blur` | `saturate(180%) blur(22px)` | All glass surfaces |
| `--hair` / `--hair2` | 7% / 12% ink | Row separators / control borders |
| `--fill` | 10% grey | Segmented controls, chips, quiet fills |
| `--fg` / `--fg2` / `--fg3` | `#1d1d1f` / `#4b4b50` / `#86868b` | Text hierarchy |
| `--acc` | `#0071e3` | Primary action, selection, links, focus |
| `--pos` / `--neg` / `--warn` / `--info` / `--adj` | green / red / amber / blue / violet | Status semantics only |
| `--s-exc … --s-low` | green → grey | Fit-score bands |
| `--r-lg` / `--r-md` / `--r-sm` | 18 / 13 / 9px | Panels / cards & tables / inner elements |

Hex values outside `:root` are not allowed. Dark mode must be maintained for every new component.
Always keep the `@supports not (backdrop-filter)` fallback working (opaque surfaces).

## 3. Typography

- `--font`: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", …` — everything.
- `--mono` only for hashes / identifiers.
- Base 13px / 1.5. Section headings 14px 600. Sheet titles 19px 650. KPI values 26px 600. Nothing larger.
- Sentence case everywhere (no ALL-CAPS labels). Tabular numerals for numbers (`.num`).

## 4. Layout

- Floating glass **header**: brand · segmented nav (Command 1 · Radar 2 · Pipeline 3 · Approval 4 · Sources 5 · Profile 6 · Settings 7)
  · command pill (`Ctrl K`) · Scan Now · Appearance · Help.
- **Main** scrolls; **footer** shows last scan and source health.
- **Detail sheet** (`.panel`) slides over the right side for a vacancy or application; never navigates away.
- **Command palette** (`.palette`) centred overlay: `Ctrl/⌘+K` or `:`.
- Grids: `.kpis` (auto-fill cards), `.cols` (two columns, single below 1100px), `.split` (list + detail).

## 5. Components

| Component | Rules |
|---|---|
| Card / KPI (`.kpi`) | Glass, `--r-md`, label 12px `--fg3`, value 26px. Clickable cards lift 1px on hover. |
| Table (`table.t`) | Glass container, sticky header, 7×11px cells, hairline rows, ellipsis. `.fixed` variant (fixed layout + colgroup) wherever tables share a row with other panels — tables must never overflow their column. |
| Pill (`.pill`) | Tinted background (`color-mix` 12–15%), no border, 11px. Status/fit/provenance only. |
| Buttons | `.btn` glass pill; `.btn.pri` solid accent with soft accent shadow; `.btn.ghost` quiet. One primary per context. |
| Inputs | Glass-strong, `10px` radius, accent focus ring (4px `--acc-soft`). |
| Notice (`.notice`) | Glass card with a 3px coloured rule (info/ok/warn/err). |
| Sheet (`.panel`) | 22px radius, near-opaque (`.965`) so content behind never ghosts through. |
| Palette | Glass-strong box, 16px input, sections "Commands" / "Vacancies", ↑↓ Enter Tab Esc. |
| Score | `.score` = bar + number coloured by band. Never show a score without its band colour. |

## 6. Command palette contract

Commands must execute real functionality only: `HOME`, `JOBS <terms>`, `FIRM <name>`, `NEW`, `FRESH`, `STRONG`, `SCAN`,
`PIPE`, `APR`, `SOURCES`, `CV`, `SYS`, `THEME`, `HELP`. Unmatched text searches vacancies (opens the detail sheet).
New features add a command here when they introduce a new view or primary action.

## 7. Responsiveness

Desktop first; verify at 1600, 1440, 1280, 1024 and 390px. Below 760px: nav labels compress, the palette pill collapses to
its shortcut, sheets become full-width. The page itself must never scroll horizontally; wide tables scroll inside their container.

## 8. Security constraints that shape UI code

CSP `default-src 'self'`: no inline scripts, no `style=""` attributes (use the `h()` helper's CSSOM `style`), no external
fonts/scripts. External text is rendered only as text nodes; links pass `safeUrl()`.

## 9. Review checklist

- [ ] Tokens only; works in light **and** dark; blur fallback intact
- [ ] Sentence case, system font, sizes within §3
- [ ] Tables cannot overflow their column; no page-level horizontal scroll at 390px
- [ ] Missing data shown as missing; no mock data; no simulated controls
- [ ] Primary action reachable by keyboard / palette
- [ ] Browser-checked at the widths in §7 with zero console errors
