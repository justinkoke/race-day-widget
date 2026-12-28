// Every way the set of followed riders (or the data behind it) can change, each followed
// by a redraw of every widget size. A test fails on any thrown error, error dialog,
// "Could not load" widget, or junk text such as "undefined" on a widget.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createSite } = require("./site");
const { createPhone, FAMILIES } = require("./phone");

const add = (search, row) => ["Add rider", { text: search, tap: "Search" }, row];
const remove = (name) => ["Remove rider", name];

function setup() {
  const site = createSite();
  return { site, phone: createPhone(site) };
}

function clean(run, what) {
  assert.deepEqual(run.errors, [], what || "run had errors");
  return run;
}

// redraw every widget size and check all of them
async function redraw(phone, param, what) {
  const all = await phone.allWidgets(param);
  for (const f of FAMILIES) clean(all[f], `${what || "redraw"} (${f})`);
  return all;
}

const shows = (run, name) => run.texts.some((t) => t.includes(name));

async function follow(phone, ...pairs) {
  for (const [search, row] of pairs) clean(await phone.app(add(search, row)), "adding " + row);
}

test("fresh install: widget before anything is set up", async () => {
  const { phone } = setup();
  const all = await redraw(phone);
  assert.ok(shows(all.medium, "Tap to choose"));
});

test("add riders one at a time", async () => {
  const { phone } = setup();
  await follow(phone, ["ava", "Ava Stone"]);
  assert.deepEqual(phone.riders(), ["Ava Stone"]);
  let all = await redraw(phone, null, "one rider");
  assert.ok(shows(all.medium, "Ava Stone") && shows(all.medium, "LATEST RESULT"));

  await follow(phone, ["", "Ben Okoro"], ["o'connor", "Mia O'Connor-Lee"]);
  assert.deepEqual(phone.riders(), ["Ava Stone", "Ben Okoro", "Mia O'Connor-Lee"]);
  all = await redraw(phone, null, "three riders");
  for (const n of ["Ava Stone", "Ben Okoro", "Mia O'Connor-Lee"]) assert.ok(shows(all.medium, n), n);
});

test("adding the same rider twice keeps one copy", async () => {
  const { phone } = setup();
  await follow(phone, ["ava", "Ava Stone"], ["AVA", "Ava Stone"]);
  assert.deepEqual(phone.riders(), ["Ava Stone"]);
  await redraw(phone);
});

test("add rider: cancelling at each step changes nothing", async () => {
  const { phone } = setup();
  await follow(phone, ["ava", "Ava Stone"]);
  clean(await phone.app(["Add rider", null]));
  clean(await phone.app(["Add rider", { text: "ben", tap: "Search" }, null]));
  clean(await phone.app(["Add rider", { text: "nobody here", tap: "Search" }, null]));
  assert.deepEqual(phone.riders(), ["Ava Stone"]);
  await redraw(phone);
});

test("add rider by typing a name that is not in any start list", async () => {
  const { phone } = setup();
  clean(await phone.app(["Add rider", { text: "Nova Late", tap: "Search" }, { text: "Nova Late-Entry", tap: "Save" }]));
  assert.deepEqual(phone.riders(), ["Nova Late-Entry"]);
  const all = await redraw(phone, null, "only an unknown rider");
  assert.ok(shows(all.medium, "No rider matching"));
  await follow(phone, ["ava", "Ava Stone"]);
  const mixed = await redraw(phone, null, "known + unknown rider");
  assert.ok(shows(mixed.medium, "Ava Stone") && shows(mixed.medium, "not in start lists"));
});

