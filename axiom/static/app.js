"use strict";
const CLIENT_VERSION = "2026.12.02";   // must equal axiom.__version__ (server)
/* Axiom Careers — terminal UI. All external text is rendered via textContent (never innerHTML). */

// ---------- primitives ------------------------------------------------------
const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "href") { const u = safeUrl(v); if (u) el.setAttribute("href", u); }
    else if (k === "style") String(v).split(";").forEach(d => { const i = d.indexOf(":"); if (i > 0) el.style.setProperty(d.slice(0, i).trim(), d.slice(i + 1).trim()); });
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
function safeUrl(u) {
  if (typeof u !== "string") return null;
  if (u.startsWith("/") && !u.startsWith("//")) return u;
  if (u.startsWith("#")) return u;
  try { const p = new URL(u); return ["http:", "https:"].includes(p.protocol) ? p.href : null; } catch { return null; }
}
function ext(url, label) {
  const u = safeUrl(url);
  return u ? h("a", { href: u, target: "_blank", rel: "noopener noreferrer" }, label || "Open ↗") : h("span", { class: "muted" }, "—");
}
async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", headers: { "X-Axiom": "1" } };
  if (opts.body instanceof FormData) init.body = opts.body;
  else if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers["Content-Type"] = "application/json"; }
  const r = await fetch(path, init);
  if (r.status === 401) { location.href = "/login"; throw new Error("auth"); }
  const ct = r.headers.get("content-type") || "";
  const data = ct.includes("json") ? await r.json() : await r.text();
  if (!r.ok) throw new Error((data && (data.error || data.detail)) ? (typeof data.detail === "string" ? data.detail : data.error || JSON.stringify(data.detail)) : `HTTP ${r.status}`);
  return data;
}
function toast(msg, err) {
  const t = h("div", { class: "toast" + (err ? " err" : "") }, msg);
  document.body.append(t); setTimeout(() => t.remove(), err ? 6000 : 2600);
}
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { if (e.message !== "auth") toast(e.message, true); } };
const fmtDate = s => s ? s.slice(0, 10) : "—";
const ago = s => {
  if (!s) return "never";
  const d = (Date.now() - new Date(s).getTime()) / 1000;
  if (d < 60) return "just now"; if (d < 3600) return Math.floor(d / 60) + "m ago";
  if (d < 86400) return Math.floor(d / 3600) + "h ago"; return Math.floor(d / 86400) + "d ago";
};
const todayISO = () => new Date().toISOString().slice(0, 10);
function ageDays(iso) { if (!iso) return null; const d = Date.parse(String(iso).slice(0, 10) + "T00:00:00Z"); return isNaN(d) ? null : Math.max(0, Math.floor((Date.now() - d) / 86400000)); }
function ageText(n) { return n == null ? "—" : n === 0 ? "Today" : n < 14 ? n + "d" : n < 60 ? Math.floor(n / 7) + "w" : n < 365 ? Math.floor(n / 30) + "mo" : Math.floor(n / 365) + "y+"; }
function shortLoc(loc) {
  const parts = [...new Set(String(loc || "").split(/\s*[|;]\s*|,\s*(?=[A-Z])/).map(x => x.trim()).filter(Boolean))];
  if (parts.length <= 3) return parts.join(", ") || "—";
  const ldn = parts.find(x => /london/i.test(x)) || parts[0];
  return `${ldn} +${parts.length - 1} other locations`;
}
function postedCell(j) {
  const n = ageDays(j.posted_at);
  if (n == null) return h("span", { class: "age age-u", title: "Publication date not provided by source — first seen " + fmtDate(j.first_seen_at) }, "seen " + ageText(ageDays(j.first_seen_at)));
  const c = n <= 7 ? 0 : n <= 30 ? 1 : n <= 90 ? 2 : 3;
  return h("span", { class: "age age-" + c, title: "Posted " + j.posted_at.slice(0, 10) }, ageText(n));
}
function scoreCell(score, label) {
  return h("span", { class: "score s-" + (label || "Low") }, h("span", { class: "bar" }, h("i", { style: `width:${Math.max(0, Math.min(100, score || 0))}%` })), String(score ?? "—"));
}
function actCls(a) { return a === "Apply now" ? "act-apply" : a === "Apply — tailor" ? "act-tailor" : a?.startsWith("Stretch") ? "act-stretch" : "act-skip"; }
const STAGE_LABEL = { discovered: "Discovered", shortlisted: "Shortlisted", preparing: "Preparing", awaiting_approval: "Awaiting approval", approved: "Approved", submitted: "Submitted", interview: "Interview", offer: "Offer", rejected: "Rejected", withdrawn: "Withdrawn" };
function stagePill(s) {
  if (!s) return h("span", { class: "muted" }, "—");
  const cls = { submitted: "ok", interview: "acc", offer: "ok", rejected: "err", awaiting_approval: "warn", approved: "info", withdrawn: "" }[s] || "";
  return h("span", { class: "pill " + cls }, STAGE_LABEL[s] || s);
}
function statusPill(s) {
  const m = { ok: ["ok", "Operational"], error: ["err", "Failing"], not_configured: ["warn", "Needs key"], never_scanned: ["", "Not yet scanned"], manual_only: ["info", "Manual"] };
  const [c, l] = m[s] || ["", s];
  return h("span", { class: "pill " + c }, l);
}
// Inline style attribute needs CSP allowance; use CSSOM instead for bars.
const _origH = h;

// ---------- state -----------------------------------------------------------
const S = {
  view: "command", jobs: [], filtered: [], sel: -1, sort: { k: "score", d: -1 },
  f: { q: "", min: Number(localGet("minScore", 40)), label: "", action: "", status: "active", newOnly: false, adjOnly: false, hideCur: true, dismissed: false, front: localGet("frontOnly", true), side: "", posted: localGet("postedWindow", null) },
  overview: null, panelJob: null,
};
function localGet(k, d) { try { const v = localStorage.getItem("axiom." + k); return v == null ? d : JSON.parse(v); } catch { return d; } }
function localSet(k, v) { try { localStorage.setItem("axiom." + k, JSON.stringify(v)); } catch {} }

// ---------- theme / nav -----------------------------------------------------
function applyTheme(t) { document.documentElement.dataset.theme = t; localSet("theme", t); }
applyTheme(localGet("theme", matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));

function go(view) { location.hash = view; }
window.addEventListener("hashchange", route);
function route() {
  const v = (location.hash || "#command").slice(1).split("/")[0];
  S.view = ["command", "radar", "pipeline", "approval", "sources", "profile", "settings"].includes(v) ? v : "command";
  document.querySelectorAll("#nav a").forEach(a => a.classList.toggle("on", a.dataset.v === S.view));
  closePanel();
  VIEWS[S.view]();
}
const main = () => $("#main");
function mount(...nodes) { const m = main(); m.replaceChildren(...nodes); fixBars(m); }
function fixBars(root) { // CSP forbids style attributes set via setAttribute? (style-src 'self' blocks inline styles) -> use CSSOM
  root.querySelectorAll("[style]").forEach(el => { const s = el.getAttribute("style"); el.removeAttribute("style"); s.split(";").forEach(d => { const [k, v] = d.split(":"); if (k && v) el.style.setProperty(k.trim(), v.trim()); }); });
}

// ---------- scan status -----------------------------------------------------
let scanPoll = null;
const scanNow = guard(async () => {
  const r = await api("/api/scan", { method: "POST", body: {} });
  if (r.error) toast(r.error, true); else toast("Market scan started");
  pollScan();
});
function pollScan() {
  clearInterval(scanPoll);
  const tick = guard(async () => {
    const s = await api("/api/scan/state");
    $("#scanstate").textContent = s.running ? "Scanning · " + (s.progress || "") : "";
    $("#scanbtn").disabled = s.running;
    if (!s.running) { clearInterval(scanPoll); refreshFooter(); if (["command", "radar", "sources"].includes(S.view)) { S.jobs = []; VIEWS[S.view](); } }
  });
  tick(); scanPoll = setInterval(tick, 2000);
}
const refreshFooter = guard(async () => {
  const o = await api("/api/overview"); S.overview = o;
  $("#ft-scan").textContent = "Last scan " + (o.last_success ? ago(o.last_success) : "never");
  $("#ft-src").textContent = `Sources ${o.sources_ok} operational · ${o.sources_failed} failing · ${o.sources_manual} manual`;
  if (o.scan_state.running) pollScan();
});

