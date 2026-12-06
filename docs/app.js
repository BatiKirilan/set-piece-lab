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

function boxPitch(container, view) {
  const vb = view || [-3, -4, 86, DEPTH + 6];
  const svg = svgEl("svg", { viewBox: vb.join(" "), role: "img" });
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
// Label anchors [x, y] kept clear of the box lines.
const ZONE_LABEL = {
  near_post: [111, 24], six_yard: [116.5, 41], far_post: [111, 56],
  penalty_spot: [104.5, 40], back_of_box: [105, 24], edge: [96, 40],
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
let myKey = "";

const isWomen = (k) => k.startsWith("Women's");

function teamOptions(select, withNone, sameAs) {
  select.replaceChildren();
  if (withNone) select.appendChild(el("option", { value: "" }, t("noTeam")));
  for (const c of DATA.competitions) {
    // compare like with like: a women's opponent only against women's teams
    if (sameAs && isWomen(c) !== isWomen(sameAs)) continue;
    const keys = teamsOf(c);
    if (!keys.length) continue;
    const og = el("optgroup", { label: c });
    for (const k of keys.sort((x, y) => teamName(x).localeCompare(teamName(y)))) og.appendChild(el("option", { value: k }, teamName(k)));
    select.appendChild(og);
  }
}

function initTeam() {
  const saved = localStorage.getItem("sp-team");
  teamKey = saved && DATA.teams[saved] ? saved : "Women's Euro 2025|England Women's";
  if (!DATA.teams[teamKey]) teamKey = Object.keys(DATA.teams)[0];
  const mine = localStorage.getItem("sp-mine");
  myKey = mine && DATA.teams[mine] ? mine : "";
  fillPickers();
  $("team-select").addEventListener("change", (e) => {
    teamKey = e.target.value;
    localStorage.setItem("sp-team", teamKey);
    fillPickers();
    localStorage.setItem("sp-mine", myKey);
    drawTeam();
  });
  $("my-select").addEventListener("change", (e) => {
    myKey = e.target.value;
    localStorage.setItem("sp-mine", myKey);
    drawTeam();
  });
}

function fillPickers() {
  teamOptions($("team-select"), false);
  if (myKey && isWomen(myKey) !== isWomen(teamKey)) myKey = "";
  teamOptions($("my-select"), true, teamKey);
  $("team-select").value = teamKey;
  $("my-select").value = myKey;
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
      const li = el("li", { class: it.html ? "mine" : "" });
      const body = el("span");
      if (it.html) body.innerHTML = it.html;
      else body.textContent = ruleText(it);
      li.append(el("span", { class: "ic" }, String(i + 1)), body);
      return li;
    })
  );
}

// Corner record fields (written by setpiece.cli._corner_record).
const F = { min: 0, opp: 1, taker: 2, tech: 3, zone: 4, ex: 5, ey: 6, out: 7, first: 8, firstAtt: 9, firstType: 10, fx: 11, fy: 12, shots: 13, players: 14, scheme: 15, xg: 16 };
const OUTCOMES = ["goal", "shot", "keeper", "cleared", "retained", "out"];
const ROLE = { a: "--away", t: "--away", g: "--text-primary", m: "--man", z: "--home", d: "--context" };
const ROLE_NAME = { a: "att", g: "gk", m: "man", z: "zone", d: "def" };
const detailCache = {};
const ui = { side: "taken", outcome: "all", index: 0 };
let detail = null;
let anim = null;

const clean = (n) => (n || "").replace(/\s+/g, " ").trim();
// Short display name: drop middle names of long Spanish/Portuguese-style names.
const PARTICLES = new Set(["da", "de", "do", "dos", "das", "del", "della", "di", "i", "y", "e", "van", "von", "der", "den", "la", "le", "ter"]);
function short(n) {
  const p = clean(n).split(" ");
  if (p.length <= 3) return clean(n);
  // first name + the paternal surname, skipping particles such as "da" or "i"
  let i = p.length - 2;
  while (i > 1 && PARTICLES.has(p[i].toLowerCase())) i--;
  return `${p[0]} ${p[i]}`;
}
const teamName = (k) => k.split("|")[1].replace(" Women's", "").replace(/^WNT /, "").replace(/ W$/, "");

async function loadDetail(key) {
  if (!detailCache[key]) detailCache[key] = await fetch("teams/" + DATA.teams[key].file + "?v=3").then((r) => r.json());
  return detailCache[key];
}