for (const [label, victim] of [["first", "Ava Stone"], ["middle", "Ben Okoro"], ["last", "Zoe Hartmann"]]) {
  test(`remove the ${label} of three riders`, async () => {
    const { phone } = setup();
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

test("remove riders one by one down to none, then start again", async () => {
  const { phone } = setup();
  const names = ["Ava Stone", "Ben Okoro", "Cleo Marsh", "Zoe Hartmann"];
  await follow(phone, ["ava", names[0]], ["ben", names[1]], ["cleo", names[2]], ["zoe", names[3]]);
  await redraw(phone, null, "four riders");
  for (const n of [names[1], names[3], names[0], names[2]]) {
    clean(await phone.app(remove(n)), "removing " + n);
    await redraw(phone, null, "after removing " + n);
    clean(await phone.app(["Preview widget"]), "preview after removing " + n);
    clean(await phone.app([], { refresh: "1", p: "" }), "refresh button after removing " + n);
  }
  assert.deepEqual(phone.riders(), []);
  const none = await redraw(phone, null, "no riders left");
  assert.ok(shows(none.medium, "Tap to choose"));
  clean(await phone.app(["Remove rider"]), "remove with nobody to remove");
  await follow(phone, ["dev", "Dev Patel"]);
  const again = await redraw(phone, null, "re-added");
  assert.ok(shows(again.medium, "Dev Patel"));
});

test("remove and re-add the same rider", async () => {
  const { phone } = setup();
  await follow(phone, ["ava", "Ava Stone"], ["ben", "Ben Okoro"]);
  await redraw(phone);
  clean(await phone.app(remove("Ava Stone")));
  await redraw(phone);
  await follow(phone, ["ava", "Ava Stone"]);
  assert.deepEqual(phone.riders(), ["Ben Okoro", "Ava Stone"]);
  const all = await redraw(phone);
  assert.ok(shows(all.medium, "Ava Stone") && shows(all.medium, "Ben Okoro"));
});

test("remove rider: cancelling the sheet changes nothing", async () => {
  const { phone } = setup();
  await follow(phone, ["ava", "Ava Stone"], ["ben", "Ben Okoro"]);
  clean(await phone.app(["Remove rider", null]));
  assert.deepEqual(phone.riders(), ["Ava Stone", "Ben Okoro"]);
  await redraw(phone);
});

test("several changes in one visit to the menu", async () => {
  const { phone } = setup();
  clean(await phone.app([
    ...add("ava", "Ava Stone"), ...add("ben", "Ben Okoro"), "Preview widget",
    ...remove("Ava Stone"), "Preview widget", ...add("zoe", "Zoe Hartmann"), ...remove("Ben Okoro"),
    ...remove("Zoe Hartmann"), "Preview widget", "Open results in Safari",
  ]));
  assert.deepEqual(phone.riders(), []);
  await redraw(phone);
});

// The reported crash: the first release stored one rider's data in a different shape,
// under the same file names a one-rider widget uses today.
test("upgrade from the single-rider release, then remove riders back down to one", async () => {
  const { phone } = setup();
  await follow(phone, ["ava", "Ava Stone"]);
  await redraw(phone);
  // rewrite what was just stored into the old shapes
  for (const p of [...phone.files.keys()]) {
    const name = p.replace("/docs/RaceDay/", "").replace(".json", "");
    const data = phone.read(name);
    if (name.startsWith("ev-")) {
      for (const id of Object.keys(data.events)) data.events[id].r = data.events[id].r[0];
      phone.write(name, data);
    } else if (name.startsWith("model-")) {
      phone.write(name, Object.assign({}, data.riders[0], { meet: data.meet, updated: data.updated, riders: undefined }));
    } else if (name === "config") {
      phone.write(name, { meet: "auto", meetTitle: "Auto", rider: "Ava Stone" });
    }
  }
  const upgraded = await redraw(phone, null, "first run after upgrade");
  assert.ok(shows(upgraded.medium, "Ava Stone"));
});

test("old single-rider files are still on the phone when a second rider is removed", async () => {
  const { site, phone } = setup();
  await follow(phone, ["ava", "Ava Stone"]);
  await redraw(phone);
  const old = {};
  for (const p of [...phone.files.keys()]) {
    const name = p.replace("/docs/RaceDay/", "").replace(".json", "");
    const data = phone.read(name);
    if (name.startsWith("ev-")) {
      for (const id of Object.keys(data.events)) data.events[id].r = data.events[id].r[0];
      old[name] = data;
    } else if (name.startsWith("model-")) {
      old[name] = Object.assign({}, data.riders[0], { meet: data.meet, updated: data.updated });
    }
  }
  await follow(phone, ["ben", "Ben Okoro"]);
  await redraw(phone, null, "two riders");
  for (const name of Object.keys(old)) phone.write(name, old[name]);
  clean(await phone.app(remove("Ben Okoro")));
  const all = await redraw(phone, null, "back to one rider, old files present");
  assert.ok(shows(all.medium, "Ava Stone") && shows(all.medium, "LATEST RESULT"));
  // and again with no signal, where only the stored copy is available
  for (const name of Object.keys(old)) phone.write(name, old[name]);
  site.down = true;
  const off = await phone.allWidgets();
  for (const f of FAMILIES) assert.ok(!off[f].errors.some((e) => e.startsWith("crash")), f + ": " + off[f].errors);
});

test("damaged files on the phone do not stop the widget", async () => {
  const { phone } = setup();
  await follow(phone, ["ava", "Ava Stone"], ["ben", "Ben Okoro"]);
  await redraw(phone);
  const names = [...phone.files.keys()].map((p) => p.replace("/docs/RaceDay/", "").replace(".json", ""));
  for (const junk of ["", "{", "null", "[]", "42", '"text"', '{"events":null}', '{"events":{"event_w11ra":null}}', '{"riders":"x"}', '{"riders":[null]}']) {
    for (const n of names) if (n !== "config") phone.write(n, junk);
    await redraw(phone, null, "cache files = " + JSON.stringify(junk));
  }
  for (const junk of ["", "{", "null", "[]", '{"riders":"Ava Stone"}', '{"riders":[null,3,"Ava Stone"]}', '{"meet":5,"riders":["Ava Stone"]}']) {
    phone.write("config", junk);
    await redraw(phone, null, "config = " + JSON.stringify(junk));
    clean(await phone.app(["Remove rider"]), "menu with config = " + JSON.stringify(junk));
  }
});

test("change race: auto, a named race, and back", async () => {
  const { phone } = setup();
  await follow(phone, ["ava", "Ava Stone"], ["ben", "Ben Okoro"]);
  let all = await redraw(phone, null, "auto");
  assert.ok(shows(all.medium, "Alpha"));

  clean(await phone.app(["Choose race", "Beta Xmas Carnival"]));
  all = await redraw(phone, null, "Beta (Ava not entered)");
  assert.ok(shows(all.medium, "Beta") && shows(all.medium, "Ben Okoro") && shows(all.medium, "not in start lists"));

  clean(await phone.app(remove("Ben Okoro")));
  all = await redraw(phone, null, "Beta with only a rider who is not entered");
  assert.ok(shows(all.medium, "No rider matching"));

  clean(await phone.app(["Choose race", null]));
  clean(await phone.app(["Choose race", "Auto"]));
  all = await redraw(phone, null, "back to auto");
  assert.ok(shows(all.medium, "Alpha") && shows(all.medium, "Ava Stone"));
});

test("widget parameter: growing, shrinking and clearing the rider list", async () => {
  const { phone } = setup();
  await follow(phone, ["zoe", "Zoe Hartmann"]);
  const params = [
    "Ava Stone", "Ava Stone, Ben Okoro, Cleo Marsh, Dev Patel, Finn Adams", "Ben Okoro; Dev Patel", "Dev Patel",
    "Beta | Cleo Marsh, Ava Stone", "auto | Ava Stone", "alpha|ava stone,,  ,BEN OKORO", " , ", "|", "Beta |",
    "https://6-v.org/archive/2027/track/t/beta/ | Mia O'Connor-Lee", "/archive/2027/track/t/alpha/ | Zoe Hartmann",
    "Nobody Atall", "Nobody Atall, Ava Stone", "", null,
  ];
  for (const p of params) {
    await redraw(phone, p, "parameter " + JSON.stringify(p));
    clean(await phone.app([], { refresh: "1", p: p || "" }), "refresh button with " + JSON.stringify(p));
  }
  const last = await phone.widget("medium", "Dev Patel");
  assert.ok(shows(last, "Dev Patel") && !shows(last, "Zoe"));
});

test("widget parameter naming a race that is not listed shows a message", async () => {
  const { phone } = setup();
  const all = await phone.allWidgets("Gamma | Ava Stone");
  for (const f of FAMILIES) {
    assert.ok(!all[f].errors.some((e) => e.startsWith("crash")), f);
    assert.ok(shows(all[f], "not found"), f);
  }
});

test("results arriving through the day, for one and for several riders", async () => {
  for (const riders of [[["ava", "Ava Stone"]], [["ava", "Ava Stone"], ["ben", "Ben Okoro"], ["zoe", "Zoe Hartmann"]]]) {
    const { site, phone } = setup();
    await follow(phone, ...riders);
    await redraw(phone, null, "before racing");
    const order = { event_w11ra: ["cleo", "ava", "mia"], event_m13ara: ["ben", "finn", "dev:dns"], event_w11ra_2: ["ava", "mia", "cleo:dnf"] };
    for (const e of site.meet("Alpha").events.slice()) {
      site.finish("Alpha", e.id, order[e.id]);
      if (e.id === "event_w11de") site.draw("Alpha", "event_mwrf", ["zoe", "ava", "ben"]);
      await redraw(phone, null, "after event " + e.no);
    }
    const end = await phone.widget("medium");
    assert.ok(shows(end, "All races complete") || riders.length > 1);
  }
});

test("a rider is withdrawn from races, then from the whole meet", async () => {
  const { site, phone } = setup();
  await follow(phone, ["ava", "Ava Stone"], ["cleo", "Cleo Marsh"]);
  site.finish("Alpha", "event_w11ra", ["ava", "cleo", "mia"]);
  await redraw(phone);
  site.scratch("Alpha", "event_w11de", "ava");
  await redraw(phone, null, "withdrawn from one race");
  for (const e of site.meet("Alpha").events) site.scratch("Alpha", e.id, "ava");
  const all = await redraw(phone, null, "withdrawn from everything");
  assert.ok(shows(all.medium, "Cleo Marsh"));
  clean(await phone.app(remove("Cleo Marsh")));
  await redraw(phone, null, "only the withdrawn rider is left");
  clean(await phone.app(remove("Ava Stone")));
  await redraw(phone, null, "nobody left");
});

test("events disappear from the program", async () => {
  const { site, phone } = setup();
  await follow(phone, ["ava", "Ava Stone"], ["ben", "Ben Okoro"]);
  await redraw(phone);
  site.dropEvent("Alpha", "event_w11de");
  site.dropEvent("Alpha", "event_m13ara");
  await redraw(phone, null, "two events dropped");
  site.meet("Alpha").events = [];
  await redraw(phone, null, "empty program");
  clean(await phone.app(remove("Ava Stone")));
  await redraw(phone, null, "removal with an empty program");
});

test("no signal: stored copy is used, and changing riders offline is survivable", async () => {
  const { site, phone } = setup();
  await follow(phone, ["ava", "Ava Stone"], ["ben", "Ben Okoro"]);
  await redraw(phone);
  site.down = true;
  const off = await redraw(phone, null, "offline with a stored copy");
  assert.ok(shows(off.medium, "Offline") && shows(off.medium, "Ava Stone"));

  // a rider set never seen online has no stored copy: a message, not a crash
  clean(await phone.app(remove("Ben Okoro")));
  const all = await phone.allWidgets();
  for (const f of FAMILIES) {
    assert.ok(!all[f].errors.some((e) => e.startsWith("crash")), f + ": " + all[f].errors);
    assert.ok(all[f].widget, f);
  }
  // each menu action fails politely (an error dialog, answered with OK) and saves nothing
  for (const action of [["Add rider", { text: "zoe", tap: "Search" }], ["Preview widget"], ["Choose race"]]) {
    const menu = await phone.app([...action, "OK"]);
    assert.ok(!menu.errors.some((e) => !e.startsWith("alert: ")), action[0] + ": " + menu.errors);
    assert.ok(menu.completed, action[0]);
  }
  clean(await phone.app(["Open results in Safari"]), "the race list is remembered offline");
  assert.deepEqual(phone.riders(), ["Ava Stone"]);

  site.down = false;
  const back = await redraw(phone, null, "back online");
  assert.ok(shows(back.medium, "Ava Stone") && !shows(back.medium, "Ben Okoro"));
});

test("a refresh after the first only re-reads what can have changed", async () => {
  const { site, phone } = setup();
  await follow(phone, ["zoe", "Zoe Hartmann"], ["Nova", null]);
  phone.write("config", { meet: "auto", riders: ["Zoe Hartmann", "Nobody Atall"] });
  clean(await phone.widget());
  site.requests.length = 0;
  clean(await phone.widget());
  const events = site.requests.filter((u) => /event_/.test(u));
  assert.ok(events.length < site.meet("Alpha").events.length, "re-read every event: " + events.length);
});

test("the race on now follows the program, even after our riders have finished", async () => {
  const { site, phone } = setup();
  await follow(phone, ["ava", "Ava Stone"]);
  const nowLine = async () => {
    const all = await redraw(phone);
    const i = all.medium.texts.indexOf("NOW");
    assert.equal(i >= 0, all.small.texts.some((t) => t.startsWith("Now Ev ")), "small and medium disagree");
    return i < 0 ? null : all.medium.texts[i + 1];
  };
  assert.equal(await nowLine(), null, "nothing is on before the first result");
  site.finish("Alpha", "event_w11ra");
  assert.equal(await nowLine(), "Ev 2 M13 A Grade Heart Starter");
  site.finish("Alpha", "event_m13ara");
  site.finish("Alpha", "event_w11ra_2");
  assert.equal(await nowLine(), "Ev 4 M13 A Reverse Win and Out");
  // a race run out of order: we are now past it
  site.finish("Alpha", "event_w11de");
  assert.equal(await nowLine(), "Ev 7 M13 Points Race Final");
  for (const id of ["event_m13ara_2", "event_wara", "event_m13pt", "event_w11wr"]) site.finish("Alpha", id);
  assert.equal(await nowLine(), "Ev 9 Open Wheelrace Final"); // Ava has no races left
  site.draw("Alpha", "event_mwrf", ["zoe", "ben"]);
  site.finish("Alpha", "event_mwrf");
  assert.equal(await nowLine(), "Ev 10 Women A Grade Scratch");
  site.finish("Alpha", "event_wasc");
  assert.equal(await nowLine(), null, "program finished");
});

// rows of the large widget's list: [event number, name, tag or undefined]
function upcomingRows(run) {
  const t = run.texts;
  const start = Math.max(t.indexOf("UPCOMING"), t.indexOf("PROGRAM"));
  if (start < 0) return null;
  const rows = [];
  let i = start + 1;
  if (/^\+\d+ more$/.test(t[i])) i++;
  while (/^\d+$/.test(t[i])) {
    const row = [t[i], t[i + 1]];
    i += 2;
    if (!/^\d+$/.test(t[i]) && i < t.length - 1 && /^(NOW|[A-Z][a-z']+)/.test(t[i]) && !t[i].includes(":")) row.push(t[i++]);
    rows.push(row);
  }
  return rows;
}

test("large widget lists the races still to come, with our riders marked", async () => {
  const { site, phone } = setup();
  await follow(phone, ["ava", "Ava Stone"], ["zoe", "Zoe Hartmann"]);
  let large = clean(await phone.widget("large"));
  assert.ok(shows(large, "PROGRAM"), "before racing it is the program from the top");
  assert.deepEqual(upcomingRows(large).slice(0, 2), [["1", "W11 Heart Starter", "Ava"], ["2", "M13 A Grade Heart Starter"]]);

  site.finish("Alpha", "event_w11ra");
  site.finish("Alpha", "event_m13ara");
  large = clean(await phone.widget("large"));
  assert.deepEqual(upcomingRows(large), [
    ["3", "W11 Win and Out", "NOW · Ava"],
    ["4", "M13 A Reverse Win and Out"],
    ["5", "Women A Grade Heart Starter", "Zoe"],
    ["6", "W11 Derby Final", "Ava"],
    ["7", "M13 Points Race Final"],
    ["8", "Memorial W11 Wheelrace Final", "Ava"],
    ["9", "Open Wheelrace Final"],
    ["10", "Women A Grade Scratch", "Zoe"],
  ]);
  for (const f of ["small", "medium"]) assert.ok(!shows(clean(await phone.widget(f)), "UPCOMING"), f + " has no list");

  // a final is drawn with both riders in it; a race run out of order drops out
  site.draw("Alpha", "event_mwrf", ["zoe", "ava", "ben"]);
  site.finish("Alpha", "event_w11de");
  large = clean(await phone.widget("large"));
  assert.deepEqual(upcomingRows(large).map((r) => r[0]), ["7", "8", "9", "10"]);
  assert.deepEqual(upcomingRows(large)[2], ["9", "Open Wheelrace Final", "Ava, Zoe"]);

  for (const e of site.meet("Alpha").events) if (!e.result) site.finish("Alpha", e.id);
  large = clean(await phone.widget("large"));
  assert.equal(upcomingRows(large), null, "nothing listed once the program is finished");
});

test("large widget: the list gives way to riders, and fills the space it has", async () => {
  const { site, phone } = setup();
  const program = site.meet("Alpha").events;
  for (let i = 0; i < 30; i++) program.push({ id: "event_x" + i, no: String(11 + i), name: "M15 A Grade Scratch " + i, laps: "6 Laps", starters: [], result: null, serial: 0 });
  site.finish("Alpha", "event_w11ra");
  const counts = [];
  for (const riders of [["Ava Stone"], ["Ava Stone", "Ben Okoro"], ["Ava Stone", "Ben Okoro", "Zoe Hartmann", "Cleo Marsh", "Dev Patel", "Finn Adams", "Mia O'Connor-Lee"]]) {
    phone.write("config", { meet: "auto", riders });
    const large = clean(await phone.widget("large"));
    const rows = upcomingRows(large);
    counts.push(rows.length);
    assert.equal(rows[0][0], "2");
    assert.ok(large.texts.includes("+" + (39 - rows.length) + " more"), "says how many more are not shown");
  }
  assert.ok(counts[1] > counts[0], "two compact riders leave more room than one in full: " + counts);
  assert.ok(counts[2] >= 3 && counts[2] < counts[1], "many riders still leave a few rows: " + counts);
  assert.ok(counts[1] >= 12, "expected a long list with two riders: " + counts);
});

test("large widget: a stored copy from before the list existed still draws offline", async () => {
  const { site, phone } = setup();
  await follow(phone, ["ava", "Ava Stone"]);
  clean(await phone.widget("large"));
  for (const p of [...phone.files.keys()]) {
    const name = p.replace("/docs/RaceDay/", "").replace(".json", "");
    if (!name.startsWith("model-")) continue;
    const data = phone.read(name);
    delete data.meet.upcoming;
    delete data.meet.upcomingTotal;
    phone.write(name, data);
  }
  site.down = true;
  const large = clean(await phone.widget("large"));
  assert.ok(shows(large, "Ava Stone") && shows(large, "Offline"));
});

// Random walks over every kind of change, redrawing after each step.
test("random sequences of changes", async () => {
  let seed = 20261227;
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
        if (pending.length) site.finish("Alpha", pending[0].id);
        what = "result";
      } else if (roll === 8) {
        const m = site.meets[rnd(2)];
        const e = m.events[rnd(m.events.length)];
        const k = pool[rnd(pool.length)][0];
        if (e) site.scratch(m.short, e.id, k);
        what = "withdraw " + k;
      } else {
        what = "preview";
        clean(await phone.app(["Preview widget"]), log.concat(what).join(" > "));
      }
      log.push(what);
      const fam = FAMILIES[rnd(FAMILIES.length)];
      clean(await phone.widget(fam), log.join(" > ") + " > draw " + fam);
      clean(await phone.widget("medium"), log.join(" > ") + " > draw medium");
    }
  }
});
