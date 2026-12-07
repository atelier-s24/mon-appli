"use strict";
// Mes comptes : tes activités, ce qu'elles rapportent et ce qu'elles coûtent.
// Règles de sécurité :
// - aucune donnée ne quitte l'appareil (pas de serveur, pas de statistiques, pas de code externe) ;
// - le texte saisi n'est jamais injecté en HTML (on crée les éléments un par un, jamais innerHTML) ;
// - tout ce qui est chargé (stockage ou import) est revérifié champ par champ.

const VERSION = "2.0";
const KEY = "monAppli.data";
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_CENTS = 10000000000; // 100 millions d'euros
const TYPE_KEYS = ["rev", "dep", "inv"];
const TYPE_LABEL = { rev: "Revenu", dep: "Dépense", inv: "Investissement" };
const COLORS = ["#2F8F6A", "#3D63B8", "#C9922A", "#C2543F", "#7A5BB5", "#1E8C96", "#9A6B4A", "#6B7A80"];
const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const MONTHS_LONG = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- Petits outils ----------
const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const money = (c) => euro.format(c / 100);
const signed = (c) => (c > 0 ? "+" : c < 0 ? "−" : "") + euro.format(Math.abs(c) / 100);
const tone = (c) => (c > 0 ? "gain" : c < 0 ? "loss" : "");
const arrowOf = (c) => (c > 0 ? "▲ " : c < 0 ? "▼ " : "");
const pad = (n) => String(n).padStart(2, "0");
const capFirst = (t) => t.charAt(0).toUpperCase() + t.slice(1);
function isoOf(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function todayISO() { return isoOf(new Date()); }
function dateOf(iso) { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); }
function niceDate(iso) { const [y, m, d] = iso.split("-").map(Number); return d + " " + MONTHS[m - 1] + (y !== new Date().getFullYear() ? " " + y : ""); }
function longDate(iso) { const [y, m, d] = iso.split("-").map(Number); return d + " " + MONTHS_LONG[m - 1] + " " + y; }
function uid() {
  try { return crypto.randomUUID(); }
  catch (e) { return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12); }
}
function parseAmount(txt) {
  const t = String(txt).replace(/\s/g, "").replace("€", "").replace(",", ".");
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  const c = Math.round(parseFloat(t) * 100);
  return c > 0 && c <= MAX_CENTS ? c : null;
}
const amountText = (c) => (c / 100).toFixed(2).replace(".", ",");

// Création d'éléments sans jamais passer par du HTML brut.
const PROPS = ["value", "checked", "disabled", "selected", "type", "name"];
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (PROPS.includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const SVGNS = "http://www.w3.org/2000/svg";
function s(tag, attrs, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  for (const kid of kids.flat()) if (kid != null) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}
function colorDot(color, cls) {
  const d = h("span", { class: cls || "dot", "aria-hidden": "true" });
  d.style.background = color;
  return d;
}

// ---------- Données ----------
const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isColor = (v) => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const okId = (v) => typeof v === "string" && v.length > 0 && v.length <= 60;
const okCents = (v) => { const c = Math.round(Number(v)); return Number.isFinite(c) && c > 0 && c <= MAX_CENTS ? c : null; };

function clean(obj) {
  const d = { v: 3, sections: [], ops: [], goals: [], notes: "", lastExport: null };
  if (!obj || typeof obj !== "object") return d;
  d.notes = str(obj.notes, 20000);
  if (isDate(obj.lastExport)) d.lastExport = obj.lastExport;
  const ids = new Set();
  if (Array.isArray(obj.sections)) {
    for (const x of obj.sections.slice(0, 200)) {
      if (!x || typeof x !== "object" || !okId(x.id) || ids.has(x.id)) continue;
      const name = str(x.name, 40).trim();
      if (!name) continue;
      ids.add(x.id);
      d.sections.push({ id: x.id, name, color: isColor(x.color) ? x.color : COLORS[0], notes: str(x.notes, 20000), pinned: x.pinned === true });
    }
  }
  if (Array.isArray(obj.ops)) {
    const opIds = new Set();
    for (const o of obj.ops.slice(0, 50000)) {
      if (!o || typeof o !== "object" || !ids.has(o.sectionId) || !TYPE_KEYS.includes(o.type) || !isDate(o.date)) continue;
      const c = okCents(o.cents);
      if (c === null) continue;
      const id = okId(o.id) && !opIds.has(o.id) ? o.id : uid();
      opIds.add(id);
      d.ops.push({ id, sectionId: o.sectionId, type: o.type, cents: c, date: o.date, label: str(o.label, 80).trim() });
    }
  }
  if (Array.isArray(obj.goals)) {
    const gIds = new Set();
    for (const g of obj.goals.slice(0, 100)) {
      if (!g || typeof g !== "object" || !okId(g.id) || gIds.has(g.id)) continue;
      const name = str(g.name, 40).trim();
      const target = okCents(g.target);
      if (!name || target === null || !isDate(g.deadline)) continue;
      gIds.add(g.id);
      const contribs = [];
      if (Array.isArray(g.contribs)) {
        for (const c of g.contribs.slice(0, 2000)) {
          if (!c || typeof c !== "object" || !isDate(c.date)) continue;
          const cents = okCents(c.cents);
          if (cents !== null) contribs.push({ id: okId(c.id) ? c.id : uid(), date: c.date, cents });
        }
      }
      d.goals.push({ id: g.id, name, target, deadline: g.deadline, created: isDate(g.created) ? g.created : todayISO(),
        color: isColor(g.color) ? g.color : COLORS[1], contribs });
    }
  }
  return d;
}
function load() {
  try { return clean(JSON.parse(localStorage.getItem(KEY))); }
  catch (e) { return clean(null); }
}
let saveOk = true;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); saveOk = true; }
  catch (e) { saveOk = false; }
  return saveOk;
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

let data = load();

// ---------- Calculs ----------
function totals(ops) {
  const t = { rev: 0, dep: 0, inv: 0 };
  for (const o of ops) t[o.type] += o.cents;
  t.net = t.rev - t.dep - t.inv;
  return t;
}
const netOf = (o) => (o.type === "rev" ? o.cents : -o.cents);
const opsOf = (id) => data.ops.filter((o) => o.sectionId === id);
const sectionById = (id) => data.sections.find((x) => x.id === id);
const goalById = (id) => data.goals.find((x) => x.id === id);
const between = (ops, from, to) => ops.filter((o) => o.date >= from && o.date <= to);
const savedOf = (g) => g.contribs.reduce((a, c) => a + c.cents, 0);