// ---------- COMMAND CENTRE --------------------------------------------------
const VIEWS = {};
VIEWS.command = guard(async () => {
  const o = await api("/api/overview"); S.overview = o;
  const kpi = (l, v, d, cls, goTo) => h("div", { class: "kpi " + (cls || ""), "data-go": goTo || null, onclick: goTo ? () => { if (goTo.startsWith("radar:")) { setRadarPreset(goTo.slice(6)); go("radar"); } else go(goTo); } : null },
    h("div", { class: "l" }, l), h("div", { class: "v" }, String(v)), h("div", { class: "d" }, d || ""));
  const notices = [];
  if (!o.has_cv) notices.push(h("div", { class: "notice err" }, "No CV uploaded — scores are generic. ", h("a", { href: "#profile" }, "Upload CV →")));
  if (!o.last_success) notices.push(h("div", { class: "notice info" }, "No market scan yet. Press ", h("b", null, "Scan Now"), " (or R) to pull live vacancies from ", String(o.sources_ok + o.sources_failed + o.sources_unconfigured || "all"), " automated sources."));
  if (o.sources_failed) notices.push(h("div", { class: "notice err" }, `${o.sources_failed} source(s) failed on the last scan — `, h("a", { href: "#sources" }, "see Source Intelligence")));
  if (o.sources_unconfigured) notices.push(h("div", { class: "notice" }, `${o.sources_unconfigured} aggregator source(s) need a free API key (Reed / Adzuna) — `, h("a", { href: "#settings" }, "configure")));
  const sum = o.last_summary;
  mount(
    ...notices,
    h("div", { class: "sec" },
      h("div", { class: "kpis" },
        kpi("Posted this week", o.posted_7d, `fit ≥ ${o.thresholds.stretch} · ${o.new_today} discovered today`, o.posted_7d ? "hot" : "", "radar:posted7"),
        kpi("High alignment", o.high_alignment, `score ≥ ${o.thresholds.strong}`, o.high_alignment ? "hot" : "", "radar:strong"),
        kpi("Credible+", o.credible, `score ≥ ${o.thresholds.credible}`, "", "radar:credible"),
        kpi(o.max_age ? `Live ≤ ${o.max_age} days` : "Active vacancies", o.max_age ? o.in_window : o.active, o.max_age ? `of ${o.active} active · all scores` : "London, all scores", "", "radar:all"),
        kpi("Awaiting approval", o.awaiting_approval, `${o.approved} approved, unsent`, o.awaiting_approval ? "hot" : "", "approval"),
        kpi("Submitted", o.submitted, "verified/confirmed", "", "pipeline"),
        kpi("Interviews", o.interviews, `${o.offers} offer(s)`, o.interviews ? "hot" : "", "pipeline"),
        kpi("Sources OK", o.sources_ok, `${o.sources_manual} manual sweep`, "", "sources"),
        kpi("Sources failing", o.sources_failed, `${o.sources_unconfigured} need key`, o.sources_failed ? "alert" : "", "sources"),
        kpi("Last market scan", o.last_success ? ago(o.last_success) : "never", o.schedule.enabled ? "auto " + o.schedule.times.join(" · ") : "schedule off", "", "settings"),
      )),
    h("div", { class: "cols" },
      h("div", { class: "sec" },
        h("div", { class: "sec-h" }, "Top opportunities", h("span", { class: "sub" }, "fit, adjusted for posting age · fresher roles rank higher")),
        o.top.length ? h("table", { class: "t fixed" },
          h("colgroup", null, h("col", { style: "width:100px" }), h("col", { style: "width:27%" }), h("col"), h("col", { style: "width:64px" }), h("col", { style: "width:112px" })),
          h("thead", null, h("tr", null, h("th", null, "Fit"), h("th", null, "Employer"), h("th", null, "Position"), h("th", null, "Posted"), h("th", null, "Action"))),
          h("tbody", null, o.top.map(j => h("tr", { onclick: () => openJob(j.id) },
            h("td", null, scoreCell(j.score, j.score_label)), h("td", { class: "emp", title: j.employer }, j.employer), h("td", { title: j.title }, j.title),
            h("td", null, postedCell(j)), h("td", { class: actCls(j.recommended_action) }, j.recommended_action)))))
          : h("div", { class: "empty" }, "No vacancies yet — run a scan.")),
      h("div", { class: "sec" },
        h("div", { class: "sec-h" }, "Daily summary", h("span", { class: "sub" }, o.last_scan ? `run #${o.last_scan.id} · ${o.last_scan.trigger} · ${ago(o.last_scan.finished_at)}` : "")),
        sum ? h("div", null,
          h("dl", { class: "kv" },
            h("dt", null, "New"), h("dd", { class: "num" }, String(sum.new)),
            h("dt", null, "Updated"), h("dd", { class: "num" }, String(sum.updated)),
            h("dt", null, "Closed"), h("dd", { class: "num" }, String(sum.closed)),
            h("dt", null, "Sources OK / failed"), h("dd", { class: "num" }, `${sum.ok} / `, h("span", { class: sum.failed ? "neg" : "" }, String(sum.failed)))),
          h("div", { class: "sec-h", style: "margin-top:14px" }, "Posted this week", h("span", { class: "sub" }, "freshest relevant roles")),
          o.fresh?.length ? h("table", { class: "t fixed" },
            h("colgroup", null, h("col", { style: "width:100px" }), h("col", { style: "width:32%" }), h("col"), h("col", { style: "width:64px" })),
            h("tbody", null, o.fresh.map(j => h("tr", { onclick: () => openJob(j.id) },
              h("td", null, scoreCell(j.score, j.score_label)), h("td", { class: "emp", title: j.employer }, j.employer), h("td", { title: j.title }, j.title), h("td", null, postedCell(j))))))
            : h("div", { class: "empty" }, "Nothing relevant posted in the last 7 days."))
          : h("div", { class: "empty" }, "Summary appears after the first scan."))),
  );
});
function setRadarPreset(p) {
  const th = S.overview?.thresholds || { strong: 75, credible: 60, stretch: 40 };
  Object.assign(S.f, { newOnly: false, label: "", status: "active", q: "" });
  if (p === "new") { S.f.newOnly = true; S.f.min = 0; }
  if (p === "posted7") { S.f.posted = "7"; S.f.min = th.stretch; }
  if (p === "strong") S.f.min = th.strong;
  if (p === "credible") S.f.min = th.credible;
  if (p === "all") S.f.min = 0;
}

