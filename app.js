"use strict";
// Mes comptes : tes activités, ce qu'elles rapportent et ce qu'elles coûtent.
// Règles de sécurité :
// - aucune donnée ne quitte l'appareil (pas de serveur, pas de statistiques, pas de code externe) ;
// - le texte saisi n'est jamais injecté en HTML (on crée les éléments un par un, jamais innerHTML) ;
// - tout ce qui est chargé (stockage ou import) est revérifié champ par champ.

const VERSION = "4.0.1";
const KEY = "monAppli.data";
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_CENTS = 10000000000; // 100 millions d'euros
const TYPE_KEYS = ["rev", "dep", "inv"];
const TYPE_LABEL = { rev: "Revenu", dep: "Dépense", inv: "Investissement" };
const COLORS = ["#2F8F6A", "#3D63B8", "#C9922A", "#C2543F", "#7A5BB5", "#1E8C96", "#9A6B4A", "#6B7A80"];
// Types d'activité, demandés à la création.
const KINDS = {
  service: { label: "Je gagne surtout", hint: "Uber, livraison, services : surtout des revenus, avec du matériel de temps en temps." },
  revente: { label: "J'achète pour revendre", hint: "Achat-revente, stock : tu investis, puis tu réinvestis une partie de ce que tu gagnes." },
  perso: { label: "Dépenses perso", hint: "Loyer, courses, abonnements : ce n'est pas une activité qui rapporte." },
};
// Taux URSSAF micro-entreprise 2026 (service-public.gouv.fr) : 12,3 % vente de marchandises, 21,2 % prestations BIC.
const TAX_PRESETS = [["0", "Pas concerné"], ["12.3", "Vente de marchandises (12,3 %)"], ["21.2", "Services, livraison (21,2 %)"], ["custom", "Autre taux"]];
// Activités principales (protégées) : couleurs premium.
const PREMIUM = {
  gold: { label: "Or", hex: "#B8901F", grad: "linear-gradient(135deg, #F7E7A1 0%, #D4AF37 45%, #9C7A1C 100%)" },
  silver: { label: "Argent", hex: "#8E9399", grad: "linear-gradient(135deg, #FAFBFC 0%, #C0C4C9 45%, #7D8288 100%)" },
  rose: { label: "Or rose", hex: "#B76E79", grad: "linear-gradient(135deg, #FBE3DC 0%, #E0A99E 45%, #A9636D 100%)" },
  ecaille: { label: "Écaille", hex: "#8A4F1D", grad: "radial-gradient(circle at 28% 30%, #F0B54E 0 16%, transparent 17%), radial-gradient(circle at 68% 62%, #2E170A 0 20%, transparent 21%), radial-gradient(circle at 38% 78%, #C9822F 0 13%, transparent 14%), radial-gradient(circle at 78% 22%, #3E2210 0 12%, transparent 13%), linear-gradient(135deg, #A9652A, #5A3214)" },
  saphir: { label: "Saphir", hex: "#1C4FD8", grad: "linear-gradient(135deg, #9CC2FF 0%, #2B63F0 45%, #0B2A80 100%)" },
};
const CONSEILLER_URL = "https://claude.ai/artifact/1kMWzyiGnuXj4VQra35V3a";
const PAYS = { "": "Non précisé", virement: "Virement", plateforme: "Versement de la plateforme", carte: "Carte", especes: "Espèces" };
const FREQS = { week: "Chaque semaine", month: "Chaque mois", year: "Chaque année" };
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
function secDot(sec, cls) {
  const d = colorDot(sec.color, cls);
  if (sec.premium && PREMIUM[sec.premium]) { d.style.background = PREMIUM[sec.premium].grad; d.classList.add("prem-dot"); }
  return d;
}
function pinIcon() {
  return s("svg", { class: "pin-ic", viewBox: "0 0 16 16", width: "14", height: "14", role: "img", "aria-label": "épinglée" },
    s("path", { d: "M6.6 9.4l2.8-2.8M7.2 4.6l1.1-1.1a2.6 2.6 0 013.7 3.7l-1.1 1.1M8.8 11.4l-1.1 1.1a2.6 2.6 0 01-3.7-3.7l1.1-1.1", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round" }));
}
function chatIcon() {
  return s("svg", { class: "m-svg", viewBox: "0 0 20 20", width: "18", height: "18", "aria-hidden": "true" },
    s("path", { d: "M4 4h12a1.5 1.5 0 011.5 1.5v7A1.5 1.5 0 0116 14H9l-4 3v-3H4a1.5 1.5 0 01-1.5-1.5v-7A1.5 1.5 0 014 4z", fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linejoin": "round" }));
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
const payOk = (v) => (typeof v === "string" && Object.keys(PAYS).includes(v) ? v : "");
// Nombre borné, arrondi à 1/precision près ; valeur par défaut si invalide.
function clampNum(v, min, max, def, precision) {
  const n = Number(v);
  if (v === null || v === undefined || v === "" || !Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n * precision) / precision));
}
const okCents = (v) => { const c = Math.round(Number(v)); return Number.isFinite(c) && c > 0 && c <= MAX_CENTS ? c : null; };

function clean(obj) {
  const d = { v: 4, sections: [], ops: [], pending: [], recurring: [], goals: [], notes: "", lastExport: null,
    settings: { savePct: 20, urssafFreq: "month", reinvestRevente: 30, reinvestService: 10 }, urssafPaid: [] };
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
      d.sections.push({ id: x.id, name, color: isColor(x.color) ? x.color : COLORS[0], notes: str(x.notes, 20000), pinned: x.pinned === true,
        kind: Object.keys(KINDS).includes(x.kind) ? x.kind : "service", rate: clampNum(x.rate, 0, 50, 0, 10), reinvest: clampNum(x.reinvest, 0, 100, 0, 1),
        premium: Object.keys(PREMIUM).includes(x.premium) ? x.premium : "", archived: x.archived === true });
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
      d.ops.push({ id, sectionId: o.sectionId, type: o.type, cents: c, date: o.date, label: str(o.label, 80).trim(), pay: payOk(o.pay), rec: okId(o.rec) ? o.rec : "", need: o.need === true && o.type !== "rev" });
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
  if (Array.isArray(obj.pending)) {
    for (const o of obj.pending.slice(0, 2000)) {
      if (!o || typeof o !== "object" || !ids.has(o.sectionId) || !TYPE_KEYS.includes(o.type) || !isDate(o.date)) continue;
      const c = okCents(o.cents);
      if (c === null) continue;
      d.pending.push({ id: okId(o.id) ? o.id : uid(), sectionId: o.sectionId, type: o.type, cents: c, date: o.date,
        expected: isDate(o.expected) ? o.expected : o.date, label: str(o.label, 80).trim(), pay: payOk(o.pay), need: o.need === true && o.type !== "rev" });
    }
  }
  if (Array.isArray(obj.recurring)) {
    for (const r of obj.recurring.slice(0, 300)) {
      if (!r || typeof r !== "object" || !okId(r.id) || !ids.has(r.sectionId) || !TYPE_KEYS.includes(r.type) || !isDate(r.next) || !Object.keys(FREQS).includes(r.freq)) continue;
      const c = okCents(r.cents);
      if (c === null) continue;
      d.recurring.push({ id: r.id, sectionId: r.sectionId, type: r.type, cents: c, freq: r.freq, next: r.next,
        day: clampNum(r.day, 1, 31, Number(r.next.slice(8)), 1), label: str(r.label, 80).trim(), paused: r.paused === true, need: r.need === true && r.type !== "rev" });
    }
  }
  const st = obj.settings && typeof obj.settings === "object" ? obj.settings : {};
  // Règles de réinvestissement automatiques (ajustées avec le conseiller, pas par l'utilisateur).
  d.settings = { savePct: clampNum(st.savePct, 0, 100, 20, 1), urssafFreq: st.urssafFreq === "quarter" ? "quarter" : "month",
    reinvestRevente: clampNum(st.reinvestRevente, 0, 100, 30, 1), reinvestService: clampNum(st.reinvestService, 0, 100, 10, 1) };
  if (Array.isArray(obj.urssafPaid)) {
    for (const u of obj.urssafPaid.slice(0, 500)) {
      if (!u || typeof u !== "object" || typeof u.period !== "string" || !/^\d{4}-(\d{2}|T[1-4])$/.test(u.period) || !isDate(u.date)) continue;
      const c = okCents(u.cents);
      if (c !== null) d.urssafPaid.push({ period: u.period, cents: c, date: u.date });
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

// ---------- Opérations récurrentes ----------
function addPeriod(iso, freq, day) {
  const d = dateOf(iso);
  if (freq === "week") d.setDate(d.getDate() + 7);
  else if (freq === "year") d.setFullYear(d.getFullYear() + 1);
  else { d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
  return isoOf(d);
}
// Ajoute toutes les échéances passées ou du jour qui n'ont pas encore été enregistrées.
function applyRecurring() {
  const today = todayISO();
  let added = 0;
  for (const r of data.recurring) {
    if (r.paused || !data.sections.some((x) => x.id === r.sectionId && !x.archived)) continue;
    let guard = 0;
    while (r.next <= today && guard++ < 400) {
      data.ops.push({ id: uid(), sectionId: r.sectionId, type: r.type, cents: r.cents, date: r.next, label: r.label, pay: "", rec: r.id, need: !!r.need });
      r.next = addPeriod(r.next, r.freq, r.day);
      added++;
    }
  }
  if (added) save();
  return added;
}
applyRecurring();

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
const rateOf = (id) => { const x = sectionById(id); return x ? x.rate : 0; };
// Réserve URSSAF : taux de l'activité appliqué à ce qui est encaissé.
const urssafOf = (ops) => Math.round(ops.reduce((a, o) => a + (o.type === "rev" ? (o.cents * rateOf(o.sectionId)) / 100 : 0), 0));
const payLabel = (p) => (p ? PAYS[p] : "");
const pctText = (n) => String(n).replace(".", ",") + " %";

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
  const t0 = performance.now(), dur = 900;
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
      tile("rev", "Revenus", t.rev, p && p.rev, true, t.net - urssafOf(scopeOps.filter(inPeriod))),
      tile("dep", "Dépenses", t.dep, p && p.dep, false),
      tile("inv", "Investi", t.inv, p && p.inv, null)),
  ];
}
// Net en poche : revenus − dépenses − investi − réserve URSSAF.
function tile(type, label, cents, prev, upIsGood, pocket) {
  return h("div", { class: "tile" },
    h("div", { class: "lab" }, h("span", { class: "swatch sw-" + type, "aria-hidden": "true" }), label),
    h("div", { class: "val num", text: money(cents) }),
    pocket === undefined ? null : h("div", { class: "pocket num " + tone(pocket), title: "Net en poche : après dépenses, investissements et URSSAF", text: "Net " + signed(pocket) }),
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
        h("span", { class: "cap-part" }, secDot(l.sec, "sw"), `${l.sec.name} ${signed(l.values[i])}`))));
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
    lines.map((l) => h("span", { class: "lg" }, secDot(l.sec, "sw"), l.sec.name))) : null;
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
function calendarBlock(ops, pend) {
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
  const expByDay = new Map();
  for (const p of pend || []) {
    if (!p.expected.startsWith(prefix)) continue;
    const d = Number(p.expected.slice(8));
    expByDay.set(d, (expByDay.get(d) || []).concat(p));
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
    const exp = expByDay.get(d) || [];
    const cls = "cal-day" + (x ? (net > 0 ? " pos" : net < 0 ? " neg" : " flat") : "") + (iso === today ? " today" : "");
    const cell = h("button", { type: "button", class: cls, "aria-pressed": "false", "aria-label": `${d} ${MONTHS_LONG[M]} : ${x ? signed(net) : "aucune opération"}${exp.length ? ", versement attendu" : ""}` },
      h("span", { class: "cal-n", text: String(d) }), x ? h("span", { class: "cal-v num", text: compact(net) }) : null,
      exp.length ? h("span", { class: "cal-exp", "aria-hidden": "true" }) : null);
    cell.addEventListener("click", () => {
      grid.querySelectorAll('[aria-pressed="true"]').forEach((b) => b.setAttribute("aria-pressed", "false"));
      cell.setAttribute("aria-pressed", "true");
      cap.textContent = (x
        ? `${arrowOf(net)}${d} ${MONTHS_LONG[M]} : ${signed(net)} (entrées ${money(x.rev)}, sorties ${money(x.out)}, ${x.n} opération${x.n > 1 ? "s" : ""})`
        : `${d} ${MONTHS_LONG[M]} : aucune opération.`)
        + (exp.length ? ` Versement attendu : ${exp.map((p) => money(p.cents) + (p.label ? " (" + p.label + ")" : "")).join(", ")}.` : "");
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
const PAGES = ["activites", "operations", "recurrent", "calendrier", "objectifs", "urssaf", "notes", "analyse", "sauvegarde"];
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
// Le Dashboard : l'entrée principale, avec le résultat du mois.
function dashLink(current) {
  const r = { from: isoOf(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), to: todayISO() };
  const net = totals(between(data.ops, r.from, r.to)).net;
  return h("a", { href: "#/", class: "m-dash", "aria-current": current ? "page" : null, onclick: () => { navDir = "fade"; menu.close(); } },
    h("span", { class: "m-dash-title", text: "Dashboard" }),
    h("span", { class: "m-dash-sub num", text: `${capFirst(MONTHS_LONG[new Date().getMonth()])} : ${arrowOf(net)}${signed(net)}` }));
}
function openMenu() {
  const r = currentRoute();
  const link = (href, label, current, extra, cls) => h("a", { href, class: "m-item" + (cls ? " " + cls : ""),
    "aria-current": current ? "page" : null, onclick: () => { navDir = "fade"; menu.close(); } }, extra || null, h("span", { text: label }));
  const acts = liveSecs().map((sec) => {
    const b = activityButton(sec, "m-item m-sub", [secDot(sec), h("span", { text: sec.name }), sec.pinned ? pinIcon() : null], "fade");
    if (r.page === "act" && r.sec.id === sec.id) b.setAttribute("aria-current", "page");
    return b;
  });
  const pend = data.pending.length;
  const taxed = data.sections.some((x) => x.rate > 0);
  // Sections : les chiffres, puis l'organisation, puis l'analyse, et l'URSSAF à part en bas.
  menu.replaceChildren(h("nav", { class: "drawer", "aria-label": "Menu" },
    h("div", { class: "drawer-head" },
      h("span", { class: "drawer-title", text: "Mes comptes" }),
      h("button", { type: "button", class: "round", "aria-label": "Fermer le menu", text: "✕", onclick: () => menu.close() })),
    h("p", { class: "m-tip", text: "Appui long sur une activité pour ses options." }),
    h("div", { class: "m-group", role: "group", "aria-label": "Mes chiffres" },
      dashLink(r.page === "dash"),
      link("#/activites", "Activités", r.page === "activites"),
      acts,
      link("#/recurrent", "Récurrent", r.page === "recurrent")),
    h("div", { class: "m-group", role: "group", "aria-label": "Organisation" },
      link("#/calendrier", "Calendrier", r.page === "calendrier"),
      link("#/objectifs", "Objectifs", r.page === "objectifs"),
      link("#/notes", "Notes", r.page === "notes")),
    h("div", { class: "m-group m-apart", role: "group", "aria-label": "Analyse et conseil" },
      link("#/analyse", "Analyse", r.page === "analyse", h("span", { class: "m-ico", "aria-hidden": "true", text: "✦" }), "m-analyse"),
      h("a", { class: "m-item m-advisor", href: CONSEILLER_URL, target: "_blank", rel: "noopener noreferrer" },
        chatIcon(), h("span", { text: "Conseiller IA" }))),
    taxed ? h("div", { class: "m-group", role: "group", "aria-label": "Obligations" }, link("#/urssaf", "URSSAF", r.page === "urssaf", null, "m-small")) : null,
    h("div", { class: "drawer-foot" },
      h("div", { class: "m-foot-row" },
        link("#/sauvegarde", "Sauvegarde et export", r.page === "sauvegarde", null, "m-small"),
        h("button", { type: "button", class: "btn primary m-new", text: "+ Opération",
          onclick: () => { menu.close(); opSheet(null, r.page === "act" ? r.sec.id : null); } })),
      h("p", { class: "m-version", text: "Version " + VERSION + (pend ? `, ${pend} opération${pend > 1 ? "s" : ""} à clarifier` : "") }))));
  if (!menu.open) menu.showModal();
}
menu.addEventListener("click", (e) => { if (e.target === menu) menu.close(); });

function pageHeader(title, right, dotSec, cls) {
  return [
    h("header", { class: "top" + (cls ? " " + cls : "") },
      h("div", { class: "top-left" },
        h("button", { type: "button", class: "burger", "aria-label": "Ouvrir le menu", "aria-haspopup": "dialog", onclick: openMenu },
          h("span"), h("span"), h("span")),
        h("h1", { class: "page-title" }, dotSec ? secDot(dotSec) : null, h("span", { text: title }))),
      right || null),
    h("div", { class: "brand-rule", "aria-hidden": "true" }),
  ];
}
function fab(sectionId) {
  return h("div", { class: "fab-zone" },
    h("button", { class: "fab", type: "button", text: "+ Opération", onclick: () => opSheet(null, sectionId) }),
    h("button", { class: "voice-ball", type: "button", "aria-label": "Parler à l'appli", onclick: voiceSheet }, micIcon(26)));
}
function archBtn() {
  const n = archivedSecs().length;
  return n ? h("button", { type: "button", class: "arch-btn", onclick: archivedSheet }, h("span", { text: "Activités archivées" }), h("span", { class: "arch-count", text: String(n) })) : null;
}
function firstActivityCard() {
  return h("div", { class: "empty" },
    h("p", { text: "Commence par créer tes activités : Uber, Vinted, achat-revente, dépenses perso… Chacune aura son propre tableau de bord." }),
    h("button", { class: "btn primary", type: "button", text: "Créer ma première activité", onclick: () => sectionSheet() }));
}

// Glisser vers la gauche : tableau de bord → activités épinglées (ou toutes s'il n'y en a pas).
const swipeOrder = () => { const live = liveSecs(), p = live.filter((x) => x.pinned); return p.length ? p : live; };
function pager(currentId) {
  const order = swipeOrder();
  if (!order.length) return null;
  const dots = [h("span", { class: "pg" + (currentId === null ? " on" : ""), title: "Dashboard" })];
  for (const sec of order) {
    const d = h("span", { class: "pg" + (currentId === sec.id ? " on" : ""), title: sec.name });
    if (currentId === sec.id) d.style.background = sec.color;
    dots.push(d);
  }
  return h("div", { class: "pager", "aria-hidden": "true" }, dots, h("span", { class: "pg-hint", text: currentId === null ? "Glisse vers la gauche pour tes activités" : "" }));
}
function swipeTarget(dir) {
  const r = currentRoute(), order = swipeOrder();
  if (!order.length) return null;
  if (r.page === "dash") return dir === 1 ? actHref(order[0]) : null;
  if (r.page !== "act" || r.tab !== "resume") return null;
  const i = order.findIndex((x) => x.id === r.sec.id);
  if (i === -1) return null;
  const j = i + dir;
  return j < 0 ? "#/" : j < order.length ? actHref(order[j]) : null;
}
function swipe(dir) { const target = swipeTarget(dir); if (target) go(target, dir === 1 ? "from-right" : "from-left"); }
// Glisser : la page suit le doigt, puis part doucement vers l'activité suivante (ou revient en place).
let tx = null, ty = 0, dragging = false, lastDx = 0;
const swipePage = () => { const r = currentRoute(); return r.page === "dash" || (r.page === "act" && r.tab === "resume"); };
document.addEventListener("touchstart", (e) => {
  tx = null; dragging = false; lastDx = 0;
  if (sheet.open || menu.open || e.touches.length !== 1 || !swipePage()) return;
  if (e.target.closest("input, textarea, select, .pins, .tabs, .chips, .chart svg")) return;
  tx = e.touches[0].clientX; ty = e.touches[0].clientY;
}, { passive: true });
document.addEventListener("touchmove", (e) => {
  if (tx === null) return;
  const dx = e.touches[0].clientX - tx, dy = e.touches[0].clientY - ty;
  if (!dragging) {
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
    if (Math.abs(dy) > Math.abs(dx) * 0.8) { tx = null; return; }
    dragging = true;
    app.classList.remove("in-left", "in-right", "in-fade", "in-from-left", "in-from-right");
    app.style.transition = "none";
  }
  const has = !!swipeTarget(dx < 0 ? 1 : -1);
  lastDx = has ? dx : dx * 0.22; // résistance quand il n'y a rien de ce côté
  app.style.transform = `translate3d(${lastDx}px,0,0)`;
  app.style.opacity = String(1 - Math.min(0.4, Math.abs(lastDx) / 800));
}, { passive: true });
function endSwipe() {
  if (tx === null) return;
  tx = null;
  if (!dragging) return;
  dragging = false;
  const dir = lastDx < 0 ? 1 : -1, target = swipeTarget(dir), W = window.innerWidth;
  if (REDUCED) { app.style.transform = ""; app.style.opacity = ""; if (target && Math.abs(lastDx) > W * 0.25) swipe(dir); return; }
  if (target && Math.abs(lastDx) > Math.min(110, W * 0.28)) {
    app.style.transition = "transform .32s cubic-bezier(.4,0,.2,1), opacity .32s ease";
    app.style.transform = `translate3d(${dir === 1 ? -W : W}px,0,0)`;
    app.style.opacity = "0";
    setTimeout(() => {
      app.style.transition = "none"; app.style.transform = ""; app.style.opacity = "";
      go(target, dir === 1 ? "from-right" : "from-left");
    }, 320);
  } else {
    app.style.transition = "transform .45s cubic-bezier(.2,.9,.25,1), opacity .45s ease";
    app.style.transform = ""; app.style.opacity = "";
    setTimeout(() => { app.style.transition = ""; }, 460);
  }
}
document.addEventListener("touchend", endSwipe, { passive: true });
document.addEventListener("touchcancel", endSwipe, { passive: true });

// ---------- Tableau de bord ----------
function dashView() {
  const view = [...pageHeader("Dashboard", null, null, "top-dash"), pager(null), pendingChip(null), backupBanner()];
  if (data.sections.length === 0) { view.push(firstActivityCard(), h("div", { class: "fab-zone" }, h("button", { class: "voice-ball", type: "button", "aria-label": "Parler à l'appli", onclick: voiceSheet }, micIcon(26)))); return view; }
  view.push(periodControl(), ...heroBlock(data.ops), repartitionBlock(data.ops), lineChart(data.ops, liveSecs()));
  const pinned = liveSecs().filter((x) => x.pinned);
  view.push(h("h2", { class: "sec", text: "Épinglées" }));
  if (!pinned.length) {
    view.push(h("p", { class: "lead", text: "Appuie longuement sur une activité pour l'épingler ici, puis glisse vers la gauche pour passer de l'une à l'autre." }));
  } else {
    view.push(h("div", { class: "pins" }, pinned.map((sec) => {
      const t = totals(opsOf(sec.id).filter(inPeriod));
      const card = activityButton(sec, "pin", [
        h("span", { class: "pin-name", text: sec.name }),
        h("span", { class: "pin-val num " + tone(t.net), text: arrowOf(t.net) + signed(t.net) }),
        h("span", { class: "pin-sub", text: periodText() + (sec.rate ? `, net en poche ${signed(t.net - urssafOf(opsOf(sec.id).filter(inPeriod)))}` : "") })]);
      card.style.borderTopColor = sec.color;
      if (sec.premium && PREMIUM[sec.premium]) { card.classList.add("premium"); card.style.setProperty("--premium", PREMIUM[sec.premium].grad); }
      return card;
    })));
  }
  view.push(forecastBlock());
  view.push(fab(null));
  return view;
}

// ---------- Activités ----------
function activitiesView() {
  const view = [...pageHeader("Activités"), periodControl()];
  if (liveSecs().length === 0) { view.push(firstActivityCard()); if (archivedSecs().length) view.push(archBtn()); return view; }
  view.push(h("div", { class: "group" }, liveSecs().map((sec) => {
    const t = totals(opsOf(sec.id).filter(inPeriod));
    return activityButton(sec, "row", [
      secDot(sec),
      h("span", { class: "main" }, h("span", { class: "name" }, sec.name, sec.pinned ? pinIcon() : null),
        h("span", { class: "sub num", text: KINDS[sec.kind].label + (sec.rate ? `, URSSAF ${pctText(sec.rate)}` : "") })),
      h("span", { class: "amt num " + tone(t.net), text: arrowOf(t.net) + signed(t.net) }),
      h("span", { class: "chev", "aria-hidden": "true", text: "›" })]);
  })));
  view.push(h("p", { class: "foot", text: "Appui long sur une activité, puis relâche : épingler, ajouter une opération, modifier, supprimer." }));
  view.push(h("a", { class: "all-ops", href: "#/operations", text: "Voir toutes les opérations ›" }));
  view.push(h("button", { class: "add-act", type: "button", text: "Ajouter une activité", onclick: () => sectionSheet() }));
  view.push(archBtn());
  view.push(fab(null));
  return view;
}

// ---------- Opérations (toutes activités) ----------
let opsFilter = "all";
function operationsView() {
  const view = [...pageHeader("Opérations"), pendingChip(null)];
  if (data.sections.length === 0) { view.push(firstActivityCard()); return view; }
  if (opsFilter !== "all" && !sectionById(opsFilter)) opsFilter = "all";
  view.push(periodControl());
  view.push(h("div", { class: "chips", role: "group", "aria-label": "Filtrer par activité" },
    h("button", { type: "button", class: "chip", "aria-pressed": String(opsFilter === "all"), text: "Toutes", onclick: () => { opsFilter = "all"; render("fade"); } }),
    liveSecs().map((sec) => h("button", { type: "button", class: "chip", "aria-pressed": String(opsFilter === sec.id),
      onclick: () => { opsFilter = sec.id; render("fade"); } }, secDot(sec, "sw"), sec.name))));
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
      showSection && sec ? secDot(sec) : null,
      h("span", { class: "main" },
        h("span", { class: "name" }, h("span", { class: "tag tag-" + o.type, text: TYPE_LABEL[o.type] }), o.need ? h("span", { class: "tag tag-need", text: "Obligatoire" }) : null, o.label || ""),
        h("span", { class: "sub", text: [niceDate(o.date), showSection && sec ? sec.name : "", payLabel(o.pay), o.rec ? "récurrent" : ""].filter(Boolean).join(", ") })),
      h("span", { class: "amt num " + cls, text: signed(sign) })));
  }
  if (sorted.length > 300) out.push(h("p", { class: "foot", text: "Seules les 300 opérations les plus récentes sont affichées." }));
  return out;
}

// ---------- Calendrier ----------
function calendarView() {
  const view = [...pageHeader("Calendrier"), pendingChip(null),
    h("p", { class: "lead", text: "Vert : le jour t'a rapporté de l'argent. Rouge : il t'en a coûté. Point bleu : un versement est attendu." }),
    calendarBlock(data.ops, pendingList(null))];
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
  const range = h("input", { type: "range", min: "0", max: "60", step: "5", value: String(data.settings.savePct), "aria-label": "Part de ton reste à épargner" });
  const out = h("strong", { class: "num", text: data.settings.savePct + " %" });
  range.addEventListener("input", () => { out.textContent = range.value + " %"; });
  range.addEventListener("change", () => { data.settings.savePct = clampNum(range.value, 0, 100, 20, 1); save(); toast("Part d'épargne : " + data.settings.savePct + " %"); });
  const view = [...pageHeader("Objectifs"), h("p", { class: "lead", text: "Fixe un montant et une date : l'appli te dit combien mettre de côté chaque mois." }),
    h("section", { class: "card" }, h("div", { class: "field" }, h("span", { text: "Part de ce qui te reste à mettre de côté chaque mois" }), h("div", { class: "range" }, range, out)),
      h("p", { class: "hint", text: "Utilisée dans « Ce que tu peux garder », sur le dashboard." }))];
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
    view.push(h("div", { class: "group" }, liveSecs().map((sec) => {
      const first = (sec.notes || "").split("\n").find((l) => l.trim()) || "Aucune note pour l'instant";
      return h("a", { class: "row", href: actHref(sec, "notes") }, secDot(sec),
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
  const t = { rev: 0, dep: 0, inv: 0, net: 0, urs: 0 };
  for (const m of months) { const o = between(ops, m.from, m.to), x = totals(o); t.rev += x.rev; t.dep += x.dep; t.inv += x.inv; t.net += x.net; t.urs += urssafOf(o); }
  for (const k of Object.keys(t)) t[k] = Math.round(t[k] / months.length);
  return t;
}
// Données envoyées au conseiller, notes comprises, pour qu'il comprenne ton contexte.
function advisorPayload() {
  return JSON.stringify({ app: "monAppli", version: VERSION, exporteLe: new Date().toISOString(), data });
}
function summaryText() {
  const months = monthsBack(6, false).reverse();
  const lines = ["Résumé de mes comptes (appli Mes comptes), en euros :"];
  for (const sec of data.sections) {
    lines.push(`\nActivité ${sec.name} (${KINDS[sec.kind].label}, URSSAF ${pctText(sec.rate)}) :`);
    for (const m of months) {
      const t = totals(between(opsOf(sec.id), m.from, m.to));
      lines.push(`- ${m.name} : revenus ${money(t.rev)}, dépenses ${money(t.dep)}, investi ${money(t.inv)}, bénéfice ${signed(t.net)}, réserve URSSAF ${money(urssafOf(between(opsOf(sec.id), m.from, m.to)))}`);
    }
  }
  if (data.goals.length) {
    lines.push("\nObjectifs :");
    for (const g of data.goals) { const st = goalStats(g); lines.push(`- ${g.name} : ${money(st.saved)} sur ${money(g.target)} d'ici le ${longDate(g.deadline)}`); }
  }
  if (data.pending.length) {
    lines.push("\nArgent pas encore reçu :");
    for (const p of data.pending) { const sec = sectionById(p.sectionId); lines.push(`- ${sec ? sec.name : ""} : ${money(p.cents)} prévu le ${longDate(p.expected)}`); }
  }
  if (data.recurring.length) {
    lines.push("\nOpérations récurrentes :");
    for (const r of data.recurring) lines.push(`- ${r.label} : ${TYPE_LABEL[r.type].toLowerCase()} de ${money(r.cents)}, ${FREQS[r.freq].toLowerCase()}${r.paused ? " (en pause)" : ""}`);
  }
  lines.push("\nMa question : ");
  return lines.join("\n");
}
function analysisView() {
  const view = [...pageHeader("Analyse", null, null, "top-analyse"),
    h("p", { class: "lead", text: "Ton bilan, calculé à partir de tes chiffres, directement sur ton téléphone." })];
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
        a.urs ? h("div", null, h("span", { text: "Réserve URSSAF" }), h("strong", { text: money(a.urs) })) : null,
        h("div", { class: "an-total" }, h("span", { text: "Reste à toi" }), h("strong", { class: tone(a.net - a.urs), text: arrowOf(a.net - a.urs) + signed(a.net - a.urs) }))),
      deltaChip(a.net, b.net, true, "les 3 mois d'avant")));
    const base = Math.max(0, a.net - a.urs);
    const goalsMonthly = data.goals.reduce((acc, g) => { const st = goalStats(g); return acc + (st.left > 0 ? st.perMonth : 0); }, 0);
    view.push(h("section", { class: "card an" },
      h("div", { class: "card-head" }, h("h2", { text: "Combien dépenser et épargner" })),
      base === 0 ? h("p", { class: "loss", text: "▼ Ton bénéfice moyen est nul ou négatif : priorité à réduire les dépenses avant d'épargner." })
        : h("div", { class: "an-rows num" },
          h("div", null, h("span", { text: "Essentiel (50 %)" }), h("strong", { text: money(Math.round(base * 0.5)) })),
          h("div", null, h("span", { text: "Envies (30 %)" }), h("strong", { text: money(Math.round(base * 0.3)) })),
          h("div", { class: "an-total" }, h("span", { text: "Épargne (20 %)" }), h("strong", { class: "gain", text: money(Math.round(base * 0.2)) }))),
      h("p", { class: "muted small", text: "Repère courant (règle 50/30/20) appliqué à ton bénéfice moyen, réserve URSSAF déjà retirée. Ce n'est pas un conseil financier personnalisé." }),
      goalsMonthly > 0 ? h("p", { class: goalsMonthly <= base * 0.2 ? "gain" : "loss",
        text: `${goalsMonthly <= base * 0.2 ? "▲" : "▼"} Tes objectifs demandent ${money(goalsMonthly)} par mois : ${goalsMonthly <= base * 0.2 ? "c'est dans ta capacité d'épargne." : "c'est plus que ta capacité d'épargne estimée."}` }) : null));
    view.push(h("section", { class: "card an" },
      h("div", { class: "card-head" }, h("h2", { text: "Tes activités sur 3 mois" })),
      h("div", { class: "group flat" }, liveSecs()
        .map((sec) => ({ sec, t: totals(opsOf(sec.id).filter((o) => o.date >= last3[2].from && o.date <= last3[0].to)) }))
        .sort((x, y) => y.t.net - x.t.net)
        .map(({ sec, t }) => h("div", { class: "row static" }, secDot(sec),
          h("span", { class: "main" }, h("span", { class: "name", text: sec.name }),
            h("span", { class: "sub", text: t.rev ? `Marge : ${Math.round((t.net / t.rev) * 100)} % de ce qui entre` : "Pas de revenus sur 3 mois" })),
          h("span", { class: "amt num " + tone(t.net), text: arrowOf(t.net) + signed(t.net) }))))));
  }
  const copied = h("p", { class: "saved", "aria-live": "polite" });
  view.push(h("section", { class: "card an ask" },
    h("div", { class: "card-head" }, h("h2", { text: "Ton conseiller IA" })),
    h("p", { text: "Pose tes questions à l'écrit ou à la voix, envoie la photo d'une fiche de paie, demande une analyse complète : ton conseiller répond avec tes vrais chiffres." }),
    h("p", { class: "muted small", text: "1. Copie tes données. 2. Ouvre le conseiller. 3. Colle-les dans « Mes données ». Tes notes sont incluses, pour qu'il comprenne ton contexte (mois sans travail, difficultés…). À refaire quand tu veux un conseil à jour." }),
    h("div", { class: "btns" },
      h("button", { class: "btn primary", type: "button", text: "Copier mes données pour le conseiller", onclick: async () => {
        try { await navigator.clipboard.writeText(advisorPayload()); copied.textContent = "Données copiées. Ouvre le conseiller et colle-les dans « Mes données »."; }
        catch (e) { copied.textContent = "La copie a été refusée par le téléphone."; }
      } }),
      h("a", { class: "btn", href: CONSEILLER_URL, target: "_blank", rel: "noopener noreferrer", text: "Ouvrir le conseiller" })),
    copied));
  return view;
}

// ---------- Sauvegarde ----------
function backupView() {
  return [...pageHeader("Sauvegarde et export"),
    h("section", { class: "card backup" },
      h("div", { class: "card-head" }, h("h2", { text: "Sauvegarde" })),
      h("p", { text: "Tes données restent uniquement sur cet appareil. Une sauvegarde de temps en temps te protège si tu changes de téléphone, et sert à passer tes données du téléphone au PC." }),
      h("p", { text: data.lastExport ? `Dernière sauvegarde : ${niceDate(data.lastExport)}.` : "Aucune sauvegarde pour l'instant." }),
      h("div", { class: "btns" },
        h("button", { class: "btn primary", type: "button", text: "Sauvegarder", onclick: exportData }),
        h("label", { class: "btn" }, "Restaurer",
          h("input", { type: "file", accept: "application/json,.json", hidden: true, onchange: importData })))),
    h("section", { class: "card backup" },
      h("div", { class: "card-head" }, h("h2", { text: "Export tableur" })),
      h("p", { text: "Toutes tes opérations dans un fichier à ouvrir avec Excel, Numbers ou Google Sheets : pratique pour ta déclaration ou un comptable." }),
      h("div", { class: "btns" }, h("button", { class: "btn primary", type: "button", text: "Exporter en tableur", onclick: exportCSV })))];
}

// ---------- Une activité ----------
function activityView(sec, tab) {
  const all = opsOf(sec.id);
  const pinBtn = h("button", { class: "link" + (sec.pinned ? " on" : ""), type: "button", "aria-pressed": String(sec.pinned),
    text: sec.pinned ? "Épinglée" : "Épingler", onclick: () => { sec.pinned = !sec.pinned; save(); render("fade"); toast(sec.pinned ? "Activité épinglée" : "Activité désépinglée"); } });
  const view = [
    h("a", { class: "crumb", href: "#/activites", onclick: () => { navDir = "right"; }, text: "‹ Activités" }),
    ...pageHeader(sec.name, h("div", { class: "top-actions" }, pinBtn,
      h("button", { class: "link", type: "button", text: "Modifier", onclick: () => sectionSheet(sec) })), sec),
    tab === "resume" && !sec.archived ? pager(sec.id) : null,
    sec.archived ? h("div", { class: "banner", role: "status" }, h("span", { text: "Activité archivée : elle n'apparaît plus dans tes listes." }),
      h("button", { class: "link", type: "button", text: "Relancer", onclick: () => reviveSection(sec) })) : null,
    pendingChip(sec.id),
    h("nav", { class: "tabs act-tabs", "aria-label": "Sections de l'activité" },
      ACT_TABS.map(([k, label]) => h("a", { href: actHref(sec, k), "aria-current": k === tab ? "page" : null, text: label, onclick: () => { navDir = "fade"; } }))),
  ];
  if (tab === "resume") {
    view.push(periodControl(), ...heroBlock(all));
    if (sec.kind !== "perso") view.push(repartitionBlock(all), verdictBlock(all));
    view.push(lineChart(all, null));
  } else if (tab === "jours") view.push(calendarBlock(all, pendingList(sec.id)));
  else if (tab === "operations") view.push(periodControl(), ...opsList(all, sec.id, false));
  else view.push(...notesBlock(() => sec.notes, (v) => { sec.notes = v; }, null));
  if (tab !== "notes") view.push(fab(sec.id));
  return view;
}

// ---------- Appui long (comme sur les applis de l'iPhone) ----------
function longPress(el, fn) {
  // Appui long : l'élément se marque pendant l'appui, et les options s'ouvrent quand on relâche (jamais avant).
  let timer = null, armed = false, touching = false, sx = 0, sy = 0, block = 0;
  const reset = () => { if (timer) clearTimeout(timer); timer = null; el.classList.remove("pressing"); };
  el.addEventListener("touchstart", (e) => {
    touching = true; armed = false;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    timer = setTimeout(() => { timer = null; armed = true; el.classList.add("pressing"); }, 450);
  }, { passive: true });
  el.addEventListener("touchmove", (e) => {
    const t = e.touches[0];
    if (Math.abs(t.clientX - sx) > 10 || Math.abs(t.clientY - sy) > 10) { reset(); armed = false; }
  }, { passive: true });
  el.addEventListener("touchend", (e) => {
    const was = armed;
    reset(); touching = false; armed = false;
    if (was) { e.preventDefault(); block = Date.now(); fn(); }
  });
  el.addEventListener("touchcancel", () => { reset(); touching = false; armed = false; });
  el.addEventListener("click", (e) => { if (Date.now() - block < 600) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  el.addEventListener("contextmenu", (e) => { e.preventDefault(); if (!touching) fn(); });
}
// Bouton d'activité : toucher pour ouvrir, appui long pour les options.
function activityButton(sec, cls, kids, dir) {
  const b = h("button", { type: "button", class: cls, onclick: () => { if (menu.open) menu.close(); go(actHref(sec), dir || "from-right"); } }, kids);
  longPress(b, () => (b.closest("#menu") ? menuActions(sec, b) : actionSheet(sec)));
  return b;
}
// Options directement dans le menu, sous l'activité appuyée.
function menuActions(sec, anchor) {
  const nav = menu.querySelector(".drawer");
  const old = nav && nav.querySelector(".m-ctx");
  if (old) { const same = old.dataset.id === sec.id; old.remove(); if (same) return; }
  const t = totals(opsOf(sec.id).filter(inPeriod));
  const a = (label, fn, cls) => h("button", { type: "button", class: "m-ctx-btn" + (cls ? " " + cls : ""), text: label, onclick: fn });
  const box = h("div", { class: "m-ctx", role: "group", "aria-label": "Options de " + sec.name, "data-id": sec.id },
    h("div", { class: "m-ctx-head" }, h("span", { text: periodTitle() }), h("strong", { class: "num " + tone(t.net), text: arrowOf(t.net) + signed(t.net) })),
    a("+ Ajouter une opération", () => { menu.close(); opSheet(null, sec.id); }),
    a("Voir le détail", () => { menu.close(); go(actHref(sec), "fade"); }),
    a("Modifier : nom, couleur, type", () => { menu.close(); sectionSheet(sec); }),
    a(sec.pinned ? "Désépingler du dashboard" : "Épingler sur le dashboard", () => {
      sec.pinned = !sec.pinned; save(); render("fade"); toast(sec.pinned ? "Activité épinglée" : "Activité désépinglée"); openMenu();
    }),
    a("Archiver (garder l'historique)", () => archiveSection(sec)),
    a(sec.premium ? "Supprimer (activité protégée)" : "Supprimer l'activité", () => { menu.close(); deleteSection(sec); }, "danger"));
  anchor.after(box);
}
function actionSheet(sec) {
  if (menu.open) menu.close();
  const t = totals(opsOf(sec.id).filter(inPeriod));
  const act = (label, fn, cls) => h("button", { type: "button", class: "act-item" + (cls ? " " + cls : ""), text: label, onclick: () => { closeSheet(); fn(); } });
  openSheet(h("div", { class: "actions" },
    h("div", { class: "act-head" }, secDot(sec), h("strong", { text: sec.name }), h("span", { class: "num " + tone(t.net), text: signed(t.net) })),
    act("+ Ajouter une opération", () => opSheet(null, sec.id)),
    act(sec.pinned ? "Désépingler du dashboard" : "Épingler sur le dashboard", () => {
      sec.pinned = !sec.pinned; save(); render("fade"); toast(sec.pinned ? "Activité épinglée" : "Activité désépinglée");
    }),
    act("Modifier (nom, couleur, type, URSSAF)", () => sectionSheet(sec)),
    act("Voir les opérations", () => go(actHref(sec, "operations"), "left")),
    act("Archiver (garder l'historique, retirer de l'écran)", () => archiveSection(sec)),
    act(sec.premium ? "Supprimer (activité protégée)" : "Supprimer l'activité", () => deleteSection(sec), "danger"),
    act("Annuler", () => {}, "cancel")));
}
function deleteSection(sec) {
  const n = opsOf(sec.id).length;
  if (sec.premium) {
    if (!confirm(`Veux-tu réellement supprimer « ${sec.name} » ? C'est une activité principale protégée.`)) return;
    if (!confirm(`Es-tu vraiment sûr ? Ses ${n} opération${n > 1 ? "s" : ""} seront définitivement perdues, sauf si tu as une sauvegarde.`)) return;
  } else if (!confirm(`Supprimer « ${sec.name} » et ses ${n} opération${n > 1 ? "s" : ""} ? C'est définitif, sauf si tu as une sauvegarde.`)) return;
  data.sections = data.sections.filter((x) => x.id !== sec.id);
  data.ops = data.ops.filter((x) => x.sectionId !== sec.id);
  data.pending = data.pending.filter((x) => x.sectionId !== sec.id);
  data.recurring = data.recurring.filter((x) => x.sectionId !== sec.id);
  save(); closeSheet(); toast("Activité supprimée");
  const r = currentRoute();
  if (r.page === "act") go("#/activites", "right"); else render("fade");
}

// ---------- Ce que tu peux garder ----------
// Méthode « se payer en premier » : obligations (URSSAF) et frais d'abord, puis réinvestissement automatique
// selon le type d'activité, puis épargne, et le reste se dépense sans culpabilité.
const reinvestPct = (sec) => (sec.kind === "revente" ? data.settings.reinvestRevente : sec.kind === "service" ? data.settings.reinvestService : 0);
// Encaissé − sorties − réserve URSSAF = reste à toi ; puis réinvestissement, épargne et argent dépensable.
function repartitionBlock(scopeOps) {
  const ops = scopeOps.filter(inPeriod);
  const t = totals(ops);
  if (!t.rev && !t.dep && !t.inv) return null;
  const urs = urssafOf(ops);
  const needs = ops.filter((o) => o.need && o.type !== "rev").reduce((a, o) => a + o.cents, 0);
  const left = t.net - urs;
  let reinv = 0;
  for (const sec of data.sections) {
    const pct = reinvestPct(sec);
    if (!pct) continue;
    const so = ops.filter((o) => o.sectionId === sec.id);
    const after = totals(so).net - urssafOf(so);
    if (after > 0) reinv += Math.round((after * pct) / 100);
  }
  reinv = Math.min(reinv, Math.max(0, left));
  const base = Math.max(0, left - reinv);
  const saveAmt = Math.round((base * data.settings.savePct) / 100);
  const spend = base - saveAmt;
  const line = (label, value, cls) => h("div", { class: cls || "" }, h("span", { text: label }), h("strong", { class: "num", text: value }));
  const rows = h("div", { class: "an-rows num" },
    line("Encaissé", money(t.rev)),
    needs ? line("Besoins obligatoires", "−" + money(needs)) : null,
    line(needs ? "Autres dépenses et investissements" : "Dépenses et investissements", (t.dep + t.inv - needs ? "−" : "") + money(t.dep + t.inv - needs)),
    urs ? line("Réserve URSSAF", "−" + money(urs)) : null,
    h("div", { class: "an-total" }, h("span", { text: "Reste à toi" }), h("strong", { class: "num " + tone(left), text: arrowOf(left) + signed(left) })));
  const card = h("section", { class: "card rep" }, h("div", { class: "card-head" }, h("h2", { text: "Ce que tu peux garder" })), rows);
  if (left <= 0) {
    card.append(h("p", { class: "loss small", text: `▼ Rien à répartir ${periodText()} : tes sorties${urs ? " et la réserve URSSAF" : ""} dépassent ce que tu as encaissé.` }));
    return card;
  }
  const parts = [["reinv", "À réinvestir", reinv], ["save", `À épargner (${data.settings.savePct} %)`, saveAmt], ["spend", "Tu peux dépenser", spend]].filter((x) => x[2] > 0);
  card.append(h("div", { class: "split", "aria-hidden": "true" }, parts.map(([k, , v]) => { const sp = h("span", { class: "sp-" + k }); sp.style.flexGrow = String(v); return sp; })));
  card.append(h("div", { class: "split-legend" }, parts.map(([k, label, v]) =>
    h("div", { class: "sl" }, h("span", { class: "sl-dot sp-" + k, "aria-hidden": "true" }), h("span", { text: label }), h("strong", { class: "num" + (k === "spend" ? " gain" : ""), text: money(v) })))));
  if (t.rev > 0) {
    const per = (v) => Math.round((Math.max(0, v) / t.rev) * 100);
    const bits = [urs ? `${per(urs)} € d'URSSAF` : "", t.dep + t.inv ? `${per(t.dep + t.inv)} € de frais` : "", reinv ? `${per(reinv)} € à réinvestir` : "",
      saveAmt ? `${per(saveAmt)} € d'épargne` : "", `${per(spend)} € pour toi`].filter(Boolean);
    card.append(h("p", { class: "per100", text: "Sur 100 € encaissés : " + bits.join(", ") + "." }));
  }
  card.append(h("p", { class: "hint rules", text: `Règles automatiques : ${data.settings.reinvestRevente} % du bénéfice d'achat-revente et ${data.settings.reinvestService} % de celui des services sont réinvestis, puis ${data.settings.savePct} % du reste est épargné. Ton conseiller te dira quand les ajuster.` }));
  return card;
}

// ---------- Opérations à clarifier (argent pas encore reçu) ----------
function pendingList(secId) {
  return data.pending.filter((p) => !secId || p.sectionId === secId).sort((a, b) => (a.expected < b.expected ? -1 : 1));
}
function pendingChip(secId) {
  const list = pendingList(secId);
  if (!list.length) return null;
  const late = list.filter((p) => p.expected < todayISO()).length;
  return h("button", { type: "button", class: "pending-chip" + (late ? " late" : ""), onclick: () => pendingSheet(secId) },
    h("span", { class: "pc-dot", "aria-hidden": "true" }),
    `${list.length} opération${list.length > 1 ? "s" : ""} à clarifier` + (late ? `, dont ${late} en retard` : ""));
}
function pendingSheet(secId) {
  const list = pendingList(secId);
  if (!list.length) { closeSheet(); return; }
  const today = todayISO();
  openSheet(h("div", null,
    h("h2", { id: "sheet-title", text: "À clarifier" }),
    h("p", { class: "hint", text: "Argent annoncé mais pas encore reçu. Il ne compte dans tes résultats que le jour où tu le reçois." }),
    h("div", { class: "group" }, list.map((p) => {
      const sec = sectionById(p.sectionId);
      const late = p.expected < today;
      return h("div", { class: "row static pend" },
        h("span", { class: "main" },
          h("span", { class: "name" }, h("span", { class: "tag tag-" + p.type, text: TYPE_LABEL[p.type] }), p.label || (sec ? sec.name : "")),
          h("span", { class: "sub" + (late ? " loss" : ""), text: `${sec ? sec.name + ", " : ""}prévu le ${niceDate(p.expected)}${late ? " (en retard)" : ""}` }),
          h("span", { class: "pend-btns" },
            h("button", { type: "button", class: "btn primary small-btn", text: "Reçu", onclick: () => receiveSheet(p, secId) }),
            h("button", { type: "button", class: "btn small-btn", text: "Modifier", onclick: () => opSheet(p) }),
            h("button", { type: "button", class: "btn danger small-btn", text: "Annulé", onclick: () => {
              if (!confirm("Cette opération n'aura pas lieu (vente annulée, litige perdu…) ? Elle sera retirée.")) return;
              data.pending = data.pending.filter((x) => x !== p); save(); render("fade"); toast("Opération retirée"); pendingSheet(secId);
            } }))),
        h("span", { class: "amt num", text: money(p.cents) }));
    })),
    h("div", { class: "btns sheet-close" }, h("button", { class: "btn", type: "button", text: "Fermer", onclick: closeSheet }))));
}
function receiveSheet(p, secId) {
  const err = h("p", { class: "err", role: "alert" });
  const amount = h("input", { class: "amount num", inputmode: "decimal", autocomplete: "off", "aria-label": "Montant reçu", value: amountText(p.cents) });
  const date = h("input", { type: "date", value: todayISO(), max: "2100-12-31", min: "2000-01-01" });
  const pay = paySelect(p.pay || "plateforme");
  const form = formWith(err,
    h("h2", { id: "sheet-title", text: "Argent reçu" }),
    h("p", { class: "hint", text: "Si tu as reçu moins que prévu (litige, frais de retour), corrige le montant." }),
    h("label", { class: "field" }, h("span", { text: "Montant reçu" }), amount), err,
    h("label", { class: "field" }, h("span", { text: "Reçu le" }), date),
    h("label", { class: "field" }, h("span", { text: "Moyen de paiement" }), pay),
    sheetButtons("Confirmer"));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const c = parseAmount(amount.value);
    if (c === null) { err.textContent = "Indique le montant reçu, supérieur à 0."; amount.focus(); return; }
    if (!isDate(date.value)) { err.textContent = "Choisis une date."; return; }
    data.pending = data.pending.filter((x) => x !== p);
    data.ops.push({ id: p.id, sectionId: p.sectionId, type: p.type, cents: c, date: date.value, label: p.label, pay: pay.value, rec: "", need: !!p.need });
    if (!save()) { err.textContent = "Impossible d'enregistrer : stockage plein ou bloqué."; return; }
    render("fade"); toast(`${money(c)} reçus`);
    if (pendingList(secId).length) pendingSheet(secId); else closeSheet();
  });
  openSheet(form);
}
function paySelect(value) {
  const sel = h("select", { "aria-label": "Moyen de paiement" }, Object.entries(PAYS).map(([k, label]) => h("option", { value: k, text: label })));
  sel.value = value || "";
  return sel;
}

// ---------- Récurrent : abonnements, loyer, salaire… ----------
const monthlyEq = (r) => (r.freq === "week" ? Math.round((r.cents * 52) / 12) : r.freq === "year" ? Math.round(r.cents / 12) : r.cents);
function recurringView() {
  const view = [...pageHeader("Récurrent"), h("p", { class: "lead", text: "Abonnements, loyer, forfait, salaire… Ajoute-les une fois : ils s'enregistrent tout seuls à chaque échéance." })];
  if (!data.sections.length) { view.push(firstActivityCard()); return view; }
  if (!data.recurring.length) {
    view.push(h("div", { class: "empty" }, h("p", { text: "Rien pour l'instant. Astuce : crée une activité « Dépenses perso » pour ton loyer et tes abonnements." }),
      h("button", { class: "btn primary", type: "button", text: "Ajouter une opération récurrente", onclick: () => recurringSheet() })));
    return view;
  }
  const active = data.recurring.filter((r) => !r.paused);
  const out = active.filter((r) => r.type !== "rev").reduce((a, r) => a + monthlyEq(r), 0);
  const inn = active.filter((r) => r.type === "rev").reduce((a, r) => a + monthlyEq(r), 0);
  const outNeed = active.filter((r) => r.type !== "rev" && r.need).reduce((a, r) => a + monthlyEq(r), 0);
  view.push(h("div", { class: "tiles two" },
    h("div", { class: "tile" }, h("div", { class: "lab", text: "Sorties fixes" }), h("div", { class: "val num loss", text: "−" + money(out) }), h("span", { class: "delta flat", text: outNeed ? `par mois, dont ${money(outNeed)} obligatoires` : "par mois" })),
    h("div", { class: "tile" }, h("div", { class: "lab", text: "Entrées fixes" }), h("div", { class: "val num gain", text: "+" + money(inn) }), h("span", { class: "delta flat", text: "par mois" }))));
  view.push(h("div", { class: "group" }, [...data.recurring].sort((a, b) => (a.next < b.next ? -1 : 1)).map((r) => {
    const sec = sectionById(r.sectionId);
    const sign = r.type === "rev" ? r.cents : -r.cents;
    return h("button", { type: "button", class: "row" + (r.paused ? " paused" : ""), onclick: () => recurringSheet(r) },
      sec ? secDot(sec) : null,
      h("span", { class: "main" }, h("span", { class: "name" }, r.need ? h("span", { class: "tag tag-need", text: "Obligatoire" }) : null, r.label || (sec ? sec.name : "")),
        h("span", { class: "sub", text: r.paused ? "En pause" : `${FREQS[r.freq]}, prochaine le ${niceDate(r.next)}` })),
      h("span", { class: "amt num " + (r.type === "inv" ? "" : tone(sign)), text: signed(sign) }));
  })));
  view.push(h("button", { class: "add-act", type: "button", text: "Ajouter une opération récurrente", onclick: () => recurringSheet() }));
  return view;
}
function recurringSheet(r) {
  const editing = !!r;
  const err = h("p", { class: "err", role: "alert" });
  const amount = h("input", { class: "amount num", inputmode: "decimal", autocomplete: "off", placeholder: "0,00 €", "aria-label": "Montant en euros", value: r ? amountText(r.cents) : "" });
  const typeName = "rt-" + uid();
  const perso = liveSecs().find((x) => x.kind === "perso");
  const sid = r ? r.sectionId : (perso || liveSecs()[0] || data.sections[0]).id;
  const types = h("div", { class: "types", role: "radiogroup", "aria-label": "Type" },
    TYPE_KEYS.map((k) => h("label", null, h("input", { type: "radio", name: typeName, value: k, checked: (r ? r.type : "dep") === k }), h("span", { text: k === "inv" ? "Investi" : TYPE_LABEL[k] }))));
  const select = h("select", { "aria-label": "Activité" }, liveSecs().filter((x) => true).concat(r && sectionById(r.sectionId) && sectionById(r.sectionId).archived ? [sectionById(r.sectionId)] : []).map((x) => h("option", { value: x.id, text: x.name })));
  select.value = sid;
  const freq = h("select", { "aria-label": "Fréquence" }, Object.entries(FREQS).map(([k, l]) => h("option", { value: k, text: l })));
  freq.value = r ? r.freq : "month";
  const next = h("input", { type: "date", value: r ? r.next : todayISO(), max: "2100-12-31", min: "2000-01-01" });
  const label = h("input", { maxlength: "80", autocomplete: "off", placeholder: "Ex. Loyer, Netflix, forfait mobile", value: r ? r.label : "" });
  const paused = h("input", { type: "checkbox", checked: r ? r.paused : false });
  const needBox = h("input", { type: "checkbox", checked: r ? !!r.need : false });
  const needWrap = h("label", { class: "check" }, needBox, h("span", { text: "Besoin obligatoire (loyer, assurance, forfait…)" }));
  const form = formWith(err,
    h("h2", { id: "sheet-title", text: editing ? "Modifier l'opération récurrente" : "Opération récurrente" }),
    types,
    h("label", { class: "field" }, h("span", { text: "Montant" }), amount), err,
    h("label", { class: "field" }, h("span", { text: "Description" }), label),
    h("label", { class: "field" }, h("span", { text: "Activité" }), select),
    h("label", { class: "field" }, h("span", { text: "Fréquence" }), freq),
    h("label", { class: "field" }, h("span", { text: editing ? "Prochaine échéance" : "Première échéance" }), next),
    needWrap,
    editing ? h("label", { class: "check" }, paused, h("span", { text: "Mettre en pause" })) : null,
    sheetButtons(editing ? "Enregistrer" : "Ajouter", editing ? h("button", { class: "btn danger", type: "button", text: "Supprimer", onclick: () => {
      if (!confirm("Supprimer cette opération récurrente ? Les opérations déjà enregistrées restent.")) return;
      data.recurring = data.recurring.filter((x) => x !== r); save(); closeSheet(); render("fade"); toast("Opération récurrente supprimée");
    } }) : null));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const c = parseAmount(amount.value);
    if (c === null) { err.textContent = "Indique un montant supérieur à 0."; amount.focus(); return; }
    if (!isDate(next.value)) { err.textContent = "Choisis une date d'échéance."; return; }
    if (!label.value.trim()) { err.textContent = "Donne une description, par exemple « Loyer »."; label.focus(); return; }
    const checked = form.querySelector("input[type=radio]:checked");
    const fields = { sectionId: select.value, type: checked && TYPE_KEYS.includes(checked.value) ? checked.value : "dep", cents: c,
      freq: Object.keys(FREQS).includes(freq.value) ? freq.value : "month", next: next.value, day: Number(next.value.slice(8)), label: label.value.trim().slice(0, 80), paused: paused.checked };
    fields.need = fields.type !== "rev" && needBox.checked;
    if (!sectionById(fields.sectionId)) return;
    if (editing) Object.assign(r, fields); else data.recurring.push({ id: uid(), ...fields });
    const added = applyRecurring();
    if (!save()) { err.textContent = "Impossible d'enregistrer : stockage plein ou bloqué."; return; }
    closeSheet(); render("fade");
    toast(added ? `Enregistré, et ${added} échéance${added > 1 ? "s" : ""} déjà ajoutée${added > 1 ? "s" : ""}` : "Opération récurrente enregistrée");
  });
  openSheet(form);
}

// ---------- URSSAF ----------
function urssafKey(iso) {
  const y = iso.slice(0, 4), m = Number(iso.slice(5, 7));
  return data.settings.urssafFreq === "quarter" ? `${y}-T${Math.ceil(m / 3)}` : iso.slice(0, 7);
}
function urssafRange(key) {
  const y = Number(key.slice(0, 4));
  if (key.includes("T")) {
    const q = Number(key.slice(6));
    return { from: isoOf(new Date(y, (q - 1) * 3, 1)), to: isoOf(new Date(y, q * 3, 0)), name: `${["1er", "2e", "3e", "4e"][q - 1]} trimestre ${y}` };
  }
  const m = Number(key.slice(5, 7));
  return { from: isoOf(new Date(y, m - 1, 1)), to: isoOf(new Date(y, m, 0)), name: capFirst(MONTHS_LONG[m - 1]) + " " + y };
}
function urssafPeriods(n) {
  const keys = [], d = new Date();
  for (let i = 0; keys.length < n && i < 60; i++) {
    const k = urssafKey(isoOf(new Date(d.getFullYear(), d.getMonth() - i, 1)));
    if (!keys.includes(k)) keys.push(k);
  }
  return keys;
}
const paidFor = (key) => data.urssafPaid.filter((u) => u.period === key).reduce((a, u) => a + u.cents, 0);
function urssafView() {
  const taxed = data.sections.filter((x) => x.rate > 0);
  const view = [...pageHeader("URSSAF"), h("p", { class: "lead", text: "Les cotisations se calculent sur ce que tu encaisses, pas sur ton bénéfice. L'appli met la bonne somme de côté à chaque revenu." })];
  if (!taxed.length) {
    view.push(h("div", { class: "empty" }, h("p", { text: "Aucune activité n'a de taux URSSAF. Si tu es micro-entrepreneur, appuie longuement sur une activité, puis Modifier, et choisis son statut." })));
  } else {
    const keys = urssafPeriods(12);
    const curKey = urssafKey(todayISO());
    let reserve = 0;
    const rows = keys.map((k) => {
      const r = urssafRange(k);
      const ops = between(data.ops, r.from, r.to);
      const ca = ops.filter((o) => o.type === "rev" && rateOf(o.sectionId) > 0).reduce((a, o) => a + o.cents, 0);
      const est = urssafOf(ops), paid = paidFor(k);
      if (est > paid) reserve += est - paid;
      return { k, r, ca, est, paid };
    }).filter((x) => x.est > 0 || x.paid > 0);
    view.push(h("div", { class: "hero" }, h("p", { class: "what", text: "À garder de côté pour l'URSSAF" }), h("p", { class: "big num", text: money(reserve) })));
    view.push(h("div", { class: "chips", role: "group", "aria-label": "Fréquence de déclaration" },
      [["month", "Je déclare chaque mois"], ["quarter", "Je déclare chaque trimestre"]].map(([k, l]) =>
        h("button", { type: "button", class: "chip", "aria-pressed": String(data.settings.urssafFreq === k), text: l, onclick: () => { data.settings.urssafFreq = k; save(); render("fade"); } }))));
    view.push(h("div", { class: "group" }, rows.length ? rows.map((x) => {
      const done = x.paid >= x.est && x.paid > 0;
      return h("div", { class: "row static urs" },
        h("span", { class: "main" }, h("span", { class: "name", text: x.r.name }),
          h("span", { class: "sub num", text: `Encaissé ${money(x.ca)}, cotisations estimées ${money(x.est)}` })),
        x.k === curKey ? h("span", { class: "urs-st muted", text: "En cours" })
          : done ? h("button", { type: "button", class: "link urs-paid", text: `Payé ${money(x.paid)} ✓`, onclick: () => {
            if (!confirm("Annuler l'enregistrement de ce paiement ?")) return;
            data.urssafPaid = data.urssafPaid.filter((u) => u.period !== x.k); save(); render("fade");
          } })
          : h("button", { type: "button", class: "btn small-btn primary", text: "J'ai payé", onclick: () => urssafPaySheet(x) }));
    }) : [h("p", { class: "lead pad", text: "Pas encore de revenu soumis à cotisations." })]));
    view.push(h("h2", { class: "sec", text: "Tes activités concernées" }));
    view.push(h("div", { class: "group" }, taxed.map((x) => h("div", { class: "row static" }, secDot(x),
      h("span", { class: "main" }, h("span", { class: "name", text: x.name }), h("span", { class: "sub", text: KINDS[x.kind].label })),
      h("span", { class: "amt num", text: pctText(x.rate) })))));
  }
  view.push(h("section", { class: "card info" },
    h("p", { class: "small", text: "Taux 2026 des micro-entreprises : 12,3 % pour la vente de marchandises, 21,2 % pour les services commerciaux comme la livraison (source : service-public.gouv.fr). Avec l'ACRE, ces taux sont réduits la première année : indique alors ton taux réel avec « Autre taux »." }),
    h("p", { class: "small", text: "Vendre tes propres affaires d'occasion sur Vinted n'est en général pas imposable : choisis « Pas concerné ». Acheter pour revendre, en revanche, est une activité commerciale." }),
    h("p", { class: "small muted", text: "Estimation indicative, pas un conseil fiscal. Fais foi ce que tu déclares sur autoentrepreneur.urssaf.fr." })));
  return view;
}
function urssafPaySheet(x) {
  const err = h("p", { class: "err", role: "alert" });
  const amount = h("input", { class: "amount num", inputmode: "decimal", autocomplete: "off", "aria-label": "Montant payé", value: amountText(x.est - x.paid) });
  const form = formWith(err,
    h("h2", { id: "sheet-title", text: "Cotisations payées : " + x.r.name }),
    h("label", { class: "field" }, h("span", { text: "Montant payé" }), amount), err,
    sheetButtons("Enregistrer"));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const c = parseAmount(amount.value);
    if (c === null) { err.textContent = "Indique le montant payé."; amount.focus(); return; }
    data.urssafPaid.push({ period: x.k, cents: c, date: todayISO() });
    save(); closeSheet(); render("fade"); toast("Paiement URSSAF enregistré");
  });
  openSheet(form);
}

// ---------- Export tableur ----------
function csvCell(v) {
  let t = String(v == null ? "" : v);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; // empêche le tableur d'exécuter une formule cachée dans un texte
  return '"' + t.replace(/"/g, '""') + '"';
}
async function shareFile(file) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: file.name }); return true; }
    catch (e) { if (e.name === "AbortError") return false; }
  }
  const a = h("a", { href: URL.createObjectURL(file), download: file.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return true;
}
function exportCSV() {
  const num = (c) => (c / 100).toFixed(2).replace(".", ",");
  const rows = [["Date", "Activité", "Type", "Montant (€)", "Description", "Paiement", "Statut", "Récurrent", "Obligatoire", "URSSAF estimée (€)"].map(csvCell).join(";")];
  const all = [...data.ops.map((o) => ({ o, st: "Reçu" })), ...data.pending.map((o) => ({ o, st: "En attente, prévu le " + o.expected }))]
    .sort((a, b) => (a.o.date < b.o.date ? -1 : a.o.date > b.o.date ? 1 : 0));
  for (const { o, st } of all) {
    const sec = sectionById(o.sectionId);
    const urs = o.type === "rev" && st === "Reçu" ? num(Math.round((o.cents * rateOf(o.sectionId)) / 100)) : "";
    rows.push([csvCell(o.date), csvCell(sec ? sec.name : ""), csvCell(TYPE_LABEL[o.type]), num(netOf(o)), csvCell(o.label), csvCell(payLabel(o.pay)), csvCell(st), csvCell(o.rec ? "Oui" : ""), csvCell(o.need ? "Oui" : ""), urs].join(";"));
  }
  const file = new File(["﻿" + rows.join("\r\n")], "mes-comptes-" + todayISO() + ".csv", { type: "text/csv" });
  shareFile(file);
}

// ---------- Activités archivées ----------
const liveSecs = () => data.sections.filter((x) => !x.archived);
const archivedSecs = () => data.sections.filter((x) => x.archived);
function archiveSection(sec) {
  sec.archived = true;
  save(); closeSheet(); if (menu.open) menu.close();
  toast(`${sec.name} est archivée`);
  const r = currentRoute();
  if (r.page === "act" && r.sec.id === sec.id) go("#/activites", "right"); else render("fade");
}
function reviveSection(sec) {
  sec.archived = false;
  save(); closeSheet(); toast(`${sec.name} est relancée`);
  go(actHref(sec), "from-right");
}
function archivedSheet() {
  const list = archivedSecs();
  if (!list.length) { closeSheet(); toast("Aucune activité archivée"); return; }
  openSheet(h("div", null,
    h("h2", { id: "sheet-title", text: "Activités archivées" }),
    h("p", { class: "hint", text: "Mises de côté avec tout leur historique. Relance-les quand tu veux : tu retrouves tout comme avant." }),
    h("div", { class: "arch-list" }, list.map((sec) => {
      const ops = opsOf(sec.id), t = totals(ops);
      const last = ops.reduce((m, o) => (o.date > m ? o.date : m), "");
      const card = h("div", { class: "arch" + (sec.premium ? " premium" : "") },
        h("div", { class: "arch-top" }, secDot(sec), h("strong", { text: sec.name }), h("span", { class: "arch-kind", text: KINDS[sec.kind].label })),
        h("div", { class: "arch-nums num" },
          h("span", null, "Bénéfice total ", h("b", { class: tone(t.net), text: signed(t.net) })),
          h("span", { text: `${ops.length} opération${ops.length > 1 ? "s" : ""}${last ? ", dernière le " + niceDate(last) : ""}` })),
        h("div", { class: "btns" },
          h("button", { type: "button", class: "btn primary small-btn", text: "Relancer", onclick: () => reviveSection(sec) }),
          h("button", { type: "button", class: "btn danger small-btn", text: "Supprimer définitivement", onclick: () => deleteSection(sec) })));
      if (sec.premium && PREMIUM[sec.premium]) card.style.setProperty("--premium", PREMIUM[sec.premium].grad);
      return card;
    })),
    h("div", { class: "btns sheet-close" }, h("button", { class: "btn", type: "button", text: "Fermer", onclick: closeSheet }))));
}

// ---------- Prévision ----------
// Prolonge la tendance de chaque activité selon son type : un service stagne, l'achat-revente se capitalise
// quand le bénéfice est réinvesti, une activité sans revenu depuis 2 mois est considérée à l'arrêt.
function monthRange(off) {
  const t = new Date(), a = new Date(t.getFullYear(), t.getMonth() + off, 1), b = new Date(t.getFullYear(), t.getMonth() + off + 1, 0);
  return { from: isoOf(a), to: isoOf(b), m: a.getMonth(), y: a.getFullYear() };
}
// Fenêtre : les 6 derniers mois. Dès le 15 du mois, le mois en cours compte, extrapolé au mois entier.
function fcWindow() {
  const d = new Date(), day = d.getDate(), dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return day >= 15 ? { offs: [-5, -4, -3, -2, -1, 0], scale: dim / day } : { offs: [-6, -5, -4, -3, -2, -1], scale: 1 };
}
function forecastSection(sec) {
  const past = [], w = fcWindow();
  for (const off of w.offs) {
    const r = monthRange(off), x = totals(between(opsOf(sec.id), r.from, r.to)), k = off === 0 ? w.scale : 1;
    past.push({ net: Math.round(x.net * k), rev: Math.round(x.rev * k) });
  }
  const revs = past.map((p) => p.rev), nets = past.map((p) => p.net);
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  const out = [];
  let trend = "stable", why = "";
  if (sec.kind === "perso") {
    const base = Math.round((nets[5] * 0.5 + nets[4] * 0.3 + nets[3] * 0.2));
    for (let k = 1; k <= 6; k++) out.push(base);
    trend = "dépenses"; why = "Moyenne de tes dépenses récentes.";
  } else if (revs[5] === 0 && revs[4] === 0) {
    for (let k = 1; k <= 6; k++) out.push(0);
    trend = "arrêt"; why = opsOf(sec.id).length ? "Aucun revenu depuis 2 mois : prévision à zéro." : "Pas encore d'opération : prévision à zéro pour l'instant.";
  } else if (sec.kind === "revente") {
    const ratios = [];
    for (let i = 3; i <= 5; i++) if (revs[i] > 0 && revs[i - 1] > 0) ratios.push(revs[i] / revs[i - 1]);
    let g = ratios.length ? Math.exp(sum(ratios.map(Math.log)) / ratios.length) : 1;
    g = Math.min(1.8, Math.max(0.7, g));
    const margin = sum(revs) ? Math.max(-1, Math.min(1, sum(nets) / sum(revs))) : 0;
    let rev = (revs[5] + revs[4]) / 2;
    for (let k = 1; k <= 6; k++) { rev *= 1 + (g - 1) * Math.pow(0.85, k - 1); out.push(Math.round(rev * margin)); }
    trend = g > 1.05 ? "hausse" : g < 0.95 ? "baisse" : "stable";
    why = g > 1.05 ? `Tes ventes grimpent d'environ ${Math.round((g - 1) * 100)} % par mois : en réinvestissant, la croissance continue en ralentissant peu à peu.`
      : g < 0.95 ? `Tes ventes baissent d'environ ${Math.round((1 - g) * 100)} % par mois.` : "Tes ventes sont stables d'un mois à l'autre.";
  } else {
    const base = nets[5] * 0.5 + nets[4] * 0.3 + nets[3] * 0.2;
    const xm = 2.5, ym = sum(nets) / 6;
    let num = 0, den = 0;
    nets.forEach((v, i) => { num += (i - xm) * (v - ym); den += (i - xm) ** 2; });
    const slope = den ? num / den : 0;
    for (let k = 1; k <= 6; k++) out.push(Math.round(base + slope * 0.3 * k));
    trend = slope > Math.abs(base) * 0.05 ? "hausse" : slope < -Math.abs(base) * 0.05 ? "baisse" : "stable";
    why = "Activité de service : elle suit ton temps de travail, donc la prévision reste proche de ton rythme actuel.";
  }
  return { past: nets, future: out, trend, why };
}
function forecastBlock() {
  const secs = liveSecs();
  if (!secs.length || !data.ops.length) return null;
  const f = secs.map((sec) => ({ sec, ...forecastSection(sec) }));
  if (f.every((x) => x.past.every((v) => v === 0))) return null;
  const totalPast = [0, 1, 2, 3, 4, 5].map((i) => f.reduce((s, x) => s + x.past[i], 0));
  const totalFut = [0, 1, 2, 3, 4, 5].map((i) => f.reduce((s, x) => s + x.future[i], 0));
  const w = fcWindow(), first = w.offs[5] + 1, labels = [];
  for (const off of w.offs) labels.push(MONTHS[monthRange(off).m].replace(".", ""));
  for (let k = 0; k < 6; k++) labels.push(MONTHS[monthRange(first + k).m].replace(".", ""));
  // Graphique : 6 mois passés (trait plein), 6 mois prévus (pointillés).
  const all = totalPast.concat(totalFut, ...f.map((x) => x.future));
  let max = Math.max(0, ...all), min = Math.min(0, ...all);
  if (max === min) max = min + 100;
  const W = 340, top = 12, base = 132, H = 158, L = 8, R = 8, n = 12;
  const x = (i) => L + (i * (W - L - R)) / (n - 1);
  const y = (v) => top + ((max - v) / (max - min)) * (base - top);
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Prévision du bénéfice des 6 prochains mois : " + totalFut.map((v, i) => `${labels[6 + i]} ${signed(v)}`).join(", ") });
  svg.append(s("rect", { class: "fc-zone", x: x(5.5), y: 0, width: W - x(5.5), height: base }));
  svg.append(s("line", { class: "axis", x1: 0, x2: W, y1: y(0), y2: y(0) }));
  for (const fx of f) if (fx.future.some((v) => v)) svg.append(s("path", { class: "part fc-dash", d: smoothPath([[x(5), y(fx.past[5])], ...fx.future.map((v, i) => [x(6 + i), y(v)])]), stroke: fx.sec.color }));
  svg.append(s("path", { class: "curve fc-past", d: smoothPath(totalPast.map((v, i) => [x(i), y(v)])) }));
  svg.append(s("path", { class: "curve fc-fut", d: smoothPath([[x(5), y(totalPast[5])], ...totalFut.map((v, i) => [x(6 + i), y(v)])]) }));
  svg.append(s("text", { class: "mlab fc-now", x: x(5.5), y: 10 }, "prévision"));
  labels.forEach((l, i) => { if (i % 2 === 1) svg.append(s("text", { class: "mlab", x: Math.min(W - 16, Math.max(16, x(i))), y: H - 6 }, l)); });
  const next = totalFut[0], six = totalFut.reduce((a, v) => a + v, 0);
  const card = h("section", { class: "card forecast" },
    h("div", { class: "card-head" }, h("h2", { text: "Prévision" }), h("span", { class: "muted small", text: "6 prochains mois" })),
    h("p", { class: "fc-big num" }, h("span", { class: tone(next), text: arrowOf(next) + signed(next) }), h("span", { class: "muted small", text: (first === 1 ? "le mois prochain" : "ce mois-ci") + ", " + signed(six) + " sur 6 mois" + (w.scale !== 1 ? " (mois en cours extrapolé)" : "") })),
    svg,
    h("div", { class: "fc-list" }, f.map((fx) => h("div", { class: "fc-row" }, secDot(fx.sec),
      h("span", { class: "main" }, h("span", { class: "name", text: fx.sec.name }), h("span", { class: "sub", text: fx.why })),
      h("span", { class: "amt num " + tone(fx.future[0]), text: signed(fx.future[0]) })))));
  // Objectifs : à ce rythme, quand seront-ils atteints ?
  const goals = data.goals.filter((g) => savedOf(g) < g.target);
  if (goals.length) {
    const monthly = Math.max(0, Math.round((six / 6) * (data.settings.savePct / 100)));
    card.append(h("div", { class: "fc-goals" }, goals.map((g) => {
      const left = g.target - savedOf(g);
      if (!monthly) return h("p", { class: "loss small", text: `▼ ${g.name} : avec la prévision actuelle, rien n'est épargné. Il faut augmenter tes revenus ou ta part d'épargne.` });
      const months = Math.ceil(left / monthly), when = monthRange(first + months - 1);
      const ok = isoOf(new Date(when.y, when.m, 1)) <= g.deadline;
      return h("p", { class: (ok ? "gain" : "loss") + " small", text: `${ok ? "▲" : "▼"} ${g.name} : à ce rythme (${money(monthly)} épargnés par mois), atteint vers ${MONTHS_LONG[when.m]} ${when.y}, pour une échéance le ${longDate(g.deadline)}.` });
    })));
  }
  card.append(h("p", { class: "hint", text: "Estimation, forcément imparfaite : elle prolonge ta tendance selon le type de chaque activité. Elle devient plus juste à mesure que tu saisis tes opérations." }));
  return card;
}

// ---------- Commande vocale ----------
// Tu parles, l'appli comprend les montants, les activités et les dates, puis te montre ce qu'elle va enregistrer.
const norm = (t) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’']/g, "'");
const COLOR_WORDS = { vert: 0, verte: 0, bleu: 1, bleue: 1, jaune: 2, orange: 2, rouge: 3, violet: 4, violette: 4, turquoise: 5, marron: 6, gris: 7, grise: 7 };
const PREMIUM_WORDS = [["or rose", "rose"], ["dore", "gold"], ["doree", "gold"], ["gold", "gold"], ["argent", "silver"], ["silver", "silver"], ["ecaille", "ecaille"], ["saphir", "saphir"], [" or ", "gold"]];
const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
function dayFromWords(t, future) {
  const d = new Date();
  if (/avant-hier|avant hier/.test(t)) d.setDate(d.getDate() - 2);
  else if (/\bhier\b/.test(t)) d.setDate(d.getDate() - 1);
  else if (/\bdemain\b/.test(t)) d.setDate(d.getDate() + 1);
  else {
    const wd = WEEKDAYS.findIndex((w) => new RegExp("\\b" + w + "\\b").test(t));
    if (wd >= 0) { let diff = wd - d.getDay(); if (future) { if (diff <= 0) diff += 7; } else if (diff > 0) diff -= 7; d.setDate(d.getDate() + diff); }
    else { const m = t.match(/dans (\d+) jours?/); if (m) d.setDate(d.getDate() + Number(m[1])); else if (future) d.setDate(d.getDate() + 7); }
  }
  return isoOf(d);
}
function parseVoice(text) {
  const raw = String(text).trim(), t = " " + norm(raw) + " ";
  const result = { ops: [], section: null };
  // Création d'activité
  const mk = t.match(/(?:cree|creer|ajoute|ouvre|nouvelle)\s+(?:une\s+)?(?:nouvelle\s+)?activite\s+(?:appelee\s+|nommee\s+|qui s'appelle\s+)?([a-z0-9][a-z0-9 \-]{0,30}?)(?=[,.;]|\s+(?:avec|je|j'|c'est|couleur|pas|sans|en|elle|qui|et)\b|\s*$)/);
  if (mk) {
    const rawName = raw.normalize("NFC").slice(0, 400);
    const idx = norm(rawName).indexOf(mk[1].trim());
    const name = (idx >= 0 ? rawName.substr(idx, mk[1].trim().length) : mk[1]).trim();
    const kind = /achete pour (re)?vendre|achat[- ]revente|revente|stock/.test(t) ? "revente" : /depenses? perso|\bperso\b|personnel/.test(t) ? "perso" : "service";
    let rate = 0;
    if (/pas d'urssaf|sans urssaf|pas concerne|pas soumis/.test(t)) rate = 0;
    else if (/vente de marchandises|12[,.]3/.test(t)) rate = 12.3;
    else if (/urssaf/.test(t) && /service|livraison|21[,.]2/.test(t)) rate = 21.2;
    else if (/urssaf/.test(t)) rate = kind === "revente" ? 12.3 : kind === "service" ? 21.2 : 0;
    let premium = "", color = COLORS[data.sections.length % COLORS.length];
    for (const [w, p] of PREMIUM_WORDS) if (new RegExp(w === " or " ? "\\b(couleur|en|style|dore?e?) or\\b" : "\\b" + w + "\\b").test(t)) { premium = p; break; }
    if (!premium && /principale|importante|long terme|premium/.test(t)) premium = "gold";
    for (const [w, i] of Object.entries(COLOR_WORDS)) if (new RegExp("\\b" + w + "\\b").test(t)) { color = COLORS[i]; break; }
    if (premium) color = PREMIUM[premium].hex;
    result.section = { name: capFirst(name), kind, rate, premium, color, pinned: /epingl/.test(t) || !!premium };
  }
  // Opérations : chaque montant est relié au verbe qui le précède.
  const secs = liveSecs();
  const named = secs.find((x) => t.includes(" " + norm(x.name) + " ") || t.includes(norm(x.name)));
  const sellSec = secs.find((x) => x.kind === "revente" && x.premium) || secs.find((x) => x.kind === "revente");
  const date = dayFromWords(t.replace(/(recevrai|recois|verse|virement|paye)[^.,;]*/g, ""), false);
  const pendingTalk = /pas encore (recu|paye|verse|touche)|je (serai|vais etre) paye|recevrai|sera verse|en attente/.test(t);
  const expected = pendingTalk ? dayFromWords((t.match(/(?:recevrai|paye|verse|virement)[^.,;]*/) || [""])[0], true) : null;
  const objM = t.match(/(?:vend\w*|achet\w*|eue?s?|payee?s?)\s+(?:une?\s+|des\s+|la\s+|le\s+|l'|mon\s+|ma\s+|mes\s+)?([a-z\-]{3,}(?:\s+[a-z\-]{3,})?)/);
  const object = objM && !/^(a|pour|au|chez|de|que)$/.test(objM[1].split(" ")[0]) ? objM[1].split(" ")[0] : "";
  const re = /(\d+(?:[.,]\d{1,2})?)\s*(?:€|euros?\b|e\b)/g;
  let m;
  while ((m = re.exec(t))) {
    const cents = parseAmount(m[1]);
    if (!cents) continue;
    const before = t.slice(Math.max(0, m.index - 70), m.index);
    const verbs = [...before.matchAll(/(vend\w*|vente|gagne\w*|recu\w*|encaiss\w*|touche\w*|course\w*|pourboire|salaire|achet\w*|eue?s?\b|paye\w*|depens\w*|essence|carburant|plein|loyer|frais|abonnement|facture|assurance|investi\w*|stock)/g)];
    const v = verbs.length ? verbs[verbs.length - 1][1] : "";
    let type = "rev";
    if (/^(achet|eue?s?$|investi|stock)/.test(v)) type = /pour (re)?vendre|stock|revente/.test(t) || (named || sellSec || {}).kind === "revente" ? "inv" : "dep";
    else if (/^(paye|depens|essence|carburant|plein|loyer|frais|abonnement|facture|assurance)/.test(v)) type = "dep";
    const sec = named || (type !== "dep" && /vend|vente|achet|eue?/.test(v) ? sellSec : null) || secs[0];
    if (!sec) continue;
    const need = type !== "rev" && /essence|carburant|plein|loyer|assurance/.test(before + " " + v);
    const what = object ? (type === "rev" ? "Vente " : type === "inv" ? "Achat " : "") + object : /essence|carburant|plein/.test(v) ? "Carburant" : /loyer/.test(v) ? "Loyer" : "";
    result.ops.push({ id: uid(), sectionId: sec.id, type, cents, date, label: capFirst(what), pay: "", rec: "", need,
      pending: type === "rev" && pendingTalk, expected: type === "rev" && pendingTalk ? expected : null });
  }
  return result;
}
let recog = null;
function voiceSheet() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const box = h("textarea", { class: "voice-text", rows: "4", maxlength: "1000", placeholder: "Ex. « Aujourd'hui j'ai vendu une doudoune 60 €, je l'avais achetée 33 €. Je recevrai l'argent lundi. »", "aria-label": "Ce que tu as fait" });
  const status = h("p", { class: "voice-status", "aria-live": "polite", text: SR ? "Touche la boule et parle." : "Touche le micro du clavier pour dicter, puis « Comprendre »." });
  const preview = h("div", { class: "voice-preview" });
  const mic = h("button", { type: "button", class: "voice-mic", "aria-label": "Parler", hidden: !SR }, micIcon(28));
  const stop = () => { if (recog) { try { recog.stop(); } catch (e) {} } };
  mic.addEventListener("click", () => {
    if (recog) { stop(); return; }
    try {
      recog = new SR();
      recog.lang = "fr-FR"; recog.interimResults = true; recog.continuous = false;
      const startText = box.value ? box.value.trim() + " " : "";
      recog.onresult = (e) => { let txt = ""; for (const r of e.results) txt += r[0].transcript; box.value = startText + txt; };
      recog.onerror = (e) => { status.textContent = e.error === "not-allowed" ? "Micro refusé : autorise-le dans les réglages de Safari, ou utilise le micro du clavier." : "Je n'ai pas bien entendu. Réessaie ou utilise le micro du clavier."; };
      recog.onend = () => { recog = null; mic.classList.remove("on"); if (box.value.trim()) understand(); else if (!status.textContent.includes("refusé")) status.textContent = "Touche la boule et parle."; };
      recog.start(); mic.classList.add("on"); status.textContent = "Je t'écoute…";
    } catch (e) { recog = null; status.textContent = "Le micro n'est pas disponible ici : utilise celui du clavier."; }
  });
  const understand = () => {
    const r = parseVoice(box.value);
    preview.replaceChildren();
    const items = [];
    if (r.section) {
      const exists = data.sections.find((x) => norm(x.name) === norm(r.section.name));
      if (exists) preview.append(h("p", { class: "hint", text: `L'activité « ${exists.name} » existe déjà${exists.archived ? " (archivée : relance-la depuis Activités archivées)" : ""}.` }));
      else items.push({ kind: "section", data: r.section, text: `Créer l'activité « ${r.section.name} » : ${KINDS[r.section.kind].label.toLowerCase()}, ${r.section.rate ? "URSSAF " + pctText(r.section.rate) : "pas d'URSSAF"}${r.section.premium ? ", couleur " + PREMIUM[r.section.premium].label.toLowerCase() : ""}${r.section.pinned ? ", épinglée" : ""}` });
    }
    for (const o of r.ops) {
      const sec = sectionById(o.sectionId);
      items.push({ kind: "op", data: o, text: `${TYPE_LABEL[o.type]} de ${money(o.cents)}${o.label ? " « " + o.label + " »" : ""} dans ${sec ? sec.name : "?"}, ${niceDate(o.date)}${o.pending ? `, pas encore reçu (prévu le ${niceDate(o.expected)})` : ""}${o.need ? ", besoin obligatoire" : ""}` });
    }
    if (!items.length) { status.textContent = "Je n'ai trouvé ni montant ni activité à créer. Dis par exemple « vendu une veste 25 euros sur Vinted »."; return; }
    status.textContent = "Voici ce que j'ai compris. Décoche ce qui est faux, ou touche une ligne pour la corriger.";
    const checks = items.map((it) => {
      const cb = h("input", { type: "checkbox", checked: true });
      const row = h("label", { class: "vp-row" }, cb, h("span", { text: it.text }));
      if (it.kind === "op") row.append(h("button", { type: "button", class: "link small", text: "Corriger", onclick: (e) => { e.preventDefault(); closeSheet(); opSheet(Object.assign({}, it.data)); } }));
      preview.append(row);
      return cb;
    });
    preview.append(h("div", { class: "btns" }, h("button", { type: "button", class: "btn primary", text: "Tout enregistrer", onclick: () => {
      let n = 0;
      items.forEach((it, i) => {
        if (!checks[i].checked) return;
        if (it.kind === "section") { data.sections.push({ id: uid(), notes: "", reinvest: 0, ...it.data }); n++; return; }
        const { pending, expected, ...op } = it.data;
        if (!sectionById(op.sectionId)) return;
        if (pending) data.pending.push({ ...op, expected }); else data.ops.push(op);
        n++;
      });
      if (!save()) { status.textContent = "Impossible d'enregistrer : stockage plein ou bloqué."; return; }
      closeSheet(); render("fade"); toast(n ? `${n} élément${n > 1 ? "s" : ""} enregistré${n > 1 ? "s" : ""}` : "Rien d'enregistré");
    } })));
  };
  openSheet(h("div", { class: "voice" },
    h("h2", { id: "sheet-title", text: "Dis-moi ce que tu as fait" }),
    mic, status, box,
    h("div", { class: "btns" },
      h("button", { type: "button", class: "btn primary", text: "Comprendre", onclick: () => { stop(); understand(); } }),
      h("button", { type: "button", class: "btn", text: "Fermer", onclick: () => { stop(); closeSheet(); } })),
    preview,
    h("p", { class: "hint", text: "Tu peux aussi dire « crée une activité Vinted, j'achète pour revendre, pas d'URSSAF, couleur or, épinglée ». La dictée passe par le service vocal d'Apple ; ce que tu dis n'est enregistré que dans l'appli." })));
  if (!SR) setTimeout(() => box.focus(), 120);
}
function micIcon(size) {
  return s("svg", { viewBox: "0 0 24 24", width: String(size), height: String(size), "aria-hidden": "true" },
    s("rect", { x: "8.5", y: "3", width: "7", height: "12", rx: "3.5", fill: "none", stroke: "currentColor", "stroke-width": "1.8" }),
    s("path", { d: "M5.5 11.5a6.5 6.5 0 0013 0M12 18v3", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round" }));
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
  const wasPending = editing && data.pending.includes(op);
  const sid = op ? op.sectionId : presetSection || (liveSecs()[0] && liveSecs()[0].id);
  if (!sid) { sectionSheet(); return; }
  const err = h("p", { class: "err", role: "alert" });
  const amount = h("input", { class: "amount num", inputmode: "decimal", autocomplete: "off", placeholder: "0,00 €",
    "aria-label": "Montant en euros", value: op ? amountText(op.cents) : "" });
  const typeName = "t-" + uid();
  const types = h("div", { class: "types", role: "radiogroup", "aria-label": "Type d'opération" },
    TYPE_KEYS.map((k) => h("label", null,
      h("input", { type: "radio", name: typeName, value: k, checked: (op ? op.type : "rev") === k }),
      h("span", { text: k === "inv" ? "Investi" : TYPE_LABEL[k] }))));
  const select = h("select", { "aria-label": "Activité" }, liveSecs().concat(op && sectionById(op.sectionId) && sectionById(op.sectionId).archived ? [sectionById(op.sectionId)] : []).map((x) => h("option", { value: x.id, text: x.name })));
  select.value = sid;
  const date = h("input", { type: "date", value: op ? op.date : todayISO(), max: "2100-12-31", min: "2000-01-01" });
  const label = h("input", { maxlength: "80", autocomplete: "off", placeholder: "Ex. vente veste, courses du midi…", value: op ? op.label : "" });
  const pay = paySelect(op ? op.pay : "");
  const inWeek = new Date(); inWeek.setDate(inWeek.getDate() + 7);
  const pendingBox = h("input", { type: "checkbox", checked: wasPending });
  const expected = h("input", { type: "date", value: wasPending ? op.expected : isoOf(inWeek), max: "2100-12-31", min: "2000-01-01" });
  const expWrap = h("label", { class: "field" }, h("span", { text: "Versement prévu le" }), expected);
  expWrap.hidden = !wasPending;
  pendingBox.addEventListener("change", () => { expWrap.hidden = !pendingBox.checked; });
  const needBox = h("input", { type: "checkbox", checked: op ? !!op.need : false });
  const needWrap = h("label", { class: "check" }, needBox, h("span", { text: "Besoin obligatoire (loyer, carburant, assurance : sans ça, pas d'activité)" }));
  // Calcul du carburant : km × consommation × prix du litre (valeurs gardées sur l'appareil).
  const mem = (k, d) => { try { return localStorage.getItem("fuel." + k) || d; } catch (e) { return d; } };
  const fkm = h("input", { inputmode: "decimal", autocomplete: "off", placeholder: "Ex. 120", "aria-label": "Kilomètres" });
  const fcons = h("input", { inputmode: "decimal", autocomplete: "off", value: mem("conso", "6,5"), "aria-label": "Consommation en litres pour 100 km" });
  const fprice = h("input", { inputmode: "decimal", autocomplete: "off", value: mem("prix", ""), placeholder: "Ex. 1,79", "aria-label": "Prix du litre" });
  const fres = h("strong", { class: "num", text: "—" });
  const num = (v) => { const n = parseFloat(String(v).replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : null; };
  const fuelCents = () => { const k = num(fkm.value), c = num(fcons.value), pr = num(fprice.value); return k && c && pr && k < 100000 && c < 100 && pr < 20 ? Math.round(k * c / 100 * pr * 100) : null; };
  const fuel = h("div", { class: "fuel", hidden: true },
    h("div", { class: "fuel-grid" },
      h("label", null, h("span", { text: "Kilomètres" }), fkm),
      h("label", null, h("span", { text: "L / 100 km" }), fcons),
      h("label", null, h("span", { text: "Prix du litre (€)" }), fprice)),
    h("div", { class: "fuel-res" }, h("span", { text: "Coût estimé" }), fres),
    h("button", { type: "button", class: "btn small-btn primary", text: "Utiliser ce montant", onclick: () => {
      const c = fuelCents(); if (!c) return;
      amount.value = amountText(c);
      if (!label.value.trim()) label.value = `Carburant (${fkm.value.trim()} km)`;
      needBox.checked = true;
      try { localStorage.setItem("fuel.conso", fcons.value); localStorage.setItem("fuel.prix", fprice.value); } catch (e) {}
      fuel.hidden = true; updateHint();
    } }),
    h("p", { class: "hint", text: "Le prix du litre se trouve sur prix-carburants.gouv.fr pour la station la plus proche." }));
  fuel.addEventListener("input", () => { const c = fuelCents(); fres.textContent = c ? money(c) : "—"; });
  const fuelBtn = h("button", { type: "button", class: "link fuel-btn", text: "Calculer le carburant", onclick: () => { fuel.hidden = !fuel.hidden; if (!fuel.hidden) fkm.focus(); } });
  const urssafHint = h("p", { class: "hint urs-hint" });
  const updateHint = () => {
    const checked = form.querySelector("input[type=radio]:checked");
    const c = parseAmount(amount.value), rate = rateOf(select.value);
    urssafHint.textContent = checked && checked.value === "rev" && c && rate ? `À garder pour l'URSSAF : ${money(Math.round((c * rate) / 100))} (${pctText(rate)})` : "";
    const out = !checked || checked.value !== "rev";
    needWrap.hidden = !out; fuelBtn.hidden = !out; if (!out) fuel.hidden = true;
  };
  const form = formWith(err,
    h("h2", { id: "sheet-title", text: editing ? (wasPending ? "Opération à clarifier" : "Modifier l'opération") : "Nouvelle opération" }),
    types,
    h("label", { class: "field" }, h("span", { text: "Montant" }), amount),
    err, urssafHint, fuelBtn, fuel,
    h("label", { class: "field" }, h("span", { text: "Activité" }), select),
    h("label", { class: "field" }, h("span", { text: "Description (facultatif)" }), label),
    h("label", { class: "field" }, h("span", { text: "Date de l'opération" }), date),
    h("label", { class: "field" }, h("span", { text: "Moyen de paiement" }), pay),
    needWrap,
    h("label", { class: "check" }, pendingBox, h("span", { text: "Pas encore reçu (vente à confirmer, virement à venir)" })),
    expWrap,
    sheetButtons("Enregistrer", editing ? h("button", { class: "btn danger", type: "button", text: "Supprimer",
      onclick: () => {
        if (!confirm("Supprimer cette opération ?")) return;
        data.ops = data.ops.filter((x) => x !== op);
        data.pending = data.pending.filter((x) => x !== op);
        save(); closeSheet(); render("fade"); toast("Opération supprimée");
      } }) : null));
  form.addEventListener("input", updateHint);
  form.addEventListener("change", updateHint);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const cents = parseAmount(amount.value);
    if (cents === null) { err.textContent = "Indique un montant supérieur à 0, par exemple 12,50."; amount.focus(); return; }
    if (!isDate(date.value)) { err.textContent = "Choisis une date."; return; }
    if (pendingBox.checked && !isDate(expected.value)) { err.textContent = "Indique quand tu dois recevoir l'argent."; return; }
    const checked = form.querySelector("input[type=radio]:checked");
    const type = checked && TYPE_KEYS.includes(checked.value) ? checked.value : "rev";
    const fields = { sectionId: select.value, type, cents, date: date.value, label: label.value.trim().slice(0, 80), pay: payOk(pay.value), need: type !== "rev" && needBox.checked };
    if (!sectionById(fields.sectionId)) return;
    data.ops = data.ops.filter((x) => x !== op);
    data.pending = data.pending.filter((x) => x !== op);
    const id = op ? op.id : uid();
    if (pendingBox.checked) data.pending.push({ id, ...fields, expected: expected.value });
    else data.ops.push({ id, ...fields, rec: op && op.rec ? op.rec : "" });
    if (!save()) { err.textContent = "Impossible d'enregistrer : stockage plein ou bloqué. Fais une sauvegarde."; return; }
    closeSheet(); render("fade");
    toast(pendingBox.checked ? "Ajoutée aux opérations à clarifier" : editing ? "Opération modifiée" : "Opération ajoutée");
  });
  openSheet(form);
  updateHint();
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
  const kindName = "k-" + uid();
  const kinds = h("div", { class: "kinds", role: "radiogroup", "aria-label": "Type d'activité" },
    Object.entries(KINDS).map(([k, v]) => h("label", { class: "kind" },
      h("input", { type: "radio", name: kindName, value: k, checked: (sec ? sec.kind : "service") === k }),
      h("span", { class: "kind-box" }, h("strong", { text: v.label }), h("span", { text: v.hint })))));
  const preset = sec ? (TAX_PRESETS.some(([v]) => v !== "custom" && Number(v) === sec.rate) ? String(sec.rate) : "custom") : "21.2";
  const tax = h("select", { "aria-label": "Statut URSSAF" }, TAX_PRESETS.map(([v, l]) => h("option", { value: v, text: l })));
  tax.value = preset;
  const custom = h("input", { inputmode: "decimal", autocomplete: "off", placeholder: "Ex. 10,6", "aria-label": "Taux en pourcentage", value: sec && preset === "custom" ? String(sec.rate).replace(".", ",") : "" });
  const customWrap = h("label", { class: "field" }, h("span", { text: "Taux URSSAF (%)" }), custom);
  customWrap.hidden = preset !== "custom";
  // Activité principale : protégée (double confirmation pour la supprimer) et couleurs premium.
  const prem = h("input", { type: "checkbox", checked: sec ? !!sec.premium : false });
  const premName = "p-" + uid();
  const premPicker = h("div", { class: "pcolors", role: "radiogroup", "aria-label": "Couleur premium" },
    Object.entries(PREMIUM).map(([k, v]) => {
      const sw = h("span", { class: "psw" }); sw.style.background = v.grad;
      return h("label", null, h("input", { type: "radio", name: premName, value: k, checked: (sec && sec.premium ? sec.premium : "gold") === k }), sw, h("span", { text: v.label }));
    }));
  const normalPicker = h("div", { class: "field" }, h("span", { text: "Couleur" }), colorPicker(sec ? sec.color : COLORS[data.sections.length % COLORS.length]));
  const premWrap = h("div", { class: "field" }, h("span", { text: "Couleur premium" }), premPicker);
  const syncPrem = () => { premWrap.hidden = !prem.checked; normalPicker.hidden = prem.checked; };
  prem.addEventListener("change", syncPrem);
  const taxWrap = h("label", { class: "field" }, h("span", { text: "Statut URSSAF (micro-entreprise)" }), tax);
  const taxHint = h("p", { class: "hint", text: "Vinted avec tes propres affaires : « Pas concerné ». Micro-entreprise : le taux est appliqué à chaque revenu pour te dire quoi garder de côté." });
  let taxTouched = editing;
  tax.addEventListener("change", () => { taxTouched = true; customWrap.hidden = tax.value !== "custom"; });
  const syncKind = () => {
    const k = (kinds.querySelector("input:checked") || {}).value || "service";
    taxWrap.hidden = k === "perso";
    taxHint.hidden = k === "perso";
    if (!taxTouched) { tax.value = k === "revente" ? "12.3" : k === "perso" ? "0" : "21.2"; customWrap.hidden = true; }
    if (k === "perso") customWrap.hidden = true;
  };
  kinds.addEventListener("change", syncKind);
  const form = formWith(err,
    h("h2", { id: "sheet-title", text: editing ? "Modifier l'activité" : "Nouvelle activité" }),
    !editing && archivedSecs().length ? h("button", { type: "button", class: "arch-btn", onclick: archivedSheet },
      h("span", { text: "Relancer une activité archivée" }), h("span", { class: "arch-count", text: String(archivedSecs().length) })) : null,
    h("label", { class: "field" }, h("span", { text: "Nom" }), name),
    err,
    h("div", { class: "field" }, h("span", { text: "Quel genre d'activité ?" }), kinds),
    taxWrap, customWrap,
    taxHint,
    h("label", { class: "check premium-check" }, prem, h("span", null, h("strong", { text: "Activité principale" }), h("span", { class: "sub-hint", text: "Pour tes activités de long terme : couleur premium (or, argent, écaille…) et suppression protégée par une double confirmation." }))),
    premWrap, normalPicker,
    h("label", { class: "check" }, pin, h("span", { text: "Épingler sur le dashboard" })),
    sheetButtons(editing ? "Enregistrer" : "Créer l'activité", editing ? h("button", { class: "btn danger", type: "button", text: "Supprimer l'activité",
      onclick: () => deleteSection(sec) }) : null));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = name.value.trim().slice(0, 40);
    if (!n) { err.textContent = "Donne un nom à l'activité."; name.focus(); return; }
    if (data.sections.some((x) => x.name.toLowerCase() === n.toLowerCase() && (!sec || x.id !== sec.id))) {
      err.textContent = "Une activité porte déjà ce nom."; name.focus(); return;
    }
    const kind = (kinds.querySelector("input:checked") || {}).value || "service";
    let rate = 0;
    if (kind !== "perso") {
      if (tax.value === "custom") {
        rate = clampNum(custom.value.replace(",", "."), 0, 50, NaN, 10);
        if (!Number.isFinite(rate)) { err.textContent = "Indique un taux entre 0 et 50, par exemple 10,6."; custom.focus(); return; }
      } else rate = clampNum(tax.value, 0, 50, 0, 10);
    }
    const pk = prem.checked ? ((premPicker.querySelector("input:checked") || {}).value || "gold") : "";
    const fields = { name: n, color: pk && PREMIUM[pk] ? PREMIUM[pk].hex : pickedColor(form), premium: PREMIUM[pk] ? pk : "", pinned: pin.checked,
      kind: Object.keys(KINDS).includes(kind) ? kind : "service", rate };
    if (editing) Object.assign(sec, fields);
    else data.sections.push({ id: uid(), notes: "", ...fields });
    if (!save()) { err.textContent = "Impossible d'enregistrer : stockage plein ou bloqué."; return; }
    closeSheet(); render("fade"); toast(editing ? "Activité modifiée" : "Activité créée");
  });
  openSheet(form);
  syncKind(); syncPrem();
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
  const file = new File([JSON.stringify(payload, null, 2)], "mes-comptes-sauvegarde-" + today + ".json", { type: "application/json" });
  if (!(await shareFile(file))) return;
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
  const views = { dash: dashView, activites: activitiesView, operations: operationsView, recurrent: recurringView, calendrier: calendarView,
    objectifs: goalsView, urssaf: urssafView, notes: notesView, analyse: analysisView, sauvegarde: backupView };
  if (r.page !== "dash" && r.page !== "act") lastHero = 0;
  const view = r.page === "act" ? activityView(r.sec, r.tab) : views[r.page]();
  // Les boutons flottants vivent hors de la page animée : ils restent fixés en bas de l'écran.
  const kids = view.filter(Boolean), floats = kids.filter((el) => el.classList && el.classList.contains("fab-zone"));
  app.replaceChildren(...kids.filter((el) => !floats.includes(el)));
  let floatBox = document.getElementById("float");
  if (!floatBox) { floatBox = h("div", { id: "float" }); document.body.append(floatBox); }
  floatBox.replaceChildren(...floats);
  if (!saveOk) app.prepend(h("div", { class: "banner", role: "alert", text: "Attention : l'appli n'arrive pas à enregistrer sur cet appareil. Va dans Menu, puis Sauvegarde." }));
  app.classList.toggle("is-analyse", r.page === "analyse");
  if (dir && !REDUCED) {
    app.classList.remove("in-left", "in-right", "in-fade", "in-from-left", "in-from-right");
    void app.offsetWidth; // relance l'animation
    app.classList.add("in-" + dir);
  }
}
let lastHash = location.hash;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && applyRecurring()) render("fade");
});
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
