"use strict";

// ---------- language ----------
let lang = "en";

function t(key, vars = {}) {
  const s = I18N[lang][key] ?? I18N.en[key] ?? key;
  return typeof s === "string" ? s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "") : s;
}
const tt = (group, key) => (I18N[lang][group] || {})[key] ?? I18N.en[group][key] ?? key;

function detectLang() {
  const saved = localStorage.getItem("lang");
  return saved && I18N[saved] ? saved : "en";
}

function applyStatic() {
  document.documentElement.lang = lang;
  document.title = t("pageTitle");
  document.querySelectorAll("[data-i18n]").forEach((n) => (n.textContent = t(n.dataset.i18n)));
  document.querySelectorAll("[data-i18n-aria]").forEach((n) => n.setAttribute("aria-label", t(n.dataset.i18nAria)));
  document.querySelectorAll(".langs button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === lang)));
}

// ---------- helpers ----------
const NS = "http://www.w3.org/2000/svg";
const $ = (id) => document.getElementById(id);

function svgEl(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
function el(tag, attrs = {}, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}
function cssVar(name) {
  return getComputedStyle(document.querySelector(".viz-root")).getPropertyValue(name).trim();
}
const num = (v, d = 0) =>
  Number(v).toLocaleString(LOCALES[lang], { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (v, d = 0) =>
  Number(v).toLocaleString(LOCALES[lang], { style: "percent", minimumFractionDigits: d, maximumFractionDigits: d });
const signed = (v, d = 1) => (v > 0 ? "+" : v < 0 ? "−" : "") + num(Math.abs(v), d);
const shortTeam = (s) => s.replace(" Women's", "").replace(/^WNT /, "").replace(/ W$/, "");

// Interpolate between two hex colours (for the sequential option-value ramp).
function mix(a, b, f) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * f).toString(16).padStart(2, "0")).join("");
}

// ---------- tooltip ----------
const tip = $("tooltip");
function showTip(evt, value, ...lines) {
  tip.replaceChildren(el("b", {}, value));
  for (const l of lines) {
    tip.appendChild(el("span", {}, l));
    tip.appendChild(document.createElement("br"));
  }
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = evt.clientX + 14;
  let y = evt.clientY + 14;
  if (x + r.width > window.innerWidth - 8) x = evt.clientX - r.width - 14;
  if (y + r.height > window.innerHeight - 8) y = evt.clientY - r.height - 14;
  tip.style.left = x + "px";
  tip.style.top = y + "px";
}
const hideTip = () => (tip.hidden = true);
// Mouse: follow the pointer. Touch and pen: tap to show, tap anywhere else to hide.
function hoverable(node, fn) {
  node.addEventListener("pointermove", (e) => e.pointerType === "mouse" && fn(e));
  node.addEventListener("pointerleave", (e) => e.pointerType === "mouse" && hideTip());
  node.addEventListener("click", (e) => {
    e.stopPropagation();
    fn(e);
  });
}
document.addEventListener("click", hideTip);
window.addEventListener("scroll", hideTip, { passive: true });

// ---------- tables ----------
function renderTable(table, columns, rows, { selected, onRowClick, sortKey, sortDir = -1 } = {}) {
  let key = sortKey;
  let dir = sortDir;
  const draw = () => {
    const data = key ? [...rows].sort((a, b) => (a[key] > b[key] ? 1 : a[key] < b[key] ? -1 : 0) * dir) : rows;
    table.replaceChildren();
    const hr = el("tr");
    for (const c of columns) {
      const th = el("th", { scope: "col" }, c.label);
      if (table.classList.contains("sortable")) {
        if (c.key === key) th.setAttribute("aria-sort", dir === 1 ? "ascending" : "descending");
        th.addEventListener("click", () => {
          dir = c.key === key ? -dir : c.text ? 1 : -1;
          key = c.key;
          draw();
        });
      }
      hr.appendChild(th);
    }
    const thead = el("thead");
    thead.appendChild(hr);
    const tbody = el("tbody");
    for (const r of data) {
      const tr = el("tr");
      if (selected && selected(r)) tr.className = "sel";
      if (onRowClick) {
        tr.style.cursor = "pointer";
        tr.addEventListener("click", () => onRowClick(r));
      }
      for (const c of columns) tr.appendChild(el("td", {}, c.fmt ? c.fmt(r[c.key], r) : r[c.key]));
      tbody.appendChild(tr);
    }
    table.append(thead, tbody);
  };
  draw();
}

// ---------- tabs ----------
const TABS = ["team", "works", "method"];
function initTabs(onShow) {
  const buttons = document.querySelectorAll(".tabs button");
  const show = (name) => {
    buttons.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
    document.querySelectorAll(".tab").forEach((s) => (s.hidden = s.id !== "tab-" + name));
    history.replaceState(null, "", "#" + name);
    onShow(name);
  };
  buttons.forEach((b) => b.addEventListener("click", () => show(b.dataset.tab)));
  const initial = location.hash.slice(1);
  show(TABS.includes(initial) ? initial : "team");
  return show;
}

// ---------- pitch (StatsBomb coordinates: x 0-120, y 0-80) ----------
function pitch(container, x0 = 0, x1 = 120, y0 = 0, y1 = 80) {
  const pad = 2;
  const box = [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad];
  const svg = svgEl("svg", { viewBox: box.join(" "), role: "img" });
  const g = svgEl("g", { class: "pitch-line" }, svg);
  const line = (a, b, c, d) => svgEl("line", { x1: a, y1: b, x2: c, y2: d }, g);
  const rect = (x, y, w, h) => svgEl("rect", { x, y, width: w, height: h }, g);
  rect(0, 0, 120, 80);
  line(60, 0, 60, 80);
  svgEl("circle", { cx: 60, cy: 40, r: 10 }, g);
  for (const [bx, sx] of [[0, 1], [120, -1]]) {
    rect(Math.min(bx, bx + sx * 18), 18, 18, 44);
    rect(Math.min(bx, bx + sx * 6), 30, 6, 20);
    rect(Math.min(bx, bx - sx * 2), 36, 2, 8);
  }
  const clip = svgEl("clipPath", { id: "clip" + Math.random().toString(36).slice(2) }, svg);
  svgEl("rect", { x: box[0], y: box[1], width: box[2], height: box[3] }, clip);
  g.setAttribute("clip-path", `url(#${clip.id})`);
  container.replaceChildren(svg);
  return svg;
}

// Viewport around a set of points: at least 54 x 36 m, same aspect as the pitch, inside it.
function frameBox(points) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  let w = Math.max(54, Math.max(...xs) - Math.min(...xs) + 16);
  let h = Math.max(36, Math.max(...ys) - Math.min(...ys) + 12);
  if (w / h > 1.5) h = w / 1.5; else w = h * 1.5;
  w = Math.min(w, 120);
  h = Math.min(h, 80);
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const x0 = Math.min(Math.max(cx - w / 2, 0), 120 - w);
  const y0 = Math.min(Math.max(cy - h / 2, 0), 80 - h);
  return [x0, x0 + w, y0, y0 + h];
}