// ---------- OPPORTUNITY RADAR -----------------------------------------------
const COLS = [
  ["score", "Fit"], ["employer", "Employer"], ["title", "Position"], ["side", "Side"], ["function", "Function"], ["location", "Location"],
  ["posted_at", "Posted"], ["stage", "Application"], ["recommended_action", "Action"], ["apply_url", ""],
];
const FN = { front: "Front office", front_adjacent: "FO-adjacent", middle: "Middle office", back: "Back office", unclear: "—" };
const SIDES = ["Buy-side", "Sell-side", "Lender", "Prop trading", "Agency", "Fintech", "Data / tech", "Other"];
VIEWS.radar = guard(async () => {
  if (!S.overview) S.overview = await api("/api/overview");
  if (S.f.posted == null) { const st = await api("/api/settings"); S.f.posted = st.max_posting_age_days ? String(st.max_posting_age_days) : ""; }
  if (!S.jobs.length || S._jobsStatus !== S.f.status || S._jobsDis !== S.f.dismissed) {
    S.jobs = await api(`/api/jobs?status=${S.f.status}&include_dismissed=${S.f.dismissed}`);
    S._jobsStatus = S.f.status; S._jobsDis = S.f.dismissed;
  }
  const f = S.f;
  const search = h("input", { type: "search", id: "q", placeholder: "Search employer, title, division, asset class…  ( / )", value: f.q, oninput: e => { f.q = e.target.value; renderTable(); } });
  const min = h("input", { type: "number", min: 0, max: 100, value: f.min, style: "width:62px", oninput: e => { f.min = Number(e.target.value) || 0; localSet("minScore", f.min); renderTable(); } });
  const sel = (val, opts, on) => h("select", { onchange: e => on(e.target.value) }, opts.map(([v, l]) => h("option", { value: v, selected: v === val ? true : null }, l)));
  const chk = (k, l) => h("label", { class: "chk" }, h("input", { type: "checkbox", checked: f[k], onchange: e => { f[k] = e.target.checked; (k === "dismissed" ? VIEWS.radar : renderTable)(); } }), l);
  mount(
    h("div", { class: "filters" }, search,
      h("span", { class: "muted" }, "Min score"), min,
      sel(f.label, [["", "All bands"], ["Exceptional", "Exceptional"], ["Strong", "Strong"], ["Credible", "Credible"], ["Stretch", "Stretch"], ["Low", "Low"]], v => { f.label = v; renderTable(); }),
      sel(f.action, [["", "All actions"], ["Apply now", "Apply now"], ["Apply — tailor", "Apply — tailor"], ["Stretch — review", "Stretch"], ["Skip", "Skip"], ["Too senior — skip", "Too senior"]], v => { f.action = v; renderTable(); }),
      sel(f.status, [["active", "Active"], ["stale", "Stale"], ["closed", "Closed"], ["all", "All statuses"]], v => { f.status = v; VIEWS.radar(); }),
      sel(f.side, [["", "All sides"], ...SIDES.map(x => [x, x])], v => { f.side = v; renderTable(); }),
      sel(f.posted, (() => { const o = [["", "Posted: any time"], ["1", "Last 24 hours"], ["7", "Last 7 days"], ["14", "Last 14 days"], ["30", "Last 30 days"], ["90", "Last 90 days"]]; if (f.posted && !o.some(x => x[0] === f.posted)) o.push([f.posted, `Last ${f.posted} days`]); return o; })(), v => { f.posted = v; localSet("postedWindow", v); renderTable(); }),
      h("label", { class: "chk" }, h("input", { type: "checkbox", checked: f.front, onchange: e => { f.front = e.target.checked; localSet("frontOnly", f.front); renderTable(); } }), "Front office only"),
      chk("newOnly", "New today"), chk("adjOnly", "Adjacent only"), chk("hideCur", "Hide current employer"), chk("dismissed", "Show dismissed"),
      h("span", { class: "count", id: "count" })),
    h("div", { class: "tablewrap", id: "tw" }, h("table", { class: "t", id: "jt" },
      h("thead", null, h("tr", null, COLS.map(([k, l]) => h("th", { "data-k": k || null, class: S.sort.k === k ? "sorted" : null, onclick: k && k !== "apply_url" ? () => { S.sort = { k, d: S.sort.k === k ? -S.sort.d : (k === "score" || k.endsWith("_at") ? -1 : 1) }; VIEWS.radar(); } : null }, l + (S.sort.k === k ? (S.sort.d < 0 ? " ▼" : " ▲") : ""))))),
      h("tbody", { id: "jb" }))));
  renderTable();
});
function renderTable() {
  const f = S.f, q = f.q.trim().toLowerCase(), t = todayISO();
  const terms = q.split(/\s+/).filter(Boolean);
  S.filtered = S.jobs.filter(j => {
    if ((j.score ?? 0) < f.min) return false;
    if (f.label && j.score_label !== f.label) return false;
    if (f.action && j.recommended_action !== f.action) return false;
    if (f.newOnly && !(j.first_seen_at || "").startsWith(t)) return false;
    if (f.adjOnly && !j.adjacent) return false;
    if (f.front && !["front", "front_adjacent"].includes(j.function)) return false;
    if (f.side && j.side !== f.side) return false;
    if (f.posted) {
      let n = ageDays(j.posted_at);
      if (n == null) { const base = (S.overview?.baseline || "").slice(0, 10); if (!j.first_seen_at || (base && j.first_seen_at.slice(0, 10) <= base)) return false; n = ageDays(j.first_seen_at); }
      if (n == null || n > Number(f.posted)) return false;
    }
    if (f.hideCur && j.recommended_action === "Current employer") return false;
    if (terms.length) { const hay = `${j.employer} ${j.title} ${j.division || ""} ${j.asset_class || ""} ${j.location || ""} ${j.seniority || ""}`.toLowerCase(); if (!terms.every(w => hay.includes(w))) return false; }
    return true;
  });
  const { k, d } = S.sort;
  S.filtered.sort((a, b) => { const x = a[k] ?? "", y = b[k] ?? ""; return (x > y ? 1 : x < y ? -1 : 0) * d || (b.score - a.score); });
  const tb = $("#jb"); if (!tb) return;
  const rows = S.filtered.slice(0, 1500).map((j, i) => h("tr", { "data-i": i, class: (j.dismissed ? "dim " : "") + (i === S.sel ? "sel" : ""), onclick: () => { S.sel = i; markSel(); openJob(j.id); } },
    h("td", null, scoreCell(j.score, j.score_label)),
    h("td", { class: "emp", title: j.employer }, j.employer),
    h("td", { title: j.title }, j.title, j.adjacent ? h("span", { class: "pill adj", style: "margin-left:6px" }, "Adjacent") : null, (j.first_seen_at || "").startsWith(t) ? h("span", { class: "pill acc", style: "margin-left:6px" }, "New") : null),
    h("td", { class: "muted" }, j.side || "—"),
    h("td", null, h("span", { class: "fo fo-" + (j.function || "unclear") }, FN[j.function] || "—")),
    h("td", { class: "muted", title: j.location || "" }, (j.location || "").split("|")[0].slice(0, 32)),
    h("td", null, postedCell(j)),
    h("td", null, stagePill(j.stage)),
    h("td", { class: actCls(j.recommended_action) }, j.recommended_action || "—"),
    h("td", { onclick: e => e.stopPropagation() }, ext(j.apply_url, j.apply_is_direct ? "Apply ↗" : "Listing ↗"))));
  tb.replaceChildren(...rows); fixBars(tb);
  const c = $("#count"); if (c) c.textContent = `${S.filtered.length} of ${S.jobs.length} vacancies`;
}
function markSel() {
  document.querySelectorAll("#jb tr").forEach(r => r.classList.toggle("sel", Number(r.dataset.i) === S.sel));
  const r = document.querySelector(`#jb tr[data-i="${S.sel}"]`); if (r) r.scrollIntoView({ block: "nearest" });
}

// ---------- JOB ANALYSIS PANEL ----------------------------------------------
function closePanel() { $("#panel").classList.remove("open"); S.panelJob = null; }
const openJob = guard(async id => {
  const j = await api(`/api/jobs/${id}`); S.panelJob = j;
  const d = j.score_detail || {};
  const W = { domain: 25, function: 15, seniority: 18, technical: 12, transactions: 15, eligibility: 5, strategic: 10 };
  const app = j.application;
  const p = $("#panel");
  p.replaceChildren(
    h("div", { class: "ph" },
      h("button", { class: "btn ghost x", onclick: closePanel, title: "Esc" }, "✕"),
      h("h2", null, j.title),
      h("div", { class: "meta" }, h("b", null, j.employer), " · ", shortLoc(j.location), " · ", j.status),
      h("div", { class: "row", style: "margin-top:8px" },
        scoreCell(j.score, j.score_label), h("span", { class: "pill s-" + j.score_label }, j.score_label || ""), d.function ? h("span", { class: "pill " + (d.function === "front" ? "ok" : d.function === "middle" ? "warn" : "") }, d.function_label) : null, d.side ? h("span", { class: "pill" }, d.side) : null,
        h("span", { class: actCls(j.recommended_action) }, j.recommended_action),
        d.material_gaps ? h("span", { class: "pill err" }, "Material gap") : null,
        j.adjacent ? h("span", { class: "pill adj" }, "Adjacent") : null,
        h("span", { class: "grow" }),
        safeUrl(j.apply_url) ? h("a", { class: "btn pri", href: j.apply_url, target: "_blank", rel: "noopener noreferrer" }, j.apply_is_direct ? "Open application ↗" : "Open listing ↗") : null,
        app ? stagePill(app.stage) : h("button", { class: "btn", onclick: guard(async () => { await api(`/api/jobs/${id}/shortlist`, { method: "POST" }); toast("Shortlisted"); S.jobs = []; openJob(id); }) }, "Shortlist (s)"),
        h("button", { class: "btn", onclick: () => prepareFor(id) }, "Prepare (p)"),
        h("button", { class: "btn ghost", onclick: guard(async () => { await api(`/api/jobs/${id}/dismiss?undo=${!!j.dismissed}`, { method: "POST" }); toast(j.dismissed ? "Restored" : "Dismissed"); S.jobs = []; closePanel(); if (S.view === "radar") VIEWS.radar(); }) }, j.dismissed ? "Restore" : "Dismiss (x)"))),
    h("div", { class: "pb" },
      ageDays(j.posted_at) > 90 ? h("div", { class: "notice" }, h("b", null, `Posted ${ageDays(j.posted_at)} days ago. `), "Often an evergreen / talent-pool listing or close to filled — confirm it is live and consider a direct note to the team.") : null,
      h("div", { class: "notice info" }, h("b", null, "Recommendation: "), d.recommendation || "—", h("div", { class: "muted", style: "margin-top:3px" }, "Score is a relative suitability indicator, not a probability of an offer.")),
      h("div", { class: "cols" },
        h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Score build"),
          Object.entries(d.components || {}).map(([k, v]) => h("div", { class: "comp" }, h("span", null, k[0].toUpperCase() + k.slice(1)), h("span", { class: "cb" }, h("i", { style: `width:${(100 * v / W[k]).toFixed(0)}%` })), h("span", { class: "num" }, `${v}/${W[k]}`)))),
        h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Vacancy data"),
          h("dl", { class: "kv" },
            h("dt", null, "Domain"), h("dd", null, d.primary_domain || "—"),
            h("dt", null, "Function"), h("dd", null, d.function_label || "—"),
            h("dt", null, "Side"), h("dd", null, d.side || "—"),
            h("dt", null, "Seniority"), h("dd", null, j.seniority || "Not stated"),
            h("dt", null, "Experience ask"), h("dd", null, j.experience_req || "Not stated"),
            h("dt", null, "Asset class"), h("dd", null, j.asset_class || "—"),
            h("dt", null, "Division"), h("dd", null, j.division || "—"),
            h("dt", null, "Salary"), h("dd", null, j.salary || "Not disclosed"),
            h("dt", null, "Published"), h("dd", { class: "num" }, j.posted_at ? `${j.posted_at.slice(0, 10)} · ${ageDays(j.posted_at) === 0 ? "today" : ageText(ageDays(j.posted_at)) + " ago"}` : "Not stated by source"),
            h("dt", null, "First discovered"), h("dd", { class: "num" }, fmtDate(j.first_seen_at)),
            h("dt", null, "Last verified"), h("dd", { class: "num" }, j.last_verified_at ? ago(j.last_verified_at) : "—"),
            h("dt", null, "Deadline"), h("dd", null, j.deadline || "Not stated")))),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Why you are suitable"), d.why?.length ? h("ul", { class: "tight" }, d.why.map(w => h("li", null, w))) : h("div", { class: "muted" }, "Little direct alignment found.")),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Relevant CV experience", h("span", { class: "sub" }, "verified bullets ranked by overlap with the advert")),
        (d.evidence || []).map(e => h("div", { class: "ev" }, e.text, h("small", null, e.source)))),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Gaps"),
        d.gaps?.length ? h("ul", { class: "tight" }, d.gaps.map(g => h("li", { class: g.material ? "gap-m" : "gap-n" }, g.material ? "Material · " : g.material === null ? "Confirm · " : "Minor · ", g.gap, g.note ? h("span", { class: "muted" }, " — " + g.note) : null))) : h("div", { class: "muted" }, "No requirement gaps detected.")),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Positioning"), h("div", null, d.positioning || "—")),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "AI deep analysis", h("span", { class: "sub" }, "optional · one call · advert treated as untrusted")),
        j.ai_analysis ? aiBlock(j.ai_analysis) :
          h("button", { class: "btn", onclick: guard(async e => { e.target.disabled = true; e.target.textContent = "Analysing…"; try { await api(`/api/jobs/${id}/ai`, { method: "POST" }); openJob(id); } finally { e.target.disabled = false; } }) }, S.overview?.ai_enabled ? "Run AI analysis" : "AI not configured (Settings)")),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Sources", h("span", { class: "sub" }, `${j.sources.length} listing(s) merged`)),
        h("table", { class: "t" }, h("tbody", null, j.sources.map(s => h("tr", null, h("td", null, s.name || s.source_key), h("td", { class: "num muted" }, "seen " + ago(s.last_seen_at)), h("td", null, ext(s.url))))))),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Full description", h("span", { class: "sub" }, "external content — shown as plain text")), h("div", { class: "desc" }, j.description || "Not provided by source."))));
  fixBars(p); p.classList.add("open"); p.scrollTop = 0;
});
function aiBlock(a) {
  return h("div", null,
    a.injection_warning ? h("div", { class: "notice err" }, "Possible prompt-injection text in advert: ", a.injection_warning) : null,
    h("div", null, a.fit_summary), h("div", { class: "muted", style: "margin:4px 0" }, "Recommendation: ", a.recommendation, " · model ", a._model || ""),
    h("ul", { class: "tight" }, (a.strengths || []).map(s => h("li", null, s))),
    h("ul", { class: "tight" }, (a.gaps || []).map(g => h("li", { class: g.material ? "gap-m" : "gap-n" }, g.gap, h("span", { class: "muted" }, " — " + g.mitigation)))),
    h("div", null, h("b", null, "Positioning: "), a.positioning),
    a.interview_angles?.length ? h("ul", { class: "tight" }, a.interview_angles.map(s => h("li", null, s))) : null);
}
const prepareFor = guard(async jobId => {
  const a = await api(`/api/jobs/${jobId}/shortlist`, { method: "POST" });
  await api(`/api/applications/${a.id}/prepare`, { method: "POST" });
  toast("Application package prepared → Approval Centre"); S.jobs = [];
  location.hash = "approval/" + a.id;
});

