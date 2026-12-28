// RaceNow.js against the made-up results site
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createSite } = require("./site");
const { drawing, texts, Stack } = require("../tools/scriptable-stubs");

// a real Scriptable method the shared stand-ins don't have
const addText = Stack.prototype.addText;
Stack.prototype.addText = function (str) {
  return Object.assign(addText.call(this, str), { centerAlignText() {} });
};

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const SOURCE = fs.readFileSync(path.join(__dirname, "..", "RaceNow.js"), "utf8");
const FAMILIES = ["small", "medium", "large", "accessoryRectangular", "accessoryInline", "accessoryCircular"];

async function setup() {
  const mod = { exports: {} };
  // only the name is needed: the script runs its menu when Script is a global
  const env = { ...drawing, module: mod };
  const source = SOURCE.replace("Script.name()", '"RaceNow"');
  await new AsyncFunction(...Object.keys(env), source)(...Object.values(env));
  const site = createSite();
  const files = {};
  const io = {
    text: async (url) => site.get(url),
    json: async (url) => JSON.parse(site.get(url)),
    load: async (name) => (name in files ? JSON.parse(files[name]) : null),
    save: async (name, obj) => { files[name] = JSON.stringify(obj); },
  };
  const { core, buildWidget } = mod.exports;
  const look = async (rider = "Ava Stone") => {
    const m = await core.loadModel({ meet: "Alpha", rider }, io, Date.now());
    for (const f of FAMILIES) {
      const bad = texts(buildWidget(m, f)).filter((t) => /undefined|NaN|null|\[object/.test(t));
      assert.deepEqual(bad, [], f);
    }
    return { m, w: core.words(m) };
  };
  return { core, site, files, look };
}

test("counts down to the rider's next race", async () => {
  const { site, look } = await setup();
  let { w } = await look();
  assert.deepEqual([w.nowLabel, w.now, w.next, w.away], ["FIRST UP", "1", "1", "first race"]);

  site.finish("Alpha", "event_w11ra");
  ({ w } = await look());
  assert.deepEqual([w.nowLabel, w.now, w.next, w.away], ["PAUSED AT", "2", "3", "in 1 race"]);
  assert.equal(w.nowName, "M13 A Grade Heart Starter");
});

test("says when a break comes before the race, and when the program is over", async () => {
  const { site, look } = await setup();
  const ids = site.meet("Alpha").events.map((e) => e.id);
  ids.slice(0, 3).forEach((id) => site.finish("Alpha", id));
  assert.equal((await look()).m.breakAhead, true);
  ids.slice(3, 5).forEach((id) => site.finish("Alpha", id));
  assert.equal((await look()).w.away, "after break");
  ids.slice(5).forEach((id) => site.finish("Alpha", id));
  const { w } = await look();
  assert.deepEqual([w.now, w.away], ["Done", "all done"]);
});

test("a rider missing from the start lists does not re-read every event", async () => {
  const { site, look } = await setup();
  for (const e of site.meet("Alpha").events.slice(0, 5)) site.finish("Alpha", e.id);
  assert.equal((await look("Nobody Here")).m.rider, null);
  site.requests.length = 0;
  await look("Nobody Here");
  assert.ok(site.requests.length < site.meet("Alpha").events.length, site.requests.length + " requests");
});

test("no signal: last good copy is shown and marked", async () => {
  const { site, look } = await setup();
  await look();
  site.down = true;
  assert.equal((await look()).m.stale, true);
});

test("damaged stored files are rebuilt", async () => {
  const { core, site, files, look } = await setup();
  await look();
  for (const bad of ["[]", "{}", '"x"', '{"fullAt":1,"events":{"event_w11ra":{"r":[null]}}}']) {
    for (const k of Object.keys(files)) if (/^(ev|model)-/.test(k)) files[k] = bad;
    assert.equal((await look()).w.next, "1");
  }
  for (const k of Object.keys(files)) if (k.startsWith("model-")) files[k] = "{}";
  site.down = true;
  await assert.rejects(look());
  assert.deepEqual(core.readConfig([1]), { meet: "auto", meetTitle: "Auto", rider: "" });
  assert.equal(core.readConfig({ rider: 5 }).rider, "");
});

test("times use the 12-hour clock", async () => {
  const { core } = await setup();
  const at = (h) => core.clock(new Date(2026, 0, 1, h, 5).getTime());
  assert.deepEqual([0, 9, 12, 13].map(at), ["12:05 AM", "9:05 AM", "12:05 PM", "1:05 PM"]);
});

test("estimates a time from the first result, allowing for race length", async () => {
  const { site, look } = await setup();
  assert.match((await look("Ben Okoro")).w.time, /^\+\d+m$/); // before the start

  const ago = (id, min) => {
    site.finish("Alpha", id);
    site.event("Alpha", id).serial = Math.floor(Date.now() / 1000) - min * 60;
  };
  ago("event_w11ra", 1);
  const short = (await look()).m.eta; // Ava is in Ev 3, one race away
  assert.ok(short > Date.now() && short < Date.now() + 6 * 60000);
  site.event("Alpha", "event_m13ara").laps = "30 Laps";
  assert.ok((await look()).m.eta > short + 8 * 60000);
});

test("the site re-stamping old results does not move the estimate", async () => {
  const { site, look } = await setup();
  const now = Math.floor(Date.now() / 1000);
  ["event_w11ra", "event_m13ara", "event_w11ra_2"].forEach((id, i) => {
    site.finish("Alpha", id);
    site.event("Alpha", id).serial = now - 60 - (2 - i) * 500;
  });
  const before = (await look()).m.eta;
  for (const e of site.meet("Alpha").events) e.serial = now;
  assert.ok(Math.abs((await look()).m.eta - before) < 5000);
});

test("after a long gap it still gives a time, but not hours later", async () => {
  const { site, look } = await setup();
  const at = (min) => { site.event("Alpha", "event_w11ra").serial = Math.floor(Date.now() / 1000) - min * 60; };
  site.finish("Alpha", "event_w11ra");
  at(60);
  const { w } = await look();
  assert.match(w.time, /^~/);
  assert.equal(w.timeNote, "if resuming");
  const later = await setup();
  later.site.finish("Alpha", "event_w11ra");
  later.site.event("Alpha", "event_w11ra").serial = Math.floor(Date.now() / 1000) - 5 * 3600;
  assert.equal((await later.look()).w.timeNote, "meet paused");
});
