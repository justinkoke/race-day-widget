// Race Now with several riders: what each rider is shown, and every way the list of
// riders can change, redrawing every widget size after each change.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createSite } = require("./site");
const { createPhone, FAMILIES } = require("./phone");
const { runScript } = require("../tools/scriptable-stubs");

const add = (search, row) => ["Add rider", { text: search, tap: "Search" }, row];
const remove = (name) => ["Remove rider", name];

function setup() {
  const site = createSite();
  return { site, phone: createPhone(site, "RaceNow") };
}

function clean(run, what) {
  assert.deepEqual(run.errors, [], what || "run had errors");
  return run;
}

async function redraw(phone, param, what) {
  const all = await phone.allWidgets(param);
  for (const f of FAMILIES) clean(all[f], `${what || "redraw"} (${f})`);
  return all;
}

async function follow(phone, ...pairs) {
  for (const [search, row] of pairs) clean(await phone.app(add(search, row)), "adding " + row);
}

const shows = (run, text) => run.texts.some((t) => t.includes(text));
const order = (run, names) => names.map((n) => run.texts.findIndex((t) => t === n));

// a result posted `min` minutes ago
function finish(site, id, min) {
  site.finish("Alpha", id);
  site.event("Alpha", id).serial = Math.floor(Date.now() / 1000) - min * 60;
}

// the script's own functions, reading the made-up site
async function core(site) {
  const { core } = await runScript({}, "RaceNow.js");
  const files = {};
  const io = {
    text: async (url) => site.get(url),
    json: async (url) => JSON.parse(site.get(url)),
    load: async (name) => (name in files ? JSON.parse(files[name]) : null),
    save: async (name, obj) => { files[name] = JSON.stringify(obj); },
  };
  return { core, load: (riders) => core.loadAll({ meet: "Alpha", riders }, io, Date.now()) };
}

test("each rider gets their own next race, count and time; the race on now is shared", async () => {
  const { site } = setup();
  finish(site, "event_w11ra", 1);
  const { core: c, load } = await core(site);
  const all = await load(["Ava Stone", "Ben Okoro", "Zoe Hartmann"]);
  assert.deepEqual(all.models.map((m) => m.rider), ["Ava Stone", "Ben Okoro", "Zoe Hartmann"]);
  assert.deepEqual(all.models.map((m) => m.current.no), ["2", "2", "2"]);
  assert.deepEqual(all.models.map((m) => m.next.no), ["3", "2", "5"]);
  assert.deepEqual(all.models.map((m) => m.ahead), [1, 0, 3]);
  const [ava, ben, zoe] = all.models.map((m) => c.words(m));
  assert.deepEqual([ava.away, ben.away, zoe.away], ["in 1 race", "on now", "in 3 races"]);
  assert.equal(ben.time, "Now");
  assert.ok(all.models[0].eta < all.models[2].eta, "a race further away is later");
  assert.deepEqual(c.soonest(all.models).map((m) => m.rider), ["Ben Okoro", "Ava Stone", "Zoe Hartmann"]);
});

test("following several riders gives the same answers as following each alone", async () => {
  const { site } = setup();
  ["event_w11ra", "event_m13ara", "event_w11ra_2"].forEach((id, i) => finish(site, id, 9 - 4 * i));
  const names = ["Ava Stone", "Ben Okoro", "Cleo Marsh", "Zoe Hartmann", "Nobody Here"];
  const together = (await (await core(site)).load(names)).models;
  for (const [i, name] of names.entries()) {
    const alone = (await (await core(site)).load([name])).models[0];
    for (const k of ["rider", "current", "next", "ahead", "awaiting", "breakAhead", "finished"]) {
      assert.deepEqual(together[i][k], alone[k], name + " " + k);
    }
  }
});

