"use strict";
// Mes comptes : tes activités, ce qu'elles rapportent et ce qu'elles coûtent.
// Règles de sécurité :
// - aucune donnée ne quitte l'appareil (pas de serveur, pas de statistiques, pas de code externe) ;
// - le texte saisi n'est jamais injecté en HTML (on crée les éléments un par un, jamais innerHTML) ;
// - tout ce qui est chargé (stockage ou import) est revérifié champ par champ.

const VERSION = "1.3";
const KEY = "monAppli.data";
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_CENTS = 10000000000; // 100 millions d'euros
const TYPE_KEYS = ["rev", "dep", "inv"];
const TYPE_LABEL = { rev: "Revenu", dep: "Dépense", inv: "Investissement" };
const COLORS = ["#2F8F6A", "#3D63B8", "#C9922A", "#C2543F", "#7A5BB5", "#1E8C96", "#9A6B4A", "#6B7A80"];
const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const MONTHS_LONG = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

// ---------- Petits outils ----------
const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const money = (c) => euro.format(c / 100);
const signed = (c) => (c > 0 ? "+" : c < 0 ? "−" : "") + euro.format(Math.abs(c) / 100);
const tone = (c) => (c > 0 ? "gain" : c < 0 ? "loss" : "");
const pad = (n) => String(n).padStart(2, "0");
function todayISO() { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function niceDate(iso) { const [y, m, d] = iso.split("-").map(Number); return d + " " + MONTHS[m - 1] + (y !== new Date().getFullYear() ? " " + y : ""); }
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

// ---------- Données ----------
const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isColor = (v) => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const okId = (v) => typeof v === "string" && v.length > 0 && v.length <= 60;

function clean(obj) {
  const d = { v: 2, sections: [], ops: [], notes: "", lastExport: null };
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
      d.sections.push({ id: x.id, name, color: isColor(x.color) ? x.color : COLORS[0], notes: str(x.notes, 20000) });
    }
  }
  if (Array.isArray(obj.ops)) {
    const opIds = new Set();
    for (const o of obj.ops.slice(0, 50000)) {
      if (!o || typeof o !== "object" || !ids.has(o.sectionId) || !TYPE_KEYS.includes(o.type) || !isDate(o.date)) continue;
      const c = Math.round(Number(o.cents));
      if (!Number.isFinite(c) || c <= 0 || c > MAX_CENTS) continue;
      let id = okId(o.id) && !opIds.has(o.id) ? o.id : uid();
      opIds.add(id);
      d.ops.push({ id, sectionId: o.sectionId, type: o.type, cents: c, date: o.date, label: str(o.label, 80).trim() });
    }
  }
  return d;
}
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    return clean(raw); // reprend aussi le bloc-notes de la version de départ
  } catch (e) { return clean(null); }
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
function last12(ops) {
  const now = new Date(), months = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ key: d.getFullYear() + "-" + pad(d.getMonth() + 1), m: d.getMonth(), y: d.getFullYear(), rev: 0, out: 0 });
  }
  const byKey = new Map(months.map((x) => [x.key, x]));
  for (const o of ops) {
    const x = byKey.get(o.date.slice(0, 7));
    if (!x) continue;
    if (o.type === "rev") x.rev += o.cents; else x.out += o.cents;
  }
  for (const x of months) x.net = x.rev - x.out;
  return months;
}
const opsOf = (id) => data.ops.filter((o) => o.sectionId === id);
const sectionById = (id) => data.sections.find((x) => x.id === id);
// ---------- Morceaux d'écran ----------
// ---------- Période affichée ----------
// Échelle (jour, semaine, mois, année, tout) + flèches pour remonter dans le temps.
let gran = "month";
let offset = 0; // 0 = période en cours, -1 = la précédente, etc.
const GRANS = [["day", "Jour"], ["week", "Semaine"], ["month", "Mois"], ["year", "Année"], ["all", "Tout"]];
const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const capFirst = (t) => t.charAt(0).toUpperCase() + t.slice(1);
function isoOf(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function bounds(g, off) {
  const t = new Date(), y = t.getFullYear(), m = t.getMonth(), d = t.getDate();
  if (g === "day") { const x = new Date(y, m, d + off); return { start: x, end: x }; }
  if (g === "week") {
    const s = new Date(y, m, d - ((t.getDay() + 6) % 7) + 7 * off);
    return { start: s, end: new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6) };
  }
  if (g === "month") return { start: new Date(y, m + off, 1), end: new Date(y, m + off + 1, 0) };
  if (g === "year") return { start: new Date(y + off, 0, 1), end: new Date(y + off, 11, 31) };
  return null;
}
function range() { const b = bounds(gran, offset); return b ? { from: isoOf(b.start), to: isoOf(b.end) } : null; }
function inPeriod(o) { const r = range(); return !r || (o.date >= r.from && o.date <= r.to); }
// Comparaison : la période d'avant. Pour la période en cours, on s'arrête au même moment
// (le 7 du mois dernier si on est le 7), sinon la comparaison serait injuste.
function prevRange() {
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
function dayName(d) {
  return DAYS[d.getDay()] + " " + d.getDate() + " " + MONTHS_LONG[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : "");
}
function weekName(d) { return d.getDate() + " " + MONTHS[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : ""); }
function periodTitle() {
  const b = bounds(gran, offset);
  if (gran === "all") return "Depuis le début";
  if (gran === "day") return offset === 0 ? "Aujourd'hui" : offset === -1 ? "Hier" : capFirst(dayName(b.start));
  if (gran === "week") return offset === 0 ? "Cette semaine" : offset === -1 ? "Semaine dernière" : "Semaine du " + weekName(b.start);
  if (gran === "month") return capFirst(MONTHS_LONG[b.start.getMonth()]) + " " + b.start.getFullYear();
  return String(b.start.getFullYear());
}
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
      onclick: () => { gran = k; offset = 0; render(); } })));
  const nav = gran === "all" ? null : h("div", { class: "pnav" },
    h("button", { type: "button", class: "round", "aria-label": "Période précédente", text: "‹", onclick: () => { offset--; render(); } }),
    h("button", { type: "button", class: "pnav-label", "aria-live": "polite", text: periodTitle(),
      title: offset < 0 ? "Revenir à la période en cours" : null, onclick: () => { if (offset < 0) { offset = 0; render(); } } }),
    h("button", { type: "button", class: "round", "aria-label": "Période suivante", text: "›", disabled: offset >= 0, onclick: () => { offset++; render(); } }));
  return h("div", { class: "period" }, tabs, nav);
}
// Flèche verte quand c'est une bonne nouvelle, rouge quand c'en est une mauvaise.
function deltaChip(cur, prev, upIsGood, label, short) {
  if (prev === null || (cur === 0 && prev === 0)) return null;
  const vs = short ? "" : " vs " + label;
  if (cur === prev) return h("span", { class: "delta flat", text: "= " + (short ? "stable" : "comme " + label) });
  const up = cur > prev;
  const good = upIsGood === null ? null : up === upIsGood;
  const pct = prev === 0 ? null : Math.round(((cur - prev) / Math.abs(prev)) * 100);
  const amount = pct === null || Math.abs(pct) > 999 ? signed(cur - prev) : (pct > 0 ? "+" : "−") + Math.abs(pct) + " %";
  return h("span", { class: "delta num " + (good === null ? "flat" : good ? "gain" : "loss"),
    title: `Avant : ${money(prev)}` }, h("span", { "aria-hidden": "true", text: up ? "▲" : "▼" }), amount + vs);
}
function heroBlock(ops, scopeOps) {
  const t = totals(ops);
  const r = prevRange();
  const p = r ? totals(scopeOps.filter((o) => o.date >= r.from && o.date <= r.to)) : null;
  const arrow = t.net > 0 ? "▲" : t.net < 0 ? "▼" : "";
  return [
    h("div", { class: "hero" },
      h("p", { class: "what", text: (t.net >= 0 ? "Bénéfice " : "Perte ") + periodText() }),
      h("p", { class: "big num " + tone(t.net) }, arrow ? h("span", { class: "arrow", "aria-hidden": "true", text: arrow }) : null, signed(t.net)),
      p ? deltaChip(t.net, p.net, true, r.label) : null),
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

// Calendrier : chaque jour en vert ou en rouge selon ce qu'il a rapporté.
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
    const cell = h("button", { type: "button", class: cls, "aria-pressed": "false",
      "aria-label": `${d} ${MONTHS_LONG[M]} : ${x ? signed(net) : "aucune opération"}` },
      h("span", { class: "cal-n", text: String(d) }),
      x ? h("span", { class: "cal-v num", text: compact(net) }) : null);
    cell.addEventListener("click", () => {
      grid.querySelectorAll('[aria-pressed="true"]').forEach((b) => b.setAttribute("aria-pressed", "false"));
      cell.setAttribute("aria-pressed", "true");
      cap.textContent = x
        ? `${d} ${MONTHS_LONG[M]} : ${signed(net)} (entrées ${money(x.rev)}, sorties ${money(x.out)}, ${x.n} opération${x.n > 1 ? "s" : ""})`
        : `${d} ${MONTHS_LONG[M]} : aucune opération.`;
    });
    grid.append(cell);
  }
  const nav = h("div", { class: "cal-nav" },
    h("button", { type: "button", "aria-label": "Mois précédent", text: "‹", onclick: () => { calOffset--; render(); } }),
    h("button", { type: "button", "aria-label": "Mois suivant", text: "›", disabled: calOffset >= 0, onclick: () => { calOffset++; render(); } }));
  return h("section", { class: "card" },
    h("div", { class: "card-head" }, h("h2", { text: MONTHS_LONG[M].charAt(0).toUpperCase() + MONTHS_LONG[M].slice(1) + " " + Y + " jour par jour" }), nav),
    grid,
    h("div", { class: "cal-sum num" },
      h("span", { class: tone(monthNet), text: "Total " + signed(monthNet) }),
      h("span", { text: `${pos} jour${pos > 1 ? "s" : ""} positif${pos > 1 ? "s" : ""}` }),
      h("span", { text: `${neg} jour${neg > 1 ? "s" : ""} négatif${neg > 1 ? "s" : ""}` })),
    cap);
}

