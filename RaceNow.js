// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: yellow; icon-glyph: stopwatch;

// Race Now — three things about one rider at a meet on https://6-v.org:
//   1. the event the meet is up to now
//   2. the rider's next event, and how many races away it is
//   3. the estimated time of that event
//
// Based on Race Day by justinkoke: https://github.com/justinkoke/race-day-widget
// The results parsing, race list, rider search, storage and setup menu are from
// that script, some of them adapted. The summary model and layouts are new here.
//
// Setup: run this script inside Scriptable to choose the race and rider.
// Tap the widget to refresh it.
// Optional per-widget override (long-press widget > Edit Widget > Parameter):
//   Rider           e.g.  Ava Stone
//   race | Rider    e.g.  Shepparton | Ava Stone
//                         auto | Ava Stone

const SITE = "https://6-v.org";
const FULL_SCAN_MS = 30 * 60 * 1000; // re-read every event this often
const MEETS_MS = 3 * 60 * 60 * 1000; // re-read the race list this often
const PAUSED_MS = 45 * 60 * 1000; // no result for this long = meet is paused
const STOPPED_MS = 3 * 60 * 60 * 1000; // no result for this long = finished for the day
const BATCH = 8; // parallel requests
const LOOKAHEAD = 8; // events past the last result to check for new results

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

// "Ava STONE" -> "Ava Stone"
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
const CAT_RE =
  /^((?:[MWU]\d{1,2}|Men|Women|Boys|Girls)(?:\s+Under\s+\d+)?(?:\s+[A-E]\s+Grade)?)\s+(.+)$/i;

// Program lines that hold up racing for an unknown time
const BREAK_RE = /break|lunch|dinner|presentation|program|warm-?\s?up/i;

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

// Usual seconds from one result to the next for a race listed as "8 Laps" or "600m".
// Fitted to the result times of the December 2026 Shepparton carnival.
function usualSecs(length) {
  const m = clean(length).match(/^([\d.]+)\s*(laps?|m)\b/i);
  const laps = !m ? 5 : /^m/i.test(m[2]) ? parseFloat(m[1]) / 400 : parseFloat(m[1]);
  return 150 + 25 * Math.min(laps, 60);
}