test("one rider keeps the three-number layout; a second switches to rows, soonest first", async () => {
  const { site, phone } = setup();
  finish(site, "event_w11ra", 1);
  await follow(phone, ["zoe", "Zoe Hartmann"]);
  let all = await redraw(phone, null, "one rider");
  assert.ok(shows(all.medium, "EST. TIME") && shows(all.medium, "NEXT RACE"));

  await follow(phone, ["ava", "Ava Stone"], ["ben", "Ben Okoro"]);
  assert.deepEqual(phone.riders(), ["Zoe Hartmann", "Ava Stone", "Ben Okoro"]);
  all = await redraw(phone, null, "three riders");
  for (const f of ["medium", "large"]) {
    const [zoe, ava, ben] = order(all[f], ["Zoe Hartmann", "Ava Stone", "Ben Okoro"]);
    assert.ok(ben >= 0 && ben < ava && ava < zoe, f + ": expected Ben, Ava, Zoe");
    assert.equal(all[f].texts.filter((t) => t === "ON NOW").length, 1, f + ": the race on now appears once");
    assert.ok(shows(all[f], "in 3 races") && shows(all[f], "in 1 race") && shows(all[f], "on now"), f);
    assert.ok(!shows(all[f], "EST. TIME"), f);
  }
  assert.ok(shows(all.small, "Ben") && shows(all.small, "Ava") && shows(all.small, "Zoe"));
  assert.ok(shows(all.accessoryRectangular, "Ben: 2"));
  assert.ok(shows(all.accessoryInline, "Next 2"), "the one-line lock widget shows the rider racing soonest");
});

test("riders with nothing left and riders not in the start lists go last", async () => {
  const { site, phone } = setup();
  for (const e of site.meet("Alpha").events.slice(0, 9)) finish(site, e.id, 1);
  phone.write("config", { meet: "auto", riders: ["Nobody Here", "Ava Stone", "Zoe Hartmann"] });
  const all = await redraw(phone);
  const [nobody, ava, zoe] = order(all.medium, ["Nobody Here", "Ava Stone", "Zoe Hartmann"]);
  assert.ok(zoe < ava && ava < nobody, "expected Zoe (still to race), Ava (done), then the unknown rider");
  assert.ok(shows(all.medium, "all done") && shows(all.medium, "not in start lists"));

  phone.write("config", { meet: "auto", riders: ["Nobody Here", "Someone Else"] });
  const none = await redraw(phone, null, "nobody is in the start lists");
  assert.ok(shows(none.medium, "No rider matching"));
});

test("more riders than fit: medium shows three and counts the rest", async () => {
  const { phone } = setup();
  const names = ["Ava Stone", "Ben Okoro", "Cleo Marsh", "Dev Patel", "Finn Adams", "Zoe Hartmann", "Mia O'Connor-Lee"];
  phone.write("config", { meet: "auto", riders: names });
  const all = await redraw(phone);
  assert.equal(names.filter((n) => shows(all.medium, n)).length, 3);
  assert.ok(all.medium.texts.some((t) => t.endsWith("· +4")));
  assert.equal(names.filter((n) => shows(all.large, n)).length, 7);
});

for (const [label, victim] of [["first", "Ava Stone"], ["middle", "Ben Okoro"], ["last", "Zoe Hartmann"]]) {
  test(`remove the ${label} of three riders`, async () => {
    const { site, phone } = setup();
    finish(site, "event_w11ra", 1);
    await follow(phone, ["ava", "Ava Stone"], ["ben", "Ben Okoro"], ["zoe", "Zoe Hartmann"]);
    await redraw(phone, null, "before removal");
    clean(await phone.app(remove(victim)));
    const left = ["Ava Stone", "Ben Okoro", "Zoe Hartmann"].filter((n) => n !== victim);
    assert.deepEqual(phone.riders(), left);
    const all = await redraw(phone, null, "after removal");
    assert.ok(!shows(all.medium, victim), victim + " still shown");
    for (const n of left) assert.ok(shows(all.medium, n), n + " missing");
  });
}