function chartBlock(ops) {
  const months = last12(ops);
  const W = 340, H = 150, top = 8, base = 112, bw = 18, gap = W / 12;
  const maxPos = Math.max(0, ...months.map((x) => x.net));
  const maxNeg = Math.max(0, ...months.map((x) => -x.net));
  const span = maxPos + maxNeg || 1;
  const zeroY = maxPos === 0 && maxNeg === 0 ? base : top + ((base - top) * maxPos) / span;
  const scale = (base - top) / span;
  const nowKey = todayISO().slice(0, 7);
  const cap = h("p", { class: "cap", "aria-live": "polite", text: "Touche un mois pour voir le détail." });
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
    "aria-label": "Bénéfice net par mois sur les 12 derniers mois" });
  const selRect = s("rect", { class: "sel", x: -100, y: 0, width: gap, height: base + 4, rx: 8 });
  svg.append(selRect);
  for (const gy of [top, (top + base) / 2]) if (Math.abs(gy - zeroY) > 6) svg.append(s("line", { class: "grid", x1: 0, x2: W, y1: gy, y2: gy }));
  svg.append(s("line", { class: "axis", x1: 0, x2: W, y1: zeroY, y2: zeroY }));
  months.forEach((x, i) => {
    const cx = gap * i + gap / 2;
    const hgt = Math.abs(x.net) * scale;
    if (x.net !== 0) {
      const minH = Math.max(hgt, 3);
      const y = x.net > 0 ? zeroY - minH : zeroY;
      svg.append(s("rect", { class: x.net > 0 ? "bar-pos" : "bar-neg", x: cx - bw / 2, y, width: bw, height: minH, rx: 4 }));
    }
    svg.append(s("text", { class: "mlab" + (x.key === nowKey ? " now" : ""), x: cx, y: H - 18 }, MONTHS[x.m].replace(".", "")));
    if (x.m === 0 || i === 0) svg.append(s("text", { class: "mlab", x: cx, y: H - 4 }, String(x.y)));
    const hit = s("rect", { class: "bar-hit", x: gap * i, y: 0, width: gap, height: H, tabindex: 0, role: "button",
      "aria-label": `${MONTHS_LONG[x.m]} ${x.y} : ${signed(x.net)}` });
    const show = () => {
      selRect.setAttribute("x", gap * i);
      cap.textContent = `${x.net > 0 ? "▲ " : x.net < 0 ? "▼ " : ""}${MONTHS_LONG[x.m]} ${x.y} : ${signed(x.net)} (entrées ${money(x.rev)}, sorties ${money(x.out)})`;
      cap.className = "cap " + tone(x.net);
    };
    hit.addEventListener("click", show);
    hit.addEventListener("focus", show);
    hit.addEventListener("mouseenter", show);
    svg.append(hit);
  });
  return h("section", { class: "card chart" },
    h("div", { class: "card-head" }, h("h2", { text: "Bénéfice des 12 derniers mois" })), svg, cap);
}

