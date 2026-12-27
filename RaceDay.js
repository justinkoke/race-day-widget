// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: yellow; icon-glyph: bicycle;

// Race Day — follow one rider at a meet published on https://6-v.org
//
// Setup: run this script inside Scriptable to choose the race and rider.
// Optional per-widget override (long-press widget > Edit Widget > Parameter):
//   Rider Name                e.g.  Georgie Turnbull
//   race | Rider Name         e.g.  Shepparton | Georgie Turnbull
//                                   auto | Georgie Turnbull
//                                   https://6-v.org/archive/2027/track/vxmas/scc/ | Georgie Turnbull

const SITE = "https://6-v.org";
const FULL_SCAN_MS = 30 * 60 * 1000; // re-read every event this often
const MEETS_MS = 3 * 60 * 60 * 1000; // re-read the race list this often
const BATCH = 8; // parallel requests

// ---------------------------------------------------------------------------
// Data: parsing and model (no Scriptable APIs in this section)
// ---------------------------------------------------------------------------

const clean = (s) =>
  s == null
    ? ""
    : String(s)
        .replace(/[\u00a0\u2000-\u200a\u3000]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

const norm = (s) =>
  clean(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function hash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

function splitName(raw) {
  const s = clean(raw);
  const m = s.match(/^(.*?)\s*\(([^()]*)\)$/);
  return m ? { name: m[1], club: m[2] } : { name: s, club: "" };
}

// "Georgie TURNBULL" -> "Georgie Turnbull"
function niceName(name) {
  return name
    .split(" ")
    .map((w) =>
      w.length > 1 && w === w.toUpperCase()
        ? w.toLowerCase().replace(/(^|[-'])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
        : w
    )
    .join(" ");
}

function matchRider(rowName, query) {
  const a = norm(rowName);
  const q = norm(query);
  if (!q) return false;
  if (a === q) return true;
  const have = a.split(" ");
  return q.split(" ").every((t) => have.includes(t));
}

function ordinal(n) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return n + "th";
  return n + (["th", "st", "nd", "rd"][n % 10] || "th");
}

function placeLabel(rank) {
  const m = rank.match(/^(\d+)\.?$/);
  return m ? ordinal(parseInt(m[1], 10)) : rank.toUpperCase();
}

const CAT_RE =
  /^((?:[MWU]\d{1,2}|Men|Women|Boys|Girls)(?:\s+Under\s+\d+)?(?:\s+[A-E]\s+Grade)?)\s+(.+)$/i;

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

function parseDate(dateStr) {
  const m = clean(dateStr).match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/);
  if (!m) return null;
  const mon = MONTHS.indexOf(m[2].toLowerCase());
  if (mon < 0) return null;
  return new Date(parseInt(m[3], 10), mon, parseInt(m[1], 10)).getTime();
}

// Race links on the 6-v.org home page
function parseMeetLinks(html) {
  const out = [];
  const re = /<a href="(\/archive\/[^"]+\/)"[^>]*>([^<]+)<\/a>/g;
  let m;
  while ((m = re.exec(html))) out.push({ title: clean(m[2]), base: SITE + m[1] });
  return out;
}

function parseIndex(json, base) {
  const rep = json.report || {};
  const str = rep.strings || {};
  const sec = Object.values(json.sections || {}).find((s) => s.type === "eventindex");
  if (!sec) throw new Error("No event index");
  const events = [];
  for (const l of sec.lines || []) {
    if (!Array.isArray(l) || !l[4]) continue;
    events.push({ pos: events.length, no: clean(l[0]), name: clean(l[2]), id: l[4] });
  }
  return {
    base,
    short: clean(rep.shortname) || clean(str.title),
    title: clean(str.title),
    dateMs: parseDate(str.datestr),
    status: clean(rep.reportstatus) || (rep.provisional ? "provisional" : "final"),
    events,
  };
}

function parseEvent(json) {
  const rows = [];
  let done = false;
  let blank = false;
  for (const sec of Object.values(json.sections || {})) {
    for (const l of sec.lines || []) {
      if (!Array.isArray(l)) continue;
      if (!clean(l[2])) {
        blank = true; // start list not drawn yet
        continue;
      }
      const rank = clean(l[0]);
      if (rank) done = true;
      rows.push(
        Object.assign(splitName(l[2]), { rank, no: clean(l[1]), info: clean(l[3]), time: clean(l[4]) })
      );
    }
    if (/\bResult$/i.test(clean(sec.subheading))) done = true;
  }
  if (!rows.length) blank = true;
  return { done, blank, serial: parseFloat((json.report || {}).serialno) || 0, rows };
}

function median(a) {
  const s = a.slice().sort((x, y) => x - y);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

// Typical seconds between results being published, from the latest finishes
function pace(serials) {
  const s = serials.filter(Boolean).sort((a, b) => a - b).slice(-12);
  const gaps = [];
  for (let i = 1; i < s.length; i++) {
    const g = s[i] - s[i - 1];
    if (g > 20 && g < 15 * 60) gaps.push(g);
  }
  return gaps.length >= 3 ? median(gaps) : null;
}

// events: { id: { d: done, b: blank rows, s: serial, r: rider row or null } }
function buildModel(index, events, riderQuery, now) {
  const mine = [];
  let lastDonePos = -1;
  const doneSerials = [];
  for (const e of index.events) {
    const ce = events[e.id];
    if (!ce) continue;
    if (ce.d) {
      lastDonePos = e.pos;
      doneSerials.push(ce.s);
    }
    if (ce.r) mine.push({ e, ce });
  }

  const model = {
    meet: { short: index.short, title: index.title, status: index.status, base: index.base },
    query: riderQuery,
    updated: now,
    rider: null,
    events: [],
    latest: null,
    next: null,
    done: 0,
  };
  if (!mine.length) return model;

  // category: the most common leading "W11" / "M17 A Grade" / "Men B Grade"
  const cats = {};
  let cat = "";
  for (const { e } of mine) {
    const m = e.name.match(CAT_RE);
    if (!m) continue;
    const c = m[1].replace(/\bgrade\b/i, "Grade");
    cats[c] = (cats[c] || 0) + 1;
    if (!cat || cats[c] > cats[cat]) cat = c;
  }

  const first = mine[0].ce.r;
  model.rider = { name: niceName(first.name), no: first.no, club: first.club, cat };

  for (const { e, ce } of mine) {
    const m = e.name.match(CAT_RE);
    const item = {
      pos: e.pos,
      no: e.no,
      id: e.id,
      name: e.name,
      short: m ? m[2] : e.name,
      info: ce.r.info,
      time: ce.r.time,
      state: ce.d ? "result" : "pending",
      place: "",
    };
    if (ce.d) {
      item.place = ce.r.rank ? placeLabel(ce.r.rank) : "–";
      if (ce.r.rank && /^Q$/i.test(ce.r.info)) item.place += " Q";
      model.done++;
      model.latest = item;
    } else if (!model.next) {
      item.state = "next";
      model.next = item;
    }
    model.events.push(item);
  }

  if (model.next) {
    let ahead = 0;
    for (const e of index.events) {
      if (e.pos <= lastDonePos || e.pos >= model.next.pos) continue;
      const ce = events[e.id];
      if (!ce || !ce.d) ahead++;
    }
    model.next.ahead = ahead;
    model.next.eta = null;
    const p = pace(doneSerials);
    const last = Math.max(0, ...doneSerials) * 1000;
    // only estimate while the meet is actually running
    if (p && last && now - last < 45 * 60 * 1000 && now >= last) {
      model.next.eta = Math.max(last + ahead * p * 1000, now);
    }
  }
  return model;
}

async function pool(items, size, fn) {
  let i = 0;
  const run = async () => {
    while (i < items.length) await fn(items[i++]);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run));
}

// io: { json(url), text(url), load(name), save(name, obj) }
async function getMeets(io, now, force) {
  const cached = await io.load("meets");
  if (!force && cached && now - cached.at < MEETS_MS) return cached.list;
  try {
    const links = parseMeetLinks(await io.text(SITE + "/"));
    const list = [];
    await pool(links, BATCH, async (l) => {
      try {
        const idx = parseIndex(await io.json(l.base + "index.json"), l.base);
        list.push({ title: l.title, base: l.base, short: idx.short, dateMs: idx.dateMs });
      } catch (e) {
        // not a carnival with an event index (e.g. a road race): skip
      }
    });
    list.sort((a, b) => links.findIndex((l) => l.base === a.base) - links.findIndex((l) => l.base === b.base));
    await io.save("meets", { at: now, list });
    return list;
  } catch (e) {
    if (cached) return cached.list;
    throw e;
  }
}

function meetBase(s) {
  s = clean(s);
  if (/^https?:\/\//i.test(s)) return s.replace(/index\.html$/, "").replace(/\/?$/, "/");
  if (/^\/archive\//.test(s)) return SITE + s.replace(/\/?$/, "/");
  if (/^\d{4}\//.test(s)) return SITE + "/archive/" + s.replace(/\/?$/, "/");
  return null;
}

function pickAuto(list, now) {
  const d = new Date(now);
  const today = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dated = list.filter((m) => m.dateMs != null);
  const on = dated.find((m) => m.dateMs === today);
  if (on) return on;
  const future = dated.filter((m) => m.dateMs > today).sort((a, b) => a.dateMs - b.dateMs);
  if (future.length) return future[0];
  const past = dated.sort((a, b) => b.dateMs - a.dateMs);
  return past[0] || list[0] || null;
}

async function resolveMeet(meet, io, now) {
  const direct = meetBase(meet || "");
  if (direct) return direct;
  const list = await getMeets(io, now);
  const q = norm(meet || "auto");
  if (q && q !== "auto") {
    const hit = list.find(
      (m) => norm(m.title).includes(q) || norm(m.short).includes(q) || m.base.toLowerCase().includes("/" + q + "/")
    );
    if (hit) return hit.base;
    throw new Error('Race "' + meet + '" not found');
  }
  const pick = pickAuto(list, now);
  if (!pick) throw new Error("No races found");
  return pick.base;
}

async function syncRider(base, riderQuery, io, now) {
  const key = "ev-" + hash(base + "|" + norm(riderQuery));
  const cache = (await io.load(key)) || { fullAt: 0, events: {} };
  const index = parseIndex(await io.json(base + "index.json"), base);
  const full = now - cache.fullAt > FULL_SCAN_MS || !Object.keys(cache.events).length;
  const fetched = {};
  let failed = 0;

  for (let pass = 0; pass < 2; pass++) {
    let known = false;
    let nextPos = -1;
    for (const e of index.events) {
      const ce = cache.events[e.id];
      if (!ce || !ce.r) continue;
      known = true;
      if (!ce.d) {
        nextPos = e.pos;
        break;
      }
    }
    const todo = index.events.filter((e) => {
      if (fetched[e.id]) return false;
      const ce = cache.events[e.id];
      if (!ce || (full && pass === 0) || !known) return true;
      if (ce.r) return true; // the rider's own races: always fresh
      if (ce.d) return false; // finished, rider not in it
      return ce.b || e.pos < nextPos; // undrawn finals, and the queue ahead
    });
    if (!todo.length) break;
    await pool(todo, BATCH, async (e) => {
      fetched[e.id] = true;
      try {
        const pe = parseEvent(await io.json(base + e.id + ".json"));
        const row = pe.rows.find((r) => matchRider(r.name, riderQuery)) || null;
        cache.events[e.id] = { d: pe.done, b: pe.blank, s: pe.serial, r: row };
      } catch (err) {
        failed++;
      }
    });
  }

  const ids = {};
  index.events.forEach((e) => (ids[e.id] = true));
  for (const id of Object.keys(cache.events)) if (!ids[id]) delete cache.events[id];
  if (full && !failed) cache.fullAt = now;
  await io.save(key, cache);
  return buildModel(index, cache.events, riderQuery, now);
}

// Everything the widget needs. Falls back to the last good copy when offline.
async function loadModel(cfg, io, now) {
  const key = "model-" + hash(norm(cfg.meet || "auto") + "|" + norm(cfg.rider));
  try {
    const base = await resolveMeet(cfg.meet, io, now);
    const model = await syncRider(base, cfg.rider, io, now);
    await io.save(key, model);
    return model;
  } catch (e) {
    const old = await io.load(key);
    if (old) return Object.assign(old, { stale: true });
    throw e;
  }
}

// All riders at a meet, for the picker
async function listRiders(base, io) {
  const index = parseIndex(await io.json(base + "index.json"), base);
  const riders = {};
  await pool(index.events, BATCH, async (e) => {
    try {
      const pe = parseEvent(await io.json(base + e.id + ".json"));
      const m = e.name.match(CAT_RE);
      for (const r of pe.rows) {
        const k = norm(r.name);
        if (!riders[k]) riders[k] = { name: niceName(r.name), no: r.no, club: r.club, cat: "" };
        if (m && !riders[k].cat) riders[k].cat = m[1];
      }
    } catch (err) {}
  });
  return Object.values(riders).sort((a, b) => a.name.localeCompare(b.name));
}

function parseParam(param, saved) {
  const cfg = { meet: (saved && saved.meet) || "auto", rider: (saved && saved.rider) || "" };
  const p = clean(param);
  if (!p) return cfg;
  const i = p.lastIndexOf("|");
  if (i < 0) cfg.rider = p;
  else {
    cfg.meet = clean(p.slice(0, i)) || "auto";
    cfg.rider = clean(p.slice(i + 1));
  }
  return cfg;
}

const hhmm = (ms) => {
  const d = new Date(ms);
  return d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
};

function nextText(model, brief) {
  const n = model.next;
  if (!n) return model.events.length ? "All races complete" : "";
  let when;
  if (n.ahead === 0) when = "up next";
  else when = n.ahead + (n.ahead === 1 ? " race" : " races") + " to go";
  if (n.eta && n.ahead > 0) when += " · ~" + hhmm(n.eta);
  if (brief) return when;
  const mark = /^(scr|\d+m)$/i.test(n.info) ? " (" + n.info + ")" : "";
  return "Ev " + n.no + " " + n.short + mark + " · " + when;
}

const core = {
  parseMeetLinks, parseIndex, parseEvent, buildModel, getMeets, resolveMeet, pickAuto,
  syncRider, loadModel, listRiders, parseParam, nextText, hhmm, matchRider, niceName,
};

// ---------------------------------------------------------------------------
// Widget drawing (Scriptable)
// ---------------------------------------------------------------------------

const C = () => ({
  bg: new Color("#0b0b0c"),
  text: Color.white(),
  dim: new Color("#9a9aa0"),
  accent: new Color("#dff24a"),
  off: new Color("#3a3a3d"),
  line: new Color("#2c2c2e"),
  btn: new Color("#1b2140"),
  blue: new Color("#3d84ff"),
});

function label(stack, str, font, color, scale) {
  const t = stack.addText(str);
  t.font = font;
  t.textColor = color;
  t.lineLimit = 1;
  if (scale) t.minimumScaleFactor = scale;
  return t;
}

let widgetParam = ""; // so the refresh button refreshes this widget's rider

function runUrl(extra) {
  return "scriptable:///run/" + encodeURIComponent(Script.name()) + (extra || "");
}

function footerText(model) {
  const status = model.meet.status ? model.meet.status[0].toUpperCase() + model.meet.status.slice(1) : "";
  return [model.meet.short, hhmm(model.updated), model.stale ? "Offline" : status].filter(Boolean).join("  ·  ");
}

function messageWidget(title, body) {
  const c = C();
  const w = new ListWidget();
  w.backgroundColor = c.bg;
  label(w, title, Font.boldSystemFont(15), c.accent);
  w.addSpacer(4);
  const t = w.addText(body);
  t.font = Font.systemFont(12);
  t.textColor = c.text;
  return w;
}

// medium and large
function wideWidget(model, maxRows) {
  const c = C();
  const w = new ListWidget();
  w.backgroundColor = c.bg;
  w.setPadding(11, 14, 9, 14);
  const r = model.rider;

  const head = w.addStack();
  head.centerAlignContent();
  label(head, r.name, Font.boldSystemFont(17), c.text, 0.7);
  head.addSpacer();
  label(head, [r.cat, "#" + r.no].filter(Boolean).join(" / "), Font.heavySystemFont(12), c.accent);
  w.addSpacer(3);

  const body = w.addStack();
  body.topAlignContent();

  // left: latest result
  const left = body.addStack();
  left.layoutVertically();
  left.size = new Size(92, 0);
  const latest = model.latest;
  label(left, "LATEST RESULT", Font.semiboldSystemFont(9), c.dim);
  label(left, latest ? latest.place : "–", Font.heavySystemFont(24), latest ? c.accent : c.dim, 0.6);
  label(left, latest ? latest.short : "No results yet", Font.semiboldSystemFont(11), c.text, 0.7);
  left.addSpacer(4);
  const pills = left.addStack();
  pills.spacing = 3;
  const total = model.events.length;
  const pw = Math.max(4, Math.min(16, Math.floor((88 - 3 * (total - 1)) / total)));
  for (let i = 0; i < total; i++) {
    const p = pills.addStack();
    p.size = new Size(pw, 4);
    p.cornerRadius = 2;
    p.backgroundColor = i < model.done ? c.accent : c.off;
  }
  left.addSpacer(3);
  label(left, model.done + " of " + total + " results", Font.systemFont(10), c.dim);

  body.addSpacer(8);
  const rows = Math.min(maxRows, total);
  const bar = body.addStack();
  bar.size = new Size(1, Math.max(72, rows * 15));
  bar.backgroundColor = c.line;
  body.addSpacer(8);

  // right: the rider's program
  const list = body.addStack();
  list.layoutVertically();
  const nextIdx = model.events.findIndex((e) => e.state === "next");
  let start = Math.max(0, total - rows);
  if (nextIdx >= 0) start = Math.min(Math.max(0, nextIdx - (rows - 2)), total - rows);
  for (const ev of model.events.slice(start, start + rows)) {
    const row = list.addStack();
    row.centerAlignContent();
    row.size = new Size(0, 15);
    const num = row.addStack();
    num.size = new Size(20, 0);
    num.addSpacer();
    label(num, ev.no, Font.mediumSystemFont(11), c.dim);
    row.addSpacer(7);
    label(row, ev.short, Font.semiboldSystemFont(12), c.text, 0.75);
    row.addSpacer();
    const isRes = ev.state === "result";
    const st = isRes ? ev.place : ev.state === "next" ? "Next" : "Pending";
    label(row, st, Font.boldSystemFont(11), isRes ? c.accent : ev.state === "next" ? c.blue : c.text);
  }

  w.addSpacer();
  const foot = w.addStack();
  foot.centerAlignContent();
  const lines = foot.addStack();
  lines.layoutVertically();
  const nt = nextText(model);
  if (nt) {
    const nl = lines.addStack();
    nl.centerAlignContent();
    nl.spacing = 5;
    if (model.next) label(nl, "NEXT", Font.heavySystemFont(9), c.blue);
    label(nl, nt, Font.semiboldSystemFont(11), c.text, 0.7);
    lines.addSpacer(2);
  }
  label(lines, footerText(model), Font.systemFont(10), c.dim, 0.7);
  foot.addSpacer();
  const btn = foot.addStack();
  btn.size = new Size(24, 24);
  btn.cornerRadius = 12;
  btn.backgroundColor = c.btn;
  btn.centerAlignContent();
  btn.url = runUrl("?refresh=1&p=" + encodeURIComponent(widgetParam));
  const sym = SFSymbol.named("arrow.clockwise");
  sym.applyFont(Font.boldSystemFont(12));
  const img = btn.addImage(sym.image);
  img.imageSize = new Size(12, 12);
  img.tintColor = c.blue;
  return w;
}

function smallWidget(model) {
  const c = C();
  const w = new ListWidget();
  w.backgroundColor = c.bg;
  w.setPadding(12, 12, 10, 12);
  const r = model.rider;
  label(w, r.name, Font.boldSystemFont(14), c.text, 0.6);
  label(w, [r.cat, "#" + r.no].filter(Boolean).join(" / "), Font.heavySystemFont(10), c.accent);
  w.addSpacer();
  const n = model.next;
  if (n) {
    label(w, "NEXT RACE", Font.semiboldSystemFont(9), c.blue);
    label(w, "Ev " + n.no + " " + n.short, Font.boldSystemFont(14), c.text, 0.6);
    label(w, nextText(model, true), Font.semiboldSystemFont(11), c.text, 0.7);
  } else {
    label(w, "All races complete", Font.boldSystemFont(13), c.text, 0.6);
  }
  w.addSpacer();
  const l = model.latest;
  label(w, l ? "Last: " + l.place + " · " + l.short : "No results yet", Font.semiboldSystemFont(11), l ? c.accent : c.dim, 0.6);
  label(w, footerText(model), Font.systemFont(9), c.dim, 0.6);
  return w;
}

function lockWidget(model) {
  const w = new ListWidget();
  const n = model.next;
  const l = model.latest;
  const add = (s, f) => {
    const t = w.addText(s);
    t.font = f;
    t.lineLimit = 1;
    t.minimumScaleFactor = 0.6;
  };
  add(model.rider.name, Font.boldSystemFont(13));
  add(n ? "Next: Ev " + n.no + " " + n.short : "All races complete", Font.semiboldSystemFont(12));
  add((n ? nextText(model, true) : "") + (l ? (n ? " · " : "") + "Last " + l.place : ""), Font.systemFont(12));
  return w;
}

function buildWidget(model, family) {
  if (!model.rider) {
    return messageWidget("Race Day", 'No rider matching "' + model.query + '" at ' + model.meet.short + ". Run the script in Scriptable to pick a rider.");
  }
  if (family === "small") return smallWidget(model);
  if (family === "large" || family === "extraLarge") return wideWidget(model, 16);
  if (family && family.startsWith("accessory")) return lockWidget(model);
  return wideWidget(model, 5);
}

// ---------------------------------------------------------------------------
// Scriptable entry point: storage, network, setup menu
// ---------------------------------------------------------------------------

function scriptableIO() {
  const fm = FileManager.local();
  const dir = fm.joinPath(fm.documentsDirectory(), "RaceDay");
  if (!fm.fileExists(dir)) fm.createDirectory(dir);
  const path = (name) => fm.joinPath(dir, name + ".json");
  const req = (url) => {
    const r = new Request(url);
    r.timeoutInterval = 12;
    r.headers = { "Cache-Control": "no-cache" };
    return r;
  };
  return {
    json: (url) => req(url).loadJSON(),
    text: (url) => req(url).loadString(),
    load: async (name) => {
      try {
        return fm.fileExists(path(name)) ? JSON.parse(fm.readString(path(name))) : null;
      } catch (e) {
        return null;
      }
    },
    save: async (name, obj) => fm.writeString(path(name), JSON.stringify(obj)),
  };
}

async function chooseRace(io, saved) {
  const list = await getMeets(io, Date.now(), true);
  const a = new Alert();
  a.title = "Race to follow";
  a.message = "Auto follows whichever listed race is on today (or the next one).";
  a.addAction("Auto");
  list.forEach((m) => a.addAction(m.title));
  a.addCancelAction("Cancel");
  const i = await a.presentSheet();
  if (i < 0) return;
  saved.meet = i === 0 ? "auto" : list[i - 1].base;
  saved.meetTitle = i === 0 ? "Auto" : list[i - 1].title;
  await io.save("config", saved);
}

async function chooseRider(io, saved) {
  const ask = new Alert();
  ask.title = "Find rider";
  ask.message = "Type part of the name, or leave blank to list everyone.";
  ask.addTextField("Name", "");
  ask.addAction("Search");
  ask.addCancelAction("Cancel");
  if ((await ask.presentAlert()) < 0) return;
  const q = norm(ask.textFieldValue(0));
  const base = await resolveMeet(saved.meet, io, Date.now());
  const riders = (await listRiders(base, io)).filter((r) => !q || norm(r.name).includes(q));
  if (!riders.length) {
    const none = new Alert();
    none.title = "No riders found";
    none.message = "Start lists may not be published yet. You can still type the full name.";
    none.addTextField("Full name", ask.textFieldValue(0));
    none.addAction("Save");
    none.addCancelAction("Cancel");
    if ((await none.presentAlert()) < 0) return;
    saved.rider = clean(none.textFieldValue(0));
  } else {
    let picked = null;
    const table = new UITable();
    table.showSeparators = true;
    for (const r of riders) {
      const row = new UITableRow();
      row.addText(r.name, [r.cat, "#" + r.no, r.club].filter(Boolean).join(" · "));
      row.dismissOnSelect = true;
      row.onSelect = () => (picked = r);
      table.addRow(row);
    }
    await table.present();
    if (!picked) return;
    saved.rider = picked.name;
  }
  await io.save("config", saved);
}

async function menu(io, saved) {
  for (;;) {
    const a = new Alert();
    a.title = "Race Day";
    a.message = "Race: " + (saved.meetTitle || "Auto") + "\nRider: " + (saved.rider || "not set");
    a.addAction("Choose rider");
    a.addAction("Choose race");
    a.addAction("Preview widget");
    a.addAction("Open results in Safari");
    a.addCancelAction("Done");
    const i = await a.presentSheet();
    try {
      if (i === 0) await chooseRider(io, saved);
      else if (i === 1) await chooseRace(io, saved);
      else if (i === 2 && saved.rider) {
        const model = await loadModel(parseParam("", saved), io, Date.now());
        await buildWidget(model, "medium").presentMedium();
      } else if (i === 3) {
        Safari.open(await resolveMeet(saved.meet, io, Date.now()));
      } else return;
    } catch (e) {
      const err = new Alert();
      err.title = "Something went wrong";
      err.message = String(e.message || e);
      err.addAction("OK");
      await err.presentAlert();
    }
  }
}

async function main() {
  const io = scriptableIO();
  const saved = (await io.load("config")) || { meet: "auto", meetTitle: "Auto", rider: "" };
  const query = args.queryParameters || {};
  widgetParam = clean(args.widgetParameter || query.p);
  const cfg = parseParam(widgetParam, saved);

  if (!config.runsInWidget) {
    if (query.refresh && cfg.rider) {
      // refresh button: update the stored data, then get out of the way
      try {
        await loadModel(cfg, io, Date.now());
      } catch (e) {}
      if (typeof App !== "undefined" && App.close) App.close();
    } else {
      await menu(io, saved);
    }
    Script.complete();
    return;
  }

  let widget;
  let soon = false;
  if (!cfg.rider) {
    widget = messageWidget("Race Day", "Tap to choose a race and a rider.");
  } else {
    try {
      const model = await loadModel(cfg, io, Date.now());
      widget = buildWidget(model, config.widgetFamily);
      soon = !!model.next;
    } catch (e) {
      widget = messageWidget("Race Day", "Could not load results: " + String(e.message || e));
      soon = true;
    }
  }
  widget.refreshAfterDate = new Date(Date.now() + (soon ? 5 : 60) * 60 * 1000);
  Script.setWidget(widget);
  Script.complete();
}

if (typeof Script !== "undefined") {
  await main();
} else {
  module.exports = { core, buildWidget }; // Node: tests and preview
}