async function drawTeam() {
  const tm = DATA.teams[teamKey];
  const c = tm.card;
  const n = Object.keys(DATA.teams).length - 1;
  document.querySelectorAll(".adviceNote").forEach((e) => (e.textContent = t(myKey && myKey !== teamKey ? "adviceNoteMine" : "adviceNote", { n })));
  $("team-tiles").replaceChildren(
    tile(t("tCorners"), num(c.corners), t("tCornersD", { v: num(c.corners / c.matches, 1) })),
    tile(t("tXg"), num(c.xg_per_corner, 3), t("tXgD", { a: num(c.xg_per_corner_adj, 3), v: num(DATA.base_rates.xg_per_corner, 3) })),
    tile(t("tGoals"), num(c.goals), t("tGoalsD", { s: DATA.thresholds.window })),
    tile(t("tFaced"), num(c.corners_faced), t("tFacedD", { v: num(c.xg_conceded_adj, 3) })),
    tile(t("tMan"), c.man_share === null ? "–" : pct(c.man_share), t("tManD", { v: c.def_six === null ? "–" : num(c.def_six, 1) }))
  );
  drawZoneBars(c);
  const key = teamKey;
  const mk = myKey;
  detail = await loadDetail(key);
  const mine = mk && mk !== key ? await loadDetail(mk) : null;
  if (key !== teamKey || mk !== myKey) return;
  drawPlan(tm, detail, mine ? DATA.teams[mk] : null, mine);
  drawStory(c, detail);
  drawPeople(detail);
  drawList(true);
}

// ---------- match plan ----------
function firstContacts(list, att) {
  // outfield aerial duels only: keeper claims and punches are not a match-up
  return topCount(list.filter((r) => r[F.firstAtt] === (att ? 1 : 0) && r[F.zone] !== "short" && r[F.firstType] !== "Goal Keeper").map((r) => clean(r[F.first])));
}
function zoneShares(list) {
  const n = list.length || 1;
  const m = {};
  for (const r of list) m[r[F.zone]] = (m[r[F.zone]] || 0) + 1 / n;
  return m;
}
function defWinRate(faced) {
  const known = faced.filter((r) => r[F.firstAtt] !== -1 && r[F.zone] !== "short");
  return known.length ? known.filter((r) => r[F.firstAtt] === 0).length / known.length : null;
}

function drawPlan(tm, od, myTm, md) {
  const opp = teamName(teamKey);
  const me = myTm ? teamName(myKey) : null;
  $("plan-attack-title").textContent = me ? t("planAttackMine", { me, opp }) : t("planAttack", { opp });
  $("plan-defend-title").textContent = me ? t("planDefendMine", { me, opp }) : t("planDefend", { opp });
  const b = (v) => `<b>${v}</b>`;
  const attack = [...tm.advice.attack];
  // "main target: short" and "expect short corners" say the same thing: keep one
  const mainShort = tm.advice.defend.some((a) => a.rule === "main_zone" && a.zone === "short");
  // a "main target" only says something when it is clearly above the pool share
  const defend = tm.advice.defend.filter((a) => !(mainShort && a.rule === "short_corners") &&
    !(a.rule === "main_zone" && a.share < a.league * 1.15));

  // Their corners: who delivers, who attacks the ball.
  const takers = topCount(od.taken.map((r) => clean(r[F.taker])));
  const targets = firstContacts(od.taken, true);
  if (takers.length && targets.length) {
    const tech = topCount(od.taken.filter((r) => clean(r[F.taker]) === takers[0][0]).map((r) => r[F.tech]))[0][0];
    defend.unshift({ html: t("theirThreat", { taker: b(short(takers[0][0])), tech: tt("techWord", tech), target: b(short(targets[0][0])), k: targets[0][1] }) });
  }
  if (md) {
    const target = tm.advice.attack.find((a) => a.rule === "target_zone_vs_scheme");
    const mz = zoneShares(md.taken);
    const myTop = Object.entries(mz).sort((x, y) => y[1] - x[1])[0];
    if (target && myTop) {
      const share = mz[target.zone] || 0;
      const key = myTop[0] === target.zone ? "mineZoneSame" : "mineZone";
      // right after the line that names the target zone, so it reads as a follow-up
      const at = attack.findIndex((x) => x.rule === "target_zone_vs_scheme");
      attack.splice(at + 1, 0, { html: t(key, { me, zone: b(tt("zones", target.zone)), p: b(pct(share)), top: tt("zones", myTop[0]), tp: pct(myTop[1]) }) });
    }
    const myAir = firstContacts(md.taken, true);
    const theirAir = firstContacts(od.faced, false);
    if (myAir.length && theirAir.length) attack.push({ html: t("mineDuel", { mine: b(short(myAir[0][0])), k: myAir[0][1], theirs: b(short(theirAir[0][0])), w: theirAir[0][1] }) });
    const w = defWinRate(md.faced);
    if (w !== null) {
      const good = w >= DATA.def_first_contact;
      defend.push({ html: t(good ? "mineDefGood" : "mineDefBad", { me, w: b(pct(w)), avg: pct(DATA.def_first_contact) }) });
    }
  }
  drawAdvice($("advice-attack"), attack);
  drawAdvice($("advice-defend"), defend);
}