// ---------- PIPELINE --------------------------------------------------------
const LANES = ["shortlisted", "preparing", "awaiting_approval", "approved", "submitted", "interview", "offer", "rejected", "withdrawn"];
VIEWS.pipeline = guard(async () => {
  const apps = await api("/api/applications");
  const by = Object.fromEntries(LANES.map(l => [l, []]));
  apps.forEach(a => (by[a.stage] || (by[a.stage] = [])).push(a));
  mount(
    h("div", { class: "sec-h" }, "Application pipeline", h("span", { class: "sub" }, "Discovered → Shortlisted → Preparing → Awaiting approval → Submitted → Interview → Offer / Rejected / Withdrawn")),
    apps.length ? h("div", { class: "board" }, LANES.map(l => h("div", { class: "lane" },
      h("h4", null, STAGE_LABEL[l], h("span", { class: "num" }, String(by[l].length))),
      by[l].map(a => h("div", { class: "card", onclick: () => openApp(a.id) }, h("b", null, a.employer), h("span", null, a.title), h("div", { class: "row" }, scoreCell(a.score, a.score_label), h("span", { class: "muted num" }, ago(a.updated_at)))))))) : h("div", { class: "empty" }, "No applications yet. Shortlist vacancies from the Radar (s)."),
    apps.length ? h("div", { class: "sec", style: "margin-top:14px" }, h("div", { class: "sec-h" }, "Tracker"),
      h("table", { class: "t" }, h("thead", null, h("tr", null, ["Employer", "Position", "Fit", "Stage", "Updated", "Submitted", "Vacancy", ""].map(x => h("th", null, x)))),
        h("tbody", null, apps.map(a => h("tr", { onclick: () => openApp(a.id) }, h("td", { class: "emp" }, a.employer), h("td", null, a.title), h("td", null, scoreCell(a.score, a.score_label)), h("td", null, stagePill(a.stage)), h("td", { class: "num muted" }, ago(a.updated_at)), h("td", { class: "num muted" }, fmtDate(a.submitted_at)), h("td", null, h("span", { class: "pill " + (a.job_status === "active" ? "ok" : "warn") }, a.job_status)), h("td", { onclick: e => e.stopPropagation() }, ext(a.apply_url))))))) : null);
});
const openApp = guard(async id => {
  const a = await api(`/api/applications/${id}`);
  const p = $("#panel");
  const stageSel = h("select", null, ["shortlisted", "preparing", "interview", "offer", "rejected", "withdrawn"].map(s => h("option", { value: s, selected: s === a.stage ? true : null }, STAGE_LABEL[s])));
  const note = h("input", { type: "text", placeholder: "Note (optional)", class: "grow" });
  p.replaceChildren(
    h("div", { class: "ph" }, h("button", { class: "btn ghost x", onclick: closePanel }, "✕"),
      h("h2", null, a.title), h("div", { class: "meta" }, h("b", null, a.employer), " · ", a.location || ""),
      h("div", { class: "row", style: "margin-top:8px" }, stagePill(a.stage), h("span", { class: "grow" }), ext(a.apply_url, "Application page ↗"),
        h("button", { class: "btn", onclick: () => openJob(a.job_id) }, "Vacancy analysis"),
        h("button", { class: "btn pri", onclick: () => { location.hash = "approval/" + a.id; } }, a.package ? "Review package" : "Prepare package"))),
    h("div", { class: "pb" },
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Update stage"),
        h("div", { class: "row" }, stageSel, note, h("button", { class: "btn", onclick: guard(async () => { await api(`/api/applications/${id}/stage`, { method: "POST", body: { stage: stageSel.value, note: note.value } }); toast("Stage updated"); openApp(id); if (S.view === "pipeline") VIEWS.pipeline(); }) }, "Set")),
        h("div", { class: "muted", style: "margin-top:4px" }, "Awaiting approval / Approved / Submitted are set only through the Approval Centre.")),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Notes"), h("div", { class: "desc" }, a.notes || "No notes."),
        h("div", { class: "row", style: "margin-top:6px" }, (() => { const n = h("input", { type: "text", class: "grow", placeholder: "Add note…" }); return [n, h("button", { class: "btn", onclick: guard(async () => { if (!n.value.trim()) return; await api(`/api/applications/${id}/note`, { method: "POST", body: { note: n.value } }); openApp(id); }) }, "Add")]; })())),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Audit trail"),
        h("table", { class: "t" }, h("tbody", null, a.events.map(e => h("tr", null, h("td", { class: "num muted" }, e.ts.replace("T", " ").slice(0, 16)), h("td", null, e.event), h("td", { class: "wrap muted" }, e.detail || ""))))))));
  p.classList.add("open");
});