test("remove riders down to one (back to the big layout), then none, then start again", async () => {
  const { site, phone } = setup();
  finish(site, "event_w11ra", 1);
  await follow(phone, ["ava", "Ava Stone"], ["ben", "Ben Okoro"], ["cleo", "Cleo Marsh"]);
  await redraw(phone);
  for (const n of ["Ben Okoro", "Ava Stone"]) {
    clean(await phone.app(remove(n)), "removing " + n);
    await redraw(phone, null, "after removing " + n);
    clean(await phone.app(["Preview small widget", "Preview medium widget"]), "previews after removing " + n);
    clean(await phone.app([], { refresh: "1", p: "" }), "tap to refresh after removing " + n);
  }
  const one = await redraw(phone, null, "one rider left");
  assert.ok(shows(one.medium, "EST. TIME") && shows(one.medium, "Cleo Marsh"));
  clean(await phone.app(remove("Cleo Marsh")));
  const none = await redraw(phone, null, "no riders");
  assert.ok(shows(none.medium, "Tap to choose"));
  clean(await phone.app(["Remove rider"]), "remove with nobody to remove");
  clean(await phone.app(["Preview medium widget", null]), "preview with nobody offers to add a rider");
  await follow(phone, ["dev", "Dev Patel"]);
  assert.ok(shows((await redraw(phone)).medium, "Dev Patel"));
});

test("adding: duplicates, cancelling, and a name that is not in the start lists", async () => {
  const { phone } = setup();
  await follow(phone, ["ava", "Ava Stone"], ["AVA", "Ava Stone"]);
  clean(await phone.app(["Add rider", null]));
  clean(await phone.app(["Add rider", { text: "ben", tap: "Search" }, null]));
  clean(await phone.app(["Add rider", { text: "nobody here", tap: "Search" }, null]));
  assert.deepEqual(phone.riders(), ["Ava Stone"]);
  clean(await phone.app(["Add rider", { text: "Nova Late", tap: "Search" }, { text: "Nova Late-Entry", tap: "Save" }]));
  assert.deepEqual(phone.riders(), ["Ava Stone", "Nova Late-Entry"]);
  const all = await redraw(phone);
  assert.ok(shows(all.medium, "Ava Stone") && shows(all.medium, "not in start lists"));
});

// What the single-rider release left on the phone
test("upgrade from the single-rider release keeps the rider and survives its old files", async () => {
  const { site, phone } = setup();
  finish(site, "event_w11ra", 1);
  await follow(phone, ["ava", "Ava Stone"]);
  await redraw(phone);
  const old = {};
  for (const p of [...phone.files.keys()]) {
    const name = p.replace("/docs/RaceNow/", "").replace(".json", "");
    const data = phone.read(name);
    if (name.startsWith("ev-")) {
      for (const id of Object.keys(data.events)) data.events[id].r = data.events[id].r[0];
      old[name] = data;
    } else if (name.startsWith("all-")) {
      old[name.replace("all-", "model-")] = data.models[0];
      phone.files.delete(p);
    }
  }
  for (const name of Object.keys(old)) phone.write(name, old[name]);
  phone.write("config", { meet: "auto", meetTitle: "Auto", rider: "Ava Stone" });

  const upgraded = await redraw(phone, null, "first run after upgrade");
  assert.ok(shows(upgraded.medium, "Ava Stone") && shows(upgraded.medium, "EST. TIME"));
  await follow(phone, ["ben", "Ben Okoro"]);
  assert.deepEqual(phone.riders(), ["Ava Stone", "Ben Okoro"], "the old rider is kept when a second is added");
  await redraw(phone, null, "two riders");
  for (const name of Object.keys(old)) phone.write(name, old[name]);
  clean(await phone.app(remove("Ben Okoro")));
  await redraw(phone, null, "back to one rider with the old files present");
});

