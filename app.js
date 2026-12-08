"use strict";
// Mes comptes : tes activités, ce qu'elles rapportent et ce qu'elles coûtent.
// Règles de sécurité :
// - aucune donnée ne quitte l'appareil (pas de serveur, pas de statistiques, pas de code externe) ;
// - le texte saisi n'est jamais injecté en HTML (on crée les éléments un par un, jamais innerHTML) ;
// - tout ce qui est chargé (stockage ou import) est revérifié champ par champ.

const VERSION = "5.7.4";
const KEY = "monAppli.data";
// Chiffrement (5.5) : données chiffrées dans ENC_KEY, réglages du coffre dans ENC_CFG.
const ENC_KEY = "monAppli.enc", ENC_CFG = "monAppli.encfg";
let dek = null, encLocked = false;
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
// Corbeille : types d'éléments (défini ici car la lecture des données en a besoin dès le démarrage).
const TRASH_KINDS = { op: "Opération", section: "Activité", goal: "Objectif", recurring: "Récurrent", event: "Rendez-vous", note: "Note", contrib: "Versement" };
// Dépenses du quotidien : catégories.
const DAILY_CATS = [["courses", "Courses"], ["resto", "Resto"], ["carburant", "Essence"], ["transport", "Transport"], ["sortie", "Sorties"], ["loisirs", "Loisirs"], ["shopping", "Shopping"], ["moi", "Pour moi"], ["cadeau", "Cadeaux"], ["abonnement", "Abonnements"], ["maison", "Maison"], ["sante", "Santé"], ["autre", "Autre"]];
const DAILY_LABEL = Object.fromEntries(DAILY_CATS);
// Couleur de l'appli (5.6) : une touche au choix, le reste reste blanc et noir.
const ACCENTS = { bleu: ["Bleu", "#2F5FD0", "#EFF4FE"], indigo: ["Indigo", "#5146D9", "#F0EFFD"], vert: ["Vert", "#16855A", "#EAF6F0"], orange: ["Orange", "#C85A0C", "#FDF1E8"], rose: ["Rose", "#C92D63", "#FDEEF3"], ardoise: ["Ardoise", "#3A4A63", "#EEF1F5"] };
// Notes riches (5.6) : couleurs, surligneurs, polices et papiers autorisés.
const NOTE_COLS = { red: "#E0201B", orange: "#E07A12", green: "#1E8C4E", blue: "#2D6BE0", purple: "#7C4DD6" };
const NOTE_HLS = { yellow: "#FFE873", green: "#BDF0C9", pink: "#FFC9DD", blue: "#C9E2FF" };
const NOTE_FONTS = [["sys", "Normale"], ["serif", "Élégante"], ["round", "Arrondie"], ["mono", "Machine"]];
const NOTE_TINTS = { white: "#FFFFFF", cream: "#FFF8E8", mint: "#EEF9F2", lavender: "#F3F0FD", rose: "#FFF1F4" };
const BLOCKS = ["title", "h", "p", "li", "ol"];
const TAX_PRESETS = [["0", "Pas concerné"], ["12.4", "Vente de marchandises (12,4 %)"], ["21.3", "Services, livraison (21,3 %)"], ["custom", "Autre taux"]];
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
const FREQS = { week: "Chaque semaine", month: "Chaque mois", year: "Chaque année", days: "Tous les X jours" };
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
  const d = { v: 6, sections: [], ops: [], pending: [], recurring: [], goals: [], events: [], bankRules: [], bankSeen: [], notesList: [], trash: [], notes: "", lastExport: null,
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
      // Historique des taux URSSAF : chaque taux s'applique à partir de sa date.
      const rates = [];
      if (Array.isArray(x.rates)) for (const r of x.rates.slice(0, 50)) if (r && isDate(r.from)) rates.push({ from: r.from, rate: clampNum(r.rate, 0, 50, 0, 10) });
      rates.sort((a, b) => (a.from < b.from ? -1 : 1));
      if (!rates.length || rates[0].from > "2000-01-01") rates.unshift({ from: "2000-01-01", rate: rates.length ? 0 : clampNum(x.rate, 0, 50, 0, 10) });
      d.sections.push({ id: x.id, name, color: isColor(x.color) ? x.color : COLORS[0], notes: str(x.notes, 20000), pinned: x.pinned === true,
        kind: Object.keys(KINDS).includes(x.kind) ? x.kind : "service", rate: rates[rates.length - 1].rate, rates, reinvest: clampNum(x.reinvest, 0, 100, 0, 1),
        premium: Object.keys(PREMIUM).includes(x.premium) ? x.premium : "", archived: x.archived === true, vl: [0, 1, 1.7, 2.2].includes(Number(x.vl)) ? Number(x.vl) : 0,
        reinvestOn: typeof x.reinvestOn === "boolean" ? x.reinvestOn : x.kind === "revente", pauses: cleanPauses(x.pauses) });
      // Dépenses du quotidien : couleur discrète choisie par l'appli.
      const last = d.sections[d.sections.length - 1];
      if (last.kind === "perso" && last.name === "Dépenses du quotidien" && last.color === COLORS[3]) last.color = COLORS[7];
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
      d.ops.push({ id, sectionId: o.sectionId, type: o.type, cents: c, date: o.date, label: str(o.label, 80).trim(), pay: payOk(o.pay), rec: okId(o.rec) ? o.rec : "", need: o.need === true && o.type !== "rev", cat: o.type === "dep" && DAILY_LABEL[o.cat] ? o.cat : "" });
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
        expected: isDate(o.expected) ? o.expected : o.date, label: str(o.label, 80).trim(), pay: payOk(o.pay), need: o.need === true && o.type !== "rev", rec: okId(o.rec) ? o.rec : "" });
    }
  }
  if (Array.isArray(obj.recurring)) {
    for (const r of obj.recurring.slice(0, 300)) {
      if (!r || typeof r !== "object" || !okId(r.id) || !ids.has(r.sectionId) || !TYPE_KEYS.includes(r.type) || !isDate(r.next) || !Object.keys(FREQS).includes(r.freq)) continue;
      const c = okCents(r.cents);
      if (c === null) continue;
      d.recurring.push({ id: r.id, sectionId: r.sectionId, type: r.type, cents: c, freq: r.freq, next: r.next,
        day: clampNum(r.day, 1, 31, Number(r.next.slice(8)), 1), every: r.freq === "days" ? clampNum(r.every, 1, 365, 30, 1) : 0, label: str(r.label, 80).trim(), paused: r.paused === true, need: r.need === true && r.type !== "rev" });
    }
  }
  if (Array.isArray(obj.events)) {
    const eIds = new Set();
    for (const e of obj.events.slice(0, 3000)) {
      if (!e || typeof e !== "object" || !isDate(e.date)) continue;
      const title = str(e.title, 60).trim();
      if (!title) continue;
      const id = okId(e.id) && !eIds.has(e.id) ? e.id : uid();
      eIds.add(id);
      const okT = (v) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : "");
      const start = okT(e.start);
      d.events.push({ id, title, date: e.date, start, end: start ? okT(e.end) : "", place: str(e.place, 80).trim(), note: str(e.note, 300) });
    }
  }
  if (Array.isArray(obj.bankRules)) {
    for (const r of obj.bankRules.slice(0, 500)) {
      if (!r || typeof r !== "object" || typeof r.key !== "string" || !r.key.trim()) continue;
      if (r.act === "ignore") d.bankRules.push({ key: str(r.key, 60), act: "ignore", sectionId: "", type: "" });
      else if (r.act === "assign" && ids.has(r.sectionId) && TYPE_KEYS.includes(r.type)) d.bankRules.push({ key: str(r.key, 60), act: "assign", sectionId: r.sectionId, type: r.type });
    }
  }
  // Notes : plusieurs par activité. Les anciennes notes (une par activité) sont reprises une fois.
  const okTime = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v) ? v : null);
  const nowT = new Date().toISOString();
  if (Array.isArray(obj.notesList)) {
    const nIds = new Set();
    for (const n of obj.notesList.slice(0, 3000)) {
      if (!n || typeof n !== "object" || typeof n.body !== "string" || !n.body.trim()) continue;
      const id = okId(n.id) && !nIds.has(n.id) ? n.id : uid();
      nIds.add(id);
      const rich = cleanRich(n.rich);
      d.notesList.push({ id, sectionId: ids.has(n.sectionId) ? n.sectionId : "", body: rich ? richText(rich).slice(0, 20000) : str(n.body, 20000), created: okTime(n.created) || nowT, updated: okTime(n.updated) || nowT, pinned: n.pinned === true,
        ...(rich ? { rich } : {}), ...(NOTE_TINTS[n.tint] && n.tint !== "white" ? { tint: n.tint } : {}) });
    }
  }
  // Anciennes notes (une par activité, ou une sauvegarde d'avant) : reprises une seule fois, sans doublon.
  const legacy = (sid, body) => { if (body.trim() && !d.notesList.some((n) => n.sectionId === sid && n.body === body)) d.notesList.push({ id: uid(), sectionId: sid, body, created: nowT, updated: nowT }); };
  legacy("", d.notes);
  for (const x of d.sections) legacy(x.id, x.notes);
  d.notes = "";
  for (const x of d.sections) x.notes = "";
  // Corbeille : 30 jours, chaque élément est revérifié au moment où on le restaure.
  if (Array.isArray(obj.trash)) {
    const limit = Date.now() - 30 * 86400000;
    for (const x of obj.trash.slice(0, 500)) {
      if (!x || typeof x !== "object" || !Object.keys(TRASH_KINDS).includes(x.kind) || !okTime(x.at) || Date.parse(x.at) < limit) continue;
      if (!x.item || typeof x.item !== "object") continue;
      d.trash.push({ id: okId(x.id) ? x.id : uid(), kind: x.kind, at: x.at, label: str(x.label, 120), item: x.item, extra: x.extra && typeof x.extra === "object" ? x.extra : null });
    }
  }
  if (Array.isArray(obj.bankSeen)) d.bankSeen = obj.bankSeen.filter((x) => typeof x === "string" && x.length <= 120).slice(-20000);
  const st = obj.settings && typeof obj.settings === "object" ? obj.settings : {};
  // Règles de réinvestissement automatiques (ajustées avec le conseiller, pas par l'utilisateur).
  d.settings = { savePct: clampNum(st.savePct, 0, 100, 20, 1), urssafFreq: st.urssafFreq === "quarter" ? "quarter" : "month",
    reinvestRevente: clampNum(st.reinvestRevente, 0, 100, 30, 1), reinvestService: clampNum(st.reinvestService, 0, 100, 10, 1) };
  if (ACCENTS[st.accent]) d.settings.accent = st.accent;
  if (st.links && typeof st.links === "object") d.settings.links = { claude: cleanLink(st.links.claude, "claude"), gemini: cleanLink(st.links.gemini, "gemini") };
  const db = okCents(st.dailyBudget); if (db) d.settings.dailyBudget = db;
  if (st.catBudgets && typeof st.catBudgets === "object") {
    const cb = {};
    for (const [k, v] of Object.entries(st.catBudgets)) if (DAILY_LABEL[k] && okCents(v)) cb[k] = okCents(v);
    if (Object.keys(cb).length) d.settings.catBudgets = cb;
  }
  if (isDate(st.lockLater)) d.settings.lockLater = st.lockLater;
  if (Array.isArray(obj.urssafPaid)) {
    for (const u of obj.urssafPaid.slice(0, 500)) {
      if (!u || typeof u !== "object" || typeof u.period !== "string" || !/^\d{4}-(\d{2}|T[1-4])$/.test(u.period) || !isDate(u.date)) continue;
      const c = okCents(u.cents);
      if (c !== null) d.urssafPaid.push({ period: u.period, cents: c, date: u.date });
    }
  }
  return d;
}
// Si les données enregistrées ne peuvent pas être lues, l'appli ne les écrase jamais : elle en garde une copie de secours
// et refuse d'enregistrer par-dessus, jusqu'à une restauration.
let loadBroken = false;
function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); return clean(JSON.parse(raw)); }
  catch (e) {
    if (raw) { loadBroken = true; try { if (!localStorage.getItem(KEY + ".secours")) localStorage.setItem(KEY + ".secours", raw); } catch (e2) {} }
    return clean(null);
  }
}
let saveOk = true;
function save() {
  if (loadBroken) { saveOk = false; return false; }
  if (encCfg()) {
    if (encLocked || !dek) { saveOk = false; return false; }
    queueEncWrite(); saveOk = true; dataVer++; scheduleCopy();
    return true;
  }
  try { localStorage.setItem(KEY, JSON.stringify(data)); saveOk = true; dataVer++; scheduleCopy(); }
  catch (e) { saveOk = false; }
  return saveOk;
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

let data = load();
encLocked = !!encCfg();

// ---------- Opérations récurrentes ----------
function addPeriod(iso, freq, day, every) {
  const d = dateOf(iso);
  if (freq === "days") d.setDate(d.getDate() + Math.max(1, every || 30));
  else if (freq === "week") d.setDate(d.getDate() + 7);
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
      // Un revenu récurrent arrive « en attente » : il ne compte qu'une fois que tu confirmes l'avoir reçu.
      if (r.type === "rev") data.pending.push({ id: uid(), sectionId: r.sectionId, type: "rev", cents: r.cents, date: r.next, expected: r.next, label: r.label || recName(r), pay: "", need: false, rec: r.id });
      else data.ops.push({ id: uid(), sectionId: r.sectionId, type: r.type, cents: r.cents, date: r.next, label: r.label, pay: "", rec: r.id, need: !!r.need });
      r.next = addPeriod(r.next, r.freq, r.day, r.every);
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
// Taux URSSAF d'une activité : à une date donnée (historique), sinon le taux actuel.
const rateOf = (id, iso) => { const x = sectionById(id); return x ? (iso ? rateAt(x, iso) : x.rate) : 0; };
// Réserve URSSAF : taux en vigueur à la date de chaque revenu, appliqué à ce qui est encaissé.
const urssafOf = (ops) => Math.round(ops.reduce((a, o) => a + (o.type === "rev" ? (o.cents * (rateOf(o.sectionId, o.date) + vlOf(o.sectionId))) / 100 : 0), 0));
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
let heroOpen = false;
function heroBlock(scopeOps) {
  const ops = scopeOps.filter(inPeriod);
  const t = totals(ops), urs = urssafOf(ops), net = t.net - urs;
  const r = prevSameRange();
  const pOps = r ? between(scopeOps, r.from, r.to) : null;
  const p = pOps ? totals(pOps) : null;
  const pNet = pOps ? p.net - urssafOf(pOps) : null;
  const full = prevFullRange();
  const fOps = full ? between(scopeOps, full.from, full.to) : null;
  const value = h("span", { class: "num-val", text: signed(lastHero) });
  countUp(value, net);
  // Le détail (période précédente, comparaison, URSSAF) s'ouvre en touchant le montant.
  const sub = h("div", { class: "hero-sub", hidden: !heroOpen },
    fOps ? h("span", { class: "prev num", text: `${full.name} : ${signed(pocketOf(fOps))}` }) : null,
    p ? deltaChip(net, pNet, true, r.label) : null,
    urs ? h("span", { class: "prev num", text: `Avant URSSAF : ${signed(t.net)}, URSSAF : −${money(urs)}` }) : null);
  const big = h("p", { class: "big num " + tone(net), role: "button", tabindex: "0", "aria-expanded": String(heroOpen), "aria-label": signed(net) + ", toucher pour comparer" },
    net ? h("span", { class: "arrow", "aria-hidden": "true", text: net > 0 ? "▲" : "▼" }) : null, value);
  const toggle = () => { heroOpen = !heroOpen; sub.hidden = !heroOpen; big.setAttribute("aria-expanded", String(heroOpen)); };
  big.addEventListener("click", toggle);
  big.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
  return [
    h("div", { class: "hero" }, h("p", { class: "what", text: "Net " + periodText() }), big, sub),
    h("div", { class: "tiles" },
      tile("rev", "Revenus", t.rev, p && p.rev, true),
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
function calendarBlock(ops, pend, secId) {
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
  const recByDay = new Map();
  for (const x of recurringBetween(prefix + "-01", prefix + "-" + pad(days), secId || null)) { const d = Number(x.date.slice(8)); recByDay.set(d, (recByDay.get(d) || []).concat(x.r)); }
  const cap = h("p", { class: "cap", "aria-live": "polite", text: "Touche un jour, ou deux fois pour l'ouvrir en grand." });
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
    const exp = expByDay.get(d) || [], rec = recByDay.get(d) || [];
    const isRest = restDay(iso, secId ? [sectionById(secId)].filter(Boolean) : null);
    const cls = "cal-day" + (x ? (net > 0 ? " pos" : net < 0 ? " neg" : " flat") : "") + (iso === today ? " today" : "") + (isRest ? " rest" : "");
    const cell = h("button", { type: "button", class: cls, "aria-pressed": "false", "aria-label": `${d} ${MONTHS_LONG[M]} : ${x ? signed(net) : "aucune opération"}${isRest ? ", en pause" : ""}${exp.length ? ", versement attendu" : ""}${rec.length ? ", opération récurrente prévue" : ""}` },
      h("span", { class: "cal-n", text: String(d) }), x ? h("span", { class: "cal-v num", text: compact(net) }) : null,
      exp.length ? h("span", { class: "cal-exp", "aria-hidden": "true" }) : null,
      rec.length ? h("span", { class: "cal-recs", "aria-hidden": "true" },
        rec.some((x) => x.type === "rev") ? h("span", { class: "cal-rec in" }) : null,
        rec.some((x) => x.type !== "rev") ? h("span", { class: "cal-rec out" }) : null) : null);
    cell.addEventListener("click", () => {
      if (doubleTap("cal" + iso)) { daySheet(iso, secId || null, false); return; }
      grid.querySelectorAll('[aria-pressed="true"]').forEach((b) => b.setAttribute("aria-pressed", "false"));
      cell.setAttribute("aria-pressed", "true");
      const bits = [x ? `${x.n} opération${x.n > 1 ? "s" : ""}` : "", exp.length ? `${exp.length} attendu${exp.length > 1 ? "s" : ""}` : "", rec.length ? `${rec.length} prévu${rec.length > 1 ? "s" : ""}` : ""].filter(Boolean);
      cap.replaceChildren(h("strong", { class: tone(net), text: `${arrowOf(net)}${d} ${MONTHS_LONG[M]}${x ? " : " + signed(net) : ""}` }),
        h("span", { text: bits.length ? " · " + bits.join(", ") : " · rien" }),
        h("button", { type: "button", class: "link small cap-open", text: "Détail", onclick: () => daySheet(iso, secId || null, false) }));
      cap.className = "cap";
    });
    grid.append(cell);
  }
  const nav = h("div", { class: "cal-nav" },
    h("button", { type: "button", class: "round", "aria-label": "Mois précédent", text: "‹", onclick: () => { calOffset--; render("right"); } }),
    h("button", { type: "button", class: "round", "aria-label": "Mois suivant", text: "›", disabled: calOffset >= 6, onclick: () => { calOffset++; render("left"); } }));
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

// ---------- Sauvegarde : rappel discret ----------
function daysSince(iso) { return iso ? Math.floor((Date.now() - dateOf(iso).getTime()) / 86400000) : null; }
function backupBanner(minDays) {
  if (data.ops.length < 5) return null;
  const n = daysSince(data.lastExport);
  if (n !== null && n < (minDays || 7)) return null;
  return h("div", { class: "banner", role: "status" },
    h("span", { text: n === null ? "Pas encore de sauvegarde dans iCloud." : `Dernière sauvegarde dans iCloud il y a ${n} jours.` }),
    h("button", { class: "link", type: "button", text: "Sauvegarder", onclick: exportData }));
}

// ---------- Menu et navigation ----------
// Adresses : #/ dashboard, #/activites, #/recurrent, #/calendrier, #/objectifs, #/notes, #/analyse,
// #/sauvegarde, #/a/<id>/<onglet> pour une activité (resume, jours, operations, notes).
const ACT_TABS = [["resume", "Résumé"], ["jours", "Jour par jour"], ["operations", "Opérations"], ["notes", "Notes"]];
const PAGES = ["activites", "recurrent", "depenses", "cagnotte", "calendrier", "objectifs", "urssaf", "notes", "analyse", "conseils", "sauvegarde", "corbeille"];
function currentRoute() { return routeOf(location.hash); }
const actHref = (sec, tab) => "#/a/" + encodeURIComponent(sec.id) + (tab && tab !== "resume" ? "/" + tab : "");
let navDir = "fade";
function go(hash, dir) { navDir = dir || "fade"; navTo(hash); }

const menu = document.getElementById("menu");
// Le Dashboard : l'entrée principale, avec le résultat du mois.
function dashLink(current) {
  const r = { from: isoOf(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), to: todayISO() };
  const net = totals(between(data.ops, r.from, r.to)).net;
  return h("a", { href: "#/", class: "m-dash", "aria-current": current ? "page" : null, onclick: () => { navDir = "fade"; menu.close(); } },
    h("span", { class: "m-dash-title", text: "Dashboard" }),
    h("span", { class: "m-dash-sub num", text: `${capFirst(MONTHS_LONG[new Date().getMonth()])} : ${arrowOf(net)}${signed(net)}` }));
}
menu.addEventListener("click", (e) => { if (e.target === menu && !menu.classList.contains("drag")) closeMenuSoft(); });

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
    h("button", { class: "voice-ball", type: "button", "aria-label": "Parler à l'appli", onclick: openVoice }, micIcon(26)));
}
function archBtn() {
  const n = archivedSecs().length;
  return n ? h("button", { type: "button", class: "arch-btn", onclick: archivedSheet }, h("span", { text: "Activités archivées" }), h("span", { class: "arch-count", text: String(n) })) : null;
}
function firstActivityCard() {
  return h("div", { class: "empty" },
    h("p", { text: "Commence par créer tes activités : Uber, Vinted, achat-revente, dépenses perso… Chacune aura son propre dashboard." }),
    h("button", { class: "btn primary", type: "button", text: "Créer ma première activité", onclick: () => sectionSheet() }),
    h("label", { class: "btn" }, "Restaurer une sauvegarde", h("input", { type: "file", accept: "application/json,.json", hidden: true, onchange: importData })));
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
  return h("div", { class: "pager", "aria-hidden": "true" }, dots, h("span", { class: "pg-hint", text: currentId === null ? capFirst(longDay(todayISO())) : "" }));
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
const swipePage = () => { const r = currentRoute(); return r.page === "dash" || (r.page === "act" && r.tab === "resume"); };

// ---------- Tableau de bord ----------
function dashView() {
  const view = [...pageHeader("Dashboard", null, null, "top-dash"), pager(null)];
  if (data.sections.length === 0) { view.push(firstActivityCard(), h("div", { class: "fab-zone" }, h("button", { class: "voice-ball", type: "button", "aria-label": "Parler à l'appli", onclick: openVoice }, micIcon(26)))); return view; }
  // Le principal d'abord : le résultat, la courbe, puis le détail par activité et la répartition.
  const [hero, tl] = heroBlock(data.ops);
  // Plus de 10 jours sans copie hors du téléphone : rappel en haut, un geste suffit.
  view.push(backupBanner(10), pauseBanner(liveSecs()), periodControl(), hero, lineChart(data.ops, liveSecs()), tl, activitiesTable(data.ops), repartitionBlock(data.ops));
  view.push(adviceTeaser(), upcomingCard(7), forecastBlock(), todoCard());
  view.push(fab(null));
  return view;
}

// ---------- Activités ----------
function activitiesView() {
  const view = [...pageHeader("Activités"), periodControl()];
  if (liveSecs().length === 0) { view.push(firstActivityCard()); if (archivedSecs().length) view.push(archBtn()); return view; }
  const rowOf = (sec, small) => {
    const ops = opsOf(sec.id).filter(inPeriod), net = pocketOf(ops);
    return h("div", { class: "reo-row" + (small ? " perso-row" : ""), "data-id": sec.id },
      small ? null : h("button", { type: "button", class: "reo-handle", "aria-label": `Déplacer ${sec.name} (flèches haut et bas)` }, barsIcon()),
      activityButton(sec, "row", [
        secDot(sec),
        h("span", { class: "main" }, h("span", { class: "name" }, sec.name, sec.pinned && !small ? pinIcon() : null),
          small ? null : h("span", { class: "sub num", text: pauseState(sec) ? pauseState(sec).text : (sec.kind === "revente" ? "Revente" : "Service") + (sec.rate ? `, ${pctText(sec.rate + (sec.vl || 0))}` : "") })),
        h("span", { class: "amt num " + (small ? (net < 0 ? "muted" : "") : tone(net)), text: small ? (net ? "−" + money(-net) : money(0)) : arrowOf(net) + signed(net) }),
        h("span", { class: "chev", "aria-hidden": "true", text: "›" })]));
  };
  const pro = liveSecs().filter((x) => x.kind !== "perso"), perso = liveSecs().filter((x) => x.kind === "perso");
  if (pro.length) { const list = h("div", { class: "group reo" }, pro.map((sec) => rowOf(sec, false))); reorderable(list); view.push(list); }
  if (perso.length) view.push(h("h2", { class: "sec sec-muted", text: "Mes dépenses" }), h("div", { class: "group perso-group" }, perso.map((sec) => rowOf(sec, true))));
  view.push(tip("info", "Astuces", "Tire les trois barres pour changer l'ordre. Appui long sur une activité : épingler, mettre en pause, modifier, archiver."));
  view.push(h("button", { class: "add-act", type: "button", text: "Ajouter une activité", onclick: () => sectionSheet() }));
  view.push(archBtn());
  view.push(fab(null));
  return view;
}

// ---------- Opérations (toutes activités) ----------
let opsFilter = "all";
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
function calLegend() {
  const item = (cls, label) => h("span", { class: "lg-item" }, h("span", { class: "lg-sw " + cls, "aria-hidden": "true" }), h("span", { text: label }));
  return h("div", { class: "cal-legend" }, item("lg-gain", "Gagné"), item("lg-loss", "Perdu"), item("lg-exp", "Paiement attendu"), item("lg-in", "Revenu prévu"), item("lg-out", "Dépense prévue"));
}
function calendarView() {
  const view = [...pageHeader("Calendrier"), pendingChip(null),
    calLegend(),
    calendarBlock(data.ops, pendingList(null)), agendaBlock(), upcomingCard(30)];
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
  const view = [...pageHeader("Objectifs"), tip("info", "Comment ça marche", "Un montant, une date : l'appli calcule la part de chaque bénéfice à mettre de côté."),
    goalPlanCard()];
  if (!data.goals.length) {
    view.push(h("div", { class: "empty" },
      h("p", { text: "Aucun objectif pour l'instant. Par exemple : mariage, 10 000 € d'ici juin 2028." }),
      h("button", { class: "btn primary", type: "button", text: "Créer mon premier objectif", onclick: () => goalSheet() })));
    view.push(h("section", { class: "card" }, h("div", { class: "field" }, h("span", { text: "Épargne minimum sur ce qui te reste (même sans objectif)" }), h("div", { class: "range" }, range, out))));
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
      h("div", { class: "card-head" }, h("h2", null, goalDot(g), " ", g.name),
        h("button", { class: "link", type: "button", text: "Modifier", onclick: () => goalSheet(g) })),
      h("p", { class: "g-amount num" }, h("strong", { text: money(st.saved) }), ` sur ${money(g.target)}`),
      goalProgress(g, st.pct, done),
      h("div", { class: "scale num" }, h("span", { text: st.pct + " %" }), h("span", { text: "d'ici le " + longDate(g.deadline) })),
      done || st.days < 0 ? null : h("p", { class: "g-need" }, "Mets de côté ", h("strong", { class: "num", text: money(st.perMonth) }), ` par mois pendant ${st.months} mois.`),
      done || st.days < 0 ? null : goalPerProfit(g),
      status,
      h("div", { class: "btns" }, h("button", { class: "btn primary", type: "button", text: "+ Ajouter de l'argent", onclick: () => contribSheet(g) })));
    view.push(card);
  }
  view.push(h("p", { class: "lead num", text: `Au total, tes objectifs demandent ${money(monthly)} par mois.` }));
  view.push(h("button", { class: "add-act", type: "button", text: "Nouvel objectif", onclick: () => goalSheet() }));
  view.push(h("section", { class: "card" }, h("div", { class: "field" }, h("span", { text: "Épargne minimum sur ce qui te reste (même sans objectif)" }), h("div", { class: "range" }, range, out)),
    tip("info", "À quoi ça sert", "Si tes objectifs demandent moins, l'appli met quand même cette part de côté dans Gestion.")));
  return view;
}

function goalProgress(g, pct, done) {
  const el = progress(pct, done);
  el.querySelector("span").style.background = goalGrad(g.color);
  return el;
}
function goalPerProfit(g) {
  const parts = goalSplit(10000), x = parts.find((p) => p.g.id === g.id);
  return x ? h("p", { class: "g-per" }, "Sur chaque bénéfice de 100 € : ", h("strong", { class: "num", text: money(x.cents) })) : null;
}

// ---------- Notes ----------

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
    for (const r of data.recurring) lines.push(`- ${recName(r)} : ${TYPE_LABEL[r.type].toLowerCase()} de ${money(r.cents)}, ${freqText(r).toLowerCase()}${r.paused ? " (en pause)" : ""}`);
  }
  lines.push("\nMa question : ");
  return lines.join("\n");
}
function analysisView() {
  const view = [...pageHeader("Analyse", null, null, "top-analyse"),
  ];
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
      tip("info", "D'où vient ce repère", "Règle 50/30/20 appliquée à ton bénéfice moyen, réserve URSSAF déjà retirée. Ce n'est pas un conseil financier personnalisé."),
      goalsMonthly > 0 ? h("p", { class: goalsMonthly <= base * 0.2 ? "gain" : "loss",
        text: `${goalsMonthly <= base * 0.2 ? "▲" : "▼"} Tes objectifs demandent ${money(goalsMonthly)} par mois : ${goalsMonthly <= base * 0.2 ? "c'est dans ta capacité d'épargne." : "c'est plus que ta capacité d'épargne estimée."}` }) : null));
    view.push(...analysisExtra());
  }
  view.push(h("a", { class: "btn primary block", href: "#/conseils", text: "Voir mes conseils" }));
  return view;
}


// ---------- Conseiller intégré : l'appli analyse tes chiffres et te conseille, sans IA ni connexion ----------
// Repères 2026 (sources officielles : service-public, impots.gouv) : plafonds micro-entreprise et franchise de TVA.
const LIMITS_2026 = { microVente: 20310000, microService: 8360000, tvaVente: 8500000, tvaService: 3750000 };
const LEVELS = { alerte: { label: "Alerte", rank: 0 }, attention: { label: "À surveiller", rank: 1 }, idee: { label: "Idée", rank: 2 }, bon: { label: "Point fort", rank: 3 } };
const pctOf = (a, b) => (b ? Math.round((a / b) * 100) : 0);
// Dépenses obligatoires par mois : la plus haute entre la moyenne constatée et les récurrences obligatoires.
function needsMonthly() {
  const last3 = monthsBack(3, true);
  const seen = last3.reduce((a, m) => a + between(data.ops, m.from, m.to).filter((o) => o.need && o.type !== "rev").reduce((s, o) => s + o.cents, 0), 0) / 3;
  const rec = data.recurring.filter((r) => !r.paused && r.need && r.type !== "rev").reduce((a, r) => a + monthlyEq(r), 0);
  return Math.round(Math.max(seen, rec));
}
const isSafetyGoal = (g) => /precaution|securite|urgence|coussin|imprevu/.test(norm(g.name));
function activityStats(sec, months) {
  const from = months[months.length - 1].from, to = months[0].to;
  const ops = between(opsOf(sec.id), from, to), t = totals(ops), urs = urssafOf(ops);
  const days = new Set(ops.filter((o) => o.type === "rev").map((o) => o.date)).size;
  return { sec, ops, t, urs, net: t.net - urs, days, perDay: days ? Math.round(t.rev / days) : 0, margin: t.rev ? (t.net - urs) / t.rev : 0, roi: t.inv ? (t.rev - t.dep - t.inv - urs) / t.inv : null };
}
// Note sur 100 : marge, sécurité, régularité, diversification, charges fixes.
function healthScore() {
  const last3 = monthsBack(3, true), a = avgOver(data.ops, last3);
  const left = a.net - a.urs, keep = a.rev ? left / a.rev : 0;
  const needs = needsMonthly(), saved = data.goals.reduce((s, g) => s + goalStats(g).saved, 0);
  const nets = monthsBack(6, true).map((m) => pocketOf(between(data.ops, m.from, m.to)));
  const mean = nets.reduce((s, v) => s + v, 0) / nets.length;
  const sd = Math.sqrt(nets.reduce((s, v) => s + (v - mean) ** 2, 0) / nets.length);
  const cv = mean > 0 ? sd / mean : 1;
  const earn = liveSecs().filter((x) => x.kind !== "perso").map((x) => totals(between(opsOf(x.id), last3[2].from, last3[0].to)).rev);
  const totalRev = earn.reduce((s, v) => s + v, 0), maxShare = totalRev ? Math.max(...earn) / totalRev : 1;
  const fixedOut = data.recurring.filter((r) => !r.paused && r.type !== "rev").reduce((s, r) => s + monthlyEq(r), 0);
  const fixedRatio = a.rev ? fixedOut / a.rev : fixedOut ? 1 : 0;
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const pillars = [
    ["Marge", 25, a.rev ? clamp(keep / 0.25) : 0, a.rev ? `Il te reste ${pctOf(left, a.rev)} % de ce qui rentre` : "Pas encore de revenus"],
    ["Sécurité", 25, needs ? clamp(saved / (3 * needs)) : 0.4, needs ? `${(saved / needs).toFixed(1).replace(".", ",")} mois de dépenses obligatoires de côté` : "Indique tes besoins obligatoires"],
    ["Régularité", 20, clamp(1 - cv), mean > 0 ? (cv < 0.35 ? "Revenus réguliers" : "Revenus qui varient beaucoup") : "Pas assez d'historique"],
    ["Diversification", 15, earn.length > 1 ? clamp((1 - maxShare) / 0.5) : 0.2, earn.length > 1 ? `Ta plus grosse activité : ${pctOf(maxShare * 100, 100)} % des revenus` : "Une seule source de revenus"],
    ["Charges fixes", 15, clamp(1 - fixedRatio / 0.6), a.rev ? `${pctOf(fixedOut, a.rev)} % de tes revenus partent en charges fixes` : "—"]];
  const score = Math.round(pillars.reduce((s, p) => s + p[1] * p[2], 0));
  const label = score >= 75 ? "Solide" : score >= 55 ? "Correct" : score >= 35 ? "Fragile" : "À risque";
  return { score, label, pillars };
}
function advice() {
  const out = [];
  const add = (level, title, text, action) => out.push({ level, title, text, action });
  const today = todayISO(), now = new Date();
  const last3 = monthsBack(3, true), a = avgOver(data.ops, last3);
  const hasHist = last3.some((m) => between(data.ops, m.from, m.to).length);
  const earnSecs = liveSecs().filter((x) => x.kind !== "perso");
  if (!data.ops.length) { add("idee", "Commence par tes chiffres", "Ajoute tes revenus et tes dépenses (ou importe ton relevé) : les conseils se calculent tout seuls.", { label: "Ajouter une opération", fn: () => opSheet(null) }); return out; }
  // Marge : combien il reste vraiment
  const left = a.net - a.urs;
  if (hasHist && a.rev) {
    const keep = left / a.rev;
    if (left < 0) add("alerte", "Tu perds de l'argent chaque mois", `En moyenne, ${money(-left)} de plus sortent que ce qui rentre (3 derniers mois). Coupe d'abord les dépenses non obligatoires, puis vise un revenu plus régulier.`, { label: "Voir mes dépenses", href: "#/depenses" });
    else if (keep < 0.1) add("attention", "Il te reste trop peu", `Il te reste ${pctOf(left, a.rev)} % de ce qui rentre. Les experts visent au moins 20 % pour épargner et encaisser les imprévus.`);
    else if (keep >= 0.2) add("bon", "Bonne marge", `Il te reste ${pctOf(left, a.rev)} % de ce qui rentre, après dépenses et URSSAF : c'est au-dessus des 20 % recommandés.`);
  }
  // Coussin de sécurité
  const needs = needsMonthly(), saved = data.goals.reduce((s, g) => s + goalStats(g).saved, 0);
  if (needs > 0) {
    const months = saved / needs;
    if (!data.goals.some(isSafetyGoal)) add(months < 1 ? "alerte" : "attention", "Crée ton épargne de précaution",
      `Règle de base en finance : garder 3 à 6 mois de dépenses obligatoires de côté, soit ${money(3 * needs)} à ${money(6 * needs)} pour toi. Avec des revenus qui varient (livraison, revente), vise plutôt 6 mois.`,
      { label: "Créer l'objectif", fn: () => { const d = new Date(); d.setMonth(d.getMonth() + 12); data.goals.push({ id: uid(), name: "Épargne de précaution", target: 3 * needs, deadline: isoOf(d), created: today, color: GOAL_TONES[4][0], contribs: [] }); save(); go("#/objectifs", "fade"); toast("Objectif créé : 3 mois de dépenses obligatoires"); } });
    else if (months < 3) add("attention", "Coussin de sécurité trop mince", `Tu as ${months.toFixed(1).replace(".", ",")} mois de dépenses obligatoires de côté. Objectif : 3 mois minimum (${money(3 * needs)}).`);
    else add("bon", "Coussin de sécurité en place", `${months.toFixed(1).replace(".", ",")} mois de dépenses obligatoires de côté : tu peux encaisser un coup dur.`);
  } else add("idee", "Indique tes dépenses obligatoires", "Coche « Besoin obligatoire » sur ton loyer, ton carburant, tes assurances : l'appli calculera ton coussin de sécurité.");
  // Activités : la meilleure, celles qui perdent, la dépendance
  const stats = earnSecs.map((sec) => activityStats(sec, last3)).filter((s) => s.ops.length);
  const totalRev = stats.reduce((s, x) => s + x.t.rev, 0);
  for (const s of stats) if (s.net < 0) add("alerte", `${s.sec.name} te fait perdre de l'argent`, `${money(-s.net)} de perte sur 3 mois (${money(s.t.rev)} encaissés, ${money(s.t.dep + s.t.inv)} sortis). Monte tes prix, réduis les frais ou mets l'activité en pause.`, { label: "Ouvrir l'activité", href: actHref(s.sec) });
  const best = stats.filter((s) => s.net > 0).sort((x, y) => y.net - x.net)[0];
  if (best && stats.length > 1) add("bon", `${best.sec.name} est ta meilleure activité`, `${money(best.net)} net sur 3 mois, avec une marge de ${Math.round(best.margin * 100)} %.${best.perDay ? ` Environ ${money(best.perDay)} par jour travaillé.` : ""} C'est là que ton temps rapporte le plus.`);
  if (totalRev && stats.length) {
    const top = stats.slice().sort((x, y) => y.t.rev - x.t.rev)[0], share = top.t.rev / totalRev;
    if (share > 0.75) add("attention", `Tout repose sur ${top.sec.name}`, `${Math.round(share * 100)} % de tes revenus viennent de là. Si la plateforme change ses règles ou si tu t'arrêtes, tout s'arrête : développe une deuxième source.`);
  }
  // Comparer les activités de service : € par jour travaillé
  const svc = stats.filter((s) => s.sec.kind === "service" && s.days >= 3).sort((x, y) => y.perDay - x.perDay);
  if (svc.length > 1) add("idee", "Où ton temps rapporte le plus", svc.map((s) => `${s.sec.name} : ${money(s.perDay)} par jour travaillé`).join(", ") + ". Donne la priorité à la première quand tu choisis quoi faire.");
  // Achat-revente : rentabilité de l'argent investi, stock qui dort
  const six = monthsBack(6, true);
  for (const sec of earnSecs.filter((x) => x.kind === "revente")) {
    const s = activityStats(sec, six);
    if (!s.t.inv) continue;
    if (s.roi < 0) add("attention", `${sec.name} : stock pas encore rentabilisé`, `Sur 6 mois tu as investi ${money(s.t.inv)} et il manque encore ${money(Math.round(-s.roi * s.t.inv))} de ventes pour rentrer dans tes frais. Repère classique en revente : revendre au moins 2 fois le prix d'achat.`);
    else if (s.roi >= 0.3) add("bon", `${sec.name} : investissement rentable`, `Chaque euro investi t'a rapporté ${(1 + s.roi).toFixed(2).replace(".", ",")} € sur 6 mois. Tu peux réinvestir une part plus grande des bénéfices.`);
    const d60 = isoOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 60));
    const r60 = totals(between(opsOf(sec.id), d60, today));
    if (r60.inv > 0 && r60.rev < r60.inv * 0.6) add("attention", `${sec.name} : ton stock dort`, `Tu as acheté pour ${money(r60.inv)} en 2 mois mais vendu seulement ${money(r60.rev)}. Avant de racheter, écoule ce que tu as (baisse de prix, lots, photos refaites).`);
  }
  // Dépenses en hausse ce mois-ci, dépenses du quotidien
  const mNow = monthRange(0), dNow = now.getDate();
  const curDep = between(data.ops, mNow.from, today).filter((o) => o.type === "dep").reduce((s, o) => s + o.cents, 0);
  const prevM = monthRange(-1), prevSame = isoOf(new Date(now.getFullYear(), now.getMonth() - 1, Math.min(dNow, new Date(now.getFullYear(), now.getMonth(), 0).getDate())));
  const prevDep = between(data.ops, prevM.from, prevSame).filter((o) => o.type === "dep").reduce((s, o) => s + o.cents, 0);
  if (prevDep > 0 && curDep > prevDep * 1.25 && curDep - prevDep > 3000) add("attention", "Tes dépenses grimpent", `${money(curDep)} dépensés ce mois-ci contre ${money(prevDep)} à la même date le mois dernier (+${pctOf(curDep - prevDep, prevDep)} %).`, { label: "Voir le détail", href: "#/depenses" });
  const daily = dailyOps(between(data.ops, mNow.from, today)), dailySum = daily.reduce((s, o) => s + o.cents, 0);
  const cbs = data.settings.catBudgets || {};
  for (const [k, v] of Object.entries(cbs)) { const sp = daily.filter((o) => (o.cat || "autre") === k).reduce((s0, o) => s0 + o.cents, 0); if (sp > v) add("alerte", `Budget ${DAILY_LABEL[k]} dépassé`, `${money(sp)} dépensés ce mois-ci pour un budget de ${money(v)}.`, { label: "Voir", href: "#/depenses" }); }
  if (data.settings.dailyBudget && dailySum > data.settings.dailyBudget) add("alerte", "Budget du quotidien dépassé", `${money(dailySum)} dépensés au quotidien ce mois-ci pour un budget de ${money(data.settings.dailyBudget)}.`, { label: "Voir", href: "#/depenses" });
  else if (daily.length >= 5) {
    const byCat = {};
    for (const o of daily) byCat[o.cat || "autre"] = (byCat[o.cat || "autre"] || 0) + o.cents;
    const [k, v] = Object.entries(byCat).sort((x, y) => y[1] - x[1])[0];
    add("idee", `${DAILY_LABEL[k]} : ton premier poste du quotidien`, `${money(v)} ce mois-ci, ${pctOf(v, dailySum)} % de tes dépenses du quotidien. ${cbs[k] ? "" : "Fixe-toi un budget pour cette catégorie."}`, cbs[k] ? null : { label: "Fixer un budget", fn: () => budgetSheet(k) });
  }
  // Charges fixes et abonnements
  const fixedOut = data.recurring.filter((r) => !r.paused && r.type !== "rev").reduce((s, r) => s + monthlyEq(r), 0);
  if (a.rev && fixedOut > a.rev * 0.5) add("alerte", "Trop de charges fixes", `${money(fixedOut)} par mois de charges fixes, soit ${pctOf(fixedOut, a.rev)} % de tes revenus moyens. Au-delà de 50 %, le moindre mois creux devient difficile.`, { label: "Voir le récurrent", href: "#/recurrent" });
  const subs = data.recurring.filter((r) => !r.paused && r.type === "dep" && !r.need);
  if (subs.length) { const sum = subs.reduce((s, r) => s + monthlyEq(r), 0); if (sum >= 1500) add("idee", "Fais le tri dans tes abonnements", `${subs.length} récurrence${subs.length > 1 ? "s" : ""} non obligatoire${subs.length > 1 ? "s" : ""} : ${money(sum)} par mois, ${money(sum * 12)} par an.`, { label: "Voir le récurrent", href: "#/recurrent" }); }
  // Seuils légaux 2026 (micro-entreprise et TVA)
  const y0 = now.getFullYear() + "-01-01";
  const caOf = (k) => liveSecs().filter((x) => x.kind === k && everTaxed(x)).reduce((s, x) => s + totals(between(opsOf(x.id), y0, today)).rev, 0);
  const caS = caOf("service"), caV = caOf("revente");
  if (caS > LIMITS_2026.tvaService * 0.8) add("alerte", "Seuil de TVA des services bientôt atteint", `${money(caS)} encaissés cette année en services. Au-delà de ${money(LIMITS_2026.tvaService)}, tu dois facturer la TVA (plafond micro : ${money(LIMITS_2026.microService)}). Parles-en à un comptable.`);
  if (caV > LIMITS_2026.tvaVente * 0.8) add("alerte", "Seuil de TVA des ventes bientôt atteint", `${money(caV)} de ventes cette année. Au-delà de ${money(LIMITS_2026.tvaVente)}, la TVA s'applique (plafond micro : ${money(LIMITS_2026.microVente)}).`);
  // Ventes entre particuliers : déclaration des plateformes
  for (const sec of earnSecs.filter((x) => x.kind === "revente" && !everTaxed(x))) {
    const sales = between(opsOf(sec.id), y0, today).filter((o) => o.type === "rev");
    const n = sales.length, sum = sales.reduce((s, o) => s + o.cents, 0);
    if (n >= 20 || sum >= 150000) add("attention", `${sec.name} : les plateformes déclarent tes ventes`, `${n} ventes et ${money(sum)} cette année. À partir de 30 ventes ou 2 000 € par an, la plateforme transmet tes ventes aux impôts. Vendre tes propres affaires reste non imposable, mais acheter pour revendre est une activité commerciale à déclarer.`);
  }
  // Rythme du mois en cours
  if (hasHist && dNow >= 10 && a.net) {
    const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    // Les jours de pause ne comptent pas : on extrapole sur les jours où tu peux vraiment travailler.
    const mEnd = isoOf(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    const doneDays = Math.max(1, dNow - restDaysIn(mNow.from, today)), allDays = Math.max(doneDays, dim - restDaysIn(mNow.from, mEnd));
    const proj = Math.round((pocketOf(between(data.ops, mNow.from, today)) * allDays) / doneDays), avgLeft = a.net - a.urs;
    if (avgLeft > 0 && proj < avgLeft * 0.7) add("attention", "Ce mois-ci, tu es en dessous de ton rythme", `À ce rythme, tu finiras le mois vers ${signed(proj)}, contre ${signed(avgLeft)} en moyenne.`);
    else if (avgLeft > 0 && proj > avgLeft * 1.2) add("bon", "Mois au-dessus de la moyenne", `À ce rythme, tu finiras le mois vers ${signed(proj)}, contre ${signed(avgLeft)} en moyenne. Profites-en pour épargner plus.`);
  }
  // Pas de revenu depuis longtemps
  const lastRev = data.ops.filter((o) => o.type === "rev" && earnSecs.some((x) => x.id === o.sectionId)).reduce((m, o) => (o.date > m ? o.date : m), "");
  if (lastRev && !restDay(today, earnSecs)) {
    const gap = daysSince(lastRev) - restDaysIn(addDaysISO(lastRev, 1), today, earnSecs);
    if (gap >= 7) add("attention", `Aucun revenu depuis ${gap} jours de travail`, "Si c'est voulu (vacances, voiture indisponible), mets l'activité en pause : ces jours ne compteront plus.", earnSecs.length === 1 ? { label: "Mettre en pause", fn: () => pauseSheet(earnSecs[0]) } : null);
  }
  // Meilleurs jours de la semaine
  const top = svc[0] || stats.find((s) => s.sec.kind === "service");
  if (top) {
    const revs = between(opsOf(top.sec.id), monthsBack(6, true)[5].from, today).filter((o) => o.type === "rev");
    if (new Set(revs.map((o) => o.date)).size >= 12) {
      const sum = Array(7).fill(0), cnt = Array(7).fill(0), seen = new Set();
      for (const o of revs) { const d = dateOf(o.date).getDay(); sum[d] += o.cents; if (!seen.has(o.date)) { seen.add(o.date); cnt[d]++; } }
      const avg = sum.map((v, i) => (cnt[i] ? v / cnt[i] : 0));
      const order = avg.map((v, i) => [v, i]).filter((x) => x[0] > 0).sort((x, y) => y[0] - x[0]);
      if (order.length >= 3) add("idee", `${top.sec.name} : tes meilleurs jours`, `${order.slice(0, 2).map(([v, i]) => `${DAYS[i]} (${money(Math.round(v))} en moyenne)`).join(" et ")}. Le moins bon : ${DAYS[order[order.length - 1][1]]}. Organise ta semaine autour.`);
    }
  }
  // Argent en attente en retard
  const late = data.pending.filter((p) => p.expected < today);
  if (late.length) add("alerte", `${late.length} paiement${late.length > 1 ? "s" : ""} en retard`, `${money(late.reduce((s, p) => s + p.cents, 0))} annoncés mais pas reçus. Relance l'acheteur ou la plateforme, ou ouvre un litige.`, { label: "Voir", fn: () => pendingSheet(null) });
  // Objectifs
  const plan = goalPlan();
  if (!data.goals.length) add("idee", "Donne un but à ton argent", "Un objectif (voiture, mariage, épargne de précaution) avec une date : l'appli calcule ce qu'il faut mettre de côté sur chaque bénéfice.", { label: "Créer un objectif", href: "#/objectifs" });
  else if (plan && plan.totalShare > 1) add("alerte", "Tes objectifs dépassent tes moyens", `Ils demandent ${Math.round(plan.totalShare * 100)} % de ce qui te reste chaque mois. Repousse une date ou baisse un montant.`, { label: "Voir les objectifs", href: "#/objectifs" });
  // URSSAF à mettre de côté ce mois-ci
  const ursMonth = urssafOf(between(data.ops, mNow.from, today));
  if (ursMonth > 0) add("idee", `Mets ${money(ursMonth)} de côté pour l'URSSAF`, "C'est ce que tu devras déclarer et payer sur tes revenus de ce mois-ci. Garde-le sur un compte à part pour ne pas le dépenser.", { label: "Voir l'URSSAF", href: "#/urssaf" });
  // Protection et sauvegarde
  const nb = daysSince(data.lastExport);
  if (data.ops.length >= 5 && (nb === null || nb >= 7)) add("attention", "Sauvegarde tes données dans iCloud", nb === null ? "Tu n'as encore jamais sauvegardé. Si tu perds ton téléphone, tout est perdu." : `Dernière sauvegarde il y a ${nb} jours.`, { label: "Sauvegarder", fn: exportData });
  if (!lockCfg()) add("idee", "Protège l'appli avec Face ID", "Un code et Face ID à l'ouverture : personne ne voit tes comptes si on prend ton téléphone.", { label: "Activer", fn: pinSetup });
  // Le plan « se payer en premier », adapté à tes revenus.
  const P = planOf();
  if (P.R > 0) add("idee", `Paie-toi en premier : ${money(Math.round((P.R * P.savePct) / 100))} par mois`, `C'est ${P.savePct} % de ce qui te rentre en moyenne. Le jour où une plateforme te paie, vire d'abord cette part vers ton épargne, puis vis avec le reste. ${P.cushion < 3 ? "Priorité : ton coussin de sécurité (3 mois d'obligations)." : "Ton coussin est là : le reste va vers l'avenir et tes objectifs."}`, { label: "Voir mon plan", href: "#/cagnotte" });
  return out.sort((x, y) => LEVELS[x.level].rank - LEVELS[y.level].rank);
}
function adviceIcon(level) {
  const glyph = { alerte: "▼", attention: "!", idee: "✦", bon: "▲" }[level];
  return h("span", { class: "adv-ic adv-" + level, "aria-hidden": "true", text: glyph });
}
function adviceCard(x) {
  const btn = x.action ? (x.action.href ? h("a", { class: "btn small-btn", href: x.action.href, text: x.action.label })
    : h("button", { class: "btn small-btn", type: "button", text: x.action.label, onclick: x.action.fn })) : null;
  return h("article", { class: "adv adv-l-" + x.level },
    adviceIcon(x.level),
    h("div", { class: "adv-body" }, h("span", { class: "adv-tag", text: LEVELS[x.level].label }), h("h3", { text: x.title }), h("p", { text: x.text }), btn));
}
function scoreRing(score) {
  const r = 34, c = 2 * Math.PI * r;
  const ring = s("svg", { viewBox: "0 0 84 84", width: "84", height: "84", "aria-hidden": "true" },
    s("circle", { cx: 42, cy: 42, r, fill: "none", stroke: "#EEF0F3", "stroke-width": 8 }),
    s("circle", { class: "ring-val", cx: 42, cy: 42, r, fill: "none", stroke: score >= 75 ? "var(--gain)" : score >= 55 ? "var(--accent)" : score >= 35 ? "var(--invest)" : "var(--loss)",
      "stroke-width": 8, "stroke-linecap": "round", "stroke-dasharray": `${(c * score) / 100} ${c}`, transform: "rotate(-90 42 42)" }),
    s("text", { x: 42, y: 47, "text-anchor": "middle", class: "ring-txt" }, String(score)));
  return ring;
}
function healthCard(compact) {
  const hs = healthScore();
  const card = h("section", { class: "card health" + (compact ? " compact" : "") },
    h("div", { class: "health-top" }, scoreRing(hs.score),
      h("div", null, h("p", { class: "health-lab", text: "Santé financière" }), h("p", { class: "health-val", text: `${hs.label}, ${hs.score} sur 100` }))));
  if (!compact) card.append(h("div", { class: "pillars" }, hs.pillars.map(([name, max, v, txt]) => {
    const bar = h("span"); bar.style.width = Math.round(v * 100) + "%";
    return h("div", { class: "pillar" }, h("div", { class: "pl-head" }, h("strong", { text: name }), h("span", { class: "num", text: `${Math.round(v * max)}/${max}` })),
      h("div", { class: "pl-track" }, bar), h("span", { class: "pl-txt", text: txt }));
  })));
  return card;
}
// Page Conseils : d'abord l'appli qui te conseille, ensuite l'IA pour aller plus loin.
function conseilsView() {
  const view = [...pageHeader("Conseils", null, null, "top-analyse"), advisorHub(), healthCard(false)];
  const list = advice();
  const counts = { alerte: 0, attention: 0, idee: 0, bon: 0 };
  for (const x of list) counts[x.level]++;
  const cnt = [[counts.alerte, "alerte", "alertes"], [counts.attention, "à surveiller", "à surveiller"], [counts.idee, "idée", "idées"], [counts.bon, "point fort", "points forts"]].filter((x) => x[0]).map((x) => `${x[0]} ${x[0] > 1 ? x[2] : x[1]}`);
  if (cnt.length) view.push(h("p", { class: "adv-count", text: cnt.join(", ") }));
  view.push(h("div", { class: "adv-list" }, list.map(adviceCard)));
  view.push(tip("info", "D'où viennent ces conseils", "Règles reconnues en gestion et en finance personnelle (épargne de précaution de 3 à 6 mois, au moins 20 % d'épargne, charges fixes sous 50 % des revenus, diversifier ses revenus), seuils officiels 2026 de la micro-entreprise et de la TVA, et tes propres chiffres. Ce n'est pas un conseil financier personnalisé : pour un cas précis, demande à un comptable."));
  return view;
}
function aiCard() {
  const msg = h("p", { class: "saved", "aria-live": "polite" });
  const legacy = () => {
    const p = navigator.clipboard ? navigator.clipboard.writeText(advisorPayload()) : Promise.reject();
    lockHold(); window.open(CONSEILLER_URL, "_blank", "noopener");
    p.then(() => { msg.textContent = "Données copiées. Dans le conseiller, ouvre « Mes données » et colle-les."; }, () => { msg.textContent = "La copie a été refusée par le téléphone. Réessaie."; });
  };
  if (aiCfg()) return h("section", { class: "card an ask" },
    h("div", { class: "card-head" }, h("h2", { text: "Ton assistant IA" })),
    h("p", { text: "Il connaît tes chiffres, tes notes et ton agenda. Pose ta question à l'écrit ou à la voix." }),
    h("div", { class: "btns" },
      h("button", { class: "btn primary", type: "button", text: "Fais-moi un bilan complet", onclick: () => assistantSheet("Fais-moi un bilan complet de ma situation, comme un expert-comptable : ce qui va, ce qui ne va pas, et les 3 actions prioritaires.") }),
      h("button", { class: "btn", type: "button", text: "Poser une question", onclick: () => assistantSheet() })));
  return h("section", { class: "card an ask" },
    h("div", { class: "card-head" }, h("h2", { text: "Aller plus loin avec l'IA" })),
    h("p", { text: "Active l'assistant intégré : tu lui parles dans l'appli, il enregistre et te conseille, sans copier-coller." }),
    h("div", { class: "btns" },
      h("button", { class: "btn primary", type: "button", text: "Activer l'assistant", onclick: aiSetupSheet }),
      h("button", { class: "btn claude-btn", type: "button", onclick: () => claudeImport() }, ic("claude", 18), h("span", { text: "Coller depuis Claude" })),
      h("button", { class: "btn", type: "button", text: "Conseiller sans clé (copier mes données)", onclick: legacy })),
    msg);
}
// Résumé sur le dashboard : les deux conseils les plus importants.
function adviceTeaser() {
  if (!data.ops.length) return null;
  const top = advice().filter((x) => x.level !== "bon").slice(0, 2);
  if (!top.length) return null;
  return h("section", { class: "card adv-teaser" },
    h("div", { class: "card-head" }, h("h2", { text: "Conseils" }), h("a", { class: "link small", href: "#/conseils", text: "Tout voir" })),
    h("div", { class: "adv-list" }, top.map(adviceCard)));
}

// ---------- Analyse : plus de calculs ----------
const MONTHS_SHORT_FR = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
function analysisExtra() {
  const out = [];
  const last3 = monthsBack(3, true), six = monthsBack(6, true).reverse();
  const stats = liveSecs().filter((x) => x.kind !== "perso").map((sec) => activityStats(sec, last3)).filter((s) => s.ops.length);
  const totalRev = stats.reduce((s, x) => s + x.t.rev, 0);
  if (stats.length) out.push(h("section", { class: "card an" }, h("div", { class: "card-head" }, h("h2", { text: "Tes activités en détail" })),
    h("p", { class: "muted small", text: "Sur les 3 derniers mois complets." }),
    h("div", { class: "act-cmp" }, stats.sort((x, y) => y.net - x.net).map((s) => h("div", { class: "cmp" },
      h("div", { class: "cmp-head" }, secDot(s.sec), h("strong", { text: s.sec.name }), h("span", { class: "num " + tone(s.net), text: arrowOf(s.net) + signed(s.net) + " net" })),
      h("div", { class: "cmp-cells num" },
        h("span", null, h("small", { text: "Encaissé" }), money(s.t.rev)),
        h("span", null, h("small", { text: "Marge" }), Math.round(s.margin * 100) + " %"),
        h("span", null, h("small", { text: "Part du total" }), pctOf(s.t.rev, totalRev) + " %"),
        s.sec.kind === "revente" ? h("span", null, h("small", { text: "Rendement" }), s.roi === null ? "—" : (s.roi >= 0 ? "+" : "") + Math.round(s.roi * 100) + " %")
          : h("span", null, h("small", { text: "Par jour travaillé" }), s.perDay ? money(s.perDay) : "—")))))));
  // 6 mois : net en poche
  const nets = six.map((m) => ({ m, v: pocketOf(between(data.ops, m.from, m.to)) }));
  const maxAbs = Math.max(1, ...nets.map((x) => Math.abs(x.v)));
  out.push(h("section", { class: "card an" }, h("div", { class: "card-head" }, h("h2", { text: "Net des 6 derniers mois" })),
    h("div", { class: "mbars" }, nets.map(({ m, v }) => {
      const bar = h("span", { class: "mbar-fill " + (v >= 0 ? "pos" : "neg") }); bar.style.height = Math.max(2, Math.round((Math.abs(v) / maxAbs) * 100)) + "%";
      return h("div", { class: "mbar", title: `${m.name} : ${signed(v)}` }, h("span", { class: "mbar-v num " + tone(v), text: compact(v) }), h("span", { class: "mbar-track" }, bar), h("span", { class: "mbar-m", text: MONTHS_SHORT_FR[Number(m.from.slice(5, 7)) - 1] }));
    }))));
  // Où part l'argent (3 mois)
  const from = last3[2].from, to = last3[0].to, outOps = between(data.ops, from, to).filter((o) => o.type !== "rev");
  if (outOps.length) {
    const groups = new Map();
    for (const o of outOps) {
      const sec = sectionById(o.sectionId);
      const key = o.cat ? "Quotidien : " + DAILY_LABEL[o.cat] : o.type === "inv" ? `Investi (${sec ? sec.name : "?"})` : o.need ? "Besoins obligatoires" : `Dépenses ${sec ? sec.name : ""}`;
      groups.set(key, (groups.get(key) || 0) + o.cents);
    }
    const list = [...groups.entries()].sort((x, y) => y[1] - x[1]).slice(0, 8), tot = outOps.reduce((s, o) => s + o.cents, 0);
    out.push(h("section", { class: "card an" }, h("div", { class: "card-head" }, h("h2", { text: "Où part ton argent" })),
      h("p", { class: "muted small", text: `${money(tot)} sortis en 3 mois, soit ${money(Math.round(tot / 3))} par mois.` }),
      h("div", { class: "dbars" }, list.map(([k, v]) => {
        const bar = h("span", { class: "dbar-fill" }); bar.style.width = Math.max(3, pctOf(v, list[0][1])) + "%";
        return h("div", { class: "dbar wide" }, h("span", { class: "dbar-lab", text: k }), h("span", { class: "dbar-track" }, bar), h("strong", { class: "num", text: money(v) }));
      }))));
  }
  // Seuils officiels 2026
  const y0 = new Date().getFullYear() + "-01-01", today = todayISO();
  const caOf = (k) => liveSecs().filter((x) => x.kind === k && everTaxed(x)).reduce((s, x) => s + totals(between(opsOf(x.id), y0, today)).rev, 0);
  const caS = caOf("service"), caV = caOf("revente");
  if (caS || caV) {
    const gauge = (label, v, lim) => { const bar = h("span"); bar.style.width = Math.min(100, pctOf(v, lim)) + "%"; if (v > lim * 0.8) bar.className = "hot";
      return h("div", { class: "pillar" }, h("div", { class: "pl-head" }, h("strong", { text: label }), h("span", { class: "num", text: `${money(v)} / ${money(lim)}` })), h("div", { class: "pl-track" }, bar)); };
    out.push(h("section", { class: "card an" }, h("div", { class: "card-head" }, h("h2", { text: "Seuils 2026 de ta micro-entreprise" })),
      h("div", { class: "pillars" },
        caS ? gauge("Services : franchise de TVA", caS, LIMITS_2026.tvaService) : null,
        caS ? gauge("Services : plafond micro", caS, LIMITS_2026.microService) : null,
        caV ? gauge("Ventes : franchise de TVA", caV, LIMITS_2026.tvaVente) : null,
        caV ? gauge("Ventes : plafond micro", caV, LIMITS_2026.microVente) : null),
      tip("info", "C'est quoi ?", "Chiffre d'affaires encaissé depuis le 1er janvier par tes activités soumises à l'URSSAF. Sous la franchise, tu ne factures pas de TVA ; au-dessus du plafond micro, tu changes de régime. Seuils officiels 2026.")));
  }
  return out;
}

// ---------- Récurrent dans le calendrier ----------
// Les échéances à venir apparaissent dans le calendrier et l'agenda.
function recurringBetween(from, to, secId) {
  const out = [];
  for (const r of data.recurring) {
    if (r.paused || (secId && r.sectionId !== secId)) continue;
    let d = r.next, guard = 0;
    while (d <= to && guard++ < 400) { if (d >= from) out.push({ r, date: d }); d = addPeriod(d, r.freq, r.day, r.every); }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}
const recSigned = (r) => (r.type === "rev" ? "+" : "−") + money(r.cents);

// ---------- Face ID proposé dès le dashboard ----------
function lockInvite() {
  if (lockCfg() || !data.ops.length) return null;
  const later = data.settings.lockLater;
  if (later && daysSince(later) !== null && daysSince(later) < 7) return null;
  return h("div", { class: "banner lock-invite", role: "status" },
    h("span", { text: "Protège tes comptes : Face ID à chaque ouverture." }),
    h("button", { class: "link", type: "button", text: "Activer", onclick: pinSetup }),
    h("button", { class: "link muted", type: "button", text: "Plus tard", onclick: () => { data.settings.lockLater = todayISO(); save(); render(null); } }));
}


// ---------- 5.4 : fréquence libre pour le récurrent ----------
const freqText = (r) => (r.freq === "days" ? `Tous les ${r.every || 30} jours` : FREQS[r.freq]);

// ---------- 5.4 : icônes du menu (traits fins, même famille que les autres) ----------
const ICONS = {
  search: ["M9 3.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11z", "M13.2 13.2l3.8 3.8"],
  acts: ["M3.5 3.5h5v5h-5z", "M11.5 3.5h5v5h-5z", "M3.5 11.5h5v5h-5z", "M11.5 11.5h5v5h-5z"],
  daily: ["M4.5 7.5h11l-.9 9h-9.2z", "M7.5 7.5V6a2.5 2.5 0 015 0v1.5"],
  rec: ["M4 9a6 6 0 0110.3-4.2L16 6.5", "M16 3v3.5h-3.5", "M16 11a6 6 0 01-10.3 4.2L4 13.5", "M4 17v-3.5h3.5"],
  jar: ["M6.5 3.5h7", "M7 3.5v2L5 8v7.5a1.5 1.5 0 001.5 1.5h7a1.5 1.5 0 001.5-1.5V8l-2-2.5v-2", "M7.5 11.5h5"],
  goal: ["M10 3a7 7 0 100 14 7 7 0 000-14z", "M10 6.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7z", "M10 9.3a.7.7 0 100 1.4.7.7 0 000-1.4z"],
  cal: ["M3.5 5h13v11.5h-13z", "M3.5 8.5h13", "M7 3v3.5", "M13 3v3.5"],
  note: ["M5 2.5h7l3.5 3.5v11.5h-10.5z", "M12 2.5V6h3.5", "M7.5 10h5", "M7.5 13h5"],
  bank: ["M3 8l7-4.5L17 8z", "M5 8.5v6", "M8.3 8.5v6", "M11.7 8.5v6", "M15 8.5v6", "M3 16.5h14"],
  gear: ["M10 7.4a2.6 2.6 0 100 5.2 2.6 2.6 0 000-5.2z", "M10 2.5v2.2", "M10 15.3v2.2", "M2.5 10h2.2", "M15.3 10h2.2", "M4.7 4.7l1.6 1.6", "M13.7 13.7l1.6 1.6", "M4.7 15.3l1.6-1.6", "M13.7 6.3l1.6-1.6"],
  claude: ["M4 4h12a1.5 1.5 0 011.5 1.5v7A1.5 1.5 0 0116 14H9l-4 3v-3H4a1.5 1.5 0 01-1.5-1.5v-7A1.5 1.5 0 014 4z", "M7 9h6"],
};
function ic(name, size) {
  return s("svg", { class: "ic", viewBox: "0 0 20 20", width: String(size || 20), height: String(size || 20), "aria-hidden": "true" },
    ICONS[name].map((d) => s("path", { d, fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round" })));
}

// Petits repères gris à droite des lignes du menu, comme dans Réglages de l'iPhone.
function menuMeta() {
  const today = todayISO(), m = monthRange(0), mops = between(data.ops, m.from, today), meta = {};
  const amt = (c) => compact(c).replace(/^[+−-]/, "") + " €";
  meta.acts = String(liveSecs().length);
  const daily = dailyOps(mops).reduce((a, o) => a + o.cents, 0);
  if (daily) meta.daily = "−" + amt(daily);
  const nextRec = recurringBetween(today, isoOf(new Date(Date.now() + 45 * 86400000)))[0];
  if (nextRec) { const d = Math.round((dateOf(nextRec.date) - dateOf(today)) / 86400000); meta.rec = d === 0 ? "aujourd'hui" : d === 1 ? "demain" : `dans ${d} j`; }
  const g = gestionOf(mops);
  if (g.saveAmt > 0) meta.jar = amt(g.saveAmt);
  const tg = data.goals.reduce((a, x) => a + x.target, 0), sv = data.goals.reduce((a, x) => a + goalStats(x).saved, 0);
  if (tg) meta.goal = Math.min(100, Math.round((sv / tg) * 100)) + " %";
  const evToday = data.events.filter((e) => e.date === today).length;
  const nextEv = data.events.filter((e) => e.date >= today).sort(evSort)[0];
  if (evToday) meta.cal = `${evToday} rdv`;
  else if (nextEv) meta.cal = niceDate(nextEv.date);
  if (data.notesList.length) meta.note = String(data.notesList.length);
  const urs = urssafOf(mops);
  if (urs) meta.urssaf = amt(urs);
  return meta;
}

// ---------- 5.4 : recherche dans toute l'appli ----------
function searchSheet() {
  const input = h("input", { type: "search", class: "search-in", placeholder: "Opération, note, rendez-vous, montant…", "aria-label": "Rechercher", autocomplete: "off", enterkeyhint: "search" });
  const res = h("div", { class: "search-res", "aria-live": "polite" });
  const open = (fn) => () => { closeSheet(); setTimeout(fn, REDUCED ? 0 : 220); };
  const group = (title, rows) => (rows.length ? [h("h3", { class: "search-h", text: `${title} (${rows.length})` }), h("div", { class: "group" }, rows.slice(0, 25))] : []);
  const run = () => {
    const raw = input.value.trim(), q = norm(raw);
    res.replaceChildren();
    if (q.length < 2) { res.append(h("p", { class: "muted small search-empty", text: "Tape au moins 2 lettres, ou un montant comme 25 ou 12,50." })); return; }
    const num = /^\d+([.,]\d{1,2})?$/.test(raw) ? Math.round(parseFloat(raw.replace(",", ".")) * 100) : null;
    const hit = (txt) => norm(txt || "").includes(q);
    const amtHit = (c) => num !== null && (c === num || amountText(c).startsWith(raw.replace(".", ",")));
    const secName = (id) => (sectionById(id) ? sectionById(id).name : "");
    const acts = data.sections.filter((x) => hit(x.name)).map((x) => h("button", { type: "button", class: "row", onclick: open(() => go(actHref(x), "fade")) },
      secDot(x), h("span", { class: "main" }, h("span", { class: "name", text: x.name }), h("span", { class: "sub", text: x.archived ? "Archivée" : KINDS[x.kind].label })), h("span", { class: "chev", "aria-hidden": "true", text: "›" })));
    const ops = data.ops.filter((o) => hit(o.label) || hit(secName(o.sectionId)) || amtHit(o.cents) || (o.cat && hit(DAILY_LABEL[o.cat])))
      .sort((a, b) => (a.date < b.date ? 1 : -1)).map((o) => {
        const v = netOf(o), sec = sectionById(o.sectionId);
        return h("button", { type: "button", class: "row", onclick: open(() => opSheet(o)) }, sec ? secDot(sec) : null,
          h("span", { class: "main" }, h("span", { class: "name", text: o.label || TYPE_LABEL[o.type] }), h("span", { class: "sub", text: `${niceDate(o.date)}${sec ? ", " + sec.name : ""}` })),
          h("span", { class: "amt num " + (o.type === "inv" ? "" : tone(v)), text: signed(v) }));
      });
    const notes = data.notesList.filter((n) => hit(n.body)).map((n) => h("button", { type: "button", class: "row", onclick: open(() => noteSheet(n)) },
      h("span", { class: "main" }, h("span", { class: "name", text: noteTitle(n) }), h("span", { class: "sub", text: secName(n.sectionId) || "Note générale" }))));
    const evs = data.events.filter((e) => hit(e.title) || hit(e.place) || hit(e.note)).sort(evSort).map((e) => h("button", { type: "button", class: "row", onclick: open(() => eventSheet(e)) },
      h("span", { class: "main" }, h("span", { class: "name", text: e.title }), h("span", { class: "sub", text: capFirst(longDay(e.date)) + (e.start ? " à " + e.start : "") + (e.place ? ", " + e.place : "") }))));
    const recs = data.recurring.filter((r) => hit(recName(r)) || amtHit(r.cents)).map((r) => h("button", { type: "button", class: "row", onclick: open(() => recurringSheet(r)) },
      h("span", { class: "main" }, h("span", { class: "name", text: recName(r) }), h("span", { class: "sub", text: freqText(r) })),
      h("span", { class: "amt num " + (r.type === "rev" ? "gain" : "loss"), text: recSigned(r) })));
    const goals = data.goals.filter((g) => hit(g.name)).map((g) => h("button", { type: "button", class: "row", onclick: open(() => go("#/objectifs", "fade")) },
      h("span", { class: "main" }, h("span", { class: "name", text: g.name }), h("span", { class: "sub", text: `${money(goalStats(g).saved)} sur ${money(g.target)}` }))));
    const all = [...group("Activités", acts), ...group("Opérations", ops), ...group("Notes", notes), ...group("Rendez-vous", evs), ...group("Récurrent", recs), ...group("Objectifs", goals)];
    if (!all.length) res.append(h("p", { class: "muted small search-empty", text: `Rien trouvé pour « ${raw} ».` }));
    else res.append(...all);
  };
  input.addEventListener("input", run);
  openSheet(h("div", { class: "search" }, h("h2", { id: "sheet-title", text: "Rechercher" }), h("div", { class: "search-box" }, ic("search", 18), input), res), "search-sheet");
  run();
  setTimeout(() => input.focus(), 60);
}

// ---------- 5.4 : Claude remplit l'appli ----------
// Dans une conversation du projet, Claude écrit un bloc #MESCOMPTES … #FIN. Tu copies sa réponse,
// tu touches « Coller depuis Claude » : l'appli lit le bloc, te montre chaque ligne, et n'ajoute rien sans ton accord.
const CLAUDE_TAG = "#MESCOMPTES";
function looseDate(t) {
  const v = norm(String(t || "").trim());
  const now = new Date();
  if (!v || v === "aujourd'hui" || v === "aujourdhui") return todayISO();
  if (v === "hier") return isoOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  if (v === "demain") return isoOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return isDate(v) ? v : null;
  const m = v.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/);
  if (m) { const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : now.getFullYear(); const iso = `${y}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`; return isDate(iso) ? iso : null; }
  return null;
}
function secByName(name) {
  const n = norm(String(name || "").trim());
  if (!n) return null;
  return liveSecs().find((x) => norm(x.name) === n) || findSection(n) || null;
}
function parseClaude(text) {
  const t = String(text || "");
  const a = t.toUpperCase().indexOf(CLAUDE_TAG);
  if (a < 0) return null;
  const b = t.toUpperCase().indexOf("#FIN", a);
  const body = t.slice(a + CLAUDE_TAG.length, b > a ? b : undefined).slice(0, 20000);
  const items = [], errors = [];
  const TYPES = { revenu: "rev", depense: "dep", investi: "inv" };
  for (const raw of body.split(/\r?\n/).slice(0, 200)) {
    const line = raw.replace(/^[\s>*`•-]+/, "").replace(/`+$/, "").trim();
    if (!line) continue;
    const f = line.split(";").map((x) => x.trim());
    const k = norm(f[0]).replace(/[^a-z]/g, "");
    const fail = (why) => errors.push(`« ${line.slice(0, 60)} » : ${why}`);
    if (TYPES[k] || k === "attente") {
      const type = TYPES[k] || "rev", cents = parseAmount(f[1] || ""), date = looseDate(f[4]);
      if (cents === null) { fail("montant illisible"); continue; }
      if (!date) { fail("date illisible"); continue; }
      const sec = secByName(f[2]);
      const it = { kind: k === "attente" ? "pend" : "op", type, cents, date, label: (f[3] || "").slice(0, 80), sec, secName: f[2] || "",
        need: type !== "rev" && norm(f[5] || "") === "obligatoire", expected: k === "attente" ? looseDate(f[5]) || date : "" };
      it.text = k === "attente" ? `En attente : +${money(cents)}, ${it.label || "sans description"}, prévu le ${niceDate(it.expected)}`
        : `${TYPE_LABEL[type]} : ${type === "rev" ? "+" : "−"}${money(cents)}, ${it.label || "sans description"}, ${niceDate(date)}${it.need ? ", obligatoire" : ""}`;
      items.push(it);
    } else if (k === "quotidien") {
      const cents = parseAmount(f[1] || ""), date = looseDate(f[4]);
      if (cents === null || !date) { fail("montant ou date illisible"); continue; }
      const cat = DAILY_CATS.find(([key, l]) => norm(l) === norm(f[2] || "") || key === norm(f[2] || "")) ;
      const c = cat ? cat[0] : "autre";
      items.push({ kind: "daily", cents, date, cat: c, label: (f[3] || DAILY_LABEL[c]).slice(0, 80), text: `Quotidien (${DAILY_LABEL[c]}) : −${money(cents)}, ${f[3] || DAILY_LABEL[c]}, ${niceDate(date)}` });
    } else if (k === "recurrent") {
      const type = TYPES[norm(f[1] || "").replace(/[^a-z]/g, "")], cents = parseAmount(f[2] || ""), next = looseDate(f[5]);
      if (!type || cents === null || !next) { fail("type, montant ou date illisible"); continue; }
      const fq = norm(f[6] || "mois").replace(/\s/g, "");
      let freq = "month", every = 0;
      if (/^(semaine|hebdo)/.test(fq)) freq = "week";
      else if (/^(an|annee|annuel)/.test(fq)) freq = "year";
      else if (/^\d+j/.test(fq) || /^\d+jours?$/.test(fq)) { freq = "days"; every = Math.max(1, Math.min(365, parseInt(fq, 10))); }
      const r = { type, cents, next, freq, every, day: Number(next.slice(8)), label: (f[4] || "").slice(0, 80) };
      items.push({ kind: "rec", r, sec: secByName(f[3]), secName: f[3] || "", text: `Récurrent : ${type === "rev" ? "+" : "−"}${money(cents)}, ${r.label || "sans description"}, ${freqText(r).toLowerCase()} à partir du ${niceDate(next)}` });
    } else if (k === "rdv" || k === "rendezvous") {
      const date = looseDate(f[1]), start = isTime(f[2] || "") ? f[2] : "", title = (f[3] || "").slice(0, 60);
      if (!date || !title) { fail("date ou titre manquant"); continue; }
      items.push({ kind: "event", e: { title, date, start, end: "", place: (f[4] || "").slice(0, 80), note: "" }, text: `Rendez-vous : ${title}, ${longDay(date)}${start ? " à " + start.replace(":", "h") : ""}` });
    } else if (k === "note") {
      const body2 = f.slice(2).join(";").trim().slice(0, 5000);
      if (!body2) { fail("note vide"); continue; }
      const gen = /^(generale?s?|aucune|)$/.test(norm(f[1] || ""));
      items.push({ kind: "note", body: body2, sec: gen ? null : secByName(f[1]), secName: gen ? "" : f[1] || "", general: gen, text: `Note : ${body2.split("\n")[0].slice(0, 80)}` });
    } else if (k === "pause") {
      const from = looseDate(f[2]), to = looseDate(f[3] || f[2]);
      if (!from || !to || to < from) { fail("dates de pause illisibles"); continue; }
      items.push({ kind: "pause", from, to, sec: secByName(f[1]), secName: f[1] || "", text: `Pause : ${f[1] || "activité"} ${pauseLabel({ from, to })}` });
    } else fail("type de ligne inconnu");
  }
  return { items, errors };
}
async function claudeImport() {
  let txt = "";
  try { if (navigator.clipboard && navigator.clipboard.readText) txt = await navigator.clipboard.readText(); } catch (e) { txt = ""; }
  claudeSheet(txt);
}
// ---------- 5.4 : explorateur du graphique ----------
// En grand, le graphique devient un vrai outil : périodes, doigt qui glisse sur la courbe, activités à cocher, chiffres clés et détail.
let exState = { range: "30j", cum: false, hidden: new Set() };
const EX_RANGES = [["7j", "7 j"], ["30j", "30 j"], ["3m", "3 mois"], ["12m", "12 mois"], ["tout", "Tout"]];
function exBuckets(key, scopeOps) {
  const now = new Date(), out = [], D = (y, m, d) => new Date(y, m, d);
  if (key === "7j" || key === "30j") {
    const n = key === "7j" ? 7 : 30;
    for (let i = n - 1; i >= 0; i--) { const d = D(now.getFullYear(), now.getMonth(), now.getDate() - i), iso = isoOf(d); out.push({ from: iso, to: iso, short: String(d.getDate()), long: capFirst(longDay(iso)), unit: "jour" }); }
  } else if (key === "3m") {
    const mon = D(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    for (let i = 12; i >= 0; i--) { const a = D(mon.getFullYear(), mon.getMonth(), mon.getDate() - 7 * i), b = D(a.getFullYear(), a.getMonth(), a.getDate() + 6);
      out.push({ from: isoOf(a), to: isoOf(b), short: `${a.getDate()}/${a.getMonth() + 1}`, long: `Semaine du ${a.getDate()} ${MONTHS_LONG[a.getMonth()]}`, unit: "semaine" }); }
  } else {
    let n = 12;
    if (key === "tout") { const first = scopeOps.reduce((m, o) => (o.date < m ? o.date : m), todayISO()), f = dateOf(first); n = Math.max(2, Math.min(60, (now.getFullYear() - f.getFullYear()) * 12 + now.getMonth() - f.getMonth() + 1)); }
    for (let i = n - 1; i >= 0; i--) { const a = D(now.getFullYear(), now.getMonth() - i, 1), b = D(a.getFullYear(), a.getMonth() + 1, 0);
      out.push({ from: isoOf(a), to: isoOf(b), short: MONTHS_SHORT_FR[a.getMonth()].replace(".", ""), long: capFirst(MONTHS_LONG[a.getMonth()]) + " " + a.getFullYear(), unit: "mois" }); }
  }
  return out;
}
// Courbe douce qui ne dépasse jamais les points (pas de faux creux ni de faux pics).
function monoPath(pts) {
  const n = pts.length;
  if (!n) return "";
  if (n === 1) return `M${pts[0][0]},${pts[0][1]}`;
  const dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i]; }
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
    d += ` C${(pts[i][0] + h3).toFixed(1)},${(pts[i][1] + t[i] * h3).toFixed(1)} ${(pts[i + 1][0] - h3).toFixed(1)},${(pts[i + 1][1] - t[i + 1] * h3).toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
  }
  return d;
}
function chartExplorer(scopeOps, parts, title) {
  const root = h("div", { class: "ex" });
  const secs = (parts || []).filter(Boolean);
  let sel = null, animate = true;
  const build = () => {
    const B = exBuckets(exState.range, scopeOps);
    const vis = secs.filter((x) => !exState.hidden.has(x.id));
    const visIds = new Set(vis.map((x) => x.id));
    const inRange = B.length ? between(scopeOps, B[0].from, B[B.length - 1].to) : scopeOps;
    const useOps = secs.length > 1 ? inRange.filter((o) => visIds.has(o.sectionId)) : inRange;
    const per = B.map((b) => { const o = between(useOps, b.from, b.to); return { ops: o, v: pocketOf(o), t: totals(o) }; });
    const lines = secs.length > 1 ? vis.map((sec) => ({ sec, vals: B.map((b, i) => pocketOf(per[i].ops.filter((o) => o.sectionId === sec.id))) })) : [];
    const acc = (arr) => { let r = 0; return arr.map((v) => (r += v)); };
    const tot = exState.cum ? acc(per.map((p) => p.v)) : per.map((p) => p.v);
    const lineVals = lines.map((l) => (exState.cum ? acc(l.vals) : l.vals));
    if (sel !== null && sel >= B.length) sel = null;
    // ----- en-tête : la valeur touchée, sinon le total de la période -----
    const sum = per.reduce((a, p) => a + p.v, 0);
    const headVal = sel === null ? sum : exState.cum ? tot[sel] : per[sel].v;
    const headLab = sel === null ? `Net sur ${EX_RANGES.find((r) => r[0] === exState.range)[1] === "Tout" ? "toute la période" : EX_RANGES.find((r) => r[0] === exState.range)[1].replace("j", "jours").replace("7 jours", "7 jours")}` : B[sel].long + (exState.cum ? " (cumulé)" : "");
    const head = h("div", { class: "ex-head" },
      h("p", { class: "ex-lab", text: headLab }),
      h("p", { class: "ex-big num " + tone(headVal), text: arrowOf(headVal) + signed(headVal) }),
      sel === null ? h("p", { class: "ex-sub num", text: `Revenus ${money(per.reduce((a, p) => a + p.t.rev, 0))}, dépenses ${money(per.reduce((a, p) => a + p.t.dep, 0))}, investi ${money(per.reduce((a, p) => a + p.t.inv, 0))}` })
        : h("p", { class: "ex-sub num", text: `Revenus ${money(per[sel].t.rev)}, dépenses ${money(per[sel].t.dep)}, investi ${money(per[sel].t.inv)}` }));
    // ----- contrôles -----
    const seg = h("div", { class: "seg", role: "tablist", "aria-label": "Période du graphique" }, EX_RANGES.map(([k, l]) =>
      h("button", { type: "button", role: "tab", "aria-selected": String(exState.range === k), text: l, onclick: () => { exState.range = k; sel = null; animate = true; build(); } })));
    const mode = h("div", { class: "seg seg-sm", role: "group", "aria-label": "Mode" },
      h("button", { type: "button", "aria-pressed": String(!exState.cum), text: "Par " + B[0].unit, onclick: () => { exState.cum = false; animate = true; build(); } }),
      h("button", { type: "button", "aria-pressed": String(exState.cum), text: "Cumulé", onclick: () => { exState.cum = true; animate = true; build(); } }));
    // ----- dessin -----
    const W = Math.max(300, Math.min(root.clientWidth || window.innerWidth - 32, 1000)), H = window.innerWidth > window.innerHeight ? 220 : 260;
    const pl = 6, pr = 46, pt = 14, pb = 26, n = B.length;
    const allV = [0, ...tot, ...lineVals.flat()];
    let lo = Math.min(...allV), hi = Math.max(...allV);
    if (hi === lo) { hi += 1000; lo -= 1000; }
    const padV = (hi - lo) * 0.1; hi += padV; lo -= lo < 0 ? padV : 0;
    const X = (i) => pl + (n === 1 ? (W - pl - pr) / 2 : (i * (W - pl - pr)) / (n - 1));
    const Y = (v) => pt + ((hi - v) * (H - pt - pb)) / (hi - lo);
    const y0 = Y(0), id = "ex" + uid().slice(0, 6);
    const pts = tot.map((v, i) => [X(i), Y(v)]), d = monoPath(pts);
    const restB = B.map((b) => restRange(b.from, b.to, secs.length ? secs : null));
    const area = d + ` L${X(n - 1).toFixed(1)},${y0.toFixed(1)} L${X(0).toFixed(1)},${y0.toFixed(1)} Z`;
    const svg = s("svg", { class: "ex-svg" + (animate && !REDUCED ? " anim" : ""), viewBox: `0 0 ${W} ${H}`, width: String(W), height: String(H), role: "img", "aria-label": `Courbe du net, ${headLab}` },
      s("defs", null,
        s("linearGradient", { id: id + "g", x1: "0", y1: "0", x2: "0", y2: "1" }, s("stop", { offset: "0", "stop-color": "#0E8A42", "stop-opacity": ".28" }), s("stop", { offset: "1", "stop-color": "#0E8A42", "stop-opacity": "0" })),
        s("linearGradient", { id: id + "r", x1: "0", y1: "1", x2: "0", y2: "0" }, s("stop", { offset: "0", "stop-color": "#E0201B", "stop-opacity": ".26" }), s("stop", { offset: "1", "stop-color": "#E0201B", "stop-opacity": "0" })),
        s("clipPath", { id: id + "a" }, s("rect", { x: 0, y: 0, width: W, height: Math.max(0, y0) })),
        s("clipPath", { id: id + "b" }, s("rect", { x: 0, y: y0, width: W, height: Math.max(0, H - y0) }))));
    for (const f of [0.25, 0.5, 0.75]) {
      const v = hi - (hi - lo) * f, yy = Y(v);
      svg.append(s("line", { x1: pl, x2: W - pr, y1: yy, y2: yy, class: "ex-grid" }), s("text", { x: W - pr + 6, y: yy + 4, class: "ex-yl" }, compact(Math.round(v))));
    }
    const bw = n > 1 ? (W - pl - pr) / (n - 1) : W - pl - pr;
    restB.forEach((on, i) => { if (on) svg.append(s("rect", { class: "rest-band", x: Math.max(pl, X(i) - bw / 2), y: pt - 4, width: bw, height: H - pb - pt + 4, rx: 3 })); });
    svg.append(s("line", { x1: pl, x2: W - pr, y1: y0, y2: y0, class: "ex-zero" }), s("text", { x: W - pr + 6, y: y0 + 4, class: "ex-yl" }, "0"));
    svg.append(s("path", { d: area, fill: `url(#${id}g)`, "clip-path": `url(#${id}a)`, class: "ex-area" }), s("path", { d: area, fill: `url(#${id}r)`, "clip-path": `url(#${id}b)`, class: "ex-area" }));
    svg.append(s("path", { d, class: "ex-tot gain-s", "clip-path": `url(#${id}a)`, pathLength: "1" }), s("path", { d, class: "ex-tot loss-s", "clip-path": `url(#${id}b)`, pathLength: "1" }));
    // Les activités par-dessus le total, avec un liseré blanc : chaque couleur reste visible.
    lines.forEach((l, k) => { const dd = monoPath(lineVals[k].map((v, i) => [X(i), Y(v)])); svg.append(s("path", { d: dd, class: "ex-case", pathLength: "1" }), s("path", { d: dd, class: "ex-line", stroke: l.sec.color, pathLength: "1" })); });
    const step = Math.max(1, Math.ceil(n / 6));
    B.forEach((b, i) => { if (i % step === 0 || i === n - 1) { if (i !== n - 1 && n - 1 - i < step * 0.6) return; svg.append(s("text", { x: X(i), y: H - 6, class: "ex-xl", "text-anchor": i === 0 ? "start" : i === n - 1 ? "end" : "middle" }, b.short)); } });
    const cross = s("line", { class: "ex-cross", y1: pt - 4, y2: H - pb, x1: -10, x2: -10 }), dot = s("circle", { class: "ex-dot", r: 5.5, cx: -20, cy: -20 });
    svg.append(cross, dot);
    const place = (i) => { cross.setAttribute("x1", X(i)); cross.setAttribute("x2", X(i)); dot.setAttribute("cx", X(i)); dot.setAttribute("cy", Y(tot[i])); dot.setAttribute("class", "ex-dot " + (tot[i] < 0 ? "neg" : "pos")); };
    if (sel !== null) place(sel);
    // Le doigt glisse sur la courbe : la valeur suit, comme dans Bourse sur l'iPhone.
    const idxAt = (clientX) => { const r = svg.getBoundingClientRect(), x = ((clientX - r.left) / r.width) * W; return Math.max(0, Math.min(n - 1, Math.round(((x - pl) / (W - pl - pr)) * (n - 1)))); };
    let dragging = false, lastI = -1;
    const scrub = (e) => { const i = idxAt(e.clientX); if (i === lastI) return; lastI = i; sel = i; place(i);
      head.querySelector(".ex-lab").textContent = B[i].long + (exState.cum ? " (cumulé)" : "");
      const v = exState.cum ? tot[i] : per[i].v, big = head.querySelector(".ex-big"); big.textContent = arrowOf(v) + signed(v); big.className = "ex-big num " + tone(v);
      head.querySelector(".ex-sub").textContent = `Revenus ${money(per[i].t.rev)}, dépenses ${money(per[i].t.dep)}, investi ${money(per[i].t.inv)}`; };
    svg.addEventListener("pointerdown", (e) => { dragging = true; lastI = -1; try { svg.setPointerCapture(e.pointerId); } catch (x) {} scrub(e); });
    svg.addEventListener("pointermove", (e) => { if (dragging) scrub(e); });
    const end = () => { if (!dragging) return; dragging = false; animate = false; build(); };
    svg.addEventListener("pointerup", end); svg.addEventListener("pointercancel", end);
    // ----- activités à afficher -----
    const chips = secs.length > 1 ? h("div", { class: "ex-chips", role: "group", "aria-label": "Activités prises en compte" }, secs.map((sec) => {
      const on = !exState.hidden.has(sec.id);
      const b = h("button", { type: "button", class: "ex-chip", "aria-pressed": String(on), onclick: () => {
        if (on && vis.length === 1) { toast("Garde au moins une activité"); return; }
        if (on) exState.hidden.add(sec.id); else exState.hidden.delete(sec.id); animate = true; build(); } }, secDot(sec), h("span", { text: sec.name }));
      return b;
    })) : null;
    // ----- chiffres clés -----
    const vals = per.map((p) => p.v), act = vals.map((v, i) => i).filter((i) => !restB[i]), nA = act.length || 1, nz = act.filter((i) => per[i].ops.length);
    const best = act.reduce((bi, i) => (bi < 0 || vals[i] > vals[bi] ? i : bi), -1), worst = act.reduce((bi, i) => (bi < 0 || vals[i] < vals[bi] ? i : bi), -1);
    const nRest = n - act.length;
    const half = Math.floor(n / 2), first = vals.slice(0, half).reduce((a, v) => a + v, 0), second = vals.slice(n - half).reduce((a, v) => a + v, 0);
    const trend = first ? Math.round(((second - first) / Math.abs(first)) * 100) : null;
    const unit = B[0].unit, unitP = unit === "mois" ? "mois" : unit + "s";
    const stat = (lab, v, cls, sub) => h("div", { class: "ex-stat" }, h("span", { class: "ex-sl", text: lab }), h("strong", { class: "num " + (cls || ""), text: v }), sub ? h("span", { class: "ex-ss", text: sub }) : null);
    const stats = h("div", { class: "ex-stats" },
      stat("Moyenne par " + unit, signed(Math.round(sum / nA)), tone(sum), nRest ? `hors ${nRest} en pause` : ""),
      stat(`${capFirst(unitP)} positifs`, `${act.filter((i) => vals[i] > 0).length} sur ${act.length}`, "", nRest ? `${nRest} en pause` : ""),
      stat("Meilleur " + unit, nz.length ? signed(vals[best]) : "—", nz.length ? tone(vals[best]) : "", nz.length ? B[best].long : ""),
      stat("Pire " + unit, nz.length ? signed(vals[worst]) : "—", nz.length ? tone(vals[worst]) : "", nz.length ? B[worst].long : ""),
      stat("Tendance", trend === null ? "—" : (trend > 0 ? "▲ +" : trend < 0 ? "▼ " : "") + trend + " %", trend === null ? "" : tone(trend), "2e moitié vs 1re"),
      stat("Total", signed(sum), tone(sum)));
    // ----- détail du point touché -----
    let detail = null;
    if (sel !== null) {
      const p = per[sel];
      const bySec = secs.map((sec) => ({ sec, v: pocketOf(p.ops.filter((o) => o.sectionId === sec.id)), n: p.ops.filter((o) => o.sectionId === sec.id).length })).filter((x) => x.n);
      const top = [...p.ops].sort((a, b) => b.cents - a.cents).slice(0, 12);
      detail = h("section", { class: "ex-detail" },
        h("div", { class: "card-head" }, h("h3", { text: B[sel].long }), h("button", { type: "button", class: "link small", text: "Effacer", onclick: () => { sel = null; animate = false; build(); } })),
        !p.ops.length ? h("p", { class: "muted small", text: "Aucune opération." }) : null,
        bySec.length > 1 ? h("div", { class: "ex-by" }, bySec.map((x) => h("div", { class: "ex-byrow" }, secDot(x.sec), h("span", { text: x.sec.name }), h("strong", { class: "num " + tone(x.v), text: signed(x.v) })))) : null,
        top.length ? h("div", { class: "group flat" }, top.map((o) => { const v = netOf(o); return h("button", { type: "button", class: "row", onclick: () => opSheet(o) },
          sectionById(o.sectionId) ? secDot(sectionById(o.sectionId)) : null,
          h("span", { class: "main" }, h("span", { class: "name", text: o.label || TYPE_LABEL[o.type] }), h("span", { class: "sub", text: niceDate(o.date) })),
          h("span", { class: "amt num " + (o.type === "inv" ? "" : tone(v)), text: signed(v) })); })) : null);
    }
    root.replaceChildren(
      h("div", { class: "ex-top" }, h("h2", { id: "sheet-title", text: title || "Ton net" })),
      head, seg, h("div", { class: "ex-plot" }, svg), h("div", { class: "ex-row" }, mode, h("span", { class: "muted small", text: "Glisse le doigt sur la courbe" })),
      chips, stats, detail,
      tip("info", "Comment lire", "Le net, c'est ce qui reste pour toi : revenus − dépenses − investi − URSSAF. Vert au-dessus de zéro, rouge en dessous. « Cumulé » additionne les périodes : tu vois ton argent monter ou baisser au fil du temps."));
    animate = false;
  };
  openSheet(root, "full-sheet ex-sheet");
  build();
  const onResize = () => { if (!root.isConnected || !sheet.open) { window.removeEventListener("resize", onResize); return; } build(); };
  window.addEventListener("resize", onResize);
}

// ---------- 5.4 : « À faire » regroupe les rappels du Dashboard ----------
function todoCard() {
  const rows = [];
  const row = (cls, text, label, fn, extra) => h("div", { class: "todo-row " + cls }, h("span", { class: "todo-dot", "aria-hidden": "true" }), h("span", { class: "todo-txt", text }),
    extra || null, h("button", { type: "button", class: "btn small-btn", text: label, onclick: fn }));
  const n = data.pending.length;
  if (n) { const late = data.pending.filter((p) => p.expected < todayISO()).length;
    rows.push(row(late ? "is-late" : "", `${n} paiement${n > 1 ? "s" : ""} à clarifier${late ? `, dont ${late} en retard` : ""}`, "Voir", () => pendingSheet(null))); }
  if (data.ops.length >= 5) { const d = daysSince(data.lastExport); if (d === null || d >= 7) rows.push(row("", d === null ? "Aucune sauvegarde dans iCloud" : `Dernière sauvegarde il y a ${d} jours`, "Sauvegarder", exportData)); }
  if (!lockCfg() && data.ops.length) { const later = data.settings.lockLater;
    if (!(later && daysSince(later) !== null && daysSince(later) < 7)) { const r = row("lock-invite", "Protège tes comptes avec Face ID", "Activer", pinSetup,
      h("button", { type: "button", class: "link small todo-later", text: "Plus tard", onclick: () => { data.settings.lockLater = todayISO(); save(); render(null); } })); rows.push(r); } }
  if (!rows.length) return null;
  return h("section", { class: "card todo", "aria-label": "À faire" }, h("div", { class: "card-head" }, h("h2", { text: "À faire" }), h("span", { class: "todo-n num", text: String(rows.length) })), rows);
}


// ---------- 5.5 : aperçu des lignes écrites par Claude (feuille et assistant) ----------
function claudeRows(p, status, onAdded) {
  const wrap = h("div", { class: "cl-prev" });
  const rows = p.items.map((it) => {
    const cb = h("input", { type: "checkbox", checked: true, "aria-label": "Garder cette ligne" });
    let sel = null;
    if (it.kind === "op" || it.kind === "pend" || it.kind === "rec" || it.kind === "pause" || (it.kind === "note" && !it.general)) {
      sel = h("select", { class: "vp-sel", "aria-label": "Activité" }, (it.kind === "pause" ? liveSecs().filter(pausable) : liveSecs()).map((x) => h("option", { value: x.id, text: x.name })));
      if (it.sec) sel.value = it.sec.id;
      else { sel.prepend(h("option", { value: "", text: `Choisis l'activité${it.secName ? " (« " + it.secName + " » inconnue)" : ""}` })); sel.value = ""; }
    }
    wrap.append(h("div", { class: "vp-row cl-row" }, cb, h("div", { class: "cl-body" }, h("span", { text: it.text }), sel)));
    return { it, cb, sel };
  });
  for (const e of p.errors) wrap.append(h("p", { class: "small loss", text: "Ligne ignorée : " + e }));
  if (!rows.length) return wrap;
  const btn = h("button", { type: "button", class: "btn primary", text: rows.length > 1 ? `Ajouter les ${rows.length}` : "Ajouter", onclick: () => {
    const added = [];
    let bad = false;
    for (const { it, cb, sel } of rows) {
      if (!cb.checked) continue;
      const sid = sel ? sel.value : "";
      if (sel && !sectionById(sid)) { sel.classList.add("bad"); bad = true; continue; }
      if (it.kind === "op") added.push(["ops", { id: uid(), sectionId: sid, type: it.type, cents: it.cents, date: it.date, label: it.label, pay: "", rec: "", need: it.need }]);
      else if (it.kind === "pend") added.push(["pending", { id: uid(), sectionId: sid, type: "rev", cents: it.cents, date: it.date, expected: it.expected, label: it.label, pay: "", need: false, rec: "" }]);
      else if (it.kind === "daily") {
        let sec = dailySec() || (added.find(([k, x]) => k === "sections") || [])[1];
        if (!sec) { sec = { id: uid(), name: "Dépenses du quotidien", color: COLORS[7], notes: "", pinned: false, kind: "perso", rate: 0, rates: [{ from: "2000-01-01", rate: 0 }], reinvest: 0, premium: "", vl: 0, reinvestOn: false, archived: false }; added.push(["sections", sec]); }
        added.push(["ops", { id: uid(), sectionId: sec.id, type: "dep", cents: it.cents, date: it.date, label: it.label, pay: "carte", rec: "", need: false, cat: it.cat }]);
      } else if (it.kind === "rec") added.push(["recurring", { id: uid(), sectionId: sid, ...it.r, need: false, paused: false }]);
      else if (it.kind === "event") added.push(["events", { id: uid(), ...it.e }]);
      else if (it.kind === "note") { const now = new Date().toISOString(); added.push(["notesList", { id: uid(), sectionId: it.general ? "" : sid, body: it.body, created: now, updated: now, pinned: false }]); }
      else if (it.kind === "pause") added.push(["__pause", { sid, from: it.from, to: it.to }]);
    }
    if (bad) { status.textContent = "Choisis l'activité des lignes en rouge."; return; }
    if (!added.length) { status.textContent = "Coche au moins une ligne."; return; }
    for (const [k, x] of added) {
      if (k !== "__pause") { data[k].push(x); continue; }
      const sec = sectionById(x.sid); x.prev = JSON.stringify(sec.pauses || []);
      sec.pauses = cleanPauses((sec.pauses || []).concat([{ from: x.from, to: x.to }]));
    }
    const beforeOps = new Set(data.ops.map((o) => o.id)), beforePend = new Set(data.pending.map((o) => o.id));
    applyRecurring();
    for (const o of data.ops) if (!beforeOps.has(o.id)) added.push(["ops", o]);
    for (const o of data.pending) if (!beforePend.has(o.id)) added.push(["pending", o]);
    if (!save()) { undoAddedRaw(added); status.textContent = "Impossible d'enregistrer : stockage plein ou bloqué."; return; }
    onAdded(added, wrap);
  } });
  wrap.append(h("div", { class: "btns" }, btn));
  return wrap;
}
function undoAddedRaw(added) {
  for (const [k, x] of added) {
    if (k === "__pause") { const sec = sectionById(x.sid); if (sec && x.prev) sec.pauses = JSON.parse(x.prev); }
    else data[k] = data[k].filter((y) => y !== x);
  }
}
function undoAdded(added) { undoAddedRaw(added); save(); render("fade"); toast("Annulé"); }
function claudeSheet(txt) {
  const box = h("textarea", { class: "voice-text", rows: "4", maxlength: "20000", placeholder: "Colle ici la réponse de Claude (elle contient #MESCOMPTES).", "aria-label": "Réponse de Claude" });
  const status = h("p", { class: "voice-status", "aria-live": "polite" });
  const preview = h("div", { class: "voice-preview" });
  const show = () => {
    preview.replaceChildren();
    const p = parseClaude(box.value);
    if (!p) { status.textContent = box.value.trim() ? "Je ne trouve pas de bloc #MESCOMPTES dans ce texte. Demande à Claude de te le donner." : "Copie la réponse de Claude, puis touche « Lire ». Rien n'est ajouté sans ton accord."; return; }
    status.textContent = p.items.length ? `${p.items.length} élément${p.items.length > 1 ? "s" : ""} trouvé${p.items.length > 1 ? "s" : ""}. Vérifie, puis ajoute.` : "Le bloc est vide ou illisible.";
    preview.append(claudeRows(p, status, (added) => {
      closeSheet(); render("fade");
      const n = added.length;
      toast(`${n} élément${n > 1 ? "s" : ""} ajouté${n > 1 ? "s" : ""} depuis Claude`, false, { label: "Annuler", fn: () => undoAdded(added) });
    }));
  };
  box.value = txt && txt.toUpperCase().includes(CLAUDE_TAG) ? txt : "";
  openSheet(h("div", { class: "voice claude-imp" },
    h("h2", { id: "sheet-title", text: "Ajouter depuis Claude" }),
    status, box,
    h("div", { class: "btns" },
      h("button", { type: "button", class: "btn", text: "Coller", onclick: async () => { try { box.value = await navigator.clipboard.readText(); } catch (e) { status.textContent = "Le téléphone a refusé : appuie longuement dans la zone de texte, puis « Coller »."; return; } show(); } }),
      h("button", { type: "button", class: "btn primary", text: "Lire", onclick: show })),
    preview,
    tip("info", "Comment ça marche", "Dans la conversation de ton projet Claude, dis ce que tu as fait. Claude répond avec un bloc #MESCOMPTES. Copie sa réponse, puis touche « Coller depuis Claude » : tu vois chaque ligne avant de l'ajouter. Plus simple encore : active l'assistant intégré dans Réglages.")));
  show();
}

// ---------- 5.5 : assistant IA intégré (Claude), avec ta propre clé ----------
// La clé reste sur ce téléphone (chiffrée si le chiffrement est activé). Tes données partent chez Anthropic
// uniquement quand tu envoies un message à l'assistant. Rien de tout ça n'est dans le code public.
const AI_KEY = "monAppli.ai";
const AI_URL = "https://api.anthropic.com/v1/messages";
const AI_MODELS = [["claude-haiku-5-5", "Rapide et très économique (Haiku 5.5)"], ["claude-sonnet-5-5", "Expert, plus cher (Sonnet 5.5)"]];
let aiMem = null, aiChat = [];
function aiCfg() {
  if (aiMem) return aiMem;
  try { const n = aiNorm(JSON.parse(localStorage.getItem(AI_KEY) || "null")); if (n) { aiMem = n; return n; } } catch (e) {}
  return null;
}
// 5.7 : jusqu'à deux comptes (Gemini gratuit et Claude), un principal, l'autre en relais.
// notes = partager les notes avec Gemini (Claude les reçoit toujours).
function aiNorm(o) {
  if (!o || typeof o !== "object") return null;
  const okModel = (m) => typeof m === "string" && /^[a-z0-9.\-]{3,60}$/.test(m);
  const acc = {};
  const one = (p, x) => {
    if (!x || typeof x.key !== "string" || !x.key) return;
    acc[p] = p === "claude" ? { key: x.key.slice(0, 200), model: AI_MODELS.some((m) => m[0] === x.model) ? x.model : AI_MODELS[0][0] }
      : { key: x.key.slice(0, 200), model: okModel(x.model) ? x.model : GEMINI_PREF[0], fallbacks: Array.isArray(x.fallbacks) ? x.fallbacks.filter(okModel).slice(0, 4) : [] };
  };
  if (o.accounts && typeof o.accounts === "object") { one("claude", o.accounts.claude); one("gemini", o.accounts.gemini); }
  else one(o.provider === "gemini" ? "gemini" : "claude", o);
  const ps = Object.keys(acc);
  if (!ps.length) return null;
  const primary = acc[o.primary] ? o.primary : acc[o.provider] ? o.provider : ps[0];
  const notes = o.accounts ? o.notes === true : o.provider === "gemini" && o.notes === true;
  return { v: 2, accounts: acc, primary, notes, provider: primary, ...acc[primary] };
}
async function setAiCfg(c) {
  aiMem = c ? aiNorm(c) : null;
  try {
    if (!aiMem) { localStorage.removeItem(AI_KEY); return true; }
    const store = { v: 2, accounts: aiMem.accounts, primary: aiMem.primary, notes: aiMem.notes };
    localStorage.setItem(AI_KEY, JSON.stringify(encOn() && dek ? await encJSON(store) : store));
    return true;
  } catch (e) { return false; }
}
async function aiUnlock() {
  try { const o = JSON.parse(localStorage.getItem(AI_KEY) || "null"); if (o && o.iv && o.ct && dek) aiMem = aiNorm(await decJSON(o)); } catch (e) { aiMem = null; }
  await chatLoad();
}
const AI_RULES = `Tu es l'assistant intégré à l'appli « Mes comptes » de l'utilisateur. Il est micro-entrepreneur en France (livraison Uber, revente sur Vinted, achat-revente) et débutant en gestion. Tu le tutoies, tu réponds en français, court, clair et concret, sans jargon.

Tu as deux rôles.
1) Enregistrer ce qu'il fait. Quand il décrit une vente, une dépense, un achat de stock, de l'argent pas encore reçu, une dépense du quotidien, un abonnement, un rendez-vous ou une note, réponds en une phrase, puis écris un bloc exactement dans ce format (sans bloc de code) :
#MESCOMPTES
revenu ; 25,00 ; Vinted ; Veste Nike ; aujourd'hui
depense ; 60,00 ; Uber ; Essence ; hier ; obligatoire
investi ; 8,50 ; Achat-revente ; Lot de vestes ; 06/12/2026
attente ; 40,00 ; Vinted ; Doudoune ; aujourd'hui ; 12/12/2026
quotidien ; 12,50 ; Resto ; Kebab ; aujourd'hui
recurrent ; depense ; 12,99 ; Perso ; Netflix ; 15/12/2026 ; mois
rdv ; 10/12/2026 ; 09:30 ; Comptable ; Paris
note ; Uber ; Penser à faire le plein le dimanche
pause ; Uber ; 20/12/2026 ; 27/12/2026
#FIN
Règles : une ligne par élément, point-virgule comme séparateur, montants avec virgule, dates « aujourd'hui », « hier », « demain » ou JJ/MM/AAAA. « obligatoire » seulement pour un besoin vital (loyer, carburant, assurance). Catégories du quotidien : Courses, Resto, Essence, Transport, Sorties, Loisirs, Shopping, Pour moi, Cadeaux, Abonnements, Maison, Santé, Autre. « pause » met une activité en pause du … au … (vacances, voiture indisponible) : ces jours ne comptent pas comme des jours sans travail. Fréquences du récurrent : semaine, mois, an, ou un nombre de jours comme 28j. Utilise les noms d'activités existants. N'invente jamais un montant, une date ou une activité : s'il manque une information indispensable, pose une seule question et n'écris pas de bloc. L'appli montre les lignes et il valide d'un geste.
2) Le conseiller comme le ferait un expert-comptable et un conseiller en gestion, à partir de ses vrais chiffres ci-dessous. Le net = revenus − dépenses − investi − URSSAF. Distingue ce qui est calculé de ce que tu supposes. Termine par une action concrète. Pour une décision fiscale ou juridique importante, rappelle que tu n'es pas expert-comptable et qu'il faut confirmer avec un professionnel. Pas de conseil d'investissement sur des produits financiers précis.
Les activités ont parfois des pauses (champ pauses) : ne compte jamais ces jours comme des jours perdus. Ne recopie jamais les données brutes ou les identifiants techniques.`;
function aiContext(withNotes) {
  let payload = advisorPayload();
  if (withNotes === false) { const o = JSON.parse(payload); o.data.notes = ""; for (const x of o.data.sections) x.notes = ""; o.note = "Notes non partagées."; payload = JSON.stringify(o); }
  if (payload.length > 240000) {
    // Trop long : on garde les 6 derniers mois d'opérations, le résumé de l'appli suffit pour le reste.
    const from = isoOf(new Date(new Date().getFullYear(), new Date().getMonth() - 6, 1));
    const o = JSON.parse(payload); o.data.ops = o.data.ops.filter((x) => x.date >= from); o.note = "Opérations limitées aux 6 derniers mois.";
    payload = JSON.stringify(o).slice(0, 240000);
  }
  const adv = advice().map((x) => `- [${LEVELS[x.level].label}] ${x.title} : ${x.text}`).join("\n");
  const hs = data.ops.length ? healthScore() : null;
  return `Aujourd'hui : ${longDay(todayISO())} ${new Date().getFullYear()} (${todayISO()}).
Activités existantes : ${liveSecs().map((s0) => `${s0.name} (${KINDS[s0.kind].label}${s0.rate ? ", URSSAF " + pctText(s0.rate + (s0.vl || 0)) : ""})`).join(", ") || "aucune"}.
${hs ? `Santé financière calculée par l'appli : ${hs.score}/100 (${hs.label}).` : ""}
Analyse calculée par l'appli :
${adv || "- Pas encore assez de données."}

Données complètes de l'appli (JSON) :
${payload}`;
}
async function aiAsk(messages, ctx, cfg) {
  const c = cfg || aiCfg();
  if (!c) throw Object.assign(new Error("Assistant non activé."), { code: "nokey" });
  if (c.provider === "gemini") return geminiAsk(messages, ctx, c);
  let res;
  try {
    res = await fetch(AI_URL, { method: "POST", referrerPolicy: "no-referrer", headers: { "content-type": "application/json", "x-api-key": c.key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
      body: JSON.stringify({ model: c.model, max_tokens: 1500, system: [{ type: "text", text: AI_RULES }, { type: "text", text: ctx, cache_control: { type: "ephemeral" } }], messages }) });
  } catch (e) { throw new Error("Pas de connexion internet, ou Claude est injoignable."); }
  let j = null;
  try { j = await res.json(); } catch (e) {}
  if (!res.ok) {
    const m = (j && j.error && j.error.message) || "";
    throw new Error(res.status === 401 ? "Clé refusée. Vérifie-la dans Réglages, Assistant IA."
      : res.status === 429 ? "Trop de demandes d'un coup. Réessaie dans une minute."
      : /credit|balance|billing/i.test(m) ? "Plus de crédit sur ton compte Claude API. Recharge-le sur platform.claude.com."
      : res.status >= 500 ? "Claude est surchargé. Réessaie dans un instant." : "Demande refusée par Claude" + (m ? " : " + m.slice(0, 120) : "."));
  }
  return ((j && j.content) || []).filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
}
// Texte de Claude sans le bloc #MESCOMPTES, en paragraphes et listes simples (jamais de HTML).
function aiTextEls(txt) {
  const a = txt.toUpperCase().indexOf(CLAUDE_TAG);
  let clean0 = txt;
  if (a >= 0) { const b = txt.toUpperCase().indexOf("#FIN", a); clean0 = txt.slice(0, a) + (b > a ? txt.slice(b + 4) : ""); }
  clean0 = clean0.replace(/```[a-z]*\n?/gi, "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#{1,6}\s*/gm, "").trim();
  const out = [];
  let ul = null;
  for (const line of clean0.split(/\n/)) {
    const l = line.trim();
    if (!l) { ul = null; continue; }
    const m = l.match(/^([-•*]|\d+[.)])\s+(.*)$/);
    if (m) { if (!ul) { ul = h("ul", { class: "ai-ul" }); out.push(ul); } ul.append(h("li", { text: m[2] })); }
    else { ul = null; out.push(h("p", { text: l })); }
  }
  return out;
}
function sendIcon() {
  return s("svg", { viewBox: "0 0 20 20", width: "20", height: "20", "aria-hidden": "true" },
    s("path", { d: "M10 16V4M5 9l5-5 5 5", fill: "none", stroke: "currentColor", "stroke-width": "2.2", "stroke-linecap": "round", "stroke-linejoin": "round" }));
}
const AI_STARTERS = ["Fais-moi le bilan de ce mois", "Où est-ce que je perds de l'argent ?", "Quelle activité rapporte le plus par heure ?", "Combien je peux mettre de côté ?"];
function assistantSheet(preset, listenNow) {
  if (!aiCfg()) { aiSetupSheet(); return; }
  const ctxCache = {};
  const ctxOf = (p) => ctxCache[p] || (ctxCache[p] = aiContext(p === "claude" ? true : aiCfg().notes === true));
  const list = h("div", { class: "ai-list", "aria-live": "polite" });
  const input = h("textarea", { class: "ai-in", rows: "1", maxlength: "2000", placeholder: "Dis ce que tu as fait, ou pose une question", "aria-label": "Ton message" });
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = h("button", { type: "button", class: "ai-mic", "aria-label": "Dicter", hidden: !SR }, micIcon(22));
  const send = h("button", { type: "button", class: "ai-send", "aria-label": "Envoyer" }, sendIcon());
  let busy = false, rec = null, err = "";
  const lastBy = [...aiChat].reverse().find((m) => m.role === "assistant" && m.by);
  const badge = h("span", { class: "ai-model", text: PROV_NAME[lastBy ? lastBy.by : aiCfg().primary] });
  const grow = () => { input.style.height = "auto"; input.style.height = Math.min(140, input.scrollHeight) + "px"; };
  input.addEventListener("input", grow);
  const bubble = (m) => {
    if (m.role === "user") return h("div", { class: "ai-msg me" }, h("p", { text: m.content }));
    const el = h("div", { class: "ai-msg bot" }, m.relayed ? h("p", { class: "ai-by", text: PROV_NAME[m.by] + " prend le relais" }) : null, aiTextEls(m.content));
    const p = parseClaude(m.content);
    if (p && (p.items.length || p.errors.length)) {
      const status = h("p", { class: "small ai-status", "aria-live": "polite" });
      if (m.added) el.append(h("div", { class: "ai-done" }, h("span", { text: `▲ ${m.added.length} élément${m.added.length > 1 ? "s" : ""} ajouté${m.added.length > 1 ? "s" : ""}` }),
        h("button", { type: "button", class: "link small", text: "Annuler", onclick: () => { undoAdded(m.added); m.added = null; m.undone = true; chatSave(); paint(); } })));
      else if (m.undone) el.append(h("p", { class: "small muted", text: "Ajout annulé." }));
      else if (m.done) el.append(h("p", { class: "small muted", text: "Déjà traité." }));
      else el.append(h("div", { class: "ai-card" }, claudeRows(p, status, (added) => { m.added = added; m.done = true; chatSave(); render(null); paint(); }), status));
    }
    return el;
  };
  const paint = () => {
    const kids = aiChat.map(bubble);
    if (!aiChat.length) kids.push(h("div", { class: "ai-empty" },
      h("p", { class: "ai-hello", text: "Dis-moi ce que tu as fait, ou demande un conseil. Je connais tes chiffres." }),
      h("div", { class: "ai-starters" }, AI_STARTERS.map((q) => h("button", { type: "button", class: "chip", text: q, onclick: () => ask0(q) })))));
    if (busy) kids.push(h("div", { class: "ai-msg bot typing", "aria-label": "Claude écrit" }, h("span"), h("span"), h("span")));
    if (err && !busy) kids.push(h("div", { class: "ai-msg bot ai-err", role: "alert" }, h("p", { text: "▼ " + err })));
    list.replaceChildren(...kids);
    requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
  };
  const ask0 = async (q) => {
    const text = String(q || "").trim();
    if (!text || busy) return;
    err = "";
    aiChat.push({ role: "user", content: text.slice(0, 2000) });
    input.value = ""; grow();
    busy = true; paint();
    try {
      const msgs = aiChat.slice(-20).map((m) => ({ role: m.role, content: m.content }));
      if (msgs[0].role !== "user") msgs.shift();
      const r = await aiRelay(msgs, ctxOf);
      const prevBy = [...aiChat].reverse().find((m) => m.role === "assistant" && m.by);
      aiChat.push({ role: "assistant", content: r.text || "Je n'ai pas de réponse, reformule ta question.", by: r.by, relayed: r.relayed && (!prevBy || prevBy.by !== r.by) });
      badge.textContent = PROV_NAME[r.by];
      chatSave();
    } catch (e) {
      aiChat.pop();
      input.value = text; grow();
      err = e.message || "Erreur inconnue.";
    }
    busy = false; paint();
  };
  send.addEventListener("click", () => ask0(input.value));
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask0(input.value); } });
  const listen = () => {
    if (rec) { try { rec.stop(); } catch (e) {} return; }
    try {
      rec = new SR(); rec.lang = "fr-FR"; rec.interimResults = true; rec.continuous = false;
      const start = input.value ? input.value.trim() + " " : "";
      rec.onresult = (e) => { input.value = start + mergeTranscripts(Array.from(e.results).map((r) => r[0].transcript)); grow(); };
      rec.onerror = () => {};
      rec.onend = () => { rec = null; mic.classList.remove("on"); if (input.value.trim()) ask0(input.value); };
      rec.start(); mic.classList.add("on");
    } catch (e) { rec = null; mic.classList.remove("on"); }
  };
  mic.addEventListener("click", listen);
  openSheet(h("div", { class: "ai" },
    h("div", { class: "ai-top" }, h("h2", { id: "sheet-title", text: "Conseiller" }),
      badge, h("button", { type: "button", class: "link small", text: "Nouvelle", "aria-label": "Nouvelle discussion", onclick: () => { aiChat = []; chatSave(); paint(); } })),
    list,
    h("div", { class: "ai-bar" }, mic, input, send)), "full-sheet ai-sheet");
  paint();
  if (preset) ask0(preset);
  else if (listenNow && SR) listen();
  else setTimeout(() => input.focus(), 80);
}
function openVoice() { if (aiCfg()) assistantSheet(null, true); else voiceSheet(); }
function aiSetupSheet(want) {
  const provName = "pv-" + uid(), cur = aiCfg();
  const pre = want === "claude" || want === "gemini" ? want : cur ? cur.primary : "gemini";
  const prov = h("div", { class: "kinds kinds-col", role: "radiogroup", "aria-label": "Assistant" },
    [["gemini", "Gratuit : Google Gemini", "0 €. Clé gratuite sur aistudio.google.com, sans carte bancaire. Limites par minute et par jour."],
     ["claude", "Claude (payant à l'usage)", "Plus précis. Quelques centimes par mois avec le modèle rapide."]].map(([k, l, hint]) => h("label", { class: "kind" },
      h("input", { type: "radio", name: provName, value: k, checked: pre === k }), h("span", { class: "kind-box" }, h("strong", { text: l }), h("span", { text: hint })))));
  const key = h("input", { type: "password", autocomplete: "off", spellcheck: "false", "aria-label": "Clé API" });
  const model = h("select", { "aria-label": "Modèle" }, AI_MODELS.map(([k, l]) => h("option", { value: k, text: l })));
  if (cur && cur.accounts.claude) model.value = cur.accounts.claude.model;
  const modelWrap = h("label", { class: "field" }, h("span", { text: "Modèle" }), model);
  const steps = h("ol", { class: "steps" });
  const privacy = h("p", { class: "hint" });
  const status = h("p", { class: "small", "aria-live": "polite" });
  const pv = () => (prov.querySelector("input:checked") || {}).value || "gemini";
  const sync = () => {
    const g = pv() === "gemini";
    modelWrap.hidden = g;
    key.placeholder = g ? "AQ.… ou AIza…" : "sk-ant-…";
    steps.replaceChildren(...(g ? ["Ouvre aistudio.google.com et connecte-toi avec un compte Google.", "Touche « Get API key », puis « Créer une clé ».", "Copie la clé et colle-la ici."]
      : ["Crée un compte développeur sur platform.claude.com (séparé de ton abonnement Claude).", "Ajoute du crédit et fixe une limite de dépense mensuelle.", "Crée une clé API, copie-la et colle-la ici."]).map((x) => h("li", { text: x })));
    privacy.textContent = g ? "Version gratuite : Google peut utiliser tes messages pour améliorer ses services. Par défaut, l'appli n'envoie pas tes notes à Gemini (réglable)." : "Tes chiffres et tes notes partent chez Anthropic seulement quand tu écris à l'assistant.";
  };
  prov.addEventListener("change", sync);
  const form = formWith(status,
    h("h2", { id: "sheet-title", text: cur ? "Ajouter ou changer une clé" : "Activer l'assistant" }),
    h("div", { class: "field" }, h("span", { text: "Quel assistant ?" }), prov),
    steps,
    h("label", { class: "field" }, h("span", { text: "Clé API" }), key),
    modelWrap, privacy, status,
    h("div", { class: "btns" }, h("button", { class: "btn primary", type: "submit", text: "Tester et enregistrer" }), h("button", { class: "btn", type: "button", text: "Annuler", onclick: closeSheet })));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const k = key.value.trim(), g = pv() === "gemini";
    // Google donne maintenant des clés « AQ. » (nouveau format) ; les anciennes « AIza » restent valables.
    if (g ? !/^(AIza[0-9A-Za-z_\-]{30,}|AQ\.[0-9A-Za-z_.\-]{20,})$/.test(k) : !/^sk-ant-[A-Za-z0-9_\-]{20,}$/.test(k)) { status.textContent = g ? "Cette clé n'a pas le bon format (elle commence par AQ. ou AIza)." : "Cette clé n'a pas le bon format (elle commence par sk-ant-)."; status.className = "small loss"; return; }
    status.textContent = "Test en cours…"; status.className = "small";
    let cfg;
    try {
      let acct;
      if (g) { const models = await geminiModels(k); if (!models.length) throw new Error("Aucun modèle Gemini disponible avec cette clé."); acct = { key: k, model: models[0], fallbacks: models.slice(1, 4) }; }
      else acct = { key: k, model: model.value };
      const p0 = g ? "gemini" : "claude";
      await aiAsk([{ role: "user", content: "Réponds juste : OK" }], "Test de connexion.", { provider: p0, ...acct });
      // On garde l'autre compte : il servira de relais.
      cfg = aiNorm({ accounts: { ...(cur ? cur.accounts : {}), [p0]: acct }, primary: cur ? cur.primary : p0, notes: cur ? cur.notes : false });
    } catch (err) { status.textContent = "▼ " + err.message; status.className = "small loss"; return; }
    if (!(await setAiCfg(cfg))) { status.textContent = "Impossible d'enregistrer la clé sur ce téléphone."; status.className = "small loss"; return; }
    closeSheet(); render("fade"); toast(cur ? "Clé enregistrée" : "Assistant activé. Touche la boule micro pour lui parler.", true);
  });
  openSheet(form);
  sync();
}
function aiSettingsCard() {
  const c = aiCfg();
  const card = h("section", { class: "card backup" }, h("div", { class: "card-head" }, h("h2", { text: "Assistant IA" })));
  if (!c) {
    card.append(h("p", { text: "Parle à l'appli comme à un comptable. Gratuit avec Google Gemini." }),
      h("div", { class: "btns" }, h("button", { class: "btn primary", type: "button", text: "Activer l'assistant", onclick: () => aiSetupSheet() })));
    return card;
  }
  const row = (p) => {
    const a = c.accounts[p], main = c.primary === p;
    if (!a) return h("div", { class: "ai-acc off" }, h("span", { class: "ai-acc-name" }, h("strong", { text: PROV_NAME[p] }), h("span", { class: "muted small", text: p === "gemini" ? "Gratuit" : "Payant à l'usage" })),
      h("button", { type: "button", class: "link small", text: "Ajouter en relais", onclick: () => aiSetupSheet(p) }));
    return h("div", { class: "ai-acc" + (main ? " main" : "") },
      h("span", { class: "ai-acc-name" }, h("strong", { text: PROV_NAME[p] }), h("span", { class: "muted small", text: main ? "Principal" : "Relais" })),
      !main ? h("button", { type: "button", class: "link small", text: "Principal", onclick: async () => { await setAiCfg({ ...c, primary: p }); render(null); toast(PROV_NAME[p] + " répond en premier"); } }) : null,
      h("button", { type: "button", class: "link small danger-link", text: "Retirer", onclick: async () => {
        if (!(await ask({ title: `Retirer la clé ${PROV_NAME[p]} ?`, text: "Elle sera effacée de ce téléphone.", ok: "Retirer" }))) return;
        const acc = { ...c.accounts }; delete acc[p];
        await setAiCfg(Object.keys(acc).length ? { accounts: acc, primary: Object.keys(acc)[0], notes: c.notes } : null);
        if (!aiCfg()) { aiChat = []; chatSave(); }
        render("fade"); toast("Clé retirée");
      } }));
  };
  card.append(h("div", { class: "ai-accs" }, row("gemini"), row("claude")));
  if (c.accounts.claude) {
    const model = h("select", { "aria-label": "Modèle Claude" }, AI_MODELS.map(([k, l]) => h("option", { value: k, text: l })));
    model.value = c.accounts.claude.model;
    model.addEventListener("change", async () => { const acc = { ...c.accounts, claude: { ...c.accounts.claude, model: model.value } }; await setAiCfg({ ...c, accounts: acc }); toast("Modèle changé"); });
    card.append(h("label", { class: "field" }, h("span", { text: "Modèle Claude" }), model));
  }
  if (c.accounts.gemini) {
    const notes = h("input", { type: "checkbox", checked: c.notes === true });
    notes.addEventListener("change", async () => { await setAiCfg({ ...aiCfg(), notes: notes.checked }); toast(notes.checked ? "Tes notes iront aussi à Gemini" : "Tes notes ne vont plus à Gemini"); });
    card.append(h("label", { class: "check" }, notes, h("span", { text: "Partager mes notes avec Gemini" })));
  }
  card.append(tip("info", "Relais", "Si l'assistant principal est à court (limite gratuite, surcharge, plus de crédit), l'autre répond à sa place, dans la même discussion. Gemini gratuit : Google peut utiliser tes messages pour améliorer ses services."));
  return card;
}

// ---------- 5.5 : chiffrement des données (AES-256, clé protégée par Face ID) ----------
// La clé qui chiffre tes données est elle-même chiffrée deux fois : par Face ID (extension PRF du trousseau iCloud)
// et par une clé de secours que tu notes sur papier. Sans l'une des deux, les données sont illisibles.
const TE = new TextEncoder(), TD = new TextDecoder();
function encCfg() { try { const c = JSON.parse(localStorage.getItem(ENC_CFG) || "null"); return c && c.v === 1 && c.cred && c.prf && c.rec ? c : null; } catch (e) { return null; } }
const encOn = () => !!encCfg();
function b64big(u8) { let s0 = ""; for (let i = 0; i < u8.length; i += 0x8000) s0 += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s0); }
async function aesEnc(key, bytes) { const iv = rand(12); return { iv: b64e(iv), ct: b64big(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes))) }; }
async function aesDec(key, box) { return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(box.iv) }, key, b64d(box.ct))); }
const encJSON = async (obj) => aesEnc(dek, TE.encode(JSON.stringify(obj)));
const decJSON = async (box) => JSON.parse(TD.decode(await aesDec(dek, box)));
async function kekFromPrf(out, salt) {
  const base = await crypto.subtle.importKey("raw", out, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: b64d(salt), info: TE.encode("mes-comptes-kek-v1") }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
const REC_ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const normRec = (t) => String(t || "").toUpperCase().replace(/[^A-Z2-9]/g, "");
async function kekFromRec(code, salt) {
  const base = await crypto.subtle.importKey("raw", TE.encode(normRec(code)), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: b64d(salt), iterations: 310000 }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
function newRecCode() { const b = rand(32); let t = ""; for (const x of b) t += REC_ALPHA[x & 31]; return t.match(/.{4}/g).join("-"); }
async function prfCreate() {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: rand(32), rp: { name: "Mes comptes", id: location.hostname },
    user: { id: rand(16), name: "mes-comptes-coffre", displayName: "Mes comptes (coffre)" },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
    timeout: 60000, attestation: "none", extensions: { prf: {} } } });
  if (!cred) throw new Error("annulé");
  const ext = cred.getClientExtensionResults ? cred.getClientExtensionResults() : {};
  if (!ext.prf || ext.prf.enabled === false) throw Object.assign(new Error("noprf"), { code: "noprf" });
  return b64e(new Uint8Array(cred.rawId));
}
async function prfGet(cred, salt) {
  const r = await navigator.credentials.get({ publicKey: { challenge: rand(32), rpId: location.hostname,
    allowCredentials: [{ type: "public-key", id: b64d(cred), transports: ["internal", "hybrid"] }], userVerification: "required", timeout: 60000,
    extensions: { prf: { eval: { first: b64d(salt) } } } } });
  const ext = r && r.getClientExtensionResults ? r.getClientExtensionResults() : {};
  const out = ext.prf && ext.prf.results && ext.prf.results.first;
  if (!out) throw Object.assign(new Error("noprf"), { code: "noprf" });
  return new Uint8Array(out);
}
// Écriture chiffrée : les enregistrements partent dans l'ordre, toujours la version la plus récente.
let encQ = Promise.resolve(), encSnap = null;
function queueEncWrite() {
  // Copie prise tout de suite : un verrouillage juste après ne peut pas faire enregistrer des données vides.
  encSnap = JSON.stringify(data);
  const key = dek;
  encQ = encQ.then(async () => {
    if (encSnap === null || !key) return;
    const snap = encSnap; encSnap = null;
    const box = await aesEnc(key, TE.encode(snap));
    localStorage.setItem(ENC_KEY, JSON.stringify(box));
  }).catch(() => toast("▼ Enregistrement chiffré impossible : stockage plein ?", true));
  return encQ;
}
async function encUnlockWith(rawKey) {
  dek = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt", "decrypt"]);
  const raw = localStorage.getItem(ENC_KEY);
  let box = raw ? JSON.parse(raw) : null;
  if (!box) { const back = await idbGet("latest"); box = back ? JSON.parse(back) : null; }
  if (!box || !box.iv) throw new Error("vide");
  data = clean(await decJSON(box));
  encLocked = false;
  loadBroken = false;
  await aiUnlock();
  if (!localStorage.getItem(ENC_KEY)) queueEncWrite();
  if (applyRecurring()) save();
}
function encWipe() { dek = null; aiMem = null; aiChat = []; lastRecCode = null; encLocked = true; data = clean(null); dropPeeks(); }
async function enableEncryption(onCode) {
  const cred = await prfCreate();
  const prfSalt = b64e(rand(32)), kSalt = b64e(rand(16)), rSalt = b64e(rand(16));
  const out = await prfGet(cred, prfSalt);
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  const code = newRecCode();
  const prfWrap = await aesEnc(await kekFromPrf(out, kSalt), raw);
  const recWrap = await aesEnc(await kekFromRec(code, rSalt), raw);
  const prevDek = dek;
  dek = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  raw.fill(0);
  const box = await encJSON(data);
  // Vérifie qu'on relit bien la même chose avant d'effacer la version en clair.
  if (JSON.stringify(await decJSON(box)) !== JSON.stringify(data)) { dek = prevDek; throw new Error("vérification"); }
  localStorage.setItem(ENC_KEY, JSON.stringify(box));
  localStorage.setItem(ENC_CFG, JSON.stringify({ v: 1, cred, prf: { salt: prfSalt, kSalt, ...prfWrap }, rec: { salt: rSalt, ...recWrap }, since: todayISO() }));
  localStorage.removeItem(KEY); localStorage.removeItem(KEY + ".secours");
  if (aiMem) await setAiCfg(aiMem);
  await chatSave();
  try { await idbClear(); } catch (e) {}
  scheduleCopy();
  onCode(code);
}
async function disableEncryption() {
  localStorage.setItem(KEY, JSON.stringify(data));
  const back = JSON.parse(localStorage.getItem(KEY));
  if (!back || back.ops.length !== data.ops.length || back.sections.length !== data.sections.length) { localStorage.removeItem(KEY); throw new Error("vérification"); }
  localStorage.removeItem(ENC_KEY); localStorage.removeItem(ENC_CFG);
  const ai = aiMem; dek = null;
  if (ai) await setAiCfg(ai);
  await chatSave();
  try { await idbClear(); } catch (e) {}
  scheduleCopy();
}
// Après une ouverture avec la clé de secours : nouveau Face ID, même coffre.
async function rebindFaceId() {
  const c = encCfg();
  const rawKey = await recoverRawKey();
  if (!rawKey) throw new Error("clé");
  const cred = await prfCreate(), prfSalt = b64e(rand(32)), kSalt = b64e(rand(16));
  const out = await prfGet(cred, prfSalt);
  const prfWrap = await aesEnc(await kekFromPrf(out, kSalt), rawKey);
  rawKey.fill(0);
  c.cred = cred; c.prf = { salt: prfSalt, kSalt, ...prfWrap };
  localStorage.setItem(ENC_CFG, JSON.stringify(c));
  lastRecCode = null;
}
let lastRecCode = null;
// Nouvelle clé de secours (l'ancienne ne marche plus) : Face ID redonne accès à la clé du coffre.
async function newRecovery() {
  const c = encCfg(), out = await prfGet(c.cred, c.prf.salt);
  const rawKey = await aesDec(await kekFromPrf(out, c.prf.kSalt), c.prf);
  const code = newRecCode(), rSalt = b64e(rand(16));
  c.rec = { salt: rSalt, ...(await aesEnc(await kekFromRec(code, rSalt), rawKey)) };
  rawKey.fill(0);
  localStorage.setItem(ENC_CFG, JSON.stringify(c));
  return code;
}
const recoverRawKey = async () => { if (!lastRecCode) return null; const c = encCfg(); return aesDec(await kekFromRec(lastRecCode, c.rec.salt), c.rec); };
function showEncLock(auto) {
  const c = encCfg();
  if (!c) return false;
  if (document.getElementById("lock")) return true;
  if (!encLocked) encWipe();
  closeSheet(); if (menu.open) menu.close();
  app.replaceChildren(); floatBox().replaceChildren();
  const msg = h("p", { class: "lock-msg", "aria-live": "polite", text: "Tes données sont chiffrées sur ce téléphone." });
  let box = null;
  const done = () => {
    box.classList.add("out"); box.removeAttribute("id");
    setTimeout(() => box.remove(), 280);
    document.body.classList.remove("veiled");
    render("fade");
  };
  const tryFace = async (silent) => {
    try {
      msg.textContent = "Face ID…"; msg.className = "lock-msg";
      const cfg = encCfg(), out = await prfGet(cfg.cred, cfg.prf.salt);
      const rawKey = await aesDec(await kekFromPrf(out, cfg.prf.kSalt), cfg.prf);
      await encUnlockWith(rawKey); rawKey.fill(0);
      done();
    } catch (e) {
      msg.textContent = silent ? "Touche « Déverrouiller avec Face ID »." : e.code === "noprf" ? "Face ID ne peut pas ouvrir le coffre sur ce téléphone. Utilise ta clé de secours." : "Face ID n'a pas fonctionné. Réessaie, ou utilise ta clé de secours.";
      msg.className = silent ? "lock-msg" : "lock-msg loss";
    }
  };
  const recIn = h("input", { class: "rec-in", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", placeholder: "XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX", "aria-label": "Clé de secours" });
  const recForm = h("form", { class: "rec-form", hidden: true }, recIn, h("button", { class: "btn primary", type: "submit", text: "Ouvrir avec la clé de secours" }));
  recForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (normRec(recIn.value).length !== 32) { msg.textContent = "La clé de secours fait 32 caractères."; msg.className = "lock-msg loss"; return; }
    msg.textContent = "Vérification…"; msg.className = "lock-msg";
    try {
      const cfg = encCfg(), rawKey = await aesDec(await kekFromRec(recIn.value, cfg.rec.salt), cfg.rec);
      lastRecCode = recIn.value;
      await encUnlockWith(rawKey); rawKey.fill(0);
      done();
      toast("Ouvert avec la clé de secours", false, { label: "Refaire Face ID", fn: async () => { try { await rebindFaceId(); toast("Face ID réactivé pour le coffre"); } catch (err) { toast("Face ID n'a pas pu être réactivé.", true); } } });
    } catch (err) { msg.textContent = "Clé de secours incorrecte."; msg.className = "lock-msg loss"; }
  });
  box = h("div", { id: "lock", class: "lockscreen enc-lock", role: "dialog", "aria-modal": "true", "aria-label": "Appli verrouillée" },
    h("img", { class: "lock-logo", src: "logo-192.png", alt: "" }),
    h("h2", { class: "pin-title", text: "Mes comptes" }), msg,
    h("button", { type: "button", class: "btn primary lock-fid", onclick: () => tryFace(false) }, faceIcon(), h("span", { text: "Déverrouiller avec Face ID" })),
    h("button", { type: "button", class: "link lock-forgot", text: "Utiliser ma clé de secours", onclick: (e) => { recForm.hidden = false; e.currentTarget.hidden = true; recIn.focus(); } }),
    recForm,
    h("button", { type: "button", class: "link small lock-forgot muted", text: "Je n'ai plus ni Face ID ni ma clé", onclick: forgotPin }));
  box.tryFace = tryFace;
  document.body.append(box);
  if (auto) setTimeout(() => tryFace(true), 250);
  return true;
}
function encSection() {
  const wrap = h("div", { class: "enc-sec" });
  if (encOn()) {
    wrap.append(h("p", { text: `▲ Données chiffrées (AES-256) depuis le ${niceDate(encCfg().since || todayISO())}. L'appli s'ouvre avec Face ID ou ta clé de secours.` }),
      h("div", { class: "btns" },
        h("button", { class: "btn", type: "button", text: "Verrouiller maintenant", onclick: () => showEncLock(false) }),
        h("button", { class: "btn", type: "button", text: "Nouvelle clé de secours", onclick: async () => {
          if (!(await ask({ title: "Créer une nouvelle clé de secours ?", text: "L'ancienne clé ne marchera plus. Face ID va te le demander.", ok: "Créer", danger: false, icon: "info" }))) return;
          try { recCodeSheet(await newRecovery()); } catch (e) { toast("▼ Clé non changée (Face ID annulé ou refusé).", true); }
        } }),
        h("button", { class: "btn danger", type: "button", text: "Désactiver le chiffrement", onclick: async () => {
          if (!(await ask({ title: "Désactiver le chiffrement ?", text: "Tes données seront de nouveau enregistrées en clair sur ce téléphone, protégées seulement par le code de l'iPhone.", ok: "Désactiver" }))) return;
          try { await disableEncryption(); render("fade"); toast("Chiffrement désactivé"); } catch (e) { toast("▼ Impossible de désactiver : rien n'a été changé.", true); }
        } })));
    return wrap;
  }
  wrap.append(h("p", { class: "muted small", text: "Illisibles sans ton visage ou ta clé de secours." }),
    h("div", { class: "btns" }, h("button", { class: "btn", type: "button", text: "Chiffrer mes données", onclick: encSetupSheet })));
  return wrap;
}
function encSetupSheet() {
  const ok = h("input", { type: "checkbox" });
  const status = h("p", { class: "small", "aria-live": "polite" });
  const go2 = h("button", { class: "btn primary", type: "button", text: "Activer avec Face ID", disabled: true });
  ok.addEventListener("change", () => { go2.disabled = !ok.checked; });
  go2.addEventListener("click", async () => {
    if (!(await faceIdAvailable())) { status.textContent = "▼ Face ID n'est pas disponible ici. Le chiffrement demande Face ID."; status.className = "small loss"; return; }
    go2.disabled = true; status.textContent = "Face ID va te le demander deux fois."; status.className = "small";
    try {
      await enableEncryption((code) => recCodeSheet(code));
    } catch (e) {
      go2.disabled = false;
      status.textContent = e.code === "noprf" ? "▼ Ce téléphone ou ce navigateur ne permet pas de chiffrer avec Face ID (il faut iOS 18 ou plus récent). Rien n'a été changé."
        : "▼ Chiffrement non activé (annulé ou refusé). Rien n'a été changé.";
      status.className = "small loss";
    }
  });
  openSheet(h("div", { class: "enc-setup" },
    h("h2", { id: "sheet-title", text: "Chiffrer mes données" }),
    h("ol", { class: "steps" },
      h("li", null, "Fais d'abord une sauvegarde dans iCloud. ", h("button", { class: "link", type: "button", text: "Sauvegarder maintenant", onclick: exportData })),
      h("li", { text: "Active avec Face ID : la clé de tes données est rangée dans le trousseau de ton iPhone." }),
      h("li", { text: "Note la clé de secours qui s'affiche, sur papier. Elle sert si Face ID ne marche plus." })),
    h("label", { class: "check" }, ok, h("span", { text: "J'ai une sauvegarde récente dans iCloud" })),
    status,
    h("div", { class: "btns" }, go2, h("button", { class: "btn", type: "button", text: "Annuler", onclick: closeSheet })),
    tip("danger", "À savoir", "Si tu perds à la fois Face ID (téléphone changé sans trousseau iCloud) et ta clé de secours, les données de ce téléphone sont perdues : il faudra restaurer ta sauvegarde iCloud. Ta sauvegarde iCloud, elle, n'est pas chiffrée par l'appli.")));
}
function recCodeSheet(code) {
  const ok = h("input", { type: "checkbox" });
  const close = h("button", { class: "btn primary", type: "button", text: "Terminé", disabled: true, onclick: () => { closeSheet(); render("fade"); toast("Données chiffrées"); } });
  ok.addEventListener("change", () => { close.disabled = !ok.checked; });
  openSheet(h("div", { class: "enc-setup" },
    h("h2", { id: "sheet-title", text: "Ta clé de secours" }),
    h("p", { text: "Recopie-la sur papier et range-la. Elle ne sera plus jamais affichée." }),
    h("p", { class: "rec-code num", text: code }),
    h("label", { class: "check" }, ok, h("span", { text: "Je l'ai notée sur papier" })),
    h("div", { class: "btns" }, close)));
}


// ---------- 5.6 : notes riches, façon Notes de l'iPhone ----------
// Une note = des blocs (titre, en-tête, texte, listes) faits de morceaux de texte avec leur style.
// Jamais de HTML enregistré : le texte est relu style par style et redessiné avec des éléments créés un à un.
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const rgbParse = (s0) => { const m = String(s0 || "").match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/); return m ? { c: [+m[1], +m[2], +m[3]], a: m[4] === undefined ? 1 : +m[4] } : null; };
const nearKey = (rgb, table) => { for (const [k, hex] of Object.entries(table)) { const c = rgbOf(hex); if (Math.abs(c[0] - rgb[0]) + Math.abs(c[1] - rgb[1]) + Math.abs(c[2] - rgb[2]) < 24) return k; } return ""; };
function cleanRich(r) {
  if (!Array.isArray(r)) return null;
  const out = [];
  let budget = 20000;
  for (const b of r.slice(0, 2000)) {
    if (!b || !BLOCKS.includes(b.t) || !Array.isArray(b.r)) continue;
    const runs = [];
    for (const x of b.r.slice(0, 300)) {
      if (!x || typeof x.x !== "string" || budget <= 0) continue;
      const txt = x.x.slice(0, Math.min(5000, budget)); budget -= txt.length;
      const run = { x: txt };
      for (const k of ["b", "i", "u", "s"]) if (x[k] === true) run[k] = true;
      if (NOTE_COLS[x.col]) run.col = x.col;
      if (NOTE_HLS[x.hl]) run.hl = x.hl;
      if (NOTE_FONTS.some(([k]) => k === x.f) && x.f !== "sys") run.f = x.f;
      runs.push(run);
    }
    out.push({ t: b.t, r: runs });
  }
  return out.length ? out : null;
}
function richText(rich) { return rich.map((b) => b.r.map((x) => x.x).join("")).join("\n"); }
// Note en texte simple (anciennes notes) : la première ligne devient le titre.
function richFromBody(body) {
  const lines = String(body || "").split("\n");
  let titled = false;
  return lines.map((l) => { const t0 = !titled && l.trim() ? "title" : "p"; if (t0 === "title") titled = true; return { t: t0, r: l ? [{ x: l }] : [] }; });
}
function richEls(rich) {
  const out = [];
  let list = null;
  for (const b of rich) {
    const runs = b.r.map((x) => {
      const cls = [x.b && "m-b", x.i && "m-i", x.u && "m-u", x.s && "m-s", x.col && "c-" + x.col, x.hl && "h-" + x.hl, x.f && "f-" + x.f].filter(Boolean).join(" ");
      return cls ? h("span", { class: cls, text: x.x }) : document.createTextNode(x.x);
    });
    if (!runs.length) runs.push(h("br"));
    if (b.t === "li" || b.t === "ol") {
      const tag = b.t === "li" ? "ul" : "ol";
      if (!list || list.tagName.toLowerCase() !== tag) { list = h(tag); out.push(list); }
      list.append(h("li", null, runs));
      continue;
    }
    list = null;
    out.push(h(b.t === "title" ? "h1" : b.t === "h" ? "h2" : "p", null, runs));
  }
  return out;
}
// Relit l'éditeur : chaque morceau de texte garde son style tel qu'il est affiché.
function richRead(ed) {
  const blocks = [];
  const blockOf = (el) => { for (let n = el; n && n !== ed; n = n.parentElement) { const tg = n.tagName; if (/^(H1|H2|H3|P|DIV|LI)$/.test(tg)) return n; } return null; };
  const typeOf = (bl) => { if (!bl) return "p"; const tg = bl.tagName; if (tg === "H1") return "title"; if (tg === "H2" || tg === "H3") return "h"; if (tg === "LI") return bl.parentElement && bl.parentElement.tagName === "OL" ? "ol" : "li"; return "p"; };
  let cur = null, curEl = undefined;
  const start = (bl) => { cur = { t: typeOf(bl), r: [] }; curEl = bl; blocks.push(cur); };
  const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === 1) {
      if (n.tagName === "BR") { const bl = blockOf(n); if (!cur || bl !== curEl) start(bl); else if (n.nextSibling) start(bl); }
      continue;
    }
    const bl = blockOf(n.parentElement);
    if (!cur || bl !== curEl) start(bl);
    const txt = n.nodeValue.replace(/​/g, "");
    if (!txt) continue;
    const el = n.parentElement, cs = getComputedStyle(el);
    const run = { x: txt };
    if (cur.t !== "title" && cur.t !== "h" && (parseInt(cs.fontWeight, 10) >= 600)) run.b = true;
    if (cs.fontStyle === "italic") run.i = true;
    let hl = "";
    for (let a = el; a && a !== ed; a = a.parentElement) {
      const ca = a === el ? cs : getComputedStyle(a), dl = ca.textDecorationLine || ca.textDecoration || "";
      if (/underline/.test(dl)) run.u = true;
      if (/line-through/.test(dl)) run.s = true;
      if (!hl) { const bg = rgbParse(ca.backgroundColor); if (bg && bg.a > 0.1) hl = nearKey(bg.c, NOTE_HLS); }
    }
    if (hl) run.hl = hl;
    const col = rgbParse(cs.color); if (col) { const k = nearKey(col.c, NOTE_COLS); if (k) run.col = k; }
    const ff = cs.fontFamily.toLowerCase();
    if (/georgia|new york|serif/.test(ff) && !/sans-serif/.test(ff)) run.f = "serif";
    else if (/menlo|courier|mono/.test(ff)) run.f = "mono";
    else if (/rounded/.test(ff)) run.f = "round";
    const prev = cur.r[cur.r.length - 1];
    const same = prev && ["b", "i", "u", "s", "col", "hl", "f"].every((k) => prev[k] === run[k]);
    if (same) prev.x += txt; else cur.r.push(run);
  }
  return cleanRich(blocks) || [{ t: "p", r: [] }];
}
// Rendu en lecture (liste des notes) : un extrait stylé du début de la note.
function noteSheet(n, presetSec) {
  let note = n;
  const tint = n && NOTE_TINTS[n.tint] ? n.tint : "white";
  const ed = h("div", { class: "rich-ed", contenteditable: "true", role: "textbox", "aria-multiline": "true", "aria-label": "Texte de la note", spellcheck: "true", "data-placeholder": "Titre" });
  ed.append(...richEls(n ? (n.rich || richFromBody(n.body)) : [{ t: "title", r: [] }]));
  try { document.execCommand("styleWithCSS", false, true); document.execCommand("defaultParagraphSeparator", false, "p"); } catch (e) {}
  const sel = h("select", { class: "note-sel", "aria-label": "Activité de la note" },
    h("option", { value: "", text: "Note générale" }), liveSecs().map((x) => h("option", { value: x.id, text: x.name })));
  sel.value = n ? n.sectionId : presetSec || "";
  const dt = n ? new Date(n.updated) : new Date();
  const when = h("p", { class: "note-when", text: capFirst(longDay(isoOf(dt))) + " à " + pad(dt.getHours()) + ":" + pad(dt.getMinutes()) });
  const status = h("span", { class: "note-status", "aria-live": "polite" });
  let timer = null, changed = false, curTint = tint;
  const commit = () => {
    const rich = richRead(ed), body = richText(rich).replace(/\s+$/, "");
    if (!note && !body.trim()) return;
    const now = new Date().toISOString();
    if (!note) { note = { id: uid(), sectionId: "", body: "", created: now, updated: now, pinned: false }; data.notesList.push(note); }
    note.body = body.slice(0, 20000); note.rich = rich; note.tint = curTint === "white" ? undefined : curTint;
    note.sectionId = sectionById(sel.value) ? sel.value : ""; note.updated = now;
    changed = true;
    status.textContent = save() ? "Enregistré" : "Impossible d'enregistrer";
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(commit, 400); ed.classList.toggle("is-empty", !ed.textContent.trim()); };
  ed.addEventListener("input", later);
  ed.classList.toggle("is-empty", !ed.textContent.trim());
  sel.addEventListener("change", () => { if (note || ed.textContent.trim()) commit(); });
  // Barre d'outils : garde la sélection dans le texte (pas de perte de focus en touchant un bouton).
  const keep = (b) => { b.addEventListener("pointerdown", (e) => e.preventDefault()); b.addEventListener("mousedown", (e) => e.preventDefault()); return b; };
  const exec = (cmd, val) => { ed.focus(); try { document.execCommand(cmd, false, val); } catch (e) {} later(); syncBar(); };
  const panel = h("div", { class: "rt-panel", hidden: true });
  let panelKind = "";
  const openPanel = (kind) => {
    if (panelKind === kind) { panel.hidden = true; panelKind = ""; return; }
    panelKind = kind; panel.hidden = false;
    const pbtn = (label, fn, cls) => keep(h("button", { type: "button", class: "rt-p " + (cls || ""), onclick: fn }, label));
    if (kind === "style") panel.replaceChildren(
      pbtn(h("span", { class: "rt-ex-t", text: "Titre" }), () => exec("formatBlock", "<h1>")),
      pbtn(h("span", { class: "rt-ex-h", text: "En-tête" }), () => exec("formatBlock", "<h2>")),
      pbtn(h("span", { text: "Corps" }), () => exec("formatBlock", "<p>")),
      pbtn(h("span", { text: "• Liste" }), () => exec("insertUnorderedList")),
      pbtn(h("span", { text: "1. Liste" }), () => exec("insertOrderedList")));
    if (kind === "color") panel.replaceChildren(
      pbtn(h("span", { class: "rt-dot rt-ink" }), () => exec("foreColor", "#111111"), "rt-c"),
      ...Object.entries(NOTE_COLS).map(([k, v]) => pbtn(h("span", { class: "rt-dot c-" + k }), () => exec("foreColor", v), "rt-c")));
    if (kind === "hl") panel.replaceChildren(
      pbtn(h("span", { class: "rt-dot rt-none", text: "∅" }), () => exec("hiliteColor", "transparent"), "rt-c"),
      ...Object.entries(NOTE_HLS).map(([k, v]) => pbtn(h("span", { class: "rt-dot h-" + k }), () => exec("hiliteColor", v), "rt-c")));
    if (kind === "font") panel.replaceChildren(...NOTE_FONTS.map(([k, l]) => pbtn(h("span", { class: "f-" + k, text: l }), () => exec("fontName", { sys: "-apple-system, system-ui, sans-serif", serif: "Georgia, 'New York', serif", round: "ui-rounded, 'SF Pro Rounded', system-ui", mono: "Menlo, ui-monospace, monospace" }[k]))));
    if (kind === "tint") panel.replaceChildren(...Object.entries(NOTE_TINTS).map(([k]) => pbtn(h("span", { class: "rt-dot tint-" + k + (k === curTint ? " on" : "") }), () => { curTint = k; paper.className = "note-paper tint-" + k; commit(); openPanel("tint"); openPanel("tint"); }, "rt-c")));
  };
  const tbtn = (label, title0, fn, cls) => keep(h("button", { type: "button", class: "rt-b " + (cls || ""), "aria-label": title0, onclick: fn }, label));
  const bB = tbtn(h("strong", { text: "B" }), "Gras", () => exec("bold"));
  const bI = tbtn(h("em", { text: "I" }), "Italique", () => exec("italic"));
  const bU = tbtn(h("span", { class: "m-u", text: "U" }), "Souligné", () => exec("underline"));
  const bS = tbtn(h("span", { class: "m-s", text: "S" }), "Barré", () => exec("strikeThrough"));
  const syncBar = () => {
    const q = (c) => { try { return document.queryCommandState(c); } catch (e) { return false; } };
    bB.classList.toggle("on", q("bold")); bI.classList.toggle("on", q("italic")); bU.classList.toggle("on", q("underline")); bS.classList.toggle("on", q("strikeThrough"));
  };
  document.addEventListener("selectionchange", syncBar);
  const bar = h("div", { class: "rt-bar", role: "toolbar", "aria-label": "Mise en forme" },
    h("div", { class: "rt-row" },
      tbtn(h("span", { class: "rt-aa", text: "Aa" }), "Styles de texte", () => openPanel("style")),
      bB, bI, bU, bS,
      tbtn(h("span", { class: "rt-hl-ic", text: "H" }), "Surligner", () => openPanel("hl")),
      tbtn(h("span", { class: "rt-col-ic" }), "Couleur du texte", () => openPanel("color")),
      tbtn(h("span", { class: "rt-f-ic", text: "F" }), "Police", () => openPanel("font")),
      tbtn(h("span", { class: "rt-tint-ic" }), "Couleur du papier", () => openPanel("tint"))),
    panel);
  // La barre reste collée au-dessus du clavier de l'iPhone.
  const vv = window.visualViewport;
  const place = () => { if (!vv) return; const off = Math.max(0, window.innerHeight - vv.height - vv.offsetTop); bar.style.transform = off > 40 ? `translate3d(0,${-off}px,0)` : ""; bar.classList.toggle("kb", off > 40); };
  if (vv) { vv.addEventListener("resize", place); vv.addEventListener("scroll", place); }
  const del = h("button", { type: "button", class: "round note-del", "aria-label": "Supprimer la note", onclick: async () => {
    if (!note) { closeSheet(); return; }
    if (!(await ask({ title: "Supprimer cette note ?", text: "Elle restera 30 jours dans la corbeille." }))) return;
    const entry = trashPut("note", note, noteTitle(note));
    data.notesList = data.notesList.filter((x) => x !== note);
    note = null; changed = false;
    closeSheet(); trashed(entry, "Note supprimée");
  } }, trashIcon(18));
  const share = h("button", { type: "button", class: "round", "aria-label": "Partager la note", onclick: async () => {
    commit(); if (!note) return;
    try { if (navigator.share) { lockHold(); await navigator.share({ text: note.body }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(note.body); toast("Note copiée"); } catch (e) {}
  } }, shareIcon());
  const paper = h("div", { class: "note-paper tint-" + tint }, when, ed);
  sheet.addEventListener("close", () => {
    clearTimeout(timer);
    document.removeEventListener("selectionchange", syncBar);
    if (vv) { vv.removeEventListener("resize", place); vv.removeEventListener("scroll", place); }
    if (ed.textContent.trim() || note) commit();
    if (note && !note.body.trim()) { data.notesList = data.notesList.filter((x) => x !== note); save(); }
    if (changed) render(null);
  }, { once: true });
  openSheet(h("div", { class: "note-ed" },
    h("div", { class: "note-bar" }, h("button", { type: "button", class: "link note-back", onclick: closeSheet }, "‹ Notes"), sel, status, share, del),
    paper, bar), "note-sheet full-sheet");
  setTimeout(() => {
    ed.focus();
    const r = document.createRange(); r.selectNodeContents(ed); r.collapse(false);
    const s1 = window.getSelection(); s1.removeAllRanges(); s1.addRange(r);
  }, 120);
}
function shareIcon() {
  return s("svg", { viewBox: "0 0 20 20", width: "18", height: "18", "aria-hidden": "true" },
    s("path", { d: "M10 2.5v10M6.5 6L10 2.5 13.5 6M5 9H4v8.5h12V9h-1", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round", "stroke-linejoin": "round" }));
}
// Épinglées : rangées en pile comme les notifications ; un toucher les étale, la poignée les regroupe.
let pinStackOpen = false;
function pinnedStack(list, showSec) {
  if (list.length < 2) return h("div", { class: "notes-list" }, list.map((n) => noteRow(n, showSec)));
  const wrap = h("div", { class: "pin-stack" + (pinStackOpen ? " open" : "") });
  const toggle = () => { pinStackOpen = !pinStackOpen; wrap.classList.toggle("open", pinStackOpen); head.querySelector("button").textContent = pinStackOpen ? "Regrouper" : "Tout voir"; };
  const head = h("div", { class: "pin-head" }, h("span", { class: "pin-grab", "aria-hidden": "true" }), h("span", { class: "pin-count", text: `${list.length} épinglées` }),
    h("button", { type: "button", class: "link small", text: pinStackOpen ? "Regrouper" : "Tout voir", onclick: toggle }));
  head.querySelector(".pin-grab").addEventListener("click", toggle);
  const cards = list.map((n, i) => {
    const row = noteRow(n, showSec);
    const card = h("div", { class: "pin-card" }, row);
    card.style.setProperty("--i", String(Math.min(i, 3)));
    // Pile fermée : toucher la pile l'ouvre au lieu d'ouvrir la note.
    card.addEventListener("click", (e) => { if (!pinStackOpen) { e.stopPropagation(); e.preventDefault(); toggle(); } }, true);
    return card;
  });
  wrap.append(head, h("div", { class: "pin-cards" }, cards));
  return wrap;
}

// ---------- 5.6 : fiche d'un jour en grand (calendrier et agenda) ----------
// Toucher deux fois un jour : tout ce qui s'y passe, rangé par motif (ce qui est fait, attendu, prévu, rendez-vous).
let lastTap = { key: "", t: 0 };
function doubleTap(key) { const now = Date.now(), hit = lastTap.key === key && now - lastTap.t < 380; lastTap = hit ? { key: "", t: 0 } : { key, t: now }; return hit; }
function daySheet(iso, secId, agendaFirst) {
  const today = todayISO(), d = dateOf(iso);
  const inScope = (sid) => !secId || sid === secId;
  const ops = data.ops.filter((o) => o.date === iso && inScope(o.sectionId)).sort((a, b) => b.cents - a.cents);
  const pend = data.pending.filter((p) => p.expected === iso && inScope(p.sectionId));
  const recs = iso >= today ? recurringBetween(iso, iso, secId || null).map((x) => x.r) : [];
  const evs = secId ? [] : data.events.filter((e) => e.date === iso).sort(evSort);
  const t = totals(ops), net = pocketOf(ops);
  const planned = recs.reduce((a, r) => a + (r.type === "rev" ? r.cents : -r.cents), 0) + pend.reduce((a, p) => a + p.cents, 0);
  const rowOp = (o) => { const v = netOf(o), sec = sectionById(o.sectionId);
    return h("button", { type: "button", class: "row", onclick: () => opSheet(o) }, sec ? secDot(sec) : null,
      h("span", { class: "main" }, h("span", { class: "name", text: o.label || TYPE_LABEL[o.type] }), h("span", { class: "sub", text: [sec ? sec.name : "", o.cat ? DAILY_LABEL[o.cat] : "", payLabel(o.pay)].filter(Boolean).join(", ") })),
      h("span", { class: "amt num " + (o.type === "inv" ? "" : tone(v)), text: signed(v) })); };
  const group = (title, cls, items) => items.length ? h("section", { class: "dsh-group " + cls }, h("h3", { class: "dsh-h" }, h("span", { class: "dsh-dot", "aria-hidden": "true" }), title, h("span", { class: "dsh-n num", text: String(items.length) })), h("div", { class: "group" }, items)) : null;
  const gOps = group("Ce qui s'est passé", "g-done", ops.map(rowOp));
  const gPend = group("Paiements attendus", "g-wait", pend.map((p) => { const sec = sectionById(p.sectionId);
    return h("button", { type: "button", class: "row", onclick: () => pendingSheet(null) }, sec ? secDot(sec) : null,
      h("span", { class: "main" }, h("span", { class: "name", text: p.label || "Paiement" }), h("span", { class: "sub", text: (sec ? sec.name + ", " : "") + "en attente" })),
      h("span", { class: "amt num gain-soft", text: "+" + money(p.cents) })); }));
  const gRec = group("Prévu", "g-plan", recs.map((r) => { const sec = sectionById(r.sectionId);
    return h("button", { type: "button", class: "row", onclick: () => recurringSheet(r) }, sec ? secDot(sec) : null,
      h("span", { class: "main" }, h("span", { class: "name", text: recName(r) }), h("span", { class: "sub", text: freqText(r) })),
      h("span", { class: "amt num " + (r.type === "rev" ? "gain-soft" : "loss"), text: recSigned(r) })); }));
  const gEv = group("Rendez-vous", "g-ev", evs.map((e) => h("button", { type: "button", class: "row dsh-ev", onclick: () => eventSheet(e) },
    h("span", { class: "dsh-time num", text: e.start || "Journée" }),
    h("span", { class: "main" }, h("span", { class: "name", text: e.title }), e.place ? h("span", { class: "sub", text: e.place }) : null))));
  const empty = !ops.length && !pend.length && !recs.length && !evs.length;
  const pausedThatDay = (secId ? [sectionById(secId)] : liveSecs()).filter((x) => x && pausable(x) && pauseAt(x, iso));
  const addOp = () => { opSheet(null, secId || null); setTimeout(() => { const di = sheet.querySelector("input[type=date]"); if (di) di.value = iso; }, 30); };
  const content = h("div", { class: "dsh" },
    h("div", { class: "dsh-top" },
      h("p", { class: "dsh-dow", text: capFirst(DAYS[d.getDay()]) + (iso === today ? ", aujourd'hui" : "") }),
      h("h2", { id: "sheet-title", class: "dsh-date", text: d.getDate() + " " + MONTHS_LONG[d.getMonth()] + " " + d.getFullYear() })),
    ops.length || planned ? h("div", { class: "dsh-sum" },
      ops.length ? h("div", { class: "dsh-net" }, h("span", { class: "dsh-lab", text: "Net du jour" }), h("strong", { class: "num " + tone(net), text: arrowOf(net) + signed(net) })) : null,
      h("div", { class: "dsh-chips num" },
        t.rev ? h("span", { class: "dsh-chip in", text: "Entrées +" + money(t.rev) }) : null,
        t.dep + t.inv ? h("span", { class: "dsh-chip out", text: "Sorties −" + money(t.dep + t.inv) }) : null,
        planned ? h("span", { class: "dsh-chip plan", text: "Prévu " + signed(planned) }) : null)) : null,
    pausedThatDay.length ? h("div", { class: "dsh-pause" }, pauseIcon(14), h("span", { text: `${pausedThatDay.map((x) => x.name).join(", ")} en pause` })) : null,
    empty && !pausedThatDay.length ? h("div", { class: "dsh-empty" }, h("p", { text: "Rien ce jour-là." })) : null,
    agendaFirst ? gEv : null, gOps, gPend, gRec, agendaFirst ? null : gEv,
    h("div", { class: "btns dsh-btns" },
      h("button", { type: "button", class: "btn primary", text: "+ Opération ce jour", onclick: addOp }),
      secId ? null : h("button", { type: "button", class: "btn", text: "+ Rendez-vous", onclick: () => eventSheet(null, iso) })));
  openSheet(content, "day-sheet");
}

// ---------- 5.6 : « À venir », condensé et repliable ----------
let upcomingOpen = false;
function upcomingCard(days) {
  const today = todayISO(), end = isoOf(new Date(Date.now() + days * 86400000));
  const list = recurringBetween(today, end);
  if (!list.length) return null;
  const inSum = list.filter((x) => x.r.type === "rev").reduce((s0, x) => s0 + x.r.cents, 0), outSum = list.filter((x) => x.r.type !== "rev").reduce((s0, x) => s0 + x.r.cents, 0);
  // Regroupé par semaine : une ligne par semaine avec son total, le détail en dessous si on ouvre.
  const weeks = new Map();
  for (const x of list) {
    const dd = dateOf(x.date), mon = new Date(dd.getFullYear(), dd.getMonth(), dd.getDate() - ((dd.getDay() + 6) % 7)), k = isoOf(mon);
    if (!weeks.has(k)) weeks.set(k, []);
    weeks.get(k).push(x);
  }
  const thisMon = (() => { const n = new Date(); return isoOf(new Date(n.getFullYear(), n.getMonth(), n.getDate() - ((n.getDay() + 6) % 7))); })();
  const wName = (k) => { const diff = Math.round((dateOf(k) - dateOf(thisMon)) / 604800000); return diff === 0 ? "Cette semaine" : diff === 1 ? "Semaine prochaine" : "Semaine du " + weekName(dateOf(k)); };
  const maxW = Math.max(1, ...[...weeks.values()].map((xs) => xs.reduce((a, x) => a + x.r.cents, 0)));
  const body = h("div", { class: "up-weeks", hidden: !upcomingOpen });
  for (const [k, xs] of weeks) {
    const net = xs.reduce((a, x) => a + (x.r.type === "rev" ? x.r.cents : -x.r.cents), 0);
    body.append(h("div", { class: "up-week" },
      h("div", { class: "up-wh" }, h("strong", { text: wName(k) }), h("span", { class: "num " + tone(net), text: signed(net) })),
      h("div", { class: "group flat" }, xs.map(({ r, date }) => { const sec = sectionById(r.sectionId);
        return h("button", { type: "button", class: "row up-row", onclick: () => recurringSheet(r) }, sec ? secDot(sec) : null,
          h("span", { class: "main" }, h("span", { class: "name", text: recName(r) }), h("span", { class: "sub", text: capFirst(niceDate(date)) })),
          h("span", { class: "amt num " + (r.type === "rev" ? "gain-soft" : "loss"), text: recSigned(r) })); }))));
  }
  const bars = h("div", { class: "up-bars", "aria-hidden": "true" }, [...weeks.entries()].map(([k, xs]) => {
    const outW = xs.filter((x) => x.r.type !== "rev").reduce((a, x) => a + x.r.cents, 0), inW = xs.filter((x) => x.r.type === "rev").reduce((a, x) => a + x.r.cents, 0);
    const col = h("span", { class: "up-bar" }), o = h("span", { class: "ub-out" }), i0 = h("span", { class: "ub-in" });
    o.style.height = Math.max(outW ? 8 : 0, Math.round((outW / maxW) * 100)) + "%"; i0.style.height = Math.max(inW ? 8 : 0, Math.round((inW / maxW) * 100)) + "%";
    col.append(i0, o);
    return h("span", { class: "up-col" }, col, h("span", { class: "up-lab", text: wName(k).replace("Semaine du ", "").replace("Cette semaine", "Cette sem.").replace("Semaine prochaine", "Sem. pro") }));
  }));
  const toggle = h("button", { type: "button", class: "up-toggle", "aria-expanded": String(upcomingOpen) },
    h("span", { text: `${list.length} échéance${list.length > 1 ? "s" : ""}` }), chevIcon());
  const card = h("section", { class: "card upcoming" + (upcomingOpen ? " open" : "") },
    h("div", { class: "card-head" }, h("h2", { text: `À venir sur ${days} jours` })),
    h("div", { class: "up-sum num" },
      inSum ? h("span", { class: "gain-soft", text: "+" + money(inSum) }) : null,
      outSum ? h("span", { class: "loss", text: "−" + money(outSum) }) : null),
    bars, toggle, body);
  toggle.addEventListener("click", () => { upcomingOpen = !upcomingOpen; body.hidden = !upcomingOpen; toggle.setAttribute("aria-expanded", String(upcomingOpen)); card.classList.toggle("open", upcomingOpen); });
  return card;
}

// ---------- 5.6 : assistant gratuit (Google Gemini) ou Claude ----------
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta";
const GEMINI_PREF = ["gemini-3.5-flash", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3-flash-preview", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash"];
async function geminiModels(key) {
  const res = await fetch(GEMINI_URL + "/models?pageSize=200", { headers: { "x-goog-api-key": key }, referrerPolicy: "no-referrer" });
  let j = null; try { j = await res.json(); } catch (e) {}
  if (!res.ok) throw new Error(res.status === 400 || res.status === 403 ? "Clé refusée par Google. Vérifie-la sur aistudio.google.com." : "Google ne répond pas. Réessaie.");
  const ok = ((j && j.models) || []).filter((m) => (m.supportedGenerationMethods || []).includes("generateContent")).map((m) => String(m.name).replace(/^models\//, ""));
  const pick = GEMINI_PREF.filter((m) => ok.includes(m));
  const extra = ok.filter((m) => /flash/.test(m) && !/image|tts|live|audio|embedding|robotics/.test(m) && !pick.includes(m));
  return pick.concat(extra);
}
async function geminiAsk(messages, ctx, c) {
  const body = JSON.stringify({ systemInstruction: { parts: [{ text: AI_RULES + "\n\n" + ctx }] },
    contents: messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
    generationConfig: { maxOutputTokens: 2048, temperature: 0.4 } });
  const models = [c.model].concat((c.fallbacks || []).filter((m) => m !== c.model));
  let lastErr = null;
  for (const model of models.slice(0, 3)) {
    let res;
    try { res = await fetch(`${GEMINI_URL}/models/${encodeURIComponent(model)}:generateContent`, { method: "POST", referrerPolicy: "no-referrer", headers: { "content-type": "application/json", "x-goog-api-key": c.key }, body }); }
    catch (e) { throw new Error("Pas de connexion internet, ou Google est injoignable."); }
    let j = null; try { j = await res.json(); } catch (e) {}
    if (res.ok) {
      const parts = (j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
      const txt = parts.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join("").trim();
      if (txt) return txt;
      lastErr = new Error("Réponse vide. Reformule ta question.");
      continue;
    }
    const m = (j && j.error && j.error.message) || "";
    if (res.status === 400 && /API key/i.test(m)) throw new Error("Clé refusée par Google. Vérifie-la dans Réglages, Assistant IA.");
    if (res.status === 403) throw new Error("Google refuse l'accès avec cette clé (pays ou compte non autorisé).");
    lastErr = new Error(res.status === 429 ? "Limite gratuite atteinte pour le moment. Réessaie dans une minute (ou demain si c'est la limite du jour)." : res.status >= 500 ? "Google est surchargé. Réessaie dans un instant." : "Demande refusée par Google" + (m ? " : " + m.slice(0, 120) : "."));
    if (res.status !== 429 && res.status !== 404 && res.status < 500) break;
  }
  throw lastErr || new Error("Pas de réponse.");
}

// ---------- 5.7 : mettre une activité en pause ----------
// Une pause = des jours où tu ne peux pas travailler (vacances, voiture au garage). Ces jours-là ne comptent
// ni comme une perte ni comme un jour sans revenu : ils sont neutres dans les moyennes, les conseils et la prévision.
function cleanPauses(a) {
  if (!Array.isArray(a)) return [];
  const ok = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
  return a.filter((p) => p && ok(p.from) && ok(p.to) && p.from <= p.to).map((p) => ({ from: p.from, to: p.to }))
    .sort((x, y) => (x.from < y.from ? -1 : 1)).slice(-80);
}
function addDaysISO(iso, n) { const d = dateOf(iso); d.setDate(d.getDate() + n); return isoOf(d); }
function pauseAt(sec, iso) {
  const ps = sec && sec.pauses;
  if (!ps || !ps.length) return null;
  for (const p of ps) if (iso >= p.from && iso <= p.to) return p;
  return null;
}
function nextPause(sec) { const t = todayISO(); return ((sec && sec.pauses) || []).find((p) => p.from > t) || null; }
const pausable = (sec) => !!sec && sec.kind !== "perso";
function pauseSecs(list) { return (list || liveSecs()).filter(pausable); }
// Jour de repos : toutes les activités qui rapportent (ou celles demandées) sont en pause ce jour-là.
function restDay(iso, list) { const ps = pauseSecs(list); return ps.length > 0 && ps.every((x) => !!pauseAt(x, iso)); }
function restRange(from, to, list) {
  const ps = pauseSecs(list);
  if (!ps.length || !ps.every((x) => x.pauses && x.pauses.length)) return false;
  let iso = from, n = 0;
  while (iso <= to) { if (n++ > 40 || !restDay(iso, ps)) return false; iso = addDaysISO(iso, 1); }
  return true;
}
function restDaysIn(from, to, list) {
  const ps = pauseSecs(list);
  if (!ps.length || !ps.every((x) => x.pauses && x.pauses.length)) return 0;
  let iso = from, n = 0, k = 0;
  while (iso <= to && k++ < 400) { if (restDay(iso, ps)) n++; iso = addDaysISO(iso, 1); }
  return n;
}
function pausedDaysOf(sec, from, to) {
  let n = 0;
  for (const p of (sec && sec.pauses) || []) { const a = p.from > from ? p.from : from, b = p.to < to ? p.to : to; if (a <= b) n += Math.round((dateOf(b) - dateOf(a)) / 86400000) + 1; }
  return n;
}
const pauseLabel = (p) => (p.from === p.to ? `le ${niceDate(p.from)}` : `du ${niceDate(p.from)} au ${niceDate(p.to)}`);
function pauseState(sec) {
  if (!pausable(sec)) return null;
  const p = pauseAt(sec, todayISO());
  if (p) return { now: true, p, text: p.to === todayISO() ? "En pause aujourd'hui" : `En pause jusqu'au ${niceDate(p.to)}` };
  const n = nextPause(sec);
  return n ? { now: false, p: n, text: `Pause prévue ${pauseLabel(n)}` } : null;
}
function pauseIcon(size) {
  return s("svg", { viewBox: "0 0 20 20", width: String(size || 16), height: String(size || 16), "aria-hidden": "true", class: "pause-ic" },
    s("rect", { x: "5", y: "4", width: "3.2", height: "12", rx: "1.2", fill: "currentColor" }), s("rect", { x: "11.8", y: "4", width: "3.2", height: "12", rx: "1.2", fill: "currentColor" }));
}
function pauseTag(sec) { const st = pauseState(sec); return st && st.now ? h("span", { class: "pause-tag" }, pauseIcon(12), h("span", { text: "Pause" })) : null; }
function setPause(sec, from, to) {
  const before = JSON.stringify(sec.pauses || []);
  const list = (sec.pauses || []).concat([{ from, to }]).sort((x, y) => (x.from < y.from ? -1 : 1));
  const out = [];
  for (const p of list) { const last = out[out.length - 1]; if (last && p.from <= addDaysISO(last.to, 1)) { if (p.to > last.to) last.to = p.to; } else out.push({ ...p }); }
  sec.pauses = out;
  save(); render(null);
  toast(`${sec.name} en pause ${pauseLabel({ from, to })}`, false, { label: "Annuler", fn: () => { sec.pauses = JSON.parse(before); save(); render(null); } });
}
function endPause(sec) {
  const t = todayISO(), p = pauseAt(sec, t);
  if (!p) return;
  const before = JSON.stringify(sec.pauses);
  sec.pauses = sec.pauses.filter((x) => !(x.from >= t && x.from <= t && x.to >= t));
  for (const x of sec.pauses) if (x.from < t && x.to >= t) x.to = addDaysISO(t, -1);
  save(); render(null);
  toast(`${sec.name} reprend aujourd'hui`, false, { label: "Annuler", fn: () => { sec.pauses = JSON.parse(before); save(); render(null); } });
}
function pauseSheet(sec) {
  if (menu.open) menu.close();
  const t = todayISO(), cur = pauseAt(sec, t);
  const status = h("p", { class: "small", "aria-live": "polite" });
  const quick = (label, from, to) => h("button", { type: "button", class: "chip", text: label, onclick: () => { closeSheet(); setPause(sec, from, to); } });
  const from = h("input", { type: "date", value: t, "aria-label": "Début de la pause" }), to = h("input", { type: "date", value: addDaysISO(t, 6), "aria-label": "Fin de la pause" });
  const upcoming = (sec.pauses || []).filter((p) => p.to >= t);
  const form = formWith(status,
    h("div", { class: "ps-head" }, h("span", { class: "ps-ic" }, pauseIcon(22)), h("div", null, h("h2", { id: "sheet-title", text: "Mettre " + sec.name + " en pause" }),
      h("p", { class: "muted small", text: "Ces jours ne comptent ni comme une perte, ni comme un jour sans travail." }))),
    cur ? h("div", { class: "ps-now" }, h("strong", { text: pauseState(sec).text }),
      h("button", { type: "button", class: "btn primary", text: "Reprendre aujourd'hui", onclick: () => { closeSheet(); endPause(sec); } })) : null,
    h("div", { class: "chips ps-quick" },
      quick("Aujourd'hui", t, t), quick("Demain", addDaysISO(t, 1), addDaysISO(t, 1)), quick("3 jours", t, addDaysISO(t, 2)),
      quick("1 semaine", t, addDaysISO(t, 6)), quick("2 semaines", t, addDaysISO(t, 13))),
    h("div", { class: "two" }, h("label", { class: "field" }, h("span", { text: "Du" }), from), h("label", { class: "field" }, h("span", { text: "Au" }), to)),
    upcoming.length ? h("div", { class: "group ps-list" }, upcoming.map((p) => h("div", { class: "row ps-row" },
      h("span", { class: "main" }, h("span", { class: "name", text: capFirst(pauseLabel(p)) }), h("span", { class: "sub", text: `${pausedDaysOf(sec, p.from, p.to)} jour${p.from === p.to ? "" : "s"}` })),
      h("button", { type: "button", class: "link small danger-link", text: "Retirer", onclick: () => { sec.pauses = sec.pauses.filter((x) => x !== p); save(); closeSheet(); render(null); toast("Pause retirée"); } })))) : null,
    status,
    h("div", { class: "btns" }, h("button", { class: "btn primary", type: "submit", text: "Mettre en pause" }), h("button", { class: "btn", type: "button", text: "Fermer", onclick: closeSheet })));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!isDate(from.value) || !isDate(to.value)) { status.textContent = "Choisis les deux dates."; status.className = "small loss"; return; }
    if (to.value < from.value) { status.textContent = "La fin doit être après le début."; status.className = "small loss"; return; }
    closeSheet(); setPause(sec, from.value, to.value);
  });
  openSheet(form);
}
// Bandeau discret en haut du dashboard et de l'activité.
function pauseBanner(list) {
  const now = list.filter((x) => { const st = pauseState(x); return st && st.now; });
  if (!now.length) return null;
  return h("div", { class: "pause-banner", role: "status" }, pauseIcon(14),
    h("span", { text: now.length === 1 ? `${now[0].name} : ${pauseState(now[0]).text.toLowerCase()}` : `${now.map((x) => x.name).join(", ")} en pause` }),
    now.length === 1 ? h("button", { type: "button", class: "link small", text: "Reprendre", onclick: () => endPause(now[0]) }) : null);
}

// ---------- 5.7 : conseiller toujours disponible (Claude et Gemini, un seul fil) ----------
// L'appli garde la discussion. Si l'assistant principal est à court (limite, surcharge, crédit),
// l'autre prend le relais avec le même fil et les mêmes données. Les liens ouvrent toujours tes conversations.
const CHAT_KEY = "monAppli.chat";
const PROV_NAME = { claude: "Claude", gemini: "Gemini" };
function aiFor(p) { const c = aiCfg(); return c && c.accounts[p] ? { provider: p, ...c.accounts[p] } : null; }
async function aiRelay(messages, ctxOf) {
  const c = aiCfg();
  if (!c) throw Object.assign(new Error("Assistant non activé."), { code: "nokey" });
  const order = [c.primary].concat(Object.keys(c.accounts).filter((p) => p !== c.primary));
  let first = null;
  for (const p of order) {
    try { const text = await aiAsk(messages, ctxOf(p), aiFor(p)); return { text, by: p, relayed: p !== c.primary }; }
    catch (e) { if (!first) first = e; }
  }
  throw first || new Error("Pas de réponse.");
}
function chatSave() {
  const keep = aiChat.slice(-60).map((m) => ({ role: m.role, content: String(m.content).slice(0, 8000), by: m.by || "", done: !!(m.done || m.added || m.undone) }));
  return (async () => {
    try {
      if (!keep.length) { localStorage.removeItem(CHAT_KEY); return; }
      if (encOn() && !dek) return;
      localStorage.setItem(CHAT_KEY, JSON.stringify(encOn() ? await encJSON(keep) : keep));
    } catch (e) {}
  })();
}
async function chatLoad() {
  try {
    const o = JSON.parse(localStorage.getItem(CHAT_KEY) || "null");
    if (!o) return;
    const arr = o.iv && o.ct ? (dek ? await decJSON(o) : null) : o;
    if (Array.isArray(arr)) aiChat = arr.filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .map((m) => ({ role: m.role, content: m.content.slice(0, 8000), by: m.by === "claude" || m.by === "gemini" ? m.by : "", done: m.done === true })).slice(-60);
  } catch (e) {}
}
// Liens fixes vers tes conversations (Claude et Gemini). Seules ces deux adresses sont acceptées.
// (fonction autonome : clean() l'utilise dès le chargement)
function cleanLink(u, p) {
  // Jamais un lien de partage public (/share) : il exposerait la conversation à n'importe qui.
  const hosts = p === "claude" ? ["claude.ai"] : p === "gemini" ? ["gemini.google.com"] : [];
  if (typeof u !== "string" || u.length > 300) return "";
  try { const x = new URL(u.trim()); return x.protocol === "https:" && !x.username && !x.password && hosts.includes(x.hostname) && !/^\/share\b/.test(x.pathname) ? x.href : ""; } catch (e) { return ""; }
}
const LINK_HOME = { claude: "https://claude.ai/new", gemini: "https://gemini.google.com/app" };
// Le texte complet pour une conversation : consignes, résumé, analyse, dernière discussion et toutes les données.
function advisorText(p) {
  const withNotes = p !== "gemini" || (aiCfg() ? aiCfg().notes : false);
  const recent = aiChat.slice(-10).map((m) => `${m.role === "user" ? "Moi" : PROV_NAME[m.by] || "Assistant"} : ${m.content.slice(0, 600)}`).join("\n");
  return `Voici mes données « Mes comptes » à jour (${longDate(todayISO())}). Utilise-les pour me conseiller.
Si je te décris une opération, réponds avec un bloc #MESCOMPTES (format ci-dessous) : je le colle dans l'appli avec « Coller depuis Claude ».

${AI_RULES}

${recent ? "Notre dernière discussion dans l'appli :\n" + recent + "\n\n" : ""}${aiContext(withNotes)}`;
}
async function sendToAdvisor(p, msgEl) {
  const text = advisorText(p);
  const link = cleanLink((data.settings.links || {})[p], p) || LINK_HOME[p];
  const copy = navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject();
  lockHold(); window.open(link, "_blank", "noopener");
  copy.then(() => { if (msgEl) msgEl.textContent = `Données copiées. Dans ${PROV_NAME[p]}, colle-les (appui long, Coller) puis pose ta question.`; toast("Données copiées", false); },
    () => { if (msgEl) msgEl.textContent = "Le téléphone a refusé la copie. Utilise « Envoyer le fichier »."; });
}
async function shareAdvisorFile() {
  const file = new File([JSON.stringify(backupPayload(), null, 1)], backupName(), { type: "application/json" });
  await shareFile(file);
}
function linkSheet(p) {
  const cur = (data.settings.links || {})[p] || "";
  const inp = h("input", { type: "url", inputmode: "url", autocomplete: "off", spellcheck: "false", value: cur, placeholder: p === "claude" ? "https://claude.ai/chat/…" : "https://gemini.google.com/app/…", "aria-label": "Lien de la conversation" });
  const status = h("p", { class: "small", "aria-live": "polite" });
  const form = formWith(status,
    h("h2", { id: "sheet-title", text: "Ma conversation " + PROV_NAME[p] }),
    h("ol", { class: "steps" }, (p === "claude"
      ? ["Ouvre ta conversation « Conseiller » sur claude.ai dans Safari.", "Touche la barre d'adresse et copie l'adresse : elle commence par https://claude.ai/chat/ (ou /project/).", "Colle-la ici."]
      : ["Ouvre ta conversation sur gemini.google.com dans Safari.", "Touche la barre d'adresse et copie l'adresse : elle commence par https://gemini.google.com/app/.", "Colle-la ici."]).map((x) => h("li", { text: x }))),
    h("p", { class: "small loss", text: "N'utilise jamais le bouton « Partager » : il crée un lien public." }),
    h("label", { class: "field" }, h("span", { text: "Lien" }), inp), status,
    h("div", { class: "btns" }, h("button", { class: "btn primary", type: "submit", text: "Enregistrer" }),
      cur ? h("button", { class: "btn", type: "button", text: "Retirer", onclick: () => { data.settings.links = { ...(data.settings.links || {}), [p]: "" }; save(); closeSheet(); render(null); toast("Lien retiré"); } }) : null,
      h("button", { class: "btn", type: "button", text: "Annuler", onclick: closeSheet })));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = cleanLink(inp.value, p);
    if (!v) { status.textContent = /\/share/.test(inp.value) ? "C'est un lien de partage public : copie plutôt l'adresse de la conversation." : p === "claude" ? "L'adresse doit commencer par https://claude.ai/" : "L'adresse doit commencer par https://gemini.google.com/"; status.className = "small loss"; return; }
    data.settings.links = { ...(data.settings.links || {}), [p]: v }; save(); closeSheet(); render(null); toast("Conversation enregistrée");
  });
  openSheet(form);
}
// Le point d'entrée « Conseiller » : parler ici, ou ouvrir tes conversations Claude et Gemini.
function advisorHub() {
  const c = aiCfg(), msg = h("p", { class: "small muted", "aria-live": "polite" });
  const links = data.settings.links || {};
  const convo = (p) => h("div", { class: "adv-conv" },
    h("button", { type: "button", class: "adv-open adv-" + p, onclick: () => sendToAdvisor(p, msg) },
      h("span", { class: "adv-logo", "aria-hidden": "true", text: p === "claude" ? "C" : "G" }),
      h("span", { class: "adv-txt" }, h("strong", { text: PROV_NAME[p] }), h("span", { text: links[p] ? "Ma conversation" : "Nouvelle" }))),
    h("button", { type: "button", class: "adv-set", "aria-label": "Lien de ma conversation " + PROV_NAME[p], onclick: () => linkSheet(p) }, ic("gear", 18)));
  const status = c ? `${PROV_NAME[c.primary]}${Object.keys(c.accounts).length > 1 ? ", relais " + PROV_NAME[Object.keys(c.accounts).find((x) => x !== c.primary)] : ""}` : "Gratuit avec Gemini";
  return h("section", { class: "card adv-hub" },
    h("div", { class: "card-head" }, h("h2", { text: "Conseiller" }), h("span", { class: "muted small", text: status })),
    h("button", { type: "button", class: "adv-here", onclick: () => (c ? assistantSheet() : aiSetupSheet()) },
      h("span", { class: "adv-here-ic" }, chatIcon()), h("span", { class: "adv-txt" }, h("strong", { text: c ? "Parler ici" : "Activer l'assistant" }), h("span", { text: c ? "Il connaît tous tes chiffres" : "Gratuit, sans carte bancaire" }))),
    h("div", { class: "adv-convs" }, convo("claude"), convo("gemini")),
    msg,
    h("div", { class: "adv-more" },
      h("button", { type: "button", class: "link small", text: "Envoyer le fichier", onclick: shareAdvisorFile }),
      h("button", { type: "button", class: "link small", text: "Coller depuis Claude", onclick: () => claudeImport() }),
      tip("info", "", "Claude et Gemini reçoivent tes chiffres, ton analyse et ta dernière discussion : tu changes de l'un à l'autre sans rien perdre. Dans l'appli, si l'assistant principal est à court, l'autre répond à sa place.")));
}

// ---------- 5.7 : sauvegarde complète, lisible par Claude ----------
function backupName() { return "mes-comptes-" + todayISO() + ".json"; }
function backupPayload() {
  const adv = data.ops.length ? advice().map((x) => `[${LEVELS[x.level].label}] ${x.title} : ${x.text}`) : [];
  const hs = data.ops.length ? healthScore() : null;
  return { app: "monAppli", version: VERSION, exporteLe: new Date().toISOString(),
    pourClaude: {
      lisezMoi: "Sauvegarde complète de l'appli « Mes comptes » (iPhone). data contient tout : activités (sections, avec pauses), opérations (ops, montants en centimes, type rev = revenu, dep = dépense, inv = investi), paiements attendus (pending), récurrent, objectifs (goals), agenda (events), notes (notesList) et réglages. Net = revenus − dépenses − investi − URSSAF. Pour ajouter quelque chose, réponds avec un bloc #MESCOMPTES.",
      resume: summaryText().replace(/\nMa question : $/, ""),
      sante: hs ? `${hs.score}/100 (${hs.label})` : "",
      analyse: adv },
    data: { ...data, trash: [], lastExport: todayISO() } };
}

// ---------- 5.7 : protéger les données ----------
let storeState = "inconnu";
async function protectStorage() {
  try {
    if (!navigator.storage || !navigator.storage.persist) { storeState = "non géré"; return; }
    storeState = (await navigator.storage.persisted()) || (await navigator.storage.persist()) ? "protégé" : "standard";
  } catch (e) { storeState = "standard"; }
}
function safetyCard() {
  const age = data.lastExport ? daysSince(data.lastExport) : null;
  const ok = age !== null && age <= 7;
  return h("section", { class: "card safety" + (ok ? " ok" : "") },
    h("div", { class: "card-head" }, h("h2", { text: "Mes données à l'abri" }),
      tip("info", "", "Tes données vivent sur ce téléphone. iOS ne les efface pas tant que l'appli reste sur l'écran d'accueil, mais elles disparaissent si tu supprimes l'icône, et parfois si le téléphone est plein. La sauvegarde dans iCloud Drive est la seule protection totale : un geste par semaine suffit.")),
    h("div", { class: "safe-rows" },
      h("div", { class: "safe-row" }, h("span", { class: "safe-dot " + (ok ? "on" : "off") }), h("span", { text: "Sauvegarde iCloud" }), h("strong", { class: ok ? "gain" : "loss", text: age === null ? "Jamais" : age === 0 ? "Aujourd'hui" : `Il y a ${age} j` })),
      h("div", { class: "safe-row" }, h("span", { class: "safe-dot on" }), h("span", { text: "Copies sur le téléphone" }), h("strong", { text: "Automatiques" })),
      h("div", { class: "safe-row" }, h("span", { class: "safe-dot " + (storeState === "protégé" ? "on" : "mid") }), h("span", { text: "Stockage" }), h("strong", { text: storeState === "protégé" ? "Protégé" : "Écran d'accueil" }))),
    h("div", { class: "btns" },
      h("button", { class: "btn primary", type: "button", text: "Sauvegarder", onclick: exportData }),
      h("label", { class: "btn" }, "Restaurer", h("input", { type: "file", accept: "application/json,.json", hidden: true, onchange: importData }))));
}

// ---------- 5.7.3 : rappel obligatoire du mois « Sauvegarder mon app » ----------
// Tant que la sauvegarde du mois n'est pas faite, la fenêtre revient à chaque ouverture de l'appli.
const REMIND_KEY = "monAppli.remindShown";
function backupDue() { return data.ops.length > 0 && (!data.lastExport || data.lastExport.slice(0, 7) < todayISO().slice(0, 7)); }
function remindIfDue() {
  if (!backupDue() || sheet.open || menu.open || document.getElementById("lock")) return false;
  try { if (sessionStorage.getItem(REMIND_KEY)) return false; sessionStorage.setItem(REMIND_KEY, "1"); } catch (e) {}
  const n = data.lastExport ? daysSince(data.lastExport) : null;
  openSheet(h("div", { class: "remind" },
    h("span", { class: "remind-ic", "aria-hidden": "true" }, s("svg", { viewBox: "0 0 24 24", width: "30", height: "30" },
      s("path", { d: "M7 18.5h10.5a4 4 0 00.6-7.95A6 6 0 006.4 9.2 4.7 4.7 0 007 18.5z", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linejoin": "round" }),
      s("path", { d: "M12 15.5v-5M9.8 12.6L12 10.4l2.2 2.2", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round", "stroke-linejoin": "round" }))),
    h("h2", { id: "sheet-title", text: "Sauvegarder mon app" }),
    h("p", { class: "muted", text: n === null ? "Tes données ne sont encore que sur ce téléphone." : `Dernière sauvegarde il y a ${n} jours.` }),
    h("ol", { class: "steps" }, ["Touche « Sauvegarder maintenant ».", "Choisis « Enregistrer dans Fichiers ».", "Choisis iCloud Drive, puis Enregistrer."].map((x) => h("li", { text: x }))),
    h("div", { class: "btns" },
      h("button", { type: "button", class: "btn primary", text: "Sauvegarder maintenant", onclick: async () => { closeSheet(); await exportData(); if (!backupDue()) toast("Sauvegarde du mois faite"); } }),
      h("button", { type: "button", class: "btn", text: "Plus tard", onclick: () => { closeSheet(); toast("Je te le redemande à la prochaine ouverture"); } }))), "remind-sheet");
  return true;
}

// ---------- 5.7 : repartir à zéro (comme Ctrl+R) ----------
// Lancement à froid ou retour après 30 min : Dashboard, mois en cours, rien d'ouvert.
const KEEP_ROUTE = "monAppli.keepRoute";
let awayAt = 0;
function freshState() {
  gran = "month"; offset = 0; exState.cum = false;
  if (sheet.open) closeSheet();
  if (menu.open) menu.close();
  dropPeeks();
}
function freshStart() {
  freshState();
  window.scrollTo(0, 0);
  if (location.hash && location.hash !== "#/" && location.hash !== "#") { navDir = "fade"; location.replace("#/"); }
  else render("fade");
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") awayAt = Date.now();
  else if (awayAt && Date.now() - awayAt > 30 * 60000 && Date.now() > lockHoldUntil) { awayAt = 0; try { sessionStorage.removeItem(REMIND_KEY); } catch (e) {} freshState(); if (location.hash && location.hash !== "#/") location.replace("#/"); }
});
// Tirer vers le bas en haut de la page : tout se recalcule et l'appli vérifie sa mise à jour.
let swReg = null;
(function pullToRefresh() {
  const ind = h("div", { class: "ptr", "aria-hidden": "true" }, h("span", { class: "ptr-spin" }));
  document.body.append(ind);
  let p = null;
  const busy = () => sheet.open || menu.open || document.getElementById("lock") || document.querySelector("dialog.ask[open]") || document.body.classList.contains("gesturing");
  document.addEventListener("touchstart", (e) => {
    p = null;
    if (e.touches.length !== 1 || busy() || window.scrollY > 2) return;
    if (e.target.closest && e.target.closest("input, textarea, select, [contenteditable], .chart svg, .ex-plot, .nswipe, .reo-handle")) return;
    p = { y: e.touches[0].clientY, x: e.touches[0].clientX, d: 0, axis: null };
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!p) return;
    const t = e.touches[0], dy = t.clientY - p.y, dx = t.clientX - p.x;
    if (!p.axis) { if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return; p.axis = dy > 0 && Math.abs(dy) > Math.abs(dx) * 1.4 ? "y" : "no"; }
    if (p.axis !== "y" || window.scrollY > 2) { ind.classList.remove("show", "ready"); return; }
    p.d = dy;
    const k = Math.min(1, dy / 110);
    ind.classList.add("show"); ind.classList.toggle("ready", dy > 110);
    ind.style.setProperty("--k", k.toFixed(3));
  }, { passive: true });
  const end = () => {
    if (!p) return;
    const go0 = p.axis === "y" && p.d > 110; p = null;
    if (!go0) { ind.classList.remove("show", "ready"); return; }
    ind.classList.add("spin");
    setTimeout(() => {
      applyRecurring(); dropPeeks(); render("fade");
      ind.classList.remove("show", "ready", "spin");
      if (swReg) swReg.update().catch(() => {});
      toast("À jour");
    }, 450);
  };
  document.addEventListener("touchend", end, { passive: true });
  document.addEventListener("touchcancel", () => { p = null; ind.classList.remove("show", "ready"); }, { passive: true });
})();

// ---------- 5.7 : glisser une note, comme dans l'app Notes ----------
// Vers la droite : Épingler. Vers la gauche : Déplacer et Supprimer. Glisser jusqu'au bout : l'action se fait.
let openSwipe = null;
function closeOpenSwipe(except) { if (openSwipe && openSwipe !== except) { openSwipe.close(); openSwipe = null; } }
document.addEventListener("touchstart", (e) => { if (openSwipe && !(e.target.closest && e.target.closest(".nswipe.open"))) closeOpenSwipe(); }, { passive: true, capture: true });
function swipeRow(row, left, right) {
  const act = (a) => h("button", { type: "button", class: "ns-act " + a.cls, "aria-label": a.label, tabindex: "-1", onclick: (e) => { e.stopPropagation(); ctl.close(); a.fn(); } }, a.icon, h("span", { class: "ns-lab", text: a.short }));
  const L = h("div", { class: "ns-side ns-left" }, left.map(act)), R = h("div", { class: "ns-side ns-right" }, right.map(act));
  const box = h("div", { class: "nswipe" }, L, R, row);
  const AW = 74, nl = left.length * AW, nr = right.length * AW;
  let x = 0, st = null, moved = 0;
  const set = (v, anim) => {
    x = v;
    row.style.transition = anim ? "transform .42s cubic-bezier(.22,.9,.28,1)" : "none";
    row.style.transform = v ? `translate3d(${v}px,0,0)` : "";
    box.classList.toggle("show-l", v > 0); box.classList.toggle("show-r", v < 0);
    L.style.setProperty("--w", Math.max(0, v) + "px"); R.style.setProperty("--w", Math.max(0, -v) + "px");
  };
  const ctl = { close: () => { set(0, true); box.classList.remove("open"); } };
  row.addEventListener("touchstart", (e) => {
    st = null;
    if (e.touches.length !== 1 || e.touches[0].clientX <= EDGE || row.closest(".pin-stack:not(.open)")) return;
    st = { x: e.touches[0].clientX, y: e.touches[0].clientY, base: x, axis: null, W: box.clientWidth };
  }, { passive: true });
  row.addEventListener("touchmove", (e) => {
    if (!st) return;
    const t = e.touches[0], dx = t.clientX - st.x, dy = t.clientY - st.y;
    if (!st.axis) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; st.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y"; if (st.axis === "x") closeOpenSwipe(ctl); }
    if (st.axis !== "x") return;
    if (e.cancelable) e.preventDefault();
    let v = st.base + dx;
    if (v > 0 && !nl) v = 0; if (v < 0 && !nr) v = 0;
    const lim = st.W * 0.9; if (Math.abs(v) > lim) v = Math.sign(v) * lim;
    moved = Date.now();
    set(v, false);
    box.classList.toggle("full", Math.abs(v) > st.W * 0.55);
  }, { passive: false });
  const end = () => {
    if (!st || st.axis !== "x") { st = null; return; }
    const W = st.W; st = null;
    box.classList.remove("full");
    if (x > W * 0.55 && left.length) { set(0, true); box.classList.remove("open"); left[0].fn(); return; }
    if (x < -W * 0.55 && right.length) { set(0, true); box.classList.remove("open"); right[right.length - 1].fn(); return; }
    if (x > nl * 0.5) { set(nl, true); box.classList.add("open"); openSwipe = ctl; }
    else if (x < -nr * 0.5) { set(-nr, true); box.classList.add("open"); openSwipe = ctl; }
    else ctl.close();
  };
  row.addEventListener("touchend", end, { passive: true });
  row.addEventListener("touchcancel", end, { passive: true });
  row.addEventListener("click", (e) => { if (Date.now() - moved < 400 || box.classList.contains("open")) { e.preventDefault(); e.stopImmediatePropagation(); if (box.classList.contains("open") && Date.now() - moved >= 400) { ctl.close(); openSwipe = null; } } }, true);
  return box;
}
function folderIcon() {
  return s("svg", { viewBox: "0 0 20 20", width: "20", height: "20", "aria-hidden": "true" },
    s("path", { d: "M2.5 6.2a1.7 1.7 0 011.7-1.7h3.4l1.7 1.8h6.5a1.7 1.7 0 011.7 1.7v6.6a1.7 1.7 0 01-1.7 1.7H4.2a1.7 1.7 0 01-1.7-1.7z", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linejoin": "round" }));
}
function notePinToggle(n) { n.pinned = !n.pinned; n.updated = n.updated || new Date().toISOString(); save(); render(null); toast(n.pinned ? "Note épinglée" : "Note désépinglée"); }
function noteTrash(n) {
  const entry = trashPut("note", n, noteTitle(n));
  data.notesList = data.notesList.filter((x) => x !== n);
  trashed(entry, "Note supprimée");
}
function swipeNote(row, n) {
  const pin = s("svg", { viewBox: "0 0 20 20", width: "20", height: "20", "aria-hidden": "true" }, s("path", { d: "M7 3h6l-1 5 3 3H5l3-3zM10 11v6", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linejoin": "round", "stroke-linecap": "round" }));
  return swipeRow(row,
    [{ cls: "ns-pin", label: n.pinned ? "Désépingler" : "Épingler", short: n.pinned ? "Retirer" : "Épingler", icon: pin, fn: () => notePinToggle(n) }],
    [{ cls: "ns-move", label: "Déplacer", short: "Déplacer", icon: folderIcon(), fn: () => noteMoveSheet(n) },
     { cls: "ns-del", label: "Supprimer", short: "Supprimer", icon: trashIcon(20), fn: () => noteTrash(n) }]);
}

// ---------- Apparence : couleur de l'appli ----------
function applyTheme() {
  const a = ACCENTS[data.settings.accent] || ACCENTS.bleu, root = document.documentElement.style;
  root.setProperty("--accent", a[1]); root.setProperty("--accent-soft", a[2]);
}
function themeCard() {
  const cur = ACCENTS[data.settings.accent] ? data.settings.accent : "bleu";
  return h("section", { class: "card backup" }, h("div", { class: "card-head" }, h("h2", { text: "Apparence" })),

    h("div", { class: "accents", role: "radiogroup", "aria-label": "Couleur de l'appli" }, Object.entries(ACCENTS).map(([k, [label, hex]]) => {
      const dot = h("span", { class: "acc-dot" }); dot.style.background = hex;
      return h("button", { type: "button", class: "acc" + (k === cur ? " on" : ""), role: "radio", "aria-checked": String(k === cur), onclick: () => { data.settings.accent = k; save(); applyTheme(); render(null); toast("Couleur : " + label); } },
        dot, h("span", { text: label }));
    })));
}

// ---------- Sauvegarde ----------
function backupView() {
  return [...pageHeader("Réglages et sauvegarde"),
    safetyCard(),
    securityCard(),
    aiSettingsCard(),
    themeCard(),
    h("a", { class: "arch-btn trash-link", href: "#/corbeille" }, trashIcon(20), h("span", { text: "Corbeille" }), h("span", { class: "arch-count", text: String(data.trash.length) })),
    bankCard(),
    safetyCard(),
    copiesCard(),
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
      pausable(sec) && !sec.archived ? h("button", { class: "round pause-btn" + (pauseAt(sec, todayISO()) ? " on" : ""), type: "button", "aria-label": "Pause", onclick: () => pauseSheet(sec) }, pauseIcon(16)) : null,
      h("button", { class: "link", type: "button", text: "Modifier", onclick: () => sectionSheet(sec) })), sec),
    !sec.archived ? pauseBanner([sec]) : null,
    tab === "resume" && !sec.archived ? pager(sec.id) : null,
    sec.archived ? h("div", { class: "banner", role: "status" }, h("span", { text: "Activité archivée : elle n'apparaît plus dans tes listes." }),
      h("button", { class: "link", type: "button", text: "Relancer", onclick: () => reviveSection(sec) })) : null,
    pendingChip(sec.id),
    h("nav", { class: "tabs act-tabs", "aria-label": "Sections de l'activité" },
      ACT_TABS.map(([k, label]) => h("a", { href: actHref(sec, k), "aria-current": k === tab ? "page" : null, text: label, onclick: () => { navDir = "fade"; } }))),
  ];
  if (tab === "resume") {
    const [hero, tl] = heroBlock(all);
    view.push(periodControl(), hero, lineChart(all, null), tl);
    if (sec.kind !== "perso") view.push(repartitionBlock(all), verdictBlock(all));
  } else if (tab === "jours") view.push(calendarBlock(all, pendingList(sec.id), sec.id));
  else if (tab === "operations") view.push(periodControl(), ...opsList(all, sec.id, false));
  else view.push(...activityNotes(sec));
  view.push(fab(sec.id));
  return view;
}

// ---------- Appui long (comme sur les applis de l'iPhone) ----------
// Clic fantôme : sur iPhone, relâcher un appui long peut « cliquer » sur la fenêtre qui vient de s'ouvrir sous le doigt
// (elle se refermait aussitôt, ou un bouton s'activait). On ignore tout clic qui n'est pas précédé d'un vrai toucher.
let lastTouchEnd = 0, ghostArmed = 0;
window.addEventListener("touchstart", () => { ghostArmed = 0; }, { capture: true, passive: true });
window.addEventListener("touchend", () => { lastTouchEnd = performance.now(); }, { capture: true, passive: true });
function ghostArm() { ghostArmed = performance.now() + 900; }
window.addEventListener("click", (e) => {
  if (ghostArmed && performance.now() < ghostArmed) { e.preventDefault(); e.stopImmediatePropagation(); ghostArmed = 0; }
}, true);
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
    if (was) { if (e.cancelable) e.preventDefault(); block = Date.now(); fn(); ghostArm(); }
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
    pausable(sec) ? a(pauseAt(sec, todayISO()) ? "En pause : reprendre ou modifier" : "Mettre en pause", () => { menu.close(); pauseSheet(sec); }) : null,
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
    act("Modifier", () => sectionSheet(sec)),
    act("Voir les opérations", () => go(actHref(sec, "operations"), "left")),
    pausable(sec) ? act(pauseAt(sec, todayISO()) ? "En pause : reprendre ou modifier" : "Mettre en pause", () => pauseSheet(sec)) : null,
    act("Archiver (historique gardé)", () => archiveSection(sec)),
    act(sec.premium ? "Supprimer (activité protégée)" : "Supprimer l'activité", () => deleteSection(sec), "danger"),
    act("Annuler", () => {}, "cancel")));
}
async function deleteSection(sec) {
  const n = opsOf(sec.id).length;
  const what = `${n} opération${n > 1 ? "s" : ""}`;
  if (sec.premium) {
    if (!(await ask({ title: `Supprimer « ${sec.name} » ?`, text: "C'est une activité principale protégée." }))) return;
    if (!(await ask({ title: "Vraiment sûr ?", text: `L'activité et ses ${what} iront dans la corbeille (30 jours).`, ok: "Oui, supprimer" }))) return;
  } else if (!(await ask({ title: `Supprimer « ${sec.name} » ?`, text: `L'activité et ses ${what} restent 30 jours dans la corbeille.` }))) return;
  const entry = trashPut("section", sec, sec.name, { ops: data.ops.filter((x) => x.sectionId === sec.id), pending: data.pending.filter((x) => x.sectionId === sec.id),
    recurring: data.recurring.filter((x) => x.sectionId === sec.id), notes: data.notesList.filter((x) => x.sectionId === sec.id) });
  data.sections = data.sections.filter((x) => x.id !== sec.id);
  data.ops = data.ops.filter((x) => x.sectionId !== sec.id);
  data.pending = data.pending.filter((x) => x.sectionId !== sec.id);
  data.recurring = data.recurring.filter((x) => x.sectionId !== sec.id);
  data.notesList = data.notesList.filter((x) => x.sectionId !== sec.id);
  closeSheet(); if (menu.open) menu.close();
  const r = currentRoute();
  if (r.page === "act") { navDir = "right"; location.replace("#/activites"); }
  trashed(entry, "Activité supprimée");
}

// ---------- Ce que tu peux garder ----------
// Méthode « se payer en premier » : obligations (URSSAF) et frais d'abord, puis réinvestissement automatique
// selon le type d'activité, puis épargne, et le reste se dépense sans culpabilité.
// Réinvestir : seulement les activités que tu as choisies (Vinted oui, Uber non par exemple). La part, c'est l'appli qui la calcule.
const reinvestOnOf = (sec) => sec.kind !== "perso" && (typeof sec.reinvestOn === "boolean" ? sec.reinvestOn : sec.kind === "revente");
const reinvestPct = (sec) => (!reinvestOnOf(sec) ? 0 : sec.kind === "revente" ? data.settings.reinvestRevente : data.settings.reinvestService);
// Encaissé − sorties − réserve URSSAF = reste à toi ; puis réinvestissement, épargne et argent dépensable.
function repartitionBlock(scopeOps) {
  const ops = scopeOps.filter(inPeriod);
  const t = totals(ops);
  if (!t.rev && !t.dep && !t.inv) return null;
  const { urs, needs, left, reinv, reNames, ursNames, base, minSave, split, goalSum, saveAmt, spend } = gestionOf(ops);
  const line = (label, value, cls) => h("div", { class: cls || "" }, h("span", { text: label }), h("strong", { class: "num", text: value }));
  const rows = h("div", { class: "an-rows num" },
    line("Encaissé", money(t.rev)),
    needs ? line("Besoins obligatoires", "−" + money(needs)) : null,
    line(needs ? "Autres dépenses et investissements" : "Dépenses et investissements", (t.dep + t.inv - needs ? "−" : "") + money(t.dep + t.inv - needs)),
    urs ? line(`Réserve URSSAF (${ursNames.join(", ")})`, "−" + money(urs)) : null,
    h("div", { class: "an-total" }, h("span", { text: "Reste à toi" }), h("strong", { class: "num " + tone(left), text: arrowOf(left) + signed(left) })));
  const card = h("section", { class: "card rep" }, h("div", { class: "card-head" }, h("h2", { text: "Gestion" })), rows);
  if (left <= 0) {
    card.append(h("p", { class: "loss small", text: `▼ Rien à répartir ${periodText()}.` }));
    return card;
  }
  // L'épargne suit les objectifs, chacun dans sa couleur ; le reste de l'épargne est « libre ».
  const goalParts = split.map((x) => ["goal", x.g.name, x.cents, "Objectif", goalGrad(x.g.color)]);
  const free = Math.max(0, saveAmt - goalSum);
  const parts = [["reinv", "À réinvestir", reinv, reNames.join(", ")], ...goalParts, ["save", goalParts.length ? "Épargne libre" : "À épargner", free, goalParts.length ? "" : `${data.settings.savePct} % de ce qui reste`],
    ["spend", "Tu peux dépenser", spend, ""]].filter((x) => x[2] > 0);
  const paintSeg = (el, k, bg) => { if (k === "goal") el.style.background = bg; return el; };
  card.append(h("div", { class: "split", "aria-hidden": "true" }, parts.map(([k, , v, , bg]) => { const sp = paintSeg(h("span", { class: "sp-" + k }), k, bg); sp.style.flexGrow = String(v); return sp; })));
  card.append(h("div", { class: "split-legend" }, parts.map(([k, label, v, sub, bg]) =>
    h("div", { class: "sl" }, paintSeg(h("span", { class: "sl-dot sp-" + k, "aria-hidden": "true" }), k, bg), h("span", { class: "sl-lab" }, label, sub ? h("small", { text: sub }) : null),
      h("strong", { class: "num" + (k === "spend" ? " gain" : ""), text: money(v) })))));
  if (goalSum >= base && base > 0) card.append(tip("warn", "Objectifs trop lourds", "Tes objectifs demandent tout ce qui te reste : rien à dépenser à ce rythme. Repousse une date ou baisse un montant dans Objectifs."));
  if (t.rev > 0) {
    const per = (v) => Math.round((Math.max(0, v) / t.rev) * 100);
    const bits = [urs ? `${per(urs)} € d'URSSAF` : "", t.dep + t.inv ? `${per(t.dep + t.inv)} € de frais` : "", reinv ? `${per(reinv)} € à réinvestir` : "",
      saveAmt ? `${per(saveAmt)} € d'épargne` : "", `${per(spend)} € pour toi`].filter(Boolean);
    card.append(h("p", { class: "per100", text: "Sur 100 € encaissés : " + bits.join(", ") + "." }));
  }
  card.append(tip("info", "Règles de calcul", `${data.settings.reinvestRevente} % du bénéfice d'achat-revente et ${data.settings.reinvestService} % de celui des services sont réinvestis. L'épargne suit tes objectifs, avec au moins ${data.settings.savePct} % de ce qui reste.`));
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
            h("button", { type: "button", class: "btn danger small-btn", text: "Annulé", onclick: async () => {
              if (!(await ask({ title: "Cette opération n'aura pas lieu ?", text: "Vente annulée, litige perdu… Elle part dans la corbeille.", ok: "Retirer" }))) return;
              const entry = trashPut("op", p, (p.label || "Opération") + " " + money(p.cents), { pending: true });
              data.pending = data.pending.filter((x) => x !== p); closeSheet(); trashed(entry, "Opération retirée");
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
    data.ops.push({ id: p.id, sectionId: p.sectionId, type: p.type, cents: c, date: date.value, label: p.label, pay: pay.value, rec: p.rec || "", need: !!p.need });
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
const monthlyEq = (r) => (r.freq === "days" ? Math.round((r.cents * 30.44) / Math.max(1, r.every || 30)) : r.freq === "week" ? Math.round((r.cents * 52) / 12) : r.freq === "year" ? Math.round(r.cents / 12) : r.cents);
function recurringSheet(r, presetSec) {
  const editing = !!r;
  const err = h("p", { class: "err", role: "alert" });
  const amount = h("input", { class: "amount num", inputmode: "decimal", autocomplete: "off", placeholder: "0,00 €", "aria-label": "Montant en euros", value: r ? amountText(r.cents) : "" });
  const typeName = "rt-" + uid();
  const perso = liveSecs().find((x) => x.kind === "perso");
  const sid = r ? r.sectionId : (presetSec && sectionById(presetSec) ? presetSec : (perso || liveSecs()[0] || data.sections[0]).id);
  const types = h("div", { class: "types", role: "radiogroup", "aria-label": "Type" },
    TYPE_KEYS.map((k) => h("label", null, h("input", { type: "radio", name: typeName, value: k, checked: (r ? r.type : "dep") === k }), h("span", { text: k === "inv" ? "Investi" : TYPE_LABEL[k] }))));
  const select = h("select", { "aria-label": "Activité" }, liveSecs().filter((x) => true).concat(r && sectionById(r.sectionId) && sectionById(r.sectionId).archived ? [sectionById(r.sectionId)] : []).map((x) => h("option", { value: x.id, text: x.name })));
  select.value = sid;
  const freq = h("select", { "aria-label": "Fréquence" }, Object.entries(FREQS).map(([k, l]) => h("option", { value: k, text: l })));
  freq.value = r ? r.freq : "month";
  const every = h("input", { class: "every-in num", type: "number", inputmode: "numeric", min: "1", max: "365", value: String(r && r.every ? r.every : 28), "aria-label": "Nombre de jours entre deux échéances" });
  const everyWrap = h("div", { class: "field every", hidden: freq.value !== "days" }, h("span", { text: "Tous les combien de jours ?" }), h("div", { class: "every-row" }, every, h("span", { text: "jours" })),
    h("div", { class: "every-quick" }, [7, 14, 28, 30].map((nb) => h("button", { type: "button", class: "chip", text: nb + " j", onclick: () => { every.value = String(nb); } }))));
  freq.addEventListener("change", () => { everyWrap.hidden = freq.value !== "days"; });
  const next = h("input", { type: "date", value: r ? r.next : todayISO(), max: "2100-12-31", min: "2000-01-01" });
  const label = h("input", { maxlength: "80", autocomplete: "off", placeholder: "Ex. Loyer, Netflix, forfait mobile", value: r ? r.label : "" });
  const paused = h("input", { type: "checkbox", checked: r ? r.paused : false });
  const needBox = h("input", { type: "checkbox", checked: r ? !!r.need : false });
  const needWrap = h("label", { class: "check" }, needBox, h("span", { text: "Besoin obligatoire (loyer, assurance, forfait…)" }));
  const form = formWith(err,
    h("h2", { id: "sheet-title", text: editing ? "Modifier l'opération récurrente" : "Opération récurrente" }),
    types,
    h("label", { class: "field" }, h("span", { text: "Montant" }), amount), err,
    h("label", { class: "field" }, h("span", { text: "Activité" }), select),
    h("label", { class: "field" }, h("span", { text: "Description (facultatif)" }), label),
    h("label", { class: "field" }, h("span", { text: "Fréquence" }), freq),
    everyWrap,
    h("label", { class: "field" }, h("span", { text: editing ? "Prochaine échéance" : "Première échéance" }), next),
    needWrap,
    h("p", { class: "hint", text: "Un revenu récurrent arrive « en attente » à chaque échéance : il compte quand tu confirmes l'avoir reçu." }),
    editing ? h("label", { class: "check" }, paused, h("span", { text: "Mettre en pause" })) : null,
    sheetButtons(editing ? "Enregistrer" : "Ajouter", editing ? h("button", { class: "btn danger", type: "button", text: "Supprimer", onclick: async () => {
      if (!(await ask({ title: "Supprimer cette récurrence ?", text: "Les opérations déjà enregistrées restent. La récurrence reste 30 jours dans la corbeille." }))) return;
      const entry = trashPut("recurring", r, recName(r));
      data.recurring = data.recurring.filter((x) => x !== r); closeSheet(); trashed(entry, "Récurrence supprimée");
    } }) : null));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const c = parseAmount(amount.value);
    if (c === null) { err.textContent = "Indique un montant supérieur à 0."; amount.focus(); return; }
    if (!isDate(next.value)) { err.textContent = "Choisis une date d'échéance."; return; }
    const ev = Math.round(Number(every.value));
    if (freq.value === "days" && !(ev >= 1 && ev <= 365)) { err.textContent = "Indique un nombre de jours entre 1 et 365."; every.focus(); return; }
    const checked = form.querySelector("input[type=radio]:checked");
    const fields = { sectionId: select.value, type: checked && TYPE_KEYS.includes(checked.value) ? checked.value : "dep", cents: c,
      freq: Object.keys(FREQS).includes(freq.value) ? freq.value : "month", next: next.value, day: Number(next.value.slice(8)), every: freq.value === "days" ? ev : 0, label: label.value.trim().slice(0, 80), paused: paused.checked };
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
  const taxed = data.sections.filter(everTaxed);
  const view = [...pageHeader("URSSAF"), tip("info", "Comment c'est calculé", "Les cotisations se calculent sur ce que tu encaisses, pas sur ton bénéfice. L'appli met la bonne somme de côté à chaque revenu.")];
  if (!taxed.length) {
    view.push(h("div", { class: "empty" }, h("p", { text: "Aucune activité n'a de taux URSSAF. Si tu es micro-entrepreneur, appuie longuement sur une activité, puis Modifier, et choisis son statut." })));
  } else {
    const keys = urssafPeriods(12);
    const curKey = urssafKey(todayISO());
    let reserve = 0;
    const rows = keys.map((k) => {
      const r = urssafRange(k);
      const ops = between(data.ops, r.from, r.to);
      const ca = ops.filter((o) => o.type === "rev" && rateOf(o.sectionId, o.date) > 0).reduce((a, o) => a + o.cents, 0);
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
          : done ? h("button", { type: "button", class: "link urs-paid", text: `Payé ${money(x.paid)} ✓`, onclick: async () => {
            if (!(await ask({ title: "Annuler ce paiement ?", text: "La période repassera « à payer ».", ok: "Annuler le paiement" }))) return;
            data.urssafPaid = data.urssafPaid.filter((u) => u.period !== x.k); save(); render("fade");
          } })
          : h("button", { type: "button", class: "btn small-btn primary", text: "J'ai payé", onclick: () => urssafPaySheet(x) }));
    }) : [h("p", { class: "lead pad", text: "Pas encore de revenu soumis à cotisations." })]));
    view.push(h("h2", { class: "sec", text: "Tes activités concernées" }));
    view.push(h("div", { class: "group" }, taxed.map((x) => h("div", { class: "row static" }, secDot(x),
      h("span", { class: "main" }, h("span", { class: "name", text: x.name }), h("span", { class: "sub", text: KINDS[x.kind].label +
        (x.rates.length > 1 ? `, ${pctText(x.rate)} depuis le ${niceDate(x.rates[x.rates.length - 1].from)}` : "") })),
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
    const urs = o.type === "rev" && st === "Reçu" ? num(Math.round((o.cents * rateOf(o.sectionId, o.date)) / 100)) : "";
    rows.push([csvCell(o.date), csvCell(sec ? sec.name : ""), csvCell(TYPE_LABEL[o.type]), num(netOf(o)), csvCell(o.label), csvCell(payLabel(o.pay)), csvCell(st), csvCell(o.rec ? "Oui" : ""), csvCell(o.need ? "Oui" : ""), urs].join(";"));
  }
  const file = new File(["﻿" + rows.join("\r\n")], "mes-comptes-" + todayISO() + ".csv", { type: "text/csv" });
  shareFile(file);
}

// ---------- Activités archivées ----------
// Activités en cours : les épinglées d'abord, puis les autres, dans l'ordre choisi.
const liveSecs = () => {
  const l = data.sections.filter((x) => !x.archived), pro = l.filter((x) => x.kind !== "perso"), perso = l.filter((x) => x.kind === "perso");
  return pro.filter((x) => x.pinned).concat(pro.filter((x) => !x.pinned), perso);
};
const archivedSecs = () => data.sections.filter((x) => x.archived);
async function archiveSection(sec) {
  if (!(await ask({ title: `Archiver « ${sec.name} » ?`, text: "Elle disparaît de tes listes, son historique est gardé. Tu peux la relancer quand tu veux.", ok: "Archiver", danger: false, icon: "box" }))) return;
  sec.archived = true;
  save(); closeSheet(); if (menu.open) menu.close();
  const r = currentRoute();
  if (r.page === "act" && r.sec.id === sec.id) go("#/activites", "right"); else render("fade");
  toast(`${sec.name} est archivée`, false, { label: "Annuler", fn: () => { sec.archived = false; save(); render("fade"); } });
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
    const r = monthRange(off), x = totals(between(opsOf(sec.id), r.from, r.to));
    // Mois avec une pause : on ramène au mois entier travaillé, pour ne pas tirer la tendance vers le bas.
    const dim = Number(r.to.slice(8)), pd = sec.kind === "perso" ? 0 : pausedDaysOf(sec, r.from, off === 0 ? todayISO() : r.to);
    const span = off === 0 ? dim / w.scale : dim, k = (off === 0 ? w.scale : 1) * (pd > 0 && pd < span - 3 ? span / (span - pd) : 1);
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
  // Pauses déjà prévues : le mois concerné rapporte moins, sans être une baisse.
  if (sec.kind !== "perso") for (let k = 1; k <= 6; k++) { const r = monthRange(k), dim = Number(r.to.slice(8)), pd = pausedDaysOf(sec, r.from, r.to); if (pd) out[k - 1] = Math.round((out[k - 1] * (dim - Math.min(dim, pd))) / dim); }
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
  card.append(tip("info", "Fiabilité", "Estimation, forcément imparfaite : elle prolonge ta tendance selon le type de chaque activité. Elle devient plus juste à mesure que tu saisis tes opérations."));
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
// Nombres dits en lettres (« trente-trois ») → chiffres. « un » ou « une » seuls restent des articles.
const NUM_WORDS = { zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12,
  treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, cent: 100, cents: 100, mille: 1000 };
function wordsToDigits(t) {
  const toks = t.match(/[a-z]+(?:-[a-z]+)*|[^a-z]+/g) || [];
  const isNum = (w) => w.split("-").every((p) => p === "et" || NUM_WORDS[p] !== undefined) && w !== "et";
  const value = (words) => {
    let total = 0, cur = 0;
    for (const w of words) {
      const v = NUM_WORDS[w];
      if (v === 100) cur = (cur || 1) * 100;
      else if (v === 1000) { total += (cur || 1) * 1000; cur = 0; }
      else if (v === 20 && cur % 100 === 4) cur += 76; // quatre-vingt
      else cur += v;
    }
    return total + cur;
  };
  let out = "", i = 0;
  while (i < toks.length) {
    if (!isNum(toks[i])) { out += toks[i++]; continue; }
    // Suite de mots-nombres séparés par des espaces ou « et ».
    let j = i, words = [], end = i;
    while (j < toks.length) {
      if (isNum(toks[j])) { words.push(...toks[j].split("-").filter((p) => p !== "et")); end = j; j++; }
      else if (/^\s+$/.test(toks[j]) && j + 1 < toks.length && (isNum(toks[j + 1]) || (toks[j + 1] === "et" && j + 3 < toks.length && isNum(toks[j + 3])))) { j++; if (toks[j] === "et") j += 2; }
      else break;
    }
    if (words.length === 1 && (words[0] === "un" || words[0] === "une")) out += toks[i];
    else out += String(value(words));
    i = end + 1;
  }
  return out;
}
// Distance entre deux mots (fautes de la dictée : « vintède » pour « vinted »).
function lev(a, b) {
  const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}
function findSection(text) {
  const words = text.split(/[^a-z0-9]+/).filter(Boolean);
  let best = null, score = 0;
  for (const sec of liveSecs()) {
    const n = norm(sec.name).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    if (!n) continue;
    let sc = 0;
    if ((" " + words.join(" ") + " ").includes(" " + n + " ")) sc = 3;
    else {
      const first = n.split(" ")[0];
      if (first.length >= 3 && words.includes(first)) sc = 2;
      else if (first.length >= 4 && words.some((w) => w.length >= 4 && lev(w, first) <= (first.length >= 7 ? 2 : 1))) sc = 1;
    }
    if (sc > score) { score = sc; best = sec; }
  }
  return best;
}
const MONTH_WORDS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
function explicitDate(t) {
  // Quand on se reprend (« le 15 septembre, pardon le 15 décembre »), c'est la dernière date qui compte.
  const all = [...t.matchAll(/\b(?:le\s+)?(\d{1,2})(?:er)?\s+(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\b/g)];
  const m = all.length ? all[all.length - 1] : null;
  if (!m) return null;
  const now = new Date(), d = new Date(now.getFullYear(), MONTH_WORDS.indexOf(m[2]), Number(m[1]));
  if (d > now && (d - now) / 86400000 > 60) d.setFullYear(d.getFullYear() - 1);
  return isoOf(d);
}
const MONEY_VERB = /(vend\w*|vente|gagne\w*|recu\w*|encaiss\w*|touche\w*|fait|course\w*|pourboire|salaire|achet\w*|\beue?s?\b|paye\w*|depens\w*|essence|carburant|plein|loyer|frais|abonnement|facture|assurance|investi\w*|stock|coute\w*|rapporte\w*|sortie)/g;
function parseVoice(text) {
  const raw = String(text).trim();
  let t = " " + wordsToDigits(norm(raw)).replace(/(\d)\s+virgule\s+(\d)/g, "$1,$2") + " ";
  // « 20 euros, non pardon 25 euros » : on garde le montant corrigé.
  t = t.replace(/(\d+(?:[.,]\d{1,2})?\s*(?:€|euros?|balles?)?)\s*,?\s*(?:non\s+)?(?:pardon|plutot|je veux dire|je voulais dire)\s*,?\s*(?=\d)/g, "");
  t = t.replace(/\s*,?\s*\b(?:pardon|je veux dire|je voulais dire)\b\s*,?/g, " ");
  t = t.replace(/(\d+)\s*(?:€|euros?)\s*(\d{1,2})\b(?!\s*(?:€|euros?|h\b|heures?))/g, "$1,$2 €");
  const result = { ops: [], section: null, events: [] };
  // Création d'activité
  const mk = t.match(/(?:cree|creer|ajoute|ouvre|nouvelle)\s+(?:une\s+)?(?:nouvelle\s+)?activite\s+(?:appelee\s+|nommee\s+|qui s'appelle\s+)?([a-z0-9][a-z0-9 \-]{0,30}?)(?=[,.;]|\s+(?:avec|je|j'|c'est|couleur|pas|sans|en|elle|qui|et)\b|\s*$)/);
  if (mk) {
    const rawName = raw.normalize("NFC").slice(0, 400);
    const idx = norm(rawName).indexOf(mk[1].trim());
    const name = (idx >= 0 ? rawName.substr(idx, mk[1].trim().length) : mk[1]).trim();
    const kind = /achete pour (re)?vendre|achat[- ]revente|revente|stock/.test(t) ? "revente" : /depenses? perso|\bperso\b|personnel/.test(t) ? "perso" : "service";
    let rate = 0;
    if (/pas d'urssaf|sans urssaf|pas concerne|pas soumis/.test(t)) rate = 0;
    else if (/vente de marchandises|12[,.][34]/.test(t)) rate = 12.4;
    else if (/urssaf/.test(t) && /service|livraison|21[,.][23]/.test(t)) rate = 21.3;
    else if (/urssaf/.test(t)) rate = kind === "revente" ? 12.4 : kind === "service" ? 21.3 : 0;
    let premium = "", color = COLORS[data.sections.length % COLORS.length];
    for (const [w, p] of PREMIUM_WORDS) if (new RegExp(w === " or " ? "\\b(couleur|en|style|dore?e?) or\\b" : "\\b" + w + "\\b").test(t)) { premium = p; break; }
    if (!premium && /principale|importante|long terme|premium/.test(t)) premium = "gold";
    for (const [w, i] of Object.entries(COLOR_WORDS)) if (new RegExp("\\b" + w + "\\b").test(t)) { color = COLORS[i]; break; }
    if (premium) color = PREMIUM[premium].hex;
    result.section = { name: capFirst(name), kind, rate, premium, color, pinned: /epingl/.test(t) || !!premium };
  }
  // Rendez-vous : « rendez-vous chez le comptable demain à 14h30 ».
  const rdv = t.match(/\b(rendez-vous|rendez vous|rdv|reunion)\b/);
  if (rdv && !mk) {
    const after = t.slice(rdv.index + rdv[0].length);
    const wm = after.match(/^\s*((?:avec|chez|au|a la|a l'|pour|du|de la)\s+)?([a-z'\- ]{2,40}?)(?=\s+(?:demain|apres-demain|aujourd'hui|ce|cette|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|dans|a|le|vers)\b|[,.;]|\s*$)/);
    const hm = t.match(/\b(\d{1,2})\s*(?:h|heures?)\s*(\d{2})?\b|\b(\d{1,2}):(\d{2})\b/);
    let H = null, M = 0;
    if (hm) { H = Number(hm[1] || hm[3]); M = Number(hm[2] || hm[4] || 0); }
    let who = "";
    if (wm && wm[2].trim() && !/^\d/.test(wm[2])) {
      const abs = rdv.index + rdv[0].length + after.indexOf(wm[0]) + wm[0].indexOf(wm[2]) - 1;
      const rawN = raw.normalize("NFC");
      who = norm(rawN).length === t.trim().length ? (wm[1] ? rawN.substr(abs - wm[1].length, wm[1].length) : "") + rawN.substr(abs, wm[2].length) : (wm[1] || "") + wm[2];
    }
    const date = explicitDate(t) || (/aujourd'hui|ce soir|cet apres-midi|ce matin/.test(t) ? todayISO() : dayFromWords(t.replace(/\d+\s*(?:h|heures?)\s*\d*/g, ""), true));
    result.events.push({ id: uid(), title: ("Rendez-vous " + who.trim()).trim().slice(0, 60), date,
      start: H !== null && H < 24 && M < 60 ? pad(H) + ":" + pad(M) : "", end: "", place: "", note: "" });
    return result;
  }
  // Opérations : la phrase est découpée en morceaux ; chaque montant prend le verbe et l'activité de son morceau.
  const secs = liveSecs();
  if (!secs.length) return result;
  const named = findSection(t);
  const sellSec = secs.find((x) => x.kind === "revente" && x.premium) || secs.find((x) => x.kind === "revente");
  const perso = secs.find((x) => x.kind === "perso");
  const earnSec = secs.find((x) => x.kind === "service") || secs.find((x) => x.kind !== "perso") || secs[0];
  const date = explicitDate(t) || dayFromWords(t.replace(/(recevrai|recois|verse|virement|paye le|paye lundi|paye mardi)[^.,;]*/g, ""), false);
  const pendingTalk = /pas encore (recu|paye|verse|touche)|je (serai|vais etre) paye|recevrai|sera verse|en attente|on doit me (payer|verser)/.test(t);
  const expected = pendingTalk ? dayFromWords((t.match(/(?:recevrai|paye|verse|virement)[^.,;]*/) || [""])[0], true) : null;
  const clauses = t.split(/[,.;!?]|\bet (?=j'|je |ai |il |elle |on |puis )|\bpuis\b|\bensuite\b/);
  let lastSec = null;
  for (const c of clauses) {
    const cs = findSection(c);
    if (cs) lastSec = cs;
    const re = /(\d+(?:[.,]\d{1,2})?)(\s*(?:€|euros?\b|eur\b|balles?\b|e\b))?/g;
    let m;
    while ((m = re.exec(c))) {
      const after = c.slice(m.index + m[0].length);
      if (/^\s*(?:h\b|h\d|heures?|km|kilo|%|pour ?cent|jours?|semaines?|mois|ans?\b|fois|articles?|pieces?|paires?|x\b|litres?|l\b|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|er\b)/.test(after)) continue;
      const before = c.slice(0, m.index);
      const verbs = [...before.matchAll(MONEY_VERB)];
      if (!m[2] && !verbs.length) continue; // un nombre sans euros ni verbe d'argent : on l'ignore
      const cents = parseAmount(m[1]);
      if (!cents) continue;
      const v = verbs.length ? verbs[verbs.length - 1][1] : (c.match(MONEY_VERB) || [""])[0];
      let type = "rev";
      const sec0 = cs || lastSec || named;
      if (/^(achet|eue?s?$|investi|stock)/.test(v)) type = /pour (re)?vendre|stock|revente|lot/.test(c) || (sec0 || sellSec || {}).kind === "revente" ? "inv" : "dep";
      else if (/^(paye|depens|essence|carburant|plein|loyer|frais|abonnement|facture|assurance|coute|sortie)/.test(v)) type = "dep";
      const sec = sec0 || (type === "inv" || /vend|vente/.test(v) ? sellSec : null) || (type === "dep" ? (/essence|carburant|plein/.test(c) ? earnSec : perso) : earnSec) || secs[0];
      const need = type !== "rev" && /essence|carburant|plein|loyer|assurance/.test(c);
      const objM = c.match(/(?:vend\w*|achet\w*|\beue?s?\b|paye\w*)\s+(?:une?\s+|des\s+|la\s+|le\s+|l'|mon\s+|ma\s+|mes\s+|un lot de\s+)?([a-z\-]{3,})/);
      const object = objM && !/^(pour|chez|que|sur|avec|dans|euros?|balles)$/.test(objM[1]) ? objM[1] : "";
      const what = object ? (type === "rev" ? "Vente " : type === "inv" ? "Achat " : "") + object : /essence|carburant|plein/.test(c) ? "Carburant" : /loyer/.test(c) ? "Loyer" : "";
      result.ops.push({ id: uid(), sectionId: sec.id, type, cents, date, label: capFirst(what).slice(0, 80), pay: "", rec: "", need,
        pending: type === "rev" && pendingTalk, expected: type === "rev" && pendingTalk ? expected : null });
    }
  }
  return result;
}
// iPhone : les résultats arrivent parfois cumulés (chacun reprend le précédent). On garde le texte une seule fois.
function mergeTranscripts(parts) {
  let txt = "";
  for (const p0 of parts) {
    const p = p0.trim();
    if (!p) continue;
    const a = txt.toLowerCase(), b = p.toLowerCase();
    if (!txt || b.startsWith(a)) txt = p;
    else if (a.includes(b)) continue;
    else txt += " " + p;
  }
  return txt;
}
let recog = null;
function voiceSheet() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const box = h("textarea", { class: "voice-text", rows: "3", maxlength: "1000", placeholder: "Ex. « J'ai vendu une doudoune 60 € sur Vinted, achetée 33 €. »", "aria-label": "Ce que tu as fait" });
  const status = h("p", { class: "voice-status", "aria-live": "polite" });
  const preview = h("div", { class: "voice-preview" });
  const mic = h("button", { type: "button", class: "voice-mic", "aria-label": "Parler", hidden: !SR }, micIcon(30));
  const stop = () => { if (recog) { try { recog.stop(); } catch (e) {} } };
  const listen = () => {
    if (recog) { stop(); return; }
    try {
      recog = new SR();
      recog.lang = "fr-FR"; recog.interimResults = true; recog.continuous = false; recog.maxAlternatives = 1;
      const startText = box.value ? box.value.trim() + " " : "";
      let silence = 0;
      const me = recog;
      const hush = () => { clearTimeout(silence); silence = setTimeout(() => { if (recog === me) stop(); }, 1700); };
      setTimeout(() => { if (recog === me) stop(); }, 20000);
      recog.onresult = (e) => { box.value = startText + mergeTranscripts(Array.from(e.results).map((r) => r[0].transcript)); hush(); };
      recog.onerror = (e) => {
        status.textContent = e.error === "not-allowed" || e.error === "service-not-allowed"
          ? "Micro refusé. Autorise-le dans Réglages de l'iPhone, Safari, Micro. En attendant, touche le texte et utilise le micro du clavier."
          : e.error === "no-speech" ? "Je n'ai rien entendu. Touche la boule et parle près du micro." : "Je n'ai pas bien entendu. Réessaie, ou dicte avec le micro du clavier.";
      };
      recog.onend = () => { recog = null; mic.classList.remove("on"); if (box.value.trim()) understand(); };
      recog.start(); mic.classList.add("on"); status.textContent = "Je t'écoute… Parle normalement, puis attends une seconde.";
    } catch (e) { recog = null; mic.classList.remove("on"); status.textContent = "Le micro n'est pas disponible ici : touche le texte et utilise le micro du clavier."; }
  };
  mic.addEventListener("click", listen);
  const understand = () => {
    const r = parseVoice(box.value);
    preview.replaceChildren();
    const rows = [];
    if (r.section) {
      const exists = data.sections.find((x) => norm(x.name) === norm(r.section.name));
      if (exists) preview.append(h("p", { class: "hint", text: `L'activité « ${exists.name} » existe déjà${exists.archived ? " (archivée)" : ""}.` }));
      else rows.push({ kind: "section", data: r.section, el: h("span", { text: `Créer l'activité « ${r.section.name} » : ${KINDS[r.section.kind].label.toLowerCase()}, ${r.section.rate ? "URSSAF " + pctText(r.section.rate) : "pas d'URSSAF"}${r.section.premium ? ", couleur " + PREMIUM[r.section.premium].label.toLowerCase() : ""}${r.section.pinned ? ", épinglée" : ""}` }) });
    }
    for (const e of r.events) rows.push({ kind: "event", data: e, el: h("span", { text: `${e.title}, ${longDay(e.date)}${e.start ? " à " + e.start.replace(":", "h") : ""}` }) });
    for (const o of r.ops) {
      // Ligne modifiable sur place : type, montant, activité, date. Pas besoin d'ouvrir un autre écran pour corriger.
      const typ = h("select", { class: "vp-sel", "aria-label": "Type" }, TYPE_KEYS.map((k) => h("option", { value: k, text: k === "inv" ? "Investi" : TYPE_LABEL[k] })));
      typ.value = o.type;
      const amt = h("input", { class: "vp-amt num", inputmode: "decimal", "aria-label": "Montant", value: amountText(o.cents) });
      const sel = h("select", { class: "vp-sel", "aria-label": "Activité" }, liveSecs().map((x) => h("option", { value: x.id, text: x.name })));
      sel.value = o.sectionId;
      const lab = h("input", { class: "vp-lab", maxlength: "80", "aria-label": "Description", placeholder: "Description", value: o.label });
      const dt = h("input", { class: "vp-date", type: "date", "aria-label": "Date", value: o.date });
      const pend = h("input", { type: "checkbox", checked: o.pending });
      rows.push({ kind: "op", data: o, typ, amt, sel, lab, dt, pend,
        el: h("div", { class: "vp-edit" }, h("div", { class: "vp-line" }, typ, amt, sel), h("div", { class: "vp-line" }, lab, dt),
          h("label", { class: "vp-pend" }, pend, h("span", { text: o.expected ? `Pas encore reçu (prévu le ${niceDate(o.expected)})` : "Pas encore reçu" }))) });
    }
    if (!rows.length) { status.textContent = "Je n'ai trouvé ni montant ni rendez-vous. Dis par exemple « vendu une veste 25 euros sur Vinted »."; return; }
    status.textContent = "Vérifie, corrige si besoin, puis enregistre.";
    const checks = rows.map((it) => {
      const cb = h("input", { type: "checkbox", checked: true, "aria-label": "Garder cette ligne" });
      preview.append(h("div", { class: "vp-row" }, cb, it.el));
      return cb;
    });
    const saveBtn = h("button", { type: "button", class: "btn primary", text: "Tout enregistrer", onclick: () => {
      const added = [];
      let bad = false;
      rows.forEach((it, i) => {
        if (!checks[i].checked) return;
        if (it.kind === "section") { const sec = { id: uid(), notes: "", reinvest: 0, vl: 0, ...it.data, rates: [{ from: "2000-01-01", rate: it.data.rate }] }; data.sections.push(sec); added.push(["sections", sec]); return; }
        if (it.kind === "event") { data.events.push(it.data); added.push(["events", it.data]); return; }
        const cents = parseAmount(it.amt.value);
        if (cents === null || !sectionById(it.sel.value) || !isDate(it.dt.value)) { it.amt.classList.add("bad"); bad = true; return; }
        const type = TYPE_KEYS.includes(it.typ.value) ? it.typ.value : "rev";
        const op = { id: it.data.id, sectionId: it.sel.value, type, cents, date: it.dt.value, label: it.lab.value.trim().slice(0, 80), pay: "", rec: "", need: type !== "rev" && it.data.need };
        if (it.pend.checked && type === "rev") { const p = { ...op, expected: it.data.expected || dayFromWords("", true) }; data.pending.push(p); added.push(["pending", p]); }
        else { data.ops.push(op); added.push(["ops", op]); }
      });
      if (bad) { status.textContent = "Un montant ou une date n'est pas valide : corrige la ligne en rouge."; for (const [k, x] of added) data[k] = data[k].filter((y) => y !== x); return; }
      if (!save()) { status.textContent = "Impossible d'enregistrer : stockage plein ou bloqué."; return; }
      closeSheet(); render("fade");
      const n = added.length;
      toast(n ? `${n} élément${n > 1 ? "s" : ""} enregistré${n > 1 ? "s" : ""}` : "Rien d'enregistré", false, n ? { label: "Annuler", fn: () => {
        for (const [k, x] of added) data[k] = data[k].filter((y) => y !== x);
        save(); render("fade"); toast("Annulé");
      } } : null);
    } });
    preview.append(h("div", { class: "btns" }, saveBtn));
  };
  openSheet(h("div", { class: "voice" },
    h("h2", { id: "sheet-title", text: "Dis-moi ce que tu as fait" }),
    mic, status, box,
    h("div", { class: "btns" }, h("button", { type: "button", class: "btn primary", text: "Comprendre", onclick: () => { stop(); understand(); } }),
      h("button", { type: "button", class: "btn claude-btn", onclick: () => { stop(); claudeImport(); } }, ic("claude", 18), h("span", { text: "Coller depuis Claude" }))),
    preview,
    tip("info", "Exemples", "« J'ai fait 45 € sur Uber hier. » « Vendu une veste 25 euros sur Vinted, achetée 8 €. » « Plein d'essence 60 euros. » « Rendez-vous chez le comptable lundi à 14h30. » « Crée une activité Sneakers, j'achète pour revendre, pas d'URSSAF, couleur or. » La dictée passe par le service vocal d'Apple ; le texte n'est enregistré que dans l'appli.")));
  sheet.addEventListener("close", stop, { once: true });
  // On écoute tout de suite : toucher la boule suffit.
  if (SR) listen(); else { status.textContent = "Touche le texte, puis le micro du clavier pour dicter."; setTimeout(() => box.focus(), 120); }
}
function micIcon(size) {
  return s("svg", { viewBox: "0 0 24 24", width: String(size), height: String(size), "aria-hidden": "true" },
    s("rect", { x: "8.5", y: "3", width: "7", height: "12", rx: "3.5", fill: "none", stroke: "currentColor", "stroke-width": "1.8" }),
    s("path", { d: "M5.5 11.5a6.5 6.5 0 0013 0M12 18v3", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round" }));
}

// ---------- Taux URSSAF datés ----------
// Un changement de taux s'applique à partir de sa date : les revenus d'avant gardent l'ancien taux.
function rateAt(sec, iso) {
  if (!sec) return 0;
  let r = 0;
  for (const x of sec.rates) if (x.from <= iso) r = x.rate;
  return r;
}
const everTaxed = (sec) => sec.rates.some((r) => r.rate > 0);

// ---------- Icônes ----------
function chevIcon() {
  return s("svg", { class: "chev-ic", viewBox: "0 0 16 16", width: "16", height: "16", "aria-hidden": "true" },
    s("path", { d: "M4 6l4 4 4-4", fill: "none", stroke: "currentColor", "stroke-width": "1.9", "stroke-linecap": "round", "stroke-linejoin": "round" }));
}
function delIcon() {
  return s("svg", { viewBox: "0 0 28 20", width: "28", height: "20", "aria-hidden": "true" },
    s("path", { d: "M9 2h16a2 2 0 012 2v12a2 2 0 01-2 2H9l-7-8z", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linejoin": "round" }),
    s("path", { d: "M13 7l6 6M19 7l-6 6", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round" }));
}
function faceIcon(size) {
  return s("svg", { viewBox: "0 0 28 28", width: String(size || 30), height: String(size || 30), "aria-hidden": "true" },
    s("path", { d: "M2 9V5a3 3 0 013-3h4M19 2h4a3 3 0 013 3v4M26 19v4a3 3 0 01-3 3h-4M9 26H5a3 3 0 01-3-3v-4", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round" }),
    s("path", { d: "M9 10v2M19 10v2M14 10v6h-1.5M10 19.5c2.4 2 5.6 2 8 0", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" }));
}

// ---------- Graphique : par jour ou par mois ----------
// Le graphique montre exactement la période choisie (jour, semaine, mois, année, tout) et suit les flèches.
const DAY3 = (d) => DAYS[d.getDay()].slice(0, 3);
function chartBuckets() {
  const today = todayISO(), out = [];
  const dayB = (d, short, mark) => { const iso = isoOf(d); out.push({ from: iso, to: iso, short, long: capFirst(dayName(d)), cur: iso === today, future: iso > today, mark }); };
  const monthB = (a, mark) => { const e = new Date(a.getFullYear(), a.getMonth() + 1, 0), f = isoOf(a);
    out.push({ from: f, to: isoOf(e), short: MONTHS[a.getMonth()].replace(".", ""), long: capFirst(MONTHS_LONG[a.getMonth()]) + " " + a.getFullYear(), cur: f <= today && isoOf(e) >= today, future: f > today, mark }); };
  if (gran === "day") {
    const e = bounds("day", offset).start;
    for (let i = 6; i >= 0; i--) { const d = new Date(e.getFullYear(), e.getMonth(), e.getDate() - i); dayB(d, DAY3(d) + " " + d.getDate(), true); }
    out[out.length - 1].sel = true;
  } else if (gran === "week") {
    const s0 = bounds("week", offset).start;
    for (let i = 0; i < 7; i++) { const d = new Date(s0.getFullYear(), s0.getMonth(), s0.getDate() + i); dayB(d, DAY3(d) + " " + d.getDate(), true); }
  } else if (gran === "month") {
    const s0 = bounds("month", offset).start, n = new Date(s0.getFullYear(), s0.getMonth() + 1, 0).getDate();
    for (let i = 1; i <= n; i++) dayB(new Date(s0.getFullYear(), s0.getMonth(), i), String(i), i === 1 || i % 5 === 0 && i <= n - 3 || i === n);
  } else if (gran === "year") {
    const y = bounds("year", offset).start.getFullYear();
    for (let m = 0; m < 12; m++) monthB(new Date(y, m, 1), true);
  } else {
    const first = data.ops.reduce((m, o) => (o.date < m ? o.date : m), today), f = dateOf(first), now = new Date();
    const n = Math.max(2, (now.getFullYear() - f.getFullYear()) * 12 + now.getMonth() - f.getMonth() + 1);
    if (n > 36) {
      for (let y = f.getFullYear(); y <= now.getFullYear(); y++) out.push({ from: y + "-01-01", to: y + "-12-31", short: String(y), long: String(y), cur: y === now.getFullYear(), future: false, mark: true });
    } else {
      const step = Math.ceil(n / 7);
      for (let i = n - 1; i >= 0; i--) monthB(new Date(now.getFullYear(), now.getMonth() - i, 1), (n - 1 - i) % step === 0 || i === 0);
    }
  }
  return out;
}
function chartTitle() {
  const b = bounds(gran, offset);
  if (gran === "day") return offset === 0 ? "Net des 7 derniers jours" : "Net des 7 jours jusqu'au " + weekName(b.start);
  if (gran === "week") return (offset === 0 ? "Net de cette semaine" : offset === -1 ? "Net de la semaine dernière" : "Net de la semaine du " + weekName(b.start)) + ", jour par jour";
  if (gran === "month") return "Net de " + MONTHS_LONG[b.start.getMonth()] + (b.start.getFullYear() !== new Date().getFullYear() ? " " + b.start.getFullYear() : "") + ", jour par jour";
  if (gran === "year") return "Net de " + b.start.getFullYear() + ", mois par mois";
  return "Net depuis le début";
}
// scopeOps : opérations concernées. parts : activités à dessiner chacune dans sa couleur (dashboard).
// Sans parts (page d'une activité) : barres de ce qui entre (revenus) et de ce qui sort (dépenses, investi).
function lineChart(scopeOps0, parts, enter, big) {
  const bk = chartBuckets();
  // Une seule passe sur toutes les opérations : on ne garde que la période affichée (plus rapide avec des années de données).
  const scopeOps = bk.length ? between(scopeOps0, bk[0].from, bk[bk.length - 1].to) : scopeOps0;
  const sums = bk.map((b) => totals(between(scopeOps, b.from, b.to)));
  const total = bk.map((b) => pocketOf(between(scopeOps, b.from, b.to)));
  const flows = !parts;
  const lines = (parts || []).map((sec) => ({ sec, values: bk.map((b) => between(scopeOps, b.from, b.to).filter((o) => o.sectionId === sec.id).reduce((a, o) => a + pocketOp(o), 0)) }));
  const invs = sums.map((t) => t.inv), showInv = !flows && invs.some((v) => v > 0);
  const all = total.concat(...lines.map((l) => l.values), showInv ? invs : []);
  if (flows) sums.forEach((t) => all.push(t.rev, -(t.dep + t.inv)));
  let max = Math.max(0, ...all), min = Math.min(0, ...all);
  if (max === min) max = min + 100;
  // En grand : plus haut en portrait, plus large en paysage.
  const wide = big && innerWidth > innerHeight;
  const W = wide ? 640 : 340, top = 12, base = big ? (wide ? 262 : 286) : 132, H = base + 26, L = 8, R = 8;
  const x = (i) => (bk.length === 1 ? W / 2 : L + (i * (W - L - R)) / (bk.length - 1));
  const y = (v) => top + ((max - v) / (max - min)) * (base - top);
  const zeroY = y(0), band = (W - L - R) / Math.max(1, bk.length - 1);
  const id = "c" + Math.random().toString(36).slice(2, 8);
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": chartTitle() + " : " + bk.filter((b) => !b.future).map((b, i) => `${b.long} ${signed(total[i])}`).join(", ") });
  const live = bk.map((b, i) => i).filter((i) => !bk[i].future);
  const pathOf = (vals) => monoPath(live.map((i) => [x(i), y(vals[i])]));
  const lastX = live.length ? x(live[live.length - 1]) : x(0), firstX = live.length ? x(live[0]) : x(0);
  svg.append(s("defs", null,
    s("clipPath", { id: id + "up" }, s("rect", { x: 0, y: 0, width: W, height: Math.max(0, zeroY + 2) })),
    s("clipPath", { id: id + "dn" }, s("rect", { x: 0, y: zeroY + 2, width: W, height: Math.max(0, H - zeroY) })),
    // Effet néon : la courbe du total brille, aucune activité ne peut avoir ce rendu.
    s("filter", { id: id + "glow", x: "-10%", y: "-50%", width: "120%", height: "200%" },
      s("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "1.5", result: "b" }),
      s("feMerge", null, s("feMergeNode", { in: "b" }), s("feMergeNode", { in: "SourceGraphic" })))));
  for (const gv of [max, (max + min) / 2, min]) if (Math.abs(y(gv) - zeroY) > 8) svg.append(s("line", { class: "grid", x1: 0, x2: W, y1: y(gv), y2: y(gv) }));
  // Jours de pause : une bande grise, ni gain ni perte.
  const rr = currentRoute(), pSecs = parts || (rr.page === "act" && rr.sec ? [rr.sec] : null);
  const rest = bk.map((b) => b.from === b.to && restDay(b.from, pSecs));
  rest.forEach((on, i) => { if (on) svg.append(s("rect", { class: "rest-band", x: Math.max(0, x(i) - band / 2), y: top - 6, width: Math.min(band, W), height: base - top + 6, rx: 3 })); });
  const guide = s("line", { class: "guide", x1: -10, x2: -10, y1: top - 6, y2: base });
  svg.append(guide);
  if (flows) {
    const bw = Math.max(4, Math.min(12, band * 0.46));
    sums.forEach((t, i) => {
      if (bk[i].future) return;
      const bx = x(i) - bw / 2;
      if (t.rev) svg.append(s("rect", { class: "fl fl-rev", x: bx, y: y(t.rev), width: bw, height: Math.max(1, zeroY - y(t.rev)), rx: 2 }));
      if (t.dep) svg.append(s("rect", { class: "fl fl-dep", x: bx, y: zeroY, width: bw, height: Math.max(1, y(-t.dep) - zeroY), rx: 2 }));
      if (t.inv) svg.append(s("rect", { class: "fl fl-inv", x: bx, y: y(-t.dep), width: bw, height: Math.max(1, y(-(t.dep + t.inv)) - y(-t.dep)), rx: 2 }));
    });
  }
  const line = pathOf(total);
  const area = line + `L${lastX.toFixed(1)},${zeroY.toFixed(1)}L${firstX.toFixed(1)},${zeroY.toFixed(1)}Z`;
  for (const side of ["up", "dn"]) {
    const g = s("g", { "clip-path": `url(#${id}${side})` });
    g.append(s("path", { class: "area area-" + side, d: area }));
    g.append(s("path", { class: "curve curve-" + side + (enter ? "" : " draw"), d: line, pathLength: 1, filter: `url(#${id}glow)` }));
    svg.append(g);
  }
  svg.append(s("line", { class: "axis", x1: 0, x2: W, y1: zeroY, y2: zeroY }));
  // Les activités passent par-dessus le total, avec un liseré blanc : chaque couleur reste lisible.
  if (showInv) svg.append(s("path", { class: "curve-inv", d: pathOf(invs), filter: `url(#${id}glow)` }));
  for (const l of lines) {
    const d = pathOf(l.values);
    svg.append(s("path", { class: "part-case", d }), s("path", { class: "part", d, stroke: l.sec.color }));
  }
  const dot = s("circle", { class: "pt", cx: -20, cy: -20, r: 5 });
  svg.append(dot);
  bk.forEach((b, i) => {
    if (b.mark || b.cur || b.sel) svg.append(s("text", { class: "mlab" + (b.cur || b.sel ? " now" : "") + (b.future ? " fut" : ""), x: Math.min(W - 18, Math.max(18, x(i))), y: H - 6 }, b.short));
  });
  const cap = h("p", { class: "cap" });
  const show = (i) => {
    guide.setAttribute("x1", x(i)); guide.setAttribute("x2", x(i));
    dot.setAttribute("cx", x(i)); dot.setAttribute("cy", y(total[i]));
    dot.setAttribute("class", "pt " + (total[i] >= 0 ? "pt-up" : "pt-dn"));
    if (bk[i].future) { cap.replaceChildren(h("strong", { class: "muted", text: `${bk[i].long} : ${rest[i] ? "pause prévue" : "pas encore passé"}` })); dot.setAttribute("cx", -20); return; }
    if (rest[i] && !total[i]) { cap.replaceChildren(h("strong", { class: "muted", text: `${bk[i].long} : en pause` })); return; }
    cap.replaceChildren(h("strong", { class: tone(total[i]), text: `${arrowOf(total[i])}${bk[i].long} : ${signed(total[i])}` }));
    if (flows) {
      const t = sums[i];
      cap.append(h("span", { class: "cap-parts" },
        h("span", { class: "cap-part" }, h("span", { class: "sw fl-rev-sw" }), "Revenus " + money(t.rev)),
        h("span", { class: "cap-part" }, h("span", { class: "sw fl-dep-sw" }), "Dépenses " + money(t.dep)),
        h("span", { class: "cap-part" }, h("span", { class: "sw fl-inv-sw" }), "Investi " + money(t.inv))));
    } else if (lines.length > 1 || invs[i]) {
      cap.append(h("span", { class: "cap-parts" }, lines.filter((l) => l.values[i] !== 0).map((l) =>
        h("span", { class: "cap-part" }, secDot(l.sec, "sw"), `${l.sec.name} ${signed(l.values[i])}`)),
        invs[i] ? h("span", { class: "cap-part" }, h("span", { class: "sw lg-inv" }), "Investi " + money(invs[i])) : null));
    }
  };
  bk.forEach((b, i) => {
    const hit = s("rect", { class: "bar-hit", x: x(i) - band / 2, y: 0, width: band, height: H, tabindex: 0, role: "button", "aria-label": `${b.long} : ${signed(total[i])}` });
    hit.addEventListener("click", () => show(i));
    hit.addEventListener("focus", () => show(i));
    hit.addEventListener("mouseenter", () => show(i));
    svg.append(hit);
  });
  const sel = bk.findIndex((b) => b.sel || b.cur);
  show(sel >= 0 ? sel : live.length ? live[live.length - 1] : 0);
  const legend = flows
    ? h("div", { class: "legend" },
      h("span", { class: "lg" }, h("span", { class: "lg-line" }), "Net"),
      h("span", { class: "lg" }, h("span", { class: "sw fl-rev-sw" }), "Revenus"),
      h("span", { class: "lg" }, h("span", { class: "sw fl-dep-sw" }), "Dépenses"),
      h("span", { class: "lg" }, h("span", { class: "sw fl-inv-sw" }), "Investi"))
    : lines.length ? h("div", { class: "legend" },
      h("span", { class: "lg" }, h("span", { class: "lg-line" }), "Total net"),
      showInv ? h("span", { class: "lg" }, h("span", { class: "lg-line lg-inv" }), "Investi") : null,
      lines.map((l) => h("span", { class: "lg" }, secDot(l.sec, "sw"), l.sec.name))) : null;
  // Glisser le graphique : période précédente ou suivante, comme les flèches.
  let card = null, sx = null, sy = 0;
  svg.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  svg.addEventListener("touchend", (e) => {
    if (sx === null || gran === "all") return;
    const tt = e.changedTouches[0], dx = tt.clientX - sx, dy = tt.clientY - sy;
    sx = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) { if (dx > 0) { offset--; render("right"); } else if (offset < 0) { offset++; render("left"); } }
  }, { passive: true });
  const title = h("h2", { text: chartTitle() });
  const tools = h("div", { class: "ch-tools" }, big ? null : h("button", { type: "button", class: "round ch-expand", "aria-label": "Afficher le graphique en grand", onclick: () => chartFull(scopeOps0, parts) }, expandIcon()));
  if (!big) { title.classList.add("ch-title"); title.addEventListener("click", () => chartFull(scopeOps0, parts)); }
  card = h("section", { class: "card chart" + (big ? " chart-big" : "") + (enter ? " ch-in-" + enter : "") },
    h("div", { class: "card-head" }, title, tools), svg, legend, cap);
  return card;
}

// ---------- Tes activités, rangées par catégorie ----------
const KIND_GROUPS = [["service", "Activités de service"], ["revente", "Achat-revente"], ["perso", "Dépenses perso"]];
function activitiesTable(scopeOps) {
  const secs = liveSecs();
  if (!secs.length) return null;
  const ops = scopeOps.filter(inPeriod);
  const card = h("section", { class: "card acts-table" },
    h("div", { class: "card-head" }, h("h2", { text: "Tes activités" }), h("span", { class: "muted small", text: capFirst(periodTitle()) })));
  const cell = (label, v, cls) => h("span", { class: "at-cell" }, h("span", { class: "at-lab", text: label }), h("span", { class: "at-val num " + (cls || ""), text: v }));
  const out = (c) => (c ? "−" + money(c) : money(0));
  const T = { rev: 0, dep: 0, inv: 0, urs: 0 };
  // Activités sans mouvement sur la période : une seule ligne, sauf les principales et les épinglées.
  const moving = new Set([...ops.map((o) => o.sectionId), ...secs.filter((x) => x.premium || x.pinned).map((x) => x.id)]);
  const idle = secs.filter((x) => !moving.has(x.id));
  for (const [k, title] of KIND_GROUPS) {
    const list = secs.filter((x) => x.kind === k && moving.has(x.id));
    if (!list.length) continue;
    card.append(h("h3", { class: "at-group", text: title }));
    for (const sec of list) {
      const so = ops.filter((o) => o.sectionId === sec.id), t = totals(so), urs = urssafOf(so), net = t.net - urs;
      T.rev += t.rev; T.dep += t.dep; T.inv += t.inv; T.urs += urs;
      const row = activityButton(sec, "at-row", [
        h("span", { class: "at-head" }, secDot(sec), h("span", { class: "at-name", text: sec.name }), sec.pinned ? pinIcon() : null, pauseTag(sec),
          h("span", { class: "at-net num " + tone(net) }, arrowOf(net) + signed(net), h("span", { class: "at-netlab", text: " net" }))),
        h("span", { class: "at-cells" + (k === "perso" ? " two" : everTaxed(sec) ? "" : " three") },
          k === "perso" ? null : cell("Revenus", money(t.rev)),
          cell("Dépenses", out(t.dep)),
          cell("Investi", out(t.inv)),
          k !== "perso" && everTaxed(sec) ? cell("URSSAF", out(urs)) : null)], "from-right");
      if (sec.premium && PREMIUM[sec.premium]) { row.classList.add("premium"); row.style.setProperty("--premium", PREMIUM[sec.premium].grad); }
      card.append(row);
    }
  }
  if (idle.length) card.append(h("p", { class: "at-idle" }, h("span", { class: "at-idle-lab", text: "Sans mouvement : " }),
    idle.map((sec, i) => [activityButton(sec, "at-idle-link", [secDot(sec), h("span", { text: sec.name + (pauseState(sec) && pauseState(sec).now ? " (en pause)" : "") })], "from-right"), i < idle.length - 1 ? ", " : ""]).flat()));
  const net = T.rev - T.dep - T.inv - T.urs;
  card.append(h("div", { class: "at-row at-total" },
    h("span", { class: "at-head" }, h("span", { class: "at-name", text: "Total" }),
      h("span", { class: "at-net num " + tone(net) }, arrowOf(net) + signed(net), h("span", { class: "at-netlab", text: " net" }))),
    h("span", { class: "at-cells" }, cell("Revenus", money(T.rev)), cell("Dépenses", out(T.dep)), cell("Investi", out(T.inv)), cell("URSSAF", out(T.urs)))));
  card.append(tip("info", "Comment c'est calculé", "Net = ce qui arrive sur ton compte : revenus − dépenses − investi − URSSAF (et impôt libératoire si tu l'as activé). L'URSSAF ne touche que les activités qui y sont soumises, avec le taux en vigueur à la date de chaque revenu. La TVA ne compte pas : en micro-entreprise sous les seuils, tu n'en factures pas."));
  return card;
}

// ---------- Objectifs : combien mettre de côté sur chaque bénéfice ----------
// Ce qui te reste en moyenne par mois (bénéfice − URSSAF) : 3 derniers mois, sinon le mois en cours extrapolé.
function avgMonthlyLeft() {
  const vals = [];
  for (let off = -3; off <= -1; off++) {
    const r = monthRange(off), o = between(data.ops, r.from, r.to);
    if (o.length) vals.push(totals(o).net - urssafOf(o));
  }
  if (vals.length) return Math.round(vals.reduce((a, v) => a + v, 0) / vals.length);
  const r = monthRange(0), o = between(data.ops, r.from, todayISO());
  if (!o.length) return 0;
  const d = new Date(), dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return Math.round(((totals(o).net - urssafOf(o)) * dim) / Math.max(7, d.getDate()));
}
function goalPlan() {
  const items = data.goals.map((g) => ({ g, st: goalStats(g) })).filter((x) => x.st.left > 0 && x.st.days >= 0).map((x) => ({ g: x.g, need: x.st.perMonth, share: 0 }));
  if (!items.length) return null;
  const avg = avgMonthlyLeft();
  if (avg <= 0) return { avg, items, totalShare: 0, none: true };
  items.forEach((it) => { it.share = it.need / avg; });
  return { avg, items, totalShare: items.reduce((a, it) => a + it.share, 0) };
}
// Répartit un bénéfice entre les objectifs (rien sous 1 €).
function goalSplit(profit) {
  const plan = goalPlan();
  if (!plan || plan.none || profit <= 0) return [];
  const k = Math.max(1, plan.totalShare);
  return plan.items.map((it) => ({ g: it.g, cents: Math.round((profit * it.share) / k) })).filter((x) => x.cents >= 100);
}
// Marge habituelle de l'activité (90 derniers jours) : estime le bénéfice d'un revenu.
function secMargin(sec) {
  const from = new Date(); from.setDate(from.getDate() - 90);
  const t = totals(between(opsOf(sec.id), isoOf(from), todayISO()));
  return t.rev > 0 ? Math.min(1, Math.max(0, t.net / t.rev)) : 1;
}
function goalTip(op) {
  const sec = sectionById(op.sectionId);
  if (!sec || op.type !== "rev") return "";
  const profit = Math.round(op.cents * (1 - rateAt(sec, op.date) / 100) * secMargin(sec));
  const parts = goalSplit(profit);
  return parts.length ? "Mets de côté : " + parts.map((x) => `${x.g.name} ${money(x.cents)}`).join(", ") : "";
}
function goalPlanCard() {
  const plan = goalPlan();
  if (!plan) return null;
  const card = h("section", { class: "card gplan" }, h("div", { class: "card-head" }, h("h2", { text: "Sur chaque bénéfice de 100 €" })));
  if (plan.none) { card.append(tip("warn", "Pas encore de bénéfice", "Saisis tes revenus et tes dépenses : l'appli calculera la part de chaque objectif sur chaque bénéfice.")); return card; }
  const k = Math.max(1, plan.totalShare);
  const rows = plan.items.map((it) => ({ it, per100: Math.round((10000 * it.share) / k) })).filter((x) => x.per100 >= 100);
  card.append(h("div", { class: "gp-rows" }, rows.map(({ it, per100 }) => h("div", { class: "gp-row" }, goalDot(it.g),
    h("span", { class: "gp-name", text: it.g.name }), h("span", { class: "muted small", text: `${money(it.need)}/mois` }),
    h("strong", { class: "num", text: money(per100) })))));
  const pct = Math.round(plan.totalShare * 100);
  if (plan.totalShare > 1) {
    const miss = plan.items.reduce((a, it) => a + it.need, 0) - plan.avg;
    card.append(tip("warn", "Trop ambitieux à ce rythme", `Tes objectifs demandent ${pct} % de ce qui te reste en moyenne (${money(plan.avg)} par mois). Il manque ${money(miss)} par mois. Repousse une date, baisse un montant ou augmente tes revenus.`));
  } else card.append(tip("info", `Tenable : ${pct} % de ton reste`, `Calculé sur ce qui te reste en moyenne : ${money(plan.avg)} par mois après dépenses et URSSAF. Recalculé à chaque opération : si tes revenus baissent, la part de chaque objectif augmente.`));
  return card;
}

// ---------- Menu ----------
let menuActsOpen = false;
function openMenu() {
  if (!menu.open) menuActsOpen = false; // à chaque ouverture, les activités sont repliées
  const r = currentRoute();
  const meta = menuMeta();
  const link = (href, label, current, extra, cls, m) => h("a", { href, class: "m-item" + (cls ? " " + cls : ""),
    "aria-current": current ? "page" : null, onclick: () => { navDir = "fade"; menu.close(); } }, extra || null, h("span", { class: "m-label", text: label }), m ? h("span", { class: "m-meta num", text: m }) : null);
  const acts = liveSecs().map((sec) => {
    const b = activityButton(sec, "m-item m-sub", [secDot(sec), h("span", { text: sec.name }), sec.pinned ? pinIcon() : null], "fade");
    if (r.page === "act" && r.sec.id === sec.id) b.setAttribute("aria-current", "page");
    return b;
  });
  const subs = h("div", { class: "m-subs", id: "m-subs", hidden: !menuActsOpen },
    acts, h("p", { class: "m-tip", text: "Appui long sur une activité pour ses options." }));
  const chev = h("button", { type: "button", class: "m-chev", "aria-controls": "m-subs", "aria-expanded": String(menuActsOpen), "aria-label": "Afficher mes activités" }, chevIcon());
  const toggle = () => {
    menuActsOpen = !menuActsOpen;
    subs.hidden = !menuActsOpen;
    chev.setAttribute("aria-expanded", String(menuActsOpen));
    if (menuActsOpen && !REDUCED) { subs.classList.remove("open-anim"); void subs.offsetWidth; subs.classList.add("open-anim"); }
  };
  chev.addEventListener("click", toggle);
  const actLink = link("#/activites", "Activités", r.page === "activites", ic("acts"), null, meta.acts);
  longPress(actLink, toggle);
  const pend = data.pending.length;
  const taxed = data.sections.some(everTaxed);
  menu.replaceChildren(h("nav", { class: "drawer", "aria-label": "Menu" },
    h("div", { class: "drawer-head" },
      h("span", { class: "drawer-title", text: "Mes comptes" }),
      h("button", { type: "button", class: "round", "aria-label": "Fermer le menu", text: "✕", onclick: () => closeMenuSoft() })),
    h("button", { type: "button", class: "m-search", onclick: () => { menu.close(); searchSheet(); } }, ic("search", 18), h("span", { text: "Rechercher" })),
    dashLink(r.page === "dash"),
    h("div", { class: "m-group", role: "group", "aria-label": "Mon argent" },
      h("div", { class: "m-row" }, actLink, chev),
      subs,
      link("#/depenses", "Dépenses du quotidien", r.page === "depenses", ic("daily"), null, meta.daily),
      link("#/recurrent", "Récurrent", r.page === "recurrent", ic("rec"), null, meta.rec),
      link("#/cagnotte", "Cagnotte", r.page === "cagnotte", ic("jar"), null, meta.jar),
      link("#/objectifs", "Objectifs", r.page === "objectifs", ic("goal"), null, meta.goal)),
    h("div", { class: "m-group", role: "group", "aria-label": "Organisation" },
      link("#/calendrier", "Calendrier et agenda", r.page === "calendrier", ic("cal"), null, meta.cal),
      link("#/notes", "Notes", r.page === "notes", ic("note"), null, meta.note)),
    h("div", { class: "m-group m-duo", role: "group", "aria-label": "Analyse et conseil" },
      link("#/analyse", "Analyse", r.page === "analyse", h("span", { class: "m-ico", "aria-hidden": "true", text: "✦" }), "m-analyse"),
      link("#/conseils", "Conseils", r.page === "conseils", chatIcon(), "m-advisor")),
    taxed ? h("div", { class: "m-group", role: "group", "aria-label": "Cotisations" }, link("#/urssaf", "URSSAF", r.page === "urssaf", ic("bank"), null, meta.urssaf)) : null,
    h("div", { class: "drawer-foot" },
      h("div", { class: "m-foot-row" },
        h("a", { href: "#/sauvegarde", class: "m-pill", "aria-current": r.page === "sauvegarde" ? "page" : null, onclick: () => { navDir = "fade"; menu.close(); } }, ic("gear", 18), h("span", { text: "Réglages" })),
        trashButton(),
        h("button", { type: "button", class: "btn primary m-new", text: "+ Opération",
          onclick: () => { menu.close(); opSheet(null, r.page === "act" ? r.sec.id : null); } })),
      h("p", { class: "m-version", text: "Version " + VERSION + (pend ? `, ${pend} paiement${pend > 1 ? "s" : ""} à clarifier` : "") }))));
  if (!menu.open) menu.showModal();
}
menu.addEventListener("close", () => { menu.classList.remove("drag", "settled", "closing"); menu.style.transform = ""; menu.style.transition = ""; menu.style.removeProperty("--bd"); });
// Fermer par la croix ou en touchant à côté : le menu repart vers la gauche au lieu de disparaître d'un coup.
function closeMenuSoft() {
  if (!menu.open || menu.classList.contains("closing")) return;
  if (REDUCED) { menu.close(); return; }
  menu.classList.add("settled", "closing");
  menu.style.transition = "transform .3s cubic-bezier(.32,.72,0,1)";
  menu.style.transform = `translate3d(${-(menu.offsetWidth + 8)}px,0,0)`;
  menu.style.setProperty("--bd", "0");
  setTimeout(() => menu.close(), 300);
}

// ---------- Gestes : glisser entre les pages, tirer le menu depuis le bord gauche ----------
// Comme sur l'iPhone : la page suivante est déjà là, collée à la page actuelle, et suit le doigt.
// Le geste choisit un sens (horizontal ou vertical) dès les premiers millimètres : jamais les deux à la fois.
const EDGE = 26;
let gst = null, skipRender = false, dataVer = 0;
function routeOf(hash) {
  const parts = String(hash).replace(/^#\/?/, "").split("/");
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
const isFloat = (el) => el && el.classList && el.classList.contains("fab-zone");
function buildView(r) {
  const views = { dash: dashView, activites: activitiesView, recurrent: recurringView, calendrier: calendarView,
    objectifs: goalsView, urssaf: urssafView, notes: notesView, analyse: analysisView, sauvegarde: backupView, corbeille: trashView, depenses: dailyView, cagnotte: cagnotteView, conseils: conseilsView };
  return (r.page === "act" ? activityView(r.sec, r.tab) : views[r.page]()).filter(Boolean);
}
function floatBox() {
  let f = document.getElementById("float");
  if (!f) { f = h("div", { id: "float" }); document.body.append(f); }
  return f;
}
// Navigation sans historique : l'iPhone n'a plus de « page précédente » à afficher quand on glisse depuis le bord.
function navTo(hash) {
  if (location.hash === hash || (hash === "#/" && (location.hash === "" || location.hash === "#"))) render(navDir || "fade");
  else location.replace(hash);
}
document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey) return;
  const a = e.target.closest && e.target.closest("a[href^='#']");
  if (!a || a.target) return;
  e.preventDefault();
  navTo(a.getAttribute("href"));
});

// Pages voisines préparées à l'avance : au moment de glisser, elles sont déjà là.
let peekCache = {};
function buildPeek(target, dir) {
  const saved = lastHero;
  const kids = buildView(routeOf(target));
  lastHero = saved;
  const floats = kids.filter(isFloat);
  const main = h("main", { class: "peek-main" }, kids.filter((k) => !isFloat(k)));
  const box = h("div", { class: "peek", "aria-hidden": "true" }, main);
  box.style.transform = `translate3d(${dir * (window.innerWidth + 40)}px,0,0)`;
  box.style.visibility = "hidden";
  document.body.append(box);
  return { target, box, main, floats, ver: dataVer };
}
function dropPeeks() { for (const k of Object.keys(peekCache)) { const p = peekCache[k]; if (p) p.box.remove(); } peekCache = {}; }
let peekTimer = 0;
function schedulePeeks() {
  clearTimeout(peekTimer);
  dropPeeks();
  if (!swipePage()) return;
  try { if (localStorage.getItem("monAppli.noPeek")) return; } catch (e) {}
  peekTimer = setTimeout(() => {
    if (gst || sheet.open || menu.open || document.getElementById("lock")) return;
    for (const dir of [1, -1]) { const t = swipeTarget(dir); if (t) peekCache[dir] = buildPeek(t, dir); }
  }, 450);
}
function peekFor(g, dir) {
  if (g.peeks[dir] !== undefined) return g.peeks[dir];
  const target = swipeTarget(dir);
  if (!target) return (g.peeks[dir] = null);
  const c = peekCache[dir];
  if (c && c.target === target && c.ver === dataVer) { delete peekCache[dir]; return (g.peeks[dir] = c); }
  return (g.peeks[dir] = buildPeek(target, dir));
}
function clearPeeks(g) { for (const k of Object.keys(g.peeks || {})) { const p = g.peeks[k]; if (p) p.box.remove(); } g.peeks = {}; }
function adoptPeek(g, p) {
  // La page qui arrive devient la vraie page telle quelle : pas de rechargement, pas de saut.
  skipRender = true;
  location.replace(p.target);
  lastHash = p.target;
  app.style.transition = "none"; app.style.transform = "";
  app.classList.remove("in-left", "in-right", "in-fade", "in-from-left", "in-from-right", "is-analyse");
  window.scrollTo(0, 0);
  app.replaceChildren(...Array.from(p.main.childNodes));
  floatBox().replaceChildren(...p.floats);
  clearPeeks(g);
  document.body.classList.remove("gesturing");
  requestAnimationFrame(() => { app.style.transition = ""; });
  schedulePeeks();
}
const EASE = "cubic-bezier(.22,.9,.28,1)";
document.addEventListener("touchstart", (e) => {
  gst = null;
  if (e.touches.length !== 1 || sheet.open || document.getElementById("lock") || document.querySelector("dialog.ask[open]")) return;
  const t = e.touches[0], base = { x: t.clientX, y: t.clientY, lx: t.clientX, lt: performance.now(), v: 0, axis: null, raf: 0, dx: 0 };
  if (e.target.closest && e.target.closest(".reo-handle, input, textarea, select")) return;
  if (menu.open) { if (e.target.closest && e.target.closest("#menu") && !e.target.closest(".m-ctx")) gst = { ...base, kind: "menu" }; return; }
  const onAct = currentRoute().page === "act";
  if (t.clientX <= EDGE && !onAct) { gst = { ...base, kind: "edge" }; return; }
  if (!swipePage() || e.target.closest(".tabs, .chips, .chart svg, .ch-switch, .ag-week")) return;
  gst = { ...base, kind: "page" };
}, { passive: true });
document.addEventListener("touchmove", (e) => {
  const g = gst;
  if (!g) return;
  const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y, now = performance.now();
  if (!g.axis) {
    if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
    g.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    if (g.axis === "y" || (g.kind === "edge" && dx < 0) || (g.kind === "menu" && dx > 0)) { gst = null; return; }
    // Sur le dashboard il n'y a rien à gauche : glisser vers la droite ouvre le menu.
    if (g.kind === "page" && dx > 0 && currentRoute().page === "dash") g.kind = "edge";
    startDrag(g);
  }
  if (e.cancelable) e.preventDefault();
  if (now - g.lt > 4) { g.v = 0.6 * ((t.clientX - g.lx) / (now - g.lt)) + 0.4 * g.v; g.lx = t.clientX; g.lt = now; }
  g.dx = dx;
  // Une seule mise à jour par image affichée : le geste suit l'écran sans à-coups.
  if (!g.raf) g.raf = requestAnimationFrame(() => { g.raf = 0; moveDrag(g, g.dx); });
}, { passive: false });
const finishTouch = (cancel, e) => {
  const g = gst; gst = null;
  if (!g || g.axis !== "x") return;
  const ct = e && e.changedTouches && e.changedTouches[0];
  if (ct && !cancel) g.dx = ct.clientX - g.x; // position finale du doigt
  if (g.raf) { cancelAnimationFrame(g.raf); g.raf = 0; }
  moveDrag(g, g.dx);
  if (cancel) g.v = 0;
  endDrag(g, cancel);
};
document.addEventListener("touchend", (e) => finishTouch(false, e), { passive: true });
document.addEventListener("touchcancel", (e) => finishTouch(true, e), { passive: true });
function startDrag(g) {
  g.W = window.innerWidth;
  document.body.classList.add("gesturing");
  if (g.kind === "page") {
    app.classList.remove("in-left", "in-right", "in-fade", "in-from-left", "in-from-right");
    app.style.transition = "none";
    g.peeks = {};
  } else {
    if (g.kind === "edge") openMenu();
    menu.classList.add("drag");
    menu.style.transition = "none";
    g.mw = menu.getBoundingClientRect().width || Math.min(g.W * 0.84, 320);
    if (g.kind === "edge") menu.style.transform = `translate3d(${-g.mw}px,0,0)`;
  }
}
function moveDrag(g, dx) {
  if (g.kind === "page") {
    const dir = dx < 0 ? 1 : -1, p = peekFor(g, dir), other = g.peeks[-dir];
    if (other) other.box.style.visibility = "hidden";
    const d = p ? dx : dx * 0.22; // résistance quand il n'y a rien de ce côté
    app.style.transform = `translate3d(${d}px,0,0)`;
    if (p) { p.box.style.visibility = "visible"; p.box.style.transition = "none"; p.box.style.transform = `translate3d(${d + dir * g.W}px,0,0)`; }
    g.d = d; g.dir = dir;
  } else {
    const off = g.kind === "edge" ? Math.min(0, -g.mw + dx) : Math.min(0, dx);
    menu.style.transform = `translate3d(${off}px,0,0)`;
    menu.style.setProperty("--bd", String(Math.max(0, 1 + off / g.mw)));
    g.off = off;
  }
}
function endDrag(g, cancel) {
  const done = () => document.body.classList.remove("gesturing");
  if (g.kind === "page") {
    const p = g.peeks && g.peeks[g.dir], W = g.W;
    const fast = Math.abs(g.v) > 0.35 && Math.sign(g.v) === -g.dir && Math.abs(g.d) > 20;
    const commit = !cancel && p && (Math.abs(g.d) > W * 0.28 || fast);
    const left = commit ? W - Math.abs(g.d) : Math.abs(g.d);
    const dur = REDUCED ? 0 : Math.round(Math.max(160, Math.min(300, left / Math.max(1.4, Math.abs(g.v) * 1.1))));
    const tr = `transform ${dur}ms ${EASE}`;
    if (commit) {
      app.style.transition = tr; p.box.style.transition = tr;
      app.style.transform = `translate3d(${-g.dir * W}px,0,0)`;
      p.box.style.transform = "translate3d(0,0,0)";
      setTimeout(() => adoptPeek(g, p), dur + 16);
    } else {
      app.style.transition = tr; app.style.transform = "";
      for (const k of Object.keys(g.peeks || {})) { const q = g.peeks[k]; if (q) { q.box.style.transition = tr; q.box.style.transform = `translate3d(${Number(k) * W}px,0,0)`; } }
      setTimeout(() => {
        app.style.transition = "";
        // Les pages préparées repartent en réserve pour le prochain glissement.
        for (const k of Object.keys(g.peeks || {})) { const q = g.peeks[k]; if (q) { q.box.style.visibility = "hidden"; if (q.ver === dataVer && !peekCache[k]) peekCache[k] = q; else q.box.remove(); } }
        g.peeks = {};
        done();
      }, dur + 20);
    }
    return;
  }
  const w = g.mw, opening = g.kind === "edge";
  const keepOpen = opening ? (!cancel && (g.off > -w * 0.65 || g.v > 0.3)) : !(g.off < -w * 0.3 || g.v < -0.3);
  const dist = keepOpen ? Math.abs(g.off) : w + g.off;
  const dur = REDUCED ? 0 : Math.round(Math.max(150, Math.min(280, dist / Math.max(1.4, Math.abs(g.v) * 1.1))));
  menu.style.transition = `transform ${dur}ms ${EASE}`;
  if (keepOpen) {
    menu.style.transform = "translate3d(0,0,0)";
    menu.style.setProperty("--bd", "1");
    // On ne rejoue pas l'animation d'ouverture : c'est elle qui faisait réapparaître la page derrière.
    setTimeout(() => { menu.classList.add("settled"); menu.classList.remove("drag"); menu.style.transform = ""; menu.style.transition = ""; done(); }, dur + 10);
  } else {
    menu.style.transform = `translate3d(${-w - 8}px,0,0)`;
    menu.style.setProperty("--bd", "0");
    setTimeout(() => { menu.close(); done(); }, dur);
  }
}

// ---------- Verrouillage : code à 4 chiffres et Face ID ----------
// Le code est haché (PBKDF2), jamais stocké en clair. Face ID passe par le trousseau de l'iPhone (WebAuthn) :
// l'appli ne voit jamais ton visage, elle reçoit seulement « c'est bien toi ».
const LOCK_KEY = "monAppli.lock";
const b64e = (u8) => btoa(String.fromCharCode(...u8));
const b64d = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
function lockCfg() {
  try { const x = JSON.parse(localStorage.getItem(LOCK_KEY)); if (x && typeof x.salt === "string" && typeof x.hash === "string") return x; } catch (e) {}
  return null;
}
function setLockCfg(x) {
  try { if (x) localStorage.setItem(LOCK_KEY, JSON.stringify(x)); else localStorage.removeItem(LOCK_KEY); return true; } catch (e) { return false; }
}
async function pinHash(pin, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: b64d(salt), iterations: 210000 }, key, 256);
  return b64e(new Uint8Array(bits));
}
function sameStr(a, b) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
const weakPin = (v) => /^(\d)\1{3}$/.test(v) || "01234567890".includes(v) || "09876543210".includes(v);
function pinPad({ title, sub, extra, onDone }) {
  let val = "", busy = false;
  const dots = h("div", { class: "pin-dots", "aria-hidden": "true" }, [0, 1, 2, 3].map(() => h("span")));
  const live = h("p", { class: "pin-sub", "aria-live": "polite", text: sub });
  const paint = () => dots.querySelectorAll("span").forEach((d, i) => d.classList.toggle("on", i < val.length));
  const digit = async (k) => {
    if (busy || val.length >= 4) return;
    val += k; paint();
    if (val.length === 4) { busy = true; const v = val; await new Promise((r) => setTimeout(r, 140)); try { await onDone(v); } finally { busy = false; } }
  };
  const del = () => { if (!busy) { val = val.slice(0, -1); paint(); } };
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "x", "0", "del"];
  const pad = h("div", { class: "keypad" }, keys.map((k) => k === "x" ? (extra || h("span")) : k === "del"
    ? h("button", { type: "button", class: "key key-del", "aria-label": "Effacer un chiffre", onclick: del }, delIcon())
    : h("button", { type: "button", class: "key", text: k, onclick: () => digit(k) })));
  return {
    el: h("div", { class: "pinpad" }, h("h2", { class: "pin-title", text: title }), live, dots, pad),
    reset: () => { val = ""; paint(); },
    shake: () => { dots.classList.remove("shake"); void dots.offsetWidth; dots.classList.add("shake"); },
    say: (t, cls) => { live.textContent = t; live.className = "pin-sub " + (cls || ""); },
    key: (e) => { if (/^\d$/.test(e.key)) digit(e.key); else if (e.key === "Backspace") del(); },
  };
}
async function faceIdAvailable() {
  try { return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch (e) { return false; }
}
async function faceIdSetup() {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: rand(32), rp: { name: "Mes comptes", id: location.hostname },
    user: { id: rand(16), name: "mes-comptes", displayName: "Mes comptes" },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
    timeout: 60000, attestation: "none" } });
  const c = lockCfg();
  if (!c || !cred) throw new Error("annulé");
  c.cred = b64e(new Uint8Array(cred.rawId));
  setLockCfg(c);
}
async function faceIdCheck(c) {
  // Jamais de fenêtre Face ID / clé d'accès si Face ID n'a pas été activé dans l'appli.
  if (!c || !c.cred) throw new Error("Face ID non activé");
  const r = await navigator.credentials.get({ publicKey: { challenge: rand(32), rpId: location.hostname,
    allowCredentials: [{ type: "public-key", id: b64d(c.cred), transports: ["internal"] }], userVerification: "required", timeout: 60000 } });
  if (!r) throw new Error("annulé");
}
let hiddenAt = 0;
function showLock(auto) {
  if (encOn()) return showEncLock(auto);
  const cfg = lockCfg();
  if (!cfg) return false;
  if (document.getElementById("lock")) return true;
  closeSheet(); if (menu.open) menu.close();
  app.replaceChildren(); floatBox().replaceChildren();
  let box = null;
  const fid = cfg.cred ? h("button", { type: "button", class: "key key-fid", "aria-label": "Déverrouiller avec Face ID", onclick: () => tryFace(false) }, faceIcon()) : null;
  const pad = pinPad({ title: "Mes comptes", sub: "Entre ton code", extra: fid, onDone: check });
  const onKey = (e) => pad.key(e);
  document.addEventListener("keydown", onKey);
  function done() {
    document.removeEventListener("keydown", onKey);
    box.classList.add("out");
    setTimeout(() => box.remove(), 280);
    box.removeAttribute("id");
    document.body.classList.remove("veiled");
    render("fade");
  }
  async function check(pin) {
    const c = lockCfg();
    if (!c) return done();
    const now = Date.now();
    if (c.until && now < c.until) { pad.reset(); pad.say(`Trop d'essais. Réessaie dans ${Math.ceil((c.until - now) / 1000)} secondes.`, "loss"); return; }
    if (sameStr(await pinHash(pin, c.salt), c.hash)) { c.fails = 0; c.until = 0; setLockCfg(c); return done(); }
    c.fails = (c.fails || 0) + 1;
    if (c.fails >= 5) c.until = now + Math.min(15 * 60000, 30000 * 2 ** (c.fails - 5));
    setLockCfg(c);
    pad.shake(); pad.reset();
    pad.say(c.fails >= 5 ? `Code incorrect. Attends ${Math.ceil((c.until - now) / 1000)} secondes.` : "Code incorrect", "loss");
  }
  const forgot = h("button", { type: "button", class: "link lock-forgot", text: "Code oublié ?", onclick: forgotPin });
  // Comme une appli iPhone sécurisée : Face ID d'abord, le code reste derrière en secours.
  const faceMsg = h("p", { class: "face-msg", "aria-live": "polite", text: "Touche l'écran pour utiliser Face ID" });
  const showPad = () => { box.classList.add("pad-on"); faceMsg.textContent = ""; };
  const faceView = cfg.cred ? h("div", { class: "face-view" },
    h("button", { type: "button", class: "face-big", "aria-label": "Déverrouiller avec Face ID", onclick: () => tryFace(false) }, faceIcon(64)),
    h("p", { class: "face-title", text: "Mes comptes" }), faceMsg,
    h("button", { type: "button", class: "link face-code", text: "Saisir le code", onclick: showPad })) : null;
  box = h("div", { id: "lock", class: "lockscreen" + (cfg.cred ? " face-first" : " pad-on"), role: "dialog", "aria-modal": "true", "aria-label": "Appli verrouillée" },
    faceView,
    h("div", { class: "pad-view" }, h("img", { class: "lock-logo", src: "logo-192.png", alt: "" }), pad.el, forgot));
  if (faceView) faceView.addEventListener("click", (e) => { if (!e.target.closest("button")) tryFace(false); });
  async function tryFace(silent) {
    faceMsg.textContent = "Face ID…";
    try { await faceIdCheck(lockCfg()); done(); }
    catch (e) {
      faceMsg.textContent = silent ? "Touche l'écran pour utiliser Face ID" : "Face ID n'a pas reconnu. Touche pour réessayer.";
      if (!silent) pad.say("Face ID n'a pas fonctionné. Entre ton code.", "loss");
    }
  }
  if (cfg.cred) box.tryFace = tryFace;
  document.body.append(box);
  if (cfg.cred && auto) setTimeout(() => tryFace(true), 250);
  return true;
}
async function forgotPin() {
  if (!(await ask({ title: "Code oublié", text: "Sans ton code, la seule solution est d'effacer toutes les données de cet appareil, puis de restaurer une sauvegarde iCloud. Écris EFFACER pour confirmer.", ok: "Tout effacer", typeToConfirm: "EFFACER" }))) return;
  try { for (const k of [KEY, LOCK_KEY, ENC_KEY, ENC_CFG, AI_KEY, CHAT_KEY]) localStorage.removeItem(k); } catch (e) {}
  try { await idbClear(); } catch (e) {}
  location.reload();
}
// Comme une appli de banque : dès que l'appli passe en arrière-plan (téléphone verrouillé, autre appli),
// elle se verrouille. Exception : quand c'est l'appli elle-même qui ouvre un partage, un fichier ou un lien.
let lockHoldUntil = 0;
function lockHold(ms) { lockHoldUntil = Date.now() + (ms || 120000); }
document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("a[target=_blank], input[type=file], label.file")) lockHold(); }, true);
document.addEventListener("visibilitychange", () => {
  if (!lockCfg() && !encOn()) return;
  if (document.visibilityState === "hidden") {
    hiddenAt = Date.now();
    document.body.classList.add("veiled");
    if (Date.now() > lockHoldUntil && !document.getElementById("lock")) showLock(false);
  } else {
    const lk = document.getElementById("lock");
    if (lk) { if (lk.tryFace && (encOn() || (lockCfg() && lockCfg().cred))) lk.tryFace(true); }
    else if (hiddenAt && Date.now() - hiddenAt > 60000) showLock(true);
    else document.body.classList.remove("veiled");
    lockHoldUntil = 0;
  }
});
// Réglage : feuille avec le pavé numérique (choisir, vérifier ou changer le code).
function padSheet(title, sub, onDone) {
  const pad = pinPad({ title, sub, onDone: (v) => onDone(v, pad) });
  const onKey = (e) => pad.key(e);
  document.addEventListener("keydown", onKey);
  sheet.addEventListener("close", () => document.removeEventListener("keydown", onKey), { once: true });
  openSheet(h("div", { class: "pin-sheet" }, pad.el, h("div", { class: "btns sheet-close" }, h("button", { class: "btn", type: "button", text: "Annuler", onclick: closeSheet }))));
  return pad;
}
function pinSetup() {
  let first = null;
  padSheet("Choisis ton code", "4 chiffres, faciles pour toi, difficiles à deviner", async (v, pad) => {
    if (first === null) {
      if (weakPin(v)) { pad.reset(); pad.say("Trop facile à deviner : choisis-en un autre.", "loss"); return; }
      first = v; pad.reset(); pad.say("Retape le même code pour confirmer"); return;
    }
    if (v !== first) { first = null; pad.shake(); pad.reset(); pad.say("Les deux codes ne correspondent pas. Recommence.", "loss"); return; }
    const salt = b64e(rand(16)), old = lockCfg();
    if (!setLockCfg({ salt, hash: await pinHash(v, salt), fails: 0, until: 0, cred: old && old.cred ? old.cred : "" })) { pad.say("Impossible d'enregistrer le code sur cet appareil.", "loss"); return; }
    closeSheet(); render("fade"); toast(old ? "Code changé" : "Code activé");
  });
}
function pinVerify(title, then) {
  padSheet(title, "Entre ton code actuel", async (v, pad) => {
    const c = lockCfg();
    if (c && sameStr(await pinHash(v, c.salt), c.hash)) { closeSheet(); then(); return; }
    pad.shake(); pad.reset(); pad.say("Code incorrect", "loss");
  });
}
function securityCard() {
  if (encOn()) return h("section", { class: "card backup" }, h("div", { class: "card-head" }, h("h2", { text: "Verrouillage et chiffrement" })), encSection());
  const c = lockCfg();
  const card = h("section", { class: "card backup" }, h("div", { class: "card-head" }, h("h2", { text: "Verrouillage" })));
  if (!c) {
    card.append(h("p", { class: "muted small", text: "Un code à 4 chiffres, puis Face ID." }),
      h("div", { class: "btns" }, h("button", { class: "btn primary", type: "button", text: "Activer un code", onclick: pinSetup })));
  } else {
    const faceLine = h("p", { class: "small", text: c.cred ? "▲ Face ID activé." : "Face ID : pas encore activé." });
    const faceBtn = h("button", { class: "btn", type: "button", text: c.cred ? "Désactiver Face ID" : "Activer Face ID", onclick: async () => {
      const cur = lockCfg();
      if (cur.cred) { cur.cred = ""; setLockCfg(cur); render("fade"); toast("Face ID désactivé"); return; }
      if (!(await faceIdAvailable())) { faceLine.textContent = "▼ Face ID n'est pas disponible sur cet appareil ou dans ce navigateur. Ton code reste actif."; faceLine.className = "small loss"; return; }
      try { await faceIdSetup(); render("fade"); toast("Face ID activé"); }
      catch (e) { faceLine.textContent = "▼ Face ID n'a pas été activé (annulé ou refusé)."; faceLine.className = "small loss"; }
    } });
    card.append(h("p", { text: "▲ Code activé. L'appli se verrouille à l'ouverture et après 1 minute en arrière-plan." }), faceLine,
      h("div", { class: "btns" }, faceBtn,
        h("button", { class: "btn", type: "button", text: "Changer le code", onclick: () => pinVerify("Changer le code", pinSetup) }),
        h("button", { class: "btn", type: "button", text: "Verrouiller maintenant", onclick: () => showLock(false) }),
        h("button", { class: "btn danger", type: "button", text: "Désactiver le code", onclick: () => pinVerify("Désactiver le code", () => { setLockCfg(null); render("fade"); toast("Code désactivé"); }) })));
  }
  card.append(h("h3", { class: "sub-h", text: "Chiffrement" }), encSection());
  card.append(tip("info", "À quoi ça sert", "Le code empêche quelqu'un qui a ton téléphone en main d'ouvrir tes comptes. Tes données ne sont sur aucun serveur : personne ne peut y accéder à distance."));
  return card;
}

// ---------- Copies automatiques ----------
// À chaque enregistrement, une copie part dans une deuxième mémoire de l'appareil (IndexedDB), plus une copie par jour
// sur les 10 derniers jours. Si le stockage principal est vidé ou abîmé, l'appli se restaure toute seule.
let idbP = null;
function idb() {
  if (!idbP) idbP = new Promise((res, rej) => {
    try { const r = indexedDB.open("monAppli", 1); r.onupgradeneeded = () => r.result.createObjectStore("copies"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }
    catch (e) { rej(e); }
  });
  return idbP;
}
async function idbDo(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => { const tx = db.transaction("copies", mode), req = fn(tx.objectStore("copies")); tx.oncomplete = () => res(req && req.result); tx.onerror = () => rej(tx.error); });
}
const idbGet = (k) => idbDo("readonly", (st) => st.get(k));
const idbPut = (k, v) => idbDo("readwrite", (st) => st.put(v, k));
const idbKeys = () => idbDo("readonly", (st) => st.getAllKeys());
const idbDel = (k) => idbDo("readwrite", (st) => st.delete(k));
const idbClear = () => idbDo("readwrite", (st) => st.clear());
let copyTimer = null;
function scheduleCopy() {
  clearTimeout(copyTimer);
  copyTimer = setTimeout(async () => {
    try {
      if (encOn() && !dek) return;
      const json = encOn() ? JSON.stringify(await encJSON(data)) : JSON.stringify(data);
      await idbPut("latest", json);
      await idbPut("jour-" + todayISO(), json);
      const days = (await idbKeys()).map(String).filter((k) => k.startsWith("jour-")).sort();
      for (const k of days.slice(0, Math.max(0, days.length - 10))) await idbDel(k);
    } catch (e) {}
  }, 1200);
}
// Une copie peut être chiffrée (coffre activé) ou en clair (avant).
async function readCopy(k) {
  const o = JSON.parse(await idbGet(k));
  if (o && o.iv && o.ct && !o.sections) return dek ? decJSON(o) : null;
  return o;
}
function copiesCard() {
  const list = h("div", { class: "group flat" }, h("p", { class: "muted small", text: "Recherche des copies…" }));
  const card = h("section", { class: "card backup" }, h("div", { class: "card-head" }, h("h2", { text: "Copies automatiques" })),
    h("p", { text: "L'appli garde toute seule une copie de tes données à chaque modification, et une copie par jour sur 10 jours. Tu peux revenir à un jour précis en cas d'erreur." }),
    list,
    h("p", { class: "hint", text: "Ces copies restent sur ce téléphone. Si tu supprimes l'appli de l'écran d'accueil, elles partent avec : garde aussi une sauvegarde dans iCloud avec le bouton ci-dessus." }));
  idbKeys().then(async (keys) => {
    const days = keys.map(String).filter((k) => k.startsWith("jour-")).sort().reverse();
    if (!days.length) { list.replaceChildren(h("p", { class: "muted small", text: "Pas encore de copie : elle se fait dès ta prochaine modification." })); return; }
    const rows = [];
    for (const k of days) {
      let n = 0;
      try { n = ((await readCopy(k)) || {}).ops.length; } catch (e) {}
      const iso = k.slice(5);
      rows.push(h("div", { class: "row static" }, h("span", { class: "main" }, h("span", { class: "name", text: capFirst(dayName(dateOf(iso))) }),
        h("span", { class: "sub", text: `${n} opération${n > 1 ? "s" : ""}` })),
        h("button", { class: "link", type: "button", text: "Revenir à ce jour", onclick: async () => {
          if (!(await ask({ title: `Revenir au ${niceDate(iso)} ?`, text: "Tes données actuelles seront remplacées par cette copie. Fais une sauvegarde avant si tu as un doute.", ok: "Remplacer", danger: false, icon: "info" }))) return;
          try { const o = await readCopy(k); if (!o) throw new Error("illisible"); data = clean(o); loadBroken = false; save(); go("#/", "fade"); toast("Données du " + niceDate(iso) + " restaurées"); }
          catch (e) { toast("▼ Cette copie est illisible.", true); }
        } })));
    }
    list.replaceChildren(...rows);
  }).catch(() => list.replaceChildren(h("p", { class: "muted small", text: "Copies automatiques indisponibles dans ce navigateur." })));
  return card;
}

// ---------- Relevé bancaire : import local, rien n'est envoyé ----------
function decodeText(buf) {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (e) { return new TextDecoder("windows-1252").decode(buf); }
}
function parseFrNumber(t) {
  let v = String(t == null ? "" : t).replace(/[\s\u00a0\u202f€]/g, "").replace(/^\((.*)\)$/, "-$1").replace(/^\+/, "");
  if (!v) return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(v)) v = v.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(v)) v = v.replace(/,/g, "");
  else v = v.replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(v)) return null;
  const n = Math.round(Number(v) * 100);
  return Number.isFinite(n) && Math.abs(n) <= MAX_CENTS ? n : null;
}
function parseBankDate(t) {
  t = String(t == null ? "" : t).trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return isDate(`${m[1]}-${m[2]}-${m[3]}`) ? `${m[1]}-${m[2]}-${m[3]}` : null;
  m = t.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})\b/);
  if (m) { const y = m[3].length === 2 ? "20" + m[3] : m[3], iso = `${y}-${pad(+m[2])}-${pad(+m[1])}`; return +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31 ? iso : null; }
  m = t.match(/^(\d{4})(\d{2})(\d{2})/);
  if (m) return +m[2] >= 1 && +m[2] <= 12 ? `${m[1]}-${m[2]}-${m[3]}` : null;
  return null;
}
function splitCSV(text, sep) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length && rows.length < 6000; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
function parseCSVBank(text) {
  const head = text.slice(0, 4000);
  const count = (c) => head.split(c).length - 1;
  const sep = [";", "\t", ","].sort((a, b) => count(b) - count(a))[0];
  const rows = splitCSV(text, sep);
  const nm = (x) => norm(String(x || "")).trim();
  const hi = rows.findIndex((r) => r.some((c) => /date/.test(nm(c))) && r.some((c) => /montant|debit|credit|amount/.test(nm(c))));
  if (hi < 0) return null;
  const H = rows[hi].map(nm);
  const find = (re, not) => H.findIndex((c) => re.test(c) && !(not && not.test(c)));
  let iDate = find(/date/, /valeur/);
  if (iDate < 0) iDate = find(/date/);
  const iLab = find(/libelle|description|intitule|detail|label|operation|nature|tiers|beneficiaire|motif/, /date|montant|debit|credit/);
  const iAmt = find(/montant|amount/, /debit|credit/);
  const iDeb = find(/debit/), iCred = find(/credit/);
  if (iAmt < 0 && iDeb < 0 && iCred < 0) return null;
  const out = [];
  for (const r of rows.slice(hi + 1)) {
    const date = parseBankDate(r[iDate]);
    if (!date) continue;
    let cents = iAmt >= 0 ? parseFrNumber(r[iAmt]) : null;
    if (!cents) {
      const d = iDeb >= 0 ? parseFrNumber(r[iDeb]) : null, c = iCred >= 0 ? parseFrNumber(r[iCred]) : null;
      cents = d ? -Math.abs(d) : c ? Math.abs(c) : null;
    }
    if (!cents) continue;
    const label = String(iLab >= 0 ? r[iLab] : r.filter((x, j) => ![iDate, iAmt, iDeb, iCred].includes(j)).join(" ")).replace(/\s+/g, " ").trim().slice(0, 80);
    out.push({ date, cents, label });
  }
  return out;
}
function parseOFX(text) {
  const out = [];
  for (const b of text.split(/<STMTTRN>/i).slice(1, 6001)) {
    const tag = (n) => { const m = b.match(new RegExp("<" + n + ">([^<\\r\\n]*)", "i")); return m ? m[1].trim() : ""; };
    const date = parseBankDate(tag("DTPOSTED")), cents = parseFrNumber(tag("TRNAMT"));
    const label = [tag("NAME"), tag("MEMO")].filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, 80);
    if (date && cents) out.push({ date, cents, label });
  }
  return out;
}
const bankKey = (label) => norm(label).replace(/\d+/g, " ").replace(/[^a-z ]/g, " ")
  .replace(/\b(cb|carte|prlv|prelevement|sepa|vir|virement|inst|instantane|recu|emis|paiement|achat|par|de|du|le|la|les|des|en|fact|facture|x|ref|dont|frais)\b/g, " ")
  .replace(/\s+/g, " ").trim().split(" ").slice(0, 3).join(" ");
const lineHash = (t) => t.date + "|" + t.cents + "|" + norm(t.label).replace(/[^a-z0-9]/g, "").slice(0, 40);
function bankGuess(t) {
  const key = bankKey(t.label), live = liveSecs();
  const rule = key ? data.bankRules.find((r) => r.key === key) : null;
  const sec0 = (k) => live.find((x) => x.kind === k);
  if (rule && rule.act === "ignore") return { include: false, ignore: true, sectionId: (sec0("perso") || live[0]).id, type: t.cents < 0 ? "dep" : "rev", key };
  if (rule && sectionById(rule.sectionId) && !sectionById(rule.sectionId).archived) return { include: true, sectionId: rule.sectionId, type: rule.type, key, fromRule: true };
  const lab = norm(t.label);
  const named = live.find((x) => norm(x.name).length > 2 && lab.includes(norm(x.name)));
  if (named) return { include: true, sectionId: named.id, type: t.cents < 0 ? (named.kind === "revente" ? "inv" : "dep") : "rev", key };
  if (t.cents < 0) return { include: true, sectionId: (sec0("perso") || live[0]).id, type: "dep", key };
  return { include: false, sectionId: (live.find((x) => x.kind !== "perso") || live[0]).id, type: "rev", key, unsure: true };
}
async function bankImport(ev) {
  const f = ev.target.files[0];
  ev.target.value = "";
  if (!f) return;
  if (!liveSecs().length) { alert("Crée d'abord tes activités (au moins « Dépenses perso ») pour ranger les opérations du relevé."); return; }
  if (f.size > MAX_IMPORT_BYTES) { alert("Ce fichier est trop gros pour un relevé."); return; }
  const text = decodeText(await f.arrayBuffer());
  const list = /<OFX>|<STMTTRN>/i.test(text) ? parseOFX(text) : parseCSVBank(text);
  if (!list || !list.length) { alert("Je n'ai pas reconnu ce fichier. Télécharge ton relevé au format CSV (tableur) ou OFX depuis l'espace client de ta banque."); return; }
  bankSheet(list);
}
function bankSheet(list) {
  const seen = new Set(data.bankSeen);
  const fresh = list.filter((t) => !seen.has(lineHash(t))).sort((a, b) => (a.date < b.date ? 1 : -1));
  const already = list.length - fresh.length;
  if (!fresh.length) { toast("Toutes ces opérations sont déjà importées"); return; }
  const live = liveSecs();
  const rows = fresh.map((t) => {
    const g = bankGuess(t);
    const cb = h("input", { type: "checkbox", checked: g.include, "aria-label": "Importer " + t.label });
    const sel = h("select", { class: "bk-sel", "aria-label": "Activité" }, live.map((x) => h("option", { value: x.id, text: x.name })));
    sel.value = g.sectionId;
    const typ = h("select", { class: "bk-sel", "aria-label": "Type" }, TYPE_KEYS.map((k) => h("option", { value: k, text: k === "inv" ? "Investi" : TYPE_LABEL[k] })));
    typ.value = g.type;
    const ign = h("button", { type: "button", class: "link bk-ign", "aria-pressed": String(!!g.ignore), text: g.ignore ? "Toujours ignoré" : "Toujours ignorer" });
    const row = h("div", { class: "bk-row" + (g.ignore ? " ignored" : "") + (g.unsure ? " unsure" : "") },
      h("label", { class: "bk-top" }, cb,
        h("span", { class: "bk-main" }, h("span", { class: "bk-lab", text: t.label || "Sans libellé" }), h("span", { class: "bk-date", text: niceDate(t.date) + (g.unsure ? ", à trier" : "") })),
        h("span", { class: "bk-amt num " + tone(t.cents), text: signed(t.cents) })),
      h("div", { class: "bk-opts" }, sel, typ, ign));
    ign.addEventListener("click", () => {
      const on = ign.getAttribute("aria-pressed") !== "true";
      ign.setAttribute("aria-pressed", String(on)); ign.textContent = on ? "Toujours ignoré" : "Toujours ignorer";
      row.classList.toggle("ignored", on); cb.checked = !on; count();
    });
    cb.addEventListener("change", count);
    return { t, g, cb, sel, typ, ign };
  });
  const btn = h("button", { class: "btn primary", type: "button" });
  function count() { const n = rows.filter((r) => r.cb.checked).length; btn.textContent = n ? `Ajouter ${n} opération${n > 1 ? "s" : ""}` : "Ne rien ajouter"; }
  btn.addEventListener("click", () => {
    let n = 0;
    const setRule = (key, rule) => { if (!key) return; data.bankRules = data.bankRules.filter((r) => r.key !== key); if (rule) data.bankRules.push({ key, ...rule }); };
    for (const r of rows) {
      const ignored = r.ign.getAttribute("aria-pressed") === "true";
      if (ignored !== !!r.g.ignore) setRule(r.g.key, ignored ? { act: "ignore", sectionId: "", type: "" } : null);
      if (!ignored && r.cb.checked && sectionById(r.sel.value)) {
        const type = TYPE_KEYS.includes(r.typ.value) ? r.typ.value : "dep";
        if (r.sel.value !== r.g.sectionId || type !== r.g.type) setRule(r.g.key, { act: "assign", sectionId: r.sel.value, type });
        const lab = norm(r.t.label);
        data.ops.push({ id: uid(), sectionId: r.sel.value, type, cents: Math.abs(r.t.cents), date: r.t.date, label: r.t.label.slice(0, 80),
          pay: /\bvir/.test(lab) ? "virement" : /\bcb\b|carte/.test(lab) ? "carte" : "", rec: "", need: false });
        n++;
      }
      data.bankSeen.push(lineHash(r.t));
    }
    data.bankSeen = data.bankSeen.slice(-20000);
    data.bankRules = data.bankRules.slice(-500);
    if (!save()) { alert("Impossible d'enregistrer : stockage plein ou bloqué."); return; }
    closeSheet(); render("fade"); toast(n ? `${n} opération${n > 1 ? "s" : ""} importée${n > 1 ? "s" : ""}` : "Rien d'importé");
  });
  count();
  openSheet(h("div", { class: "bank" },
    h("h2", { id: "sheet-title", text: "Relevé bancaire" }),
    h("p", { class: "hint", text: `${fresh.length} opération${fresh.length > 1 ? "s" : ""} nouvelle${fresh.length > 1 ? "s" : ""}${already ? `, ${already} déjà importée${already > 1 ? "s" : ""} (masquées)` : ""}. Décoche ce qui ne te concerne pas. « Toujours ignorer » écarte ce libellé aux prochains imports (un virement familial, par exemple). Si tu changes l'activité d'une ligne, l'appli s'en souviendra.` }),
    h("div", { class: "bk-list" }, rows.map((r) => r.cb.closest(".bk-row"))),
    h("div", { class: "btns bk-foot" }, btn, h("button", { class: "btn", type: "button", text: "Annuler", onclick: closeSheet }))));
}
function bankCard() {
  const rules = data.bankRules;
  const card = h("section", { class: "card backup" }, h("div", { class: "card-head" }, h("h2", { text: "Relevé bancaire" })),
    h("p", { text: "Télécharge ton relevé depuis l'espace client de ta banque (format CSV ou OFX), puis importe-le ici. L'appli range chaque dépense dans la bonne activité et retient tes choix. Le fichier est lu sur ton téléphone, rien n'est envoyé." }),
    h("div", { class: "btns" }, h("label", { class: "btn primary" }, "Importer un relevé",
      h("input", { type: "file", accept: ".csv,.ofx,.qfx,.txt,text/csv,text/plain", hidden: true, onchange: bankImport }))));
  if (rules.length) {
    card.append(h("h3", { class: "sheet-sub", text: "Ce que l'appli a retenu" }),
      h("div", { class: "group flat" }, rules.slice().reverse().slice(0, 40).map((r) => {
        const sec = sectionById(r.sectionId);
        return h("div", { class: "row static" }, h("span", { class: "main" }, h("span", { class: "name", text: r.key }),
          h("span", { class: "sub", text: r.act === "ignore" ? "Toujours ignoré" : `Rangé dans ${sec ? sec.name : "?"} (${TYPE_LABEL[r.type] || ""})` })),
          h("button", { class: "link danger-link", type: "button", text: "Oublier", onclick: () => { data.bankRules = data.bankRules.filter((x) => x !== r); save(); render("fade"); } }));
      })));
  }
  return card;
}

// ---------- Agenda ----------
let agendaDay = null;
function longDay(iso) { const d = dateOf(iso); return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS_LONG[d.getMonth()]}`; }
const evSort = (a, b) => (a.date + (a.start || "99") < b.date + (b.start || "99") ? -1 : 1);
function agendaBlock() {
  const today = todayISO(), sel = agendaDay || today;
  const d0 = dateOf(sel), monday = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - ((d0.getDay() + 6) % 7));
  const evOn = (iso) => data.events.filter((e) => e.date === iso).sort(evSort);
  const sun = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const recWeek = recurringBetween(isoOf(monday), isoOf(sun));
  const recOn = (iso) => recWeek.filter((x) => x.date === iso).map((x) => x.r);
  let card = null;
  const refresh = () => { const n = agendaBlock(); card.replaceWith(n); };
  const strip = h("div", { class: "ag-week", role: "group", "aria-label": "Jours de la semaine" }, [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i), iso = isoOf(d), n = evOn(iso).length + recOn(iso).length;
    return h("button", { type: "button", class: "ag-day" + (iso === sel ? " on" : "") + (iso === today ? " today" : ""), "aria-pressed": String(iso === sel),
      "aria-label": longDay(iso) + (n ? `, ${n} élément${n > 1 ? "s" : ""} prévu${n > 1 ? "s" : ""}` : ""), onclick: () => { if (doubleTap("ag" + iso)) { daySheet(iso, null, true); return; } agendaDay = iso; refresh(); } },
      h("span", { class: "ag-dow", text: DAYS[d.getDay()].slice(0, 3) }), h("span", { class: "ag-n", text: String(d.getDate()) }), h("span", { class: "ag-dot" + (n ? " has" : "") }));
  }));
  const shift = (k) => { const d = dateOf(sel); d.setDate(d.getDate() + 7 * k); agendaDay = isoOf(d); refresh(); };
  const list = evOn(sel), recs = recOn(sel);
  const evRow = (e, withDate) => h("div", { class: "ag-evw" },
    h("button", { type: "button", class: "ag-ev", onclick: () => eventSheet(e) },
      h("span", { class: "ag-time num" }, h("strong", { text: withDate ? niceDate(e.date) : e.start || "Journée" }), h("span", { text: withDate ? e.start || "" : e.end ? "→ " + e.end : "" })),
      h("span", { class: "ag-body" }, h("span", { class: "ag-title", text: e.title }), e.place ? h("span", { class: "ag-place", text: e.place }) : null)),
    e.place ? routeLink(e.place) : null);
  const next = data.events.filter((e) => e.date > sel).sort(evSort).slice(0, 3);
  card = h("section", { class: "card agenda" },
    h("div", { class: "card-head" }, h("h2", { text: "Agenda" }),
      h("div", { class: "ag-nav" },
        sel !== today ? h("button", { type: "button", class: "ag-today", text: "Aujourd'hui", onclick: () => { agendaDay = null; refresh(); } }) : null,
        h("button", { type: "button", class: "round", "aria-label": "Semaine précédente", text: "‹", onclick: () => shift(-1) }),
        h("button", { type: "button", class: "round", "aria-label": "Semaine suivante", text: "›", onclick: () => shift(1) }))),
    strip,
    h("button", { type: "button", class: "ag-date", onclick: () => daySheet(sel, null, true) }, h("span", { text: capFirst(longDay(sel)) }), h("span", { class: "ag-open", text: "Voir en grand" })),
    h("div", { class: "ag-list" }, list.length || recs.length ? [...list.map((e) => evRow(e, false)), ...recs.map((r) => h("button", { type: "button", class: "ag-ev ag-rec", onclick: () => recurringSheet(r) },
      h("span", { class: "ag-time num" }, h("strong", { text: "Récurrent" }), h("span", { text: freqText(r).replace("Chaque ", "").replace("Tous les ", "") })),
      h("span", { class: "ag-body" }, h("span", { class: "ag-title", text: recName(r) }), h("span", { class: "ag-place num " + (r.type === "rev" ? "gain" : "loss"), text: recSigned(r) }))))]
      : [h("p", { class: "ag-empty", text: "Rien de prévu ce jour-là." })]),
    h("button", { type: "button", class: "btn primary ag-add", text: "+ Rendez-vous", onclick: () => eventSheet(null, sel) }),
    next.length ? h("h3", { class: "ag-sub", text: "Ensuite" }) : null,
    next.length ? h("div", { class: "ag-list" }, next.map((e) => evRow(e, true))) : null);
  let sx = null;
  strip.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; }, { passive: true });
  strip.addEventListener("touchend", (e) => { if (sx === null) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 50) shift(dx < 0 ? 1 : -1); }, { passive: true });
  return card;
}
function icsText(e) {
  const esc = (t) => String(t || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const d = e.date.replace(/-/g, ""), stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Mes comptes//FR", "BEGIN:VEVENT", `UID:${e.id}@mes-comptes`, `DTSTAMP:${stamp}`];
  if (e.start) {
    lines.push(`DTSTART:${d}T${e.start.replace(":", "")}00`);
    const end = e.end || pad(Math.min(23, Number(e.start.slice(0, 2)) + 1)) + e.start.slice(2);
    lines.push(`DTEND:${d}T${end.replace(":", "")}00`);
  } else {
    const n = dateOf(e.date); n.setDate(n.getDate() + 1);
    lines.push(`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${isoOf(n).replace(/-/g, "")}`);
  }
  lines.push(`SUMMARY:${esc(e.title)}`);
  if (e.place) lines.push(`LOCATION:${esc(e.place)}`);
  if (e.note) lines.push(`DESCRIPTION:${esc(e.note)}`);
  if (e.start) lines.push("BEGIN:VALARM", "TRIGGER:-PT30M", "ACTION:DISPLAY", `DESCRIPTION:${esc(e.title)}`, "END:VALARM");
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.join("\r\n");
}
const isTime = (v) => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
function eventSheet(e, presetDate) {
  const editing = !!e;
  const err = h("p", { class: "err", role: "alert" });
  const title = h("input", { maxlength: "60", autocomplete: "off", placeholder: "Ex. Comptable, livraison, rendez-vous banque", value: e ? e.title : "" });
  const date = h("input", { type: "date", value: e ? e.date : presetDate || todayISO(), min: "2000-01-01", max: "2100-12-31" });
  const start = h("input", { type: "time", value: e ? e.start : "" });
  const end = h("input", { type: "time", value: e ? e.end : "" });
  const place = h("input", { maxlength: "80", autocomplete: "off", placeholder: "Facultatif", value: e ? e.place : "" });
  const note = h("textarea", { class: "ev-note", maxlength: "300", rows: "2", placeholder: "Facultatif", value: e ? e.note : "" });
  const form = formWith(err,
    h("h2", { id: "sheet-title", text: editing ? "Modifier le rendez-vous" : "Nouveau rendez-vous" }),
    h("label", { class: "field" }, h("span", { text: "Quoi" }), title), err,
    h("label", { class: "field" }, h("span", { text: "Jour" }), date),
    h("div", { class: "ev-times" }, h("label", { class: "field" }, h("span", { text: "Début" }), start), h("label", { class: "field" }, h("span", { text: "Fin" }), end)),
    h("label", { class: "field" }, h("span", { text: "Lieu" }), place),
    h("label", { class: "field" }, h("span", { text: "Note" }), note),
    sheetButtons("Enregistrer", editing ? h("button", { class: "btn danger", type: "button", text: "Supprimer", onclick: async () => {
      if (!(await ask({ title: "Supprimer ce rendez-vous ?", text: `« ${e.title} ». Il reste 30 jours dans la corbeille.` }))) return;
      const entry = trashPut("event", e, e.title);
      data.events = data.events.filter((x) => x !== e); closeSheet(); trashed(entry, "Rendez-vous supprimé");
    } }) : null),
    editing && e.place ? routeLink(e.place) : null,
    editing ? h("button", { type: "button", class: "link", text: "Ajouter au calendrier de l'iPhone (avec rappel)", onclick: () => shareFile(new File([icsText(e)], "rendez-vous.ics", { type: "text/calendar" })) }) : null);
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const t = title.value.trim().slice(0, 60);
    if (!t) { err.textContent = "Écris de quoi il s'agit."; title.focus(); return; }
    if (!isDate(date.value)) { err.textContent = "Choisis un jour."; return; }
    const s0 = isTime(start.value) ? start.value : "", e0 = isTime(end.value) ? end.value : "";
    if (s0 && e0 && e0 <= s0) { err.textContent = "La fin doit être après le début."; return; }
    const fields = { title: t, date: date.value, start: s0, end: s0 ? e0 : "", place: place.value.trim().slice(0, 80), note: note.value.trim().slice(0, 300) };
    const evId = editing ? e.id : uid();
    if (editing) Object.assign(e, fields); else data.events.push({ id: evId, ...fields });
    if (!save()) { err.textContent = "Impossible d'enregistrer : stockage plein ou bloqué."; return; }
    agendaDay = fields.date;
    closeSheet(); render("fade");
    toast(editing ? "Rendez-vous modifié" : "Rendez-vous ajouté", false, editing ? null : { label: "Annuler", fn: () => { data.events = data.events.filter((x) => x.id !== evId); save(); render("fade"); } });
  });
  openSheet(form);
  if (!editing) setTimeout(() => title.focus(), 60);
}

// ---------- Net en poche ----------
// Ce qui arrive vraiment sur ton compte : revenus − dépenses − investi − URSSAF (et impôt libératoire si tu l'as choisi).
const vlOf = (id) => { const x = sectionById(id); return x ? x.vl || 0 : 0; };
const pocketOf = (ops) => totals(ops).net - urssafOf(ops);
const pocketOp = (o) => (o.type === "rev" ? Math.round(o.cents * (1 - (rateOf(o.sectionId, o.date) + vlOf(o.sectionId)) / 100)) : -o.cents);

// ---------- Icônes ----------
function xIcon() {
  return s("svg", { viewBox: "0 0 20 20", width: "18", height: "18", "aria-hidden": "true" },
    s("path", { d: "M5 5l10 10M15 5L5 15", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round" }));
}
function barsIcon() {
  return s("svg", { viewBox: "0 0 20 20", width: "20", height: "20", "aria-hidden": "true" },
    s("path", { d: "M4 6h12M4 10h12M4 14h12", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round" }));
}
function trashIcon(size) {
  return s("svg", { viewBox: "0 0 24 24", width: String(size || 22), height: String(size || 22), "aria-hidden": "true" },
    s("path", { d: "M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" }));
}
function boxIcon(size) {
  return s("svg", { viewBox: "0 0 24 24", width: String(size || 22), height: String(size || 22), "aria-hidden": "true" },
    s("path", { d: "M3 7h18v3H3zM5 10v9h14v-9M10 14h4", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" }));
}
function penIcon() {
  return s("svg", { viewBox: "0 0 24 24", width: "20", height: "20", "aria-hidden": "true" },
    s("path", { d: "M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" }));
}
function tipIcon(kind) {
  if (kind === "warn") return s("svg", { viewBox: "0 0 24 24", width: "18", height: "18", "aria-hidden": "true" },
    s("path", { d: "M12 3l10 18H2z", fill: "currentColor" }), s("path", { d: "M12 10v5M12 18v.5", stroke: "#fff", "stroke-width": "2.2", "stroke-linecap": "round" }));
  return s("svg", { viewBox: "0 0 24 24", width: "18", height: "18", "aria-hidden": "true" },
    s("circle", { cx: "12", cy: "12", r: "10", fill: "currentColor" }), s("path", { d: "M12 11v6M12 7.5v.5", stroke: "#fff", "stroke-width": "2.2", "stroke-linecap": "round" }));
}
// Petite info repliée : une icône et deux ou trois mots, le détail s'ouvre au toucher.
function tip(kind, label, text) {
  const bubble = h("p", { class: "tip-text", hidden: true, text });
  const btn = h("button", { type: "button", class: "tip tip-" + kind, "aria-expanded": "false" }, tipIcon(kind), label ? h("span", { text: label }) : null);
  btn.addEventListener("click", () => { const open = bubble.hidden; bubble.hidden = !open; btn.setAttribute("aria-expanded", String(open)); });
  return h("div", { class: "tipwrap" }, btn, bubble);
}

// ---------- Fenêtre de confirmation ----------
// Une vraie fenêtre, pas l'alerte grise du navigateur. Le bouton sûr (Annuler) est sélectionné par défaut.
function ask({ title, text, ok = "Supprimer", cancel = "Annuler", danger = true, icon = "trash", typeToConfirm = "" }) {
  return new Promise((resolve) => {
    const dlg = h("dialog", { class: "ask", "aria-labelledby": "ask-title" });
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      dlg.classList.add("out");
      setTimeout(() => { try { dlg.close(); } catch (e) {} dlg.remove(); }, REDUCED ? 0 : 160);
      resolve(v);
    };
    const okBtn = h("button", { class: "btn " + (danger ? "danger-solid" : "primary"), type: "button", text: ok, onclick: () => finish(true) });
    const cancelBtn = h("button", { class: "btn", type: "button", text: cancel, onclick: () => finish(false) });
    let input = null;
    if (typeToConfirm) {
      input = h("input", { class: "ask-input", autocomplete: "off", autocapitalize: "characters", "aria-label": `Écris ${typeToConfirm} pour confirmer`, placeholder: typeToConfirm });
      okBtn.disabled = true;
      input.addEventListener("input", () => { okBtn.disabled = input.value.trim().toUpperCase() !== typeToConfirm; });
    }
    dlg.append(h("div", { class: "ask-in" },
      h("div", { class: "ask-ic" + (danger ? " danger" : "") }, icon === "box" ? boxIcon(26) : icon === "info" ? tipIcon("info") : trashIcon(26)),
      h("h2", { id: "ask-title", text: title }),
      text ? h("p", { text }) : null,
      input,
      h("div", { class: "ask-btns" }, cancelBtn, okBtn)));
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(false); });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) finish(false); });
    document.body.append(dlg);
    dlg.showModal();
    (input || cancelBtn).focus();
  });
}

// ---------- Corbeille : tout ce qui est supprimé se récupère pendant 30 jours ----------
const TRASH_DAYS = 30;
function trashPut(kind, item, label, extra) {
  const entry = { id: uid(), kind, at: new Date().toISOString(), label: String(label || TRASH_KINDS[kind]).slice(0, 120),
    item: JSON.parse(JSON.stringify(item)), extra: extra ? JSON.parse(JSON.stringify(extra)) : null };
  data.trash.unshift(entry);
  data.trash = data.trash.slice(0, 500);
  return entry;
}
function trashRestore(t) {
  if (!data.trash.includes(t)) return false;
  data.trash = data.trash.filter((x) => x !== t);
  const ex = t.extra || {};
  const it = t.item;
  if (t.kind === "op") (ex.pending ? data.pending : data.ops).push(it);
  else if (t.kind === "section") {
    if (data.sections.some((x) => norm(x.name) === norm(it.name))) it.name = (it.name + " (restaurée)").slice(0, 40);
    data.sections.push(it);
    data.ops.push(...(ex.ops || [])); data.pending.push(...(ex.pending || []));
    data.recurring.push(...(ex.recurring || [])); data.notesList.push(...(ex.notes || []));
  } else if (t.kind === "goal") data.goals.push(it);
  else if (t.kind === "recurring") data.recurring.push(it);
  else if (t.kind === "event") data.events.push(it);
  else if (t.kind === "note") data.notesList.push(it);
  else if (t.kind === "contrib") { const g = data.goals.find((x) => x.id === ex.goalId); if (g) g.contribs.push(it); }
  data = clean(JSON.parse(JSON.stringify(data))); // tout repasse par la vérification
  save();
  return true;
}
// Après une suppression : message avec « Annuler » pendant quelques secondes.
function trashed(entry, msg) {
  save(); render("fade");
  toast(msg + ". Dans la corbeille 30 jours.", true, { label: "Annuler", fn: () => { if (trashRestore(entry)) { render("fade"); toast("Restauré"); } } });
}
function trashView() {
  const view = [...pageHeader("Corbeille et archives"), h("p", { class: "lead small", text: `Gardé ${TRASH_DAYS} jours, puis effacé.` })];
  if (archivedSecs().length) view.push(h("button", { type: "button", class: "arch-btn", onclick: archivedSheet }, h("span", { text: "Activités archivées" }), h("span", { class: "arch-count", text: String(archivedSecs().length) })));
  if (!data.trash.length) { view.push(h("div", { class: "empty" }, h("p", { text: "La corbeille est vide." }))); return view; }
  view.push(h("div", { class: "group" }, data.trash.map((t) => {
    const days = Math.max(0, TRASH_DAYS - Math.floor((Date.now() - Date.parse(t.at)) / 86400000));
    return h("div", { class: "row static trash-row" },
      h("span", { class: "main" }, h("span", { class: "name", text: t.label }),
        h("span", { class: "sub", text: `${TRASH_KINDS[t.kind] || ""}, supprimé le ${niceDate(t.at.slice(0, 10))}, encore ${days} jour${days > 1 ? "s" : ""}` })),
      h("div", { class: "trash-btns" },
        h("button", { class: "btn small-btn", type: "button", text: "Restaurer", onclick: () => { trashRestore(t); render("fade"); toast("Restauré"); } }),
        h("button", { class: "round danger-round", type: "button", "aria-label": "Supprimer pour de bon : " + t.label, onclick: async () => {
          if (!(await ask({ title: "Supprimer pour de bon ?", text: `« ${t.label} » ne pourra plus être récupéré.`, ok: "Supprimer définitivement" }))) return;
          data.trash = data.trash.filter((x) => x !== t); save(); render("fade"); toast("Supprimé définitivement");
        } }, trashIcon(18))));
  })));
  view.push(h("button", { class: "btn danger", type: "button", text: "Vider la corbeille", onclick: async () => {
    if (!(await ask({ title: "Vider la corbeille ?", text: `${data.trash.length} élément${data.trash.length > 1 ? "s" : ""} seront supprimés pour de bon.`, ok: "Tout supprimer", typeToConfirm: "VIDER" }))) return;
    data.trash = []; save(); render("fade"); toast("Corbeille vidée");
  } }));
  return view;
}

// ---------- Notes, comme l'appli Notes de l'iPhone ----------
let notesFilter = "all", notesQuery = "";
const noteTitle = (n) => ((n.body.split("\n").find((l) => l.trim()) || "Nouvelle note").trim().slice(0, 80));
const notePreview = (n) => { const ls = n.body.split("\n").filter((l) => l.trim()); return (ls[1] || "").trim().slice(0, 90); };
function noteWhen(isoTime) {
  const d = new Date(isoTime);
  if (isoOf(d) === todayISO()) return pad(d.getHours()) + ":" + pad(d.getMinutes());
  return niceDate(isoOf(d));
}
function noteRow(n, showSec) {
  const sec = n.sectionId ? sectionById(n.sectionId) : null;
  const b = h("button", { type: "button", class: "note-row", onclick: () => noteSheet(n) },
    h("span", { class: "note-t" }, n.pinned ? pinIcon() : null, noteTitle(n)),
    h("span", { class: "note-s" }, h("span", { class: "note-d num", text: noteWhen(n.updated) }), h("span", { text: notePreview(n) || "Pas de texte en plus" })),
    showSec && sec ? h("span", { class: "note-sec" }, secDot(sec, "sw"), sec.name) : null);
  longPress(b, () => noteActions(n));
  return swipeNote(b, n);
}
function notesGroups(list, showSec) {
  const sorted = [...list].sort((a, b) => (a.updated < b.updated ? 1 : -1));
  const today = todayISO(), week = isoOf(new Date(Date.now() - 7 * 86400000));
  const groups = [["Épinglées", (n) => n.pinned], ["Aujourd'hui", (n) => n.updated.slice(0, 10) === today], ["7 derniers jours", (n) => n.updated.slice(0, 10) >= week], ["Plus tôt", () => true]];
  const out = [], used = new Set();
  for (const [title, test] of groups) {
    const g = sorted.filter((n) => !used.has(n) && test(n));
    g.forEach((n) => used.add(n));
    if (g.length) out.push(h("h3", { class: "note-group", text: title }), title === "Épinglées" ? pinnedStack(g, showSec) : h("div", { class: "notes-list" }, g.map((n) => noteRow(n, showSec))));
  }
  return out;
}
function notesView() {
  const newBtn = h("button", { type: "button", class: "round note-new", "aria-label": "Nouvelle note",
    onclick: () => noteSheet(null, notesFilter === "all" || notesFilter === "gen" ? "" : notesFilter) }, penIcon());
  const view = [...pageHeader("Notes", newBtn)];
  if (notesFilter !== "all" && notesFilter !== "gen" && !sectionById(notesFilter)) notesFilter = "all";
  const search = h("input", { type: "search", class: "note-search", placeholder: "Rechercher", "aria-label": "Rechercher dans les notes", value: notesQuery });
  const listBox = h("div");
  const paint = () => {
    const q = norm(notesQuery.trim());
    const list = data.notesList.filter((n) => (notesFilter === "all" || (notesFilter === "gen" ? !n.sectionId : n.sectionId === notesFilter)) && (!q || norm(n.body).includes(q)));
    listBox.replaceChildren(...(list.length ? notesGroups(list, notesFilter === "all") : [h("div", { class: "empty" },
      h("p", { text: q ? "Aucune note ne contient ce mot." : "Aucune note ici. Touche le crayon pour en écrire une." }))]));
  };
  search.addEventListener("input", () => { notesQuery = search.value; paint(); });
  const chip = (k, label, dot) => h("button", { type: "button", class: "chip", "aria-pressed": String(notesFilter === k), onclick: () => { notesFilter = k; render("fade"); } }, dot || null, label);
  view.push(search, h("div", { class: "chips", role: "group", "aria-label": "Filtrer les notes" },
    chip("all", "Toutes"), chip("gen", "Générales"), liveSecs().map((sec) => chip(sec.id, sec.name, secDot(sec, "sw")))), listBox);
  paint();
  return view;
}
function activityNotes(sec) {
  const list = data.notesList.filter((n) => n.sectionId === sec.id);
  return [h("button", { type: "button", class: "add-act note-add", onclick: () => noteSheet(null, sec.id) }, penIcon(), h("span", { text: "Nouvelle note" })),
    ...(list.length ? notesGroups(list, false) : [h("p", { class: "muted small", text: "Aucune note pour cette activité. Écris ce qui s'est passé, tes idées, tes contacts…" })])];
}
// ---------- Objectifs : des couleurs à eux ----------
// Ni le néon (le total), ni le premium (les activités principales) : des dégradés lumineux, réservés aux objectifs.
const GOAL_TONES = [
  ["#FF6A88", "linear-gradient(135deg,#FFB199 0%,#FF6A88 100%)", "Aurore"],
  ["#7C5CFF", "linear-gradient(135deg,#B9A7FF 0%,#7C5CFF 100%)", "Lavande"],
  ["#13B3A1", "linear-gradient(135deg,#7BEBD9 0%,#13B3A1 100%)", "Lagon"],
  ["#FF9F1C", "linear-gradient(135deg,#FFD66B 0%,#FF9F1C 100%)", "Soleil"],
  ["#2F8CFF", "linear-gradient(135deg,#9AD4FF 0%,#2F8CFF 100%)", "Ciel"],
  ["#E040A0", "linear-gradient(135deg,#FF9AD5 0%,#E040A0 100%)", "Orchidée"]];
const goalGrad = (hex) => { const t = GOAL_TONES.find((x) => x[0].toLowerCase() === String(hex).toLowerCase()); return t ? t[1] : `linear-gradient(135deg, ${hex}, ${hex})`; };
function goalDot(g) { const d = h("span", { class: "gdot", "aria-hidden": "true" }); d.style.background = goalGrad(g.color); return d; }
function goalTonePicker(current) {
  const name = "gt-" + uid();
  return h("div", { class: "colors gtones", role: "radiogroup", "aria-label": "Couleur de l'objectif" },
    GOAL_TONES.map(([hex, grad, label]) => {
      const dot = h("span"); dot.style.background = grad;
      return h("label", { "aria-label": label }, h("input", { type: "radio", name, value: hex, checked: hex === current }), dot);
    }));
}

// ---------- Activités : épinglées en premier, ordre au choix ----------
// La poignée (trois barres) se tire vers le haut ou le bas ; au clavier, flèches haut et bas.
function moveSection(id, toIndexInLive) {
  const live = liveSecs().map((x) => x.id);
  const from = live.indexOf(id);
  if (from < 0) return;
  live.splice(from, 1);
  live.splice(Math.max(0, Math.min(live.length, toIndexInLive)), 0, id);
  const archived = data.sections.filter((x) => x.archived);
  data.sections = live.map((x) => sectionById(x)).concat(archived);
  save();
}
function reorderable(container) {
  container.querySelectorAll(".reo-handle").forEach((handle) => {
    const row = handle.closest(".reo-row");
    handle.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      const ids = liveSecs().map((x) => x.id), i = ids.indexOf(row.dataset.id);
      moveSection(row.dataset.id, i + (e.key === "ArrowUp" ? -1 : 1));
      render(null);
      const again = app.querySelector(`.reo-row[data-id="${CSS.escape(row.dataset.id)}"] .reo-handle`);
      if (again) again.focus();
    });
    handle.addEventListener("pointerdown", (e) => {
      if (e.button > 0) return;
      e.preventDefault();
      const rows = Array.from(container.querySelectorAll(".reo-row"));
      const idx = rows.indexOf(row), rects = rows.map((r) => r.getBoundingClientRect());
      const step = rects[idx].height;
      let target = idx, y0 = e.clientY, raf = 0, dy = 0;
      row.classList.add("lifting"); container.classList.add("sorting");
      try { handle.setPointerCapture(e.pointerId); } catch (err) {}
      const paint = () => {
        raf = 0;
        row.style.transform = `translate3d(0,${dy}px,0)`;
        const center = rects[idx].top + rects[idx].height / 2 + dy;
        target = idx;
        for (let j = 0; j < rows.length; j++) {
          if (j === idx) continue;
          const c = rects[j].top + rects[j].height / 2;
          if (j > idx && center > c) target = j;
          if (j < idx && center < c && target === idx) target = j;
        }
        rows.forEach((r, j) => {
          if (j === idx) return;
          const shift = j > idx && j <= target ? -step : j < idx && j >= target ? step : 0;
          r.style.transform = shift ? `translate3d(0,${shift}px,0)` : "";
        });
      };
      const move = (ev) => { dy = ev.clientY - y0; if (!raf) raf = requestAnimationFrame(paint); };
      const up = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        handle.removeEventListener("pointercancel", up);
        if (raf) cancelAnimationFrame(raf);
        rows.forEach((r) => { r.style.transform = ""; });
        row.classList.remove("lifting"); container.classList.remove("sorting");
        if (target !== idx) { moveSection(row.dataset.id, target); render(null); toast("Ordre enregistré"); }
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    });
  });
}

// ---------- Itinéraire ----------
// Ouvre Plans sur l'iPhone (Google Maps ailleurs), qui calcule le trajet depuis ta position.
const mapsUrl = (place) => (/iPhone|iPad|Macintosh/.test(navigator.userAgent)
  ? "https://maps.apple.com/?daddr=" : "https://www.google.com/maps/dir/?api=1&destination=") + encodeURIComponent(place);
function routeLink(place) {
  return h("a", { class: "route-link", href: mapsUrl(place), target: "_blank", rel: "noopener noreferrer" },
    s("svg", { viewBox: "0 0 24 24", width: "16", height: "16", "aria-hidden": "true" },
      s("path", { d: "M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z", fill: "none", stroke: "currentColor", "stroke-width": "2" }),
      s("circle", { cx: "12", cy: "10", r: "2.5", fill: "currentColor" })), h("span", { text: "Itinéraire" }));
}

// ---------- Récurrent : filtré par activité ----------
let recFilter = "all";
function recurringView() {
  const view = [...pageHeader("Récurrent")];
  if (!data.sections.length) { view.push(firstActivityCard()); return view; }
  if (!data.recurring.length) {
    view.push(tip("info", "Comment ça marche", "Abonnements, loyer, forfait, salaire… Ajoute-les une fois : ils s'enregistrent tout seuls à chaque échéance."),
      h("div", { class: "empty" }, h("p", { text: "Rien pour l'instant." }),
        h("button", { class: "btn primary", type: "button", text: "Ajouter une opération récurrente", onclick: () => recurringSheet() })));
    return view;
  }
  if (recFilter !== "all" && !sectionById(recFilter)) recFilter = "all";
  const withRec = liveSecs().filter((x) => data.recurring.some((r) => r.sectionId === x.id));
  view.push(h("div", { class: "chips", role: "group", "aria-label": "Filtrer par activité" },
    h("button", { type: "button", class: "chip", "aria-pressed": String(recFilter === "all"), text: "Toutes les activités", onclick: () => { recFilter = "all"; render("fade"); } }),
    withRec.map((sec) => h("button", { type: "button", class: "chip", "aria-pressed": String(recFilter === sec.id), onclick: () => { recFilter = sec.id; render("fade"); } }, secDot(sec, "sw"), sec.name))));
  const list = data.recurring.filter((r) => recFilter === "all" || r.sectionId === recFilter);
  const active = list.filter((r) => !r.paused);
  const out = active.filter((r) => r.type !== "rev").reduce((a, r) => a + monthlyEq(r), 0);
  const inn = active.filter((r) => r.type === "rev").reduce((a, r) => a + monthlyEq(r), 0);
  view.push(h("div", { class: "tiles two" },
    h("div", { class: "tile" }, h("div", { class: "lab", text: "Sorties fixes" }), h("div", { class: "val num loss", text: "−" + money(out) }), h("span", { class: "delta flat", text: "par mois" })),
    h("div", { class: "tile" }, h("div", { class: "lab", text: "Entrées fixes" }), h("div", { class: "val num gain", text: "+" + money(inn) }), h("span", { class: "delta flat", text: "par mois" }))));
  view.push(h("div", { class: "group" }, [...list].sort((a, b) => (a.next < b.next ? -1 : 1)).map((r) => {
    const sec = sectionById(r.sectionId);
    const sign = r.type === "rev" ? r.cents : -r.cents;
    return h("button", { type: "button", class: "row" + (r.paused ? " paused" : ""), onclick: () => recurringSheet(r) },
      sec ? secDot(sec) : null,
      h("span", { class: "main" }, h("span", { class: "name" }, r.need ? h("span", { class: "tag tag-need", text: "Obligatoire" }) : null, recName(r)),
        h("span", { class: "sub", text: r.paused ? "En pause" : `${freqText(r)}, prochaine le ${niceDate(r.next)}` })),
      h("span", { class: "amt num " + (r.type === "inv" ? "inv-amt" : tone(sign)), text: signed(sign) }));
  })));
  view.push(h("button", { class: "add-act", type: "button", text: "Ajouter une opération récurrente", onclick: () => recurringSheet(null, recFilter === "all" ? null : recFilter) }));
  return view;
}
const recName = (r) => r.label || `${TYPE_LABEL[r.type]}${sectionById(r.sectionId) ? " " + sectionById(r.sectionId).name : ""}`;

// ---------- Conseiller : tout part, notes comprises ----------
function advisorPayload() {
  const d = JSON.parse(JSON.stringify(data));
  delete d.bankSeen; delete d.trash; delete d.bankRules; delete d.notesList;
  const notesOf = (sid) => data.notesList.filter((n) => n.sectionId === sid).sort((a, b) => (a.updated < b.updated ? -1 : 1))
    .map((n) => `[${n.updated.slice(0, 10)}] ${n.body.trim()}`).filter((x) => x.length > 13).join("\n\n");
  d.notes = notesOf("");
  for (const x of d.sections) x.notes = notesOf(x.id);
  return JSON.stringify({ app: "monAppli", version: VERSION, exporteLe: new Date().toISOString(), resume: summaryText().replace(/\nMa question : $/, ""), data: d });
}

// ---------- Graphique en grand ----------
function expandIcon() {
  return s("svg", { viewBox: "0 0 20 20", width: "18", height: "18", "aria-hidden": "true" },
    s("path", { d: "M12 3h5v5M8 17H3v-5M17 3l-6 6M3 17l6-6", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" }));
}
function chartFull(scopeOps, parts) {
  exState.range = { day: "7j", week: "7j", month: "30j", year: "12m", all: "tout" }[gran] || "30j";
  const r = currentRoute();
  const ps = parts || (r.page === "act" ? [r.sec] : []);
  chartExplorer(scopeOps, ps, r.page === "act" ? r.sec.name : "Ton net");
}

// ---------- Gestion : un seul calcul, utilisé par le dashboard et la cagnotte ----------
// Plan « réussir à 20 ans » : se payer en premier. Les grands épargnants mettent au moins 20 % de côté,
// plus quand les besoins sont faibles, et gardent une vraie part pour profiter (règle 50/30/20 adaptée).
function planOf() {
  const months = monthsBack(3, true);
  let R = 0, needs = 0, fun = 0;
  for (const m of months) {
    const ops = between(data.ops, m.from, m.to);
    R += planIncome(ops);
    for (const o of ops) { const sec = sectionById(o.sectionId); if (!sec || sec.kind !== "perso" || o.type === "rev") continue; if (o.need) needs += o.cents; else fun += o.cents; }
  }
  R = Math.round(R / 3); needs = Math.round(needs / 3); fun = Math.round(fun / 3);
  const recNeeds = data.recurring.filter((r) => !r.paused && r.need && r.type !== "rev" && (sectionById(r.sectionId) || {}).kind === "perso").reduce((a, r) => a + monthlyEq(r), 0);
  needs = Math.max(needs, recNeeds);
  const needsPct = R > 0 ? Math.min(100, Math.round((needs / R) * 100)) : 0;
  // Besoins connus : plus ils sont faibles, plus tu peux épargner (sans dépasser 40 %). Inconnus : 20 %.
  const savePct = R > 0 && needs > 0 ? Math.max(data.settings.savePct, Math.min(40, 100 - needsPct - 30)) : data.settings.savePct;
  const funPct = Math.max(10, Math.min(30, 100 - needsPct - savePct));
  const safety = data.goals.filter(isSafetyGoal).reduce((a, g) => a + goalStats(g).saved, 0);
  const allSaved = data.goals.reduce((a, g) => a + goalStats(g).saved, 0);
  const cushion = needs > 0 ? (safety || allSaved) / needs : 0;
  const safetyShare = needs <= 0 ? 0.5 : cushion < 3 ? 1 : cushion < 6 ? 0.5 : 0;
  return { R, needs, fun, needsPct, savePct, funPct, cushion, safetyShare, over: needsPct + savePct + funPct > 100 };
}
// Revenu disponible : ce qui rentre, moins les frais des activités, l'URSSAF et ce que tu réinvestis.
function planIncome(ops) {
  let r = 0;
  for (const sec of data.sections) {
    if (sec.kind === "perso") continue;
    const so = ops.filter((o) => o.sectionId === sec.id), after = totals(so).net - urssafOf(so);
    r += after > 0 ? after - Math.round((after * reinvestPct(sec)) / 100) : after;
  }
  return r;
}
function gestionOf(ops) {
  const t = totals(ops), urs = urssafOf(ops);
  const needs = ops.filter((o) => o.need && o.type !== "rev").reduce((a, o) => a + o.cents, 0);
  const left = t.net - urs;
  let reinv = 0;
  const reNames = [], ursNames = [];
  for (const sec of data.sections) {
    const so = ops.filter((o) => o.sectionId === sec.id), su = urssafOf(so);
    if (su > 0) ursNames.push(sec.name);
    const pct = reinvestPct(sec);
    if (!pct) continue;
    const after = totals(so).net - su;
    if (after > 0) { reinv += Math.round((after * pct) / 100); reNames.push(`${sec.name} ${pct} %`); }
  }
  reinv = Math.min(reinv, Math.max(0, left));
  const base = Math.max(0, left - reinv);
  // Épargne calculée sur ce qui rentre (et pas sur ce qui reste) : on se paie en premier.
  const plan = planOf(), income = Math.max(0, planIncome(ops));
  const minSave = Math.min(base, Math.round((income * plan.savePct) / 100));
  const split = goalSplit(base), goalSum = split.reduce((a, x) => a + x.cents, 0);
  const saveAmt = Math.min(base, Math.max(minSave, goalSum));
  return { t, urs, needs, left, reinv, reNames, ursNames, base, minSave, split, goalSum, saveAmt, free: Math.max(0, saveAmt - goalSum), spend: base - saveAmt, plan, income };
}

// ---------- Cagnotte ----------
// L'essentiel en quatre cases : ce que tu dois épargner, réinvestir, ce que tu as gagné, ce que tu as perdu.
function cagnotteView() {
  const view = [...pageHeader("Cagnotte")];
  if (!data.sections.length) { view.push(firstActivityCard()); return view; }
  view.push(periodControl());
  const ops = data.ops.filter(inPeriod), G = gestionOf(ops), daily = dailyOps(ops).reduce((a, o) => a + o.cents, 0);
  const pocket = G.left;
  // D'abord ce qui compte au quotidien : ce que tu peux encore dépenser, et ton net en poche.
  view.push(h("div", { class: "cg-top" },
    h("div", { class: "cg-hero cg-spend" }, h("span", { class: "cg-lab", text: "Tu peux dépenser" }), h("strong", { class: "num", text: money(Math.max(0, G.spend)) }),
      h("span", { class: "cg-sub", text: G.spend > 0 ? "après l'épargne et le réinvestissement" : "rien de plus pour l'instant" })),
    h("div", { class: "cg-hero" }, h("span", { class: "cg-lab", text: "Net en poche" }), h("strong", { class: "num " + tone(pocket), text: arrowOf(pocket) + money(Math.abs(pocket)) }),
      h("span", { class: "cg-sub", text: "revenus − dépenses − investi − URSSAF" }))));
  const box = (cls, label, cents, sub, sign) => h("div", { class: "cg-box " + cls },
    h("span", { class: "cg-lab", text: label }),
    h("strong", { class: "cg-val num", text: (sign || "") + money(cents) }),
    sub ? h("span", { class: "cg-sub", text: sub }) : null);
  view.push(h("div", { class: "cg-grid" },
    box("cg-save", "À épargner", G.saveAmt, G.split.length ? G.split.map((x) => `${x.g.name} ${money(x.cents)}`).join(", ") : `${G.plan.savePct} % de ce qui rentre`),
    box("cg-reinv", "À réinvestir", G.reinv, G.reNames.join(", ") || "Aucune activité choisie"),
    box("cg-gain", "Gagné", G.t.rev, "Encaissé", "+"),
    box("cg-loss", "Perdu", G.t.dep, daily ? `dont ${money(daily)} au quotidien` : "Dépenses", G.t.dep ? "−" : "")));
  const line = (label, value, cls) => h("div", { class: cls || "" }, h("span", { text: label }), h("strong", { class: "num", text: value }));
  view.push(h("section", { class: "card" }, h("div", { class: "an-rows num" },
    line("Investi", money(G.t.inv)),
    line("Réserve URSSAF", money(G.urs)),
    line("Besoins obligatoires", money(G.needs)))));
  view.push(planCard());
  if (data.goals.length) {
    view.push(h("h2", { class: "sec", text: "Déjà mis de côté" }));
    view.push(h("div", { class: "group" }, data.goals.map((g) => {
      const st = goalStats(g);
      return h("a", { class: "row", href: "#/objectifs" }, goalDot(g),
        h("span", { class: "main" }, h("span", { class: "name", text: g.name }), goalProgress(g, st.pct, st.left === 0)),
        h("span", { class: "amt num", text: money(st.saved) }));
    })));
  }
  view.push(tip("info", "Comment c'est calculé", `Ce qui rentre, moins les frais des activités et l'URSSAF, c'est ton revenu disponible. Tu te paies en premier : ${G.plan.savePct} % de côté. Les activités que tu as choisies réinvestissent une part de leur bénéfice. Le reste, tu peux le dépenser : chaque dépense que tu ajoutes le fait baisser tout de suite.`));
  return view;
}
// Ton plan du mois : obligations, sécurité, avenir, plaisir. Montants calculés sur tes 3 derniers mois.
function planCard() {
  const P = planOf(), m = monthRange(0), mops = between(data.ops, m.from, todayISO());
  if (P.R <= 0) return h("section", { class: "card plan" }, h("div", { class: "card-head" }, h("h2", { text: "Ton plan du mois" })),
    h("p", { class: "muted", text: "Il apparaît dès que tu as un mois de revenus enregistrés." }));
  let needsNow = 0, funNow = 0;
  for (const o of mops) { const sec = sectionById(o.sectionId); if (!sec || sec.kind !== "perso" || o.type === "rev") continue; if (o.need) needsNow += o.cents; else funNow += o.cents; }
  const save = Math.round((P.R * P.savePct) / 100), funT = Math.round((P.R * P.funPct) / 100);
  const safe = Math.round(save * P.safetyShare), future = save - safe;
  const row = (cls, name, pct, target, spent, hint) => {
    const bar = h("span", { class: spent !== null && spent > target ? "over" : "" });
    bar.style.width = (spent === null ? 100 : Math.min(100, pctOf(spent, target || 1))) + "%";
    return h("div", { class: "plan-row " + cls },
      h("div", { class: "plan-head" }, h("span", { class: "plan-sw", "aria-hidden": "true" }), h("strong", { text: name }), h("span", { class: "plan-pct num", text: pct + " %" }), h("span", { class: "plan-amt num", text: money(target) })),
      h("div", { class: "plan-track" }, bar),
      h("span", { class: "plan-hint", text: hint }));
  };
  return h("section", { class: "card plan" },
    h("div", { class: "card-head" }, h("h2", { text: "Ton plan du mois" }), h("span", { class: "muted small num", text: "sur " + money(P.R) })),
    row("p-need", "Obligations", P.needsPct, P.needs, needsNow, `Loyer, forfait, assurance… ${money(needsNow)} payés ce mois-ci.`),
    safe ? row("p-safe", "Sécurité", Math.round(P.savePct * P.safetyShare), safe, null, P.cushion < 3 ? `Épargne de précaution : vise 3 mois d'obligations (${money(3 * P.needs)}), sur un livret disponible.` : "Tu complètes ton coussin jusqu'à 6 mois.") : null,
    future ? row("p-future", "Avenir", P.savePct - Math.round(P.savePct * P.safetyShare), future, null, "Tes objectifs et ton argent placé sur le long terme. Plus tu commences tôt, plus les intérêts travaillent.") : null,
    row("p-fun", "Plaisir", P.funPct, funT, funNow, funNow > funT ? `Dépassé de ${money(funNow - funT)} ce mois-ci.` : `Dépense-le sans culpabiliser : encore ${money(funT - funNow)} ce mois-ci.`),
    P.over ? h("p", { class: "small loss", text: "▼ Tes obligations prennent trop de place : il faut les réduire ou gagner plus pour garder 20 % d'épargne." }) : null,
    tip("info", "D'où vient ce plan", "La règle connue des 50/30/20 (besoins, envies, épargne), adaptée : à 20 ans, avec peu de charges, tu peux épargner plus (jusqu'à 40 %). Les études sur les millionnaires qui se sont faits seuls montrent la même habitude : mettre de côté au moins 20 % de chaque rentrée, automatiquement, avant de dépenser. D'abord un coussin de sécurité de 3 à 6 mois d'obligations, ensuite l'avenir. Ce n'est pas un conseil en investissement personnalisé."));
}

// ---------- Dépenses du quotidien ----------
const dailySec = () => liveSecs().find((x) => x.kind === "perso") || null;
const dailyOps = (ops) => { const sec = dailySec(); return sec ? ops.filter((o) => o.sectionId === sec.id && o.type === "dep") : []; };
let dailyCat = "resto";
function dailyView() {
  const view = [...pageHeader("Dépenses du quotidien")];
  // Saisie rapide : un montant, une catégorie, c'est enregistré.
  const err = h("p", { class: "err", role: "alert" });
  const amount = h("input", { class: "amount num", inputmode: "decimal", autocomplete: "off", placeholder: "0,00 €", "aria-label": "Montant de la dépense" });
  const label = h("input", { maxlength: "80", autocomplete: "off", placeholder: "Description (facultatif)", "aria-label": "Description" });
  const date = h("input", { type: "date", value: todayISO(), min: "2000-01-01", max: "2100-12-31", "aria-label": "Date" });
  const catName = "dc-" + uid();
  const cats = h("div", { class: "dcats", role: "radiogroup", "aria-label": "Catégorie" }, DAILY_CATS.map(([k, l]) =>
    h("label", null, h("input", { type: "radio", name: catName, value: k, checked: k === dailyCat }), h("span", { text: l }))));
  const form = formWith(err, h("div", { class: "daily-add" }, amount, cats, h("div", { class: "daily-line" }, label, date), err,
    h("button", { class: "btn primary", type: "submit", text: "Ajouter la dépense" })));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const cents = parseAmount(amount.value);
    if (cents === null) { err.textContent = "Indique un montant, par exemple 12,50."; amount.focus(); return; }
    if (!isDate(date.value)) { err.textContent = "Choisis une date."; return; }
    let sec = dailySec();
    if (!sec) { sec = { id: uid(), name: "Dépenses du quotidien", color: COLORS[7], notes: "", pinned: false, kind: "perso", rate: 0, rates: [{ from: "2000-01-01", rate: 0 }], reinvest: 0, premium: "", vl: 0, reinvestOn: false }; data.sections.push(sec); }
    const c = (form.querySelector(`input[name="${catName}"]:checked`) || {}).value;
    dailyCat = DAILY_LABEL[c] ? c : "autre";
    const op = { id: uid(), sectionId: sec.id, type: "dep", cents, date: date.value, label: label.value.trim().slice(0, 80) || DAILY_LABEL[dailyCat], pay: "carte", rec: "", need: false, cat: dailyCat };
    data.ops.push(op);
    if (!save()) { err.textContent = "Impossible d'enregistrer : stockage plein ou bloqué."; return; }
    render(null);
    toast(`${DAILY_LABEL[dailyCat]} : −${money(cents)}`, false, { label: "Annuler", fn: () => { data.ops = data.ops.filter((x) => x !== op); save(); render(null); } });
  });
  view.push(h("section", { class: "card" }, form));
  view.push(dailyBudgetCard());
  view.push(periodControl());
  const ops = dailyOps(data.ops.filter(inPeriod));
  const total = ops.reduce((a, o) => a + o.cents, 0);
  if (!ops.length) { view.push(h("div", { class: "empty" }, h("p", { text: "Aucune dépense sur cette période." }))); return view; }
  const r = range();
  const days = r ? Math.max(1, Math.round((Math.min(dateOf(r.to), dateOf(todayISO())) - dateOf(r.from)) / 86400000) + 1) : 1;
  view.push(h("div", { class: "hero" }, h("p", { class: "what", text: "Dépensé " + periodText() }),
    h("p", { class: "big num loss", text: "−" + money(total) }),
    days > 1 ? h("div", { class: "hero-sub" }, h("span", { class: "prev num", text: `Environ ${money(Math.round(total / days))} par jour` })) : null));
  // Par catégorie : de la plus grosse à la plus petite.
  const byCat = DAILY_CATS.map(([k, l]) => ({ k, l, c: ops.filter((o) => (o.cat || "autre") === k).reduce((a, o) => a + o.cents, 0) })).filter((x) => x.c).sort((a, b) => b.c - a.c);
  view.push(h("section", { class: "card" }, h("div", { class: "card-head" }, h("h2", { text: "Par catégorie" })),
    h("div", { class: "dbars" }, byCat.map((x) => {
      const bar = h("span", { class: "dbar-fill" }); bar.style.width = Math.max(3, Math.round((x.c / byCat[0].c) * 100)) + "%";
      return h("div", { class: "dbar" }, h("span", { class: "dbar-lab", text: x.l }), h("span", { class: "dbar-track" }, bar), h("strong", { class: "num", text: money(x.c) }));
    }))));
  view.push(h("h2", { class: "sec", text: "Le détail" }));
  view.push(h("div", { class: "group" }, [...ops].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 200).map((o) =>
    h("button", { type: "button", class: "row", onclick: () => opSheet(o) },
      h("span", { class: "main" }, h("span", { class: "name", text: o.label || DAILY_LABEL[o.cat || "autre"] }),
        h("span", { class: "sub", text: `${DAILY_LABEL[o.cat || "autre"]}, ${niceDate(o.date)}` })),
      h("span", { class: "amt num loss", text: "−" + money(o.cents) })))));
  return view;
}

// Budgets du quotidien, catégorie par catégorie, avec une alerte si l'ensemble dépasse ce que tes revenus permettent.
function catAvg(k) {
  const ms = monthsBack(3, true);
  return Math.round(ms.reduce((a, m) => a + dailyOps(between(data.ops, m.from, m.to)).filter((o) => (o.cat || "autre") === k).reduce((s0, o) => s0 + o.cents, 0), 0) / 3);
}
function livingBudget() { const P = planOf(); return P.R > 0 ? Math.max(0, P.R - P.needs - Math.round((P.R * P.savePct) / 100)) : 0; }
function budgetSheet(cat) {
  const cb = data.settings.catBudgets || {};
  const sel = h("select", { "aria-label": "Catégorie" }, DAILY_CATS.map(([k, l]) => h("option", { value: k, text: l + (cb[k] && k !== cat ? " (déjà un budget)" : "") })));
  sel.value = cat || DAILY_CATS.find(([k]) => !cb[k])[0];
  const amount = h("input", { class: "amount num", inputmode: "decimal", autocomplete: "off", placeholder: "0,00 €", "aria-label": "Budget par mois", value: cat && cb[cat] ? amountText(cb[cat]) : "" });
  const err = h("p", { class: "err", role: "alert" });
  const hint = h("p", { class: "hint budget-hint" });
  const others = () => Object.entries(cb).filter(([k]) => k !== sel.value).reduce((a, [, v]) => a + v, 0);
  const sync = () => {
    const avg = catAvg(sel.value), room = livingBudget() - others();
    hint.textContent = (avg ? `Tu dépenses en moyenne ${money(avg)} par mois en ${DAILY_LABEL[sel.value].toLowerCase()}. ` : "") +
      (livingBudget() ? (room > 0 ? `Il te reste ${money(room)} par mois à répartir pour vivre, après tes obligations et ton épargne.` : "▼ Tes autres budgets prennent déjà tout ce que tes revenus permettent.") : "");
  };
  sel.addEventListener("change", sync);
  const form = formWith(err, h("h2", { id: "sheet-title", text: cat ? "Modifier le budget" : "Nouveau budget" }),
    h("label", { class: "field" }, h("span", { text: "Catégorie" }), sel),
    h("label", { class: "field" }, h("span", { text: "Budget par mois" }), amount), hint, err,
    sheetButtons("Enregistrer", cat ? h("button", { class: "btn danger", type: "button", text: "Retirer ce budget", onclick: () => {
      delete cb[cat]; data.settings.catBudgets = cb; save(); closeSheet(); render(null); toast("Budget retiré"); } }) : null));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const c = parseAmount(amount.value);
    if (c === null || c <= 0) { err.textContent = "Indique un montant, par exemple 80."; amount.focus(); return; }
    if (cat && cat !== sel.value) delete cb[cat];
    cb[sel.value] = c; data.settings.catBudgets = cb;
    if (!save()) { err.textContent = "Impossible d'enregistrer."; return; }
    closeSheet(); render(null);
    const room = livingBudget() - Object.values(cb).reduce((a, v) => a + v, 0);
    toast(livingBudget() && room < 0 ? `▼ Tes budgets dépassent de ${money(-room)} ce que tes revenus permettent` : `Budget ${DAILY_LABEL[sel.value]} : ${money(c)} par mois`, room < 0);
  });
  openSheet(form);
  sync();
}
function dailyBudgetCard() {
  const cb = data.settings.catBudgets || {}, keys = Object.keys(cb);
  const now = new Date(), m = monthRange(0), mops = dailyOps(between(data.ops, m.from, todayISO()));
  const leftDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
  const spentOf = (k) => mops.filter((o) => (o.cat || "autre") === k).reduce((a, o) => a + o.cents, 0);
  if (!keys.length) return h("button", { type: "button", class: "add-act", text: "Fixer un budget par catégorie (courses, essence, sorties…)", onclick: () => budgetSheet(null) });
  const total = keys.reduce((a, k) => a + cb[k], 0), living = livingBudget();
  const rows = keys.sort((a, b) => spentOf(b) / cb[b] - spentOf(a) / cb[a]).map((k) => {
    const sp = spentOf(k), left = cb[k] - sp, over = left < 0;
    const bar = h("span", { class: over ? "hot" : sp > cb[k] * 0.8 ? "warm" : "" }); bar.style.width = Math.min(100, pctOf(sp, cb[k])) + "%";
    return h("button", { type: "button", class: "bud-row", onclick: () => budgetSheet(k) },
      h("div", { class: "bud-head" }, h("strong", { text: DAILY_LABEL[k] }), h("span", { class: "num", text: `${money(sp)} / ${money(cb[k])}` })),
      h("div", { class: "pl-track" }, bar),
      h("span", { class: "bud-sub num " + (over ? "loss" : ""), text: over ? `▼ Dépassé de ${money(-left)}` : `Reste ${money(left)}, soit ${money(Math.floor(left / leftDays))} par jour` }));
  });
  return h("section", { class: "card budget" },
    h("div", { class: "card-head" }, h("h2", { text: "Budgets de " + MONTHS_LONG[now.getMonth()] }), h("button", { class: "link small", type: "button", text: "Ajouter", onclick: () => budgetSheet(null) })),
    rows,
    living && total > living ? h("p", { class: "small loss bud-warn", text: `▼ Tes budgets (${money(total)}) dépassent ce que tu peux dépenser par mois pour vivre (${money(living)}), d'après tes revenus des 3 derniers mois. Baisse-en un ou gagne plus.` })
      : living ? h("p", { class: "small muted bud-warn", text: `Tu peux dépenser environ ${money(living)} par mois pour vivre, après tes obligations et ton épargne. Budgets : ${money(total)}.` }) : null);
}

// ---------- Notes : appui long, toutes les options ----------
function askText({ title, value = "", ok = "Enregistrer", placeholder = "" }) {
  return new Promise((resolve) => {
    const dlg = h("dialog", { class: "ask", "aria-labelledby": "askt-title" });
    let done = false;
    const input = h("input", { class: "ask-input free", maxlength: "80", autocomplete: "off", value, placeholder, "aria-label": title });
    const finish = (v) => { if (done) return; done = true; dlg.classList.add("out"); setTimeout(() => { try { dlg.close(); } catch (e) {} dlg.remove(); }, REDUCED ? 0 : 160); resolve(v); };
    const form = h("form", { class: "ask-in" }, h("h2", { id: "askt-title", text: title }), input,
      h("div", { class: "ask-btns" }, h("button", { class: "btn", type: "button", text: "Annuler", onclick: () => finish(null) }), h("button", { class: "btn primary", type: "submit", text: ok })));
    form.addEventListener("submit", (e) => { e.preventDefault(); finish(input.value.trim()); });
    dlg.append(form);
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(null); });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) finish(null); });
    document.body.append(dlg); dlg.showModal();
    input.focus(); input.select();
  });
}
function noteActions(n) {
  if (menu.open) menu.close();
  const act = (label, fn, cls) => h("button", { type: "button", class: "act-item" + (cls ? " " + cls : ""), text: label, onclick: () => { closeSheet(); fn(); } });
  const sec = n.sectionId ? sectionById(n.sectionId) : null;
  const done = (msg) => { n.updated = new Date().toISOString(); save(); render(null); toast(msg); };
  openSheet(h("div", { class: "actions" },
    h("div", { class: "act-head" }, h("strong", { text: noteTitle(n) }), h("span", { class: "muted small", text: sec ? sec.name : "Note générale" })),
    act("Ouvrir et modifier", () => noteSheet(n)),
    act("Renommer", async () => {
      const v = await askText({ title: "Renommer la note", value: noteTitle(n) === "Nouvelle note" ? "" : noteTitle(n), placeholder: "Titre" });
      if (!v) return;
      if (n.rich) { const i = n.rich.findIndex((b) => b.r.some((x) => x.x.trim())); if (i < 0) n.rich.unshift({ t: "title", r: [{ x: v }] }); else n.rich[i] = { t: n.rich[i].t, r: [{ x: v }] }; n.body = richText(n.rich); }
      else { const lines = n.body.split("\n"), i = lines.findIndex((l) => l.trim()); if (i < 0) n.body = v; else { lines[i] = v; n.body = lines.join("\n"); } }
      done("Note renommée");
    }),
    act(n.pinned ? "Désépingler" : "Épingler en haut", () => { n.pinned = !n.pinned; done(n.pinned ? "Note épinglée" : "Note désépinglée"); }),
    act("Déplacer vers une activité", () => noteMoveSheet(n)),
    act("Dupliquer", () => {
      const now = new Date().toISOString(), lines = n.body.split("\n"), i = lines.findIndex((l) => l.trim());
      if (i >= 0) lines[i] = (lines[i] + " (copie)").slice(0, 200);
      const copy = { id: uid(), sectionId: n.sectionId, body: lines.join("\n"), created: now, updated: now, pinned: false };
      if (n.rich) { copy.rich = JSON.parse(JSON.stringify(n.rich)); const b = copy.rich.find((x) => x.r.some((r) => r.x.trim())); if (b) b.r.push({ x: " (copie)" }); copy.body = richText(copy.rich); }
      if (n.tint) copy.tint = n.tint;
      data.notesList.push(copy);
      save(); render(null); toast("Note dupliquée");
    }),
    act("Partager ou copier", async () => {
      try { if (navigator.share) { lockHold(); await navigator.share({ text: n.body }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
      try { await navigator.clipboard.writeText(n.body); toast("Note copiée"); } catch (e) { toast("Copie impossible sur cet appareil"); }
    }),
    act("Supprimer", async () => {
      if (!(await ask({ title: "Supprimer cette note ?", text: `« ${noteTitle(n)} » reste 30 jours dans la corbeille.` }))) return;
      const entry = trashPut("note", n, noteTitle(n));
      data.notesList = data.notesList.filter((x) => x !== n);
      trashed(entry, "Note supprimée");
    }, "danger"),
    act("Annuler", () => {}, "cancel")));
}
function noteMoveSheet(n) {
  const opt = (sid, label, dot) => h("button", { type: "button", class: "act-item" + (n.sectionId === sid ? " current" : ""), "aria-current": n.sectionId === sid ? "true" : null,
    onclick: () => { n.sectionId = sid; n.updated = new Date().toISOString(); save(); closeSheet(); render(null); toast("Note déplacée"); } }, dot || null, label);
  openSheet(h("div", { class: "actions" }, h("h2", { id: "sheet-title", text: "Déplacer la note" }),
    opt("", "Note générale"), liveSecs().map((x) => opt(x.id, x.name, secDot(x, "sw")))));
}

// ---------- Corbeille et archives, toujours à portée ----------
function trashButton() {
  const n = data.trash.length;
  return h("a", { href: "#/corbeille", class: "round m-trashbtn", "aria-label": `Corbeille et archives${n ? ", " + n + " élément" + (n > 1 ? "s" : "") : ""}`,
    onclick: () => { navDir = "fade"; menu.close(); } }, trashIcon(20), n ? h("span", { class: "m-badge", text: String(n) }) : null);
}

// ---------- Feuilles d'ajout et de modification ----------
const sheet = document.getElementById("sheet");
let sheetCloseT = 0;
function openSheet(content, cls) {
  clearTimeout(sheetCloseT);
  const swap = sheet.open && !sheet.classList.contains("closing");
  sheet.style.transition = ""; sheet.style.transform = ""; sheet.style.removeProperty("--bd");
  sheet.className = (cls || "") + (swap ? " swap" : "");
  sheet.replaceChildren(h("div", { class: "sheet-grab", "aria-hidden": "true" }), h("button", { type: "button", class: "sheet-x", "aria-label": "Fermer", onclick: closeSheet }, xIcon()), h("div", { class: "sheet-in" }, content));
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  if (performance.now() - lastTouchEnd < 60 && !ghostArmed) ghostArm();
}
// Fermeture : la feuille redescend en douceur (vitesse du doigt reprise si on l'a lancée).
function closeSheet(v) {
  if (!sheet.open || sheet.classList.contains("closing")) return;
  if (REDUCED) { sheet.close(); return; }
  const h0 = sheet.offsetHeight || 600, cur = new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42 || 0;
  const dur = Math.round(Math.max(180, Math.min(320, (h0 - cur) / Math.max(1.6, (typeof v === "number" ? v : 0) * 1.2))));
  sheet.classList.add("closing");
  sheet.style.setProperty("--sd", dur + "ms");
  sheet.style.transition = `transform ${dur}ms cubic-bezier(.32,.72,0,1)`;
  sheet.style.transform = `translate3d(0,${h0 + 30}px,0)`;
  sheetCloseT = setTimeout(() => { sheet.close(); }, dur);
}
sheet.addEventListener("close", () => { clearTimeout(sheetCloseT); sheet.classList.remove("closing", "swap"); sheet.style.transition = ""; sheet.style.transform = ""; sheet.style.removeProperty("--bd"); });
sheet.addEventListener("cancel", (e) => { e.preventDefault(); closeSheet(); });
sheet.addEventListener("click", (e) => { if (e.target === sheet) closeSheet(); });
// Tirer la feuille vers le bas pour la fermer, comme sur iPhone. Elle suit le doigt et ne bouge jamais de côté.
(function sheetDrag() {
  let st = null;
  const scrolledInside = (el) => { for (let n = el; n && n !== sheet; n = n.parentElement) if (n.scrollHeight > n.clientHeight + 2 && n.scrollTop > 0 && getComputedStyle(n).overflowY !== "visible") return true; return false; };
  sheet.addEventListener("touchstart", (e) => {
    st = null;
    if (e.touches.length !== 1 || sheet.classList.contains("closing")) return;
    const tg = e.target;
    if (tg.closest && tg.closest("textarea, select, [contenteditable=true], .ex-plot, .no-drag, input[type=range]")) return;
    if (scrolledInside(tg)) return;
    const p = e.touches[0];
    st = { x: p.clientX, y: p.clientY, on: false, d: 0, v: 0, ly: p.clientY, lt: performance.now() };
  }, { passive: true });
  sheet.addEventListener("touchmove", (e) => {
    if (!st) return;
    const p = e.touches[0], dy = p.clientY - st.y, dx = p.clientX - st.x;
    if (!st.on) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { st = null; return; }
      if (dy > 8 && sheet.scrollTop <= 0) { st.on = true; st.y = p.clientY; sheet.style.transition = "none"; if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }
      else { if (Math.abs(dy) > 8) st = null; return; }
    }
    if (e.cancelable) e.preventDefault();
    const now = performance.now();
    st.v = (p.clientY - st.ly) / Math.max(1, now - st.lt); st.ly = p.clientY; st.lt = now;
    const raw = p.clientY - st.y, d = raw > 0 ? raw : raw / 6;
    st.d = d;
    sheet.style.transform = `translate3d(0,${d}px,0)`;
    sheet.style.setProperty("--bd", String(Math.max(0, Math.min(1, 1 - d / (sheet.offsetHeight || 600)))));
  }, { passive: false });
  const end = () => {
    if (!st || !st.on) { st = null; return; }
    const g = st; st = null;
    if (g.d > Math.min(130, (sheet.offsetHeight || 600) * 0.25) || g.v > 0.55) closeSheet(g.v);
    else { sheet.style.transition = "transform .38s cubic-bezier(.32,.72,0,1)"; sheet.style.transform = ""; sheet.style.removeProperty("--bd"); }
  };
  sheet.addEventListener("touchend", end, { passive: true });
  sheet.addEventListener("touchcancel", end, { passive: true });
})();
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
  // Répéter : l'opération devient récurrente (chaque semaine, mois, an ou tous les X jours).
  const repBox = h("input", { type: "checkbox" });
  const repFreq = h("select", { "aria-label": "Fréquence" }, Object.entries(FREQS).map(([k, l]) => h("option", { value: k, text: l })));
  repFreq.value = "month";
  const repEvery = h("input", { class: "every-in num", type: "number", inputmode: "numeric", min: "1", max: "365", value: "28", "aria-label": "Nombre de jours entre deux fois" });
  const repEveryWrap = h("div", { class: "every-row", hidden: true }, repEvery, h("span", { text: "jours" }));
  const repWrap = h("div", { class: "rep-box", hidden: true }, h("label", { class: "field" }, h("span", { text: "Fréquence" }), repFreq), repEveryWrap);
  repBox.addEventListener("change", () => { repWrap.hidden = !repBox.checked; });
  repFreq.addEventListener("change", () => { repEveryWrap.hidden = repFreq.value !== "days"; });
  const urssafHint = h("p", { class: "hint urs-hint" });
  const updateHint = () => {
    const checked = form.querySelector("input[type=radio]:checked");
    const c = parseAmount(amount.value), rate = rateOf(select.value, isDate(date.value) ? date.value : todayISO());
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
    editing ? null : h("label", { class: "check" }, repBox, h("span", { text: "Répéter : c'est une opération récurrente" })),
    editing ? null : repWrap,
    sheetButtons("Enregistrer", editing ? h("button", { class: "btn danger", type: "button", text: "Supprimer",
      onclick: async () => {
        if (!(await ask({ title: "Supprimer cette opération ?", text: `${TYPE_LABEL[op.type]} de ${money(op.cents)}${op.label ? " « " + op.label + " »" : ""}. Elle reste 30 jours dans la corbeille.` }))) return;
        const entry = trashPut("op", op, (op.label || TYPE_LABEL[op.type]) + " " + money(op.cents), { pending: data.pending.includes(op) });
        data.ops = data.ops.filter((x) => x !== op);
        data.pending = data.pending.filter((x) => x !== op);
        closeSheet(); trashed(entry, "Opération supprimée");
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
    const fields = { sectionId: select.value, type, cents, date: date.value, label: label.value.trim().slice(0, 80), pay: payOk(pay.value), need: type !== "rev" && needBox.checked, cat: op && op.cat && type === "dep" ? op.cat : "" };
    if (!sectionById(fields.sectionId)) return;
    if (!editing && repBox.checked) {
      const ev = Math.round(Number(repEvery.value));
      if (repFreq.value === "days" && !(ev >= 1 && ev <= 365)) { err.textContent = "Indique un nombre de jours entre 1 et 365."; return; }
      const r = { id: uid(), sectionId: fields.sectionId, type, cents, freq: FREQS[repFreq.value] ? repFreq.value : "month", every: repFreq.value === "days" ? ev : 0,
        day: Number(date.value.slice(8)), next: date.value, label: fields.label, need: fields.need, paused: false };
      data.recurring.push(r);
      const before = new Set(data.ops.map((o) => o.id).concat(data.pending.map((o) => o.id)));
      applyRecurring();
      if (!save()) { err.textContent = "Impossible d'enregistrer."; return; }
      closeSheet(); render("fade");
      toast(`Récurrent : ${recName(r)}, ${freqText(r).toLowerCase()}`, false, { label: "Annuler", fn: () => {
        data.recurring = data.recurring.filter((x) => x !== r);
        data.ops = data.ops.filter((o) => before.has(o.id)); data.pending = data.pending.filter((o) => before.has(o.id));
        save(); render("fade"); toast("Annulé"); } });
      return;
    }
    data.ops = data.ops.filter((x) => x !== op);
    data.pending = data.pending.filter((x) => x !== op);
    const id = op ? op.id : uid();
    if (pendingBox.checked) data.pending.push({ id, ...fields, expected: expected.value });
    else data.ops.push({ id, ...fields, rec: op && op.rec ? op.rec : "" });
    if (!save()) { err.textContent = "Impossible d'enregistrer : stockage plein ou bloqué. Fais une sauvegarde."; return; }
    closeSheet(); render("fade");
    const gtip = !pendingBox.checked && !editing && type === "rev" ? goalTip(fields) : "";
    // Ajout par erreur ? « Annuler » le retire tout de suite.
    toast((pendingBox.checked ? "Ajoutée aux opérations à clarifier" : editing ? "Opération modifiée" : "Opération ajoutée") + (gtip ? ". " + gtip : ""), !!gtip,
      editing ? null : { label: "Annuler", fn: () => { data.ops = data.ops.filter((x) => x.id !== id); data.pending = data.pending.filter((x) => x.id !== id); save(); render("fade"); toast("Ajout annulé"); } });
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
  const preset = sec ? (TAX_PRESETS.some(([v]) => v !== "custom" && Number(v) === sec.rate) || [12.3, 21.2].includes(sec.rate) ? String(sec.rate) : "custom") : "21.3";
  const presets = TAX_PRESETS.slice();
  // Un ancien taux (12,3 % ou 21,2 %) reste choisissable tel quel, pour ne rien changer sans le vouloir.
  if (sec && [12.3, 21.2].includes(sec.rate)) presets.splice(3, 0, [String(sec.rate), `Ancien taux (${pctText(sec.rate)})`]);
  const tax = h("select", { "aria-label": "Statut URSSAF" }, presets.map(([v, l]) => h("option", { value: v, text: l })));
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
  const taxHint = tip("info", "Quel statut choisir ?", "Vinted avec tes propres affaires : « Pas concerné ». Micro-entreprise : le taux (cotisations et formation professionnelle, chiffres 2026) est retiré de chaque revenu pour te donner ton net.");
  const reBox = h("input", { type: "checkbox", checked: sec ? reinvestOnOf(sec) : false });
  const reWrap = h("label", { class: "check" }, reBox, h("span", null, h("strong", { text: "Je réinvestis dans cette activité" }),
    h("span", { class: "sub-hint", text: "Pour l'achat-revente. Pas pour Uber : ajoute toi-même le matériel en « Investi »." })));
  const vlBox = h("input", { type: "checkbox", checked: sec ? !!sec.vl : false });
  const vlWrap = h("label", { class: "check" }, vlBox, h("span", null, h("strong", { text: "Impôt payé avec l'URSSAF" }),
    h("span", { class: "sub-hint", text: "Versement libératoire : 1 % ventes, 1,7 % services." })));
  let taxTouched = editing;
  tax.addEventListener("change", () => { taxTouched = true; customWrap.hidden = tax.value !== "custom"; });
  const syncKind = () => {
    const k = (kinds.querySelector("input:checked") || {}).value || "service";
    taxWrap.hidden = k === "perso";
    taxHint.hidden = k === "perso";
    if (!taxTouched) { tax.value = k === "revente" ? "12.4" : k === "perso" ? "0" : "21.3"; customWrap.hidden = true; }
    vlWrap.hidden = k === "perso";
    reWrap.hidden = k === "perso";
    if (!editing) reBox.checked = k === "revente";
    if (k === "perso") customWrap.hidden = true;
  };
  kinds.addEventListener("change", syncKind);
  // Changement de taux : par défaut à partir d'aujourd'hui, les revenus d'avant gardent l'ancien taux.
  const hasPast = editing && opsOf(sec.id).some((o) => o.type === "rev" && o.date < todayISO());
  const whenName = "w-" + uid();
  const whenWrap = h("div", { class: "field when", hidden: true }, h("span", { text: "Ce nouveau taux s'applique…" }),
    h("label", { class: "check" }, h("input", { type: "radio", name: whenName, value: "today", checked: true }), h("span", { text: "À partir d'aujourd'hui : tes revenus d'avant gardent leur ancien taux" })),
    h("label", { class: "check" }, h("input", { type: "radio", name: whenName, value: "all" }), h("span", { text: "Sur tout l'historique (pour corriger une erreur)" })));
  const formRate = () => {
    const k = (kinds.querySelector("input:checked") || {}).value || "service";
    if (k === "perso") return 0;
    return tax.value === "custom" ? clampNum(custom.value.replace(",", "."), 0, 50, NaN, 10) : clampNum(tax.value, 0, 50, 0, 10);
  };
  const syncWhen = () => { if (!hasPast) return; const r = formRate(); whenWrap.hidden = !(Number.isFinite(r) && r !== sec.rate); };
  kinds.addEventListener("change", syncWhen); tax.addEventListener("change", syncWhen); custom.addEventListener("input", syncWhen);
  const form = formWith(err,
    h("h2", { id: "sheet-title", text: editing ? "Modifier l'activité" : "Nouvelle activité" }),
    !editing && archivedSecs().length ? h("button", { type: "button", class: "arch-btn", onclick: archivedSheet },
      h("span", { text: "Relancer une activité archivée" }), h("span", { class: "arch-count", text: String(archivedSecs().length) })) : null,
    h("label", { class: "field" }, h("span", { text: "Nom" }), name),
    err,
    h("div", { class: "field" }, h("span", { text: "Quel genre d'activité ?" }), kinds),
    taxWrap, customWrap, whenWrap, vlWrap, reWrap,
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
      kind: Object.keys(KINDS).includes(kind) ? kind : "service", rate, vl: kind !== "perso" && vlBox.checked ? (kind === "revente" ? 1 : 1.7) : 0, reinvestOn: kind !== "perso" && reBox.checked };
    let msg = editing ? "Activité modifiée" : "Activité créée";
    if (editing) {
      if (rate !== sec.rate) {
        const when = (form.querySelector(`input[name="${whenName}"]:checked`) || {}).value;
        if (hasPast && when !== "all") {
          const t0 = todayISO();
          sec.rates = sec.rates.filter((r) => r.from < t0).concat({ from: t0, rate });
          msg = `Nouveau taux appliqué à partir d'aujourd'hui (${pctText(rate)})`;
        } else sec.rates = [{ from: "2000-01-01", rate }];
      }
      Object.assign(sec, fields);
    } else data.sections.push({ id: uid(), notes: "", ...fields, rates: [{ from: "2000-01-01", rate }] });
    if (!save()) { err.textContent = "Impossible d'enregistrer : stockage plein ou bloqué."; return; }
    closeSheet(); render("fade"); toast(msg);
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
    h("div", { class: "field" }, h("span", { text: "Couleur" }), goalTonePicker(g ? g.color : GOAL_TONES[data.goals.length % GOAL_TONES.length][0])),
    sheetButtons(editing ? "Enregistrer" : "Créer l'objectif", editing ? h("button", { class: "btn danger", type: "button", text: "Supprimer l'objectif",
      onclick: async () => {
        if (!(await ask({ title: `Supprimer « ${g.name} » ?`, text: "L'objectif et ses versements restent 30 jours dans la corbeille." }))) return;
        const entry = trashPut("goal", g, g.name);
        data.goals = data.goals.filter((x) => x.id !== g.id);
        closeSheet(); trashed(entry, "Objectif supprimé");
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
    const gc = (form.querySelector(".gtones input:checked") || {}).value;
    const goalColor = isColor(gc) ? gc : GOAL_TONES[0][0];
    if (editing) Object.assign(g, { name: n, target: t, deadline: deadline.value, color: goalColor });
    else data.goals.push({ id: uid(), name: n, target: t, deadline: deadline.value, created: todayISO(), color: goalColor,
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
        onclick: async () => {
          if (!(await ask({ title: `Retirer ${money(c.cents)} ?`, text: "Le versement reste 30 jours dans la corbeille.", ok: "Retirer" }))) return;
          const entry = trashPut("contrib", c, `${money(c.cents)} pour ${g.name}`, { goalId: g.id });
          g.contribs = g.contribs.filter((x) => x.id !== c.id); closeSheet(); trashed(entry, "Versement retiré");
        } })))) : null;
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
function toast(msg, long, action) {
  document.querySelectorAll(".toast").forEach((x) => x.remove());
  const t = h("div", { class: "toast" + (long ? " long" : "") + (action ? " has-act" : ""), role: "status" }, h("span", { text: msg }),
    action ? h("button", { type: "button", class: "toast-act", text: action.label, onclick: () => { t.remove(); action.fn(); } }) : null);
  document.body.append(t);
  const d = action ? 6000 : long ? 4500 : 1800;
  setTimeout(() => t.classList.add("out"), d);
  setTimeout(() => t.remove(), d + 500);
}

// ---------- Sauvegarde / restauration ----------
async function exportData() {
  lockHold();
  const today = todayISO();
  const file = new File([JSON.stringify(backupPayload(), null, 1)], backupName(), { type: "application/json" });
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
    if (!(await ask({ title: "Restaurer cette sauvegarde ?", text: `Les données de cet appareil seront remplacées (${incoming.sections.length} activités, ${incoming.ops.length} opérations, ${incoming.goals.length} objectifs).`, ok: "Restaurer", danger: false, icon: "info" }))) return;
    data = incoming; loadBroken = false;
    save(); go("#/", "fade");
  } catch (e) {
    alert("Ce fichier n'est pas une sauvegarde de l'appli.");
  }
}

// ---------- Affichage ----------
const app = document.getElementById("app");
// Les gros montants rétrécissent au lieu d'être coupés (5.6).
function fitNums(root) {
  root.querySelectorAll(".cg-hero strong").forEach((el) => {
    el.style.fontSize = "";
    let fs = parseFloat(getComputedStyle(el).fontSize), n = 0;
    while (el.scrollWidth > el.clientWidth + 1 && fs > 14 && n++ < 20) { fs -= 1; el.style.fontSize = fs + "px"; }
  });
}
function render(dir) {
  applyTheme();
  if (document.getElementById("lock")) return;
  const r = currentRoute();
  if (r.page !== "dash" && r.page !== "act") lastHero = 0;
  const kids = buildView(r);
  // Les boutons flottants vivent hors de la page animée : ils restent fixés en bas de l'écran.
  app.replaceChildren(...kids.filter((el) => !isFloat(el)));
  floatBox().replaceChildren(...kids.filter(isFloat));
  fitNums(app);
  if (backupDue()) setTimeout(remindIfDue, 900);
  if (!saveOk || loadBroken) app.prepend(h("div", { class: "banner", role: "alert", text: loadBroken ? "Tes données n'ont pas pu être lues. Rien n'a été écrasé : va dans Réglages et sauvegarde pour restaurer une copie." : "Attention : l'appli n'arrive pas à enregistrer sur cet appareil. Va dans Menu, puis Réglages et sauvegarde." }));
  app.classList.toggle("is-analyse", r.page === "analyse");
  schedulePeeks();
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
  if (skipRender) { skipRender = false; lastHash = location.hash; return; }
  closeSheet();
  if (menu.open) menu.close();
  lastHero = 0;
  render(navDir || "fade");
  navDir = "fade";
  if (location.hash !== lastHash) window.scrollTo(0, 0);
  lastHash = location.hash;
});
// Démarrage : si le stockage principal est vide, l'appli reprend sa copie automatique ; puis le verrou s'il est activé.
(async function boot() {
  try {
    if (encOn()) { /* coffre : rien en clair, on attend Face ID ou la clé de secours */ }
    else if (!localStorage.getItem(KEY)) {
      const back = await idbGet("latest");
      if (back) { data = clean(JSON.parse(back)); applyRecurring(); save(); }
    } else scheduleCopy();
  } catch (e) {}
  try {
    if (!sessionStorage.getItem(KEEP_ROUTE) && location.hash && location.hash !== "#/") history.replaceState(null, "", location.pathname + location.search);
    sessionStorage.removeItem(KEEP_ROUTE);
  } catch (e) {}
  lastHash = location.hash;
  if (!encOn()) chatLoad();
  protectStorage();
  if (!showLock(true)) render("fade");
})();

// Quand une nouvelle version arrive, l'appli se recharge une fois toute seule pour l'afficher.
if ("serviceWorker" in navigator && location.protocol === "https:") {
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    try { sessionStorage.setItem(KEEP_ROUTE, "1"); } catch (e) {}
    location.reload();
  });
  navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" })
    .then((reg) => {
      swReg = reg;
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
    })
    .catch(() => {});
}