// ---------- APPROVAL CENTRE -------------------------------------------------
VIEWS.approval = guard(async () => {
  const apps = (await api("/api/applications")).filter(a => ["awaiting_approval", "approved", "preparing", "shortlisted"].includes(a.stage));
  const selId = Number((location.hash.split("/")[1]) || 0) || apps.find(a => a.stage === "awaiting_approval")?.id;
  const list = h("table", { class: "t" }, h("thead", null, h("tr", null, h("th", null, "Employer"), h("th", null, "Position"), h("th", null, "Stage"))),
    h("tbody", null, apps.map(a => h("tr", { class: a.id === selId ? "sel" : null, onclick: () => { location.hash = "approval/" + a.id; } }, h("td", { class: "emp" }, a.employer), h("td", null, a.title), h("td", null, stagePill(a.stage))))));
  const right = h("div", { id: "apv" }, selId ? null : h("div", { class: "empty" }, "Select an application, or prepare one from the Radar (p)."));
  mount(h("div", { class: "split" },
    h("div", null, h("div", { class: "sec-h" }, "Queue", h("span", { class: "sub" }, `${apps.length}`)), apps.length ? list : h("div", { class: "empty" }, "Nothing to review.")), right));
  if (selId) renderApproval(selId, right);
});
const renderApproval = guard(async (id, root) => {
  const a = await api(`/api/applications/${id}`);
  if (!a.package) {
    root.replaceChildren(h("div", { class: "notice" }, `No package yet for ${a.title} @ ${a.employer}. `,
      h("button", { class: "btn pri", onclick: guard(async () => { await api(`/api/applications/${id}/prepare`, { method: "POST" }); renderApproval(id, root); }) }, "Prepare application package")));
    return;
  }
  const pkg = a.package;
  const letter = h("textarea", { rows: 16 }, pkg.cover_letter);
  const amend = h("textarea", { rows: 5 }, pkg.cv_amendments.join("\n"));
  const answers = pkg.screening_answers.map(s => ({ s, el: s.status === "answer_yourself" ? null : h("textarea", { rows: s.key === "why_role" ? 4 : 1 }, s.answer || "") }));
  const copyBtn = txt => h("button", { class: "btn ghost", title: "Copy", onclick: guard(async () => { await navigator.clipboard.writeText(txt()); toast("Copied"); }) }, "⧉");
  const save = guard(async () => {
    const np = structuredClone(pkg);
    np.cover_letter = letter.value; np.cv_amendments = amend.value.split("\n").map(x => x.trim()).filter(Boolean);
    np.screening_answers = answers.map(({ s, el }) => ({ ...s, answer: el ? el.value : s.answer, status: el && el.value.trim() && s.status === "missing" ? "edited" : s.status }));
    const r = await api(`/api/applications/${id}/package`, { method: "PUT", body: { package: np } });
    toast(r.approval_voided ? "Saved — previous approval VOIDED (content changed)" : "Saved"); renderApproval(id, root);
  });
  const ap = a.approval_current;
  root.replaceChildren(
    h("div", { class: "sec-h" }, "Application review", h("span", { class: "sub" }, `${a.title} @ ${a.employer}`)),
    pkg.missing_info.length ? h("div", { class: "notice err" }, h("b", null, "Missing required information: "), pkg.missing_info.join(" · "), " — fill below or in ", h("a", { href: "#profile" }, "Profile › Application answers"), ".") : null,
    ap ? h("div", { class: "notice ok" }, h("b", null, "Approved "), ago(a.approved_at), " for exactly this content. Editing will void approval.", h("div", { class: "hash" }, "sha256 " + a.approved_hash))
      : h("div", { class: "notice" }, "Review every field below. Approval binds to this employer, this vacancy and this exact content.", h("div", { class: "hash" }, "current sha256 " + a.package_hash)),
    h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Binding"),
      h("dl", { class: "kv" }, h("dt", null, "Employer"), h("dd", null, pkg.job.employer), h("dt", null, "Vacancy"), h("dd", null, `${pkg.job.title} (#${pkg.job.id})`),
        h("dt", null, "Submit at"), h("dd", null, ext(pkg.job.apply_url, pkg.job.apply_url || "—")),
        h("dt", null, "CV version"), h("dd", null, pkg.cv_version ? `${pkg.cv_version.label} — ${pkg.cv_version.filename} (sha ${pkg.cv_version.sha256}) · ${pkg.cv_version.note}` : "No CV"))),
    h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Key selling points"), h("ul", { class: "tight" }, pkg.selling_points.map(x => h("li", null, x)))),
    h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Transaction examples", h("span", { class: "sub" }, "verbatim from CV")), pkg.transaction_examples.map(e => h("div", { class: "ev" }, e.text, h("small", null, e.source)))),
    h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Experience gaps"), h("ul", { class: "tight" }, pkg.gaps.map(g => h("li", { class: g.material ? "gap-m" : "gap-n" }, (g.material ? "Material · " : ""), g.gap, h("span", { class: "muted" }, g.note ? " — " + g.note : ""))))),
    h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Suggested CV amendments", h("span", { class: "sub" }, "suggestions only — original CV is never modified")), amend),
    h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Cover letter", copyBtn(() => letter.value)), letter),
    h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Screening answers"),
      h("table", { class: "t" }, h("tbody", null, answers.map(({ s, el }) => h("tr", null,
        h("td", { class: "wrap", style: "width:38%" }, s.question, h("div", null, h("span", { class: "pill " + (s.status === "missing" ? "err" : s.status === "verified" || s.status === "from_cv" ? "ok" : "warn") }, s.status))),
        h("td", { class: "wrap" }, el || h("span", { class: "muted" }, "Sensitive — answer these yourself on the form. Axiom never infers them.")),
        h("td", null, el ? copyBtn(() => el.value) : null)))))),
    h("div", { class: "row sec" },
      h("button", { class: "btn", onclick: save }, "Save edits"),
      h("button", { class: "btn", onclick: guard(async () => { if (!confirm("Regenerate the package from your profile? Your edits will be replaced.")) return; await api(`/api/applications/${id}/prepare`, { method: "POST" }); renderApproval(id, root); }) }, "Regenerate"),
      h("button", { class: "btn", onclick: guard(async () => { const r = await api(`/api/applications/${id}/export`, { method: "POST" }); r.files.forEach(f => { const l = h("a", { href: `/api/applications/${id}/export/${encodeURIComponent(f)}`, download: f }); document.body.append(l); l.click(); l.remove(); }); toast("Exported " + r.files.length + " files"); }) }, "Export documents"),
      h("span", { class: "grow" }),
      ap ? null : h("button", { class: "btn pri", disabled: pkg.missing_info.length ? true : null, onclick: guard(async () => {
        if (!confirm(`Approve application to ${pkg.job.employer} — ${pkg.job.title}?\n\nThis approves the exact content shown. Any later edit voids it.`)) return;
        await api(`/api/applications/${id}/approve`, { method: "POST", body: { package_hash: a.package_hash } }); toast("Approved"); renderApproval(id, root); }) }, "Approve this application")),
    ap ? guided(a, pkg, id, root) : null);
});
function guided(a, pkg, id, root) {
  const conf = h("input", { type: "text", class: "grow", placeholder: "Confirmation evidence — e.g. 'Ref 48213, confirmation email 14:05'" });
  const method = h("select", null, [["manual_portal", "Employer portal"], ["manual_email", "Email"], ["recruiter", "Via recruiter"], ["other", "Other"]].map(([v, l]) => h("option", { value: v }, l)));
  const steps = ["Open the application page", "Upload the original CV (unmodified) — or your own tailored copy", "Paste cover letter (exported .docx or copy)", "Paste prepared screening answers", "Answer diversity / sensitive questions yourself", "Submit and keep the confirmation email / reference"];
  return h("div", { class: "sec" },
    h("div", { class: "sec-h" }, "Guided submission", h("span", { class: "sub" }, "automated submission not enabled for this employer — you submit, Axiom records")),
    h("div", { class: "row", style: "margin-bottom:6px" }, ext(pkg.job.apply_url, "① Open application page ↗"), h("a", { href: `/api/cv/${pkg.cv_version?.id}/download` }, "② Download original CV")),
    h("div", { class: "checklist" }, steps.map(s => h("label", null, h("input", { type: "checkbox" }), s))),
    h("div", { class: "row", style: "margin-top:8px" }, method, conf,
      h("button", { class: "btn pri", onclick: guard(async () => { await api(`/api/applications/${id}/submitted`, { method: "POST", body: { method: method.value, confirmation: conf.value } }); toast("Recorded as submitted"); VIEWS.approval(); }) }, "Confirm submitted")),
    h("div", { class: "muted", style: "margin-top:4px" }, "Only confirm after you have actually submitted. This is recorded in the audit trail."));
}