// ---------- Période affichée ----------
// Échelle (jour, semaine, mois, année, tout) + flèches pour remonter dans le temps.
let gran = "month";
let offset = 0; // 0 = période en cours, -1 = la précédente, etc.
const GRANS = [["day", "Jour"], ["week", "Semaine"], ["month", "Mois"], ["year", "Année"], ["all", "Tout"]];
function bounds(g, off) {
  const t = new Date(), y = t.getFullYear(), m = t.getMonth(), d = t.getDate();
  if (g === "day") { const x = new Date(y, m, d + off); return { start: x, end: x }; }
  if (g === "week") {
    const st = new Date(y, m, d - ((t.getDay() + 6) % 7) + 7 * off);
    return { start: st, end: new Date(st.getFullYear(), st.getMonth(), st.getDate() + 6) };
  }
  if (g === "month") return { start: new Date(y, m + off, 1), end: new Date(y, m + off + 1, 0) };
  if (g === "year") return { start: new Date(y + off, 0, 1), end: new Date(y + off, 11, 31) };
  return null;
}
function range() { const b = bounds(gran, offset); return b ? { from: isoOf(b.start), to: isoOf(b.end) } : null; }
function inPeriod(o) { const r = range(); return !r || (o.date >= r.from && o.date <= r.to); }
// Même moment de la période d'avant (le 7 du mois dernier si on est le 7), pour une comparaison juste.
function prevSameRange() {
  if (gran === "all") return null;
  const b = bounds(gran, offset - 1);
  let to = b.end;
  if (offset === 0) {
    const cur = bounds(gran, 0);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const elapsed = Math.round((today - cur.start) / 86400000);
    const cut = new Date(b.start.getFullYear(), b.start.getMonth(), b.start.getDate() + elapsed);
    if (cut < to) to = cut;
  }
  const labels = offset === 0
    ? { day: "hier", week: "la semaine dernière au même jour", month: "le mois dernier à la même date", year: "l'an dernier à la même date" }
    : { day: "la veille", week: "la semaine d'avant", month: "le mois d'avant", year: "l'année d'avant" };
  return { from: isoOf(b.start), to: isoOf(to), label: labels[gran] };
}
// La période d'avant en entier, affichée en gris sous le chiffre principal.
function prevFullRange() {
  if (gran === "all") return null;
  const b = bounds(gran, offset - 1);
  return { from: isoOf(b.start), to: isoOf(b.end), name: bucketName(gran, b.start, offset - 1) };
}
function dayName(d) { return DAYS[d.getDay()] + " " + d.getDate() + " " + MONTHS_LONG[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : ""); }
function weekName(d) { return d.getDate() + " " + MONTHS[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : ""); }
function bucketName(g, start, off) {
  if (g === "day") return off === 0 ? "Aujourd'hui" : off === -1 ? "Hier" : capFirst(dayName(start));
  if (g === "week") return off === 0 ? "Cette semaine" : off === -1 ? "Semaine dernière" : "Semaine du " + weekName(start);
  if (g === "month") return capFirst(MONTHS_LONG[start.getMonth()]) + " " + start.getFullYear();
  return String(start.getFullYear());
}
function periodTitle() { return gran === "all" ? "Depuis le début" : bucketName(gran, bounds(gran, offset).start, offset); }
function periodText() {
  const b = bounds(gran, offset);
  if (gran === "all") return "depuis le début";
  if (gran === "day") return offset === 0 ? "aujourd'hui" : offset === -1 ? "hier" : "le " + dayName(b.start);
  if (gran === "week") return offset === 0 ? "cette semaine" : offset === -1 ? "la semaine dernière" : "la semaine du " + weekName(b.start);
  if (gran === "month") return "en " + MONTHS_LONG[b.start.getMonth()] + " " + b.start.getFullYear();
  return "en " + b.start.getFullYear();
}
function periodControl() {
  const tabs = h("div", { class: "tabs", role: "tablist", "aria-label": "Échelle de temps" },
    GRANS.map(([k, label]) => h("button", { type: "button", role: "tab", "aria-selected": String(gran === k), text: label,
      onclick: () => { gran = k; offset = 0; render("fade"); } })));
  const nav = gran === "all" ? null : h("div", { class: "pnav" },
    h("button", { type: "button", class: "round", "aria-label": "Période précédente", text: "‹", onclick: () => { offset--; render("right"); } }),
    h("button", { type: "button", class: "pnav-label", "aria-live": "polite", text: periodTitle(),
      title: offset < 0 ? "Revenir à la période en cours" : null, onclick: () => { if (offset < 0) { offset = 0; render("fade"); } } }),
    h("button", { type: "button", class: "round", "aria-label": "Période suivante", text: "›", disabled: offset >= 0, onclick: () => { offset++; render("left"); } }));
  return h("div", { class: "period" }, tabs, nav);
}

// ---------- Chiffres principaux ----------
// Flèche verte quand c'est une bonne nouvelle, rouge quand c'en est une mauvaise.
function deltaChip(cur, prev, upIsGood, label, short) {
  if (prev === null || (cur === 0 && prev === 0)) return null;
  const vs = short ? "" : " vs " + label;
  if (cur === prev) return h("span", { class: "delta flat", text: "= " + (short ? "stable" : "comme " + label) });
  const up = cur > prev;
  const good = upIsGood === null ? null : up === upIsGood;
  const pct = prev === 0 ? null : Math.round(((cur - prev) / Math.abs(prev)) * 100);
  const amount = pct === null || Math.abs(pct) > 999 ? signed(cur - prev) : (pct > 0 ? "+" : "−") + Math.abs(pct) + " %";
  return h("span", { class: "delta num " + (good === null ? "flat" : good ? "gain" : "loss"), title: `Avant : ${money(prev)}` },
    h("span", { "aria-hidden": "true", text: up ? "▲" : "▼" }), amount + vs);
}
let lastHero = 0;
function countUp(el, target) {
  const from = lastHero;
  lastHero = target;
  if (REDUCED || from === target) { el.textContent = signed(target); return; }
  const t0 = performance.now(), dur = 550;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.textContent = signed(Math.round(from + (target - from) * e));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function heroBlock(scopeOps) {
  const t = totals(scopeOps.filter(inPeriod));
  const r = prevSameRange();
  const p = r ? totals(between(scopeOps, r.from, r.to)) : null;
  const full = prevFullRange();
  const pf = full ? totals(between(scopeOps, full.from, full.to)) : null;
  const value = h("span", { class: "num-val", text: signed(lastHero) });
  countUp(value, t.net);
  return [
    h("div", { class: "hero" },
      h("p", { class: "what", text: (t.net >= 0 ? "Bénéfice " : "Perte ") + periodText() }),
      h("p", { class: "big num " + tone(t.net), "aria-label": signed(t.net) },
        t.net ? h("span", { class: "arrow", "aria-hidden": "true", text: t.net > 0 ? "▲" : "▼" }) : null, value),
      h("div", { class: "hero-sub" },
        pf ? h("span", { class: "prev num", text: `${full.name} : ${signed(pf.net)}` }) : null,
        p ? deltaChip(t.net, p.net, true, r.label) : null)),
    h("div", { class: "tiles" },
      tile("rev", "Revenus", t.rev, p && p.rev, true),
      tile("dep", "Dépenses", t.dep, p && p.dep, false),
      tile("inv", "Investi", t.inv, p && p.inv, null)),
  ];
}
function tile(type, label, cents, prev, upIsGood) {
  return h("div", { class: "tile" },
    h("div", { class: "lab" }, h("span", { class: "swatch sw-" + type, "aria-hidden": "true" }), label),
    h("div", { class: "val num", text: money(cents) }),
    prev === null || prev === undefined ? null : deltaChip(cents, prev, upIsGood, "", true));
}

// ---------- Courbe ----------
// Le graphique suit l'échelle choisie : bénéfice par jour, par semaine, par mois ou par année.
const N_BUCKETS = { day: 14, week: 12, month: 12, year: 5 };
function buckets() {
  if (gran === "all") {
    const first = data.ops.reduce((m, o) => (o.date < m ? o.date : m), todayISO());
    const y0 = Math.min(Number(first.slice(0, 4)), new Date().getFullYear() - 1), y1 = new Date().getFullYear();
    const out = [];
    for (let y = Math.max(y0, y1 - 9); y <= y1; y++) out.push({ from: y + "-01-01", to: y + "-12-31", short: String(y), long: String(y), cur: y === y1 });
    return out;
  }
  const n = N_BUCKETS[gran], out = [];
  for (let i = n - 1; i >= 0; i--) {
    const off = offset - i, b = bounds(gran, off);
    const short = gran === "day" ? String(b.start.getDate()) : gran === "week" ? b.start.getDate() + "/" + (b.start.getMonth() + 1)
      : gran === "month" ? MONTHS[b.start.getMonth()].replace(".", "") : String(b.start.getFullYear());
    out.push({ from: isoOf(b.start), to: isoOf(b.end), short, long: bucketName(gran, b.start, off), cur: i === 0 });
  }
  return out;
}
const CHART_TITLE = { day: "Bénéfice par jour", week: "Bénéfice par semaine", month: "Bénéfice par mois", year: "Bénéfice par année", all: "Bénéfice par année" };

// Courbe lissée qui ne dépasse jamais les points (interpolation monotone).
function smoothPath(pts) {
  const n = pts.length;
  if (n === 0) return "";
  if (n === 1) return `M${pts[0][0]},${pts[0][1]}`;
  const dx = [], dy = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; dy[i] = pts[i + 1][1] - pts[i][1]; m[i] = dy[i] / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], q = a * a + b * b;
    if (q > 9) { const k = 3 / Math.sqrt(q); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h3 = dx[i] / 3;
    d += `C${(pts[i][0] + h3).toFixed(1)},${(pts[i][1] + t[i] * h3).toFixed(1)} ${(pts[i + 1][0] - h3).toFixed(1)},${(pts[i + 1][1] - t[i + 1] * h3).toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
  }
  return d;
}
// scopeOps : opérations concernées ; parts : activités à dessiner chacune dans sa couleur (tableau de bord).
function lineChart(scopeOps, parts) {
  const bk = buckets();
  const total = bk.map((b) => between(scopeOps, b.from, b.to).reduce((a, o) => a + netOf(o), 0));
  const lines = (parts || []).map((sec) => ({ sec, values: bk.map((b) => between(scopeOps, b.from, b.to).filter((o) => o.sectionId === sec.id).reduce((a, o) => a + netOf(o), 0)) }));
  const all = total.concat(...lines.map((l) => l.values));
  let max = Math.max(0, ...all), min = Math.min(0, ...all);
  if (max === min) max = min + 100;
  const W = 340, top = 12, base = 132, H = 158, L = 8, R = 8;
  const x = (i) => (bk.length === 1 ? W / 2 : L + (i * (W - L - R)) / (bk.length - 1));
  const y = (v) => top + ((max - v) / (max - min)) * (base - top);
  const zeroY = y(0);
  const id = "c" + Math.random().toString(36).slice(2, 8);
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": CHART_TITLE[gran] + " : " + bk.map((b, i) => `${b.long} ${signed(total[i])}`).join(", ") });
  svg.append(s("defs", null,
    s("clipPath", { id: id + "up" }, s("rect", { x: 0, y: 0, width: W, height: Math.max(0, zeroY) })),
    s("clipPath", { id: id + "dn" }, s("rect", { x: 0, y: zeroY, width: W, height: Math.max(0, H - zeroY) }))));
  for (const gv of [max, (max + min) / 2, min]) if (Math.abs(y(gv) - zeroY) > 8) svg.append(s("line", { class: "grid", x1: 0, x2: W, y1: y(gv), y2: y(gv) }));
  const guide = s("line", { class: "guide", x1: -10, x2: -10, y1: top - 6, y2: base });
  svg.append(guide);
  // Courbes des activités (fines, dans leur couleur)
  for (const l of lines) {
    svg.append(s("path", { class: "part", d: smoothPath(l.values.map((v, i) => [x(i), y(v)])), stroke: l.sec.color }));
  }
  // Courbe du total : verte au-dessus de zéro, rouge en dessous, avec une aire légère.
  const pts = total.map((v, i) => [x(i), y(v)]);
  const line = smoothPath(pts);
  const area = line + `L${x(bk.length - 1).toFixed(1)},${zeroY.toFixed(1)}L${x(0).toFixed(1)},${zeroY.toFixed(1)}Z`;
  for (const side of ["up", "dn"]) {
    const g = s("g", { "clip-path": `url(#${id}${side})` });
    g.append(s("path", { class: "area area-" + side, d: area }));
    g.append(s("path", { class: "curve curve-" + side + " draw", d: line, pathLength: 1 }));
    svg.append(g);
  }
  svg.append(s("line", { class: "axis", x1: 0, x2: W, y1: zeroY, y2: zeroY }));
  const dot = s("circle", { class: "pt", cx: -20, cy: -20, r: 5 });
  svg.append(dot);
  const every = bk.length > 12 ? 2 : 1;
  bk.forEach((b, i) => {
    if ((bk.length - 1 - i) % every === 0) {
      svg.append(s("text", { class: "mlab" + (b.cur ? " now" : ""), x: Math.min(W - 16, Math.max(16, x(i))), y: H - 6 }, b.short));
    }
  });
  const cap = h("p", { class: "cap" });
  const show = (i) => {
    guide.setAttribute("x1", x(i)); guide.setAttribute("x2", x(i));
    dot.setAttribute("cx", x(i)); dot.setAttribute("cy", y(total[i]));
    dot.setAttribute("class", "pt " + (total[i] >= 0 ? "pt-up" : "pt-dn"));
    cap.replaceChildren(h("strong", { class: tone(total[i]), text: `${arrowOf(total[i])}${bk[i].long} : ${signed(total[i])}` }));
    if (lines.length > 1) {
      cap.append(h("span", { class: "cap-parts" }, lines.filter((l) => l.values[i] !== 0).map((l) =>
        h("span", { class: "cap-part" }, colorDot(l.sec.color, "sw"), `${l.sec.name} ${signed(l.values[i])}`))));
    }
  };
  const band = (W - L - R) / Math.max(1, bk.length - 1);
  bk.forEach((b, i) => {
    const hit = s("rect", { class: "bar-hit", x: x(i) - band / 2, y: 0, width: band, height: H, tabindex: 0, role: "button", "aria-label": `${b.long} : ${signed(total[i])}` });
    hit.addEventListener("click", () => show(i));
    hit.addEventListener("focus", () => show(i));
    hit.addEventListener("mouseenter", () => show(i));
    svg.append(hit);
  });
  const sel = bk.findIndex((b) => b.cur);
  show(sel >= 0 ? sel : bk.length - 1);
  const legend = lines.length ? h("div", { class: "legend" },
    h("span", { class: "lg" }, h("span", { class: "lg-line" }), "Total"),
    lines.map((l) => h("span", { class: "lg" }, colorDot(l.sec.color, "sw"), l.sec.name))) : null;
  return h("section", { class: "card chart" },
    h("div", { class: "card-head" }, h("h2", { text: CHART_TITLE[gran] })), svg, legend, cap);
}

// ---------- Rentabilité ----------
function progress(pct, done) {
  const bar = h("span");
  const track = h("div", { class: "track" + (done ? " done" : ""), role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(pct) }, bar);
  if (REDUCED) bar.style.width = pct + "%";
  else requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = pct + "%"; }));
  return track;
}
function verdictBlock(allOps) {
  const t = totals(allOps);
  const out = t.dep + t.inv;
  if (t.rev === 0 && out === 0) return null;
  const pct = out === 0 ? 100 : Math.min(100, Math.round((t.rev / out) * 100));
  const msg = t.net >= 0
    ? `▲ Rentable : depuis le début, tu as gagné ${money(t.net)} de plus que ce que tu as dépensé et investi.`
    : `▼ Pas encore rentable : il manque ${money(-t.net)} pour rentrer dans tes frais.`;
  return h("section", { class: "card verdict" }, h("p", { class: t.net >= 0 ? "gain" : "loss", text: msg }), progress(pct, t.net >= 0),
    h("div", { class: "scale num" }, h("span", { text: "Récupéré " + money(t.rev) }), h("span", { text: "Sorti " + money(out) })));
}