// ---------- story ----------
function topCount(items) {
  const m = {};
  for (const i of items) if (i) m[i] = (m[i] || 0) + 1;
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
}
function outcomeText(o) {
  return tt("shotRes", o) || o.toLowerCase();
}
function bestChance(list) {
  let best = null;
  for (const r of list) for (const s of r[F.shots]) if (!best || s[2] > best.s[2]) best = { r, s };
  return best;
}

function drawStory(c, d) {
  const ul = $("team-story");
  ul.replaceChildren();
  const add = (html) => {
    const li = el("li");
    li.innerHTML = html;
    ul.appendChild(li);
  };
  const b = (v) => `<b>${v}</b>`;
  const tk = d.taken;
  const shotsN = tk.filter((r) => r[F.out] === "shot" || r[F.out] === "goal").length;
  const goals = tk.filter((r) => r[F.out] === "goal").length;
  const xg = tk.reduce((a, r) => a + r[F.xg], 0);
  add(t("sumTaken", { team: b(teamName(teamKey)), n: b(tk.length), m: c.matches, s: b(shotsN), g: b(goals), xg: num(xg, 2), xpc: b(num(c.xg_per_corner, 3)), avg: num(DATA.base_rates.xg_per_corner, 3) }));
  const takers = topCount(tk.map((r) => clean(r[F.taker])));
  if (takers.length) {
    const [p, k] = takers[0];
    const techs = topCount(tk.filter((r) => clean(r[F.taker]) === p).map((r) => r[F.tech]))[0][0];
    add(t("sumTakers", { p: b(short(p)), k, tech: tt("techWord", techs) }));
  }
  const firsts = topCount(tk.filter((r) => r[F.firstAtt] === 1 && r[F.zone] !== "short").map((r) => clean(r[F.first])));
  if (firsts.length) add(t("sumTargets", { p: b(short(firsts[0][0])), k: firsts[0][1] }));
  const best = bestChance(tk);
  if (best) add(t("sumBest", { min: best.r[F.min], opp: teamName("x|" + best.r[F.opp]), p: b(short(best.s[3])), body: tt("body", best.s[4]) || "", xg: num(best.s[2], 2), res: b(outcomeText(best.s[5])) }));

  const fc = d.faced;
  const gA = fc.filter((r) => r[F.out] === "goal").length;
  const xgA = fc.reduce((a, r) => a + r[F.xg], 0);
  const known = fc.filter((r) => r[F.firstAtt] !== -1 && r[F.zone] !== "short");
  const won = known.filter((r) => r[F.firstAtt] === 0).length;
  add(t("sumFaced", { n: b(fc.length), g: b(gA), xg: num(xgA, 2), w: b(known.length ? pct(won / known.length) : "–"), avg: pct(DATA.def_first_contact) }));
  const worst = bestChance(fc);
  if (worst) add(t("sumWorst", { min: worst.r[F.min], opp: teamName("x|" + worst.r[F.opp]), p: b(short(worst.s[3])), xg: num(worst.s[2], 2), res: b(outcomeText(worst.s[5])) }));
}