test("damaged files on the phone do not stop the widget", async () => {
  const { phone } = setup();
  await follow(phone, ["ava", "Ava Stone"], ["ben", "Ben Okoro"]);
  await redraw(phone);
  const names = [...phone.files.keys()].map((p) => p.replace("/docs/RaceNow/", "").replace(".json", ""));
  for (const junk of ["", "{", "null", "[]", "42", '{"events":null}', '{"fullAt":1,"events":{"event_w11ra":{"r":[null]}}}', '{"models":"x"}', '{"meet":{},"updated":1,"models":[null,null]}']) {
    for (const n of names) if (n !== "config") phone.write(n, junk);
    await redraw(phone, null, "stored files = " + JSON.stringify(junk));
  }
  for (const junk of ["", "{", "null", "[]", '{"riders":"Ava Stone"}', '{"riders":[null,3,"Ava Stone","ava stone"]}', '{"meet":5,"rider":7}']) {
    phone.write("config", junk);
    await redraw(phone, null, "config = " + JSON.stringify(junk));
    clean(await phone.app(["Remove rider"]), "menu with config = " + JSON.stringify(junk));
  }
});

test("widget parameter: growing, shrinking and clearing the rider list", async () => {
  const { site, phone } = setup();
  finish(site, "event_w11ra", 1);
  await follow(phone, ["zoe", "Zoe Hartmann"]);
  const params = [
    "Ava Stone", "Ava Stone, Ben Okoro, Cleo Marsh, Dev Patel, Finn Adams", "Ben Okoro; Dev Patel", "Dev Patel",
    "Beta | Cleo Marsh, Ava Stone", "auto | Ava Stone", "alpha|ava stone,,  ,BEN OKORO", " , ", "|", "Beta |",
    "https://6-v.org/archive/2027/track/t/beta/ | Mia O'Connor-Lee", "Nobody Atall", "Nobody Atall, Ava Stone", "", null,
  ];
  for (const p of params) {
    await redraw(phone, p, "parameter " + JSON.stringify(p));
    clean(await phone.app([], { refresh: "1", p: p || "" }), "tap to refresh with " + JSON.stringify(p));
  }
  const two = await phone.widget("medium", "Dev Patel, Ava Stone");
  assert.ok(shows(two, "Dev Patel") && shows(two, "Ava Stone") && !shows(two, "Zoe"));
});

test("change race with several riders, some not entered there", async () => {
  const { phone } = setup();
  await follow(phone, ["ava", "Ava Stone"], ["ben", "Ben Okoro"]);
  await redraw(phone);
  clean(await phone.app(["Choose race", "Beta Xmas Carnival"]));
  const beta = await redraw(phone, null, "Beta (Ava not entered)");
  assert.ok(shows(beta.medium, "Ben Okoro") && shows(beta.medium, "not in start lists"));
  clean(await phone.app(remove("Ben Okoro")));
  assert.ok(shows((await redraw(phone)).medium, "No rider matching"));
  clean(await phone.app(["Choose race", "Auto"]));
  assert.ok(shows((await redraw(phone)).medium, "Ava Stone"));
});

test("results arriving through the day with several riders", async () => {
  const { site, phone } = setup();
  await follow(phone, ["ava", "Ava Stone"], ["ben", "Ben Okoro"], ["zoe", "Zoe Hartmann"]);
  await redraw(phone, null, "before racing");
  for (const e of site.meet("Alpha").events.slice()) {
    finish(site, e.id, 1);
    if (e.id === "event_w11de") site.draw("Alpha", "event_mwrf", ["zoe", "ava", "ben"]);
    await redraw(phone, null, "after event " + e.no);
  }
  const end = await phone.widget("medium");
  assert.ok(shows(end, "Done") && shows(end, "all done"));
});

test("riders withdrawn and events dropped", async () => {
  const { site, phone } = setup();
  await follow(phone, ["ava", "Ava Stone"], ["cleo", "Cleo Marsh"]);
  finish(site, "event_w11ra", 1);
  await redraw(phone);
  for (const e of site.meet("Alpha").events) site.scratch("Alpha", e.id, "ava");
  const all = await redraw(phone, null, "Ava withdrawn from everything");
  assert.ok(shows(all.medium, "Cleo Marsh"));
  site.dropEvent("Alpha", "event_w11ra_2");
  await redraw(phone, null, "an event dropped");
  clean(await phone.app(remove("Cleo Marsh")));
  await redraw(phone, null, "only the withdrawn rider is left");
  site.meet("Alpha").events = [];
  await redraw(phone, null, "empty program");
});