// ---------- Calendrier ----------
let calOffset = 0;
function compact(c) {
  const e = Math.abs(c) / 100;
  const txt = e >= 1000 ? (e / 1000).toFixed(1).replace(".0", "").replace(".", ",") + "k" : String(Math.round(e));
  return (c > 0 ? "+" : c < 0 ? "−" : "") + txt;
}
function calendarBlock(ops) {
  const base = new Date();
  const first = new Date(base.getFullYear(), base.getMonth() + calOffset, 1);
  const Y = first.getFullYear(), M = first.getMonth();
  const prefix = Y + "-" + pad(M + 1);
  const days = new Date(Y, M + 1, 0).getDate();
  const byDay = new Map();
  for (const o of ops) {
    if (!o.date.startsWith(prefix)) continue;
    const d = Number(o.date.slice(8));
    const x = byDay.get(d) || { rev: 0, out: 0, n: 0 };
    if (o.type === "rev") x.rev += o.cents; else x.out += o.cents;
    x.n++;
    byDay.set(d, x);
  }
  const cap = h("p", { class: "cap", "aria-live": "polite", text: "Touche un jour pour voir le détail." });
  const grid = h("div", { class: "cal-grid" });
  for (const l of ["L", "M", "M", "J", "V", "S", "D"]) grid.append(h("span", { class: "cal-dow", "aria-hidden": "true", text: l }));
  for (let i = 0; i < (first.getDay() + 6) % 7; i++) grid.append(h("span"));
  const today = todayISO();
  let pos = 0, neg = 0, monthNet = 0;
  for (let d = 1; d <= days; d++) {
    const x = byDay.get(d);
    const net = x ? x.rev - x.out : 0;
    if (x) { monthNet += net; if (net > 0) pos++; else if (net < 0) neg++; }
    const iso = prefix + "-" + pad(d);
    const cls = "cal-day" + (x ? (net > 0 ? " pos" : net < 0 ? " neg" : " flat") : "") + (iso === today ? " today" : "");
    const cell = h("button", { type: "button", class: cls, "aria-pressed": "false", "aria-label": `${d} ${MONTHS_LONG[M]} : ${x ? signed(net) : "aucune opération"}` },
      h("span", { class: "cal-n", text: String(d) }), x ? h("span", { class: "cal-v num", text: compact(net) }) : null);
    cell.addEventListener("click", () => {
      grid.querySelectorAll('[aria-pressed="true"]').forEach((b) => b.setAttribute("aria-pressed", "false"));
      cell.setAttribute("aria-pressed", "true");
      cap.textContent = x
        ? `${arrowOf(net)}${d} ${MONTHS_LONG[M]} : ${signed(net)} (entrées ${money(x.rev)}, sorties ${money(x.out)}, ${x.n} opération${x.n > 1 ? "s" : ""})`
        : `${d} ${MONTHS_LONG[M]} : aucune opération.`;
      cap.className = "cap " + tone(net);
    });
    grid.append(cell);
  }
  const nav = h("div", { class: "cal-nav" },
    h("button", { type: "button", class: "round", "aria-label": "Mois précédent", text: "‹", onclick: () => { calOffset--; render("right"); } }),
    h("button", { type: "button", class: "round", "aria-label": "Mois suivant", text: "›", disabled: calOffset >= 0, onclick: () => { calOffset++; render("left"); } }));
  return h("section", { class: "card" },
    h("div", { class: "card-head" }, h("h2", { text: capFirst(MONTHS_LONG[M]) + " " + Y }), nav),
    grid,
    h("div", { class: "cal-sum num" },
      h("span", { class: tone(monthNet), text: "Total " + signed(monthNet) }),
      h("span", { text: `${pos} jour${pos > 1 ? "s" : ""} positif${pos > 1 ? "s" : ""}` }),
      h("span", { text: `${neg} jour${neg > 1 ? "s" : ""} négatif${neg > 1 ? "s" : ""}` })),
    cap);
}

