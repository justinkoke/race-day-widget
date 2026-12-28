// Dev tool: runs a widget script outside Scriptable and writes an HTML preview.
//   node tools/preview.js "Rider One, Rider Two" [race]
//     --script RaceNow   preview RaceNow.js instead of RaceDay.js
//     --demo N           use the made-up meet from test/site.js with its first N races run
//                        (riders: Ava Stone, Ben Okoro, Cleo Marsh, Dev Patel, Finn Adams, Zoe Hartmann) [--dir snapshotDir] [--out file.html]
// With --dir, URLs are read from files saved under that folder
// (https://6-v.org/archive/a/b/x.json -> <dir>/archive/a/b/x.json, home page -> <dir>/index.html).
const fs = require("fs");
const path = require("path");

const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf(name);
  return i < 0 ? null : argv.splice(i, 2)[1];
};
const dir = opt("--dir");
const script = opt("--script") || "RaceDay";
const demo = opt("--demo");
const out = opt("--out") || "preview.html";
const nowArg = opt("--now");
const now = nowArg ? Date.parse(nowArg) : Date.now();
const [riderArg = "", meet = "auto"] = argv;
const riders = riderArg.split(/\s*,\s*/).filter(Boolean);

const { runScript } = require("./scriptable-stubs");

// like SwiftUI: a stack fills the width when it (or a child stack) holds a flexible spacer
function greedy(n) {
  if (!n.kids || (n.size && n.size.width)) return false;
  if (n.dir === "row" && n.kids.some((k) => k.spacer === null)) return true;
  return n.kids.some(greedy);
}

function html(n, parentDir) {
  if (n.spacer !== undefined) {
    return n.spacer == null ? '<div style="flex:1 1 0"></div>'
      : `<div style="flex:0 0 ${n.spacer}px;${parentDir === "row" ? "width" : "height"}:${n.spacer}px"></div>`;
  }
  if (n.text !== undefined) {
    const c = (n.textColor || n.tintColor || {}).hex || "#fff";
    const f = n.font || { size: 12, weight: 400 };
    return `<div style="color:${c};font:${f.weight} ${f.size}px/1.2 -apple-system,'SF Pro Text',Inter,Helvetica,Arial,sans-serif;white-space:${n.lineLimit ? "nowrap" : "normal"};overflow:hidden;text-overflow:ellipsis;min-width:0">${String(n.text).replace(/</g, "&lt;")}</div>`;
  }
  let st = `display:flex;flex-direction:${n.dir};align-items:${n.align};min-width:0;box-sizing:border-box;`;
  if (n.size) {
    if (n.size.width) st += `width:${n.size.width}px;flex:0 0 auto;`;
    if (n.size.height) st += `height:${n.size.height}px;flex-shrink:0;`;
    if (n.align === "center") st += "justify-content:center;";
  }
  if (n.spacing) st += `gap:${n.spacing}px;`;
  if (n.pad) st += `padding:${n.pad.join("px ")}px;`;
  if (n.backgroundColor) st += `background:${n.backgroundColor.hex};`;
  if (n.cornerRadius) st += `border-radius:${n.cornerRadius}px;`;
  let grow = "";
  if (greedy(n)) grow = parentDir === "row" ? "flex:1 1 0;" : "align-self:stretch;";
  return `<div style="${st}${grow}">${n.kids.map((k) => html(k, n.dir)).join("")}</div>`;
}

const mem = {};
let demoSite = null;
if (demo != null) {
  demoSite = require("../test/site").createSite();
  // a longer afternoon than the tests need, so lists have something to fill
  const extra = [
    ["M13 A Grade Scratch", ["ben", "dev", "finn"]], ["W11 Scratch", ["ava", "cleo", "mia"]], ["Women A Grade Points", ["zoe"]],
    ["M15 A Grade Heart Starter", []], ["M15 B Grade Heart Starter", []], ["W15 Heart Starter", []], ["M17 A Grade Win and Out", []],
    ["W17 Win and Out", []], ["M13 A Grade Derby Final", ["ben", "finn"]], ["W11 Wheelrace Final 2", ["ava", "mia"]],
    ["Men Under 15 Points Race Final", []], ["Women Under 15 Points Race Final", []], ["M17 A Grade Scratch", []],
    ["Women A Grade Keirin Final", ["zoe"]], ["Men A Grade Keirin Final", []], ["Open Elimination", ["zoe", "ben"]],
    ["M15 A Grade Wheelrace Final", []], ["W15 Wheelrace Final", []], ["Men A Grade Scratch", []], ["Club Championship", []],
  ];
  const program = demoSite.meets[0].events;
  extra.forEach(([name, starters], i) => {
    program.push({ id: "event_x" + i, no: String(program.length + 1), name, laps: "6\u2006Laps", starters, result: null, serial: 0 });
  });
  demoSite.meets[0].events.slice(0, parseInt(demo, 10)).forEach((e, i, done) => {
    demoSite.finish("Alpha", e.id);
    e.serial = Math.floor(Date.now() / 1000) - 60 - (done.length - 1 - i) * 240; // one every 4 min, the last a minute ago
  });
}
const read = async (url) => {
  if (demoSite) return demoSite.get(url);
  if (dir) {
    const p = new URL(url).pathname;
    return fs.readFileSync(path.join(dir, p.endsWith("/") ? p + "index.html" : p), "utf8");
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + " " + r.status);
  return r.text();
};
let requests = 0;
const io = {
  text: (u) => (requests++, read(u)),
  json: async (u) => (requests++, JSON.parse(await read(u))),
  load: async (k) => (mem[k] ? JSON.parse(mem[k]) : null),
  save: async (k, v) => { mem[k] = JSON.stringify(v); },
};

(async () => {
  const { core, buildWidget } = await runScript({}, script + ".js");
  const loadAll = core.loadAll || core.loadModel; // RaceNow.js / RaceDay.js
  const model = await loadAll({ meet, riders }, io, now);
  const first = requests;
  requests = 0;
  await loadAll({ meet, riders }, io, now + 1000);
  if (process.env.DUMP) console.log(JSON.stringify(model, null, 1));
  console.log("requests: first run", first, "/ next refresh", requests);
  const sizes = { medium: [338, 158], small: [158, 158], large: [338, 354], accessoryRectangular: [160, 66] };
  const parts = Object.entries(sizes).map(([fam, [w, h]]) => {
    const tree = buildWidget(model, fam);
    return `<div class="w" style="width:${w}px;height:${h}px;background:${(tree.backgroundColor || { hex: "#333" }).hex}">${html(tree).replace('style="', 'style="width:100%;height:100%;')}</div>`;
  });
  fs.writeFileSync(out, `<!doctype html><meta charset="utf-8"><body style="margin:0;padding:24px;background:#27504a;display:flex;flex-wrap:wrap;gap:24px;align-items:flex-start">
<style>.w{border-radius:22px;overflow:hidden}</style>${parts.join("")}</body>`);
  console.log("wrote", out);
})().catch((e) => { console.error(e); process.exit(1); });