// ---------- SOURCE INTELLIGENCE ---------------------------------------------
VIEWS.sources = guard(async () => {
  const src = await api("/api/sources");
  const auto = src.filter(s => s.kind !== "manual"), manual = src.filter(s => s.kind === "manual");
  const cnt = st => auto.filter(s => s.status === st && s.enabled).length;
  const form = (() => {
    const emp = h("input", { type: "text", placeholder: "Employer" });
    const kind = h("select", null, ["greenhouse", "lever", "ashby", "smartrecruiters", "workday", "manual"].map(k => h("option", { value: k }, k)));
    const token = h("input", { type: "text", placeholder: "board token / company id" });
    const host = h("input", { type: "text", placeholder: "workday host (x.wd1.myworkdayjobs.com)" });
    const tenant = h("input", { type: "text", placeholder: "tenant", style: "width:90px" });
    const site = h("input", { type: "text", placeholder: "site", style: "width:120px" });
    const url = h("input", { type: "text", placeholder: "careers URL (manual)" });
    const cat = h("select", null, ["investment_bank", "credit_fund", "asset_manager", "hedge_fund", "rating_agency", "specialty_lender", "insurer_pension", "advisory", "fintech", "trading_firm", "data_provider", "recruiter", "other"].map(k => h("option", { value: k }, k)));
    return h("div", { class: "row" }, emp, kind, cat, token, host, tenant, site, url,
      h("button", { class: "btn", onclick: guard(async () => { const r = await api("/api/sources", { method: "POST", body: { employer: emp.value, kind: kind.value, category: cat.value, token: token.value, host: host.value, tenant: tenant.value, site: site.value, careers_url: url.value } }); toast("Added " + r.key); if (kind.value !== "manual") await api("/api/scan", { method: "POST", body: { sources: [r.key] } }); pollScan(); VIEWS.sources(); }) }, "Add & test"));
  })();
  mount(
    h("div", { class: "kpis sec" },
      ...[["Automated sources", auto.filter(s => s.enabled).length], ["Operational", cnt("ok")], ["Failing", cnt("error")], ["Need API key", cnt("not_configured")], ["Not yet scanned", cnt("never_scanned")], ["Manual sweep", manual.length]]
        .map(([l, v], i) => h("div", { class: "kpi " + (i === 2 && v ? "alert" : "") }, h("div", { class: "l" }, l), h("div", { class: "v" }, String(v))))),
    h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Automated sources", h("span", { class: "sub" }, "official public job APIs · failures are never hidden")),
      h("div", { class: "tablewrap", style: "max-height:none" }, h("table", { class: "t" },
        h("thead", null, h("tr", null, ["Source", "Type", "Category", "Status", "Last scan", "Last success", "Fetched", "London", "Success", "Error / limitation", ""].map(x => h("th", null, x)))),
        h("tbody", null, auto.map(s => h("tr", { class: s.enabled ? null : "dim" },
          h("td", { class: "emp" }, s.employer || s.name), h("td", { class: "muted" }, s.kind[0].toUpperCase() + s.kind.slice(1)), h("td", { class: "muted" }, (s.category || "").replace(/_/g, " ")),
          h("td", null, statusPill(s.status)), h("td", { class: "num muted" }, ago(s.last_scan_at)), h("td", { class: "num muted" }, ago(s.last_success_at)),
          h("td", { class: "num" }, String(s.jobs_last)), h("td", { class: "num" }, String(s.london_last)),
          h("td", { class: "num" }, s.success_rate == null ? "—" : s.success_rate + "%"),
          h("td", { class: "wrap " + (s.status === "error" ? "neg" : "muted"), style: "max-width:340px" }, s.last_error || s.access_note || ""),
          h("td", null, h("div", { class: "row" },
            h("button", { class: "btn ghost", title: "Scan only this source", onclick: guard(async () => { await api("/api/scan", { method: "POST", body: { sources: [s.key] } }); toast("Scanning " + s.name); pollScan(); }) }, "↻"),
            h("button", { class: "btn ghost", onclick: guard(async () => { await api(`/api/sources/${encodeURIComponent(s.key)}`, { method: "PATCH", body: { enabled: !s.enabled } }); VIEWS.sources(); }) }, s.enabled ? "Disable" : "Enable"),
            ext(s.careers_url, "Board ↗"))))))))),
    h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Manual sweep", h("span", { class: "sub" }, "no permitted automated feed — these are NOT scanned. Open, check, mark done.")),
      h("table", { class: "t" }, h("thead", null, h("tr", null, ["Source", "Category", "Limitation", "Last checked", "", ""].map(x => h("th", null, x)))),
        h("tbody", null, manual.map(s => h("tr", null, h("td", { class: "emp" }, s.name), h("td", { class: "muted" }, (s.category || "").replace(/_/g, " ")), h("td", { class: "muted wrap" }, s.access_note || ""),
          h("td", { class: "num " + (s.manual_checked_at && s.manual_checked_at.startsWith(todayISO()) ? "pos" : "muted") }, s.manual_checked_at ? ago(s.manual_checked_at) : "never"),
          h("td", null, ext(s.careers_url, "Open ↗")),
          h("td", null, h("button", { class: "btn ghost", onclick: guard(async () => { await api(`/api/sources/${encodeURIComponent(s.key)}/checked`, { method: "POST" }); VIEWS.sources(); }) }, "✓ Checked"))))))),
    h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Add source", h("span", { class: "sub" }, "Greenhouse: job-boards.greenhouse.io/<token> · Lever: jobs.lever.co/<token> · Ashby: jobs.ashbyhq.com/<token> · Workday: <tenant>.wdN.myworkdayjobs.com/<site>")), form));
});

// ---------- PROFILE ---------------------------------------------------------
VIEWS.profile = guard(async () => {
  const [{ profile: p, cvs }, qa] = await Promise.all([api("/api/profile"), api("/api/qa")]);
  const file = h("input", { type: "file", accept: ".pdf,.docx" });
  const upload = h("div", { class: "row" }, file, h("button", { class: "btn pri", onclick: guard(async () => {
    if (!file.files[0]) return toast("Choose a PDF or DOCX", true);
    const fd = new FormData(); fd.append("file", file.files[0]); fd.append("label", "Original CV");
    const r = await api("/api/cv", { method: "POST", body: fd }); toast(`CV parsed · ${r.rescored} vacancies re-scored`); VIEWS.profile(); }) }, cvs.length ? "Upload replacement CV" : "Upload CV"),
    h("span", { class: "muted" }, "PDF/DOCX ≤10MB. Originals are stored read-only and never modified."));
  const prov = x => { const t = (x?.provenance || "").replace("_", " "); return h("span", { class: "pill prov-" + (x?.provenance || "") }, t ? t[0].toUpperCase() + t.slice(1) : ""); };
  const editable = (field, label, x, isList) => {
    const inp = h("input", { type: "text", class: "grow", value: Array.isArray(x?.value) ? x.value.join(", ") : (x?.value ?? "") });
    return h("tr", null, h("td", { class: "muted mono", style: "width:170px" }, label), h("td", { class: "wrap" }, h("div", { class: "row" }, inp,
      h("button", { class: "btn", onclick: guard(async () => { const v = isList ? inp.value.split(",").map(s => s.trim()).filter(Boolean) : inp.value; await api("/api/profile", { method: "PUT", body: { field, value: v } }); toast("Confirmed"); VIEWS.profile(); }) }, "Confirm"))), h("td", null, prov(x)));
  };
  mount(
    h("div", { class: "sec" }, h("div", { class: "sec-h" }, "CV"), upload,
      cvs.length ? h("table", { class: "t", style: "margin-top:6px" }, h("tbody", null, cvs.map(c => h("tr", null, h("td", null, c.is_primary ? h("span", { class: "pill ok" }, "Primary") : h("button", { class: "btn ghost", onclick: guard(async () => { await api(`/api/cv/${c.id}/primary`, { method: "POST" }); VIEWS.profile(); }) }, "Make primary")), h("td", null, c.filename), h("td", { class: "muted" }, c.label), h("td", { class: "num muted" }, fmtDate(c.uploaded_at)), h("td", { class: "hash" }, c.sha256.slice(0, 16)), h("td", null, h("a", { href: `/api/cv/${c.id}/download` }, "Download")))))) : null),
    !p ? h("div", { class: "empty" }, "Upload your CV to build the candidate profile.") : h("div", null,
      h("div", { class: "notice info" }, "Provenance — ", h("span", { class: "prov-verified" }, "Verified"), ": from your CV or confirmed by you · ", h("span", { class: "prov-inferred" }, "Inferred"), ": derived by rules · ", h("span", { class: "prov-needs_confirmation" }, "Needs confirmation"), ": not in your CV."),
      h("div", { class: "cols" },
        h("div", null,
          h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Preferences & eligibility", h("span", { class: "sub" }, "confirm to lock")),
            h("table", { class: "t" }, h("tbody", null,
              editable("career_objectives", "Career objectives", p.career_objectives),
              editable("geography", "Geography", p.geography),
              editable("target_levels", "Target levels", p.target_levels, true),
              editable("work_authorisation", "UK work authorisation", p.work_authorisation),
              editable("notice_period", "Notice period", p.notice_period),
              editable("salary_expectation", "Salary expectation", p.salary_expectation),
              editable("excluded_employers", "Excluded employers", p.excluded_employers, true)))),
          h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Employment history"),
            (p.employment || []).map(r => h("div", { class: "sec" }, h("div", null, h("b", null, r.employer), " — ", r.title || "", " ", h("span", { class: "muted num" }, `${r.start || "?"} → ${r.end || "present"}`), " ", prov(r)),
              r.context ? h("div", { class: "muted" }, r.context) : null, h("ul", { class: "tight" }, r.bullets.map(b => h("li", null, b)))))),
          h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Projects"), (p.projects || []).map(r => h("div", null, h("b", null, r.name), h("ul", { class: "tight" }, r.bullets.map(b => h("li", null, b))))))),
        h("div", null,
          h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Snapshot"),
            h("dl", { class: "kv" }, h("dt", null, "Name"), h("dd", null, p.name?.value || "—", " ", prov(p.name)),
              h("dt", null, "Full-time experience"), h("dd", null, `${p.experience_years_fulltime?.value} years `, prov(p.experience_years_fulltime)),
              h("dt", null, "Seniority"), h("dd", null, p.seniority?.value, " ", prov(p.seniority)))),
          h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Education & qualifications"), (p.education || []).map(e => h("div", null, h("b", null, e.institution), " ", h("span", { class: "muted" }, e.dates || ""), h("ul", { class: "tight" }, e.details.map(d => h("li", null, d)))))),
          h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Technical competencies"),
            h("div", { class: "row" }, (p.technical_skills_stated || []).map(s => h("span", { class: "pill ok" }, s.value))),
            h("div", { class: "row", style: "margin-top:6px" }, (p.skills_detected || []).map(s => h("span", { class: "pill info" }, s.label)))),
          h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Transferable skills ", prov(p.transferable_skills)), h("ul", { class: "tight" }, (p.transferable_skills?.value || []).map(t => h("li", null, t))))))),
    h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Application answers", h("span", { class: "sub" }, "reusable across applications · sensitive items are never inferred or auto-filled")),
      h("table", { class: "t" }, h("tbody", null, qa.map(r => { const inp = h("input", { type: "text", class: "grow", value: r.answer || "", placeholder: r.sensitive ? "Optional — only if you want it stored" : "" });
        return h("tr", null, h("td", { class: "wrap", style: "width:34%" }, r.question), h("td", null, h("div", { class: "row" }, inp, h("button", { class: "btn", onclick: guard(async () => { await api(`/api/qa/${r.key}`, { method: "PUT", body: { answer: inp.value } }); toast("Saved"); }) }, "Save"))),
          h("td", null, h("span", { class: "pill " + ({ verified: "ok", from_cv: "ok", sensitive: "err", needs_confirmation: "warn" }[r.status] || "") }, r.status.replace("_", " ")))); })))));
});