function verdictBlock(allOps) {
  const t = totals(allOps);
  const out = t.dep + t.inv;
  if (t.rev === 0 && out === 0) return null;
  const pct = out === 0 ? 100 : Math.min(100, Math.round((t.rev / out) * 100));
  const track = h("div", { class: "track" + (t.net >= 0 ? " done" : ""), role: "progressbar",
    "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(pct) }, h("span"));
  track.firstChild.style.width = pct + "%";
  const msg = t.net >= 0
    ? `▲ Rentable : depuis le début, tu as gagné ${money(t.net)} de plus que ce que tu as dépensé et investi.`
    : `▼ Pas encore rentable : il manque ${money(-t.net)} pour rentrer dans tes frais.`;
  return h("section", { class: "card verdict" }, h("p", { class: t.net >= 0 ? "gain" : "loss", text: msg }), track,
    h("div", { class: "scale num" }, h("span", { text: "Récupéré " + money(t.rev) }), h("span", { text: "Sorti " + money(out) })));
}

function notesBlock(getter, setter, label) {
  const status = h("p", { class: "saved", "aria-live": "polite" });
  let timer;
  const ta = h("textarea", { class: "notes", maxlength: "20000", "aria-label": label,
    placeholder: "Tes idées, objectifs, choses à retenir…", value: getter() });
  ta.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => { setter(ta.value); status.textContent = save() ? "Enregistré sur cet appareil" : "Impossible d'enregistrer : stockage plein ou bloqué"; }, 400);
  });
  return [label ? h("h2", { class: "sec", text: label }) : null, h("div", { class: "notes-card" }, ta), status];
}