// =====================================================================
// Box view: corners are drawn with the goal at the top, taken from the top-left flag.
// Data coordinates (x towards goal, y mirrored) map to screen (u = y, v = 120 - x).
// =====================================================================
const DEPTH = 34;
const P = (x, y) => [y, 120 - x];

function boxPitch(container) {
  const svg = svgEl("svg", { viewBox: `-3 -4 86 ${DEPTH + 6}`, role: "img" });
  const g = svgEl("g", { class: "pitch-line" }, svg);
  const rect = (x0, x1, y0, y1) => {
    const [u0, v0] = P(x1, y0);
    svgEl("rect", { x: u0, y: v0, width: y1 - y0, height: x1 - x0 }, g);
  };
  svgEl("line", { x1: 0, y1: 0, x2: 80, y2: 0 }, g);
  svgEl("line", { x1: 0, y1: 0, x2: 0, y2: DEPTH }, g);
  svgEl("line", { x1: 80, y1: 0, x2: 80, y2: DEPTH }, g);
  rect(102, 120, 18, 62);
  rect(114, 120, 30, 50);
  svgEl("rect", { x: 36, y: -2, width: 8, height: 2 }, g);
  svgEl("path", { d: `M ${40 - 8} 18 A 10 10 0 0 0 ${40 + 8} 18` }, g);
  svgEl("circle", { cx: 40, cy: 12, r: 0.3, fill: cssVar("--pitch-line") }, g);
  container.replaceChildren(svg);
  return svg;
}

