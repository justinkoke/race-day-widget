// ---------------------------------------------------------------------------
// Tasker side: storage in global variables, network, widget layout, setup
// ---------------------------------------------------------------------------

const TASK = "Race Now";
const SETUP = "Race Now Setup";
const WAIT_MS = 12000; // give up on one request after this

function readVar(name) {
  const v = global(name);
  return typeof v === "string" && v && v !== "%" + name ? v : "";
}

// Each kind of record keeps only its latest key, so old meets don't pile up
const slot = (name) => "RN" + { ev: "Events", model: "Model", all: "All", meets: "Meets" }[name.split("-")[0]];

async function load(name) {
  try {
    const rec = JSON.parse(readVar(slot(name)));
    return rec.key === name ? rec.value : null;
  } catch (e) {
    return null;
  }
}

async function save(name, value) {
  setGlobal(slot(name), JSON.stringify({ key: name, value }));
}

async function viaFetch(url) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), WAIT_MS);
  try {
    const r = await fetch(url, { cache: "no-store", signal: stop.signal });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.text();
  } finally {
    clearTimeout(timer);
  }
}

// Android's own curl. Requests made together share one connection.
const MARK = "##race-now##";
let queue = [];

function flushQueue() {
  const jobs = queue;
  queue = [];
  const urls = jobs.map((j) => "'" + j.url.replace(/'/g, "") + "'").join(" ");
  const out = shell("curl -s --max-time 12 -w '" + MARK + "' " + urls, false, 30);
  const parts = typeof out === "string" ? out.split(MARK) : [];
  jobs.forEach((j, i) => (parts[i] && parts[i].trim() ? j.ok(parts[i]) : j.fail(new Error("No connection"))));
}

function viaShell(url) {
  return new Promise((ok, fail) => {
    if (!queue.length) setTimeout(flushQueue, 0);
    queue.push({ url, ok, fail });
  });
}

// Use fetch. If it is refused but curl gets through, remember to use curl.
let route = { shell: viaShell, fetch: viaFetch }[readVar("RNRoute")] || null;
let choosing = null;

async function chooseRoute() {
  try {
    await viaFetch(SITE + "/");
    setGlobal("RNRoute", "fetch");
    return viaFetch;
  } catch (e) {
    await viaShell(SITE + "/"); // throws when there is no connection at all
    setGlobal("RNRoute", "shell");
    return viaShell;
  }
}

async function text(url) {
  if (!route) route = await (choosing = choosing || chooseRoute());
  return route(url);
}

const io = { load, save, text, json: async (url) => JSON.parse(await text(url)) };

const settings = () => ({ meet: readVar("RNRace") || "auto", rider: clean(readVar("RNRider")) });

// ----- widget layout -----

const COL = { bg: "#0B0B0C", text: "#FFFFFF", dim: "#A8A8AE", accent: "#DFF24A" };
const scale = Math.min(2, Math.max(0.5, parseFloat(readVar("RNScale")) || 1));

const txt = (str, size, color, bold) => ({
  type: "Text", text: String(str), textSize: Math.round(size * scale), color, bold: bold !== false, maxLines: 1,
});
const gap = (n) => (n ? { type: "Spacer", width: Math.round(n * scale) } : { type: "Spacer", isWeighted: true });

function frame(children, task) {
  return JSON.stringify({
    type: "Column", fillMaxSize: true, useMaterialYouColors: false, backgroundColor: COL.bg, cornerRadius: 20,
    paddingStart: 14, paddingEnd: 12, paddingTop: 9, paddingBottom: 9,
    horizontalAlignment: "Start", verticalAlignment: "Center", task, children,
  });
}

const message = (title, body, task) =>
  frame([txt(title, 16, COL.accent), Object.assign(txt(body, 13, COL.text, false), { maxLines: 4 })], task || SETUP);

// Android widgets don't shrink text to fit, so pick the size from the length
const fit = (str, sizes) => sizes[Math.min(sizes.length - 1, Math.max(0, String(str).length - 3))];

function col(width, head, value, note, size, color) {
  const [, main, ampm] = String(value).match(/^(.*?)(?: ([AP]M))?$/);
  const big = [txt(main, size, color)];
  if (ampm) big.push(gap(3), txt(ampm, 13, color));
  const c = {
    type: "Column", horizontalAlignment: "Start",
    children: [
      txt(head, 10, COL.dim),
      { type: "Row", verticalAlignment: "Center", height: Math.round(40 * scale), children: big },
      txt(note || " ", 14, color),
    ],
  };
  if (width) c.width = Math.round(width * scale);
  else c.isWeighted = true;
  return c;
}

function layout(m) {
  if (!m.rider) return message("Race Now", 'No rider matching "' + m.query + '" at ' + m.meet.short + " yet. Tap to choose a rider.");
  const t = words(m);
  const same = m.next && m.ahead === 0;
  const rows = [
    {
      type: "Row", fillMaxWidth: true, verticalAlignment: "Center",
      children: [
        Object.assign(txt(m.rider, 14, COL.text), { task: SETUP }), // tap the name to change rider
        gap(),
        txt((m.stale ? "Offline, as of " : "Updated ") + clock(m.updated), 10, m.stale ? COL.accent : COL.dim, false),
      ],
    },
    gap(),
    {
      type: "Row", fillMaxWidth: true, verticalAlignment: "Top",
      children: [
        col(66, t.nowLabel, t.now, "", fit(t.now, [30, 24]), COL.text),
        col(90, "NEXT RACE", t.next, t.away, fit(t.next, [30, 26]), COL.accent),
        col(0, "EST. TIME", t.time, t.timeNote, t.time.length > 8 ? 22 : 28, COL.text),
      ],
    },
    gap(),
  ];
  if (t.nowName && !same) rows.push(txt(t.now + "  " + t.nowName, 12, COL.text));
  rows.push(txt(m.next ? t.next + "  " + t.detail : t.detail, 12, m.next ? COL.accent : COL.dim));
  return frame(rows, TASK);
}

// Minutes until the timer should ask the site for new data
function wait(m) {
  if (m.running && (m.next || m.undrawn)) return 5;
  if (!m.started && m.meet.dateMs > m.updated) return 60;
  return m.next || m.undrawn ? 15 : 60;
}

// ----- the tasks -----

// Tasker stops a script after 50 seconds, so give up just before that and say why
const inTime = (job) =>
  Promise.race([job, new Promise((_, no) => setTimeout(() => no(new Error("The connection is too slow")), 44000))]);

const later = (msg) => "(" + msg + ")"; // a list entry that isn't a real choice
const list = (names) => names.map((n) => n.replace(/,/g, " ")).join(",");

const steps = {
  // draw the widget. forced: a tap. Otherwise the timer, which only fetches when due.
  async draw(forced) {
    const cfg = settings();
    if (!cfg.rider) return setLocal("rnlayout", message("Race Now", "Tap to choose a race and rider."));
    const key = "model-" + hash(norm(cfg.meet) + "|" + norm(cfg.rider));
    const now = Date.now();
    let m = null;
    if (!forced && now < (parseFloat(readVar("RNDue")) || 0)) {
      m = await load(key);
      if (!validModel(m)) m = null;
    }
    if (!m) {
      try {
        m = await inTime(loadModel(cfg, io, now));
        setGlobal("RNDue", String(now + (m.stale ? 0 : wait(m) * 60000 - 60000)));
      } catch (e) {
        m = await load(key);
        if (!validModel(m)) {
          const why = "Could not load results: " + String(e.message || e) + ". Tap to try again.";
          return setLocal("rnlayout", message("Race Now", why, TASK));
        }
        m.stale = true;
      }
    }
    setLocal("rnlayout", layout(m));
  },

  async races() {
    let names = ["Auto"];
    try {
      names = names.concat((await getMeets(io, Date.now(), true)).map((m) => m.title));
    } catch (e) {
      names = [later("No connection. Try again later")];
    }
    setLocal("rnraces", list(names));
  },

  async riders(picked) {
    let names;
    try {
      const meets = await getMeets(io, Date.now());
      const hit = meets.find((m) => list([m.title]) === picked);
      if (picked !== "Auto" && !hit) names = [later("No race chosen")];
      else {
        const meet = hit ? hit.base : "auto";
        names = (await inTime(listRiders(await resolveMeet(meet, io, Date.now()), io))).map((r) => r.name);
        if (!names.length) names = [later("Start lists are not published yet")];
        else setLocal("rnrace", meet);
      }
    } catch (e) {
      names = [later("Could not load riders. Try again later")];
    }
    setLocal("rnriders", list(names));
  },

  // Nothing is saved until a real rider is picked
  // (after a cancel, Tasker still holds the choice from the race list)
  async store(picked, race, riders) {
    if (!picked || picked[0] === "(" || !race || !riders.split(",").includes(picked)) return;
    setGlobal("RNRace", race);
    setGlobal("RNRider", picked);
    setGlobal("RNDue", "0");
    flash("Race Now: following " + picked);
  },
};