// ---------- Notes ----------
function notesBlock(getter, setter, label) {
  const status = h("p", { class: "saved", "aria-live": "polite" });
  let timer;
  const ta = h("textarea", { class: "notes", maxlength: "20000", "aria-label": label || "Notes",
    placeholder: "Tes idées, objectifs, choses à retenir…", value: getter() });
  ta.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => { setter(ta.value); status.textContent = save() ? "Enregistré sur cet appareil" : "Impossible d'enregistrer : stockage plein ou bloqué"; }, 400);
  });
  return [label ? h("h2", { class: "sec", text: label }) : null, h("div", { class: "notes-card" }, ta), status];
}

// ---------- Sauvegarde : rappel discret ----------
function daysSince(iso) { return iso ? Math.floor((Date.now() - dateOf(iso).getTime()) / 86400000) : null; }
function backupBanner() {
  if (data.ops.length < 5) return null;
  const n = daysSince(data.lastExport);
  if (n !== null && n < 14) return null;
  return h("div", { class: "banner", role: "status" },
    h("span", { text: n === null ? "Tu n'as encore jamais sauvegardé tes données." : `Dernière sauvegarde il y a ${n} jours.` }),
    h("button", { class: "link", type: "button", text: "Sauvegarder", onclick: exportData }));
}

// ---------- Menu et navigation ----------
// Adresses : #/ tableau de bord, #/activites, #/operations, #/calendrier, #/objectifs, #/notes, #/analyse,
// #/sauvegarde, #/a/<id>/<onglet> pour une activité (resume, jours, operations, notes).
const ACT_TABS = [["resume", "Résumé"], ["jours", "Jour par jour"], ["operations", "Opérations"], ["notes", "Notes"]];
const PAGES = ["activites", "operations", "calendrier", "objectifs", "notes", "analyse", "sauvegarde"];
function currentRoute() {
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  if (parts[0] === "a" && parts[1]) {
    let sec = null;
    try { sec = sectionById(decodeURIComponent(parts[1])); } catch (e) { sec = null; }
    if (!sec) return { page: "dash" };
    const tab = ACT_TABS.some(([k]) => k === parts[2]) ? parts[2] : "resume";
    return { page: "act", sec, tab };
  }
  if (PAGES.includes(parts[0])) return { page: parts[0] };
  return { page: "dash" };
}
const actHref = (sec, tab) => "#/a/" + encodeURIComponent(sec.id) + (tab && tab !== "resume" ? "/" + tab : "");
let navDir = "fade";
function go(hash, dir) { navDir = dir || "fade"; if (location.hash === hash) render(navDir); else location.hash = hash; }

const menu = document.getElementById("menu");
function openMenu() {
  const r = currentRoute();
  const link = (href, label, current, extra, cls) => h("a", { href, class: "m-item" + (cls ? " " + cls : ""),
    "aria-current": current ? "page" : null, onclick: () => { navDir = "fade"; menu.close(); } }, extra || null, h("span", { text: label }));
  const acts = data.sections.map((sec) =>
    link(actHref(sec), sec.name + (sec.pinned ? " 📌" : ""), r.page === "act" && r.sec.id === sec.id, colorDot(sec.color), "m-sub"));
  menu.replaceChildren(h("nav", { class: "drawer", "aria-label": "Menu" },
    h("div", { class: "drawer-head" },
      h("span", { class: "drawer-title", text: "Mes comptes" }),
      h("button", { type: "button", class: "round", "aria-label": "Fermer le menu", text: "✕", onclick: () => menu.close() })),
    h("button", { type: "button", class: "btn primary m-new", text: "+ Nouvelle opération",
      onclick: () => { menu.close(); opSheet(null, r.page === "act" ? r.sec.id : null); } }),
    link("#/", "Tableau de bord", r.page === "dash"),
    link("#/activites", "Activités", r.page === "activites"),
    acts,
    link("#/operations", "Opérations", r.page === "operations"),
    link("#/calendrier", "Calendrier", r.page === "calendrier"),
    link("#/objectifs", "Objectifs", r.page === "objectifs"),
    link("#/notes", "Notes", r.page === "notes"),
    h("div", { class: "m-apart" },
      link("#/analyse", "Analyse", r.page === "analyse", h("span", { class: "m-ico", "aria-hidden": "true", text: "✦" }), "m-analyse"),
      h("p", { class: "m-hint", text: "Bilan, budget, et questions à Claude" })),
    h("div", { class: "drawer-foot" },
      link("#/sauvegarde", "Sauvegarde", r.page === "sauvegarde", null, "m-small"),
      h("p", { class: "m-version", text: "Version " + VERSION }))));
  menu.showModal();
}
menu.addEventListener("click", (e) => { if (e.target === menu) menu.close(); });

function pageHeader(title, right, dotColor, cls) {
  return [
    h("header", { class: "top" + (cls ? " " + cls : "") },
      h("div", { class: "top-left" },
        h("button", { type: "button", class: "burger", "aria-label": "Ouvrir le menu", "aria-haspopup": "dialog", onclick: openMenu },
          h("span"), h("span"), h("span")),
        h("h1", { class: "page-title" }, dotColor ? colorDot(dotColor) : null, h("span", { text: title }))),
      right || null),
    h("div", { class: "brand-rule", "aria-hidden": "true" }),
  ];
}
function fab(sectionId) {
  return h("button", { class: "fab", type: "button", text: "+ Opération", onclick: () => opSheet(null, sectionId) });
}
function firstActivityCard() {
  return h("div", { class: "empty" },
    h("p", { text: "Commence par créer tes activités : Uber, Vinted, achat-revente, dépenses perso… Chacune aura son propre tableau de bord." }),
    h("button", { class: "btn primary", type: "button", text: "Créer ma première activité", onclick: () => sectionSheet() }));
}

// Glisser vers la gauche : tableau de bord → activités épinglées (ou toutes s'il n'y en a pas).
const swipeOrder = () => { const p = data.sections.filter((x) => x.pinned); return p.length ? p : data.sections; };
function pager(currentId) {
  const order = swipeOrder();
  if (!order.length) return null;
  const dots = [h("span", { class: "pg" + (currentId === null ? " on" : ""), title: "Tableau de bord" })];
  for (const sec of order) {
    const d = h("span", { class: "pg" + (currentId === sec.id ? " on" : ""), title: sec.name });
    if (currentId === sec.id) d.style.background = sec.color;
    dots.push(d);
  }
  return h("div", { class: "pager", "aria-hidden": "true" }, dots, h("span", { class: "pg-hint", text: currentId === null ? "Glisse vers la gauche pour tes activités" : "" }));
}
function swipe(dir) {
  const r = currentRoute(), order = swipeOrder();
  if (!order.length) return;
  if (r.page === "dash") { if (dir === 1) go(actHref(order[0]), "left"); return; }
  if (r.page !== "act" || r.tab !== "resume") return;
  const i = order.findIndex((x) => x.id === r.sec.id);
  if (i === -1) return;
  const j = i + dir;
  if (j < 0) go("#/", "right");
  else if (j < order.length) go(actHref(order[j]), dir === 1 ? "left" : "right");
}
let tx = null, ty = 0, tt = 0;
document.addEventListener("touchstart", (e) => {
  tx = null;
  if (sheet.open || menu.open || e.touches.length !== 1) return;
  if (e.target.closest("input, textarea, select, .pins, .tabs, .chips")) return;
  tx = e.touches[0].clientX; ty = e.touches[0].clientY; tt = Date.now();
}, { passive: true });
document.addEventListener("touchend", (e) => {
  if (tx === null) return;
  const t = e.changedTouches[0], dx = t.clientX - tx, dy = t.clientY - ty;
  tx = null;
  if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6 || Date.now() - tt > 800) return;
  swipe(dx < 0 ? 1 : -1);
}, { passive: true });

