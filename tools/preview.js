// Dev tool: runs RaceDay.js outside Scriptable and writes an HTML preview.
//   node tools/preview.js "Georgie Turnbull" [race] [--dir snapshotDir] [--out file.html]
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
const out = opt("--out") || "preview.html";
const nowArg = opt("--now");
const now = nowArg ? Date.parse(nowArg) : Date.now();
const [rider = "", meet = "auto"] = argv;

// --- minimal stand-ins for the Scriptable drawing API ---
class Color {
  constructor(hex) { this.hex = hex; }
  static white() { return new Color("#fff"); }
}
class Size { constructor(w, h) { this.width = w; this.height = h; } }
const font = (weight) => (size) => ({ size, weight });
const Font = {
  systemFont: font(400), mediumSystemFont: font(500), semiboldSystemFont: font(600),
  boldSystemFont: font(700), heavySystemFont: font(800),
};
const SFSymbol = { named: () => ({ applyFont() {}, image: "↻" }) };
class Stack {
  constructor() { this.kids = []; this.dir = "row"; this.align = "flex-start"; this.pad = null; }
  addStack() { const s = new Stack(); this.kids.push(s); return s; }
  addText(text) { const t = { text }; this.kids.push(t); return t; }
  addImage(image) { const t = { text: image, image: true }; this.kids.push(t); return t; }
  addSpacer(n) { this.kids.push({ spacer: n == null ? null : n }); }
  layoutVertically() { this.dir = "column"; }
  layoutHorizontally() { this.dir = "row"; }
  centerAlignContent() { this.align = "center"; }
  topAlignContent() { this.align = "flex-start"; }
  bottomAlignContent() { this.align = "flex-end"; }
  setPadding(t, l, b, r) { this.pad = [t, r, b, l]; }
}
class ListWidget extends Stack {
  constructor() { super(); this.dir = "column"; this.pad = [16, 16, 16, 16]; }
}
Object.assign(globalThis, { Color, Size, Font, SFSymbol, ListWidget, Script: undefined });
const ScriptStub = { name: () => "RaceDay" };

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
    if (n.size.height) st += `height:${n.size.height}px;`;
    if (n.align === "center") st += "justify-content:center;";
  }
  if (n.spacing) st += `gap:${n.spacing}px;`;
  if (n.pad) st += `padding:${n.pad.join("px ")}px;`;
  if (n.backgroundColor) st += `background:${n.backgroundColor.hex};`;
  if (n.cornerRadius) st += `border-radius:${n.cornerRadius}px;`;
  const grow = n.kids.some((k) => k.spacer === null) && !(n.size && n.size.width) ? "flex:1 1 auto;align-self:stretch;" : "";
  return `<div style="${st}${grow}">${n.kids.map((k) => html(k, n.dir)).join("")}</div>`;
}

const mem = {};
const read = async (url) => {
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
  const src = fs.readFileSync(path.join(__dirname, "..", "RaceDay.js"), "utf8");
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const mod = { exports: {} };
  await new AsyncFunction("module", src)(mod);
  const { core, buildWidget } = mod.exports;
  globalThis.Script = ScriptStub; // needed only for the refresh link

  const model = await core.loadModel({ meet, rider }, io, now);
  const first = requests;
  requests = 0;
  await core.loadModel({ meet, rider }, io, now + 60000);
  console.log(JSON.stringify(model, null, 1));
  console.log("requests: first run", first, "/ next refresh", requests);
  const sizes = { small: [158, 158], medium: [338, 158], large: [338, 354], accessoryRectangular: [160, 66] };
  const parts = Object.entries(sizes).map(([fam, [w, h]]) => {
    const tree = buildWidget(model, fam);
    return `<div class="w" style="width:${w}px;height:${h}px;background:${(tree.backgroundColor || { hex: "#333" }).hex}">${html(tree).replace('style="', 'style="width:100%;height:100%;')}</div>`;
  });
  fs.writeFileSync(out, `<!doctype html><meta charset="utf-8"><body style="margin:0;padding:24px;background:#27504a;display:flex;flex-wrap:wrap;gap:24px;align-items:flex-start">
<style>.w{border-radius:22px;overflow:hidden}</style>${parts.join("")}</body>`);
  console.log("wrote", out);
})().catch((e) => { console.error(e); process.exit(1); });