function daysSince(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return Math.floor((Date.now() - new Date(y, m - 1, d).getTime()) / 86400000);
}
function backupBanner() {
  if (data.ops.length < 5) return null;
  const n = daysSince(data.lastExport);
  if (n !== null && n < 14) return null;
  return h("div", { class: "banner", role: "status" },
    h("span", { text: n === null ? "Tu n'as encore jamais sauvegardé tes données." : `Dernière sauvegarde il y a ${n} jours.` }),
    h("button", { class: "link", type: "button", text: "Sauvegarder", onclick: exportData }));
}

// ---------- Menu et navigation ----------
// Adresses : #/ tableau de bord, #/activites, #/calendrier, #/notes, #/sauvegarde,
// #/a/<id>/<onglet> pour une activité (resume, jours, operations, notes).
const ACT_TABS = [["resume", "Résumé"], ["jours", "Jour par jour"], ["operations", "Opérations"], ["notes", "Notes"]];
function currentRoute() {
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  if (parts[0] === "a" && parts[1]) {
    let sec = null;
    try { sec = sectionById(decodeURIComponent(parts[1])); } catch (e) { sec = null; }
    if (!sec) return { page: "dash" };
    const tab = ACT_TABS.some(([k]) => k === parts[2]) ? parts[2] : "resume";
    return { page: "act", sec, tab };
  }
  if (["activites", "calendrier", "notes", "sauvegarde"].includes(parts[0])) return { page: parts[0] };
  return { page: "dash" };
}
const actHref = (sec, tab) => "#/a/" + encodeURIComponent(sec.id) + (tab && tab !== "resume" ? "/" + tab : "");