// ---------- Tableau de bord ----------
function dashView() {
  const view = [...pageHeader("Mes comptes"), pager(null), backupBanner()];
  if (data.sections.length === 0) { view.push(firstActivityCard()); return view; }
  view.push(periodControl(), ...heroBlock(data.ops), lineChart(data.ops, data.sections));
  const pinned = data.sections.filter((x) => x.pinned);
  view.push(h("h2", { class: "sec", text: "Épinglées" }));
  if (!pinned.length) {
    view.push(h("p", { class: "lead", text: "Épingle tes activités principales (bouton « Épingler » dans chaque activité) pour les retrouver ici et passer de l'une à l'autre en glissant." }));
  } else {
    view.push(h("div", { class: "pins" }, pinned.map((sec) => {
      const t = totals(opsOf(sec.id).filter(inPeriod));
      const card = h("a", { class: "pin", href: actHref(sec), onclick: () => { navDir = "left"; } },
        h("span", { class: "pin-name", text: sec.name }),
        h("span", { class: "pin-val num " + tone(t.net), text: arrowOf(t.net) + signed(t.net) }),
        h("span", { class: "pin-sub", text: periodText() }));
      card.style.borderTopColor = sec.color;
      return card;
    })));
  }
  view.push(fab(null));
  return view;
}

// ---------- Activités ----------
function activitiesView() {
  const view = [...pageHeader("Activités"), periodControl()];
  if (data.sections.length === 0) { view.push(firstActivityCard()); return view; }
  view.push(h("div", { class: "group" }, data.sections.map((sec) => {
    const t = totals(opsOf(sec.id).filter(inPeriod));
    return h("a", { class: "row", href: actHref(sec), onclick: () => { navDir = "left"; } },
      colorDot(sec.color),
      h("span", { class: "main" }, h("span", { class: "name", text: sec.name + (sec.pinned ? " 📌" : "") }),
        h("span", { class: "sub num", text: `Entrées ${money(t.rev)}, sorties ${money(t.dep + t.inv)}` })),
      h("span", { class: "amt num " + tone(t.net), text: arrowOf(t.net) + signed(t.net) }),
      h("span", { class: "chev", "aria-hidden": "true", text: "›" }));
  })));
  view.push(h("button", { class: "add-act", type: "button", text: "Ajouter une activité", onclick: () => sectionSheet() }));
  view.push(fab(null));
  return view;
}

// ---------- Opérations (toutes activités) ----------
let opsFilter = "all";
function operationsView() {
  const view = [...pageHeader("Opérations")];
  if (data.sections.length === 0) { view.push(firstActivityCard()); return view; }
  if (opsFilter !== "all" && !sectionById(opsFilter)) opsFilter = "all";
  view.push(periodControl());
  view.push(h("div", { class: "chips", role: "group", "aria-label": "Filtrer par activité" },
    h("button", { type: "button", class: "chip", "aria-pressed": String(opsFilter === "all"), text: "Toutes", onclick: () => { opsFilter = "all"; render("fade"); } }),
    data.sections.map((sec) => h("button", { type: "button", class: "chip", "aria-pressed": String(opsFilter === sec.id),
      onclick: () => { opsFilter = sec.id; render("fade"); } }, colorDot(sec.color, "sw"), sec.name))));
  const scope = opsFilter === "all" ? data.ops : opsOf(opsFilter);
  view.push(...opsList(scope, opsFilter === "all" ? null : opsFilter, opsFilter === "all"));
  view.push(fab(opsFilter === "all" ? null : opsFilter));
  return view;
}
function opsList(all, presetId, showSection) {
  const ops = all.filter(inPeriod);
  if (ops.length === 0) {
    return [h("div", { class: "empty" },
      h("p", { text: all.length ? "Rien sur cette période. Utilise les flèches pour remonter dans le temps." : "Ajoute ta première opération : un revenu, une dépense ou un investissement." }),
      h("button", { class: "btn primary", type: "button", text: "Ajouter une opération", onclick: () => opSheet(null, presetId) }))];
  }
  const out = [];
  const sorted = [...ops].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  let cur = null, group = null;
  for (const o of sorted.slice(0, 300)) {
    const key = o.date.slice(0, 7);
    if (key !== cur) {
      cur = key;
      const [y, m] = key.split("-").map(Number);
      const mt = totals(sorted.filter((x) => x.date.startsWith(key)));
      out.push(h("div", { class: "month-head" },
        h("span", { text: capFirst(MONTHS_LONG[m - 1]) + " " + y }), h("span", { class: "num " + tone(mt.net), text: signed(mt.net) })));
      group = h("div", { class: "group" });
      out.push(group);
    }
    const sign = netOf(o);
    const cls = o.type === "inv" ? "" : tone(sign); // investi en noir : argent placé, pas une perte
    const sec = sectionById(o.sectionId);
    group.append(h("button", { class: "row", type: "button", onclick: () => opSheet(o) },
      showSection && sec ? colorDot(sec.color) : null,
      h("span", { class: "main" },
        h("span", { class: "name" }, h("span", { class: "tag tag-" + o.type, text: TYPE_LABEL[o.type] }), o.label || ""),
        h("span", { class: "sub", text: niceDate(o.date) + (showSection && sec ? " · " + sec.name : "") })),
      h("span", { class: "amt num " + cls, text: signed(sign) })));
  }
  if (sorted.length > 300) out.push(h("p", { class: "foot", text: "Seules les 300 opérations les plus récentes sont affichées." }));
  return out;
}

// ---------- Calendrier ----------
function calendarView() {
  const view = [...pageHeader("Calendrier"), h("p", { class: "lead", text: "Chaque jour en vert s'il t'a rapporté de l'argent, en rouge s'il t'en a coûté." }), calendarBlock(data.ops)];
  if (data.sections.length) view.push(fab(null));
  return view;
}

// ---------- Objectifs ----------
function monthsLeft(deadline) {
  const days = Math.round((dateOf(deadline) - dateOf(todayISO())) / 86400000);
  return { days, months: Math.max(1, Math.ceil(days / 30.44)) };
}
function goalStats(g) {
  const saved = savedOf(g), left = Math.max(0, g.target - saved);
  const { days, months } = monthsLeft(g.deadline);
  const perMonth = left === 0 ? 0 : days < 0 ? left : Math.ceil(left / months);
  const span = Math.max(1, (dateOf(g.deadline) - dateOf(g.created)) / 86400000);
  const elapsed = Math.min(span, Math.max(0, (dateOf(todayISO()) - dateOf(g.created)) / 86400000));
  const expected = Math.round((g.target * elapsed) / span);
  return { saved, left, days, months, perMonth, expected, pct: Math.min(100, Math.round((saved / g.target) * 100)) };
}
function goalsView() {
  const view = [...pageHeader("Objectifs"), h("p", { class: "lead", text: "Fixe un montant et une date : l'appli te dit combien mettre de côté chaque mois." })];
  if (!data.goals.length) {
    view.push(h("div", { class: "empty" },
      h("p", { text: "Aucun objectif pour l'instant. Par exemple : mariage, 10 000 € d'ici juin 2028." }),
      h("button", { class: "btn primary", type: "button", text: "Créer mon premier objectif", onclick: () => goalSheet() })));
    return view;
  }
  let monthly = 0;
  for (const g of data.goals) {
    const st = goalStats(g);
    if (st.left > 0) monthly += st.perMonth;
    const done = st.left === 0;
    const status = done ? h("p", { class: "gain g-status", text: "▲ Objectif atteint, bravo." })
      : st.days < 0 ? h("p", { class: "loss g-status", text: `▼ Date dépassée : il manque encore ${money(st.left)}.` })
      : st.saved >= st.expected ? h("p", { class: "gain g-status", text: "▲ En avance sur ton rythme." })
      : h("p", { class: "loss g-status", text: `▼ En retard de ${money(st.expected - st.saved)} sur ton rythme.` });
    const card = h("section", { class: "card goal" },
      h("div", { class: "card-head" }, h("h2", null, colorDot(g.color), " ", g.name),
        h("button", { class: "link", type: "button", text: "Modifier", onclick: () => goalSheet(g) })),
      h("p", { class: "g-amount num" }, h("strong", { text: money(st.saved) }), ` sur ${money(g.target)}`),
      progress(st.pct, done),
      h("div", { class: "scale num" }, h("span", { text: st.pct + " %" }), h("span", { text: "d'ici le " + longDate(g.deadline) })),
      done || st.days < 0 ? null : h("p", { class: "g-need" }, "Mets de côté ", h("strong", { class: "num", text: money(st.perMonth) }), ` par mois pendant ${st.months} mois.`),
      status,
      h("div", { class: "btns" }, h("button", { class: "btn primary", type: "button", text: "+ Ajouter de l'argent", onclick: () => contribSheet(g) })));
    view.push(card);
  }
  view.push(h("p", { class: "lead num", text: `Au total, tes objectifs demandent ${money(monthly)} par mois.` }));
  view.push(h("button", { class: "add-act", type: "button", text: "Nouvel objectif", onclick: () => goalSheet() }));
  return view;
}

