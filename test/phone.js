// A pretend iPhone: files that persist between runs, a network (test/site.js), and
// scripted answers for Scriptable's dialogs. Each run executes RaceDay.js from the top,
// exactly as Scriptable does for a widget refresh or a tap.
const { runScript, texts, ListWidget } = require("../tools/scriptable-stubs");

const FAMILIES = ["small", "medium", "large", "extraLarge", "accessoryRectangular", "accessoryInline", "accessoryCircular"];

// script: which widget script the phone runs; its files live in a folder of the same name
function createPhone(site, script = "RaceDay") {
  const files = new Map();
  const dirs = new Set(["/docs"]);

  const fm = {
    documentsDirectory: () => "/docs",
    joinPath: (a, b) => a.replace(/\/$/, "") + "/" + b,
    fileExists: (p) => files.has(p) || dirs.has(p),
    createDirectory: (p) => { dirs.add(p); },
    readString: (p) => {
      if (!files.has(p)) throw new Error("No such file " + p);
      return files.get(p);
    },
    writeString: (p, s) => {
      if (typeof s !== "string") throw new TypeError("writeString needs a string");
      files.set(p, s);
    },
  };

  class Request {
    constructor(url) { this.url = url; }
    async loadString() { return site.get(this.url); }
    async loadJSON() { return JSON.parse(site.get(this.url)); }
  }

  // One run of the script. answers: what the user does at each dialog, in order:
  //   "Title"                    tap the action / table row with that title
  //   { text: "ava", tap: "Search" }   type, then tap
  //   { rider: "Ava Stone" }     pick that row, or type the name if the search found nobody
  //   null                       cancel / dismiss
  // Anything left unanswered is cancelled.
  async function run({ family = null, param = null, query = null, answers = [] } = {}) {
    const out = { widget: null, errors: [], dialogs: [], opened: [], previews: [], closed: false, completed: false };
    const queue = answers.slice();
    const next = (kind, title) => {
      out.dialogs.push(kind + ": " + title);
      return queue.length ? queue.shift() : null;
    };

    class Alert {
      constructor() { this.title = ""; this.message = ""; this.actions = []; this.fields = []; }
      addAction(t) { this.actions.push(String(t)); }
      addDestructiveAction(t) { this.actions.push(String(t)); }
      addCancelAction(t) { this.cancel = String(t); }
      addTextField(placeholder, text) { this.fields.push(text || ""); }
      textFieldValue(i) { return this.fields[i]; }
      async present() {
        if (this.title === "Something went wrong") out.errors.push("alert: " + this.message);
        let a = next("alert", this.title);
        if (a && a.rider) a = { text: a.rider, tap: "Save" }; // not in the start lists: type the name
        if (a && typeof a === "object") {
          if (a.text !== undefined) this.fields[0] = a.text;
          a = a.tap;
        }
        if (a == null || a === this.cancel) return -1;
        const i = typeof a === "number" ? a : this.actions.indexOf(a);
        if (i < 0 || i >= this.actions.length) {
          throw new Error(`Test script: no action "${a}" in "${this.title}" [${this.actions.join(", ")}]`);
        }
        return i;
      }
      presentAlert() { return this.present(); }
      presentSheet() { return this.present(); }
    }
    class UITableRow {
      addText(title, subtitle) { this.title = title; this.subtitle = subtitle; }
    }
    class UITable {
      constructor() { this.rows = []; }
      addRow(r) { this.rows.push(r); }
      async present() {
        let a = next("table", this.rows.length + " rows");
        if (a == null) return;
        if (a.rider) a = a.rider;
        const row = this.rows.find((r) => r.title === a);
        if (!row) throw new Error(`Test script: no row "${a}" in [${this.rows.map((r) => r.title).join(", ")}]`);
        row.onSelect(this.rows.indexOf(row));
      }
    }

    const env = {
      Script: {
        name: () => script,
        setWidget: (w) => {
          if (!(w instanceof ListWidget)) throw new TypeError("setWidget needs a ListWidget");
          out.widget = w;
        },
        complete: () => { out.completed = true; },
      },
      args: { widgetParameter: param, queryParameters: query || {} },
      config: { runsInWidget: !!family, widgetFamily: family },
      FileManager: { local: () => fm, iCloud: () => fm },
      Request, Alert, UITable, UITableRow,
      Safari: { open: (u) => out.opened.push(u) },
      App: { close: () => { out.closed = true; } },
    };
    const real = [ListWidget.prototype.presentSmall, ListWidget.prototype.presentMedium];
    ListWidget.prototype.presentSmall = ListWidget.prototype.presentMedium = async function () { out.previews.push(texts(this)); };
    try {
      await runScript(env, script + ".js");
    } catch (e) {
      out.errors.push("crash: " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e));
    } finally {
      [ListWidget.prototype.presentSmall, ListWidget.prototype.presentMedium] = real;
    }
    if (queue.length) out.errors.push("unused answers: " + JSON.stringify(queue));
    if (family) {
      if (!out.widget) out.errors.push("no widget was set");
      else {
        out.texts = texts(out.widget);
        const bad = out.texts.filter((t) => /undefined|NaN|null|\[object|Could not load/.test(t));
        if (bad.length) out.errors.push("bad text on widget: " + JSON.stringify(bad));
        if (!(out.widget.refreshAfterDate instanceof Date) || isNaN(out.widget.refreshAfterDate)) {
          out.errors.push("refreshAfterDate not set");
        }
      }
    }
    for (const p of out.previews) {
      const bad = p.filter((t) => /undefined|NaN|null|\[object/.test(t));
      if (bad.length) out.errors.push("bad text on preview: " + JSON.stringify(bad));
    }
    return out;
  }

  const phone = {
    files,
    run,
    // the app menu: answers as for run(); "Done" is added for you
    app: (answers = [], query = null) => run({ answers, query }),
    widget: (family = "medium", param = null) => run({ family, param }),
    // every widget size; returns { family: run }
    async allWidgets(param = null) {
      const res = {};
      for (const f of FAMILIES) res[f] = await run({ family: f, param });
      return res;
    },
    path: (name) => "/docs/" + script + "/" + name + ".json",
    read: (name) => (files.has(phone.path(name)) ? JSON.parse(files.get(phone.path(name))) : null),
    write: (name, obj) => {
      dirs.add("/docs/" + script);
      files.set(phone.path(name), typeof obj === "string" ? obj : JSON.stringify(obj));
    },
    riders: () => (phone.read("config") || {}).riders || [],
  };
  return phone;
}

module.exports = { createPhone, FAMILIES };