// ---------- people ----------
function drawPeople(d) {
  const tk = d.taken;
  const takers = {};
  for (const r of tk) {
    const p = clean(r[F.taker]);
    const o = (takers[p] ||= { player: short(p), corners: 0, shots: 0, goals: 0, xg: 0 });
    o.corners++;
    if (r[F.out] === "shot" || r[F.out] === "goal") o.shots++;
    if (r[F.out] === "goal") o.goals++;
    o.xg += r[F.xg];
  }
  const targets = {};
  const tgt = (p) => (targets[p] ||= { player: short(p), first: 0, shots: 0, goals: 0, xg: 0 });
  for (const r of tk) {
    if (r[F.firstAtt] === 1 && r[F.zone] !== "short") tgt(clean(r[F.first])).first++;
    for (const s of r[F.shots]) {
      const o = tgt(clean(s[3]));
      o.shots++;
      o.xg += s[2];
      if (s[5] === "Goal") o.goals++;
    }
  }
  const defs = {};
  for (const r of d.faced) {
    if (r[F.firstAtt] !== 0) continue;
    const o = (defs[clean(r[F.first])] ||= { player: short(r[F.first]), first: 0, keeper: 0 });
    o.first++;
    if (r[F.firstType] === "Goal Keeper") o.keeper++;
  }
  const top = (o, k) => Object.values(o).sort((a, b) => b[k] - a[k]).slice(0, 6);
  renderTable($("takers-table"), [
    { key: "player", label: t("colPlayer") }, { key: "corners", label: t("colCorners") },
    { key: "shots", label: t("colShots") }, { key: "goals", label: t("colGoals") },
  ], top(takers, "corners"));
  renderTable($("targets-table"), [
    { key: "player", label: t("colPlayer") }, { key: "first", label: t("colFirst") },
    { key: "shots", label: t("colShots") }, { key: "xg", label: "xG", fmt: (v) => num(v, 2) },
    { key: "goals", label: t("colGoals") },
  ], Object.values(targets).sort((a, b) => b.first + b.shots - (a.first + a.shots)).slice(0, 6));
  renderTable($("defenders-table"), [
    { key: "player", label: t("colPlayer") }, { key: "first", label: t("colFirstWon") },
  ], top(defs, "first"));
}

// ---------- corner list ----------
function currentList() {
  const all = detail[ui.side];
  return all.map((r, i) => [r, i]).filter(([r]) => ui.outcome === "all" || r[F.out] === ui.outcome);
}

function drawList(reset) {
  if (reset) {
    ui.outcome = "all";
    ui.index = pickDefault(detail[ui.side]);
  }
  document.querySelectorAll("#list-side button").forEach((btn) => {
    const side = btn.dataset.side;
    btn.textContent = t(side === "taken" ? "listTaken" : "listFaced", { n: detail[side].length });
    btn.setAttribute("aria-pressed", String(side === ui.side));
    btn.onclick = () => {
      ui.side = side;
      ui.outcome = "all";
      ui.index = pickDefault(detail[side]);
      drawList(false);
    };
  });
  const all = detail[ui.side];
  const chipsBox = $("outcome-chips");
  chipsBox.replaceChildren();
  for (const o of ["all", ...OUTCOMES]) {
    const k = o === "all" ? all.length : all.filter((r) => r[F.out] === o).length;
    if (!k) continue;
    const bt = el("button", { type: "button", class: "chip", "aria-pressed": String(ui.outcome === o) }, `${o === "all" ? t("allOutcomes") : tt("outcomes", o)} ${k}`);
    bt.onclick = () => {
      ui.outcome = o;
      const l = currentList();
      if (l.length) ui.index = l[0][1];
      drawList(false);
    };
    chipsBox.appendChild(bt);
  }
  const ol = $("corner-list");
  ol.replaceChildren();
  for (const [r, i] of currentList()) {
    const li = el("li", { class: i === ui.index ? "sel" : "" });
    const who = el("div", { class: "who" });
    who.append(document.createTextNode(`vs ${teamName("x|" + r[F.opp])}`), el("span", {}, `${short(r[F.taker])} → ${r[F.first] ? short(r[F.first]) : tt("zonesTitle", r[F.zone])}`));
    li.append(el("span", { class: "min" }, `${r[F.min]}'`), who, el("span", { class: "badge " + r[F.out] }, tt("outcomes", r[F.out])));
    li.onclick = () => {
      ui.index = i;
      drawList(false);
    };
    ol.appendChild(li);
  }
  const selLi = ol.querySelector(".sel");
  if (selLi) ol.scrollTop = Math.max(0, selLi.offsetTop - ol.offsetTop - 60); // scroll the list, not the page
  playReplay();
}

// Open on the most telling corner: a goal with a 360 frame, else a shot with one.
function pickDefault(list) {
  const has = (r) => r[F.players].length > 0;
  for (const test of [(r) => r[F.out] === "goal" && has(r), (r) => r[F.out] === "shot" && has(r), (r) => r[F.out] === "goal", has]) {
    const i = list.findIndex(test);
    if (i >= 0) return i;
  }
  return 0;
}

function stepCorner(dir) {
  const l = currentList();
  if (!l.length) return;
  const pos = Math.max(0, l.findIndex(([, i]) => i === ui.index));
  ui.index = l[(pos + dir + l.length) % l.length][1];
  drawList(false);
}