// ---------- Notes ----------
function notesView() {
  const view = [...pageHeader("Notes"), ...notesBlock(() => data.notes, (v) => { data.notes = v; }, "Notes générales")];
  if (data.sections.length) {
    view.push(h("h2", { class: "sec", text: "Notes par activité" }));
    view.push(h("div", { class: "group" }, data.sections.map((sec) => {
      const first = (sec.notes || "").split("\n").find((l) => l.trim()) || "Aucune note pour l'instant";
      return h("a", { class: "row", href: actHref(sec, "notes") }, colorDot(sec.color),
        h("span", { class: "main" }, h("span", { class: "name", text: sec.name }), h("span", { class: "sub", text: first.slice(0, 80) })),
        h("span", { class: "chev", "aria-hidden": "true", text: "›" }));
    })));
  }
  return view;
}

// ---------- Analyse (à part) ----------
function monthsBack(n, skipCurrent) {
  const t = new Date(), out = [];
  for (let i = skipCurrent ? 1 : 0; out.length < n; i++) {
    const a = new Date(t.getFullYear(), t.getMonth() - i, 1), b = new Date(t.getFullYear(), t.getMonth() - i + 1, 0);
    out.push({ from: isoOf(a), to: isoOf(b), name: capFirst(MONTHS_LONG[a.getMonth()]) + " " + a.getFullYear(), lname: MONTHS_LONG[a.getMonth()] + " " + a.getFullYear() });
  }
  return out;
}
function avgOver(ops, months) {
  const t = { rev: 0, dep: 0, inv: 0, net: 0 };
  for (const m of months) { const x = totals(between(ops, m.from, m.to)); t.rev += x.rev; t.dep += x.dep; t.inv += x.inv; t.net += x.net; }
  for (const k of Object.keys(t)) t[k] = Math.round(t[k] / months.length);
  return t;
}
function summaryText() {
  const months = monthsBack(6, false).reverse();
  const lines = ["Résumé de mes comptes (appli Mes comptes), en euros :"];
  for (const sec of data.sections) {
    lines.push(`\nActivité ${sec.name} :`);
    for (const m of months) {
      const t = totals(between(opsOf(sec.id), m.from, m.to));
      lines.push(`- ${m.name} : revenus ${money(t.rev)}, dépenses ${money(t.dep)}, investi ${money(t.inv)}, bénéfice ${signed(t.net)}`);
    }
  }
  if (data.goals.length) {
    lines.push("\nObjectifs :");
    for (const g of data.goals) { const st = goalStats(g); lines.push(`- ${g.name} : ${money(st.saved)} sur ${money(g.target)} d'ici le ${longDate(g.deadline)}`); }
  }
  lines.push("\nMa question : ");
  return lines.join("\n");
}
function analysisView() {
  const view = [...pageHeader("Analyse", null, null, "top-analyse"),
    h("p", { class: "lead", text: "Ton bilan, calculé à partir de tes chiffres. Rien ne quitte ton téléphone." })];
  if (!data.ops.length) {
    view.push(h("div", { class: "empty" }, h("p", { text: "Ajoute quelques opérations : l'analyse apparaîtra ici." })));
  } else {
    const last3 = monthsBack(3, true), prev3 = monthsBack(6, true).slice(3);
    const a = avgOver(data.ops, last3), b = avgOver(data.ops, prev3);
    view.push(h("section", { class: "card an" },
      h("div", { class: "card-head" }, h("h2", { text: "Ton mois moyen" })),
      h("p", { class: "muted small", text: `Moyenne de ${last3.map((m) => m.lname).reverse().join(", ")}.` }),
      h("div", { class: "an-rows num" },
        h("div", null, h("span", { text: "Revenus" }), h("strong", { text: money(a.rev) })),
        h("div", null, h("span", { text: "Dépenses" }), h("strong", { text: money(a.dep) })),
        h("div", null, h("span", { text: "Investi" }), h("strong", { text: money(a.inv) })),
        h("div", { class: "an-total" }, h("span", { text: "Bénéfice" }), h("strong", { class: tone(a.net), text: arrowOf(a.net) + signed(a.net) }))),
      deltaChip(a.net, b.net, true, "les 3 mois d'avant")));
    const base = Math.max(0, a.net);
    const goalsMonthly = data.goals.reduce((acc, g) => { const st = goalStats(g); return acc + (st.left > 0 ? st.perMonth : 0); }, 0);
    view.push(h("section", { class: "card an" },
      h("div", { class: "card-head" }, h("h2", { text: "Combien dépenser et épargner" })),
      base === 0 ? h("p", { class: "loss", text: "▼ Ton bénéfice moyen est nul ou négatif : priorité à réduire les dépenses avant d'épargner." })
        : h("div", { class: "an-rows num" },
          h("div", null, h("span", { text: "Essentiel (50 %)" }), h("strong", { text: money(Math.round(base * 0.5)) })),
          h("div", null, h("span", { text: "Envies (30 %)" }), h("strong", { text: money(Math.round(base * 0.3)) })),
          h("div", { class: "an-total" }, h("span", { text: "Épargne (20 %)" }), h("strong", { class: "gain", text: money(Math.round(base * 0.2)) }))),
      h("p", { class: "muted small", text: "Repère courant (règle 50/30/20) appliqué à ton bénéfice moyen. Ce n'est pas un conseil financier personnalisé, et pour une micro-entreprise pense aux cotisations URSSAF avant de tout répartir." }),
      goalsMonthly > 0 ? h("p", { class: goalsMonthly <= base * 0.2 ? "gain" : "loss",
        text: `${goalsMonthly <= base * 0.2 ? "▲" : "▼"} Tes objectifs demandent ${money(goalsMonthly)} par mois : ${goalsMonthly <= base * 0.2 ? "c'est dans ta capacité d'épargne." : "c'est plus que ta capacité d'épargne estimée."}` }) : null));
    view.push(h("section", { class: "card an" },
      h("div", { class: "card-head" }, h("h2", { text: "Tes activités sur 3 mois" })),
      h("div", { class: "group flat" }, data.sections
        .map((sec) => ({ sec, t: totals(opsOf(sec.id).filter((o) => o.date >= last3[2].from && o.date <= last3[0].to)) }))
        .sort((x, y) => y.t.net - x.t.net)
        .map(({ sec, t }) => h("div", { class: "row static" }, colorDot(sec.color),
          h("span", { class: "main" }, h("span", { class: "name", text: sec.name }),
            h("span", { class: "sub", text: t.rev ? `Marge : ${Math.round((t.net / t.rev) * 100)} % de ce qui entre` : "Pas de revenus sur 3 mois" })),
          h("span", { class: "amt num " + tone(t.net), text: arrowOf(t.net) + signed(t.net) }))))));
  }
  const copied = h("p", { class: "saved", "aria-live": "polite" });
  view.push(h("section", { class: "card an ask" },
    h("div", { class: "card-head" }, h("h2", { text: "Demander à Claude" })),
    h("p", { text: "Pour analyser une fiche de paie, faire un bilan ou poser une question, passe par Claude : envoie-lui la photo ou ta question dans le chat." }),
    h("p", { class: "muted small", text: "« Copier mon résumé » prépare tes chiffres des 6 derniers mois (sans tes notes) pour que Claude ait le contexte. Ne le colle que dans une conversation avec Claude." }),
    h("div", { class: "btns" },
      h("button", { class: "btn primary", type: "button", text: "Copier mon résumé", onclick: async () => {
        try { await navigator.clipboard.writeText(summaryText()); copied.textContent = "Résumé copié. Colle-le dans Claude avec ta question."; }
        catch (e) { copied.textContent = "La copie a été refusée par le téléphone."; }
      } }),
      h("a", { class: "btn", href: "https://claude.ai/new", target: "_blank", rel: "noopener noreferrer", text: "Ouvrir Claude" })),
    copied));
  return view;
}

// ---------- Sauvegarde ----------
function backupView() {
  return [...pageHeader("Sauvegarde"),
    h("section", { class: "card backup" },
      h("p", { text: "Tes données restent uniquement sur cet appareil. Une sauvegarde de temps en temps te protège si tu changes de téléphone, et sert à passer tes données du téléphone au PC." }),
      h("p", { text: data.lastExport ? `Dernière sauvegarde : ${niceDate(data.lastExport)}.` : "Aucune sauvegarde pour l'instant." }),
      h("div", { class: "btns" },
        h("button", { class: "btn primary", type: "button", text: "Sauvegarder", onclick: exportData }),
        h("label", { class: "btn" }, "Restaurer",
          h("input", { type: "file", accept: "application/json,.json", hidden: true, onchange: importData }))))];
}