function parseIndex(json, base) {
  const rep = json.report || {};
  const str = rep.strings || {};
  const sec = Object.values(json.sections || {}).find((s) => s.type === "eventindex");
  if (!sec) throw new Error("No event index");
  const events = [];
  let brk = false; // a break is listed between this event and the one before
  for (const l of sec.lines || []) {
    if (!Array.isArray(l)) continue;
    if (!l[4]) {
      if (events.length && BREAK_RE.test(clean(l[2]))) brk = true;
      continue;
    }
    events.push({ pos: events.length, no: clean(l[0]), name: clean(l[2]), id: l[4], brk, secs: usualSecs(l[3]) });
    brk = false;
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

// How fast today is going against the usual times: 1 = as usual, 1.2 = 20% slower.
// done: [{ s: result time, secs, brk }] in program order. Uses the latest 12 results,
// leaves out breaks, and starts from "as usual" so it works from the first result.
function pace(done) {
  const START = 4 * 275; // counts as about four races run at the usual pace
  let took = START;
  let usual = START;
  let open = false; // the last gap was counted, so results posted with it belong to it
  for (let i = Math.max(1, done.length - 12); i < done.length; i++) {
    const g = done[i].s - done[i - 1].s;
    if (g >= 0 && g <= 20) {
      if (open) usual += done[i].secs;
      continue;
    }
    open = g > 20 && g < 15 * 60 && !done[i].brk;
    if (open) {
      took += g;
      usual += done[i].secs;
    }
  }
  return Math.min(2, Math.max(0.6, took / usual));
}

// events: { id: { d: done, b: blank rows, s: serial, r: rider row or null } }
function buildModel(index, events, riderQuery, now) {
  const at = (e) => events[e.id] || {};
  let lastDone = -1;
  const done = [];
  for (const e of index.events) {
    if (!at(e).d) continue;
    lastDone = e.pos;
    done.push({ s: at(e).s, secs: e.secs, brk: e.brk });
  }
  // The meet is up to the first event after the last one with a result.
  // Earlier events without a result were skipped, or are waiting on the judges.
  const current = index.events[lastDone + 1] || null;
  const lastAt = Math.max(0, ...done.map((x) => x.s || 0)) * 1000;
  const started = lastDone >= 0;
  const running = started && !!current && now - lastAt < PAUSED_MS;

  const mine = index.events.filter((e) => at(e).r);
  const next = mine.find((e) => e.pos > lastDone) || null;
  const awaiting = mine.filter((e) => e.pos < lastDone && !at(e).d).pop() || null;
  const cats = mine.map((e) => (e.name.match(CAT_RE) || [])[1]).filter(Boolean);
  const undrawn = index.events.some(
    (e) => e.pos > lastDone && at(e).b && cats.some((c) => e.name.toLowerCase().startsWith(c.toLowerCase() + " "))
  );

  const brief = (e) => e && { no: e.no, name: e.name };
  const model = {
    meet: { short: index.short, base: index.base, dateMs: index.dateMs },
    query: riderQuery,
    updated: now,
    rider: mine.length ? niceName(at(mine[0]).r.name) : null,
    started,
    running,
    finished: !current,
    current: brief(current),
    next: brief(next),
    awaiting: brief(awaiting),
    undrawn,
    // breaks: straight after the last result, and anywhere before the rider's race
    breakNow: started && !!current && current.brk,
    breakAhead: started && !!next && index.events.some((e) => e.brk && e.pos > lastDone && e.pos <= next.pos),
    ahead: next ? next.pos - lastDone - 1 : null,
    eta: null, // clock time
    afterStart: null, // before racing starts: time from the first race, in ms
  };

  if (next && model.ahead > 0) {
    const p = pace(done) * 1000;
    const before = index.events.slice(lastDone + 1, next.pos).map((e) => e.secs * p);
    const all = before.reduce((x, y) => x + y, 0);
    if (!started) model.afterStart = all;
    // If the race on now is overdue, the ones after it still need their time
    else if (running) model.eta = Math.max(lastAt + all, now + all - before[0]);
    // Long gap: the best guess is as if racing resumes now. Not overnight.
    else if (now - lastAt < STOPPED_MS) model.eta = now + all;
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

// Stored files can be damaged or from another version: use them only if they fit
const isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);

const validCache = (c) =>
  isObj(c) &&
  typeof c.fullAt === "number" &&
  isObj(c.events) &&
  Object.values(c.events).every((ce) => isObj(ce) && (ce.r === null || (isObj(ce.r) && typeof ce.r.name === "string")));

const validModel = (m) =>
  isObj(m) &&
  isObj(m.meet) &&
  typeof m.query === "string" &&
  typeof m.updated === "number" &&
  typeof m.breakNow === "boolean" &&
  (m.finished === true || isObj(m.current)) &&
  (m.next === null || (isObj(m.next) && typeof m.ahead === "number"));

function readConfig(raw) {
  const o = isObj(raw) ? raw : {};
  const str = (v) => (typeof v === "string" ? clean(v) : "");
  const meet = str(o.meet) || "auto";
  return { meet, meetTitle: meet === "auto" ? "Auto" : str(o.meetTitle) || meet, rider: str(o.rider) };
}

// cache.events: { id: { d: done, b: blank rows, s: serial, r: rider row or null } }
async function syncRider(base, rider, io, now) {
  const key = "ev-" + hash(base + "|" + norm(rider));
  let cache = await io.load(key);
  if (!validCache(cache)) cache = { fullAt: 0, events: {} };
  const index = parseIndex(await io.json(base + "index.json"), base);
  const full = now - cache.fullAt > FULL_SCAN_MS || !Object.keys(cache.events).length;
  const fetched = {};
  let failed = 0;

  // Each new result moves the window along, so repeat until nothing is left
  for (;;) {
    let lastDone = -1;
    let nextPos = -1;
    for (const e of index.events) {
      const ce = cache.events[e.id];
      if (ce && ce.d) lastDone = e.pos;
    }
    for (const e of index.events) {
      const ce = cache.events[e.id];
      if (nextPos < 0 && ce && ce.r && !ce.d && e.pos > lastDone) nextPos = e.pos;
    }
    const todo = index.events.filter((e) => {
      if (fetched[e.id]) return false;
      const ce = cache.events[e.id];
      if (!ce || full) return true;
      if (ce.d) return false;
      return ce.r || ce.b || e.pos <= Math.max(nextPos, lastDone + LOOKAHEAD);
    });
    if (!todo.length) break;
    await pool(todo, BATCH, async (e) => {
      fetched[e.id] = true;
      try {
        const pe = parseEvent(await io.json(base + e.id + ".json"));
        const row = pe.rows.find((r) => matchRider(r.name, rider)) || null;
        // Keep the time a result first appeared: the site re-stamps old results
        const was = cache.events[e.id];
        const at = was && was.d && was.s ? was.s : pe.serial;
        cache.events[e.id] = { d: pe.done, b: pe.blank, s: at, r: row && { name: row.name } };
      } catch (err) {
        failed++;
      }
    });
  }
  // Nothing at all came back: treat as offline, not as fresh data
  if (failed && failed === Object.keys(fetched).length) throw new Error("Results could not be read");

  const ids = {};
  index.events.forEach((e) => (ids[e.id] = true));
  for (const id of Object.keys(cache.events)) if (!ids[id]) delete cache.events[id];
  if (full && !failed) cache.fullAt = now;
  await io.save(key, cache);
  return buildModel(index, cache.events, rider, now);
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
    if (validModel(old)) return Object.assign(old, { stale: true });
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
  if (i >= 0) cfg.meet = clean(p.slice(0, i)) || "auto";
  const rider = clean(p.slice(i + 1));
  if (rider) cfg.rider = rider;
  return cfg;
}

const clock = (ms) => {
  const d = new Date(ms);
  const h = d.getHours();
  return (h % 12 || 12) + ":" + String(d.getMinutes()).padStart(2, "0") + (h < 12 ? " AM" : " PM");
};

const dayMonth = (ms) => {
  const m = MONTHS[new Date(ms).getMonth()];
  return new Date(ms).getDate() + " " + m[0].toUpperCase() + m.slice(1);
};

// The words on the widget, shared by every size
function words(m) {
  const w = {
    nowLabel: m.finished ? "MEET" : !m.started ? "FIRST UP" : m.breakNow ? "ON BREAK" : m.running ? "ON NOW" : "PAUSED AT",
    now: m.finished ? "Done" : m.current.no,
    nowName: m.finished ? "" : m.current.name,
    next: "–",
    away: m.undrawn ? "not drawn yet" : "all done",
    time: "–",
    timeNote: "",
    detail: m.undrawn ? "Later start lists still to come" : "No more races listed",
  };
  if (m.next) {
    w.next = m.next.no;
    w.detail = m.next.name;
    if (m.ahead > 0) w.away = "in " + m.ahead + (m.ahead === 1 ? " race" : " races");
    else w.away = m.breakNow ? "after break" : m.running ? "on now" : m.started ? "up next" : "first race";

    if (m.ahead === 0 && m.started) {
      w.time = m.breakNow || !m.running ? "Next" : "Now";
    } else if (m.eta) {
      w.time = "~" + clock(m.eta);
      w.timeNote = m.breakAhead ? "or later" : m.running ? "" : "if resuming";
    } else if (!m.started && m.meet.dateMs > m.updated) {
      w.time = dayMonth(m.meet.dateMs);
      w.timeNote = "race day";
    } else if (m.afterStart) {
      w.time = "+" + Math.round(m.afterStart / 60000) + "m";
      w.timeNote = "after start";
    } else {
      w.timeNote = m.started ? "meet paused" : "not started";
    }
  } else if (m.awaiting) {
    w.detail = "Awaiting result: Ev " + m.awaiting.no + " " + m.awaiting.name;
  }
  return w;
}

const core = { parseIndex, parseEvent, pace, buildModel, syncRider, loadModel, resolveMeet, listRiders, parseParam, readConfig, words, clock };

// ---------------------------------------------------------------------------
// Widget drawing (Scriptable)
// ---------------------------------------------------------------------------

const C = () => ({
  bg: new Color("#0b0b0c"),
  text: Color.white(),
  dim: new Color("#a8a8ae"),
  accent: new Color("#dff24a"),
  line: new Color("#2c2c2e"),
});

function label(stack, str, font, color, scale) {
  const t = stack.addText(str);
  t.font = font;
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = scale || 0.6;
  return t;
}

let widgetParam = ""; // so a tap refreshes this widget's rider

const runUrl = (extra) => "scriptable:///run/" + encodeURIComponent(Script.name()) + (extra || "");

function baseWidget() {
  const w = new ListWidget();
  w.backgroundColor = C().bg;
  return w;
}

function messageWidget(title, body) {
  const c = C();
  const w = baseWidget();
  label(w, title, Font.boldSystemFont(15), c.accent);
  w.addSpacer(4);
  const t = w.addText(body);
  t.font = Font.systemFont(12);
  t.textColor = c.text;
  w.url = runUrl();
  return w;
}

const asOf = (m) => (m.stale ? "Offline, as of " : "Updated ") + clock(m.updated);

// Big value, with any AM/PM set smaller beside it
function bigValue(row, value, size, color) {
  const [, main, ampm] = value.match(/^(.*?)(?: ([AP]M))?$/);
  label(row, main, Font.heavySystemFont(size), color, 0.5);
  if (!ampm) return;
  row.centerAlignContent();
  row.addSpacer(3);
  label(row, ampm, Font.boldSystemFont(Math.round(size * 0.45)), color);
}

// label / big value / note, in a fixed-width column
function column(parent, width, head, value, note, size, color, c) {
  const col = parent.addStack();
  col.layoutVertically();
  col.size = new Size(width, 0);
  // each line is a row ending in a spacer, which keeps it left-aligned
  const line = (height, draw) => {
    const row = col.addStack();
    row.centerAlignContent();
    row.size = new Size(width, height);
    draw(row);
    row.addSpacer();
  };
  line(14, (row) => label(row, head, Font.boldSystemFont(11), c.dim));
  line(Math.round(size * 1.15), (row) => bigValue(row, value, size, color));
  if (note != null) line(19, (row) => label(row, note || " ", Font.boldSystemFont(15), color));
}

function mediumWidget(m) {
  const c = C();
  const t = words(m);
  const w = baseWidget();
  w.setPadding(11, 16, 10, 12);

  const head = w.addStack();
  head.centerAlignContent();
  label(head, m.rider, Font.boldSystemFont(14), c.text);
  head.addSpacer();
  label(head, asOf(m), Font.systemFont(11), m.stale ? c.accent : c.dim);
  w.addSpacer();

  const body = w.addStack();
  body.topAlignContent();
  column(body, 62, t.nowLabel, t.now, "", 34, c.text, c);
  body.addSpacer(8);
  column(body, 86, "NEXT RACE", t.next, t.away, 34, c.accent, c);
  body.addSpacer(8);
  column(body, 129, "EST. TIME", t.time, t.timeNote, 34, c.text, c);
  w.addSpacer();

  // which event each number is; one line when they are the same event
  const f = Font.semiboldSystemFont(13);
  if (t.nowName && !(m.next && m.ahead === 0)) label(w, t.now + "  " + t.nowName, f, c.text);
  label(w, m.next ? t.next + "  " + t.detail : t.detail, f, m.next ? c.accent : c.dim);
  return w;
}

function largeWidget(m) {
  const c = C();
  const t = words(m);
  const w = baseWidget();
  w.setPadding(18, 20, 16, 20);
  label(w, m.rider, Font.boldSystemFont(18), c.text);
  const block = (head, value, note, color) => {
    w.addSpacer();
    label(w, head, Font.boldSystemFont(13), c.dim);
    const row = w.addStack();
    row.centerAlignContent();
    bigValue(row, value, 48, color);
    row.addSpacer(8);
    row.addSpacer();
    if (note) label(row, note, Font.boldSystemFont(24), color);
  };
  block(t.nowLabel, t.now, "", c.text);
  if (t.nowName) label(w, t.nowName, Font.semiboldSystemFont(15), c.text);
  block("NEXT RACE", t.next, t.away, c.accent);
  label(w, t.detail, Font.semiboldSystemFont(15), c.text);
  block("EST. TIME", t.time, t.timeNote, c.text);
  w.addSpacer();
  label(w, asOf(m), Font.systemFont(12), m.stale ? c.accent : c.dim);
  return w;
}

function smallWidget(m) {
  const c = C();
  const t = words(m);
  const w = baseWidget();
  w.setPadding(12, 13, 10, 10);
  const nums = w.addStack();
  nums.topAlignContent();
  column(nums, 58, t.nowLabel, t.now, null, 27, c.text, c);
  nums.addSpacer(6);
  column(nums, 58, "NEXT", t.next, null, 27, c.accent, c);
  if (t.nowName) label(w, t.nowName, Font.semiboldSystemFont(11), c.text);
  label(w, t.away + (t.timeNote === "or later" ? " + break" : ""), Font.boldSystemFont(17), c.accent);
  w.addSpacer();
  // no time to show: say why instead
  if (t.time !== "–") {
    const row = w.addStack();
    bigValue(row, t.time, 28, c.text);
    if (t.timeNote === "after start") {
      row.centerAlignContent();
      row.addSpacer(4);
      label(row, t.timeNote, Font.boldSystemFont(12), c.text);
    }
  } else label(w, t.timeNote || " ", Font.boldSystemFont(15), c.text);
  w.addSpacer();
  label(w, m.rider.split(" ")[0] + " · " + (m.stale ? "offline " : "") + clock(m.updated), Font.systemFont(10), c.dim);
  return w;
}

function lockWidget(m, family) {
  const t = words(m);
  const w = new ListWidget();
  const add = (s, f) => {
    const x = w.addText(s);
    x.font = f;
    x.lineLimit = 1;
    x.minimumScaleFactor = 0.5;
    return x;
  };
  const time = t.time === "–" ? t.timeNote : t.time + (t.timeNote === "after start" ? " after start" : "");
  const state = { "ON NOW": "Now", "PAUSED AT": "Paused", "ON BREAK": "Break, then", "FIRST UP": "First", MEET: "Meet" }[t.nowLabel];
  if (family === "accessoryInline") {
    add([state + " " + t.now, m.next ? "Next " + t.next : t.away, time].filter(Boolean).join(" · "), Font.systemFont(12));
  } else if (family === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true;
    add(m.next ? String(m.ahead) : "–", Font.heavySystemFont(22)).centerAlignText();
    add(m.next ? "to go" : t.away, Font.semiboldSystemFont(10)).centerAlignText();
  } else {
    add([state, t.now, t.nowName].filter(Boolean).join(" "), Font.semiboldSystemFont(14));
    add(m.next ? "Next " + t.next + " · " + t.away + (t.timeNote === "or later" ? " + break" : "") : "Next: " + t.away, Font.boldSystemFont(14));
    add(time || t.detail, Font.boldSystemFont(16));
  }
  return w;
}

function buildWidget(m, family) {
  if (!m.rider) {
    return messageWidget("Race Now", 'No rider matching "' + m.query + '" at ' + m.meet.short + " yet. Tap to choose a rider.");
  }
  let w;
  if (family && family.startsWith("accessory")) w = lockWidget(m, family);
  else if (family === "small") w = smallWidget(m);
  else if (family === "large" || family === "extraLarge") w = largeWidget(m);
  else w = mediumWidget(m);
  w.url = runUrl("?refresh=1&p=" + encodeURIComponent(widgetParam));
  return w;
}

// Minutes until the widget should ask for new data
function refreshMinutes(m) {
  if (m.running && (m.next || m.undrawn)) return 5;
  return m.next || m.undrawn ? 15 : 60;
}

// ---------------------------------------------------------------------------
// Scriptable entry point: storage, network, setup menu
// ---------------------------------------------------------------------------

function scriptableIO() {
  const fm = FileManager.local();
  const dir = fm.joinPath(fm.documentsDirectory(), "RaceNow");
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
  let name = "";
  if (!riders.length) {
    const none = new Alert();
    none.title = "No riders found";
    none.message = "Start lists may not be published yet. You can still type the full name.";
    none.addTextField("Full name", ask.textFieldValue(0));
    none.addAction("Save");
    none.addCancelAction("Cancel");
    if ((await none.presentAlert()) < 0) return;
    name = clean(none.textFieldValue(0));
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
    name = picked.name;
  }
  if (!name) return;
  saved.rider = name;
  await io.save("config", saved);
}

async function menu(io, saved) {
  for (;;) {
    const a = new Alert();
    a.title = "Race Now";
    a.message = "Race: " + (saved.meetTitle || "Auto") + "\nRider: " + (saved.rider || "none yet");
    a.addAction("Choose rider");
    a.addAction("Choose race");
    a.addAction("Preview small widget");
    a.addAction("Preview medium widget");
    a.addAction("Open results in Safari");
    a.addCancelAction("Done");
    const i = await a.presentSheet();
    if (i < 0) return;
    try {
      if (i === 0) await chooseRider(io, saved);
      else if (i === 1) await chooseRace(io, saved);
      else if (i === 4) Safari.open(await resolveMeet(saved.meet, io, Date.now()));
      else if (!saved.rider) await chooseRider(io, saved);
      else {
        const model = await loadModel(parseParam("", saved), io, Date.now());
        if (i === 2) await buildWidget(model, "small").presentSmall();
        else await buildWidget(model, "medium").presentMedium();
      }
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
  const saved = readConfig(await io.load("config"));
  const query = args.queryParameters || {};
  widgetParam = clean(args.widgetParameter || query.p);
  const cfg = parseParam(widgetParam, saved);

  if (!config.runsInWidget && !config.runsInAccessoryWidget) {
    if (query.refresh && cfg.rider) {
      // widget tapped: update the stored data, then get out of the way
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
  let minutes = 60;
  if (!cfg.rider) {
    widget = messageWidget("Race Now", "Tap to choose a race and rider.");
  } else {
    try {
      const model = await loadModel(cfg, io, Date.now());
      widget = buildWidget(model, config.widgetFamily);
      minutes = refreshMinutes(model);
    } catch (e) {
      widget = messageWidget("Race Now", "Could not load results: " + String(e.message || e));
      minutes = 5;
    }
  }
  widget.refreshAfterDate = new Date(Date.now() + minutes * 60 * 1000);
  Script.setWidget(widget);
  Script.complete();
}

if (typeof Script !== "undefined") {
  await main();
} else {
  module.exports = { core, buildWidget }; // Node: tests and preview
}