// ---------- replay ----------
function caption(r) {
  const b = (v) => `<b>${v}</b>`;
  const parts = [];
  const tech = r[F.tech] === "Short" ? t("capShort", { p: b(short(r[F.taker])) }) : t("capDelivery", { tech: tt("techWord", r[F.tech]), p: b(short(r[F.taker])), zone: tt("zones", r[F.zone]) });
  parts.push(`${r[F.min]}' · vs ${teamName("x|" + r[F.opp])}. ${tech}`);
  if (r[F.first]) {
    const p = b(short(r[F.first]));
    const ft = r[F.firstType];
    let s;
    if (r[F.firstAtt] === 1) s = t("capFirstAtt", { p });
    else if (ft === "Goal Keeper") s = t("capKeeper", { p });
    else if (ft === "Clearance") s = t("capCleared", { p });
    else if (ft === "Foul Committed") s = t("capFoul", { p });
    else s = t("capFirstDef", { p });
    parts.push(s);
  }
  for (const sh of r[F.shots]) parts.push(t("capShot", { p: b(short(sh[3])), body: tt("body", sh[4]) || "", xg: num(sh[2], 2), res: b(outcomeText(sh[5])) }));
  if (!r[F.shots].length && r[F.out] === "out") parts.push(t("capOut"));
  return (parts.join(". ") + ".").replace(/\.\./g, ".").replace(/\s{2,}/g, " ");
}


// FM-style replay. Positions at the kick come from the 360 frame. Afterwards only the
// players involved move: the one nearest the first-contact point runs to it, the one
// nearest the shot location runs there, and the keeper reacts to the shot. Everyone else
// stays where the frame put them, because their later movement is not in the data.
const KIT = { att: "#d8343a", def: "#2563c9", gk: "#f4c430", grass1: "#2f7a3a", grass2: "#2a7034", line: "rgba(255,255,255,.85)" };

function fmPitch(container, vb) {
  const svg = svgEl("svg", { viewBox: vb.join(" "), role: "img", class: "fm" });
  const defs = svgEl("defs", {}, svg);
  const pat = svgEl("pattern", { id: "grass", width: 12, height: 12, patternUnits: "userSpaceOnUse" }, defs);
  svgEl("rect", { width: 12, height: 6, fill: KIT.grass1 }, pat);
  svgEl("rect", { y: 6, width: 12, height: 6, fill: KIT.grass2 }, pat);
  svgEl("rect", { x: vb[0] - 1, y: vb[1] - 1, width: vb[2] + 2, height: vb[3] + 2, fill: "url(#grass)" }, svg);
  const g = svgEl("g", { fill: "none", stroke: KIT.line, "stroke-width": 0.3 }, svg);
  svgEl("line", { x1: 0, y1: 0, x2: 80, y2: 0 }, g);
  svgEl("line", { x1: 0, y1: 0, x2: 0, y2: 60 }, g);
  svgEl("line", { x1: 80, y1: 0, x2: 80, y2: 60 }, g);
  svgEl("rect", { x: 18, y: 0, width: 44, height: 18 }, g);
  svgEl("rect", { x: 30, y: 0, width: 20, height: 6 }, g);
  svgEl("path", { d: "M 32 18 A 10 10 0 0 0 48 18" }, g);
  svgEl("path", { d: "M 0 1 A 1 1 0 0 0 1 0" }, g);
  svgEl("circle", { cx: 40, cy: 12, r: 0.3, fill: KIT.line, stroke: "none" }, g);
  // goal with net
  const net = svgEl("g", { id: "net" }, svg);
  svgEl("rect", { x: 36, y: -2.2, width: 8, height: 2.2, fill: "rgba(255,255,255,.18)", stroke: KIT.line, "stroke-width": 0.3 }, net);
  for (let i = 37; i < 44; i++) svgEl("line", { x1: i, y1: -2.2, x2: i, y2: 0, stroke: "rgba(255,255,255,.35)", "stroke-width": 0.08 }, net);
  container.replaceChildren(svg);
  return svg;
}

function disc(parent, u, v, color, label) {
  const g = svgEl("g", { transform: `translate(${u} ${v})` }, parent);
  svgEl("circle", { r: 1.35, fill: color, stroke: "#fff", "stroke-width": 0.32 }, g);
  if (label) {
    const tx = svgEl("text", { y: -2, "text-anchor": "middle", fill: "#fff", style: "font-size:2.1px;font-weight:700;paint-order:stroke;stroke:rgba(0,0,0,.55);stroke-width:.5px" }, g);
    tx.textContent = label;
  }
  return g;
}
const moveTo = (g, u, v) => g.setAttribute("transform", `translate(${u} ${v})`);
const lerp = (a, b, f) => a + (b - a) * f;
const ease = (f) => (f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2);