// ---------- Une activité ----------
function activityView(sec, tab) {
  const all = opsOf(sec.id);
  const pinBtn = h("button", { class: "link" + (sec.pinned ? " on" : ""), type: "button", "aria-pressed": String(sec.pinned),
    text: sec.pinned ? "Épinglée" : "Épingler", onclick: () => { sec.pinned = !sec.pinned; save(); render("fade"); } });
  const view = [
    h("a", { class: "crumb", href: "#/activites", onclick: () => { navDir = "right"; }, text: "‹ Activités" }),
    ...pageHeader(sec.name, h("div", { class: "top-actions" }, pinBtn,
      h("button", { class: "link", type: "button", text: "Modifier", onclick: () => sectionSheet(sec) })), sec.color),
    tab === "resume" ? pager(sec.id) : null,
    h("nav", { class: "tabs act-tabs", "aria-label": "Sections de l'activité" },
      ACT_TABS.map(([k, label]) => h("a", { href: actHref(sec, k), "aria-current": k === tab ? "page" : null, text: label, onclick: () => { navDir = "fade"; } }))),
  ];
  if (tab === "resume") view.push(periodControl(), ...heroBlock(all), verdictBlock(all), lineChart(all, null));
  else if (tab === "jours") view.push(calendarBlock(all));
  else if (tab === "operations") view.push(periodControl(), ...opsList(all, sec.id, false));
  else view.push(...notesBlock(() => sec.notes, (v) => { sec.notes = v; }, null));
  if (tab !== "notes") view.push(fab(sec.id));
  return view;
}

// ---------- Feuilles d'ajout et de modification ----------
const sheet = document.getElementById("sheet");
function openSheet(content) {
  sheet.replaceChildren(h("div", { class: "sheet-in" }, content));
  if (!sheet.open) sheet.showModal();
}
function closeSheet() { if (sheet.open) sheet.close(); }
sheet.addEventListener("click", (e) => { if (e.target === sheet) closeSheet(); });
function sheetButtons(saveText, extra) {
  return h("div", { class: "btns" },
    h("button", { class: "btn primary", type: "submit", text: saveText }),
    h("button", { class: "btn", type: "button", text: "Annuler", onclick: closeSheet }), extra || null);
}
function formWith(err, ...kids) { return h("form", { novalidate: true, oninput: () => { err.textContent = ""; } }, ...kids); }

function opSheet(op, presetSection) {
  const editing = !!op;
  const sid = op ? op.sectionId : presetSection || (data.sections[0] && data.sections[0].id);
  if (!sid) { sectionSheet(); return; }
  const err = h("p", { class: "err", role: "alert" });
  const amount = h("input", { class: "amount num", inputmode: "decimal", autocomplete: "off", placeholder: "0,00 €",
    "aria-label": "Montant en euros", value: op ? amountText(op.cents) : "" });
  const typeName = "t-" + uid();
  const types = h("div", { class: "types", role: "radiogroup", "aria-label": "Type d'opération" },
    TYPE_KEYS.map((k) => h("label", null,
      h("input", { type: "radio", name: typeName, value: k, checked: (op ? op.type : "rev") === k }),
      h("span", { text: k === "inv" ? "Investi" : TYPE_LABEL[k] }))));
  const select = h("select", { "aria-label": "Activité" },
    data.sections.map((x) => h("option", { value: x.id, text: x.name, selected: x.id === sid })));
  select.value = sid;
  const date = h("input", { type: "date", value: op ? op.date : todayISO(), max: "2100-12-31", min: "2000-01-01" });
  const label = h("input", { maxlength: "80", autocomplete: "off", placeholder: "Ex. courses du midi, vente veste…", value: op ? op.label : "" });
  const form = formWith(err,
    h("h2", { id: "sheet-title", text: editing ? "Modifier l'opération" : "Nouvelle opération" }),
    types,
    h("label", { class: "field" }, h("span", { text: "Montant" }), amount),
    err,
    h("p", { class: "hint", text: "Investi : ce que tu mets pour lancer ou faire grandir une activité (stock, matériel, formation)." }),
    h("label", { class: "field" }, h("span", { text: "Activité" }), select),
    h("label", { class: "field" }, h("span", { text: "Date" }), date),
    h("label", { class: "field" }, h("span", { text: "Description (facultatif)" }), label),
    sheetButtons("Enregistrer", editing ? h("button", { class: "btn danger", type: "button", text: "Supprimer",
      onclick: () => {
        if (!confirm("Supprimer cette opération ?")) return;
        data.ops = data.ops.filter((x) => x.id !== op.id);
        save(); closeSheet(); render("fade");
      } }) : null));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const cents = parseAmount(amount.value);
    if (cents === null) { err.textContent = "Indique un montant supérieur à 0, par exemple 12,50."; amount.focus(); return; }
    if (!isDate(date.value)) { err.textContent = "Choisis une date."; return; }
    const checked = form.querySelector("input[type=radio]:checked");
    const type = checked && TYPE_KEYS.includes(checked.value) ? checked.value : "rev";
    const fields = { sectionId: select.value, type, cents, date: date.value, label: label.value.trim().slice(0, 80) };
    if (!sectionById(fields.sectionId)) return;
    if (editing) Object.assign(op, fields);
    else data.ops.push({ id: uid(), ...fields });
    if (!save()) { err.textContent = "Impossible d'enregistrer : stockage plein ou bloqué. Fais une sauvegarde."; return; }
    closeSheet(); render("fade"); toast(editing ? "Opération modifiée" : "Opération ajoutée");
  });
  openSheet(form);
  if (!editing) setTimeout(() => amount.focus(), 60);
}

function colorPicker(current) {
  const groupName = "c-" + uid();
  return h("div", { class: "colors", role: "radiogroup", "aria-label": "Couleur" },
    COLORS.map((c, i) => {
      const dot = h("span");
      dot.style.background = c;
      return h("label", { "aria-label": "Couleur " + (i + 1) }, h("input", { type: "radio", name: groupName, value: c, checked: c === current }), dot);
    }));
}
function pickedColor(form) {
  const checked = form.querySelector(".colors input:checked");
  return checked && isColor(checked.value) ? checked.value : COLORS[0];
}

function sectionSheet(sec) {
  const editing = !!sec;
  const err = h("p", { class: "err", role: "alert" });
  const name = h("input", { maxlength: "40", autocomplete: "off", placeholder: "Ex. Uber, Vinted, Achat-revente", value: sec ? sec.name : "" });
  const pin = h("input", { type: "checkbox", checked: sec ? sec.pinned : data.sections.filter((x) => x.pinned).length < 3 });
  const form = formWith(err,
    h("h2", { id: "sheet-title", text: editing ? "Modifier l'activité" : "Nouvelle activité" }),
    h("label", { class: "field" }, h("span", { text: "Nom" }), name),
    err,
    h("div", { class: "field" }, h("span", { text: "Couleur" }), colorPicker(sec ? sec.color : COLORS[data.sections.length % COLORS.length])),
    h("label", { class: "check" }, pin, h("span", { text: "Épingler sur le tableau de bord" })),
    sheetButtons(editing ? "Enregistrer" : "Créer l'activité", editing ? h("button", { class: "btn danger", type: "button", text: "Supprimer l'activité",
      onclick: () => {
        const n = opsOf(sec.id).length;
        if (!confirm(`Supprimer « ${sec.name} » et ses ${n} opération${n > 1 ? "s" : ""} ? C'est définitif, sauf si tu as une sauvegarde.`)) return;
        data.sections = data.sections.filter((x) => x.id !== sec.id);
        data.ops = data.ops.filter((x) => x.sectionId !== sec.id);
        save(); closeSheet(); go("#/activites", "right");
      } }) : null));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = name.value.trim().slice(0, 40);
    if (!n) { err.textContent = "Donne un nom à l'activité."; name.focus(); return; }
    if (data.sections.some((x) => x.name.toLowerCase() === n.toLowerCase() && (!sec || x.id !== sec.id))) {
      err.textContent = "Une activité porte déjà ce nom."; name.focus(); return;
    }
    const fields = { name: n, color: pickedColor(form), pinned: pin.checked };
    if (editing) Object.assign(sec, fields);
    else data.sections.push({ id: uid(), notes: "", ...fields });
    if (!save()) { err.textContent = "Impossible d'enregistrer : stockage plein ou bloqué."; return; }
    closeSheet(); render("fade"); toast(editing ? "Activité modifiée" : "Activité créée");
  });
  openSheet(form);
  if (!editing) setTimeout(() => name.focus(), 60);
}