// Zone outlines as data-space rectangles [x0, x1, y0, y1].
const ZONE_RECTS = {
  near_post: [[108, 120, 18, 38]],
  six_yard: [[114, 120, 38, 44]],
  far_post: [[108, 120, 44, 62]],
  penalty_spot: [[102, 108, 30, 50], [108, 114, 38, 44]],
  back_of_box: [[102, 108, 18, 30], [102, 108, 50, 62]],
  edge: [[90, 102, 18, 62]],
};
const ZONE_ORDER = ["near_post", "six_yard", "far_post", "penalty_spot", "back_of_box", "edge", "short"];
const SCHEMES = ["man", "mixed", "zonal"];
const SCHEME_COLORS = { man: "--man", mixed: "--context", zonal: "--home", unclear: "--grid" };

let DATA;
let comp;
let teamKey;

const teamsOf = (c) => Object.keys(DATA.teams).filter((k) => k.startsWith(c + "|")).sort();
const cardOf = (k) => DATA.teams[k].card;
const pool = (zone, kind = "all") => DATA.zone_value[kind].find((z) => z.zone === zone);

// ---------- team report ----------
function initTeam() {
  const cs = $("comp-select");
  const comps = DATA.competitions.filter((c) => teamsOf(c).length);
  cs.replaceChildren(...comps.map((c) => el("option", { value: c }, c)));
  const saved = localStorage.getItem("sp-team");
  teamKey = saved && DATA.teams[saved] ? saved : "Women's Euro 2025|England Women's";
  if (!DATA.teams[teamKey]) teamKey = Object.keys(DATA.teams)[0];
  comp = teamKey.split("|")[0];
  cs.value = comp;
  const fillTeams = () => {
    const ts = $("team-select");
    ts.replaceChildren(...teamsOf(comp).map((k) => el("option", { value: k }, k.split("|")[1])));
    if (!teamKey.startsWith(comp + "|")) teamKey = teamsOf(comp)[0];
    ts.value = teamKey;
  };
  fillTeams();
  cs.addEventListener("change", () => {
    comp = cs.value;
    fillTeams();
    drawTeam();
  });
  $("team-select").addEventListener("change", (e) => {
    teamKey = e.target.value;
    localStorage.setItem("sp-team", teamKey);
    drawTeam();
  });
}

function tile(k, v, d) {
  const e = el("div", { class: "tile" });
  e.append(el("div", { class: "k" }, k), el("div", { class: "v" }, v), el("div", { class: "d" }, d));
  return e;
}

