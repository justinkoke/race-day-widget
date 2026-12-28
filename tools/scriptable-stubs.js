// Stand-ins for the parts of Scriptable's API that RaceDay.js uses, so the script can
// run under Node (preview tool and tests). They are deliberately strict: a wrong
// argument type throws here, where Scriptable would crash the widget.
const fs = require("fs");
const path = require("path");

const must = (ok, what) => {
  if (!ok) throw new TypeError("Scriptable stub: " + what);
};
const isNum = (n) => typeof n === "number" && Number.isFinite(n);

class Color {
  constructor(hex) {
    must(typeof hex === "string" && /^#[0-9a-f]{3,8}$/i.test(hex), "Color needs a hex string, got " + hex);
    this.hex = hex;
  }
  static white() { return new Color("#ffffff"); }
}
class Size {
  constructor(w, h) {
    must(isNum(w) && isNum(h) && w >= 0 && h >= 0, `Size needs two non-negative numbers, got ${w}, ${h}`);
    this.width = w;
    this.height = h;
  }
}
const font = (weight) => (size) => {
  must(isNum(size) && size > 0, "font size must be a positive number, got " + size);
  return { size, weight };
};
const Font = {
  systemFont: font(400), mediumSystemFont: font(500), semiboldSystemFont: font(600),
  boldSystemFont: font(700), heavySystemFont: font(800),
};
const SFSymbol = {
  named: (name) => {
    must(typeof name === "string" && name, "SFSymbol name");
    return { applyFont() {}, image: "↻" };
  },
};

class Stack {
  constructor() { this.kids = []; this.dir = "row"; this.align = "flex-start"; this.pad = null; }
  addStack() { const s = new Stack(); this.kids.push(s); return s; }
  addText(text) {
    must(typeof text === "string", "addText needs a string, got " + (text === null ? "null" : typeof text));
    const t = { text, centerAlignText() {}, leftAlignText() {}, rightAlignText() {} };
    this.kids.push(t);
    return t;
  }
  addImage(image) {
    must(image != null, "addImage needs an image");
    const t = { text: String(image), image: true };
    this.kids.push(t);
    return t;
  }
  addSpacer(n) {
    must(n === undefined || n === null || (isNum(n) && n >= 0), "addSpacer length, got " + n);
    this.kids.push({ spacer: n == null ? null : n });
  }
  layoutVertically() { this.dir = "column"; }
  layoutHorizontally() { this.dir = "row"; }
  centerAlignContent() { this.align = "center"; }
  topAlignContent() { this.align = "flex-start"; }
  bottomAlignContent() { this.align = "flex-end"; }
  setPadding(t, l, b, r) {
    must([t, l, b, r].every(isNum), "setPadding needs four numbers");
    this.pad = [t, r, b, l];
  }
}
class ListWidget extends Stack {
  constructor() { super(); this.dir = "column"; this.pad = [16, 16, 16, 16]; this.presented = []; }
  async presentSmall() { this.presented.push("small"); }
  async presentMedium() { this.presented.push("medium"); }
  async presentLarge() { this.presented.push("large"); }
}

// an iPhone with a 6.1" screen unless a test says otherwise
const Device = { screenSize: () => new Size(390, 844) };

const drawing = { Color, Size, Font, SFSymbol, ListWidget, Device };

// every string drawn on a widget, in order
function texts(node, out = []) {
  if (node.text !== undefined && !node.image) out.push(node.text);
  (node.kids || []).forEach((k) => texts(k, out));
  return out;
}

const GLOBALS = [
  "module", "Script", "args", "config", "FileManager", "Request", "Alert", "UITable", "UITableRow",
  "Safari", "App", "Device", "Color", "Size", "Font", "SFSymbol", "ListWidget",
];
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

// Runs a widget script (RaceDay.js unless named) once with the given globals. Without env.Script the script only
// exports its functions (resolved value); with it, the script runs as it would on the phone.
async function runScript(env = {}, file = "RaceDay.js") {
  const mod = { exports: {} };
  const all = Object.assign({}, drawing, env, { module: mod });
  await new AsyncFunction(...GLOBALS, fs.readFileSync(path.join(__dirname, "..", file), "utf8"))(...GLOBALS.map((g) => all[g]));
  return mod.exports;
}

module.exports = { drawing, texts, runScript, Stack, ListWidget };