function goalSheet(g) {
  const editing = !!g;
  const err = h("p", { class: "err", role: "alert" });
  const name = h("input", { maxlength: "40", autocomplete: "off", placeholder: "Ex. Mariage, Voiture, Épargne de sécurité", value: g ? g.name : "" });
  const target = h("input", { class: "amount num", inputmode: "decimal", autocomplete: "off", placeholder: "0,00 €", "aria-label": "Montant à atteindre", value: g ? amountText(g.target) : "" });
  const def = new Date(); def.setFullYear(def.getFullYear() + 1);
  const deadline = h("input", { type: "date", value: g ? g.deadline : isoOf(def), min: todayISO(), max: "2100-12-31" });
  const start = h("input", { inputmode: "decimal", autocomplete: "off", placeholder: "0,00 €", "aria-label": "Déjà mis de côté" });
  const form = formWith(err,
    h("h2", { id: "sheet-title", text: editing ? "Modifier l'objectif" : "Nouvel objectif" }),
    h("label", { class: "field" }, h("span", { text: "Nom" }), name),
    h("label", { class: "field" }, h("span", { text: "Montant à atteindre" }), target),
    err,
    h("label", { class: "field" }, h("span", { text: "Date limite" }), deadline),
    editing ? null : h("label", { class: "field" }, h("span", { text: "Déjà mis de côté (facultatif)" }), start),
    h("div", { class: "field" }, h("span", { text: "Couleur" }), colorPicker(g ? g.color : COLORS[(data.goals.length + 1) % COLORS.length])),
    sheetButtons(editing ? "Enregistrer" : "Créer l'objectif", editing ? h("button", { class: "btn danger", type: "button", text: "Supprimer l'objectif",
      onclick: () => {
        if (!confirm(`Supprimer l'objectif « ${g.name} » ?`)) return;
        data.goals = data.goals.filter((x) => x.id !== g.id);
        save(); closeSheet(); render("fade");
      } }) : null));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = name.value.trim().slice(0, 40);
    if (!n) { err.textContent = "Donne un nom à l'objectif."; name.focus(); return; }
    const t = parseAmount(target.value);
    if (t === null) { err.textContent = "Indique le montant à atteindre, par exemple 10 000."; target.focus(); return; }
    if (!isDate(deadline.value)) { err.textContent = "Choisis une date limite."; return; }
    let first = null;
    if (!editing && start.value.trim()) {
      first = parseAmount(start.value);
      if (first === null) { err.textContent = "Le montant déjà mis de côté n'est pas valide."; start.focus(); return; }
    }
    if (editing) Object.assign(g, { name: n, target: t, deadline: deadline.value, color: pickedColor(form) });
    else data.goals.push({ id: uid(), name: n, target: t, deadline: deadline.value, created: todayISO(), color: pickedColor(form),
      contribs: first ? [{ id: uid(), date: todayISO(), cents: first }] : [] });
    if (!save()) { err.textContent = "Impossible d'enregistrer : stockage plein ou bloqué."; return; }
    closeSheet(); render("fade"); toast(editing ? "Objectif modifié" : "Objectif créé");
  });
  openSheet(form);
  if (!editing) setTimeout(() => name.focus(), 60);
}

function contribSheet(g) {
  const err = h("p", { class: "err", role: "alert" });
  const amount = h("input", { class: "amount num", inputmode: "decimal", autocomplete: "off", placeholder: "0,00 €", "aria-label": "Montant mis de côté" });
  const date = h("input", { type: "date", value: todayISO(), max: "2100-12-31", min: "2000-01-01" });
  const hist = g.contribs.length ? h("div", { class: "group flat" }, [...g.contribs].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 20).map((c) =>
    h("div", { class: "row static" }, h("span", { class: "main" }, h("span", { class: "name num", text: money(c.cents) }), h("span", { class: "sub", text: niceDate(c.date) })),
      h("button", { class: "link danger-link", type: "button", text: "Retirer", "aria-label": `Retirer ${money(c.cents)} du ${niceDate(c.date)}`,
        onclick: () => { if (!confirm("Retirer ce versement ?")) return; g.contribs = g.contribs.filter((x) => x.id !== c.id); save(); render("fade"); contribSheet(g); } })))) : null;
  const form = formWith(err,
    h("h2", { id: "sheet-title", text: "Mettre de côté pour « " + g.name + " »" }),
    h("label", { class: "field" }, h("span", { text: "Montant" }), amount),
    err,
    h("label", { class: "field" }, h("span", { text: "Date" }), date),
    sheetButtons("Ajouter"),
    hist ? h("h3", { class: "sheet-sub", text: "Derniers versements" }) : null, hist);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const c = parseAmount(amount.value);
    if (c === null) { err.textContent = "Indique un montant supérieur à 0."; amount.focus(); return; }
    if (!isDate(date.value)) { err.textContent = "Choisis une date."; return; }
    g.contribs.push({ id: uid(), date: date.value, cents: c });
    if (!save()) { err.textContent = "Impossible d'enregistrer : stockage plein ou bloqué."; return; }
    closeSheet(); render("fade"); toast(`${money(c)} ajoutés à « ${g.name} »`);
  });
  openSheet(form);
  setTimeout(() => amount.focus(), 60);
}

// Petit message de confirmation en bas de l'écran.
function toast(msg) {
  const t = h("div", { class: "toast", role: "status", text: msg });
  document.body.append(t);
  setTimeout(() => t.classList.add("out"), 1800);
  setTimeout(() => t.remove(), 2300);
}

// ---------- Sauvegarde / restauration ----------
async function exportData() {
  const today = todayISO();
  const payload = { app: "monAppli", version: VERSION, exporteLe: new Date().toISOString(), data: { ...data, lastExport: today } };
  const name = "mes-comptes-sauvegarde-" + today + ".json";
  const file = new File([JSON.stringify(payload, null, 2)], name, { type: "application/json" });
  let done = false;
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); done = true; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  if (!done) {
    const a = h("a", { href: URL.createObjectURL(file), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  data.lastExport = today;
  save(); render("fade");
}
async function importData(ev) {
  const f = ev.target.files[0];
  ev.target.value = "";
  if (!f) return;
  if (f.size > MAX_IMPORT_BYTES) { alert("Ce fichier est trop gros pour être une sauvegarde de l'appli."); return; }
  try {
    const obj = JSON.parse(await f.text());
    if (!obj || obj.app !== "monAppli" || typeof obj.data !== "object") throw new Error("format");
    const incoming = clean(obj.data);
    if (!confirm(`Remplacer les données de cet appareil par cette sauvegarde (${incoming.sections.length} activités, ${incoming.ops.length} opérations, ${incoming.goals.length} objectifs) ?`)) return;
    data = incoming;
    save(); go("#/", "fade");
  } catch (e) {
    alert("Ce fichier n'est pas une sauvegarde de l'appli.");
  }
}

// ---------- Affichage ----------
const app = document.getElementById("app");
function render(dir) {
  const r = currentRoute();
  const views = { dash: dashView, activites: activitiesView, operations: operationsView, calendrier: calendarView,
    objectifs: goalsView, notes: notesView, analyse: analysisView, sauvegarde: backupView };
  if (r.page !== "dash" && r.page !== "act") lastHero = 0;
  const view = r.page === "act" ? activityView(r.sec, r.tab) : views[r.page]();
  app.replaceChildren(...view.filter(Boolean));
  if (!saveOk) app.prepend(h("div", { class: "banner", role: "alert", text: "Attention : l'appli n'arrive pas à enregistrer sur cet appareil. Va dans Menu, puis Sauvegarde." }));
  app.classList.toggle("is-analyse", r.page === "analyse");
  if (dir && !REDUCED) {
    app.classList.remove("in-left", "in-right", "in-fade");
    void app.offsetWidth; // relance l'animation
    app.classList.add("in-" + dir);
  }
}
let lastHash = location.hash;
addEventListener("hashchange", () => {
  closeSheet();
  if (menu.open) menu.close();
  lastHero = 0;
  render(navDir || "fade");
  navDir = "fade";
  if (location.hash !== lastHash) window.scrollTo(0, 0);
  lastHash = location.hash;
});
render("fade");

// Quand une nouvelle version arrive, l'appli se recharge une fois toute seule pour l'afficher.
if ("serviceWorker" in navigator && location.protocol === "https:") {
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    location.reload();
  });
  navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" })
    .then((reg) => {
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
    })
    .catch(() => {});
}