// ---------- SETTINGS --------------------------------------------------------
VIEWS.settings = guard(async () => {
  const [s, backups, audit] = await Promise.all([api("/api/settings"), api("/api/backups"), api("/api/audit")]);
  const th = Object.fromEntries(["exceptional", "strong", "credible", "stretch"].map(k => [k, h("input", { type: "number", min: 0, max: 100, value: s.thresholds[k], style: "width:64px" })]));
  const times = h("input", { type: "text", value: (s.scan_times || []).join(", ") });
  const sched = h("input", { type: "checkbox", checked: s.schedule_enabled });
  const locs = h("input", { type: "text", value: (s.locations || []).join(", ") });
  const ukr = h("input", { type: "checkbox", checked: s.include_uk_remote });
  const stale = h("input", { type: "number", value: s.stale_days, style: "width:64px" });
  const qs = h("textarea", { rows: 8 }, (s.discovery_queries || []).join("\n"));
  const maxAge = h("input", { type: "number", min: 0, max: 3650, value: s.max_posting_age_days ?? 14, style: "width:80px" });
  const focus = h("select", null, [["front_office", "Front office only — cap middle/back-office roles"], ["any", "Any function"]].map(([v, l]) => h("option", { value: v, selected: s.function_focus === v ? true : null }, l)));
  const secret = (name, label, on) => { const i = h("input", { type: "password", placeholder: on ? "•••••• configured" : "not set", autocomplete: "off" });
    return h("tr", null, h("td", { class: "muted" }, label), h("td", null, h("div", { class: "row" }, i, h("button", { class: "btn", onclick: guard(async () => { await api("/api/secrets", { method: "PUT", body: { name, value: i.value.trim() } }); toast(i.value ? "Saved to data/.env" : "Cleared"); VIEWS.settings(); }) }, i.value === "" && on ? "Save / clear" : "Save"))), h("td", null, h("span", { class: "pill " + (on ? "ok" : "warn") }, on ? "Set" : "Not set"))); };
  mount(h("div", { class: "cols" },
    h("div", null,
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Compatibility thresholds"),
        h("div", { class: "row" }, ...Object.entries(th).flatMap(([k, el]) => [h("span", { class: "muted" }, k[0].toUpperCase() + k.slice(1)), el]),
          h("button", { class: "btn", onclick: guard(async () => { await api("/api/settings", { method: "PUT", body: { thresholds: Object.fromEntries(Object.entries(th).map(([k, el]) => [k, Number(el.value)])) } }); toast("Thresholds saved — all vacancies re-scored"); }) }, "Save"))),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Posting age", h("span", { class: "sub" }, "hide roles posted longer ago than this · 0 = no limit")),
        h("div", { class: "row" }, h("span", { class: "muted" }, "Show roles posted within"), maxAge, h("span", { class: "muted" }, "days"),
          h("button", { class: "btn", onclick: guard(async () => { await api("/api/settings", { method: "PUT", body: { max_posting_age_days: Number(maxAge.value) || 0 } }); localSet("postedWindow", null); S.f.posted = null; toast("Posting window saved"); }) }, "Save"))),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Role focus", h("span", { class: "sub" }, "buy-side & IB structuring, front office")),
        h("div", { class: "row" }, focus, h("button", { class: "btn", onclick: guard(async () => { await api("/api/settings", { method: "PUT", body: { function_focus: focus.value } }); toast("Focus saved — vacancies re-scored"); }) }, "Save"))),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Scheduled scanning", h("span", { class: "sub" }, "local time · runs while Axiom is open")),
        h("div", { class: "row" }, h("label", { class: "chk" }, sched, "Enabled"), h("span", { class: "muted" }, "Times"), times, h("span", { class: "muted" }, "Stale after (days)"), stale,
          h("button", { class: "btn", onclick: guard(async () => { await api("/api/settings", { method: "PUT", body: { schedule_enabled: sched.checked, scan_times: times.value.split(",").map(x => x.trim()).filter(Boolean), stale_days: Number(stale.value) } }); toast("Schedule saved"); }) }, "Save"))),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Search universe"),
        h("div", { class: "row" }, h("span", { class: "muted" }, "Locations"), locs, h("label", { class: "chk" }, ukr, "Include UK-remote")),
        h("div", { class: "muted", style: "margin:6px 0 3px" }, "Keyword queries for aggregator APIs (Reed/Adzuna). Employer boards are always scanned in full — everything is scored, nothing is keyword-filtered out."),
        qs, h("button", { class: "btn", style: "margin-top:6px", onclick: guard(async () => { await api("/api/settings", { method: "PUT", body: { locations: locs.value.split(","), include_uk_remote: ukr.checked, discovery_queries: qs.value.split("\n") } }); toast("Saved"); }) }, "Save")),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "API keys", h("span", { class: "sub" }, "stored in data/.env (0600) · never displayed")),
        h("table", { class: "t" }, h("tbody", null,
          secret("REED_API_KEY", "Reed API key", s.secrets.reed),
          secret("ADZUNA_APP_ID", "Adzuna app id", s.secrets.adzuna), secret("ADZUNA_APP_KEY", "Adzuna app key", s.secrets.adzuna),
          secret("ANTHROPIC_API_KEY", "Anthropic API key (optional AI)", s.secrets.anthropic)))),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Maintenance"),
        h("div", { class: "row" }, h("button", { class: "btn", onclick: guard(async () => { const r = await api("/api/rescore", { method: "POST" }); toast(`Re-scored ${r.rescored}`); }) }, "Re-score all vacancies")))),
    h("div", null,
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Backups", h("span", { class: "sub" }, "database + CVs + exports")),
        h("button", { class: "btn", onclick: guard(async () => { const r = await api("/api/backup", { method: "POST" }); toast("Backup " + r.name); VIEWS.settings(); }) }, "Create backup now"),
        h("table", { class: "t", style: "margin-top:6px" }, h("tbody", null, backups.map(b => h("tr", null, h("td", { class: "mono" }, b.name), h("td", { class: "num muted" }, (b.size / 1024).toFixed(0) + " KB"), h("td", null, h("a", { href: `/api/backup/${b.name}` }, "Download"))))))),
      h("div", { class: "sec" }, h("div", { class: "sec-h" }, "Audit log", h("span", { class: "sub" }, "last 300 events")),
        h("div", { class: "tablewrap", style: "max-height:520px" }, h("table", { class: "t" }, h("tbody", null, audit.map(e => h("tr", null, h("td", { class: "num muted" }, e.ts.replace("T", " ").slice(0, 19)), h("td", { class: "mono" }, e.action), h("td", { class: "muted" }, e.actor), h("td", { class: "wrap muted" }, e.detail || ""))))))))));
});