const menu = document.getElementById("menu");
function openMenu() {
  const r = currentRoute();
  const link = (href, label, current, extra, cls) => h("a", { href, class: "m-item" + (cls ? " " + cls : ""),
    "aria-current": current ? "page" : null, onclick: () => menu.close() }, extra || null, h("span", { text: label }));
  const acts = data.sections.map((sec) => {
    const dot = h("span", { class: "dot", "aria-hidden": "true" });
    dot.style.background = sec.color;
    return link(actHref(sec), sec.name, r.page === "act" && r.sec.id === sec.id, dot, "m-sub");
  });
  menu.replaceChildren(h("nav", { class: "drawer", "aria-label": "Menu" },
    h("div", { class: "drawer-head" },
      h("span", { class: "drawer-title", text: "Mes comptes" }),
      h("button", { type: "button", class: "round", "aria-label": "Fermer le menu", text: "✕", onclick: () => menu.close() })),
    link("#/", "Tableau de bord", r.page === "dash"),
    link("#/activites", "Activités", r.page === "activites"),
    acts,
    link("#/calendrier", "Calendrier", r.page === "calendrier"),
    link("#/notes", "Notes", r.page === "notes"),
    h("div", { class: "drawer-foot" },
      link("#/sauvegarde", "Sauvegarde", r.page === "sauvegarde", null, "m-small"),
      h("p", { class: "m-version", text: "Version " + VERSION }))));
  menu.showModal();
}
menu.addEventListener("click", (e) => { if (e.target === menu) menu.close(); });