function legend() {
  const leg = $("rp-legend");
  leg.replaceChildren();
  const atk = ui.side === "taken" ? teamName(teamKey) : t("opponent");
  const def = ui.side === "taken" ? t("opponent") : teamName(teamKey);
  for (const [col, label] of [[KIT.att, `${t("legAttack")}: ${atk}`], [KIT.def, `${t("legDefend")}: ${def}`], [KIT.gk, tt("roles", "gk")]]) {
    const s = el("span");
    const sw = el("i", { class: "sw" });
    sw.style.background = col;
    sw.style.borderRadius = "50%";
    s.append(sw, document.createTextNode(label));
    leg.appendChild(s);
  }
  leg.appendChild(el("span", { class: "note" }, t("legMarking")));
}

function nearest(list, u, v, skip) {
  let best = -1, bd = Infinity;
  list.forEach((p, i) => {
    if (skip && skip.has(i)) return;
    const d = Math.hypot(p.u - u, p.v - v);
    if (d < bd) { bd = d; best = i; }
  });
  return bd < 14 ? best : -1;
}

function playReplay() {
  if (anim) cancelAnimationFrame(anim);
  const list = currentList();
  const r = detail[ui.side][ui.index];
  const pos = list.findIndex(([, i]) => i === ui.index);
  $("rp-count").textContent = list.length ? `${pos + 1} / ${list.length}` : "";
  if (!r) return;
  $("rp-caption").innerHTML = "";
  legend();

  const toUV = (x, y) => P(x, y);
  const players = r[F.players].filter((p) => p[2] !== "t").map(([x, y, role]) => {
    const [u, v] = toUV(x, y);
    return { u, v, role };
  }).filter((p) => p.v < DEPTH + 6);
  const end = r[F.ex] !== null ? toUV(r[F.ex], r[F.ey]) : [20, 10];
  const contact = r[F.fx] !== null ? toUV(r[F.fx], r[F.fy]) : end;
  const shots = r[F.shots].map((s) => ({ s, at: toUV(s[0], s[1]) }));

  // viewport around the action
  const pts = [...players.map((p) => [p.u, p.v]), end, contact, ...shots.map((x) => x.at), [18, 0], [62, 18]];
  const us = pts.map((p) => p[0]).filter((u) => u > -5 && u < 85);
  const vs = pts.map((p) => p[1]).filter((v) => v > -5 && v < DEPTH + 4);
  let u0 = Math.max(-3, Math.min(...us) - 5);
  const u1 = Math.min(83, Math.max(...us) + 5);
  const h = Math.min(DEPTH + 6, Math.max(...vs) + 8);
  const w = Math.min(86, Math.max(u1 - u0, h * 1.6));
  u0 = Math.max(-3, Math.min((u0 + u1) / 2 - w / 2, 83 - w));
  const svg = fmPitch($("replay"), [u0, -4, w, h]);

  // marking lines (man-markers to the attacker they are on)
  const atts = players.filter((p) => p.role === "a");
  const lines = svgEl("g", { opacity: 0.55 }, svg);
  for (const p of players.filter((q) => q.role === "m")) {
    const a = atts.reduce((best, q) => (!best || Math.hypot(q.u - p.u, q.v - p.v) < Math.hypot(best.u - p.u, best.v - p.v) ? q : best), null);
    if (a) svgEl("line", { x1: p.u, y1: p.v, x2: a.u, y2: a.v, stroke: "#fff", "stroke-width": 0.18, "stroke-dasharray": "0.5 0.4" }, lines);
  }

  // who moves: first-contact player and shooter (nearest of the right side), keeper
  const firstAtt = r[F.firstAtt] === 1;
  const firstIsGk = r[F.firstType] === "Goal Keeper";
  const pool = (cond) => players.map((p, i) => ({ ...p, i })).filter(cond);
  const used = new Set();
  let runner = -1;
  if (r[F.first]) {
    const cand = firstIsGk ? pool((p) => p.role === "g") : pool((p) => (firstAtt ? p.role === "a" : p.role !== "a" && p.role !== "g"));
    const k = nearest(cand, contact[0], contact[1]);
    if (k >= 0) { runner = cand[k].i; used.add(runner); }
  }
  const shooters = shots.map(({ s, at }) => {
    if (runner >= 0 && clean(s[3]) === clean(r[F.first])) return runner;
    const cand = pool((p) => p.role === "a" && !used.has(p.i));
    const k = nearest(cand, at[0], at[1]);
    if (k >= 0) { used.add(cand[k].i); return cand[k].i; }
    return -1;
  });
  const gkIdx = players.findIndex((p) => p.role === "g");

  const color = (role) => (role === "a" ? KIT.att : role === "g" ? KIT.gk : KIT.def);
  const discs = players.map((p, i) => {
    let label = "";
    if (i === runner) label = short(r[F.first]).split(" ").slice(-1)[0];
    shooters.forEach((si, k) => { if (si === i && i !== runner) label = short(shots[k].s[3]).split(" ").slice(-1)[0]; });
    return disc(svg, p.u, p.v, color(p.role), label);
  });
  const shadow = svgEl("ellipse", { rx: 0.7, ry: 0.35, fill: "rgba(0,0,0,.35)", cx: 0.6, cy: 0.6 }, svg);
  const ball = svgEl("circle", { r: 0.7, fill: "#fff", stroke: "#111", "stroke-width": 0.18, cx: 0.6, cy: 0.6 }, svg);
  const fx = svgEl("g", {}, svg);
  const setBall = (u, v, hgt) => {
    shadow.setAttribute("cx", u + hgt * 0.5); shadow.setAttribute("cy", v + hgt * 0.5);
    ball.setAttribute("cx", u); ball.setAttribute("cy", v - hgt); ball.setAttribute("r", 0.7 + hgt * 0.06);
  };

  // ball flight from the flag, curved by technique, lofted unless short
  const start = [0.6, 0.6];
  const bend = r[F.tech] === "Inswinging" ? -1 : r[F.tech] === "Outswinging" ? 1 : 0;
  const dx = contact[0] - start[0], dy = contact[1] - start[1];
  const len = Math.hypot(dx, dy) || 1;
  const ctrl = [(start[0] + contact[0]) / 2 - (dy / len) * 6 * bend, (start[1] + contact[1]) / 2 + (dx / len) * 6 * bend];
  const lofted = r[F.tech] !== "Short";
  const bez = (f) => [0, 1].map((k) => (1 - f) ** 2 * start[k] + 2 * (1 - f) * f * ctrl[k] + f ** 2 * contact[k]);

  const steps = [];
  const FLIGHT = lofted ? 1300 : 800;
  steps.push({ at: 300, dur: FLIGHT, tick: (f) => {
    const [u, v] = bez(f);
    setBall(u, v, lofted ? Math.sin(Math.PI * f) * 3.2 : 0);
    if (runner >= 0) {
      const p = players[runner];
      const g = ease(Math.min(1, Math.max(0, (f - 0.25) / 0.75)));
      moveTo(discs[runner], lerp(p.u, contact[0], g), lerp(p.v, contact[1] + 0.4, g));
    }
  } });
  let tcur = 300 + FLIGHT;
  if (r[F.first]) {
    steps.push({ at: tcur, run: () => {
      const ring = svgEl("circle", { cx: contact[0], cy: contact[1], r: 1.6, fill: "none", stroke: firstAtt ? KIT.att : "#fff", "stroke-width": 0.35 }, fx);
      ring.animate?.([{ r: 1.6, opacity: 1 }, { r: 3.6, opacity: 0 }], { duration: 700 });
    } });
    tcur += 300;
  }
  let from = contact;
  shots.forEach(({ s, at }, k) => {
    const si = shooters[k];
    const goal = s[5] === "Goal";
    const saved = /Saved/.test(s[5]);
    const target = [40 + Math.max(-3.4, Math.min(3.4, (at[0] - 40) * 0.3)), goal ? -1.4 : saved ? 0.6 : -0.2];
    const offTarget = !goal && !saved && s[5] !== "Blocked";
    if (offTarget) target[0] = at[0] < 40 ? 33 : 47;
    const f0 = from;
    if (Math.hypot(at[0] - f0[0], at[1] - f0[1]) > 1) {
      steps.push({ at: tcur, dur: 500, tick: (f) => {
        setBall(lerp(f0[0], at[0], f), lerp(f0[1], at[1], f), 0);
        if (si >= 0 && si !== runner) moveTo(discs[si], lerp(players[si].u, at[0], ease(f)), lerp(players[si].v, at[1] + 0.4, ease(f)));
      } });
      tcur += 500;
    }
    steps.push({ at: tcur, dur: 450, tick: (f) => {
      setBall(lerp(at[0], target[0], f), lerp(at[1], target[1], f), s[4] === "Head" ? 0.6 * (1 - f) : 0);
      if (gkIdx >= 0) {
        const g = players[gkIdx];
        const reach = goal ? 0.55 : saved ? 1 : 0.4;
        moveTo(discs[gkIdx], lerp(g.u, target[0], ease(f) * reach), lerp(g.v, Math.max(0.6, target[1]), ease(f) * reach));
      }
    } });
    tcur += 450;
    steps.push({ at: tcur, run: () => {
      if (goal) {
        const net = svg.querySelector("#net rect");
        net.animate?.([{ fill: "rgba(255,255,255,.18)" }, { fill: "rgba(255,255,255,.7)" }, { fill: "rgba(255,255,255,.18)" }], { duration: 900 });
        const tx = svgEl("text", { x: u0 + w / 2, y: Math.min(h - 8, 24), "text-anchor": "middle", fill: "#fff", style: "font-size:3.6px;font-weight:800;paint-order:stroke;stroke:rgba(0,0,0,.5);stroke-width:.5px" }, fx);
        tx.textContent = `${t("goalBanner")} · xG ${num(s[2], 2)}`;
        return;
      }
      const tag = svgEl("text", { x: at[0], y: Math.min(at[1] + 4.2, h - 5), "text-anchor": "middle", fill: "#fff", style: "font-size:2.2px;font-weight:700;paint-order:stroke;stroke:rgba(0,0,0,.6);stroke-width:.45px" }, fx);
      tag.textContent = `xG ${num(s[2], 2)} · ${outcomeText(s[5])}`;
    } });
    tcur += 700;
    from = target;
  });
  steps.push({ at: tcur, run: () => {
    $("rp-caption").innerHTML = caption(r) + (r[F.players].length ? ` <span class="note">${t("inferNote")}</span>` : ` <span class="note">${t("noFrame")}</span>`);
  } });

  const t0 = performance.now();
  const done = new Set();
  const frame = (now) => {
    const el_ = now - t0;
    let pending = false;
    steps.forEach((st, i) => {
      if (st.tick) {
        if (el_ >= st.at) st.tick(Math.min(1, (el_ - st.at) / st.dur));
        if (el_ < st.at + st.dur) pending = true;
      } else if (!done.has(i)) {
        if (el_ >= st.at) { st.run(); done.add(i); } else pending = true;
      }
    });
    if (pending) anim = requestAnimationFrame(frame);
  };
  anim = requestAnimationFrame(frame);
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
  const W = 520, rowH = 30, L = 120, R = 130, T = 6;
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
    svgEl("text", { x: sx(hi) + 6, y: y + 4 }, svg).textContent = `${num(r.xg_per_corner, 3)} xG · ${t("nCorners", { n: num(r.corners) })}`;
    hoverable(b, (e) => showTip(e, `${num(r.xg_per_corner, 3)} xG`, tt("zonesTitle", r.zone), t("nCorners", { n: num(r.corners) }), `${pct(r.shot_rate)} → ${t("kShot").toLowerCase()}`));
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
      hoverable(r, (e) => showTip(e, `${num(rows[z].xg_per_corner, 3)} xG`, tt("zonesTitle", z), t("nCorners", { n: num(rows[z].corners) })));
    }
    const [u, v] = P(...ZONE_LABEL[z]);
    const lab = svgEl("text", { x: u, y: v + 0.8, "text-anchor": "middle", style: "fill:#fff;font-size:2.3px;font-weight:700;paint-order:stroke;stroke:rgba(0,0,0,.55);stroke-width:.45px;pointer-events:none" }, g);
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
  if (DATA && $("my-select").options.length) {
    $("my-select").options[0].textContent = t("noTeam");
  }
  if (tab === "team") drawTeam();
  if (tab === "works") drawWorks();
  if (tab === "method") drawMethod();
}

lang = detectLang();
applyStatic();
fetch("data.json?v=3")
  .then((r) => r.json())
  .then((data) => {
    DATA = data;
    initTeam();
    $("rp-play").addEventListener("click", (e) => { e.stopPropagation(); playReplay(); });
    $("rp-prev").addEventListener("click", (e) => { e.stopPropagation(); stepCorner(-1); });
    $("rp-next").addEventListener("click", (e) => { e.stopPropagation(); stepCorner(1); });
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
