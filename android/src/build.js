// Builds RaceNow.prj.xml (import into Tasker) from the iPhone script's data code + tasker.js
//   node android/src/build.js
const fs = require("fs");
const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "..", "RaceNow.js"), "utf8");
const cut = (a, b) => {
  const i = src.indexOf(a), j = src.indexOf(b, i);
  if (i < 0 || j < 0) throw new Error("marker not found: " + a + " / " + b);
  return src.slice(i, j);
};
const data = cut('const SITE = "https://6-v.org"', "const core = {");
const lib = `// Race Now for Android (Tasker). Based on Race Day by justinkoke:
// https://github.com/justinkoke/race-day-widget
${data}
${fs.readFileSync(path.join(__dirname, "tasker.js"), "utf8")}`;
if (/%[A-Za-z]/.test(lib)) throw new Error("Tasker would replace " + lib.match(/%[A-Za-z]\w*/)[0]);

const run = (call) => `(async function () {
${lib}
  try {
    await ${call};
  } catch (e) {
    flash("Race Now: " + String(e.message || e));
  }
})().then(function () { exit(); }, function () { exit(); });`;

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const S = (i, v) => `\t\t\t<Str sr="arg${i}" ve="3"${v ? ">" + esc(v) + "</Str>" : "/>"}\n`;
const I = (i, v) => `\t\t\t<Int sr="arg${i}" val="${v}"/>\n`;
const BUNDLE = `\t\t\t<Bundle sr="arg0">
\t\t\t\t<Vals sr="val">
\t\t\t\t\t<net.dinglisch.android.tasker.RELEVANT_VARIABLES>&lt;StringArray sr=""/&gt;</net.dinglisch.android.tasker.RELEVANT_VARIABLES>
\t\t\t\t\t<net.dinglisch.android.tasker.RELEVANT_VARIABLES-type>[Ljava.lang.String;</net.dinglisch.android.tasker.RELEVANT_VARIABLES-type>
\t\t\t\t</Vals>
\t\t\t</Bundle>\n`;
const GO_ON = "\t\t\t<se>false</se>\n"; // continue the task if this action fails

// code, name of each argument: from Tasker's own action definitions
const js = (call) => `\t\t\t<code>129</code>\n` + S(0, run(call)) + S(1) + I(2, 0) + I(3, 50);
const widget = (ask) => `\t\t\t<code>461</code>\n${GO_ON}${BUNDLE}` + S(1, "Race Now") + S(2, "Custom") +
  [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => S(i)).join("") + S(13, "%rnlayout") + I(14, 0) + S(15) + I(16, ask);
const pick = (title, items, hideFilter) => `\t\t\t<code>378</code>\n${GO_ON}${BUNDLE}` + I(1, 0) + S(2, title) + S(3, items) +
  [4, 5, 6, 7, 8].map((i) => S(i)).join("") + I(9, 120) + I(10, 0) + I(11, 0) + I(12, hideFilter) + S(13);
const perform = (name) => `\t\t\t<code>130</code>\n` + S(0, name) + I(1, 0) + S(2) + S(3) + S(4) + I(5, 0) + I(6, 0) + S(7) + I(8, 0) + I(9, 0) + I(10, 0);

const T = 1798416000000;
const task = (id, name, actions) => `\t<Task sr="task${id}">
\t\t<cdate>${T}</cdate>\n\t\t<edate>${T}</edate>\n\t\t<id>${id}</id>\n\t\t<nme>${name}</nme>\n\t\t<pri>6</pri>
${actions.map((a, i) => `\t\t<Action sr="act${i}" ve="7">\n${a}\t\t</Action>`).join("\n")}\n\t</Task>\n`;

// an unset Tasker variable is an undeclared name in JavaScript
const v = (name) => `typeof ${name} === "undefined" ? "" : String(${name})`;
const xml = `<TaskerData sr="" dvi="1" tv="6.6.20">
\t<Profile sr="prof903" ve="2">
\t\t<cdate>${T}</cdate>\n\t\t<edate>${T}</edate>\n\t\t<id>903</id>\n\t\t<mid0>902</mid0>\n\t\t<nme>Race Now every 5 min</nme>
\t\t<Time sr="con0">\n\t\t\t<fh>0</fh>\n\t\t\t<fm>0</fm>\n\t\t\t<rep>2</rep>\n\t\t\t<repval>5</repval>\n\t\t\t<th>23</th>\n\t\t\t<tm>59</tm>\n\t\t</Time>
\t</Profile>
\t<Project sr="proj0" ve="2">\n\t\t<cdate>${T}</cdate>\n\t\t<name>Race Now</name>\n\t\t<pids>903</pids>\n\t\t<tids>900,901,902</tids>\n\t</Project>
${task(900, "Race Now", [js("steps.draw(true)"), widget(1)])}${task(901, "Race Now Setup", [
  js("steps.races()"),
  pick("Which race?", "%rnraces", 1),
  js(`steps.riders(${v("ld_selected")})`),
  pick("Which rider?", "%rnriders", 0),
  js(`steps.store(${v("ld_selected")}, ${v("rnrace")}, ${v("rnriders")})`),
  perform("Race Now"),
])}${task(902, "Race Now Timer", [js("steps.draw(false)"), widget(0)])}</TaskerData>
`;
fs.writeFileSync(path.join(__dirname, "..", "RaceNow.prj.xml"), xml);
console.log("RaceNow.prj.xml", xml.length, "bytes");