function pageHeader(title, right, dotColor) {
  let dot = null;
  if (dotColor) { dot = h("span", { class: "dot", "aria-hidden": "true" }); dot.style.background = dotColor; }
  return [
    h("header", { class: "top" },
      h("div", { class: "top-left" },
        h("button", { type: "button", class: "burger", "aria-label": "Ouvrir le menu", "aria-haspopup": "dialog", onclick: openMenu },
          h("span"), h("span"), h("span")),
        h("h1", { class: "page-title" }, dot, h("span", { text: title }))),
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

// ---------- Tableau de bord ----------
function dashView() {
  const view = [...pageHeader("Mes comptes"), backupBanner(), periodControl()];
  view.push(...heroBlock(data.ops.filter(inPeriod), data.ops));
  view.push(chartBlock(data.ops));
  if (data.sections.length === 0) view.push(firstActivityCard());
  else view.push(fab(null));
  return view;
}

// ---------- Activités ----------
function activitiesView() {
  const view = [...pageHeader("Activités"), periodControl()];
  if (data.sections.length === 0) { view.push(firstActivityCard()); return view; }
  view.push(h("div", { class: "group" }, data.sections.map((sec) => {
    const t = totals(opsOf(sec.id).filter(inPeriod));
    const dot = h("span", { class: "dot", "aria-hidden": "true" });
    dot.style.background = sec.color;
    return h("a", { class: "row", href: actHref(sec) },
      dot,
      h("span", { class: "main" }, h("span", { class: "name", text: sec.name }),
        h("span", { class: "sub num", text: `Entrées ${money(t.rev)}, sorties ${money(t.dep + t.inv)}` })),
      h("span", { class: "amt num " + tone(t.net), text: (t.net > 0 ? "▲ " : t.net < 0 ? "▼ " : "") + signed(t.net) }),
      h("span", { class: "chev", "aria-hidden": "true", text: "›" }));
  })));
  view.push(h("button", { class: "add-act", type: "button", text: "Ajouter une activité", onclick: () => sectionSheet() }));
  view.push(fab(null));
  return view;
}

// ---------- Calendrier ----------
function calendarView() {
  const view = [...pageHeader("Calendrier"), h("p", { class: "lead", text: "Chaque jour en vert s'il t'a rapporté de l'argent, en rouge s'il t'en a coûté." }), calendarBlock(data.ops)];
  if (data.sections.length) view.push(fab(null));
  return view;
}

// ---------- Notes ----------
function notesView() {
  const view = [...pageHeader("Notes"), ...notesBlock(() => data.notes, (v) => { data.notes = v; }, "Notes générales")];
  if (data.sections.length) {
    view.push(h("h2", { class: "sec", text: "Notes par activité" }));
    view.push(h("div", { class: "group" }, data.sections.map((sec) => {
      const dot = h("span", { class: "dot", "aria-hidden": "true" });
      dot.style.background = sec.color;
      const first = (sec.notes || "").split("\n").find((l) => l.trim()) || "Aucune note pour l'instant";
      return h("a", { class: "row", href: actHref(sec, "notes") }, dot,
        h("span", { class: "main" }, h("span", { class: "name", text: sec.name }), h("span", { class: "sub", text: first.slice(0, 80) })),
        h("span", { class: "chev", "aria-hidden": "true", text: "›" }));
    })));
  }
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
  const view = [
    h("a", { class: "crumb", href: "#/activites", text: "‹ Activités" }),
    ...pageHeader(sec.name, h("button", { class: "link", type: "button", text: "Modifier", onclick: () => sectionSheet(sec) }), sec.color),
    h("nav", { class: "tabs act-tabs", "aria-label": "Sections de l'activité" },
      ACT_TABS.map(([k, label]) => h("a", { href: actHref(sec, k), "aria-current": k === tab ? "page" : null, text: label }))),
  ];
  if (tab === "resume") {
    view.push(periodControl(), ...heroBlock(all.filter(inPeriod), all), verdictBlock(all), chartBlock(all));
  } else if (tab === "jours") {
    view.push(calendarBlock(all));
  } else if (tab === "operations") {
    view.push(periodControl(), ...opsList(sec, all));
  } else {
    view.push(...notesBlock(() => sec.notes, (v) => { sec.notes = v; }, null));
  }
  if (tab !== "notes") view.push(fab(sec.id));
  return view;
}
function opsList(sec, all) {
  const ops = all.filter(inPeriod);
  if (ops.length === 0) {
    return [h("div", { class: "empty" },
      h("p", { text: all.length ? "Rien sur cette période. Utilise les flèches pour remonter dans le temps." : "Ajoute ta première opération : un revenu, une dépense ou un investissement." }),
      h("button", { class: "btn primary", type: "button", text: "Ajouter une opération", onclick: () => opSheet(null, sec.id) }))];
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
    const sign = o.type === "rev" ? o.cents : -o.cents;
    const cls = o.type === "inv" ? "" : tone(sign); // investi en noir : argent placé, pas une perte
    group.append(h("button", { class: "row", type: "button", onclick: () => opSheet(o) },
      h("span", { class: "main" },
        h("span", { class: "name" }, h("span", { class: "tag tag-" + o.type, text: TYPE_LABEL[o.type] }), o.label || ""),
        h("span", { class: "sub", text: niceDate(o.date) })),
      h("span", { class: "amt num " + cls, text: signed(sign) })));
  }
  if (sorted.length > 300) out.push(h("p", { class: "foot", text: "Seules les 300 opérations les plus récentes sont affichées." }));
  return out;
}

// ---------- Feuilles d'ajout et de modification ----------
const sheet = document.getElementById("sheet");
function openSheet(content) {
  sheet.replaceChildren(h("div", { class: "sheet-in" }, content));
  if (!sheet.open) sheet.showModal();
}
function closeSheet() { if (sheet.open) sheet.close(); }
sheet.addEventListener("click", (e) => { if (e.target === sheet) closeSheet(); });

function opSheet(op, presetSection) {
  const editing = !!op;
  const sid = op ? op.sectionId : presetSection || (data.sections[0] && data.sections[0].id);
  if (!sid) { sectionSheet(); return; }
  const err = h("p", { class: "err", role: "alert" });
  const amount = h("input", { class: "amount num", inputmode: "decimal", autocomplete: "off", placeholder: "0,00 €",
    "aria-label": "Montant en euros", value: op ? (op.cents / 100).toFixed(2).replace(".", ",") : "" });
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

  const form = h("form", { novalidate: true, oninput: () => { err.textContent = ""; } },
    h("h2", { id: "sheet-title", text: editing ? "Modifier l'opération" : "Nouvelle opération" }),
    types,
    h("label", { class: "field" }, h("span", { text: "Montant" }), amount),
    err,
    h("p", { class: "hint", text: "Investi : ce que tu mets pour lancer ou faire grandir une activité (stock, matériel, formation)." }),
    h("label", { class: "field" }, h("span", { text: "Activité" }), select),
    h("label", { class: "field" }, h("span", { text: "Date" }), date),
    h("label", { class: "field" }, h("span", { text: "Description (facultatif)" }), label),
    h("div", { class: "btns" },
      h("button", { class: "btn primary", type: "submit", text: "Enregistrer" }),
      h("button", { class: "btn", type: "button", text: "Annuler", onclick: closeSheet }),
      editing ? h("button", { class: "btn danger", type: "button", text: "Supprimer",
        onclick: () => {
          if (!confirm("Supprimer cette opération ?")) return;
          data.ops = data.ops.filter((x) => x.id !== op.id);
          save(); closeSheet(); render();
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
    closeSheet(); render();
  });
  openSheet(form);
  if (!editing) setTimeout(() => amount.focus(), 50);
}

function sectionSheet(sec) {
  const editing = !!sec;
  const err = h("p", { class: "err", role: "alert" });
  const name = h("input", { maxlength: "40", autocomplete: "off", placeholder: "Ex. Uber, Vinted, Achat-revente", value: sec ? sec.name : "" });
  const groupName = "c-" + uid();
  const current = sec ? sec.color : COLORS[data.sections.length % COLORS.length];
  const colors = h("div", { class: "colors", role: "radiogroup", "aria-label": "Couleur" },
    COLORS.map((c, i) => {
      const dot = h("span");
      dot.style.background = c;
      return h("label", { "aria-label": "Couleur " + (i + 1) },
        h("input", { type: "radio", name: groupName, value: c, checked: c === current }), dot);
    }));
  const form = h("form", { novalidate: true, oninput: () => { err.textContent = ""; } },
    h("h2", { id: "sheet-title", text: editing ? "Modifier l'activité" : "Nouvelle activité" }),
    h("label", { class: "field" }, h("span", { text: "Nom" }), name),
    err,
    h("div", { class: "field" }, h("span", { text: "Couleur" }), colors),
    h("div", { class: "btns" },
      h("button", { class: "btn primary", type: "submit", text: editing ? "Enregistrer" : "Créer l'activité" }),
      h("button", { class: "btn", type: "button", text: "Annuler", onclick: closeSheet }),
      editing ? h("button", { class: "btn danger", type: "button", text: "Supprimer l'activité",
        onclick: () => {
          const n = opsOf(sec.id).length;
          if (!confirm(`Supprimer « ${sec.name} » et ses ${n} opération${n > 1 ? "s" : ""} ? C'est définitif, sauf si tu as une sauvegarde.`)) return;
          data.sections = data.sections.filter((x) => x.id !== sec.id);
          data.ops = data.ops.filter((x) => x.sectionId !== sec.id);
          save(); closeSheet(); location.hash = "#/activites"; render();
        } }) : null));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = name.value.trim().slice(0, 40);
    if (!n) { err.textContent = "Donne un nom à l'activité."; name.focus(); return; }
    if (data.sections.some((x) => x.name.toLowerCase() === n.toLowerCase() && (!sec || x.id !== sec.id))) {
      err.textContent = "Une activité porte déjà ce nom."; name.focus(); return;
    }
    const checked = form.querySelector("input[type=radio]:checked");
    const color = checked && isColor(checked.value) ? checked.value : COLORS[0];
    if (editing) { sec.name = n; sec.color = color; }
    else data.sections.push({ id: uid(), name: n, color, notes: "" });
    if (!save()) { err.textContent = "Impossible d'enregistrer : stockage plein ou bloqué."; return; }
    closeSheet(); render();
  });
  openSheet(form);
  if (!editing) setTimeout(() => name.focus(), 50);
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
  save(); render();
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
    if (!confirm(`Remplacer les données de cet appareil par cette sauvegarde (${incoming.sections.length} activités, ${incoming.ops.length} opérations) ?`)) return;
    data = incoming;
    save(); location.hash = "#/"; render();
  } catch (e) {
    alert("Ce fichier n'est pas une sauvegarde de l'appli.");
  }
}

// ---------- Affichage ----------
const app = document.getElementById("app");
function render() {
  const r = currentRoute();
  const views = { dash: dashView, activites: activitiesView, calendrier: calendarView, notes: notesView, sauvegarde: backupView };
  const view = r.page === "act" ? activityView(r.sec, r.tab) : views[r.page]();
  app.replaceChildren(...view.filter(Boolean));
  if (!saveOk) app.prepend(h("div", { class: "banner", role: "alert", text: "Attention : l'appli n'arrive pas à enregistrer sur cet appareil. Va dans Menu, puis Sauvegarde." }));
}
let lastHash = location.hash;
addEventListener("hashchange", () => {
  closeSheet();
  if (menu.open) menu.close();
  render();
  if (location.hash !== lastHash) window.scrollTo(0, 0);
  lastHash = location.hash;
});
render();

// Mode hors ligne (uniquement une fois l'appli en ligne, en https).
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
      // Vérifie s'il y a une mise à jour à chaque retour dans l'appli.
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
    })
    .catch(() => {});
}