// ---------- command palette -------------------------------------------------
// Every command calls existing, real functionality. Unmatched text searches vacancies.
function show(view) { if ((location.hash || "#command") === "#" + view) route(); else go(view); }
const COMMANDS = [
  { c: "HOME", d: "Command Centre", run: () => show("command") },
  { c: "JOBS", d: "Opportunity Radar — add terms to filter, e.g. JOBS clo", arg: true, run: a => { S.f.q = a.toLowerCase(); S.jobs = []; show("radar"); } },
  { c: "FIRM", d: "All roles at an employer, e.g. FIRM pimco", arg: true, run: a => { S.f.q = a.toLowerCase(); S.f.min = 0; S.jobs = []; show("radar"); } },
  { c: "NEW", d: "Roles first discovered today", run: () => { setRadarPreset("new"); S.jobs = []; show("radar"); } },
  { c: "FRESH", d: "Roles posted in the last 7 days", run: () => { S.f.posted = "7"; localSet("postedWindow", "7"); S.jobs = []; show("radar"); } },
  { c: "STRONG", d: "High-alignment roles only", run: () => { setRadarPreset("strong"); S.jobs = []; show("radar"); } },
  { c: "SCAN", d: "Run a market scan now", run: () => { scanNow(); show("sources"); } },
  { c: "PIPE", d: "Application pipeline", run: () => show("pipeline") },
  { c: "APR", d: "Approval Centre", run: () => show("approval") },
  { c: "SOURCES", d: "Source intelligence & manual sweep", run: () => show("sources") },
  { c: "CV", d: "Profile, CV and application answers", run: () => show("profile") },
  { c: "SYS", d: "Settings, API keys, backups, audit log", run: () => show("settings") },
  { c: "THEME", d: "Toggle light / dark", run: () => applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark") },
  { c: "HELP", d: "Keyboard shortcuts", run: () => $("#help").classList.add("open") },
];
const PAL = { items: [], idx: 0 };
function openPalette(prefill = "") { const p = $("#palette"); p.classList.add("open"); const i = $("#palin"); i.value = prefill; i.focus(); PAL.idx = 0; drawPalette(); }
function closePalette() { $("#palette").classList.remove("open"); $("#palin").blur(); }
const drawPalette = guard(async () => {
  const raw = $("#palin").value.trim(), [first, ...rest] = raw.split(/\s+/), head = (first || "").toUpperCase(), arg = rest.join(" ");
  const exact = COMMANDS.find(c => c.c === head);
  const cmds = exact ? [exact] : COMMANDS.filter(c => !head || c.c.startsWith(head));
  let jobs = [];
  if (raw && !exact) {
    if (!S.jobs.length) S.jobs = await api(`/api/jobs?status=${S.f.status}&include_dismissed=false`);
    const terms = raw.toLowerCase().split(/\s+/);
    jobs = S.jobs.filter(j => terms.every(t => `${j.employer} ${j.title} ${j.asset_class || ""} ${j.division || ""}`.toLowerCase().includes(t)))
      .sort((a, b) => b.score - a.score).slice(0, 6);
  }
  PAL.items = [...cmds.map(c => ({ t: "cmd", c, arg: exact ? arg : "" })), ...(raw && !exact ? [{ t: "search", q: raw }] : []), ...jobs.map(j => ({ t: "job", j }))];
  PAL.idx = Math.min(PAL.idx, Math.max(0, PAL.items.length - 1));
  const rows = [];
  let sec = "";
  PAL.items.forEach((x, i) => {
    const s = x.t === "cmd" ? "Commands" : "Vacancies";
    if (s !== sec) { rows.push(h("div", { class: "pal-sec" }, s)); sec = s; }
    const on = i === PAL.idx ? " on" : "";
    const pick = e => { e.preventDefault(); PAL.idx = i; runPalette(); };
    if (x.t === "cmd") rows.push(h("div", { class: "pal-row" + on, onmousedown: pick }, h("b", null, x.c.c), h("span", null, x.c.d), h("i", null, x.arg ? `“${x.arg}”` : "")));
    else if (x.t === "search") rows.push(h("div", { class: "pal-row" + on, onmousedown: pick }, h("b", null, "SEARCH"), h("span", null, `Filter the Radar for “${x.q}”`), h("i", null, "")));
    else rows.push(h("div", { class: "pal-row" + on, onmousedown: pick }, h("b", null, x.j.employer), h("span", null, x.j.title), h("i", null, `fit ${x.j.score}`)));
  });
  if (!rows.length) rows.push(h("div", { class: "pal-sec" }, "No matches — Enter searches the Radar"));
  $("#pallist").replaceChildren(...rows);
});
function runPalette() {
  const raw = $("#palin").value.trim(), x = PAL.items[PAL.idx];
  closePalette();
  if (!x) { if (raw) COMMANDS[1].run(raw); return; }
  if (x.t === "cmd") return x.c.run(x.arg || "");
  if (x.t === "search") return COMMANDS[1].run(x.q);
  if (x.t === "job") { if (S.view !== "radar") show("radar"); setTimeout(() => openJob(x.j.id), 250); }
}
(function wirePalette() {
  const i = $("#palin");
  i.addEventListener("input", () => { PAL.idx = 0; drawPalette(); });
  i.addEventListener("keydown", e => {
    if (e.key === "ArrowDown") { e.preventDefault(); PAL.idx = Math.min(PAL.items.length - 1, PAL.idx + 1); drawPalette(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); PAL.idx = Math.max(0, PAL.idx - 1); drawPalette(); }
    else if (e.key === "Tab") { e.preventDefault(); const x = PAL.items[PAL.idx]; if (x?.t === "cmd") { i.value = x.c.c + (x.c.arg ? " " : ""); drawPalette(); } }
    else if (e.key === "Enter") { e.preventDefault(); runPalette(); }
    else if (e.key === "Escape") { e.preventDefault(); closePalette(); }
  });
  $("#palette").addEventListener("mousedown", e => { if (e.target.id === "palette") closePalette(); });
  $("#cmdbtn").addEventListener("click", () => openPalette());
})();

// ---------- server version check ---------------------------------------------
(async function versionCheck() {
  let v = null;
  try { v = (await api("/api/version")).version; } catch { v = null; }
  if (v === CLIENT_VERSION) return;
  document.body.prepend(h("div", { class: "stale" }, h("b", null, "Axiom needs a restart. "),
    v ? `The server is running ${v}, this screen is ${CLIENT_VERSION}. ` : "The running server is older than this screen. ",
    "In Terminal: Ctrl+C, then ./run.sh  — or run ./run.sh restart"));
})();

// ---------- keyboard --------------------------------------------------------
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("#palette").classList.contains("open") ? closePalette() : openPalette(); return; }
  if ($("#palette").classList.contains("open")) { if (e.key === "Escape") closePalette(); else if (e.target.id !== "palin") $("#palin").focus(); return; }
  const tag = (e.target.tagName || "").toLowerCase();
  if (["input", "textarea", "select"].includes(tag)) { if (e.key === "Escape") e.target.blur(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const views = ["command", "radar", "pipeline", "approval", "sources", "profile", "settings"];
  if (/^[1-7]$/.test(e.key)) { go(views[Number(e.key) - 1]); return; }
  if (e.key === ":") { e.preventDefault(); openPalette(); return; }
  if (e.key === "Escape") { closePanel(); $("#help").classList.remove("open"); return; }
  if (e.key === "?") { $("#help").classList.toggle("open"); return; }
  if (e.key === "t") { applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"); return; }
  if (e.key === "R") { scanNow(); return; }
  if (e.key === "/") { e.preventDefault(); if (S.view !== "radar") { go("radar"); setTimeout(() => $("#q")?.focus(), 150); } else $("#q")?.focus(); return; }
  const cur = S.panelJob || (S.view === "radar" && S.filtered[S.sel]) || null;
  if (S.view === "radar" && (e.key === "j" || e.key === "k")) {
    S.sel = Math.max(0, Math.min(S.filtered.length - 1, S.sel + (e.key === "j" ? 1 : -1))); markSel();
    if ($("#panel").classList.contains("open")) openJob(S.filtered[S.sel].id); return;
  }
  if (e.key === "Enter" && S.view === "radar" && S.filtered[S.sel]) { openJob(S.filtered[S.sel].id); return; }
  if (!cur) return;
  const jid = cur.id;
  if (e.key === "o" && safeUrl(cur.apply_url)) window.open(cur.apply_url, "_blank", "noopener");
  if (e.key === "s") guard(async () => { await api(`/api/jobs/${jid}/shortlist`, { method: "POST" }); toast("Shortlisted"); const j = S.jobs.find(x => x.id === jid); if (j) j.stage = j.stage || "shortlisted"; renderTable(); })();
  if (e.key === "p") prepareFor(jid);
  if (e.key === "x") guard(async () => { await api(`/api/jobs/${jid}/dismiss?undo=${!!cur.dismissed}`, { method: "POST" }); toast(cur.dismissed ? "Restored" : "Dismissed"); S.jobs = S.jobs.filter(x => x.id !== jid); renderTable(); closePanel(); })();
});

// ---------- boot ------------------------------------------------------------
$("#scanbtn").addEventListener("click", scanNow);
$("#themebtn").addEventListener("click", () => applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
$("#helpbtn").addEventListener("click", () => $("#help").classList.toggle("open"));
$("#help").addEventListener("click", e => { if (e.target.id === "help") e.target.classList.remove("open"); });
refreshFooter();
route();
