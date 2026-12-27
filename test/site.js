// A made-up 6-v.org for tests: two carnivals and a road race, with invented riders.
// Pages are generated on request from `meets`, so tests can change the data mid-run.
const SITE = "https://6-v.org";
const DAY = 24 * 60 * 60 * 1000;
const WEEKDAYS = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ");
const MONTHS = "January February March April May June July August September October November December".split(" ");

const RIDERS = {
  ava: { no: "101", name: "Ava STONE", club: "Northside" },
  cleo: { no: "102", name: "Cleo MARSH", club: "Riverbend" },
  mia: { no: "103", name: "Mia O'CONNOR-LEE", club: "Northside" },
  ben: { no: "44", name: "Ben OKORO", club: "Hill & Dale" },
  dev: { no: "45", name: "Dev PATEL", club: "Riverbend" },
  finn: { no: "46", name: "Finn ADAMS", club: "Lakeside" },
  zoe: { no: "66", name: "Zoe HARTMANN", club: "Lakeside" },
};

const dateStr = (ms) => {
  const d = new Date(ms);
  return `Date: ${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

function createSite() {
  const now = Date.now();
  let clock = Math.floor(now / 1000) - 3600; // results are stamped from an hour ago, 3 min apart
  const ev = (id, no, name, starters, extra) =>
    Object.assign({ id, no, name, laps: "4\u2006Laps", starters: starters.slice(), result: null, serial: clock }, extra);

  const site = {
    down: false,
    requests: [],
    riders: RIDERS,
    meets: [
      {
        path: "/archive/2027/track/t/alpha/", title: "Alpha Xmas Carnival", short: "Alpha", date: now,
        events: [
          ev("event_w11ra", "1", "W11 Heart Starter", ["ava", "cleo", "mia"]),
          ev("event_m13ara", "2", "M13 A Grade Heart Starter", ["ben", "dev", "finn"]),
          ev("event_w11ra_2", "3", "W11 Win and Out", ["ava", "cleo", "mia"]),
          ev("event_m13ara_2", "4", "M13 A grade Reverse Win and Out", ["ben", "dev", "finn"]),
          ev("event_wara", "5", "Women A Grade Heart Starter", ["zoe"]),
          ev("event_w11de", "6", "W11 Derby Final", ["ava", "cleo"]),
          ev("event_m13pt", "7", "Men Under 13 Points Race Final", ["ben", "dev", "finn"]),
          ev("event_w11wr", "8", "Elsie Brown Memorial W11 Wheelrace Final", ["ava", "cleo", "mia"], { marks: { ava: "20m", cleo: "scr", mia: "45m" } }),
          ev("event_mwrf", "9", "Open Wheelrace Final", [], { undrawn: 6 }),
          ev("event_wasc", "10", "Women A Grade Scratch", ["zoe"]),
        ],
      },
      {
        path: "/archive/2027/track/t/beta/", title: "Beta Xmas Carnival", short: "Beta", date: now + DAY,
        events: [
          ev("event_w11ra", "1", "W11 Scratch", ["cleo", "mia"]),
          ev("event_m13ara", "2", "M13 A Grade Scratch", ["ben", "dev"]),
          ev("event_w11de", "3", "W11 Derby Final", [], { undrawn: 2 }),
        ],
      },
    ],
    road: { path: "/archive/2027/road/crit/", title: "Under 17 Criterium Champs" },

    meet(short) { return site.meets.find((m) => m.short === short); },
    event(short, id) { return site.meet(short).events.find((e) => e.id === id); },
    // order: rider keys in finishing order; entries like "dev:dns" set a non-numeric rank
    finish(short, id, order) {
      const e = site.event(short, id);
      clock += 180;
      e.result = order || e.starters.slice();
      e.serial = clock;
    },
    draw(short, id, starters) {
      const e = site.event(short, id);
      e.starters = starters.slice();
      delete e.undrawn;
      e.serial = ++clock;
    },
    scratch(short, id, key) {
      const e = site.event(short, id);
      e.starters = e.starters.filter((k) => k !== key);
      if (e.result) e.result = e.result.filter((k) => k.split(":")[0] !== key);
      e.serial = ++clock;
    },
    dropEvent(short, id) {
      const m = site.meet(short);
      m.events = m.events.filter((e) => e.id !== id);
    },

    get(url) {
      site.requests.push(url);
      if (site.down) throw new Error("The Internet connection appears to be offline.");
      const p = url.replace(SITE, "");
      if (p === "/") return home(site);
      for (const m of site.meets) {
        if (!p.startsWith(m.path)) continue;
        const file = p.slice(m.path.length);
        if (file === "index.json") return JSON.stringify(indexJson(m));
        const e = m.events.find((x) => x.id + ".json" === file);
        if (e) return JSON.stringify(eventJson(m, e));
      }
      return "<!DOCTYPE HTML><html><head><title>404 Not Found</title></head></html>";
    },
  };
  return site;
}

function home(site) {
  const li = (m) => ` <li><a href="${m.path}">${m.title}</a></li>`;
  return `<!doctype html><html><body><main><h2>Event Results</h2><ul>
${site.meets.map(li).join("\n")}
 <li>Senior ITT Champs: Cancelled</li>
${li(site.road)}
 <li><a href="/archive/">Archived Results</a></li>
</ul></main></body></html>`;
}

const report = (m, shortname, serial) => ({
  meetcode: "t", provisional: true, reportstatus: "provisional", serialno: String(serial + 0.25), shortname,
  strings: { title: m.title, datestr: dateStr(m.date), subtitle: "" },
});

function indexJson(m) {
  const lines = [[null, null, "Junior Program", null, null, null]];
  m.events.forEach((e, i) => {
    if (i === 5) lines.push([null, null, "Break", null, null, null]);
    lines.push([e.no, null, e.name, e.laps, e.id, null]);
  });
  return {
    api: "metarace.report",
    report: report(m, m.short, 0),
    sections: { eventindex: { type: "eventindex", heading: "Index of Events", sectionid: "eventindex", lines } },
  };
}

function eventJson(m, e) {
  const full = (k) => `${RIDERS[k].name} (${RIDERS[k].club})`;
  let lines;
  if (e.result) {
    lines = e.result.map((entry, i) => {
      const [k, code] = entry.split(":");
      return [code || i + 1 + ".", RIDERS[k].no, full(k), "", i === 0 ? "1:02.33" : null, null];
    });
  } else if (e.undrawn) {
    lines = Array.from({ length: e.undrawn }, () => [null, null, null, null, null, null]);
  } else {
    lines = e.starters.map((k) => [null, RIDERS[k].no, full(k), (e.marks && e.marks[k]) || "", null, null]);
  }
  return {
    api: "metarace.report",
    report: report(m, e.name, e.serial),
    sections: {
      ["ev-" + e.id]: {
        type: e.result ? "section" : "twocol",
        heading: `Event\u2006${e.no} ${e.name}${e.result ? "" : " Start List"}`,
        subheading: e.laps + (e.result ? "\u3000Result" : ""),
        lines,
      },
    },
  };
}

module.exports = { createSite, SITE };