function ruleText(r) {
  const z = (k) => tt("zones", k);
  const vars = {
    scheme: r.scheme ? tt("schemesIn", r.scheme) : "",
    schemeAdj: r.scheme ? tt("schemesAdj", r.scheme) : "",
    zone: r.zone ? z(r.zone) : "",
    p: r.man_share !== undefined ? pct(r.man_share) : r.share !== undefined ? pct(r.share) : "",
    l: r.league !== undefined ? pct(r.league) : "",
    v: r.def_six !== undefined ? num(r.def_six, 1) : r.value !== undefined ? num(r.value, 1) : "",
    xg: r.xg !== undefined ? num(r.xg, 3) : "",
    g: r.goals ?? "",
    tech: r.technique ? tt("tech", r.technique) : "",
  };
  const tpl = t("rules")[r.rule] || r.rule;
  const s = tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function drawAdvice(list, items) {
  list.replaceChildren(
    ...items.map((it, i) => {
      const li = el("li");
      li.append(el("span", { class: "ic" }, String(i + 1)), el("span", {}, ruleText(it)));
      return li;
    })
  );
}

function drawTeam() {
  const tm = DATA.teams[teamKey];
  const c = tm.card;
  const n = Object.keys(DATA.teams).length - 1;
  document.querySelectorAll('[data-i18n="adviceNote"]').forEach((e) => (e.textContent = t("adviceNote", { n })));
  $("team-tiles").replaceChildren(
    tile(t("tCorners"), num(c.corners), t("tCornersD", { v: num(c.corners / c.matches, 1) })),
    tile(t("tXg"), num(c.xg_per_corner_adj, 3), t("tXgD", { v: num(DATA.base_rates.xg_per_corner, 3) })),
    tile(t("tGoals"), num(c.goals), t("tGoalsD", { s: DATA.thresholds.window })),
    tile(t("tFaced"), num(c.corners_faced), t("tFacedD", { v: num(c.xg_conceded_adj, 3) })),
    tile(t("tMan"), c.man_share === null ? "–" : pct(c.man_share), t("tManD", { v: c.def_six === null ? "–" : num(c.def_six, 1) }))
  );
  drawAdvice($("advice-attack"), tm.advice.attack);
  drawAdvice($("advice-defend"), tm.advice.defend);
  drawSchemeGauge(c);
  drawFrame($("def-frame"), tm.frame_def);
  drawDeliveries(tm);
  drawZoneBars(c);
}

function drawSchemeGauge(c) {
  const g = $("scheme-gauge");
  const leg = $("scheme-legend");
  g.replaceChildren();
  leg.replaceChildren();
  for (const s of [...SCHEMES, "unclear"]) {
    const v = c["scheme_" + s] || 0;
    const i = el("i");
    i.style.width = v * 100 + "%";
    i.style.background = cssVar(SCHEME_COLORS[s]);
    i.title = `${tt("schemes", s)} ${pct(v)}`;
    g.appendChild(i);
    if (s !== "unclear") leg.appendChild(el("span", {}, `${tt("schemes", s)} ${pct(v)}`));
  }
}

const ROLE_COLOR = { man: "--man", zone: "--home", def: "--context", att: "--away", gk: "--text-primary", taker: "--away" };

function drawFrame(box, fr) {
  const leg = $("frame-legend");
  leg.replaceChildren();
  for (const r of ["man", "zone", "def", "att", "gk"]) {
    const s = el("span");
    const sw = el("i", { class: "sw" });
    sw.style.background = cssVar(ROLE_COLOR[r]);
    sw.style.borderRadius = "50%";
    s.append(sw, document.createTextNode(tt("roles", r)));
    leg.appendChild(s);
  }
  if (!fr) {
    box.replaceChildren();
    $("def-frame-note").textContent = "";
    return;
  }
  const svg = boxPitch(box);
  const [eu, ev] = P(fr.end[0], fr.end[1]);
  const ink = cssVar("--text-primary");
  for (const [d1, d2] of [[-1, -1], [1, 1]]) {
    svgEl("line", { x1: eu - 1, y1: ev + d1, x2: eu + 1, y2: ev + d2, stroke: ink, "stroke-width": 0.35 }, svg);
  }
  for (const [x, y, role] of fr.players) {
    if (role === "taker") continue;
    const [u, v] = P(x, y);
    if (v > DEPTH + 1) continue;
    const c = svgEl("circle", { cx: u, cy: v, r: 1.15, fill: cssVar(ROLE_COLOR[role]), stroke: cssVar("--surface-1"), "stroke-width": 0.3 }, svg);
    hoverable(c, (e) => showTip(e, tt("roles", role)));
  }
  $("def-frame-note").textContent = t("defFrameNote", { zone: tt("zones", fr.zone) });
}

function drawDeliveries(tm) {
  const svg = boxPitch($("delivery-map"));
  const home = cssVar("--home");
  const goal = cssVar("--away");
  const muted = cssVar("--text-muted");
  for (const [x, y, shot, g] of tm.deliveries) {
    const [u, v] = P(x, y);
    if (v > DEPTH + 1 || v < -1) continue;
    const col = g ? goal : shot ? home : muted;
    svgEl("circle", { cx: u, cy: v, r: 0.75, fill: shot || g ? col : "none", stroke: col, "stroke-width": 0.25, "fill-opacity": 0.85 }, svg);
  }
}

function drawZoneBars(c) {
  const box = $("zone-bars");
  box.replaceChildren();
  const max = Math.max(...ZONE_ORDER.map((z) => Math.max(c["zone_" + z] || 0, pool(z).share)));
  for (const z of ZONE_ORDER) {
    const v = c["zone_" + z] || 0;
    const row = el("div", { class: "bar-row" });
    const tr = el("div", { class: "track" });
    const i = el("i");
    i.style.width = (v / max) * 100 + "%";
    const b = el("b");
    b.style.left = (pool(z).share / max) * 100 + "%";
    tr.append(i, b);
    row.append(el("span", { class: "lab" }, tt("zonesTitle", z)), tr, el("span", { class: "val" }, pct(v)));
    box.appendChild(row);
  }
  box.appendChild(el("p", { class: "note", style: "margin:4px 0 0" }, t("poolTick")));
}

// ---------- what works ----------
let poolKind = "all";

function drawWorks() {
  const sc = DATA.scheme_counts;
  const total = DATA.n_corners;
  const readable = total - (sc.unclear || 0);
  $("works-kpis").replaceChildren(
    tile(t("kCorners"), num(total), t("kCornersD", { m: num(DATA.n_matches), c: DATA.competitions.length })),
    tile(t("kXg"), num(DATA.base_rates.xg_per_corner, 3), t("kXgD", { g: pct(DATA.base_rates.goal_rate, 1) })),
    tile(t("kShot"), pct(DATA.base_rates.shot_rate), t("kShotD")),
    tile(t("kRead"), pct(readable / total), t("kReadD")),
    tile(t("kCons"), num(DATA.consistency.split_half_r, 2), t("kConsD", { t: DATA.consistency.teams }))
  );
  document.querySelectorAll(".chip[data-pool]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.pool === poolKind)));
  drawZoneChart();
  drawZoneMap();
  drawSchemeTable();
}

function drawZoneChart() {
  const rows = DATA.zone_value[poolKind].filter((r) => r.corners >= 20);
  const W = 460, rowH = 30, L = 120, R = 70, T = 6;
  const H = T + rows.length * rowH + 26;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}` });
  const max = Math.max(...DATA.zone_value.all.map((r) => r.xg_per_corner + 1.96 * (r.xg_se || 0)), 0.07);
  const sx = (v) => L + (v / max) * (W - L - R);
  for (const v of [0, 0.02, 0.04, 0.06]) {
    if (v > max) continue;
    svgEl("line", { x1: sx(v), x2: sx(v), y1: T, y2: H - 22, class: "gridline" }, svg);
    svgEl("text", { x: sx(v), y: H - 6, "text-anchor": "middle" }, svg).textContent = num(v, 2);
  }
  const base = DATA.base_rates.xg_per_corner;
  svgEl("line", { x1: sx(base), x2: sx(base), y1: T, y2: H - 22, stroke: cssVar("--text-muted"), "stroke-dasharray": "3 3" }, svg);
  rows.forEach((r, i) => {
    const y = T + i * rowH + rowH / 2;
    svgEl("text", { x: L - 8, y: y + 4, "text-anchor": "end" }, svg).textContent = tt("zonesTitle", r.zone);
    const b = svgEl("rect", { x: L, y: y - 8, width: Math.max(0, sx(r.xg_per_corner) - L), height: 16, rx: 3, fill: cssVar("--home") }, svg);
    const lo = r.xg_per_corner - 1.96 * (r.xg_se || 0);
    const hi = r.xg_per_corner + 1.96 * (r.xg_se || 0);
    svgEl("line", { x1: sx(Math.max(0, lo)), x2: sx(hi), y1: y, y2: y, stroke: cssVar("--text-primary"), "stroke-width": 1.5 }, svg);
    svgEl("text", { x: sx(hi) + 6, y: y + 4 }, svg).textContent = `${num(r.xg_per_corner, 3)} · n ${num(r.corners)}`;
    hoverable(b, (e) => showTip(e, `${num(r.xg_per_corner, 3)} xG`, tt("zonesTitle", r.zone), `n = ${num(r.corners)}`, `${pct(r.shot_rate)} → ${t("kShot").toLowerCase()}`));
  });
  $("zone-chart").replaceChildren(svg);
}

function drawZoneMap() {
  const svg = boxPitch($("zone-map"));
  const rows = Object.fromEntries(DATA.zone_value.all.map((r) => [r.zone, r]));
  const vals = Object.keys(ZONE_RECTS).map((z) => rows[z].xg_per_corner);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const cLo = cssVar("--ev-lo"), cHi = cssVar("--ev-hi");
  const g = svgEl("g");
  for (const [z, rects] of Object.entries(ZONE_RECTS)) {
    const f = (rows[z].xg_per_corner - lo) / (hi - lo || 1);
    for (const [x0, x1, y0, y1] of rects) {
      const [u, v] = P(x1, y0);
      const r = svgEl("rect", { x: u, y: v, width: y1 - y0, height: x1 - x0, fill: mix(cLo, cHi, f), "fill-opacity": 0.9 }, g);
      hoverable(r, (e) => showTip(e, `${num(rows[z].xg_per_corner, 3)} xG`, tt("zonesTitle", z), `n = ${num(rows[z].corners)}`));
    }
    const [x0, x1, y0, y1] = rects[0];
    const [u, v] = P((x0 + x1) / 2, (y0 + y1) / 2);
    const lab = svgEl("text", { x: u, y: v + 1, "text-anchor": "middle", style: "font-size:2.1px", fill: f > 0.55 ? "#fff" : cssVar("--text-primary") }, g);
    lab.textContent = num(rows[z].xg_per_corner, 3);
  }
  svg.insertBefore(g, svg.firstChild);
}

function drawSchemeTable() {
  const sv = DATA.scheme_value;
  const get = (s, z) => sv.find((r) => r.scheme === s && r.zone === z);
  const zones = ["near_post", "six_yard", "far_post", "penalty_spot", "short", "all"];
  const all = sv.filter((r) => r.corners >= 30).map((r) => r.xg_per_corner);
  const lo = Math.min(...all), hi = Math.max(...all);
  const table = $("scheme-table");
  table.replaceChildren();
  const hr = el("tr");
  hr.appendChild(el("th", {}, ""));
  for (const s of SCHEMES) hr.appendChild(el("th", {}, tt("schemes", s)));
  const thead = el("thead");
  thead.appendChild(hr);
  const tbody = el("tbody");
  const cLo = cssVar("--ev-lo"), cHi = cssVar("--ev-hi");
  for (const z of zones) {
    const tr = el("tr");
    tr.appendChild(el("td", {}, tt("zonesTitle", z)));
    for (const s of SCHEMES) {
      const r = get(s, z);
      const td = el("td", { class: "cell" }, r ? `${num(r.xg_per_corner, 3)} (${num(r.corners)})` : "–");
      if (r && r.corners >= 30) {
        const f = (r.xg_per_corner - lo) / (hi - lo || 1);
        td.style.background = mix(cLo, cHi, f);
        td.style.color = f > 0.55 ? "#fff" : "";
      } else {
        td.style.color = cssVar("--text-muted");
      }
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
}

// ---------- method ----------
function drawMethod() {
  const th = DATA.thresholds;
  $("tab-method").querySelectorAll("[data-i18n^='how']").forEach((n) => (n.textContent = t(n.dataset.i18n, { man: num(th.man, 1), zone: num(th.zone, 1), d: th.min_defenders, k: th.shrink_k })));
  const c = DATA.consistency;
  $("consistency-note").textContent = t("consistencyText", { r: num(c.split_half_r, 2), t: c.teams, f: num(c.full_r, 2) });
  const u = (DATA.scheme_counts.unclear || 0) / DATA.n_corners;
  document.querySelector('[data-i18n="limit2"]').textContent = t("limit2", { u: pct(u) });
}

// =====================================================================
function staticWithData() {
  document.querySelector('[data-i18n="subtitle"]').textContent = t("subtitle", { n: num(DATA.n_corners), m: num(DATA.n_matches) });
  $("footer-comps").textContent = DATA.competitions.join(", ") + ".";
}

function drawAll(tab) {
  staticWithData();
  if (tab === "team") drawTeam();
  if (tab === "works") drawWorks();
  if (tab === "method") drawMethod();
}

lang = detectLang();
applyStatic();
fetch("data.json?v=1")
  .then((r) => r.json())
  .then((data) => {
    DATA = data;
    initTeam();
    let active = "team";
    initTabs((name) => {
      active = name;
      drawAll(name);
    });
    document.querySelectorAll(".chip[data-pool]").forEach((b) =>
      b.addEventListener("click", () => {
        poolKind = b.dataset.pool;
        drawWorks();
      })
    );
    document.querySelectorAll(".langs button").forEach((b) =>
      b.addEventListener("click", () => {
        lang = b.dataset.lang;
        localStorage.setItem("lang", lang);
        applyStatic();
        drawAll(active);
      })
    );
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => drawAll(active));
  });
