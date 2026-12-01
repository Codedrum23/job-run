"use strict";
/* =============================================================================
   AXIOM CAREERS — institutional terminal UI
   Governed by DESIGN_SYSTEM.md. External text is ALWAYS rendered via text nodes.
   ============================================================================= */

const CLIENT_VERSION = "2026.12.02";   // must equal axiom.__version__ (server)

// ---------------------------------------------------------------- primitives
const $ = (s, r = document) => r.querySelector(s);
const SVGNS = "http://www.w3.org/2000/svg";
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  setAttrs(el, attrs);
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
// replaceChildren that ignores null/false (conditional sections) — never renders the text "null"
function fill(el, ...kids) { if (!el) return el; el.replaceChildren(...kids.flat(Infinity).filter(k => k != null && k !== false)); return el; }
function setAttrs(el, attrs) {
  if (!attrs) return;
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") el.setAttribute("class", v);
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "href") { const u = safeUrl(v); if (u) el.setAttribute("href", u); }
    else if (k === "style") String(v).split(";").forEach(d => { const i = d.indexOf(":"); if (i > 0) el.style.setProperty(d.slice(0, i).trim(), d.slice(i + 1).trim()); });
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
}
function svg(tag, attrs, ...kids) { const el = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v); kids.forEach(k => el.append(k)); return el; }
function safeUrl(u) {
  if (typeof u !== "string") return null;
  if ((u.startsWith("/") && !u.startsWith("//")) || u.startsWith("#")) return u;
  try { const p = new URL(u); return ["http:", "https:"].includes(p.protocol) ? p.href : null; } catch { return null; }
}
const ext = (url, label) => safeUrl(url) ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, label || "OPEN ↗") : h("span", { class: "dim" }, "—");
async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", headers: { "X-Axiom": "1" } };
  if (opts.body instanceof FormData) init.body = opts.body;
  else if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers["Content-Type"] = "application/json"; }
  const r = await fetch(path, init);
  if (r.status === 401) { location.href = "/login"; throw new Error("auth"); }
  const data = (r.headers.get("content-type") || "").includes("json") ? await r.json() : await r.text();
  if (!r.ok) throw new Error(typeof data?.detail === "string" ? data.detail : data?.error || (data?.detail ? JSON.stringify(data.detail) : `HTTP ${r.status}`));
  return data;
}
function toast(msg, err) { const t = h("div", { class: "toast" + (err ? " err" : "") }, msg); document.body.append(t); setTimeout(() => t.remove(), err ? 6000 : 2400); }
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { if (e.message !== "auth") toast(e.message, true); } };
// View-level guard: a failed screen shows the error in the workspace instead of hanging on LOADING.
const vguard = fn => async (...a) => {
  try { return await fn(...a); } catch (e) {
    if (e.message === "auth") return;
    const stale = /not found|404/i.test(e.message);
    fill($("#ws"), h("div", { class: "note neg" }, h("b", null, `${S.view.toUpperCase()} FAILED  `), e.message,
      stale ? h("div", null, "The Axiom server is older than this screen. Restart it: Ctrl+C in its terminal, then ./run.sh  (or: ./run.sh restart)") : null));
  }
};
const lget = (k, d) => { try { const v = localStorage.getItem("axiom." + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lset = (k, v) => { try { localStorage.setItem("axiom." + k, JSON.stringify(v)); } catch {} };
const todayISO = () => new Date().toISOString().slice(0, 10);
const fmtDate = s => s ? String(s).slice(0, 10) : "—";
const ago = s => { if (!s) return "NEVER"; const d = (Date.now() - new Date(s).getTime()) / 1000; return d < 60 ? "NOW" : d < 3600 ? Math.floor(d / 60) + "M" : d < 86400 ? Math.floor(d / 3600) + "H" : Math.floor(d / 86400) + "D"; };
const ageDays = iso => { if (!iso) return null; const d = Date.parse(String(iso).slice(0, 10) + "T00:00:00Z"); return isNaN(d) ? null : Math.max(0, Math.floor((Date.now() - d) / 864e5)); };
const ageText = n => n == null ? "—" : n === 0 ? "TODAY" : n < 14 ? n + "D" : n < 60 ? Math.floor(n / 7) + "W" : n < 365 ? Math.floor(n / 30) + "MO" : Math.floor(n / 365) + "Y+";
const penalty = a => a == null ? 5 : a <= 14 ? 0 : a <= 30 ? 3 : a <= 60 ? 7 : a <= 90 ? 12 : 20;   // mirrors matching.freshness_penalty
const priorityOf = j => (j.score || 0) - penalty(ageDays(j.posted_at));
const cap = s => (s || "").replace(/_/g, " ");

// ---------------------------------------------------------------- shared renderers
function fitCell(score) {
  const s = score ?? 0, c = s >= 75 ? "f-hi" : s >= 60 ? "f-md" : s >= 40 ? "f-lo" : "f-no";
  const b = h("span", { class: "b" }, h("i", { style: `width:${Math.max(0, Math.min(100, s))}%` }));
  return h("span", { class: "fit " + c }, b, String(score ?? "—"));
}
function postedCell(j) {
  const n = ageDays(j.posted_at);
  if (n == null) return h("span", { class: "age-u", title: "No publication date from source — first seen " + fmtDate(j.first_seen_at) }, "N/A");
  return h("span", { class: "age-" + (n <= 7 ? 0 : n <= 30 ? 1 : n <= 90 ? 2 : 3), title: "Posted " + fmtDate(j.posted_at) }, ageText(n));
}
// Unified status system (DESIGN_SYSTEM.md §Status)
const STAGE_STATUS = { discovered: "NEW", shortlisted: "SHORTLISTED", preparing: "REVIEW", awaiting_approval: "REVIEW", approved: "REVIEW",
  submitted: "APPLIED", interview: "INTERVIEW", offer: "OFFER", rejected: "REJECTED", withdrawn: "ARCHIVED" };
const STAGE_NAME = { discovered: "Discovered", shortlisted: "Shortlisted", preparing: "Preparing", awaiting_approval: "Awaiting approval", approved: "Approved",
  submitted: "Submitted", interview: "Interview", offer: "Offer", rejected: "Rejected", withdrawn: "Withdrawn" };
function statusOf(j) {
  if (j.stage) return STAGE_STATUS[j.stage] || j.stage.toUpperCase();
  if (j.dismissed || j.status === "closed") return "ARCHIVED";
  if ((j.first_seen_at || "").startsWith(todayISO())) return "NEW";
  return "";
}
const stLabel = s => s ? h("span", { class: "st st-" + s.toLowerCase() }, s) : h("span", { class: "dim" }, "—");
const stageLabel = stage => stLabel(STAGE_STATUS[stage] || "");
const SRC_ABBR = { greenhouse: "GH", lever: "LV", ashby: "AS", workday: "WD", smartrecruiters: "SR", reed: "RD", adzuna: "AZ", manual: "MAN" };
const srcAbbr = key => SRC_ABBR[(key || "").split(":")[0]] || "—";
const FN = { front: "FO", front_adjacent: "FO-ADJ", middle: "MO", back: "BO", unclear: "—" };
function actCls(a) { return a === "Apply now" ? "pos" : a === "Apply — tailor" ? "acc" : a?.startsWith("Stretch") ? "mut" : "dim"; }
function actShort(a) { return ({ "Apply now": "APPLY", "Apply — tailor": "TAILOR", "Stretch — review": "STRETCH", "Skip": "SKIP", "Too senior — skip": "TOO SENIOR", "Current employer": "CURRENT" })[a] || (a || "—").toUpperCase(); }
function srcStatus(s) { return ({ ok: ["OK", "ok"], error: ["FAIL", "fail"], not_configured: ["NEEDS KEY", "warn"], never_scanned: ["PENDING", "off"], manual_only: ["MANUAL", "off"] })[s] || [String(s).toUpperCase(), "off"]; }

function spark(values, w = 90, hgt = 18, color = "var(--acc)") {
  const v = values.length ? values : [0], max = Math.max(1, ...v), step = v.length > 1 ? w / (v.length - 1) : w;
  const pts = v.map((x, i) => `${(i * step).toFixed(1)},${(hgt - 1 - (x / max) * (hgt - 2)).toFixed(1)}`).join(" ");
  return svg("svg", { class: "spark", width: w, height: hgt, viewBox: `0 0 ${w} ${hgt}` },
    svg("polyline", { points: pts, fill: "none", stroke: color === "var(--acc)" ? "#FF9900" : color, "stroke-width": "1.2" }));
}
function hbars(items, { cls = "", max, onclick } = {}) {
  const m = max || Math.max(1, ...items.map(x => x.n));
  if (!items.length) return h("div", { class: "empty" }, "NO DATA");
  return h("div", null, items.map(x => h("div", { class: "hb", style: onclick ? "cursor:pointer" : null, onclick: onclick ? () => onclick(x) : null, title: `${x.label}: ${x.n}` },
    h("span", { class: "t" }, x.label), h("span", { class: "bar " + cls }, h("i", { style: `width:${(100 * x.n / m).toFixed(1)}%` })), h("span", { class: "n" }, String(x.n)))));
}
function vbars(items) {
  const m = Math.max(1, ...items.map(x => x.n));
  return h("div", null, h("div", { class: "vbars" }, items.map(x => h("div", { style: `height:${(100 * x.n / m).toFixed(1)}%`, title: `${x.label}: ${x.n}` }))),
    h("div", { class: "vlabels" }, items.map(x => h("span", null, x.label))));
}
const pnl = (title, sub, body, { cls = "", right = null, flush = false } = {}) =>
  h("section", { class: "pnl " + cls }, h("div", { class: "ph" }, title, sub ? h("span", { class: "sub" }, sub) : null, right ? h("span", { class: "r" }, right) : null),
    h("div", { class: "pb" + (flush ? " flush" : "") }, body));
const ptitle = (title, sub, ...right) => h("div", { class: "ptitle" }, h("h1", null, title), sub ? h("span", { class: "sub" }, sub) : null, h("span", { class: "r" }, ...right));
const kv = pairs => h("dl", { class: "kv" }, pairs.filter(Boolean).flatMap(([k, v]) => [h("dt", null, k), h("dd", null, v ?? "—")]));
const isec = (title, sub, ...body) => h("div", { class: "is" }, h("div", { class: "ish" }, title, sub ? h("span", { class: "sub" }, sub) : null), h("div", { class: "isb" }, ...body));
function dg(cols, rows, { onRow, selKey, rowCls } = {}) {
  return h("table", { class: "dg" },
    h("colgroup", null, cols.map(c => h("col", { style: c.w ? `width:${c.w}` : null }))),
    h("thead", null, h("tr", null, cols.map(c => h("th", { class: c.n ? "n" : null, title: c.tip || null }, c.l)))),
    h("tbody", null, rows.map((r, i) => h("tr", { class: [selKey && selKey(r) ? "sel" : "", rowCls ? rowCls(r) : ""].join(" ").trim() || null, onclick: onRow ? () => onRow(r, i) : null },
      cols.map(c => { const v = c.r(r); return h("td", { class: [c.n ? "n" : "", c.cls || ""].join(" ").trim() || null, title: c.t ? c.t(r) : (typeof v === "string" ? v : null) }, v); })))));
}

// ---------------------------------------------------------------- state
const S = {
  view: "home", arg: "", jobs: null, jobsKey: "", firms: null, overview: null, analytics: null,
  selected: null, filtered: [], sel: -1, bulk: new Set(),
  f: Object.assign({ q: "", min: 40, band: "", action: "", side: "", posted: null, status: "active", fo: true, newOnly: false, adj: false, hideCur: true, dismissed: false }, lget("jobsFilter", {})),
  sort: lget("jobsSort", { k: "priority", d: -1 }),
  widths: lget("colWidths", {}),
};
const saveFilters = () => lset("jobsFilter", { ...S.f, q: S.f.q });
document.documentElement.dataset.density = lget("density", "compact");
document.documentElement.dataset.nav = lget("nav", "open");
document.documentElement.dataset.intel = lget("intel", "open");
const intelW = lget("intelW", null); if (intelW) document.documentElement.style.setProperty("--intel-w", intelW + "px");

const NAV = [
  { c: "HOME", l: "Command Centre", v: "home", k: "1" }, { c: "JOBS", l: "Opportunity Monitor", v: "jobs", k: "2" },
  { c: "SCAN", l: "Market Scanner", v: "scan", k: "3" }, { c: "PIPE", l: "Application Pipeline", v: "pipe", k: "4" },
  { c: "FIRM", l: "Employer Intelligence", v: "firm", k: "5" }, { c: "NET", l: "Networking", v: "net", k: "6", na: true },
  { c: "CV", l: "CV Intelligence", v: "cv", k: "7" }, { c: "INT", l: "Interview Prep", v: "int", k: "8" },
  { c: "RPT", l: "Analytics", v: "rpt", k: "9" }, { c: "SYS", l: "System Settings", v: "sys", k: "0" },
  null, { c: "TODAY", l: "Outstanding Actions", v: "today", k: "T" },
];
const VIEWS = {};

// ---------------------------------------------------------------- data loaders
async function loadJobs(force) {
  const key = `${S.f.status}|${S.f.dismissed}`;
  if (!force && S.jobs && S.jobsKey === key) return S.jobs;
  S.jobs = await api(`/api/jobs?status=${S.f.status}&include_dismissed=${S.f.dismissed}`); S.jobsKey = key;
  if (S.f.posted == null) { const st = await api("/api/settings"); S.f.posted = st.max_posting_age_days ? String(st.max_posting_age_days) : ""; }
  return S.jobs;
}
async function loadFirms(force) { if (!force && S.firms) return S.firms; S.firms = await api("/api/firms"); return S.firms; }
const invalidate = () => { S.jobs = null; S.firms = null; S.analytics = null; };

// ---------------------------------------------------------------- shell: nav, clock, status
function renderNav() {
  const nav = $("#lnav");
  fill(nav, ...NAV.map(n => n ? h("a", { href: "#" + n.v, class: (S.view === n.v ? "on " : "") + (n.na ? "na" : ""), title: `${n.c} — ${n.l} [${n.k}]` },
    h("b", null, n.c), h("span", null, n.l), h("i", null, n.k)) : h("div", { class: "sep" })),
    h("div", { class: "collapse", onclick: toggleNav, title: "Collapse navigation [ [ ]" }, document.documentElement.dataset.nav === "collapsed" ? "»" : "« COLLAPSE"));
}
function toggleNav() { const r = document.documentElement; r.dataset.nav = r.dataset.nav === "collapsed" ? "open" : "collapsed"; lset("nav", r.dataset.nav); renderNav(); }
function setIntel(open) { document.documentElement.dataset.intel = open ? "open" : "closed"; lset("intel", open ? "open" : "closed"); }
const LDN = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
function tick() { const p = Object.fromEntries(LDN.formatToParts(new Date()).map(x => [x.type, x.value])); $("#clock").textContent = `${p.weekday} ${p.day} ${p.month} ${p.year} ${p.hour}:${p.minute}:${p.second} LDN`.toUpperCase(); }

let scanPoll = null;
const scanNow = guard(async () => { const r = await api("/api/scan", { method: "POST", body: {} }); if (r.error) toast(r.error, true); else toast("MARKET SCAN STARTED"); pollScan(); });
function pollScan() {
  clearInterval(scanPoll);
  const t = guard(async () => {
    const s = await api("/api/scan/state");
    const el = $("#sync");
    if (s.running) { fill(el, h("span", { class: "acc" }, "SCANNING"), h("span", { class: "mut" }, (s.progress || "").toUpperCase().slice(0, 48))); }
    if (!s.running) { clearInterval(scanPoll); invalidate(); await refreshShell(); if (["home", "jobs", "scan", "firm", "rpt", "today"].includes(S.view)) render(); }
  });
  t(); scanPoll = setInterval(t, 2000);
}
const refreshShell = guard(async () => {
  const [o, a] = await Promise.all([api("/api/overview"), api("/api/analytics")]);
  S.overview = o; S.analytics = a;
  const lastOk = o.last_success;
  fill($("#sync"), h("span", { class: "k" }, "SYNC"), o.scan_state.running ? h("span", { class: "acc" }, "SCANNING") :
    h("span", { class: lastOk && (Date.now() - new Date(lastOk)) < 864e5 ? "pos" : "acc" }, lastOk ? new Date(lastOk).toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" }) + " · " + ago(lastOk) : "NEVER"));
  const tot = o.sources_ok + o.sources_failed;
  fill($("#health"), h("span", { class: "k" }, "SRC"), h("span", { class: o.sources_failed ? "neg" : "pos" }, `${o.sources_ok}/${tot}`),
    h("span", { class: "k" }, "AI"), h("span", { class: o.ai_enabled ? "pos" : "dim" }, o.ai_enabled ? "ON" : "OFF"),
    h("span", { class: "k" }, "CV"), h("span", { class: o.has_cv ? "pos" : "neg" }, o.has_cv ? "OK" : "MISSING"));
  const n = a.actions.length;
  fill($("#alerts"), h("span", { class: "k" }, "ALRT"), h("span", { class: n ? "acc" : "dim" }, String(n)));
  fill($("#status"), 
    h("span", null, h("span", { class: "k" }, "LAST SCAN"), lastOk ? `${fmtDate(lastOk)} ${new Date(lastOk).toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" })}` : "NEVER"),
    h("span", null, h("span", { class: "k" }, "SOURCES"), h("span", { class: "pos" }, `${o.sources_ok} OK`), h("span", { class: o.sources_failed ? "neg" : "dim" }, `${o.sources_failed} FAIL`), h("span", { class: o.sources_unconfigured ? "acc" : "dim" }, `${o.sources_unconfigured} KEY`), h("span", { class: "dim" }, `${o.sources_manual} MAN`)),
    h("span", null, h("span", { class: "k" }, "NEW"), h("span", { class: a.new_today ? "acc" : "" }, String(a.new_today)), h("span", { class: "k" }, `LIVE ≤${a.window || "∞"}D`), String(a.live)),
    h("span", null, h("span", { class: "k" }, "PENDING"), h("span", { class: n ? "acc" : "" }, String(n))),
    h("span", null, h("span", { class: "k" }, "ERR"), h("span", { class: o.sources_failed ? "neg" : "dim" }, String(o.sources_failed))),
    h("span", { style: "border-right:0" }, h("span", { class: "k" }, "KEYS"), "CTRL+K CMD · / FIND · 1–0 NAV · J/K ROW · ENTER OPEN · S SHORT · P PREP · X DISMISS · R SCAN · ? HELP"));
  if (o.scan_state.running) pollScan();
});

// ---------------------------------------------------------------- router
window.addEventListener("hashchange", render);
function render() {
  const [v, ...rest] = (location.hash || "#home").slice(1).split("/");
  S.view = VIEWS[v] ? v : "home"; S.arg = decodeURIComponent(rest.join("/"));
  renderNav();
  if (window.innerWidth <= 900 && !S.selected) document.documentElement.dataset.intel = "closed";
  const ws = $("#ws"); ws.scrollTop = 0;
  fill(ws, h("div", { class: "loading" }, "LOADING " + S.view.toUpperCase()));
  VIEWS[S.view]();
  if (!S.selected) intelIdle();
}
const mount = (...n) => fill($("#ws"), ...n);
const go = v => { location.hash = v; };

// ---------------------------------------------------------------- HOME — Command Centre
VIEWS.home = vguard(async () => {
  const [o, a] = await Promise.all([api("/api/overview"), S.analytics ? Promise.resolve(S.analytics) : api("/api/analytics")]);
  S.overview = o; S.analytics = a;
  const scans = a.scans || [];
  const m = (l, v, d, cls, goTo) => h("div", { class: "m " + (cls || ""), "data-go": goTo || null, onclick: goTo ? () => go(goTo) : null }, h("div", { class: "l" }, l), h("div", { class: "v" }, String(v)), h("div", { class: "d" }, d || ""));
  const conv = a.conversion == null ? "—" : a.conversion + "%";
  const notes = [];
  if (!o.has_cv) notes.push(h("div", { class: "note neg" }, "NO CV LOADED — scores are generic. ", h("a", { href: "#cv" }, "CV › upload")));
  if (o.sources_failed) notes.push(h("div", { class: "note neg" }, `${o.sources_failed} SOURCE(S) FAILED ON LAST SCAN — `, h("a", { href: "#scan" }, "SCAN › source health")));
  mount(
    ptitle("HOME", "COMMAND CENTRE · " + (o.max_age ? `LIVE WINDOW ≤ ${o.max_age} DAYS` : "NO POSTING-AGE LIMIT"), h("button", { class: "btn pri", onclick: () => runCommand("SCAN") }, "RUN SCAN [R]")),
    ...notes,
    h("div", { style: "padding:6px 6px 0" }, h("div", { class: "mstrip" },
      m(`Live ≤${o.max_age || "∞"}D`, o.in_window ?? o.active, `of ${o.active} active`, "", "jobs"),
      m("New today", a.new_today, "first seen today", a.new_today ? "acc" : "", "jobs"),
      m("High match", o.high_alignment, `fit ≥ ${o.thresholds.strong} · live`, o.high_alignment ? "pos" : "", "jobs"),
      m("Credible+", o.credible, `fit ≥ ${o.thresholds.credible} · live`, "", "jobs"),
      m("Pending approval", o.awaiting_approval, `${o.approved} approved unsent`, o.awaiting_approval ? "acc" : "", "pipe/apr"),
      m("Applied", a.submitted, "submitted (verified)", "", "pipe/track"),
      m("Interview conv.", conv, `${a.interviewed} of ${a.submitted} applied`, a.conversion ? "pos" : "", "rpt"),
      m("Follow-ups due", a.followups.length, "applied 7D+, no update", a.followups.length ? "acc" : "", "today"),
      m("Interviews", a.interviews.length, "at interview stage", a.interviews.length ? "pos" : "", "int"),
      m("Sources", `${o.sources_ok}/${o.sources_ok + o.sources_failed}`, h("span", null, o.sources_failed ? h("span", { class: "neg" }, `${o.sources_failed} FAIL`) : "all operational"), o.sources_failed ? "neg" : "", "scan"),
      m("New per scan", scans.length ? scans[scans.length - 1].new_jobs : 0, spark(scans.map(s => s.new_jobs), 100, 14), "", "rpt"),
    )),
    h("div", { class: "grid g3" },
      pnl("Top opportunities", "fit − freshness penalty · live window", topTable(o.top), { cls: "span2", flush: true, right: h("a", { href: "#jobs" }, "JOBS ›") }),
      pnl("Outstanding actions", `${a.actions.length}`, actionList(a.actions.slice(0, 9)), { flush: true, right: h("a", { href: "#today" }, "TODAY ›") }),
      pnl("Pipeline by stage", null, hbars(a.pipeline.filter(x => x.label !== "discovered").map(x => ({ label: STAGE_NAME[x.label].toUpperCase(), n: x.n })), { cls: "inf", onclick: () => go("pipe") })),
      pnl("Opportunities by employer", "relevant · live", hbars(a.employers, { onclick: x => runCommand("FIRM " + x.label) })),
      pnl("By business division", "relevant · live", hbars(a.domains, { cls: "inf", onclick: x => { S.f.q = x.label.split(/[ /]/)[0].toLowerCase(); saveFilters(); go("jobs"); } })),
      pnl("Posted this week", "front office · fit ≥ stretch", topTable(o.fresh || [], true), { flush: true }),
      pnl("Recent market activity", `${scans.length} scans`, scanTable(scans.slice(-8).reverse()), { flush: true, right: h("a", { href: "#scan" }, "SCAN ›") }),
      pnl("Interviews & follow-ups", null, appMini([...a.interviews.map(x => ({ ...x, _k: "INTERVIEW" })), ...a.followups.map(x => ({ ...x, _k: "FOLLOW-UP" }))]), { flush: true }),
    ));
});
function topTable(rows, short) {
  if (!rows?.length) return h("div", { class: "empty" }, "NOTHING IN WINDOW — RUN A SCAN OR WIDEN SYS › POSTING AGE");
  const cols = [{ l: "FIT", w: "62px", r: j => fitCell(j.score) }, { l: "EMPLOYER", w: short ? "34%" : "26%", r: j => j.employer, cls: "emp" }, { l: "POSITION", r: j => j.title },
    { l: "POSTED", w: "56px", r: j => postedCell(j) }];
  if (!short) cols.push({ l: "ACTION", w: "74px", r: j => h("span", { class: "st " + actCls(j.recommended_action) }, actShort(j.recommended_action)) });
  return dg(cols, rows, { onRow: j => openJob(j.id), selKey: j => S.selected?.type === "job" && S.selected.id === j.id });
}
function scanTable(scans) {
  if (!scans.length) return h("div", { class: "empty" }, "NO SCANS YET");
  return dg([{ l: "RUN", w: "40px", r: s => "#" + s.id }, { l: "FINISHED", r: s => (s.finished_at || "").replace("T", " ").slice(5, 16) }, { l: "TRG", w: "56px", r: s => s.trigger.toUpperCase() },
    { l: "NEW", w: "44px", n: 1, r: s => h("span", { class: s.new_jobs ? "acc" : "dim" }, String(s.new_jobs)) }, { l: "CLSD", w: "44px", n: 1, r: s => String(s.closed_jobs) },
    { l: "OK", w: "36px", n: 1, r: s => h("span", { class: "pos" }, String(s.sources_ok)) }, { l: "FAIL", w: "38px", n: 1, r: s => h("span", { class: s.sources_failed ? "neg" : "dim" }, String(s.sources_failed)) }], scans);
}
function actionList(actions) {
  if (!actions.length) return h("div", { class: "empty" }, "NO OUTSTANDING ACTIONS");
  const kc = { APPROVE: "acc", SUBMIT: "acc", "FOLLOW-UP": "acc", INTERVIEW: "pos", REVIEW: "inf", SWEEP: "mut", SOURCE: "neg" };
  return dg([{ l: "TYPE", w: "78px", r: x => h("span", { class: "st " + (kc[x.kind] || "") }, x.kind) }, { l: "ACTION", r: x => x.label }], actions, { onRow: doAction });
}
function doAction(x) {
  if (x.kind === "APPROVE" || x.kind === "SUBMIT") return go("pipe/apr/" + x.app);
  if (x.app) return openApp(x.app);
  if (x.job) return openJob(x.job);
  if (x.view) return go(x.view);
}
function appMini(apps) {
  if (!apps.length) return h("div", { class: "empty" }, "NONE");
  return dg([{ l: "TYPE", w: "78px", r: a => h("span", { class: "st " + (a._k === "INTERVIEW" ? "st-interview" : "st-warn") }, a._k) }, { l: "EMPLOYER", w: "34%", r: a => a.employer, cls: "emp" }, { l: "POSITION", r: a => a.title }],
    apps, { onRow: a => openApp(a.id) });
}

// ---------------------------------------------------------------- JOBS — Opportunity Monitor
const JCOLS = [
  { k: "_chk", l: "", w: 24, r: null },
  { k: "score", l: "MATCH", w: 64, r: j => fitCell(j.score), tip: "Compatibility 0–100 (suitability, not offer probability)" },
  { k: "_priority", l: "PRIO", w: 50, r: j => h("span", { class: "acc" }, String(priorityOf(j))), tip: "Priority = match − posting-age penalty" },
  { k: "employer", l: "EMPLOYER", w: 140, r: j => j.employer, cls: "emp" },
  { k: "title", l: "POSITION", w: 250, r: j => j.title },
  { k: "posted_at", l: "POSTED", w: 60, r: j => postedCell(j), tip: "Employer publication date (age)" },
  { k: "_status", l: "STATUS", w: 92, r: j => stLabel(statusOf(j)) },
  { k: "seniority", l: "SENIORITY", w: 104, r: j => j.seniority || "—" },
  { k: "division", l: "DIVISION", w: 140, r: j => j.domain || j.division || "—", t: j => [j.domain, j.division].filter(Boolean).join(" · ") },
  { k: "asset_class", l: "ASSET CLASS", w: 120, r: j => j.asset_class || "—" },
  { k: "location", l: "LOCATION", w: 110, r: j => shortLoc(j.location) },
  { k: "salary", l: "COMP", w: 120, r: j => compCell(j), tip: "Source-stated compensation. EST = aggregator estimate. Never inferred." },
  { k: "primary_source", l: "SOURCE", w: 72, r: j => h("span", null, srcAbbr(j.primary_source), j.n_sources > 1 ? h("span", { class: "tag inf", title: `Duplicate listings merged: ${j.n_sources} sources` }, "×" + j.n_sources) : null) },
];
function compCell(j) {
  if (!j.salary) return h("span", { class: "dim" }, "—");
  const est = /estimate/i.test(j.salary);
  return h("span", { title: est ? "Aggregator estimate — not stated by employer" : "Stated by source" }, j.salary.replace(/\s*\(.*estimate\)/i, ""), est ? h("span", { class: "tag inf" }, "EST") : null);
}
function shortLoc(loc) {
  const parts = [...new Set(String(loc || "").split(/\s*[|;]\s*|,\s*(?=[A-Z])/).map(x => x.trim()).filter(Boolean))];
  if (parts.length <= 2) return parts.join(", ") || "—";
  return `${parts.find(x => /london/i.test(x)) || parts[0]} +${parts.length - 1}`;
}
const SIDES = ["Buy-side", "Sell-side", "Lender", "Prop trading", "Agency", "Fintech", "Data / tech", "Other"];

VIEWS.jobs = vguard(async () => {
  if (S.arg) { S.f.q = S.arg.toLowerCase(); saveFilters(); }
  await loadJobs();
  const f = S.f;
  const sel = (val, opts, on, title) => h("select", { title, onchange: e => on(e.target.value) }, opts.map(([v, l]) => h("option", { value: v, selected: v === val ? true : null }, l)));
  const chk = (k, l, title) => h("label", { class: "chk", title }, h("input", { type: "checkbox", checked: f[k], onchange: e => { f[k] = e.target.checked; saveFilters(); (k === "dismissed" ? () => { S.jobs = null; VIEWS.jobs(); } : renderGrid)(); } }), l);
  const views = lget("savedViews", {});
  const postedOpts = [["", "ANY AGE"], ["1", "≤1D"], ["7", "≤7D"], ["14", "≤14D"], ["30", "≤30D"], ["90", "≤90D"]];
  if (f.posted && !postedOpts.some(x => x[0] === f.posted)) postedOpts.push([f.posted, `≤${f.posted}D`]);
  const q = h("input", { type: "search", id: "jq", placeholder: "FILTER  employer · role · asset class · division   [/]", value: f.q, style: "width:270px", oninput: e => { f.q = e.target.value; saveFilters(); renderGrid(); } });
  mount(
    ptitle("JOBS", "OPPORTUNITY MONITOR",
      h("span", { class: "lbl dim" }, "VIEW"),
      sel("", [["", "— SAVED VIEWS —"], ...Object.keys(views).map(n => [n, n])], v => { if (!v) return; Object.assign(S.f, views[v].f); S.sort = views[v].sort || S.sort; saveFilters(); S.jobs = null; VIEWS.jobs(); toast("VIEW " + v); }),
      h("button", { class: "btn", onclick: () => { const n = (prompt("Save current filters & sort as view:") || "").trim().toUpperCase(); if (!n) return; views[n] = { f: { ...S.f }, sort: S.sort }; lset("savedViews", views); VIEWS.jobs(); toast("SAVED " + n); } }, "SAVE VIEW"),
      Object.keys(views).length ? h("button", { class: "btn ghost", onclick: () => { const n = (prompt("Delete view:\n" + Object.keys(views).join(", ")) || "").trim().toUpperCase(); if (views[n]) { delete views[n]; lset("savedViews", views); VIEWS.jobs(); } } }, "DEL") : null,
      h("button", { class: "btn" + (document.documentElement.dataset.density === "expanded" ? " on" : ""), title: "Density [D]", onclick: toggleDensity }, document.documentElement.dataset.density === "expanded" ? "EXPANDED" : "COMPACT"),
      h("button", { class: "btn ghost", onclick: () => { lset("jobsFilter", {}); S.f = { q: "", min: 40, band: "", action: "", side: "", posted: null, status: "active", fo: true, newOnly: false, adj: false, hideCur: true, dismissed: false }; S.jobs = null; VIEWS.jobs(); } }, "RESET")),
    h("div", { class: "tbar" },
      h("div", { class: "grp" }, q),
      h("div", { class: "grp" }, h("span", { class: "lbl" }, "MIN"), h("input", { type: "number", min: 0, max: 100, value: f.min, style: "width:46px", oninput: e => { f.min = Number(e.target.value) || 0; saveFilters(); renderGrid(); } }),
        sel(f.band, [["", "ALL BANDS"], ["Exceptional", "EXCEPTIONAL"], ["Strong", "STRONG"], ["Credible", "CREDIBLE"], ["Stretch", "STRETCH"], ["Low", "LOW"]], v => { f.band = v; saveFilters(); renderGrid(); }),
        sel(f.action, [["", "ALL ACTIONS"], ["Apply now", "APPLY"], ["Apply — tailor", "TAILOR"], ["Stretch — review", "STRETCH"], ["Skip", "SKIP"], ["Too senior — skip", "TOO SENIOR"]], v => { f.action = v; saveFilters(); renderGrid(); })),
      h("div", { class: "grp" }, sel(f.side, [["", "ALL SIDES"], ...SIDES.map(x => [x, x.toUpperCase()])], v => { f.side = v; saveFilters(); renderGrid(); }),
        sel(f.posted || "", postedOpts, v => { f.posted = v; saveFilters(); renderGrid(); }, "Posting age"),
        sel(f.status, [["active", "ACTIVE"], ["stale", "STALE"], ["closed", "CLOSED"], ["all", "ALL STATUS"]], v => { f.status = v; saveFilters(); S.jobs = null; VIEWS.jobs(); })),
      h("div", { class: "grp", style: "border-right:0" }, chk("fo", "FRONT OFFICE", "Front office & FO-adjacent only"), chk("newOnly", "NEW TODAY"), chk("adj", "ADJACENT"), chk("hideCur", "HIDE CURRENT EMP."), chk("dismissed", "DISMISSED")),
      h("span", { class: "cnt", id: "jcount" })),
    h("div", { id: "bulk" }),
    h("div", { class: "gridwrap", id: "gw" }, h("table", { class: "dg", id: "jt" }, h("colgroup", { id: "jcg" }), h("thead", null, h("tr", { id: "jth" })), h("tbody", { id: "jb" }))));
  buildHeader(); renderGrid();
});
function toggleDensity() { const r = document.documentElement; r.dataset.density = r.dataset.density === "expanded" ? "compact" : "expanded"; lset("density", r.dataset.density); if (S.view === "jobs") VIEWS.jobs(); }
function colW(c) { return S.widths[c.k] || c.w; }
function buildHeader() {
  const cg = $("#jcg"), tr = $("#jth");
  fill(cg, ...JCOLS.map(c => h("col", { style: `width:${colW(c)}px` })));
  fill(tr, ...JCOLS.map((c, i) => {
    if (c.k === "_chk") return h("th", null, h("input", { type: "checkbox", title: "Select all visible", onchange: e => { S.filtered.forEach(j => e.target.checked ? S.bulk.add(j.id) : S.bulk.delete(j.id)); renderGrid(); } }));
    const th = h("th", { "data-k": c.k, class: S.sort.k === c.k ? "sorted" : null, title: c.tip || null, onclick: e => { if (e.target.classList.contains("rz")) return; S.sort = { k: c.k, d: S.sort.k === c.k ? -S.sort.d : (["score", "_priority", "posted_at"].includes(c.k) ? -1 : 1) }; lset("jobsSort", S.sort); buildHeader(); renderGrid(); } },
      c.l + (S.sort.k === c.k ? (S.sort.d < 0 ? " ▼" : " ▲") : ""), h("span", { class: "rz", onmousedown: e => startResize(e, c, i) }));
    return th;
  }));
}
function startResize(e, c, i) {
  e.preventDefault(); e.stopPropagation();
  const col = $("#jcg").children[i], x0 = e.clientX, w0 = colW(c);
  const mv = ev => { const w = Math.max(30, w0 + ev.clientX - x0); col.style.width = w + "px"; S.widths[c.k] = w; };
  const up = () => { document.removeEventListener("mousemove", mv); document.removeEventListener("mouseup", up); lset("colWidths", S.widths); };
  document.addEventListener("mousemove", mv); document.addEventListener("mouseup", up);
}
function filterJobs() {
  const f = S.f, terms = (f.q || "").trim().toLowerCase().split(/\s+/).filter(Boolean), t = todayISO();
  const base = (S.overview?.baseline || "").slice(0, 10);
  let hidden = 0;
  const out = (S.jobs || []).filter(j => {
    const ok = (() => {
      if ((j.score ?? 0) < f.min) return false;
      if (f.band && j.score_label !== f.band) return false;
      if (f.action && j.recommended_action !== f.action) return false;
      if (f.side && j.side !== f.side) return false;
      if (f.fo && !["front", "front_adjacent"].includes(j.function)) return false;
      if (f.newOnly && !(j.first_seen_at || "").startsWith(t)) return false;
      if (f.adj && !j.adjacent) return false;
      if (f.hideCur && j.recommended_action === "Current employer") return false;
      if (f.posted) {
        let n = ageDays(j.posted_at);
        if (n == null) { if (!j.first_seen_at || (base && j.first_seen_at.slice(0, 10) <= base)) return false; n = ageDays(j.first_seen_at); }
        if (n == null || n > Number(f.posted)) return false;
      }
      if (terms.length) { const hay = `${j.employer} ${j.title} ${j.division || ""} ${j.domain || ""} ${j.asset_class || ""} ${j.location || ""} ${j.seniority || ""} ${j.side || ""}`.toLowerCase(); if (!terms.every(w => hay.includes(w))) return false; }
      return true;
    })();
    if (!ok) hidden++;
    return ok;
  });
  const { k, d } = S.sort;
  const val = j => k === "_priority" ? priorityOf(j) : k === "_status" ? statusOf(j) : k === "posted_at" ? (j.posted_at || "") : (j[k] ?? "");
  out.sort((a, b) => { const x = val(a), y = val(b); return (x > y ? 1 : x < y ? -1 : 0) * d || (b.score - a.score); });
  return { out, hidden };
}
function renderGrid() {
  const tb = $("#jb"); if (!tb) return;
  const { out, hidden } = filterJobs(); S.filtered = out;
  if (S.sel >= out.length) S.sel = out.length - 1;
  const frag = document.createDocumentFragment();
  out.slice(0, 2000).forEach((j, i) => {
    const tr = h("tr", { "data-i": i, class: [i === S.sel ? "sel" : "", S.bulk.has(j.id) ? "chk" : "", j.dismissed ? "dim" : ""].join(" ").trim() || null,
      onclick: () => { S.sel = i; markSel(); openJob(j.id); } });
    for (const c of JCOLS) {
      if (c.k === "_chk") { tr.append(h("td", { onclick: e => e.stopPropagation() }, h("input", { type: "checkbox", checked: S.bulk.has(j.id), onchange: e => { e.target.checked ? S.bulk.add(j.id) : S.bulk.delete(j.id); tr.classList.toggle("chk", e.target.checked); renderBulk(); } }))); continue; }
      const v = c.r(j);
      tr.append(h("td", { class: c.cls || null, title: c.t ? c.t(j) : (typeof v === "string" ? v : null) }, v));
    }
    frag.append(tr);
  });
  fill(tb, frag);
  if (!out.length) tb.append(h("tr", null, h("td", { colspan: JCOLS.length, class: "empty" }, `NO MATCHES — ${hidden} hidden by filters · `, h("a", { href: "#jobs", onclick: e => { e.preventDefault(); S.f.min = 0; S.f.posted = ""; S.f.fo = false; saveFilters(); renderGrid(); } }, "RELAX FILTERS"))));
  const c = $("#jcount"); if (c) c.textContent = `${out.length} SHOWN · ${hidden} FILTERED · ${S.jobs.length} ${S.f.status.toUpperCase()}`;
  renderBulk();
}
function markSel() { document.querySelectorAll("#jb tr").forEach(r => r.classList.toggle("sel", Number(r.dataset.i) === S.sel)); document.querySelector(`#jb tr[data-i="${S.sel}"]`)?.scrollIntoView({ block: "nearest" }); }
function renderBulk() {
  const b = $("#bulk"); if (!b) return;
  if (!S.bulk.size) { fill(b, ); return; }
  const ids = [...S.bulk];
  fill(b, h("div", { class: "bulkbar" }, `${ids.length} SELECTED`,
    h("button", { class: "btn", onclick: guard(async () => { for (const id of ids) await api(`/api/jobs/${id}/shortlist`, { method: "POST" }); toast(`SHORTLISTED ${ids.length}`); S.bulk.clear(); S.jobs = null; VIEWS.jobs(); }) }, "SHORTLIST"),
    h("button", { class: "btn", onclick: guard(async () => { if (!confirm(`Dismiss ${ids.length} vacancies?`)) return; for (const id of ids) await api(`/api/jobs/${id}/dismiss`, { method: "POST" }); toast(`DISMISSED ${ids.length}`); S.bulk.clear(); S.jobs = null; VIEWS.jobs(); }) }, "DISMISS"),
    h("button", { class: "btn ghost", onclick: () => { S.bulk.clear(); renderGrid(); } }, "CLEAR")));
}

// ---------------------------------------------------------------- INTEL — contextual panel
function intelIdle() {
  const hints = {
    home: "Select any row to load intelligence here. Use TODAY for the action queue.",
    jobs: "Select a vacancy (click or J/K). Bulk-select with the checkbox column or SPACE.",
    firm: "Select an employer to see coverage, live roles and source health.",
    pipe: "Select an application to see stage, notes and audit trail.",
    int: "Select an interview to load the preparation sheet.",
  };
  fill($("#intel"), h("div", { class: "ih" }, h("div", { class: "k" }, "INTELLIGENCE", h("button", { class: "btn ghost", onclick: () => setIntel(false), title: "Hide panel  ]" }, "HIDE"))),
    h("div", { class: "intel-idle" }, h("p", null, hints[S.view] || "No selection."),
      h("table", null, h("tbody", null, [["CTRL+K", "Command"], ["/", "Filter / find"], ["J / K", "Next / prev row"], ["ENTER", "Open"], ["O", "Open application page"], ["S", "Shortlist"], ["P", "Prepare application"], ["X", "Dismiss"], ["]", "Hide / show panel"]].map(([a, b]) => h("tr", null, h("td", null, h("b", null, a)), h("td", null, b)))))));
}
function intelHead(kind, title, meta, acts) {
  setIntel(true);
  return h("div", { class: "ih" }, h("div", { class: "k" }, kind, h("button", { class: "btn ghost", onclick: () => { S.selected = null; setIntel(false); }, title: "Close  ]" }, "CLOSE")),
    h("h2", null, title), h("div", { class: "m2" }, meta), acts ? h("div", { class: "acts" }, acts) : null);
}
const W = { domain: 25, function: 15, seniority: 18, technical: 12, transactions: 15, eligibility: 5, strategic: 10 };
const openJob = guard(async id => {
  S.selected = { type: "job", id };
  const j = await api(`/api/jobs/${id}`); if (S.selected?.id !== id) return;
  const d = j.score_detail || {}, app = j.application, age = ageDays(j.posted_at);
  const el = $("#intel");
  fill(el, 
    intelHead(`VACANCY #${j.id} · ${j.status.toUpperCase()}`, j.title, h("span", null, h("b", { class: "acc" }, j.employer), ` · ${shortLoc(j.location)} · `, postedCell(j)),
      [h("span", { class: "fit-wrap" }, fitCell(j.score)), h("span", { class: "st " + actCls(j.recommended_action) }, actShort(j.recommended_action)),
        app ? stageLabel(app.stage) : null, d.material_gaps ? h("span", { class: "st st-rejected" }, "MATERIAL GAP") : null,
        h("span", { class: "grow" }),
        safeUrl(j.apply_url) ? h("a", { class: "btn pri", href: j.apply_url, target: "_blank", rel: "noopener noreferrer" }, j.apply_is_direct ? "APPLY ↗ [O]" : "LISTING ↗ [O]") : null,
        app ? null : h("button", { class: "btn", onclick: guard(async () => { await api(`/api/jobs/${id}/shortlist`, { method: "POST" }); toast("SHORTLISTED"); S.jobs = null; openJob(id); if (S.view === "jobs") VIEWS.jobs(); }) }, "SHORT [S]"),
        h("button", { class: "btn", onclick: () => prepareFor(id) }, "PREP [P]"),
        h("button", { class: "btn ghost", onclick: guard(async () => { await api(`/api/jobs/${id}/dismiss?undo=${!!j.dismissed}`, { method: "POST" }); toast(j.dismissed ? "RESTORED" : "DISMISSED"); S.jobs = null; if (S.view === "jobs") VIEWS.jobs(); }) }, j.dismissed ? "RESTORE" : "DISMISS [X]")]),
    age > 90 ? h("div", { class: "note" }, `POSTED ${age} DAYS AGO — often an evergreen / talent-pool listing or close to filled. Confirm it is live.`) : null,
    h("div", { class: "note inf" }, h("b", null, "RECOMMENDATION  "), d.recommendation || "—"),
    isec("Score build", "relative suitability · not offer probability",
      Object.entries(d.components || {}).map(([k, v]) => h("div", { class: "comp" }, h("span", { class: "mut" }, k.toUpperCase()), h("span", { class: "cb" }, h("i", { style: `width:${(100 * v / (W[k] || 1)).toFixed(0)}%` })), h("span", { class: "v" }, `${v}/${W[k]}`)))),
    isec("Vacancy data", "source-stated · — = not provided",
      kv([["Domain", d.primary_domain], ["Function", d.function_label], ["Side", d.side], ["Seniority", j.seniority || "Not stated"], ["Experience ask", j.experience_req || "Not stated"],
        ["Asset class", j.asset_class], ["Division", j.division], ["Compensation", j.salary ? compCell(j) : "Not disclosed"],
        ["Published", j.posted_at ? `${fmtDate(j.posted_at)} (${ageText(age)})` : "Not stated by source"], ["First seen", fmtDate(j.first_seen_at)],
        ["Last verified", j.last_verified_at ? ago(j.last_verified_at) + " ago" : "—"], ["Deadline", j.deadline || "Not stated"]])),
    isec("Why you fit", null, d.why?.length ? h("ul", { class: "tl" }, d.why.map(w => h("li", null, w))) : h("div", { class: "prose mut" }, "Little direct alignment found.")),
    isec("Relevant CV evidence", "verbatim · ranked by overlap", (d.evidence || []).length ? d.evidence.map(e => h("div", { class: "ev" }, e.text, h("small", null, e.source))) : h("div", { class: "dim" }, "—")),
    isec("Gaps", null, d.gaps?.length ? h("ul", { class: "tl" }, d.gaps.map(g => h("li", { class: g.material ? "gap-m" : "gap-n" }, (g.material ? "MATERIAL · " : g.material === null ? "CONFIRM · " : "MINOR · "), g.gap, g.note ? h("span", { class: "dim" }, " — " + g.note) : null))) : h("div", { class: "dim" }, "No requirement gaps detected.")),
    isec("Positioning", null, h("div", { class: "prose" }, d.positioning || "—")),
    isec("AI analysis", "AI-GENERATED · optional · advert treated as untrusted",
      j.ai_analysis ? aiBlock(j.ai_analysis) : h("button", { class: "btn", onclick: guard(async e => { e.target.disabled = true; e.target.textContent = "ANALYSING…"; try { await api(`/api/jobs/${id}/ai`, { method: "POST" }); openJob(id); } finally { e.target.disabled = false; } }) }, S.overview?.ai_enabled ? "RUN AI ANALYSIS" : "AI NOT CONFIGURED (SYS)")),
    isec("Sources", `${j.sources.length} listing(s) · duplicates merged`,
      dg([{ l: "SOURCE", r: s => s.name || s.source_key }, { l: "SEEN", w: "50px", r: s => ago(s.last_seen_at) }, { l: "", w: "56px", r: s => ext(s.url, "OPEN ↗") }], j.sources)),
    isec("Full description", "external content · plain text", h("div", { class: "desc" }, j.description || "Not provided by source.")));
  el.scrollTop = 0;
});
function aiBlock(a) {
  return h("div", null, h("div", { class: "tag acc", style: "margin:0 0 4px 0;display:inline-block" }, "AI-GENERATED · " + (a._model || "")),
    a.injection_warning ? h("div", { class: "note neg", style: "margin:4px 0" }, "POSSIBLE PROMPT-INJECTION TEXT IN ADVERT: ", a.injection_warning) : null,
    h("div", { class: "prose" }, a.fit_summary), h("div", { class: "mut" }, "AI RECOMMENDATION: ", String(a.recommendation || "").toUpperCase()),
    h("ul", { class: "tl" }, (a.strengths || []).map(s => h("li", null, s))),
    h("ul", { class: "tl" }, (a.gaps || []).map(g => h("li", { class: g.material ? "gap-m" : "gap-n" }, g.gap, h("span", { class: "dim" }, " — " + g.mitigation)))),
    h("div", { class: "prose" }, h("b", null, "Positioning: "), a.positioning),
    a.interview_angles?.length ? h("ul", { class: "tl" }, a.interview_angles.map(s => h("li", null, s))) : null);
}
const prepareFor = guard(async jobId => {
  const a = await api(`/api/jobs/${jobId}/shortlist`, { method: "POST" });
  await api(`/api/applications/${a.id}/prepare`, { method: "POST" });
  toast("PACKAGE PREPARED → PIPE › APPROVAL"); invalidate(); go("pipe/apr/" + a.id);
});
const openApp = guard(async id => {
  S.selected = { type: "app", id };
  const a = await api(`/api/applications/${id}`);
  const stageSel = h("select", null, ["shortlisted", "preparing", "interview", "offer", "rejected", "withdrawn"].map(s => h("option", { value: s, selected: s === a.stage ? true : null }, STAGE_NAME[s].toUpperCase())));
  const note = h("input", { type: "text", class: "grow", placeholder: "Note (optional)" });
  const add = h("input", { type: "text", class: "grow", placeholder: "Add note…" });
  fill($("#intel"), 
    intelHead(`APPLICATION #${a.id}`, a.title, h("span", null, h("b", { class: "acc" }, a.employer), " · ", a.location || ""),
      [stageLabel(a.stage), h("span", { class: "grow" }), ext(a.apply_url, "APPLY PAGE ↗"), h("button", { class: "btn", onclick: () => openJob(a.job_id) }, "VACANCY"),
        h("button", { class: "btn pri", onclick: () => go("pipe/apr/" + a.id) }, a.package ? "REVIEW PACKAGE" : "PREPARE")]),
    isec("Update stage", "approval & submission only via PIPE › APPROVAL",
      h("div", { class: "row" }, stageSel, note, h("button", { class: "btn", onclick: guard(async () => { await api(`/api/applications/${id}/stage`, { method: "POST", body: { stage: stageSel.value, note: note.value } }); toast("STAGE UPDATED"); invalidate(); openApp(id); if (["pipe", "int", "home"].includes(S.view)) render(); }) }, "SET"))),
    isec("Notes", null, h("div", { class: "desc", style: "max-height:160px" }, a.notes || "No notes."),
      h("div", { class: "row", style: "margin-top:4px" }, add, h("button", { class: "btn", onclick: guard(async () => { if (!add.value.trim()) return; await api(`/api/applications/${id}/note`, { method: "POST", body: { note: add.value } }); openApp(id); }) }, "ADD"))),
    isec("Audit trail", `${a.events.length} events`, dg([{ l: "TIME", w: "96px", r: e => e.ts.replace("T", " ").slice(5, 16) }, { l: "EVENT", w: "96px", r: e => e.event.toUpperCase() }, { l: "DETAIL", r: e => e.detail || "", cls: "wrap" }], a.events)));
});

// ---------------------------------------------------------------- SCAN — Market Scanner
VIEWS.scan = vguard(async () => {
  const [src, a] = await Promise.all([api("/api/sources"), S.analytics ? Promise.resolve(S.analytics) : api("/api/analytics")]);
  S.analytics = a;
  const auto = src.filter(s => s.kind !== "manual"), manual = src.filter(s => s.kind === "manual" && s.enabled);
  const cnt = st => auto.filter(s => s.status === st && s.enabled).length;
  const state = S.overview?.scan_state || {};
  const m = (l, v, cls) => h("div", { class: "m " + (cls || "") }, h("div", { class: "l" }, l), h("div", { class: "v" }, String(v)));
  mount(
    ptitle("SCAN", "MARKET SCANNER · OFFICIAL PUBLIC JOB APIS · FAILURES NEVER HIDDEN",
      state.running ? h("span", { class: "acc" }, "SCANNING · " + (state.progress || "")) : null,
      h("button", { class: "btn pri", onclick: scanNow, disabled: state.running ? true : null }, "RUN FULL SCAN [R]")),
    h("div", { style: "padding:6px 6px 0" }, h("div", { class: "mstrip" },
      m("Automated", auto.filter(s => s.enabled).length), m("Operational", cnt("ok"), "pos"), m("Failing", cnt("error"), cnt("error") ? "neg" : ""),
      m("Needs key", cnt("not_configured"), cnt("not_configured") ? "acc" : ""), m("Pending", cnt("never_scanned")), m("Manual sweep", manual.length),
      m("Unchecked today", manual.filter(s => !(s.manual_checked_at || "").startsWith(todayISO())).length, "acc"))),
    h("div", { class: "grid g3" },
      pnl("Scan history", `${a.scans.length} runs`, scanTable(a.scans.slice().reverse()), { flush: true }),
      pnl("New per scan", null, vbars(a.scans.slice(-20).map(s => ({ label: "#" + s.id, n: s.new_jobs })))),
      pnl("Source yield", "relevant / live / London", dg([{ l: "SOURCE", r: x => x.name }, { l: "REL", w: "38px", n: 1, r: x => h("span", { class: x.relevant ? "acc" : "dim" }, String(x.relevant)) }, { l: "LIVE", w: "40px", n: 1, r: x => String(x.live) }, { l: "LDN", w: "40px", n: 1, r: x => String(x.london) }], a.yield.slice(0, 14)), { flush: true }),
      pnl("Source health", "automated", dg([
        { l: "SOURCE", w: "18%", r: s => s.employer || s.name, cls: "emp" }, { l: "TYPE", w: "52px", r: s => srcAbbr(s.key) }, { l: "CATEGORY", w: "11%", r: s => cap(s.category).toUpperCase() },
        { l: "STATUS", w: "74px", r: s => { const [t, c] = srcStatus(s.status); return h("span", { class: "st st-" + c }, t); } },
        { l: "LAST", w: "48px", r: s => ago(s.last_scan_at) }, { l: "OK AT", w: "52px", r: s => ago(s.last_success_at) },
        { l: "FETCH", w: "48px", n: 1, r: s => String(s.jobs_last) }, { l: "LDN", w: "40px", n: 1, r: s => String(s.london_last) }, { l: "SR%", w: "44px", n: 1, r: s => s.success_rate == null ? "—" : String(s.success_rate) },
        { l: "ERROR / LIMITATION", r: s => h("span", { class: s.status === "error" ? "neg" : "dim" }, s.last_error || s.access_note || "") },
        { l: "", w: "150px", r: s => h("span", { class: "row", style: "flex-wrap:nowrap" },
          h("button", { class: "btn ghost", title: "Scan this source", onclick: guard(async e => { e.stopPropagation(); await api("/api/scan", { method: "POST", body: { sources: [s.key] } }); toast("SCANNING " + s.name); pollScan(); }) }, "SCAN"),
          h("button", { class: "btn ghost", onclick: guard(async e => { e.stopPropagation(); await api(`/api/sources/${encodeURIComponent(s.key)}`, { method: "PATCH", body: { enabled: !s.enabled } }); VIEWS.scan(); }) }, s.enabled ? "OFF" : "ON"), ext(s.careers_url, "BOARD")) }],
        auto, { rowCls: s => s.enabled ? "" : "dim" }), { cls: "span4", flush: true }),
      pnl("Manual sweep", "no permitted automated feed · NOT scanned · open, check, mark", dg([
        { l: "SOURCE", w: "22%", r: s => s.name, cls: "emp" }, { l: "CATEGORY", w: "12%", r: s => cap(s.category).toUpperCase() }, { l: "LIMITATION", r: s => h("span", { class: "dim" }, s.access_note || "") },
        { l: "CHECKED", w: "70px", r: s => h("span", { class: (s.manual_checked_at || "").startsWith(todayISO()) ? "pos" : "dim" }, s.manual_checked_at ? ago(s.manual_checked_at) : "NEVER") },
        { l: "", w: "120px", r: s => h("span", { class: "row", style: "flex-wrap:nowrap" }, ext(s.careers_url, "OPEN ↗"), h("button", { class: "btn ghost", onclick: guard(async e => { e.stopPropagation(); await api(`/api/sources/${encodeURIComponent(s.key)}/checked`, { method: "POST" }); VIEWS.scan(); }) }, "✓ DONE")) }],
        manual), { cls: "span4", flush: true }),
      pnl("Add source", "GH job-boards.greenhouse.io/<token> · LV jobs.lever.co/<token> · AS jobs.ashbyhq.com/<token> · WD <tenant>.wdN.myworkdayjobs.com/<site>", addSourceForm(), { cls: "span4" })));
});
function addSourceForm() {
  const emp = h("input", { type: "text", placeholder: "EMPLOYER" }), kind = h("select", null, ["greenhouse", "lever", "ashby", "smartrecruiters", "workday", "manual"].map(k => h("option", { value: k }, k.toUpperCase())));
  const cat = h("select", null, ["credit_fund", "investment_bank", "asset_manager", "hedge_fund", "advisory", "specialty_lender", "insurer_pension", "rating_agency", "fintech", "trading_firm", "data_provider", "recruiter", "other"].map(k => h("option", { value: k }, cap(k).toUpperCase())));
  const token = h("input", { type: "text", placeholder: "BOARD TOKEN" }), host = h("input", { type: "text", placeholder: "WORKDAY HOST" }), tenant = h("input", { type: "text", placeholder: "TENANT", style: "width:80px" }), site = h("input", { type: "text", placeholder: "SITE", style: "width:100px" }), url = h("input", { type: "text", placeholder: "CAREERS URL (MANUAL)" });
  return h("div", { class: "row" }, emp, kind, cat, token, host, tenant, site, url,
    h("button", { class: "btn pri", onclick: guard(async () => { const r = await api("/api/sources", { method: "POST", body: { employer: emp.value, kind: kind.value, category: cat.value, token: token.value, host: host.value, tenant: tenant.value, site: site.value, careers_url: url.value } }); toast("ADDED " + r.key); if (kind.value !== "manual") { await api("/api/scan", { method: "POST", body: { sources: [r.key] } }); pollScan(); } VIEWS.scan(); }) }, "ADD & TEST"));
}

// ---------------------------------------------------------------- PIPE — Application Pipeline
const LANES = ["shortlisted", "preparing", "awaiting_approval", "approved", "submitted", "interview", "offer", "rejected", "withdrawn"];
VIEWS.pipe = vguard(async () => {
  const [tab, appId] = (S.arg || "board").split("/");
  const apps = await api("/api/applications");
  const tabs = h("div", { class: "tabs" }, [["board", "BOARD"], ["track", "TRACKER"], ["apr", "APPROVAL QUEUE"]].map(([k, l]) => h("a", { href: "#pipe/" + k, class: tab === k ? "on" : null }, l)));
  const head = ptitle("PIPE", "DISCOVERED → SHORTLISTED → REVIEW → APPROVED → APPLIED → INTERVIEW → OFFER / REJECTED / ARCHIVED");
  if (tab === "apr") return approvalView(head, tabs, apps, Number(appId) || null);
  if (!apps.length) return mount(head, tabs, h("div", { class: "empty" }, "NO APPLICATIONS — SHORTLIST FROM JOBS [S]"));
  if (tab === "track") {
    return mount(head, tabs, dg([
      { l: "STATUS", w: "92px", r: a => stageLabel(a.stage) }, { l: "STAGE", w: "120px", r: a => STAGE_NAME[a.stage].toUpperCase() }, { l: "EMPLOYER", w: "16%", r: a => a.employer, cls: "emp" }, { l: "POSITION", r: a => a.title },
      { l: "MATCH", w: "64px", r: a => fitCell(a.score) }, { l: "UPDATED", w: "70px", r: a => ago(a.updated_at) }, { l: "APPLIED", w: "84px", r: a => fmtDate(a.submitted_at) },
      { l: "VACANCY", w: "70px", r: a => h("span", { class: a.job_status === "active" ? "pos" : "acc" }, a.job_status.toUpperCase()) }, { l: "", w: "60px", r: a => ext(a.apply_url, "OPEN ↗") }],
      apps, { onRow: a => openApp(a.id), selKey: a => S.selected?.type === "app" && S.selected.id === a.id }));
  }
  const by = Object.fromEntries(LANES.map(l => [l, []])); apps.forEach(a => (by[a.stage] || (by[a.stage] = [])).push(a));
  mount(head, tabs, h("div", { class: "board" }, LANES.map(l => h("div", { class: "lane" },
    h("h4", null, h("span", { class: "st st-" + (STAGE_STATUS[l] || "").toLowerCase() }, STAGE_NAME[l].toUpperCase()), h("span", null, String(by[l].length))),
    by[l].map(a => h("div", { class: "card" + (S.selected?.type === "app" && S.selected.id === a.id ? " sel" : ""), onclick: () => openApp(a.id) },
      h("b", null, a.employer), h("span", null, a.title), h("span", { class: "row" }, fitCell(a.score), h("span", { class: "dim" }, ago(a.updated_at)))))))));
});
function approvalView(head, tabs, apps, selId) {
  const q = apps.filter(a => ["awaiting_approval", "approved", "preparing", "shortlisted"].includes(a.stage));
  selId = selId || q.find(a => a.stage === "awaiting_approval")?.id || null;
  const right = h("div", { style: "min-width:0" }, selId ? h("div", { class: "loading" }, "LOADING PACKAGE") : h("div", { class: "empty" }, "SELECT AN APPLICATION · OR PREPARE ONE FROM JOBS [P]"));
  mount(head, tabs, h("div", { class: "grid", style: "grid-template-columns:minmax(240px,320px) minmax(0,1fr);align-items:start" },
    pnl("Queue", String(q.length), q.length ? dg([{ l: "STATUS", w: "80px", r: a => stageLabel(a.stage) }, { l: "EMPLOYER", w: "40%", r: a => a.employer, cls: "emp" }, { l: "POSITION", r: a => a.title }], q,
      { onRow: a => go("pipe/apr/" + a.id), selKey: a => a.id === selId }) : h("div", { class: "empty" }, "NOTHING TO REVIEW"), { flush: true }), right));
  if (selId) renderApproval(selId, right);
}
const renderApproval = guard(async (id, root) => {
  const a = await api(`/api/applications/${id}`);
  if (!a.package) {
    fill(root, pnl("Application review", `${a.title} @ ${a.employer}`, h("div", { class: "row" }, h("span", { class: "mut" }, "NO PACKAGE YET."),
      h("button", { class: "btn pri", onclick: guard(async () => { await api(`/api/applications/${id}/prepare`, { method: "POST" }); renderApproval(id, root); }) }, "PREPARE PACKAGE"))));
    return;
  }
  const pkg = a.package, ap = a.approval_current;
  const letter = h("textarea", { rows: 16 }, pkg.cover_letter);
  const amend = h("textarea", { rows: 5 }, pkg.cv_amendments.join("\n"));
  const answers = pkg.screening_answers.map(s => ({ s, el: s.status === "answer_yourself" ? null : h("textarea", { rows: s.key === "why_role" ? 4 : 1 }, s.answer || "") }));
  const copy = txt => h("button", { class: "btn ghost", title: "Copy to clipboard", onclick: guard(async () => { await navigator.clipboard.writeText(txt()); toast("COPIED"); }) }, "COPY");
  const save = guard(async () => {
    const np = structuredClone(pkg);
    np.cover_letter = letter.value; np.cv_amendments = amend.value.split("\n").map(x => x.trim()).filter(Boolean);
    np.screening_answers = answers.map(({ s, el }) => ({ ...s, answer: el ? el.value : s.answer, status: el && el.value.trim() && s.status === "missing" ? "edited" : s.status }));
    const r = await api(`/api/applications/${id}/package`, { method: "PUT", body: { package: np } });
    toast(r.approval_voided ? "SAVED — PREVIOUS APPROVAL VOIDED" : "SAVED"); renderApproval(id, root);
  });
  fill(root, h("div", { class: "grid", style: "padding:0;gap:6px" },
    pkg.missing_info.length ? h("div", { class: "note neg", style: "margin:0" }, h("b", null, "MISSING REQUIRED INFORMATION  "), pkg.missing_info.join(" · "), " — fill below or in ", h("a", { href: "#cv" }, "CV › Application answers")) : null,
    ap ? h("div", { class: "note pos", style: "margin:0" }, h("b", null, "APPROVED "), ago(a.approved_at) + " AGO — bound to this exact content. Any edit voids approval.", h("div", { class: "hash" }, "SHA256 " + a.approved_hash))
      : h("div", { class: "note", style: "margin:0" }, "REVIEW EVERY FIELD. Approval binds to this employer, this vacancy and this exact content.", h("div", { class: "hash" }, "SHA256 " + a.package_hash)),
    pnl("Binding", null, kv([["Employer", pkg.job.employer], ["Vacancy", `${pkg.job.title} (#${pkg.job.id})`], ["Submit at", ext(pkg.job.apply_url, pkg.job.apply_url || "—")],
      ["CV version", pkg.cv_version ? `${pkg.cv_version.label} — ${pkg.cv_version.filename} (sha ${pkg.cv_version.sha256}) · ${pkg.cv_version.note}` : "No CV"]])),
    h("div", { class: "grid g2", style: "padding:0" },
      pnl("Key selling points", null, h("ul", { class: "tl" }, pkg.selling_points.map(x => h("li", null, x)))),
      pnl("Experience gaps", null, h("ul", { class: "tl" }, pkg.gaps.map(g => h("li", { class: g.material ? "gap-m" : "gap-n" }, (g.material ? "MATERIAL · " : ""), g.gap, h("span", { class: "dim" }, g.note ? " — " + g.note : "")))))),
    pnl("Transaction examples", "verbatim from CV", pkg.transaction_examples.map(e => h("div", { class: "ev" }, e.text, h("small", null, e.source)))),
    pnl("Suggested CV amendments", "suggestions only — original CV never modified", amend),
    pnl("Cover letter", "draft · CV facts only", letter, { right: copy(() => letter.value) }),
    pnl("Screening answers", null, dg([
      { l: "QUESTION", w: "34%", cls: "wrap", r: ({ s }) => h("span", null, s.question, " ", h("span", { class: "st " + (s.status === "missing" ? "st-rejected" : ["verified", "from_cv"].includes(s.status) ? "st-ok" : "st-warn") }, s.status.replace(/_/g, " "))) },
      { l: "ANSWER", cls: "wrap", r: ({ el }) => el || h("span", { class: "dim" }, "SENSITIVE — answer yourself on the form. Axiom never infers these.") },
      { l: "", w: "54px", r: ({ el }) => el ? copy(() => el.value) : null }], answers), { flush: true }),
    h("div", { class: "row" },
      h("button", { class: "btn", onclick: save }, "SAVE EDITS"),
      h("button", { class: "btn", onclick: guard(async () => { if (!confirm("Regenerate the package from your profile? Your edits will be replaced.")) return; await api(`/api/applications/${id}/prepare`, { method: "POST" }); renderApproval(id, root); }) }, "REGENERATE"),
      h("button", { class: "btn", onclick: guard(async () => { const r = await api(`/api/applications/${id}/export`, { method: "POST" }); r.files.forEach(f => { const l = h("a", { href: `/api/applications/${id}/export/${encodeURIComponent(f)}`, download: f }); document.body.append(l); l.click(); l.remove(); }); toast("EXPORTED " + r.files.length + " FILES"); }) }, "EXPORT DOCS"),
      h("span", { class: "grow" }),
      ap ? null : h("button", { class: "btn pri", disabled: pkg.missing_info.length ? true : null, onclick: guard(async () => {
        if (!confirm(`Approve application to ${pkg.job.employer} — ${pkg.job.title}?\n\nThis approves the exact content shown. Any later edit voids it.`)) return;
        await api(`/api/applications/${id}/approve`, { method: "POST", body: { package_hash: a.package_hash } }); toast("APPROVED"); invalidate(); renderApproval(id, root); }) }, "APPROVE APPLICATION")),
    ap ? guided(pkg, id) : null));
});
function guided(pkg, id) {
  const conf = h("input", { type: "text", class: "grow", placeholder: "Confirmation evidence — e.g. Ref 48213, confirmation email 14:05" });
  const method = h("select", null, [["manual_portal", "EMPLOYER PORTAL"], ["manual_email", "EMAIL"], ["recruiter", "VIA RECRUITER"], ["other", "OTHER"]].map(([v, l]) => h("option", { value: v }, l)));
  const steps = ["Open the application page", "Upload the original CV (unmodified) — or your own tailored copy", "Paste cover letter (export or copy)", "Paste prepared screening answers", "Answer diversity / sensitive questions yourself", "Submit and keep the confirmation email / reference"];
  return pnl("Guided submission", "automated submission not enabled — you submit, Axiom records",
    h("div", null, h("div", { class: "row" }, ext(pkg.job.apply_url, "1 · OPEN APPLICATION PAGE ↗"), h("a", { href: `/api/cv/${pkg.cv_version?.id}/download` }, "2 · DOWNLOAD ORIGINAL CV")),
      steps.map((s, i) => h("label", { class: "chk", style: "display:flex;margin:3px 0" }, h("input", { type: "checkbox" }), `${i + 1}. ${s}`)),
      h("div", { class: "row", style: "margin-top:6px" }, method, conf,
        h("button", { class: "btn pri", onclick: guard(async () => { await api(`/api/applications/${id}/submitted`, { method: "POST", body: { method: method.value, confirmation: conf.value } }); toast("RECORDED AS APPLIED"); invalidate(); go("pipe/track"); }) }, "CONFIRM SUBMITTED")),
      h("div", { class: "dim", style: "margin-top:4px" }, "Only confirm after you have actually submitted. Recorded in the audit trail.")));
}

// ---------------------------------------------------------------- FIRM — Employer Intelligence
VIEWS.firm = vguard(async () => {
  const firms = await loadFirms(); await loadJobs();
  const st = Object.assign({ q: "", cov: "", rel: false }, lget("firmFilter", {}));
  if (S.arg) st.q = S.arg.toLowerCase();
  const q = h("input", { type: "search", id: "fq", value: st.q, placeholder: "FILTER EMPLOYERS  [/]", style: "width:240px" });
  const cov = h("select", null, [["", "ALL COVERAGE"], ["AUTO", "AUTO-SCANNED"], ["MANUAL", "MANUAL SWEEP"], ["AGGREGATOR", "AGGREGATOR ONLY"]].map(([v, l]) => h("option", { value: v, selected: v === st.cov ? true : null }, l)));
  const rel = h("input", { type: "checkbox", checked: st.rel });
  const body = h("div", { class: "gridwrap", style: "height:calc(100vh - var(--cmd-h) - var(--status-h) - 58px)" });
  const draw = () => {
    lset("firmFilter", { q: q.value, cov: cov.value, rel: rel.checked });
    const terms = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = firms.filter(f => (!cov.value || f.coverage === cov.value) && (!rel.checked || f.relevant) && terms.every(t => `${f.name} ${f.category} ${f.side}`.toLowerCase().includes(t)));
    $("#fcount").textContent = `${rows.length} OF ${firms.length} EMPLOYERS`;
    fill(body, dg([
      { l: "EMPLOYER", w: "22%", r: f => f.name, cls: "emp" }, { l: "CATEGORY", w: "13%", r: f => cap(f.category).toUpperCase() }, { l: "SIDE", w: "10%", r: f => f.side.toUpperCase() },
      { l: "COVERAGE", w: "92px", r: f => h("span", { class: "st " + (f.coverage === "AUTO" ? "st-ok" : f.coverage === "MANUAL" ? "st-warn" : "st-off") }, f.coverage) },
      { l: "ACTIVE", w: "56px", n: 1, r: f => String(f.active) }, { l: "LIVE", w: "48px", n: 1, r: f => String(f.live) }, { l: "REL", w: "44px", n: 1, r: f => h("span", { class: f.relevant ? "acc" : "dim" }, String(f.relevant)) },
      { l: "BEST", w: "64px", r: f => f.active ? fitCell(f.best) : h("span", { class: "dim" }, "—") }, { l: "AVG TOP5", w: "64px", n: 1, r: f => f.avg_top == null ? "—" : String(f.avg_top) },
      { l: "APPS", w: "44px", n: 1, r: f => String(f.apps) }, { l: "LAST SEEN", w: "70px", r: f => f.last_seen ? ago(f.last_seen) : "—" }], rows,
      { onRow: f => openFirm(f.norm), selKey: f => S.selected?.type === "firm" && S.selected.id === f.norm }));
    if (S.arg && rows.length && S.selected?.id !== rows[0].norm) openFirm(rows[0].norm);
  };
  q.oninput = draw; cov.onchange = draw; rel.onchange = draw;
  mount(ptitle("FIRM", "EMPLOYER INTELLIGENCE · COVERAGE, LIVE ROLES, SOURCE HEALTH"),
    h("div", { class: "tbar" }, h("div", { class: "grp" }, q), h("div", { class: "grp" }, cov), h("label", { class: "chk" }, rel, "WITH RELEVANT LIVE ROLES"), h("span", { class: "cnt", id: "fcount" })), body);
  draw();
});
const openFirm = guard(async norm => {
  S.selected = { type: "firm", id: norm };
  const [firms, jobs] = await Promise.all([loadFirms(), loadJobs()]);
  const f = firms.find(x => x.norm === norm); if (!f) return;
  const roles = jobs.filter(j => (j.employer_norm || "") === norm).sort((a, b) => b.score - a.score);
  fill($("#intel"), 
    intelHead("EMPLOYER", f.name, `${cap(f.category).toUpperCase()} · ${f.side.toUpperCase()} · COVERAGE ${f.coverage}`,
      [h("button", { class: "btn", onclick: () => { S.f.q = f.name.toLowerCase(); S.f.min = 0; saveFilters(); go("jobs"); } }, "ALL ROLES IN JOBS")]),
    isec("Summary", null, kv([["Active roles", f.active], ["In window", f.live], ["Relevant (live)", f.relevant], ["Best match", f.best || "—"], ["Avg top-5", f.avg_top ?? "—"], ["Applications", f.apps], ["Last seen", f.last_seen ? ago(f.last_seen) + " ago" : "—"]])),
    isec("Sources", `${f.sources.length}`, f.sources.length ? dg([{ l: "TYPE", w: "44px", r: s => srcAbbr(s.key) }, { l: "STATUS", w: "80px", r: s => { const [t, c] = srcStatus(s.status); return h("span", { class: "st st-" + c }, t); } },
      { l: "CHECKED", w: "64px", r: s => s.kind === "manual" ? (s.checked ? ago(s.checked) : "NEVER") : "—" }, { l: "", r: s => h("span", { class: "row", style: "flex-wrap:nowrap" }, ext(s.url, "CAREERS ↗"),
        s.kind === "manual" ? h("button", { class: "btn ghost", onclick: guard(async () => { await api(`/api/sources/${encodeURIComponent(s.key)}/checked`, { method: "POST" }); S.firms = null; openFirm(norm); }) }, "✓ DONE") : null) }], f.sources)
      : h("div", { class: "dim" }, "Seen via aggregator only — no direct source registered. Add one in SCAN.")),
    isec("Roles", `${roles.length} active · by match`, roles.length ? dg([{ l: "MATCH", w: "60px", r: j => fitCell(j.score) }, { l: "POSITION", r: j => j.title }, { l: "POSTED", w: "54px", r: j => postedCell(j) }, { l: "STATUS", w: "80px", r: j => stLabel(statusOf(j)) }], roles.slice(0, 60), { onRow: j => openJob(j.id) })
      : h("div", { class: "dim" }, "No active London roles from this employer.")));
});

// ---------------------------------------------------------------- NET — not built (honest state)
VIEWS.net = () => mount(ptitle("NET", "NETWORKING"),
  h("div", { class: "note" }, h("b", null, "MODULE NOT BUILT.  "), "Axiom does not store any contact or relationship data yet, so nothing is shown here. Nothing on this screen is simulated."),
  pnl("Planned scope", "Phase 4 · PROGRESS.md", h("ul", { class: "tl" }, ["Contact registry linked to FIRM records (name, role, firm, source of introduction)", "Outreach log and follow-up reminders surfaced in TODAY", "Referral tracking against PIPE applications", "Manual entry first; no scraping of LinkedIn or other platforms"].map(x => h("li", null, x)))));

// ---------------------------------------------------------------- CV — CV Intelligence
VIEWS.cv = vguard(async () => {
  const [{ profile: p, cvs }, qa] = await Promise.all([api("/api/profile"), api("/api/qa")]);
  const file = h("input", { type: "file", accept: ".pdf,.docx" });
  const prov = x => { const v = x?.provenance || ""; return h("span", { class: "st " + (v === "verified" ? "st-ok" : v === "inferred" ? "st-review" : "st-warn") }, v.replace("_", " ")); };
  const editable = (field, label, x, isList) => {
    const inp = h("input", { type: "text", class: "grow", value: Array.isArray(x?.value) ? x.value.join(", ") : (x?.value ?? "") });
    return { label, inp, x, save: guard(async () => { const v = isList ? inp.value.split(",").map(s => s.trim()).filter(Boolean) : inp.value; await api("/api/profile", { method: "PUT", body: { field, value: v } }); toast("CONFIRMED"); VIEWS.cv(); }) };
  };
  const prefs = p ? [editable("career_objectives", "Career objectives", p.career_objectives), editable("geography", "Geography", p.geography), editable("target_levels", "Target levels", p.target_levels, true),
    editable("work_authorisation", "UK work authorisation", p.work_authorisation), editable("notice_period", "Notice period", p.notice_period), editable("salary_expectation", "Salary expectation", p.salary_expectation),
    editable("excluded_employers", "Excluded employers", p.excluded_employers, true)] : [];
  mount(ptitle("CV", "CV INTELLIGENCE · PROVENANCE: VERIFIED = CV/CONFIRMED · INFERRED = RULES · NEEDS CONFIRMATION = NOT IN CV"),
    h("div", { class: "grid g2" },
      pnl("CV documents", "PDF/DOCX ≤10MB · originals stored read-only", h("div", null,
        h("div", { class: "row" }, file, h("button", { class: "btn pri", onclick: guard(async () => { if (!file.files[0]) return toast("CHOOSE A PDF OR DOCX", true); const fd = new FormData(); fd.append("file", file.files[0]); fd.append("label", "Original CV"); const r = await api("/api/cv", { method: "POST", body: fd }); toast(`CV PARSED · ${r.rescored} RE-SCORED`); invalidate(); VIEWS.cv(); }) }, cvs.length ? "UPLOAD REPLACEMENT" : "UPLOAD CV")),
        cvs.length ? dg([{ l: "", w: "84px", r: c => c.is_primary ? h("span", { class: "st st-ok" }, "PRIMARY") : h("button", { class: "btn ghost", onclick: guard(async () => { await api(`/api/cv/${c.id}/primary`, { method: "POST" }); VIEWS.cv(); }) }, "MAKE PRIMARY") },
          { l: "FILE", r: c => c.filename }, { l: "UPLOADED", w: "84px", r: c => fmtDate(c.uploaded_at) }, { l: "SHA", w: "120px", r: c => h("span", { class: "hash" }, c.sha256.slice(0, 16)) }, { l: "", w: "50px", r: c => h("a", { href: `/api/cv/${c.id}/download` }, "GET") }], cvs) : null)),
      p ? pnl("Snapshot", null, kv([["Name", h("span", null, p.name?.value || "—", " ", prov(p.name))], ["Full-time exp.", h("span", null, `${p.experience_years_fulltime?.value} yrs `, prov(p.experience_years_fulltime))],
        ["Seniority", h("span", null, p.seniority?.value, " ", prov(p.seniority))], ["Stated skills", (p.technical_skills_stated || []).map(s => s.value).join(" · ")], ["Detected skills", (p.skills_detected || []).map(s => s.label).join(" · ")]]))
        : pnl("Profile", null, h("div", { class: "empty" }, "UPLOAD YOUR CV TO BUILD THE CANDIDATE PROFILE")),
      p ? pnl("Preferences & eligibility", "confirm to lock", dg([{ l: "FIELD", w: "160px", r: e => e.label }, { l: "VALUE", r: e => e.inp }, { l: "PROVENANCE", w: "130px", r: e => prov(e.x) }, { l: "", w: "74px", r: e => h("button", { class: "btn", onclick: e.save }, "CONFIRM") }], prefs), { cls: "span4", flush: true }) : null,
      p ? pnl("Employment history", null, (p.employment || []).map(r => h("div", { style: "margin-bottom:6px" }, h("div", null, h("b", { class: "acc" }, r.employer), " — ", r.title || "", " ", h("span", { class: "dim" }, `${r.start || "?"} → ${r.end || "present"}`), " ", prov(r)),
        r.context ? h("div", { class: "prose mut" }, r.context) : null, h("ul", { class: "tl" }, r.bullets.map(b => h("li", null, b)))))) : null,
      p ? pnl("Education · projects · transferable skills", null, h("div", null,
        (p.education || []).map(e => h("div", null, h("b", null, e.institution), " ", h("span", { class: "dim" }, e.dates || ""), h("ul", { class: "tl" }, e.details.map(d => h("li", null, d))))),
        (p.projects || []).map(r => h("div", null, h("b", null, r.name), h("ul", { class: "tl" }, r.bullets.map(b => h("li", null, b))))),
        h("div", { style: "margin-top:4px" }, h("b", null, "Transferable "), prov(p.transferable_skills)), h("ul", { class: "tl" }, (p.transferable_skills?.value || []).map(t => h("li", null, t))))) : null,
      pnl("Application answers", "reusable · sensitive items never inferred or auto-filled", dg([
        { l: "QUESTION", w: "36%", r: r => r.question },
        { l: "ANSWER", r: r => { r._inp = h("input", { type: "text", style: "width:100%", value: r.answer || "", placeholder: r.sensitive ? "Optional — only if you want it stored" : "" }); return r._inp; } },
        { l: "STATUS", w: "130px", r: r => h("span", { class: "st " + ({ verified: "st-ok", from_cv: "st-ok", sensitive: "st-rejected", needs_confirmation: "st-warn" }[r.status] || "") }, r.status.replace(/_/g, " ")) },
        { l: "", w: "60px", r: r => h("button", { class: "btn", onclick: guard(async () => { await api(`/api/qa/${r.key}`, { method: "PUT", body: { answer: r._inp.value } }); toast("SAVED"); }) }, "SAVE") }], qa), { cls: "span4", flush: true })));
});

// ---------------------------------------------------------------- INT — Interview Preparation
VIEWS.int = vguard(async () => {
  const apps = (await api("/api/applications")).filter(a => ["interview", "offer", "submitted"].includes(a.stage));
  const live = apps.filter(a => a.stage !== "submitted"), wait = apps.filter(a => a.stage === "submitted");
  mount(ptitle("INT", "INTERVIEW PREPARATION · BUILT FROM YOUR VERIFIED CV EVIDENCE AND THE VACANCY ANALYSIS"),
    h("div", { class: "grid g2" },
      pnl("At interview / offer", String(live.length), live.length ? dg([{ l: "STATUS", w: "88px", r: a => stageLabel(a.stage) }, { l: "EMPLOYER", w: "34%", r: a => a.employer, cls: "emp" }, { l: "POSITION", r: a => a.title }], live, { onRow: a => openPrep(a), selKey: a => S.selected?.type === "prep" && S.selected.id === a.id })
        : h("div", { class: "empty" }, "NO APPLICATIONS AT INTERVIEW STAGE — SET STAGE IN PIPE WHEN INVITED"), { flush: true }),
      pnl("Applied · awaiting response", String(wait.length), wait.length ? dg([{ l: "APPLIED", w: "84px", r: a => fmtDate(a.submitted_at) }, { l: "EMPLOYER", w: "34%", r: a => a.employer, cls: "emp" }, { l: "POSITION", r: a => a.title }], wait, { onRow: a => openPrep(a) })
        : h("div", { class: "empty" }, "NONE"), { flush: true })));
});
const openPrep = guard(async a => {
  S.selected = { type: "prep", id: a.id };
  const j = await api(`/api/jobs/${a.job_id}`); const d = j.score_detail || {};
  fill($("#intel"), 
    intelHead("INTERVIEW PREP", j.title, h("span", null, h("b", { class: "acc" }, j.employer), " · ", STAGE_NAME[a.stage].toUpperCase()),
      [h("button", { class: "btn", onclick: () => openApp(a.id) }, "APPLICATION"), h("button", { class: "btn", onclick: () => openJob(j.id) }, "VACANCY"), ext(j.apply_url, "LISTING ↗")]),
    isec("Positioning", null, h("div", { class: "prose" }, d.positioning || "—")),
    isec("Talking points", "why you fit", h("ul", { class: "tl" }, (d.why || []).map(w => h("li", null, w)))),
    isec("Stories to prepare", "verbatim CV evidence — prepare STAR versions", (d.evidence || []).map(e => h("div", { class: "ev" }, e.text, h("small", null, e.source)))),
    isec("Likely probes", "gaps the panel may test", (d.gaps || []).length ? h("ul", { class: "tl" }, d.gaps.map(g => h("li", { class: g.material ? "gap-m" : "gap-n" }, g.gap, g.note ? h("span", { class: "dim" }, " — " + g.note) : null))) : h("div", { class: "dim" }, "None detected.")),
    j.ai_analysis?.interview_angles?.length ? isec("AI interview angles", "AI-GENERATED", h("ul", { class: "tl" }, j.ai_analysis.interview_angles.map(x => h("li", null, x)))) : null,
    isec("Role facts", null, kv([["Domain", d.primary_domain], ["Asset class", j.asset_class], ["Division", j.division], ["Experience ask", j.experience_req || "Not stated"], ["Compensation", j.salary || "Not disclosed"]])),
    isec("Full description", null, h("div", { class: "desc" }, j.description || "Not provided by source.")));
});

// ---------------------------------------------------------------- RPT — Analytics
VIEWS.rpt = vguard(async () => {
  const a = await api("/api/analytics"); S.analytics = a;
  const funnel = ["shortlisted", "awaiting_approval", "approved", "submitted", "interview", "offer"].map(k => ({ label: STAGE_NAME[k].toUpperCase(), n: a.pipeline.find(x => x.label === k)?.n || 0 }));
  const m = (l, v, d, cls) => h("div", { class: "m " + (cls || "") }, h("div", { class: "l" }, l), h("div", { class: "v" }, String(v)), h("div", { class: "d" }, d || ""));
  mount(ptitle("RPT", `ANALYTICS · LIVE WINDOW ≤ ${a.window || "∞"} DAYS · ALL FIGURES FROM STORED SCAN DATA`),
    h("div", { style: "padding:6px 6px 0" }, h("div", { class: "mstrip" },
      m("Active", a.active, "all ages"), m("Live", a.live, "in window"), m("Relevant", a.relevant, "fit ≥ stretch · FO", "acc"), m("High match", a.high, "fit ≥ strong", "pos"),
      m("Applied", a.submitted), m("Interviewed", a.interviewed), m("Conversion", a.conversion == null ? "—" : a.conversion + "%", "interview / applied"), m("Scans", a.scans.length, spark(a.scans.map(s => s.new_jobs), 100, 14)))),
    h("div", { class: "grid g3" },
      pnl("Match distribution", "live roles", vbars(a.score_hist)),
      pnl("Posting age", "all active roles", hbars(a.age, { cls: "mut" })),
      pnl("Function mix", "live", hbars(a.functions.map(x => ({ label: (FN[x.label] || x.label).toUpperCase(), n: x.n })), { cls: "inf" })),
      pnl("Market side", "relevant · live", hbars(a.sides, { cls: "inf" })),
      pnl("Division", "relevant · live", hbars(a.domains)),
      pnl("Application funnel", null, hbars(funnel, { cls: "pos" })),
      pnl("Employers", "relevant · live", hbars(a.employers, { onclick: x => runCommand("FIRM " + x.label) })),
      pnl("New roles per scan", null, vbars(a.scans.slice(-24).map(s => ({ label: "#" + s.id, n: s.new_jobs })))),
      pnl("Source yield", "relevant / live / London", dg([{ l: "SOURCE", r: x => x.name }, { l: "REL", w: "40px", n: 1, r: x => String(x.relevant) }, { l: "LIVE", w: "40px", n: 1, r: x => String(x.live) }, { l: "LDN", w: "40px", n: 1, r: x => String(x.london) }, { l: "FETCH", w: "48px", n: 1, r: x => String(x.fetched) }], a.yield.slice(0, 20)), { flush: true })));
});

// ---------------------------------------------------------------- TODAY — outstanding actions
VIEWS.today = vguard(async () => {
  const a = await api("/api/analytics"); S.analytics = a;
  const groups = ["APPROVE", "SUBMIT", "INTERVIEW", "FOLLOW-UP", "REVIEW", "SOURCE", "SWEEP"];
  mount(ptitle("TODAY", `${a.actions.length} OUTSTANDING ACTIONS · ${new Date().toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "long", day: "numeric", month: "long" }).toUpperCase()}`),
    h("div", { class: "grid g2" }, ...groups.map(g => { const xs = a.actions.filter(x => x.kind === g); return xs.length ? pnl(g, String(xs.length), actionList(xs), { flush: true }) : null; }).filter(Boolean),
      a.actions.length ? null : pnl("Clear", null, h("div", { class: "empty" }, "NO OUTSTANDING ACTIONS"))));
});

// ---------------------------------------------------------------- SYS — settings
VIEWS.sys = vguard(async () => {
  const [s, backups, audit] = await Promise.all([api("/api/settings"), api("/api/backups"), api("/api/audit")]);
  const num = (v, w = 56, min = 0, max = 100) => h("input", { type: "number", min, max, value: v, style: `width:${w}px` });
  const th = Object.fromEntries(["exceptional", "strong", "credible", "stretch"].map(k => [k, num(s.thresholds[k])]));
  const times = h("input", { type: "text", value: (s.scan_times || []).join(", ") }), sched = h("input", { type: "checkbox", checked: s.schedule_enabled });
  const locs = h("input", { type: "text", value: (s.locations || []).join(", ") }), ukr = h("input", { type: "checkbox", checked: s.include_uk_remote });
  const stale = num(s.stale_days, 56, 1, 90), maxAge = num(s.max_posting_age_days ?? 14, 64, 0, 3650);
  const qs = h("textarea", { rows: 10, style: "font-family:var(--mono)" }, (s.discovery_queries || []).join("\n"));
  const focus = h("select", null, [["front_office", "FRONT OFFICE ONLY — CAP MIDDLE/BACK OFFICE"], ["any", "ANY FUNCTION"]].map(([v, l]) => h("option", { value: v, selected: s.function_focus === v ? true : null }, l)));
  const put = (body, msg) => guard(async () => { await api("/api/settings", { method: "PUT", body }); toast(msg); invalidate(); })();
  const secret = (name, label, on) => { const i = h("input", { type: "password", placeholder: on ? "•••••• CONFIGURED" : "NOT SET", autocomplete: "off", style: "width:100%" }); return { label, i, on, save: guard(async () => { await api("/api/secrets", { method: "PUT", body: { name, value: i.value.trim() } }); toast(i.value ? "SAVED TO data/.env" : "CLEARED"); VIEWS.sys(); }) }; };
  const secrets = [secret("REED_API_KEY", "REED API KEY", s.secrets.reed), secret("ADZUNA_APP_ID", "ADZUNA APP ID", s.secrets.adzuna), secret("ADZUNA_APP_KEY", "ADZUNA APP KEY", s.secrets.adzuna), secret("ANTHROPIC_API_KEY", "ANTHROPIC API KEY (OPTIONAL AI)", s.secrets.anthropic)];
  mount(ptitle("SYS", "SYSTEM SETTINGS"),
    h("div", { class: "grid g3" },
      pnl("Match thresholds", "re-scores all vacancies", h("div", { class: "row" }, ...Object.entries(th).flatMap(([k, el]) => [h("span", { class: "dim" }, k.toUpperCase()), el]),
        h("button", { class: "btn", onclick: () => put({ thresholds: Object.fromEntries(Object.entries(th).map(([k, el]) => [k, Number(el.value)])) }, "THRESHOLDS SAVED") }, "SAVE"))),
      pnl("Posting age", "hide older roles · 0 = no limit", h("div", { class: "row" }, h("span", { class: "dim" }, "WITHIN"), maxAge, h("span", { class: "dim" }, "DAYS"),
        h("button", { class: "btn", onclick: () => { S.f.posted = null; saveFilters(); put({ max_posting_age_days: Number(maxAge.value) || 0 }, "POSTING WINDOW SAVED"); } }, "SAVE"))),
      pnl("Role focus", "buy-side & IB structuring", h("div", { class: "row" }, focus, h("button", { class: "btn", onclick: () => put({ function_focus: focus.value }, "FOCUS SAVED — RE-SCORED") }, "SAVE"))),
      pnl("Scheduled scanning", "London local time · while Axiom is open", h("div", { class: "row" }, h("label", { class: "chk" }, sched, "ENABLED"), h("span", { class: "dim" }, "TIMES"), times, h("span", { class: "dim" }, "STALE AFTER"), stale,
        h("button", { class: "btn", onclick: () => put({ schedule_enabled: sched.checked, scan_times: times.value.split(",").map(x => x.trim()).filter(Boolean), stale_days: Number(stale.value) }, "SCHEDULE SAVED") }, "SAVE"))),
      pnl("Search universe", "aggregator keyword queries (Reed/Adzuna) · employer boards always scanned in full", h("div", null,
        h("div", { class: "row", style: "margin-bottom:4px" }, h("span", { class: "dim" }, "LOCATIONS"), locs, h("label", { class: "chk" }, ukr, "INCLUDE UK-REMOTE")), qs,
        h("button", { class: "btn", style: "margin-top:4px", onclick: () => put({ locations: locs.value.split(","), include_uk_remote: ukr.checked, discovery_queries: qs.value.split("\n") }, "SAVED") }, "SAVE")), { cls: "span2" }),
      pnl("Maintenance", null, h("div", { class: "row" }, h("button", { class: "btn", onclick: guard(async () => { const r = await api("/api/rescore", { method: "POST" }); toast(`RE-SCORED ${r.rescored}`); invalidate(); }) }, "RE-SCORE ALL"),
        h("button", { class: "btn", onclick: guard(async () => { const r = await api("/api/backup", { method: "POST" }); toast("BACKUP " + r.name); VIEWS.sys(); }) }, "BACKUP NOW"))),
      pnl("API keys", "stored in data/.env (0600) · never displayed", dg([{ l: "KEY", w: "40%", r: x => x.label }, { l: "VALUE", r: x => x.i }, { l: "", w: "70px", r: x => h("span", { class: "st " + (x.on ? "st-ok" : "st-warn") }, x.on ? "SET" : "NOT SET") }, { l: "", w: "56px", r: x => h("button", { class: "btn", onclick: x.save }, "SAVE") }], secrets), { cls: "span2", flush: true }),
      pnl("Backups", "database + CVs + exports", backups.length ? dg([{ l: "FILE", r: b => b.name }, { l: "KB", w: "60px", n: 1, r: b => (b.size / 1024).toFixed(0) }, { l: "", w: "50px", r: b => h("a", { href: `/api/backup/${b.name}` }, "GET") }], backups) : h("div", { class: "empty" }, "NO BACKUPS YET"), { flush: true }),
      pnl("Audit log", "last 300 events", h("div", { style: "max-height:420px;overflow:auto" }, dg([{ l: "TIME", w: "130px", r: e => e.ts.replace("T", " ").slice(0, 19) }, { l: "ACTION", w: "130px", r: e => e.action }, { l: "ACTOR", w: "64px", r: e => e.actor.toUpperCase() }, { l: "DETAIL", r: e => e.detail || "" }], audit)), { cls: "span4", flush: true })));
});

// ---------------------------------------------------------------- command line & global search
const COMMANDS = [
  ["HOME", "Command Centre"], ["JOBS", "Opportunity Monitor — JOBS <terms> filters (e.g. JOBS CLO)"], ["SCAN", "Run a market scan now and open the scanner"],
  ["PIPE", "Application pipeline — PIPE BOARD | TRACK | APR"], ["APR", "Approval queue"], ["FIRM", "Employer intelligence — FIRM <name>"], ["NET", "Networking (not built)"],
  ["CV", "CV intelligence & application answers"], ["INT", "Interview preparation"], ["RPT", "Analytics"], ["SYS", "System settings"], ["TODAY", "Outstanding actions"],
  ["DENSITY", "Toggle compact / expanded rows"], ["HELP", "Keyboard & command reference"],
];
function runCommand(raw) {
  const s = raw.trim().replace(/\s+/g, " "); if (!s) return;
  const [c, ...rest] = s.split(" "); const arg = rest.join(" "); const cmd = c.toUpperCase();
  switch (cmd) {
    case "HOME": return go("home");
    case "JOBS": S.f.q = arg.toLowerCase(); if (arg) { S.f.min = Math.min(S.f.min, 40); } saveFilters(); if (S.view === "jobs" && !S.arg) return VIEWS.jobs(); return go("jobs");
    case "SCAN": go("scan"); return scanNow();
    case "PIPE": return go("pipe/" + ({ BOARD: "board", TRACK: "track", TRACKER: "track", APR: "apr", APPROVAL: "apr" }[arg.toUpperCase()] || "board"));
    case "APR": return go("pipe/apr");
    case "FIRM": return go("firm" + (arg ? "/" + encodeURIComponent(arg) : ""));
    case "NET": case "CV": case "INT": case "RPT": case "SYS": case "TODAY": return go(cmd.toLowerCase());
    case "DENSITY": return toggleDensity();
    case "HELP": return openHelp();
    default: toast(`UNKNOWN COMMAND: ${cmd} — type HELP`, true);
  }
}
function wireCommand() {
  const inp = $("#cmd"), dd = $("#cmddd"); let idx = 0, items = [];
  const draw = () => {
    const v = inp.value.trim().toUpperCase(), head = v.split(" ")[0];
    items = COMMANDS.filter(([c]) => !v || c.startsWith(head)).slice(0, 14);
    fill(dd, h("div", { class: "dd-head" }, "COMMANDS · ENTER RUN · TAB COMPLETE"), ...items.map(([c, d], i) => h("div", { class: "dd-row" + (i === idx ? " on" : ""), onmousedown: e => { e.preventDefault(); inp.value = c + " "; inp.focus(); draw(); } }, h("span", { class: "c" }, c), h("span", { class: "d" }, d), h("span", { class: "r" }, ""))));
    dd.classList.toggle("open", document.activeElement === inp && items.length > 0);
  };
  inp.addEventListener("focus", () => { idx = 0; draw(); }); inp.addEventListener("blur", () => setTimeout(() => dd.classList.remove("open"), 120));
  inp.addEventListener("input", () => { idx = 0; draw(); });
  inp.addEventListener("keydown", e => {
    if (e.key === "ArrowDown") { idx = Math.min(items.length - 1, idx + 1); draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { idx = Math.max(0, idx - 1); draw(); e.preventDefault(); }
    else if (e.key === "Tab" && items[idx]) { e.preventDefault(); const rest = inp.value.trim().split(" ").slice(1).join(" "); inp.value = items[idx][0] + " " + rest; draw(); }
    else if (e.key === "Enter") { const v = inp.value.trim(); const first = v.split(" ")[0].toUpperCase(); const run = COMMANDS.some(([c]) => c === first) ? v : (items[idx] ? items[idx][0] + " " + v.split(" ").slice(1).join(" ") : v); inp.value = ""; inp.blur(); runCommand(run); }
    else if (e.key === "Escape") { inp.value = ""; inp.blur(); }
  });
}
function wireSearch() {
  const inp = $("#srch"), dd = $("#srchdd"); let idx = 0, items = [];
  const draw = guard(async () => {
    const q = inp.value.trim().toLowerCase(); if (!q) { dd.classList.remove("open"); items = []; return; }
    const [jobs, firms] = await Promise.all([loadJobs(), loadFirms()]);
    const terms = q.split(/\s+/);
    const js = jobs.filter(j => terms.every(t => `${j.employer} ${j.title} ${j.asset_class || ""} ${j.domain || ""}`.toLowerCase().includes(t))).sort((a, b) => priorityOf(b) - priorityOf(a)).slice(0, 8);
    const fs = firms.filter(f => terms.every(t => f.name.toLowerCase().includes(t))).slice(0, 5);
    items = [...fs.map(f => ({ t: "FIRM", f })), ...js.map(j => ({ t: "JOB", j }))];
    fill(dd, h("div", { class: "dd-head" }, `${items.length} RESULTS · ENTER OPEN · INTEL PANEL UPDATES IN PLACE`),
      ...items.map((x, i) => h("div", { class: "dd-row" + (i === idx ? " on" : ""), onmousedown: e => { e.preventDefault(); pick(x); } },
        h("span", { class: "c" }, x.t), h("span", { class: "d" }, x.t === "FIRM" ? `${x.f.name} · ${x.f.relevant} relevant · ${x.f.coverage}` : `${x.j.title} — ${x.j.employer}`),
        h("span", { class: "r" }, x.t === "JOB" ? String(x.j.score) : ""))));
    dd.classList.toggle("open", items.length > 0);
  });
  const pick = x => { inp.value = ""; dd.classList.remove("open"); inp.blur(); x.t === "FIRM" ? openFirm(x.f.norm) : openJob(x.j.id); };
  inp.addEventListener("input", () => { idx = 0; draw(); }); inp.addEventListener("blur", () => setTimeout(() => dd.classList.remove("open"), 120));
  inp.addEventListener("keydown", e => {
    if (e.key === "ArrowDown") { idx = Math.min(items.length - 1, idx + 1); draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { idx = Math.max(0, idx - 1); draw(); e.preventDefault(); }
    else if (e.key === "Enter" && items[idx]) pick(items[idx]);
    else if (e.key === "Escape") { inp.value = ""; inp.blur(); }
  });
}
const HELP = [["CTRL+K  or  :", "Command line (JOBS CLO · FIRM PIMCO · SCAN · TODAY · PIPE APR)"], ["/", "Filter grid (JOBS / FIRM) · otherwise global FIND"], ["1 … 0", "HOME JOBS SCAN PIPE FIRM NET CV INT RPT SYS"], ["T", "TODAY — outstanding actions"],
  ["J / K  ↓ / ↑", "Next / previous row (intel panel follows)"], ["ENTER", "Open selected row"], ["SPACE", "Toggle bulk selection"], ["O", "Open application page"], ["S", "Shortlist"], ["P", "Prepare application"], ["X", "Dismiss / restore"],
  ["R", "Run market scan"], ["D", "Density compact / expanded"], ["[", "Collapse / expand navigation"], ["]", "Hide / show intelligence panel"], ["ESC", "Close / clear"], ["?", "This reference"]];
function openHelp() { fill($("#helptbl"), ...HELP.map(([k, d]) => h("tr", null, h("td", null, k), h("td", null, d))), h("tr", null, h("td", null, "COMMANDS"), h("td", null, COMMANDS.map(c => c[0]).join(" · ")))); $("#help").classList.add("open"); }

// ---------------------------------------------------------------- keyboard
let jkTimer = null;
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("#cmd").focus(); return; }
  const tag = (e.target.tagName || "").toLowerCase();
  if (["input", "textarea", "select"].includes(tag)) { if (e.key === "Escape") e.target.blur(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const nav = NAV.filter(Boolean).find(n => n.k === e.key || (n.k === "T" && e.key === "t"));
  if (nav) { go(nav.v); return; }
  switch (e.key) {
    case ":": e.preventDefault(); $("#cmd").focus(); return;
    case "?": openHelp(); return;
    case "Escape": $("#help").classList.remove("open"); if (window.innerWidth <= 900) setIntel(false); return;
    case "R": scanNow(); return;
    case "d": toggleDensity(); return;
    case "[": toggleNav(); return;
    case "]": setIntel(document.documentElement.dataset.intel !== "open"); return;
    case "/": e.preventDefault(); (S.view === "jobs" ? $("#jq") : S.view === "firm" ? $("#fq") : $("#srch"))?.focus(); return;
  }
  if (S.view === "jobs" && S.filtered.length) {
    if (["j", "k", "ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault(); S.sel = Math.max(0, Math.min(S.filtered.length - 1, S.sel + (e.key === "j" || e.key === "ArrowDown" ? 1 : -1))); markSel();
      clearTimeout(jkTimer); const id = S.filtered[S.sel].id; jkTimer = setTimeout(() => openJob(id), 90); return;
    }
    if (e.key === "Enter" && S.filtered[S.sel]) { openJob(S.filtered[S.sel].id); return; }
    if (e.key === " " && S.filtered[S.sel]) { e.preventDefault(); const id = S.filtered[S.sel].id; S.bulk.has(id) ? S.bulk.delete(id) : S.bulk.add(id); renderGrid(); return; }
  }
  const jid = S.selected?.type === "job" ? S.selected.id : (S.view === "jobs" && S.filtered[S.sel] ? S.filtered[S.sel].id : null);
  if (!jid) return;
  const j = (S.jobs || []).find(x => x.id === jid);
  if (e.key === "o" && j && safeUrl(j.apply_url)) window.open(j.apply_url, "_blank", "noopener");
  if (e.key === "s") guard(async () => { await api(`/api/jobs/${jid}/shortlist`, { method: "POST" }); toast("SHORTLISTED"); if (j) j.stage = j.stage || "shortlisted"; renderGrid(); openJob(jid); })();
  if (e.key === "p") prepareFor(jid);
  if (e.key === "x") guard(async () => { await api(`/api/jobs/${jid}/dismiss?undo=${!!j?.dismissed}`, { method: "POST" }); toast(j?.dismissed ? "RESTORED" : "DISMISSED"); S.jobs = (S.jobs || []).filter(x => x.id !== jid); renderGrid(); })();
});

// ---------------------------------------------------------------- resizable intel panel
(function wireSplit() {
  const sp = $("#split");
  sp.addEventListener("mousedown", e => {
    e.preventDefault(); sp.classList.add("drag");
    const mv = ev => { const w = Math.max(300, Math.min(window.innerWidth - 520, window.innerWidth - ev.clientX)); document.documentElement.style.setProperty("--intel-w", w + "px"); lset("intelW", w); };
    const up = () => { sp.classList.remove("drag"); document.removeEventListener("mousemove", mv); document.removeEventListener("mouseup", up); };
    document.addEventListener("mousemove", mv); document.addEventListener("mouseup", up);
  });
})();

// ---------------------------------------------------------------- boot
$("#alerts").addEventListener("click", () => go("today"));
$("#helpx").addEventListener("click", () => $("#help").classList.remove("open"));
$("#help").addEventListener("click", e => { if (e.target.id === "help") e.target.classList.remove("open"); });
async function versionCheck() {
  let v = null;
  try { v = (await api("/api/version")).version; } catch { v = null; }
  if (v === CLIENT_VERSION) return true;
  const msg = v ? `server ${v} ≠ interface ${CLIENT_VERSION}` : "server predates this interface";
  document.body.prepend(h("div", { class: "stale" }, h("b", null, "SERVER OUT OF DATE  "), msg,
    " — restart Axiom: Ctrl+C in its terminal, then ./run.sh  (or ./run.sh restart). If you just ran git pull, this is expected."));
  return false;
}
versionCheck();
wireCommand(); wireSearch(); tick(); setInterval(tick, 1000);
refreshShell(); setInterval(refreshShell, 60000);
render();