test("no signal: the stored copy is shown and marked; a new rider list has none", async () => {
  const { site, phone } = setup();
  finish(site, "event_w11ra", 1);
  await follow(phone, ["ava", "Ava Stone"], ["ben", "Ben Okoro"]);
  await redraw(phone);
  site.down = true;
  const off = await redraw(phone, null, "offline with a stored copy");
  assert.ok(off.medium.texts.some((t) => t.startsWith("Offline")) && shows(off.medium, "Ava Stone"));
  clean(await phone.app(remove("Ben Okoro")));
  const all = await phone.allWidgets();
  for (const f of FAMILIES) {
    assert.ok(!all[f].errors.some((e) => e.startsWith("crash")), f + ": " + all[f].errors);
    assert.ok(all[f].widget, f);
  }
  site.down = false;
  const back = await redraw(phone, null, "back online");
  assert.ok(shows(back.medium, "Ava Stone") && !shows(back.medium, "Ben Okoro"));
});

test("a refresh with several riders only re-reads what can have changed", async () => {
  const { site, phone } = setup();
  for (const e of site.meet("Alpha").events.slice(0, 2)) finish(site, e.id, 1);
  phone.write("config", { meet: "auto", riders: ["Ava Stone", "Ben Okoro", "Nobody Here"] });
  clean(await phone.widget());
  site.requests.length = 0;
  clean(await phone.widget());
  const events = site.requests.filter((u) => /event_/.test(u));
  assert.ok(events.length < site.meet("Alpha").events.length, "re-read every event: " + events.length);
  assert.equal(new Set(events).size, events.length, "an event was read twice");
});

test("random sequences of changes", async () => {
  let seed = 20261228;
  const rnd = (n) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  const pool = [["ava", "Ava Stone"], ["ben", "Ben Okoro"], ["cleo", "Cleo Marsh"], ["dev", "Dev Patel"], ["finn", "Finn Adams"], ["zoe", "Zoe Hartmann"], ["mia", "Mia O'Connor-Lee"]];
  for (let round = 0; round < 6; round++) {
    const { site, phone } = setup();
    const log = [];
    for (let step = 0; step < 40; step++) {
      const have = phone.riders();
      const roll = rnd(10);
      let what;
      if (roll < 3) {
        const [s, n] = pool[rnd(pool.length)];
        what = "add " + n;
        clean(await phone.app(add(s, { rider: n })), log.concat(what).join(" > "));
      } else if (roll < 6 && have.length) {
        const n = have[rnd(have.length)];
        what = "remove " + n;
        clean(await phone.app(remove(n)), log.concat(what).join(" > "));
      } else if (roll === 6) {
        const race = ["Auto", "Alpha Xmas Carnival", "Beta Xmas Carnival"][rnd(3)];
        what = "race " + race;
        clean(await phone.app(["Choose race", race]), log.concat(what).join(" > "));
      } else if (roll === 7) {
        const pending = site.meet("Alpha").events.filter((e) => !e.result && !e.undrawn);
        if (pending.length) finish(site, pending[0].id, rnd(60));
        what = "result";
      } else if (roll === 8) {
        const m = site.meets[rnd(2)];
        const e = m.events[rnd(m.events.length)];
        const k = pool[rnd(pool.length)][0];
        if (e) site.scratch(m.short, e.id, k);
        what = "withdraw " + k;
      } else {
        what = "preview";
        if (have.length) clean(await phone.app(["Preview medium widget"]), log.concat(what).join(" > "));
      }
      log.push(what);
      const fam = FAMILIES[rnd(FAMILIES.length)];
      clean(await phone.widget(fam), log.join(" > ") + " > draw " + fam);
      clean(await phone.widget("medium"), log.join(" > ") + " > draw medium");
    }
  }
});
