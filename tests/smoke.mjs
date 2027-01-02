// SPDX-License-Identifier: GPL-3.0-or-later
// Smoke test for sidebars/agents.js. Run from the repo root: node tests/smoke.mjs
//
// It loads the REAL cmux sidebar runtime (SidebarRuntime.js from the app bundle) inside a Node vm context and
// provides the four host bridge functions the runtime expects (__host_applyOps, __host_action, __host_log,
// __host_clipboardWrite). The runtime is plain JavaScript, so no JavaScriptCore host and no stub are needed.
// Fake data goes in through the runtime's own __setData entry point, the panel file is loaded, and the scene ops
// the runtime emits are applied to a small tree. Every function-valued text/colour prop is evaluated by the
// runtime itself, so the panel's parsing code runs for real. The text of the tree is then checked.
//
// Without the runtime (a machine without cmux) the test prints "SKIP: cmux runtime not found" and exits 0.
// Env: CMUX_SIDEBAR_RUNTIME = path of SidebarRuntime.js, CMUX_SIDEBAR_PANEL = panel file to test instead of
// sidebars/agents.js (used to check that a broken panel fails the test).
// Not covered: pixel layout, fonts and colours as drawn, the Swift host, real cmux data.

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const panelPath = process.env.CMUX_SIDEBAR_PANEL || path.join(root, "sidebars", "agents.js");

function findRuntime() {
  if (process.env.CMUX_SIDEBAR_RUNTIME) return process.env.CMUX_SIDEBAR_RUNTIME;
  const res = "/Applications/cmux.app/Contents/Resources";
  if (!fs.existsSync(res)) return null;
  for (const name of fs.readdirSync(res)) {
    const p = path.join(res, name, "Contents", "Resources", "SidebarRuntime.js");
    if (fs.existsSync(p)) return p;
  }
  return null;
}

const runtimePath = findRuntime();
if (!runtimePath || !fs.existsSync(runtimePath)) {
  console.log("SKIP: cmux runtime not found");
  process.exit(0);
}

// ---------------------------------------------------------------- fake data (invented names only)
const EPOCH = 1800000000;
const HOME = ["", "Users", "demo"].join("/"); // built from parts: the panel only accepts a home folder of this form
const T = (n) => "AAAAAAAA-0000-0000-0000-00000000000" + n; // tab ids: 36 characters, as cmux reports them
const apiDescription = [
  "api",
  "lead-1: opus · acct work · ctx 83% · $1.20 · waits permission · next you push the branch · comp 12 · ahead 2 · dup"
    + " · prompt fix the login test · screen asks",
  "worker-2: sonnet · cold 5m · next the lead merges · sub 2/7: Review diff; Lint",
  "old-5: sonnet · ctx 12% · tok 420000 · title Release notes",
  "@home: " + HOME,
  "@primary: personal",
  "@view: t=1799999990,c=all,a=0,s=1,e=1,l=0,f=0",
  "@limits: claude,5h,42,14:10,1799999400;codex,week,4,Sat 09:39,1799999300;grok,,,,0",
  "@queue: 2 ready",
  "@unpushed: api 2",
  "@train: merged #12; refused none; skipped none; deferred none",
].join(" | ");
const webDescription = ["web", "scout-4: sonnet · acct personal · ctx 45% · tok 1234567 · $0.30", "@accts: " + T(4) + "=work",
  // A Codex tab has no session fields: the watcher gives its screen state and context figure by tab id.
  T(4) + ": screen idle · ctx 37% · tok 95000",
  "@train: refused none; skipped none", "@week: 47%"].join(" | ");

const agent = (id, panelId, status, kind, extra = {}) => ({
  id, panelId, surfaceId: "S-" + id, status, kind, name: kind, title: "first prompt of " + id,
  directory: "/work/" + id, sinceEpoch: EPOCH - 300, lastActivityAt: EPOCH - 10, children: [], ...extra,
});
const tab = (n, title, extra = {}) => ({ id: T(n), surfaceId: "SF-" + n, title, focused: false, hasUnread: false, branch: "", dirty: false, ports: [], ...extra });
const workspaces = [
  {
    id: "ws-api", title: "ignored", directory: "/work/api", description: apiDescription, color: "#123456", selected: true, unread: 1,
    tabs: [
      tab(1, "[lead-1] fix the login test", { focused: true, branch: "lane/fix", dirty: true, latestPrompt: "fix the login test" }),
      tab(2, "[worker-2] tidy", { hasUnread: true }),
      tab(5, "[old-5] Claude Code", { latestPrompt: "close the release notes" }),  // no title of its own
    ],
    agents: [
      agent("a1", T(1), "needs_input", "claude"),
      agent("a2", T(2), "idle", "claude", { lastActivityAt: EPOCH - 7200 }),
      agent("a5", T(5), "ended", "claude", { lastActivityAt: EPOCH - 60 }),
      agent("a5help", T(5), "ended", "claude", { lastActivityAt: EPOCH - 120 }),  // a helper run that ended in the same tab
      agent("a1old", T(1), "ended", "claude", { lastActivityAt: EPOCH - 600 }),  // two earlier runs in the tab of lead-1
      agent("a1older", T(1), "ended", "claude", { lastActivityAt: EPOCH - 900 }),
    ],
    prs: [{ branch: "lane/fix", number: 12, status: "open" }],
  },
  {
    id: "ws-web", title: "ignored", directory: "/work/web", description: webDescription, color: "#654321", selected: false, unread: 0,
    tabs: [tab(3, "[scout-4] search", { hasUnread: true }), tab(4, "[helper-6] notes"),
      tab(7, "[solo-7] bare", { latestPrompt: "<task-notification> <task-id>x1</task-id>" })],
    agents: [
      agent("a3", T(3), "working", "claude", { children: [{ id: "c1", label: "Explore repo", running: true, startedEpoch: EPOCH - 30 }] }),
      agent("a4", T(4), "idle", "codex"),
      agent("a7", T(7), "working", "opencode"),  // no session data: its only pill would be the tool name
    ],
    prs: [],
  },
  // A workspace with no session: the panel shows it as a thin line, not a band.
  { id: "ws-docs", title: "ignored", directory: "/work/docs", description: "docs", color: "#336699", selected: false, unread: 0, tabs: [], agents: [], prs: [] },
];

// ---------------------------------------------------------------- host bridge and scene tree
const nodes = new Map();
let rootId = null;
const actions = [];
const logs = [];
const clipboard = [];
const node = (id) => nodes.get(id);

function applyOps(json) {
  for (const op of JSON.parse(json)) {
    if (op.op === "create") nodes.set(op.id, { id: op.id, type: op.type, props: {}, children: [] });
    else if (op.op === "update") node(op.id).props[op.key] = op.value;
    else if (op.op === "children") node(op.id).children = op.children;
    else if (op.op === "append") node(op.id).children.push(op.child);
    else if (op.op === "remove") nodes.delete(op.id);
    else if (op.op === "root") rootId = op.id;
  }
}

const sandbox = {
  __host_applyOps: applyOps,
  __host_action: (json) => {
    const a = JSON.parse(json);
    if (a.kind === "log") logs.push(a.message);
    else actions.push(a);
  },
  __host_log: () => {},
  __host_clipboardWrite: (text) => { clipboard.push(text); return true; },
};
sandbox.globalThis = sandbox;
const ctx = vm.createContext(sandbox);

function reachable() {
  const out = [];
  const seen = new Set();
  const walk = (id) => {
    const n = node(id);
    if (!n || seen.has(id)) return;
    seen.add(id);
    out.push(n);
    n.children.forEach(walk);
  };
  if (rootId) walk(rootId);
  return out;
}
const textOf = () => reachable().map((n) => (typeof n.props.text === "string" ? n.props.text : "")).filter(Boolean).join("\n");
const parentOf = (id) => reachable().find((n) => n.children.includes(id));
const tapTarget = (n) => { for (let c = n; c; c = parentOf(c.id)) if (c.props.tappable) return c; return null; };
const tap = (n) => ctx.__dispatch(n.id, "tap", null);
const withText = (pred) => reachable().filter((n) => typeof n.props.text === "string" && pred(n.props.text));
const cmuxCalls = () => actions.filter((a) => a.kind === "cmux");
// The hover texts: a "+N" pill names the pills that its row has no room for.
const helpText = () => reachable().map((n) => (typeof n.props.help === "string" ? n.props.help : "")).filter(Boolean).join("\n");
const META = "#B4B4BA";
const ORANGE = "#FF9F0A";
const subtree = (n) => { const out = []; const walk = (id) => { const x = node(id); if (!x) return; out.push(x); x.children.forEach(walk); }; if (n) walk(n.id); return out; };
// The card of a session row (the first one, for a name that an earlier run shows too) and the texts in it.
const cardOf = (name) => withText((t) => t === "[" + name + "]").map(tapTarget).find((n) => n && n.props.cornerRadius === 10);
const rowText = (name) => subtree(cardOf(name)).map((n) => n.props.text).filter((t) => typeof t === "string");
// The lines of a row: title, then pills with model, context and cost. A NEEDS YOU card has the need line between them.
const linesOf = (row) => node(row.children[1]).children.map(node);

// ---------------------------------------------------------------- tiny harness
let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log("PASS " + name);
  } catch (e) {
    failed += 1;
    console.log("FAIL " + name + "\n     " + String(e && e.message ? e.message : e).split("\n").join("\n     "));
  }
}
function must(cond, msg) { if (!cond) throw new Error(msg); }
function mustContain(text, part) { must(text.includes(part), "text does not contain " + JSON.stringify(part)); }

// ---------------------------------------------------------------- load and render
let loaded = false;
check("runtime and panel load without throwing", () => {
  vm.runInContext(fs.readFileSync(runtimePath, "utf8"), ctx, { filename: "SidebarRuntime.js" });
  // Order as in the host: the program runs once on empty data, then the data keys arrive and the effects re-run.
  // (Data set BEFORE the load makes the panel read "accountMarks" before its const line runs; the host never does that.)
  vm.runInContext(fs.readFileSync(panelPath, "utf8"), ctx, { filename: path.basename(panelPath) });
  must(rootId !== null, "sidebar() did not set a root view");
  ctx.__setData("clock", JSON.stringify({ epoch: EPOCH }));
  ctx.__setData("selectedId", JSON.stringify("ws-api"));
  ctx.__setData("workspaces", JSON.stringify(workspaces));
  loaded = true;
});

if (!loaded) {
  console.log("\nFAILED: the panel did not load, later checks skipped");
  process.exit(1);
}

const rendered = textOf();
check("plain render makes no cmux call and opens no URL", () => {
  must(cmuxCalls().length === 0, "cmux calls during render: " + JSON.stringify(cmuxCalls()));
  must(!actions.some((a) => a.kind === "openURL"), "openURL called during render");
  must(clipboard.length === 0, "clipboard written during render");
});
check("render shows every session name", () => {
  for (const name of ["lead-1", "worker-2", "scout-4", "helper-6", "old-5"]) mustContain(rendered, name);
});
check("render shows workspace groups and the needs-you block", () => {
  mustContain(rendered, "NEEDS YOU");
  mustContain(rendered, "api");
  mustContain(rendered, "web");
});
check("render shows all four states", () => {
  // Settled rows are one line with a dot only, so idle and ended show in the summary line of the panel head.
  mustContain(rendered, "asked");  // a session that needs input reads "asked" on its second line
  // A row that finished unseen is one line like the others: its purple fill and its unread mark say it.
  must(reachable().some((n) => n.props.cornerRadius === 10 && n.props.background === "#BF5AF217"), "no purple fill on the row that finished unseen");
  // A plain working row shows no state word: its blue dot says it.
  must(!rendered.includes("Working"), "a plain working row shows a state word");
  must(reachable().some((n) => n.props.fill === "#4DA3FF"), "no blue dot for the working session");
  // The panel head counts each state in words: one needs you, one working, two idle; one ended while Ended is on.
  for (const t of ["1 need you", "2 working", "2 idle", "2 ended"]) {
    must(withText((x) => x === t).length === 1, "no head count " + JSON.stringify(t));
  }
  must(withText((x) => x === "1 need you")[0].props.color === ORANGE, "the need-you count is not orange");
  must(!rendered.includes("● "), "a head count still uses a dot glyph");
});
check("render shows the unread mark of the working session, and not on the finished-not-seen row", () => {
  const marks = withText((t) => t === "new");
  must(marks.length === 1, "expected one \"new\" mark (scout-4), got " + marks.length);
});
check("render shows the work marks: ahead count and duplicate", () => {
  mustContain(helpText(), "↑2");  // lead-1 has more pills than its second line holds
  mustContain(helpText(), "dup");  // lead-1 has more pills than its second line holds
});
check("a row shows 2 pills by priority, then a +N pill that names the rest; a long pill is cut", () => {
  // The pills are cut to 10 characters, so a row needs little width for them.
  // The lane folder is not an exception, so it has no pill: it is in the detail lines.
  const more = withText((t) => t === "+4");
  // lead-1 waits, so it is a card outside its workspace: the first pill names the workspace.
  must(more.length === 1, "expected one \"+4\" pill, on the card of lead-1, got " + more.length);
  must(more[0].props.help === "↑2 · dup · ⟳12 · work", "help of +4 is " + JSON.stringify(more[0].props.help));
  const shown = subtree(cardOf("lead-1")).filter((n) => n.props.cornerRadius === 4 && n.props.text).map((n) => n.props.text);
  must(JSON.stringify(shown) === JSON.stringify(["api", "83%", "+4"]), "the card pills are " + JSON.stringify(shown));
  const pills = reachable().filter((n) => n.props.cornerRadius === 4 && typeof n.props.text === "string");
  must(pills.length > 0 && pills.every((n) => n.props.text.length <= 10), "a pill is longer than 10 characters: " + pills.map((n) => n.props.text).filter((t) => t.length > 10).join(", "));
});
check("a narrow sidebar: pills, toggles and head counts can shrink, so the panel is not cut at its edges", () => {
  // cmux cuts a panel that is wider than the sidebar at both edges. A text with a fixed size cannot shrink, so
  // the parts that are not in a fixed cell must not have one.
  const pills = reachable().filter((n) => n.props.cornerRadius === 4 && typeof n.props.text === "string");
  must(pills.some((n) => n.props.text) && pills.every((n) => n.props.fixedSize !== true), "a pill has a fixed size");
  const toggles = withText((t) => ["views ↗"].includes(t));
  must(toggles.length === 1 && toggles.every((n) => n.props.fixedSize !== true), "a toggle of the control row has a fixed size");
  const counts = withText((t) => /^\d+ (need you|working|idle)$/.test(t));
  must(counts.length > 0 && counts.every((n) => n.props.fixedSize !== true), "a count of the panel head has a fixed size");
});
check("an earlier ended run in a tab does not take the data or the focus of the live session of that tab", () => {
  // Tab 1 hosts lead-1 (live, focused, $1.20, 83%) and an ended run. Only the live one may show that data.
  // Two earlier runs ended in that tab: they share one row, which gives their count.
  must(withText((t) => t === "2 earlier runs in this tab").length === 1, "the earlier runs of a tab do not share one row with their count");
  must(withText((t) => t === "$1.20").length === 1, "the cost of lead-1 shows on its earlier run too");
  must(withText((t) => t === "83%").length === 1, "the context pill of lead-1 shows on its earlier run too");
  must(withText((t) => t === "asked").length === 1, "the ask of lead-1 shows on its earlier run too");
});
check("a waiting session has one place, the top block, and its workspace band says how many stand above", () => {
  // The second row with this name is the earlier run in the same tab; the Ended toggle is on.
  must(withText((t) => t === "[lead-1]").length === 2, "lead-1 does not show once, plus its earlier run");
  must(withText((t) => t === "4 · 1 above").length === 1, "the api band does not say that one of its 4 sessions stands above");
  const tag = withText((t) => t === "asked");
  must(tag.length === 1 && tag[0].props.color === ORANGE && tag[0].props.font === 11, "no orange \"asked\" on the card");
  must(reachable().some((n) => n.props.borderColor === "#FF9F0A73"), "no orange border on the waiting card");
});
// A session in NEEDS YOU is a card: a line between the two others says why it waits and where to answer, and the time
// column says for how long, so both are seen without the details.
check("a NEEDS YOU card shows the wait and the step; from 10 minutes it says no auto-approve", () => {
  const line = () => withText((t) => t.includes(" in its tab"));
  const why = "permission · allow or deny in its tab";
  const waited = (t) => subtree(cardOf("lead-1")).filter((n) => n.props.text === t && n.props.color === ORANGE).length === 1;
  must(line().length === 1 && line()[0].props.text === why, "no card line: " + line().map((n) => n.props.text).join(" | "));
  must(line()[0].props.color === "#D1D1D6" && line()[0].props.help === why && line()[0].props.lineLimit === 2, "the card line is orange too soon, has one line or has no full text on hover");
  must(waited("5m"), "the time column of the card does not say 5m in orange");
  must(!textOf().includes("no auto-approve"), "the cue shows before 10 minutes");
  ctx.__setData("clock", JSON.stringify({ epoch: EPOCH + 300 }));
  must(line().length === 1 && line()[0].props.text === why + " · no auto-approve" && line()[0].props.color === ORANGE && waited("10m"), "no orange cue at 10 minutes");
  ctx.__setData("clock", JSON.stringify({ epoch: EPOCH }));
  // The NEEDS YOU section of the view by state shows the same card.
  tap(withText((t) => t === "By state")[0]);
  must(line().length === 1, "no card line in the NEEDS YOU section by state");
  tap(withText((t) => t === "Sessions")[0]);
});
check("the title splits into the name and a dim rest", () => {
  const name = withText((t) => t === "[lead-1]")[0];
  must(name.props.font === 11.5 && name.props.weight === "semibold", "name is not 11.5 semibold");
  const rest = withText((t) => t === "fix the login test");
  must(rest.length > 0 && rest.every((n) => n.props.font === 11.5 && n.props.color === META), "rest is not an 11.5 pt META title part");
});
check("times are short: no \"ago\", minutes without seconds", () => {
  must(withText((t) => t === "5m").length > 0, "no \"5m\" elapsed time");
  must(!rendered.split("\n").some((l) => / ago$/.test(l)), "a time still ends in \"ago\"");
});
check("workspace bands take the workspace colour; the selected one is stronger", () => {
  // The data colours are dark, so the panel lightens them to show on a dark background: #123456 -> #667c92.
  must(reachable().some((n) => n.props.background === "#667c923D"), "no selected band tint for api");
  must(reachable().some((n) => n.props.background === "#8d735a29"), "no band tint for web");
  must(reachable().some((n) => n.props.hoverBackground === "#667c9247"), "no hover tint for api");
  // The band name takes the workspace colour, and a bright colour stays as it is.
  must(withText((t) => t === "api").some((n) => n.props.color === "#9fadba" && n.props.weight === "bold"), "the api band name is not in its colour");
  // The count stands first and the cost last, so "4 team Opus" cannot read as a model "Opus 4".
  const count = "4 · 1 above";
  const costNode = withText((t) => t === "$1")[0];
  const bandTexts = costNode ? parentOf(costNode.id).children.map(node).filter((m) => m && m.props.text).map((m) => m.props.text) : [];
  must(bandTexts.indexOf(count) >= 0 && bandTexts.indexOf(count) < bandTexts.indexOf("$1"), "the api band does not show its count 4 before its cost $1: " + bandTexts.join(" | "));
  must(reachable().some((n) => n.props.size === 6 && n.props.fill === "#BF5AF2"), "no unread dot on the api band");
  must(!reachable().some((n) => n.props.size === 5), "session dots show on an open band");
  must(reachable().some((n) => n.props.fill === "#7f7f7f40" && n.props.height === 1), "no hairline on the NEEDS YOU section");
});
check("an empty workspace is a flat line in its own colour with a hover-only +", () => {
  const name = withText((t) => t === "docs");
  must(name.length === 1 && name[0].props.font === 11 && name[0].props.color === "#94afca", "docs line is not 11 pt in its colour");
  must(!reachable().some((n) => /^#5580aa/.test(String(n.props.background ?? ""))), "the empty workspace has a fill");
  // A settled row is flat: only a focused, asking or unseen row has a fill, so the list is not a stack of boxes.
  const fills = reachable().filter((n) => n.props.cornerRadius === 10).map((n) => n.props.background);
  must(fills.includes("clear") && !fills.includes("#FFFFFF0F"), "a settled row has a card fill: " + JSON.stringify(fills));
  // The focused row and a row under the pointer must not look alike: focus is a fill plus an outline, hover a faint fill.
  const rows = reachable().filter((n) => n.props.cornerRadius === 10);
  // The focused row of this data also asks, so its outline is the orange one; a focused row never has a clear outline.
  const focusedRows = rows.filter((n) => n.props.background === "#FFFFFF24");
  must(focusedRows.length >= 1 && focusedRows.every((n) => n.props.borderColor !== "clear"), "the focused row has no fill with an outline");
  must(rows.every((n) => n.props.hoverBackground === "#FFFFFF0D"), "the hover fill of a row is not the faint one");
  must(rows.some((n) => n.props.background === "clear" && n.props.borderColor === "clear"), "a settled row has an outline");
  must(withText((t) => t === "+").filter((n) => n.props.showOnHover === true).length === 1, "no hover-only + on the docs line");
});
check("the rows of a workspace sit inside its band; the top block and the view by state do not", () => {
  const margins = reachable().map((n) => n.props.marginLeading).filter((m) => m !== undefined && m !== null);
  must(margins.includes(12), "no row is indented under its band");
  must(margins.includes(0), "the top copy of the waiting row is indented");
});
check("a tool has no pill of its own: a session with no known model names its tool in the model column", () => {
  must(withText((t) => t === "[solo-7]").length === 1, "the solo-7 row is missing");
  const tool = withText((t) => t === "opencode");
  must(tool.length === 1 && !tool[0].props.background && tool[0].props.weight === "medium", "solo-7 does not name its tool in the model column");
  must(!reachable().some((n) => n.props.text === "claude" && n.props.background), "a plain tool pill shows");
  must(!rendered.includes("<task-notification"), "a system notice shows as a request");
});
check("a tab with no title of its own shows the title of its session; the request, model, context and cost are on the second line", () => {
  // old-5: the tab title is only the tool name. Its description carries "title Release notes".
  must(withText((t) => t === "Release notes").some((n) => n.props.font === 11.5 && n.props.color === META && n.props.layoutPriority === 2), "old-5 does not show its session title beside the name");
  must(withText((t) => t === "close the release notes").some((n) => n.props.font === 11 && n.props.color === META), "old-5 does not show its last request on the second line");
  // The end of the second line is three columns of fixed width, so the values line up down the list.
  must(withText((t) => t === "sonnet").some((n) => n.props.font === 10 && n.props.weight === "medium" && n.props.color === "#BDB2E8"), "old-5 has no lavender model column");
  must(withText((t) => t === "12%").some((n) => n.props.font === 10 && n.props.color === "#A9C0D4"), "old-5 has no slate context column");
  must(withText((t) => t === "$1.20").some((n) => n.props.font === 10 && n.props.color === "#D8BE8C"), "lead-1 has no sand cost column");
  // worker-2 does not work, is unread and has a next step: "next" stands after its state words, not before them.
  must(withText((t) => /not seen · next the lead merges$/.test(t)).length >= 1, "worker-2 does not read \"… not seen · next the lead merges\"");
  must(withText((t) => t.endsWith("the lead merges")).length >= 1, "worker-2 does not show its next step");
  const widths = (w) => reachable().filter((n) => n.props.width === w).length;
  must(widths(27) >= 6 && widths(27) === widths(49) && widths(29) === 0, "the two number columns are not on every row, or the token column is back");
  must(withText((t) => t === "week").length === 0, "the strip still has a line labelled week");
});
check("a row shows no token count: it is in the detail lines, so the next step has the width", () => {
  // The token column took 34 pt of the second line; context share and cost stay on the row.
  const figures = withText((t) => /^\d+(\.\d)?[KM]$/.test(t)).map((n) => n.props.text);
  must(figures.length === 0, "a token figure shows on a row: " + JSON.stringify(figures));
  must(withText((t) => t === "12%").length >= 1 && withText((t) => t === "37%").length >= 1, "a context share left the rows");
});
check("the two parts of a title sit directly in the row and rank above the gap", () => {
  const name = withText((t) => t === "[lead-1]")[0];
  must(name && name.props.layoutPriority === 3, "the name has no priority over the gap");
});
check("render shows the waiting reason and the context share", () => {
  mustContain(rendered, "permission · allow or deny in its tab");
  mustContain(rendered, "83%");
});
check("every session row has the same two lines, whatever its state; a card has one more, between them", () => {
  // A row must not change its height when its state changes, or the list jumps under the pointer.
  const rows = reachable().filter((n) => n.props.cornerRadius === 10 && n.props.borderWidth === 1);
  must(rows.length >= 6 && rows.every((n) => {
    // The left column is 13 pt wide: the group line (42 pt at least) with the status dot on it. Then the text.
    const [gutter, text] = n.children.map(node);
    const line = node(gutter.children[0]);
    return gutter.props.width === 13 && line.props.minHeight === 42 && line.props.opacity === 0.35 && text.props.paddingVertical === 4;
  }), "a session row has another form");
  const seconds = rows.map((n) => linesOf(n).at(-1)).filter((n) => n.props.minHeight === 16 && !n.props.paddingLeading);
  must(seconds.length === rows.length, "second lines: " + seconds.length + " for " + rows.length + " rows");
  const cards = rows.filter((n) => linesOf(n).length === 3);
  must(cards.length === 1 && cards[0].id === cardOf("lead-1").id && rows.every((n) => linesOf(n).length <= 3), "a row other than the one card has a third line");
});
check("render shows the cold-cache mark of the idle session", () => mustContain(rendered, "❄5m"));
check("render shows the account of a session and of a tab named in @accts", () => {
  mustContain(helpText(), "⟳12 · work");  // lead-1: the account pill is behind its "+N" pill
  must(withText((t) => t === "personal").some((n) => n.props.cornerRadius === 4), "no account pill \"personal\" on a row");
  // helper-6 is a one-line row with no tool pill: its @accts account shows in the account chip count.
  // A chip holds its label and its count as two texts.
  const work = withText((t) => t === "work").find((n) => parentOf(n.id)?.children.map(node).some((c) => c?.props.text === "2"));
  must(work, "no account chip \"work\" with the count 2");
});
check("render shows the project strip lines", () => {
  mustContain(rendered, "2 ready");
  mustContain(rendered, "api 2");
});
check("strip lines: one 11 pt line with the full text on hover; a train line that only merged needs no action and is left out", () => {
  const queue = withText((t) => t === "2 ready");
  must(queue.length === 1, "the queue line is not \"2 ready\"");
  must(queue[0].props.font === 11 && queue[0].props.lineLimit === 1 && queue[0].props.truncation === "tail", "the strip value is not 11 pt on one line");
  must(queue[0].props.help === "2 ready", "the strip value has no hover text");
  must(withText((t) => t === "merged #12" || t === "refused none; skipped none" || t === "train").length === 0, "a train line with nothing to act on is still on the strip");
  const label = withText((t) => t === "run")[0];
  must(label.props.font === 10 && label.props.color === META, "the strip label is not 10 pt META");
  // The whole panel uses the monospaced font, as the terminal beside it.
  const plain = reachable().filter((n) => typeof n.props.text === "string" && n.props.font >= 10 && n.props.monospaced !== true);
  must(plain.length === 0, "a text is not monospaced: " + plain.slice(0, 3).map((n) => n.props.text).join(", "));
  // A label sits in a 56 pt cell at the leading side: the text takes its own width, a gap fills the rest.
  must(label.props.fixedSize === true && reachable().some((n) => n.props.width === 56), "the strip label has no 56 pt cell");
});
check("the strip has no limit lines: the Limits view lists them, and the head names a limit of 80% or more", () => {
  // The data: claude 5h 42%, codex week 4%. Both are below 80%, so neither shows outside the Limits view.
  must(withText((t) => t === "42%" || t === "4%" || /^claude \d/.test(t)).length === 0, "a limit below 80% shows on the strip or in the head");
  must(!reachable().some((n) => n.type === "capsule" && n.props.width === 44 && n.props.height === 4), "the 44 pt strip bar is still there");
});
check("the panel head, control row, chips and search field have their new form", () => {
  must(!rendered.includes("showing:"), "the showing line is still there");
  // Sessions | By state | Limits is one segmented group; Sessions is selected.
  const all = withText((t) => t === "Sessions")[0];
  must(all.props.background === "#FFFFFF2E" && all.props.color === "primary", "the selected segment is not primary on #FFFFFF2E");
  const here = withText((t) => t === "By state")[0];
  // The controls share one height, and "Here" is a chip of the filter row with no count: off means all workspaces.
  must(all.props.minHeight === 24 && parentOf(withText((t) => t === "Here")[0].id).props.minHeight === 24, "a segment or a chip is not 24 tall");
  must(parentOf(withText((t) => t === "Here")[0].id).children.length === 1, "the Here chip has a count");
  must(withText((t) => t === "attention first" || t === "account").length === 0, "a removed control is still there");
  // An unselected segment is dim text with no fill at all, also on hover: one fill means one selection.
  must(here.props.color === META && !here.props.hoverBackground, "an unselected segment has a fill or is not dim");
  const group = parentOf(all.id);
  // Only the selected segment has a fill: no box around the three, and no fill on the other two.
  must(!group.props.background && here.props.background === "clear" && all.props.background === "#FFFFFF2E", "a fill shows on more than the selected segment");
  const hive = withText((t) => t === "views ↗")[0];
  must(hive.props.color === "#5AA9FF" && hive.props.minHeight === 24 && hive.props.hoverBackground === "#FFFFFF14", "views ↗ is not a blue link at least 24 tall");
  // The needs and working chips left the row: the head counts filter them.
  must(withText((t) => t === "!" || t === "▶").length === 0, "the needs or working chip is still in the chip row");
  const done = withText((t) => t === "✓")[0];
  const c = parentOf(done.id);
  must(c.props.paddingHorizontal === 9 && c.props.cornerRadius === 12 && c.props.background === "#FFFFFF0F" && c.props.hoverBackground === "#FFFFFF1A", "the ✓ chip is not a capsule chip");
  must(c.props.help === "finished, not seen", "the ✓ chip does not name its filter on hover");
  must(c.children.map(node).some((n) => n.props.text === "1" && n.props.monospaced === true && n.props.color === META), "the ✓ chip has no META count");
  // The saved view has ended rows on, so the Reset chip shows.
  must(withText((t) => t === "✕ Reset").some((n) => n.props.color === ORANGE), "no orange Reset chip while ended rows are on");
  const glass = reachable().find((n) => n.type === "image" && n.props.systemName === "magnifyingglass");
  must(glass, "no magnifying glass in front of the search field");
  const field = parentOf(glass.id);
  must(field.children.map(node).some((n) => n.type === "textfield") && field.props.background === "#FFFFFF0F" && field.props.cornerRadius === 8, "the search field has no rounded background");
});
check("fields the panel may not know yet (prompt, screen) do not throw", () => {
  // The description above carries "prompt ..." and "screen ..." fields. Loading already ran them; this is a
  // second pass with a data update, which re-runs every computed value.
  ctx.__setData("clock", JSON.stringify({ epoch: EPOCH + 5 }));
  textOf();
});

// ---------------------------------------------------------------- clicks (after the no-call check above)
check("a click on a session row focuses its tab", () => {
  const title = withText((t) => t === "[lead-1]")[0];
  must(title, "row title of lead-1 not found");
  const row = tapTarget(title);
  must(row, "no tappable ancestor for the lead-1 row");
  const before = cmuxCalls().length;
  tap(row);
  const calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "surface.focus", "expected one surface.focus, got " + JSON.stringify(calls));
  must(calls[0].params.workspace_id === "ws-api", "wrong workspace in " + JSON.stringify(calls[0]));
});
check("a click on an empty workspace line selects it", () => {
  const line = tapTarget(withText((t) => t === "docs")[0]);
  must(line, "no tappable ancestor for the docs line");
  const before = cmuxCalls().length;
  tap(line);
  const calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "workspace.select" && calls[0].params.workspace_id === "ws-docs", "got " + JSON.stringify(calls));
});
check("a folded band shows one dot per session; opening it hides them", () => {
  const caret = withText((t) => t === "▾")[0];
  must(caret, "fold mark not found");
  tap(caret);
  must(reachable().filter((n) => n.props.size === 5).length > 0, "no session dots on the folded band");
  tap(withText((t) => t === "▸")[0]);
  must(!reachable().some((n) => n.props.size === 5), "session dots stayed after the band opened");
});
check("one mark beside the search folds every group, then opens every group", () => {
  // With many groups, folding them one by one is slow; the mark shows what a click does.
  const bands = () => withText((t) => t === "▾").length;
  const open = bands();
  must(open >= 2, "the fixture has fewer than two open groups");
  tap(withText((t) => t === "▾▾")[0]);
  must(bands() === 0 && withText((t) => t === "▸").length === open, "a group stayed open after fold all");
  // One group opened by hand is a mixed state: it counts as open, so the click folds again.
  tap(withText((t) => t === "▸")[0]);
  must(withText((t) => t === "▾▾").length === 1, "a mixed state does not offer to fold");
  tap(withText((t) => t === "▾▾")[0]);
  tap(withText((t) => t === "▸▸")[0]);
  must(bands() === open && withText((t) => t === "▸").length === 0, "a group stayed folded after open all");
});
check("the Show details menu item opens the detail lines of its row", () => {
  must(withText((t) => t === "›").every((n) => n.props.showOnHover === true), "a closed detail mark is not hover-only");
  const menu = parentOf(withText((t) => t === "Copy name: lead-1")[0].id);
  const item = () => menu.children.map(node).find((n) => n && /^(Show|Hide) Details$/.test(n.props.text));
  must(item() && item().props.text === "Show Details", "no Show details item in the lead-1 menu");
  must(!textOf().includes("duplicate"), "lead-1 details already open");
  tap(item());
  mustContain(textOf(), "duplicate");
  // lead-1 compacted 12 times: its ⟳12 pill has the count, so the problem line gives only the advice.
  mustContain(textOf(), "compacted often: start a fresh session");
  must(item().props.text === "Hide Details", "the item did not change to Hide details");
  const open = withText((t) => t === "⌄");
  must(open.length > 0 && open.every((n) => n.props.showOnHover === false), "the open detail mark is not always in view");
  tap(item());
  must(!textOf().includes("duplicate"), "Hide details did not close the lines");
});
// The detail lines add what the row does not show, in three groups: run, work, history.
check("detail lines leave out what the row shows, start each group with a gap, and drop a notice of the tool", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: true, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "d-1: opus · acct team · ctx 20% · $3.00 · title Ship it · prompt ship the fix"].join(" | "),
    tabs: [tab(1, "[d-1] t", { id: T(7), branch: "lane/x", latestPrompt: "<event kind=\"repl-eval\">" })],
    agents: [{ ...agent("d-1", T(7), "idle", "claude"), title: "closed" }], prs: [],
  }]));
  tap(withText((t) => t === "›")[0]);
  const labels = withText(() => true).map((n) => n.props.text);
  for (const gone of ["tool", "cost", "title", "context", "last prompt"]) must(!labels.includes(gone), "the details still have a " + gone + " line");
  must(labels.includes("prompt") && labels.includes("ship the fix"), "the details lost the prompt");
  must(!labels.includes("closed") && !labels.includes("first ask"), "a one-word ask still has a line");
  // A plain value reads in the 11.5 pt system font; a path or a name of a branch stays monospaced.
  must(withText((t) => t === "ship the fix").length >= 1 && withText((t) => t === "ship the fix").every((n) => n.props.font === 11.5 && !n.props.monospaced && n.props.color === "#E6E6EA"), "a plain value is not 11.5 pt system text");
  must(withText((t) => t === "lane/x").length >= 1 && withText((t) => t === "lane/x").every((n) => n.props.monospaced === true), "a branch name is not monospaced");
  must(withText((t) => t === "prompt").length >= 1 && withText((t) => t === "prompt").every((n) => n.props.font === 10 && !n.props.monospaced), "a label is not a 10 pt system label");
  must(!labels.some((t) => /^<event/.test(t ?? "")), "a notice of the tool shows as the last ask");
  const branch = withText((t) => t === "branch")[0];
  must(branch && parentOf(parentOf(branch.id).id).props.paddingTop === 8, "the work group does not start with an 8 pt gap");
  // All lines sit in one shaded area, and the group line beside it keeps the 13 pt column of the row gutter.
  // label → its 64 pt cell → its line → the list of lines → the shaded area.
  const up = (n, k) => (k ? up(parentOf(n.id), k - 1) : n);
  const area = up(branch, 4);
  must(area.props.background === "#FFFFFF0A" && up(withText((t) => t === "folder")[0], 4).id === area.id, "the detail lines are not in one shaded area");
  must(parentOf(area.id).children.map(node).some((m) => m && m.props.width === 13), "the group line beside the details is not in the 13 pt gutter column");
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});
check("the info mark opens detail lines", () => {
  const before = textOf().split("\n").length;
  for (const m of withText((t) => t === "›")) tap(m);
  const after = textOf();
  must(after.split("\n").length > before, "no detail lines appeared");
});
check("the tokens detail line names the context tokens; the share is on the row, so the line leaves it out", () => {
  mustContain(textOf(), "420K in context");
  mustContain(textOf(), "95K in context");
  must(!textOf().includes("12% · 420K"), "the detail line still repeats the share of the row");
});
check("the sub badge opens the subagent rows, from cmux data and from the description", () => {
  for (const m of withText((t) => /^▸\d/.test(t))) tap(m);
  const after = textOf();
  mustContain(after, "Explore repo");
  mustContain(after, "Review diff");
});
check("no chip row is wider than a 300 pt sidebar, by the estimate of the panel; the Limits grouping has the fainter fill", () => {
  // cmux does not wrap a row: the panel packs the chips into rows of 280 pt at most, by 6.7 pt a character.
  // A chip has 9 pt at each side, and 4 pt to the next one.
  const chips = reachable().filter((n) => n.props.cornerRadius === 12);
  must(chips.length >= 3, "fewer than 3 chips in the fixture");
  const rows = new Map();
  for (const c of chips) {
    const texts = (c.children ?? []).map(node).filter((n) => typeof n.props.text === "string").map((n) => n.props.text);
    const label = typeof c.props.text === "string" ? [c.props.text] : texts;
    const w = 2 * c.props.paddingHorizontal + 4 + 6.7 * label[0].length + (label[1] ? 4 + 6.1 * label[1].length : 0);
    const row = parentOf(c.id).id;
    rows.set(row, (rows.get(row) ?? 0) + w);
  }
  must([...rows.values()].every((w) => w <= 280), "a chip row is wider than 280: " + [...rows.values()].map(Math.round).join(", "));
  tap(withText((t) => t === "Limits")[0]);
  const sub = withText((t) => t === "by account")[0];
  must(sub.props.background === "#FFFFFF14" && withText((t) => t === "Limits")[0].props.background === "#FFFFFF2E", "the Limits grouping is as strong as the view segment");
  tap(withText((t) => t === "Limits")[0]);
});
check("the state button groups the rows into sections by state, and a second click restores the workspaces", () => {
  const btn = () => withText((t) => t === "By state")[0];
  must(btn(), "state button not found");
  tap(btn());
  const grouped = textOf();
  mustContain(grouped, "NEEDS YOU");
  mustContain(grouped, "RUNNING");
  // A row carries its workspace as a pill in this view (helper-6 in web).
  must(withText((t) => t === "web").some((n) => n.props.color === "#654321"), "no workspace pill on a row");
  tap(withText((t) => t === "Sessions")[0]);
  must(!textOf().includes("RUNNING"), "the sections stayed after the click on Sessions");
});
check("a row carries its marks as pills: account and compaction count", () => {
  mustContain(helpText(), "⟳12 · work");  // past the second pill: named by "+N"
});
check("the menus hold no item that does nothing or repeats a click", () => {
  // A click on a row goes to the session; a session with no PR has no PR item; fold-all lives beside the search.
  for (const dead of ["Go to session", "No PR for this session", "Agent session", "Collapse all groups", "Expand all groups"]) {
    must(withText((t) => t === dead).length === 0, "the item is back: " + dead);
  }
  must(withText((t) => t === "Timeline").length >= 1 && withText((t) => t === "Setup").length >= 1, "the views submenu lost an item");
});
check("Pin to Top moves a session into a PINNED block, once, and saves the name; Unpin puts it back", () => {
  const cards = () => withText((x) => x === "[worker-2]").length;
  const item = () => withText((x) => x === "Pin to Top" || x === "Unpin")
    .find((n) => parentOf(n.id).children.map(node).some((m) => m && m.props.text === "Copy name: worker-2"));
  const before = cards();
  must(before >= 1 && item() && item().props.text === "Pin to Top", "no Pin to Top item in the worker-2 menu");
  must(withText((x) => x === "PINNED").length === 0, "a PINNED block shows with no pin");
  const calls = cmuxCalls().length;
  tap(item());
  must(withText((x) => x === "PINNED").length === 1, "no PINNED block after the pin");
  must(cards() === before, "the pinned session shows " + cards() + " times, was " + before);
  must(cmuxCalls().slice(calls).some((c) => /(^| \| )@pin: worker-2$/.test(String(c.params?.description ?? ""))), "the pin was not saved: " + JSON.stringify(cmuxCalls().slice(calls)).slice(0, 300));
  must(item().props.text === "Unpin", "the item did not change to Unpin");
  tap(item());
  must(withText((x) => x === "PINNED").length === 0 && cards() === before, "Unpin did not put the row back");
});
check("the Copy name menu item writes the session name to the clipboard", () => {
  const item = withText((t) => t === "Copy name: lead-1")[0];
  must(item, "menu item not found");
  tap(item);
  must(clipboard.includes("lead-1"), "clipboard holds " + JSON.stringify(clipboard));
});
check("a row menu opens the views page on the hive view with that session as the open tab, and lists each view once", () => {
  // The Hive item of the lead-1 row: its menu (the "Show in views" submenu) sits in the row menu with "Copy name: lead-1".
  // The lowest ancestor of an item that also holds "Copy name: lead-1" is the menu of that row.
  const sub = (n) => { const out = []; const walk = (id) => { const x = node(id); if (!x) return; out.push(x); x.children.forEach(walk); }; walk(n.id); return out; };
  const menuOf = (n) => { for (let c = parentOf(n.id); c; c = parentOf(c.id)) if (sub(c).some((x) => x.props.text === "Copy name: lead-1")) return c; return null; };
  const item = withText((t) => t === "Hive").find((n) => menuOf(n) && !sub(menuOf(n)).some((x) => x.props.text === "Copy name: worker-2"));
  must(item, "menu item Hive not found");
  const before = cmuxCalls().length;
  tap(item);
  const calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "browser.open_split", "got " + JSON.stringify(calls));
  const sent = JSON.parse(decodeURIComponent(calls[0].params.url.split("#")[1]));
  const open = sent.ws.flatMap((w) => w.a).filter((a) => a.f);
  must(sent.v === "hive" && open.length === 1 && open[0].i === T(1), "the link carries " + JSON.stringify([sent.v, open.map((a) => a.i)]));
  // Every view is listed (the owner asked for all), each once, by its tab name: never a long title.
  {
    const labels = parentOf(withText((t) => t === "Timeline")[0].id).children.map(node).filter(Boolean).map((m) => m.props.text);
    must(new Set(labels).size === labels.length && labels.length === 10 && labels.every((l) => /^[A-Z][a-z]+$/.test(l)), "views submenu: " + JSON.stringify(labels));
  }
});
check("the hive button asks cmux for a browser split with the hive page", () => {
  const btn = withText((t) => t === "views ↗")[0];
  must(btn, "hive button not found");
  const before = cmuxCalls().length;
  tap(btn);
  const calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "browser.open_split", "got " + JSON.stringify(calls));
  must(/^file:\/\/.*hive\.html#/.test(calls[0].params.url), "url is not a hive page link");
});
check("a row menu opens the views page on the timeline, with the session marked", () => {
  const item = withText((t) => t === "Timeline")[0];
  must(item, "menu item not found");
  const before = cmuxCalls().length;
  tap(item);
  const calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "browser.open_split", "got " + JSON.stringify(calls));
  const sent = JSON.parse(decodeURIComponent(calls[0].params.url.split("#")[1]));
  must(sent.v === "timeline" && /^[a-z0-9-]+$/.test(sent.sel), "the link carries " + JSON.stringify([sent.v, sent.sel]));
  // The hive link carries the context tokens as z, also for the Codex tab, and no z when unknown.
  const linked = sent.ws.flatMap((w) => w.a);
  must(linked.some((a) => a.i === T(3) && a.z === 1234567), "scout-4 has no z in the link");
  must(linked.some((a) => a.i === T(4) && a.x === 37 && a.z === 95000), "the Codex tab has no x and z in the link");
  must(linked.filter((a) => a.i === T(2)).every((a) => !("z" in a)), "worker-2 has a z with no token figure");
});
check("the Limits view lists the limit windows: window name, bar, percent, then the reset time", () => {
  const btn = withText((t) => t === "Limits")[0];
  must(btn, "Limits toggle not found");
  tap(btn);
  // The window name comes before the bar, the percent is its own column; with no reset epoch the clock time follows.
  const pct = withText((t) => t === "42%")[0];
  must(pct && pct.props.fixedSize === true && reachable().some((n) => n.props.width === 34) && pct.props.monospaced === true && pct.props.color === META,
    "42% is not a 34 pt META percent column: " + JSON.stringify(pct?.props));
  must(withText((t) => t === "5h").length === 1, "the window name is not its own column");
  const rest = withText((t) => t === "14:10");
  must(rest.length === 1 && rest[0].props.lineLimit === 1 && String(rest[0].props.help).startsWith("5h 42% · resets 14:10"), "no one-line \"14:10\" with the full text on hover");
});
// The bar fills the free width: 20 segments of 5%, each with no fixed width.
const segs = (fill) => reachable().filter((n) => n.type === "rectangle" && n.props.height === 5 && n.props.maxWidth === "infinity" && (!fill || n.props.fill === fill));
check("Limits bars stretch: 20 segments each, 42% lights 8, 4% lights one; no-data tools share one line; cost stays", () => {
  must(segs().length === 40, "not two bars of 20 segments: " + segs().length);
  must(segs("#34C759").length === 9, "42% and 4% do not light 8 + 1 green segments: " + segs("#34C759").length);
  must(withText((t) => t === "no limit data on this Mac").length === 0, "a tool with no data has a line of its own");
  const none = withText((t) => /(^|, )Grok(,|$)/.test(t))[0];
  must(none && withText((t) => t === "no data").length === 1, "the tools with no data do not share one line");
  must(!parentOf(none.id).children.map(node).some((n) => n.type === "rectangle" || n.type === "capsule"), "the grok line has a bar");
  must(withText((t) => /^\$0\.30 · 1 session$/.test(t)).length === 1, "no cost for the personal account");
  tap(withText((t) => t === "Limits")[0]);
  must(segs().length === 0, "a second click on Limits did not close the view");
});
// The Limits view groups the lines per account: the name once as a header, the tool name once, the cost inside the group.
const G = (n) => "EEEEEEEE-0000-0000-0000-00000000000" + n;
const limitsFixture = (limitsText, extra = []) => JSON.stringify([{
  id: "ws-acc", title: "ignored", directory: "/work/acc", color: "#336699", selected: true, unread: 0,
  description: ["/work/acc", "@home: " + HOME, ...extra, "@limits: " + limitsText, "s-one: opus · acct work · $15.91", "s-two: sonnet · $2.00"].join(" | "),
  tabs: [tab(1, "[s-one] t", { id: G(6), focused: true }), tab(2, "[s-two] t", { id: G(7) })],
  agents: [agent("s-one", G(6), "idle", "claude"), agent("s-two", G(7), "idle", "claude")], prs: [],
}]);
const limitsTexts = () => withText(() => true).map((n) => n.props.text);
check("a limit of 80% or more shows in the panel head in red with a 20 pt bar; a click opens the Limits view", () => {
  ctx.__setData("workspaces", limitsFixture("claude,5h,91,14:10,1799999400;codex,week,4,Sat 09:39,1799999300"));
  const head = withText((t) => t === "claude 91%");
  must(head.length === 1 && head[0].props.color === "#FF453A", "no red \"claude 91%\" in the head");
  must(withText((t) => /^codex /.test(t)).length === 0, "a limit below 80% shows in the head");
  must(reachable().some((n) => n.type === "capsule" && n.props.width === 20 && n.props.height === 4), "no 20 pt bar beside the head limit");
  tap(parentOf(head[0].id));
  must(withText((t) => t === "by account").length === 1, "a click on the head limit did not open the Limits view");
  tap(withText((t) => t === "Limits")[0]);
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});
const MENU_TEXT = /^(Copy the text|Show .*|Put .* on hold|Resume .*|)$/;
check("the Limits view groups per account: cost in the header, window lines, one no-data block at the end", () => {
  ctx.__setData("workspaces", limitsFixture("claude,5h,7,21:20,1799999400,work;claude,week,1,Sun 10:00,1799999400,work;claude,week,75,Wed 23:00,1799999400;codex,week,4,Wed 10:19,1799999400;claude,,,,0,team-a;codex,,,,0,team-a;opencode,,,,0;grok,,,,0", ["@primary: personal"]));
  tap(withText((t) => t === "Limits")[0]);
  const first = limitsTexts();
  // The room line first: two Claude accounts report a week, both under 80%, one green dot each.
  must(first.includes("2 of 2 under 80% this week"), "no room line: " + JSON.stringify(first));
  must(reachable().filter((n) => n.type === "circle" && n.props.fill === "#34C759").length >= 2, "the room line has no green dot per account");
  const seq = first.slice(first.lastIndexOf("personal")).filter((t) => !MENU_TEXT.test(t));
  must(JSON.stringify(seq) === JSON.stringify([
    "personal", "$2.00 · 1 session", "Claude", "week", "75%", "Wed 23:00", "Codex", "week", "4%", "Wed 10:19",
    "work", "$15.91 · 1 session", "Claude", "5h", "7%", "21:20", "week", "1%", "Sun 10:00",
    "no data", "team-a: Claude, Codex · OpenCode, Grok",
  ]), "the grouped view reads " + JSON.stringify(seq));
  // An account with no data has no header of its own, and there is no "other" group.
  must(!first.includes("team-a") && !first.includes("other"), "an account with no data still has a group");
  must(withText((t) => t === "team-a: Claude, Codex · OpenCode, Grok")[0].props.color === META, "the no-data line is not muted");
  must(withText((t) => ["Here", "ended", "train"].includes(t)).length === 0 && !reachable().some((n) => n.type === "textfield"), "a control of the session list shows in the Limits view");
  tap(withText((t) => t === "by tool")[0]);
  const texts = limitsTexts();
  const turned = texts.slice(texts.indexOf("Claude", texts.indexOf("2 of 2 under 80% this week"))).filter((t) => !MENU_TEXT.test(t));
  must(JSON.stringify(turned) === JSON.stringify([
    "Claude", "personal", "week", "75%", "Wed 23:00", "work", "5h", "7%", "21:20", "week", "1%", "Sun 10:00",
    "Codex", "personal", "week", "4%", "Wed 10:19",
    "cost", "personal", "$2.00 · 1 session", "work", "$15.91 · 1 session",
    "no data", "Claude: team-a · Codex: team-a · OpenCode, Grok",
  ]), "the view per tool reads " + JSON.stringify(turned));
  tap(withText((t) => t === "by account")[0]);
  tap(withText((t) => t === "Limits")[0]);
  must(withText((t) => t === "Here").length === 1 && withText((t) => t === "by tool").length === 0, "the controls of the session list did not come back");
});
check("time left / reset time switches the end of a window line; the hover keeps both", () => {
  ctx.__setData("workspaces", limitsFixture("claude,week,40," + "Thu 10:00,1799999400,work," + (EPOCH + 2 * 86400 + 5 * 3600 + 30)));
  tap(withText((t) => t === "Limits")[0]);
  const line = withText((t) => t === "2d 5h")[0];
  must(line && String(line.props.help).includes("resets Thu 10:00 (in 2d 5h)"), "the time-left line has no full hover: " + JSON.stringify(line?.props.help));
  must(withText((t) => t === "time left").length === 1 && withText((t) => t === "reset time").length === 1, "no time left / reset time switch");
  tap(withText((t) => t === "reset time")[0]);
  must(withText((t) => t === "Thu 10:00").length === 1 && withText((t) => t === "2d 5h").length === 0, "reset time did not show the clock time");
  tap(withText((t) => t === "time left")[0]);
  must(withText((t) => t === "2d 5h").length === 1, "time left did not come back");
  tap(withText((t) => t === "Limits")[0]);
  must(withText((t) => t === "reset time").length === 0, "the switch shows outside Limits");
});
check("a limit line counts down to its reset, and Put on hold moves an account to the on-hold group and saves it", () => {
  // EPOCH + 2 days 5 hours 10 minutes: the countdown reads "2d 5h"; 42 minutes reads "42m".
  ctx.__setData("workspaces", limitsFixture("claude,week,40,Thu 10:00,1799999400,work," + (EPOCH + 2 * 86400 + 5 * 3600 + 600) + ";claude,5h,10,12:00,1799999400,," + (EPOCH + 42 * 60 + 30) + ";claude,week,20,Wed 23:00,1799999400", ["@primary: personal"]));
  tap(withText((t) => t === "Limits")[0]);
  must(withText((t) => t === "2d 5h").length === 1, "no 2d 5h countdown: " + JSON.stringify(limitsTexts()));
  must(withText((t) => t === "42m").length === 1, "no 42m countdown on a line with no account name");
  must(withText((t) => t === "Wed 23:00").length === 1, "a line with no reset epoch lost its clock time");
  const hold = withText((t) => t === "Put Claude work on hold")[0];
  must(hold, "no Put on hold item for the work account");
  const calls = cmuxCalls().length;
  tap(hold);
  must(cmuxCalls().slice(calls).some((c) => /(^| \| )@hold: claude\/work$/.test(String(c.params?.description ?? ""))), "the hold was not saved");
  must(withText((t) => t === "2d 5h").length === 0, "the held account still shows its line");
  must(withText((t) => t === "on hold").length === 1 && withText((t) => t === "Claude work").length === 1, "no on-hold group naming Claude work");
  // With one account left, Claude has no room-left line: the held account is not counted.
  must(!limitsTexts().some((t) => / under 80% this week$/.test(t)), "the held account is still counted");
  tap(withText((t) => t === "Resume Claude work")[0]);
  must(withText((t) => t === "on hold").length === 0 && withText((t) => t === "2d 5h").length === 1, "Resume did not bring the line back");
  must(withText((t) => t === "2 of 2 under 80% this week").length === 1, "the room-left line did not come back");
  tap(withText((t) => t === "Limits")[0]);
});
// A tool reports its limit only with a reply, so a reading can be old. Past 15 minutes the line says so.
check("a limit reading older than 15 minutes says how old it is instead of the time left", () => {
  ctx.__setData("workspaces", limitsFixture("claude,week,91,Thu 10:00," + (EPOCH - 2 * 3600) + ",," + (EPOCH + 86400 + 60) + ";claude,5h,7,12:00," + (EPOCH - 600) + ",," + (EPOCH + 3600 + 60)));
  tap(withText((t) => t === "Limits")[0]);
  must(withText((t) => t === "2h old").length === 1, "the 2-hour-old reading does not say its age: " + JSON.stringify(limitsTexts()));
  must(withText((t) => /^1h [01]m$/.test(t)).length === 1, "the fresh reading lost its time left: " + JSON.stringify(limitsTexts()));
  tap(withText((t) => t === "Limits")[0]);
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});
check("the header says the watcher is off when its minute mark is missing or older than 2 minutes", () => {
  const limits = "claude,week,10,Sun 10:00," + EPOCH + ",," + (EPOCH + 86400);
  ctx.__setData("workspaces", limitsFixture(limits, ["@beat: " + (EPOCH - 60)]));
  must(withText((t) => t === "watcher off").length === 0, "a fresh mark shows the watcher as off");
  ctx.__setData("workspaces", limitsFixture(limits, ["@beat: " + (EPOCH - 600)]));
  must(withText((t) => t === "watcher off").length === 1, "a 10-minute-old mark does not show the watcher as off");
  ctx.__setData("workspaces", limitsFixture(limits));
  must(withText((t) => t === "watcher off").length === 1, "a missing mark does not show the watcher as off");
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});
check("the Limits view of one account with no accounts file has no header and still names a tool with no data", () => {
  ctx.__setData("workspaces", limitsFixture("claude,5h,30,21:20,1799999400;claude,week,10,Sun 10:00,1799999400;codex,,,,0;grok,,,,0"));
  tap(withText((t) => t === "Limits")[0]);
  const all = limitsTexts();
  must(!all.includes("other") && !all.includes("personal"), "a header shows with one nameless account: " + JSON.stringify(all));
  must(all.filter((t) => t === "Claude").length === 1, "Claude is named more than once: " + JSON.stringify(all));
  must(withText((t) => t === "Codex, Grok").length === 1, "the tools with no data are not named on one line");
  tap(withText((t) => t === "Limits")[0]);
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});
check("a head count filters the list, a second tap clears it; the idle count has no tap", () => {
  must(!tapTarget(withText((t) => t === "2 idle")[0]), "the idle count is tappable");
  tap(withText((t) => t === "1 need you")[0]);
  must(withText((t) => t === "!").some((n) => n.props.color === "primary"), "the needs chip does not show as the active filter");
  // A chip carries the colour of its state on the rows; the active one is white on a tint of that colour.
  must(withText((t) => t === "PR").every((n) => n.props.color === "#D1D1D6"), "the PR chip is not neutral, as the PR pill on a row is");
  must(withText((t) => t === "[worker-2]").length === 0, "an idle row shows under the needs filter");
  tap(withText((t) => t === "1 need you")[0]);
  must(withText((t) => t === "!").length === 0 && withText((t) => t === "[worker-2]").length === 1, "the second tap did not clear the filter");
});
check("the Reset chip restores the default view and turns the view by state off", () => {
  tap(withText((t) => t === "By state")[0]);
  tap(tapTarget(withText((t) => t === "Here")[0]));
  // Here shows the api workspace only: its finished-not-seen session gets its own section in the view by state.
  mustContain(textOf(), "FINISHED · NOT SEEN");
  const reset = withText((t) => t === "✕ Reset")[0];
  must(reset, "no Reset chip");
  tap(reset);
  must(!textOf().includes("FINISHED · NOT SEEN"), "the view by state stayed on");
  must(withText((t) => t === "Here")[0].props.color !== "primary" && withText((t) => t === "Sessions")[0].props.background === "#FFFFFF2E", "the scope did not go back to all workspaces");
  must(withText((t) => t === "ended").every((n) => n.props.color !== "primary"), "ended rows stayed on");
  must(withText((t) => t === "✕ Reset").length === 0, "the Reset chip stayed in the default view");
});
check("a folded band that holds the matching session is not \"Nothing matches\"", () => {
  tap(tapTarget(withText((t) => t === "✓")[0]));
  tap(withText((t) => t === "▾")[0]);
  must(withText((t) => t === "[worker-2]").length === 0, "the band did not fold");
  must(withText((t) => t === "Nothing matches").length === 0, "\"Nothing matches\" under a folded band with a match");
  tap(withText((t) => t === "▸")[0]);
  tap(tapTarget(withText((t) => t === "✓")[0]));
  must(withText((t) => t === "✕ Reset").length === 0, "the view did not go back to the default");
});
check("a search finds a session inside a folded group, and the fold comes back after the search", () => {
  tap(withText((t) => t === "▾▾")[0]);
  must(withText((t) => t === "[worker-2]").length === 0, "the groups did not fold");
  const field = reachable().find((n) => n.type === "textfield");
  ctx.__dispatch(field.id, "edit", JSON.stringify({ text: "worker-2" }));
  must(withText((t) => t === "[worker-2]").length >= 1, "a match inside a folded group stays hidden");
  must(withText((t) => t === "▾▾" || t === "▸▸").length === 0, "the fold-all mark shows during a search");
  ctx.__dispatch(field.id, "edit", JSON.stringify({ text: "" }));
  must(withText((t) => t === "[worker-2]").length === 0, "the fold was lost after the search");
  tap(withText((t) => t === "▸▸")[0]);
});
check("a search with no match says \"Nothing matches\"; Clear filters brings the rows back", () => {
  const field = reachable().find((n) => n.type === "textfield");
  ctx.__dispatch(field.id, "edit", JSON.stringify({ text: "zzz-no-such-session" }));
  must(withText((t) => t === "Nothing matches").length === 1, "no \"Nothing matches\" line");
  must(withText((t) => t === "No sessions yet").length === 0, "the no-session line shows while sessions exist");
  const clear = withText((t) => t === "Clear filters")[0];
  must(clear && clear.props.color === "#5AA9FF", "no blue Clear filters");
  tap(clear);
  must(withText((t) => t === "[lead-1]").length > 0 && withText((t) => t === "Nothing matches").length === 0, "Clear filters did not clear the search");
});
check("with no session at all the list says \"No sessions yet\"", () => {
  ctx.__setData("workspaces", JSON.stringify([]));
  must(withText((t) => t === "No sessions yet").length === 1, "no \"No sessions yet\" line");
  mustContain(textOf(), "Start an agent in a cmux tab and it shows up here.");
  must(withText((t) => t === "Nothing matches").length === 0, "\"Nothing matches\" shows with no session");
});

// ---------------------------------------------------------------- health marks, the wait on subagents, the seen mark
// A second data set, after the view went back to its defaults above. The tab order is the reverse of the attention
// order, so the sort check can fail. h-bad carries only forms that the panel must leave out.
const N = (n) => "BBBBBBBB-0000-0000-0000-00000000000" + n;
const newDescription = ["new",
  "h-loop: sonnet · loop 6 · overlap 2 · silent 1 · err 3",
  "h-over: sonnet · overlap 2 · with app.py ↔ api-3f; db.py ↔ web-2b · silent 1 · err 3",
  "h-silent: sonnet · silent 1 · err 3",
  "h-err: sonnet · err 3",
  "h-bad: sonnet · err 0 · loop x · overlap 10000 · silent -1 · err 3.5 · loop 05 · with app.py · with  ↔ x",
  // Its turn ended and a subagent runs: cmux reports it as needs_input, with the plain wait reason "input".
  "h-agents: sonnet · waits input · sub 1/2: Explore repo",
  // A permission ask counts, whatever its subagents do.
  "h-ask: sonnet · waits permission prompt · sub 1/2: Review diff",
  "h-seen: sonnet",
  "@home: " + HOME].join(" | ");
const NAMES = ["h-seen", "h-over", "h-loop", "h-silent", "h-err", "h-bad", "h-agents", "h-ask"];
const STATES = { "h-seen": "working", "h-over": "working", "h-loop": "working", "h-silent": "working", "h-err": "idle", "h-bad": "idle", "h-agents": "needs_input", "h-ask": "needs_input" };
// focus: the session whose tab has the focus; seen: the state of h-seen.
const newData = (focus, seen) => [{
  id: "ws-new", title: "ignored", directory: "/work/new", description: newDescription, color: "#336699", selected: true, unread: 0,
  tabs: NAMES.map((n, i) => tab(i + 1, "[" + n + "] t" + i, { id: N(i + 1), focused: n === focus })),
  agents: NAMES.map((n, i) => agent(n, N(i + 1), n === "h-seen" ? seen : STATES[n], "claude")),
  prs: [],
}];
const lastAt = (name) => reachable().map((n) => n.props.text).lastIndexOf("[" + name + "]");
const YELLOW = "#FFD60A";

check("health marks: one per row, loop > overlap > silent, in red, yellow and yellow; no err total on a row", () => {
  ctx.__setData("workspaces", JSON.stringify(newData("h-err", "working")));
  must(withText((t) => t === "[h-loop]").length === 1, "the new data did not render");
  const mark = (t) => withText((x) => x === t).filter((n) => n.props.cornerRadius === 4);
  must(mark("loop 6").length === 1 && mark("loop 6")[0].props.color === "#FF6B61", "h-loop has no red loop 6 pill");
  must(rowText("h-loop").filter((t) => /^(loop|overlap|silent|err) \d/.test(t)).length === 1, "h-loop shows more than one health mark: " + rowText("h-loop").join(" | "));
  must(mark("overlap 2").length === 1 && mark("overlap 2")[0].props.color === YELLOW && rowText("h-over").includes("overlap 2"), "h-over has no yellow overlap 2 pill, or another row has one");
  // The hover of the overlap pill names each file with the other session that edits it.
  must(mark("overlap 2")[0].props.help === "app.py ↔ api-3f, db.py ↔ web-2b", "the overlap pill hover is " + JSON.stringify(mark("overlap 2")[0].props.help));
  must(mark("silent 1").length === 1 && mark("silent 1")[0].props.color === YELLOW && rowText("h-silent").includes("silent 1"), "h-silent has no yellow silent 1 pill, or another row has one");
  // The error count is a total of the whole session: every long session has one, so it is not a mark on the row.
  must(mark("err 3").length === 0, "a row shows the err total as a pill");
});
check("health fields with a bad value are left out, and none is taken for the model", () => {
  must(!rowText("h-bad").some((t) => /^(loop|overlap|silent|err)\b/.test(t)), "h-bad shows a mark: " + rowText("h-bad").join(" | "));
  // Both rows use sonnet, the usual model of their group, so the band names it once and the rows leave it out.
  must(withText((t) => t === "sonnet").length >= 1 && !rowText("h-bad").includes("sonnet"), "a health field took the place of the model");
  must(withText((t) => /^(loop|overlap|silent|err)$/.test(t)).length === 0, "a health field shows in the model column");
  // A "with" field without a "file ↔ session" pair adds nothing, and no "with" field is ever a model.
  must(withText((t) => t.startsWith("with ") || t.includes("↔")).length === 0, "a \"with\" field shows on a row");
});
check("a session on its agents is not in NEEDS YOU and shows \"agents running\"; a permission ask still counts", () => {
  must(withText((t) => t === "[h-agents]").length === 1, "h-agents shows in the NEEDS YOU block");
  must(rowText("h-agents").some((t) => t === "agents running"), "h-agents does not show \"agents running\": " + rowText("h-agents").join(" | "));
  must(cardOf("h-agents").props.background !== "#FF9F0A26", "h-agents has the orange fill of an ask");
  must(withText((t) => t === "[h-ask]").length === 1 && rowText("h-ask").includes("asked") && rowText("h-ask").includes("permission prompt · allow or deny in its tab"), "the permission ask with a running subagent left NEEDS YOU");
  must(withText((t) => t === "1 need you").length === 1 && withText((t) => t === "2 need you").length === 0, "the head count still counts h-agents");
  const head = withText((t) => t === "NEEDS YOU")[0];
  must(head && parentOf(head.id).children.map(node).some((n) => n?.props.text === "1"), "the NEEDS YOU block does not count 1");
});
check("a turn that ends in a tab without the focus is \"finished, not seen\"; a session idle at first sight is not", () => {
  ctx.__setData("workspaces", JSON.stringify(newData("h-err", "idle")));
  must(cardOf("h-seen").props.background === "#BF5AF217" && rowText("h-seen").includes("finished · not seen"), "h-seen is not marked unseen: " + rowText("h-seen").join(" | "));
  must(cardOf("h-bad").props.background === "clear", "h-bad was idle from the start and is marked");
});
check("the unseen mark clears when the owner focuses the tab, and stays clear after the focus moves on", () => {
  must(rowText("h-seen").includes("finished · not seen"), "h-seen is not marked unseen before the focus");
  ctx.__setData("workspaces", JSON.stringify(newData("h-seen", "idle")));
  must(!rowText("h-seen").includes("finished · not seen"), "the focused tab is still marked unseen");
  ctx.__setData("workspaces", JSON.stringify(newData("h-err", "idle")));
  must(cardOf("h-seen").props.background === "clear" && !rowText("h-seen").includes("finished · not seen"), "the mark came back after the focus moved on");
});
check("the detail lines name each health field in full; a bad value adds no line", () => {
  tap(subtree(cardOf("h-bad")).find((n) => n.props.text === "›"));
  must(!textOf().includes("failed tool") && !textOf().includes("also edited") && !textOf().includes("↔"), "h-bad has a health detail line");
  tap(subtree(cardOf("h-loop")).find((n) => n.props.text === "›"));
  for (const l of ["6 failed tool calls in a row", "2 files also edited by another session", "1 subagent silent for 10 min or more", "3 failed tool calls or API errors"]) mustContain(textOf(), l);
  must(!textOf().includes("↔"), "h-loop names files it has no pairs for");
  // h-over has the pairs: its amber line names each file with the other session.
  tap(subtree(cardOf("h-over")).find((n) => n.props.text === "›"));
  mustContain(textOf(), "2 files also edited by another session: app.py ↔ api-3f, db.py ↔ web-2b");
  // Problems stand first, in amber, one a line, with no label: the eye lands on them before the facts.
  must(withText((t) => t === "6 failed tool calls in a row").length >= 1 && withText((t) => t === "6 failed tool calls in a row").every((n) => n.props.color === "#F5A524" && n.props.font === 11.5), "a problem line is not an 11.5 pt amber line");
  must(withText((t) => t === "errors" || t === "loop" || t === "overlap" || t === "silent").length === 0, "a problem line still has a label");
});
check("rows keep their height and their columns with and without the new fields", () => {
  const rows = reachable().filter((n) => n.props.cornerRadius === 10 && n.props.borderWidth === 1);
  must(rows.length === 8 && rows.every((n) => {
    // The left column is 13 pt wide: the group line (42 pt at least) with the status dot on it. Then the text.
    const [gutter, text] = n.children.map(node);
    const line = node(gutter.children[0]);
    return gutter.props.width === 13 && line.props.minHeight === 42 && line.props.opacity === 0.35 && text.props.paddingVertical === 4;
  }), "a session row has another form");
  const seconds = rows.map((n) => linesOf(n).at(-1)).filter((n) => n.props.minHeight === 16 && !n.props.paddingLeading);
  must(seconds.length === rows.length, "second lines: " + seconds.length + " for " + rows.length + " rows");
  const widths = (w) => reachable().filter((n) => n.props.width === w).length;
  must(widths(27) === rows.length && widths(49) === rows.length, "the context and cost columns are not on every row");
});
check("a row menu lists every view of the page, and each item opens its own view", () => {
  // The page's own list, so a view added there without a menu item fails here.
  const page = fs.readFileSync(new URL("../scripts/hive.html", import.meta.url), "utf8");
  const ids = [...page.match(/const VIEWS = \[([\s\S]*?)\];/)[1].matchAll(/\["([a-z]+)", "([A-Za-z]+)"/g)].map((m) => [m[2], m[1]]);
  must(ids.length === 10, "views on the page: " + JSON.stringify(ids));
  for (const [label, v] of ids.slice(2)) {
    const item = withText((t) => t === label).find((n) => parentOf(n.id) && parentOf(n.id).children.map(node).some((x) => x && x.props.text === "Hive"));
    must(item, "menu item " + JSON.stringify(label) + " not found");
    const before = cmuxCalls().length;
    tap(item);
    const calls = cmuxCalls().slice(before);
    must(calls.length === 1 && calls[0].method === "browser.open_split", "got " + JSON.stringify(calls));
    must(JSON.parse(decodeURIComponent(calls[0].params.url.split("#")[1])).v === v, "the link does not open the " + v + " view");
  }
});
// A third data set: an ask with no wait reason yet (the description trails cmux by one watcher pass), an ask on the
// screen with the plain reason, and an idle session whose subagent runs, with no next step.
// New tab ids: the panel keeps the last state per tab id, so ids of the data set above would carry its states over.
const K = (n) => "CCCCCCCC-0000-0000-0000-00000000000" + n;
const kidsData = (nowaitReason) => [{
  id: "ws-kids", title: "ignored", directory: "/work/kids", description: ["kids",
    "k-nowait: sonnet" + (nowaitReason ? " · waits input" : "") + " · sub 1/2: Explore repo",
    "k-screen: sonnet · waits input · screen asks · sub 1/2: Lint",
    "k-idle: sonnet · sub 1/2: Review diff"].join(" | "),
  color: "#336699", selected: true, unread: 0,
  tabs: ["k-nowait", "k-screen", "k-idle", "k-other"].map((n, i) => tab(i + 1, "[" + n + "] t" + i, { id: K(i + 1), focused: n === "k-other" })),
  agents: [agent("k-nowait", K(1), "needs_input", "claude"), agent("k-screen", K(2), "needs_input", "claude"),
    agent("k-idle", K(3), "idle", "claude"), agent("k-other", K(4), "idle", "claude")],
  prs: [],
}];
check("an ask with no wait reason yet, or a menu on the screen, counts even while a subagent runs", () => {
  ctx.__setData("workspaces", JSON.stringify(kidsData(false)));
  for (const n of ["k-nowait", "k-screen"]) must(withText((t) => t === "[" + n + "]").length === 1 && linesOf(cardOf(n)).length === 3 && rowText(n).includes("asked"), n + ", an ask with a running subagent, left NEEDS YOU");
  must(withText((t) => t === "2 need you").length === 1, "the head count does not count both asks");
  must(rowText("k-idle").includes("agents running"), "the idle session with a running subagent does not show \"agents running\": " + rowText("k-idle").join(" | "));
});
// Every NEEDS YOU card says why and since when; what the panel does not know yet, it says it does not know.
check("a NEEDS YOU card with no wait reason or no start time says so", () => {
  const cards = () => withText((t) => / in its tab/.test(t)).map((n) => n.props.text);
  ctx.__setData("workspaces", JSON.stringify(kidsData(false)));
  must(cards().includes("reason not read yet · answer in its tab") && cards().includes("input · answer in its tab"),
    "no reason fallback on the ask without a reason, or one on the ask with a reason: " + cards().join(" | "));
  const timeless = kidsData(false);
  timeless[0].agents[0] = agent("k-nowait", K(1), "needs_input", "claude", { sinceEpoch: 0, lastActivityAt: 0 });
  ctx.__setData("workspaces", JSON.stringify(timeless));
  must(cards().includes("reason not read yet · answer in its tab · wait time not known"), "no time fallback: " + cards().join(" | "));
});
check("when the plain reason arrives, the ask becomes a wait on its agents and its turn end is not seen", () => {
  ctx.__setData("workspaces", JSON.stringify(kidsData(true)));
  must(withText((t) => t === "[k-nowait]").length === 1 && withText((t) => t === "1 need you").length === 1, "k-nowait still shows in NEEDS YOU");
  must(rowText("k-nowait").includes("finished · not seen · agents running"), "k-nowait is not an unseen wait on its agents: " + rowText("k-nowait").join(" | "));
});
// A fourth data set: a dialog wait and steps for the owner ("Next: you ...") share the NEEDS YOU block. The tab order
// is the reverse of the wait order, so the sort check can fail. e-cut has a cut step and no exact command.
const E = (n) => "EEEEEEEE-0000-0000-0000-00000000000" + n;
const OWNER = { "e-decide": "next you approve, then run the deploy", "e-ask": "waits permission prompt",
  "e-cut": "next you paste the deploy line", "e-run": "next you run the merge command · cmd gh pr merge 7",
  "e-kids": "next you review the diff · sub 1/2: Lint", "e-lead": "next the lead merges" };
const ownerData = (over = {}) => {
  const fields = { ...OWNER, ...over };
  const names = Object.keys(OWNER);
  const since = { "e-decide": 60, "e-ask": 300, "e-cut": 900, "e-run": 1200, "e-kids": 1500, "e-lead": 1800 };
  return [{
    id: "ws-owner", title: "ignored", directory: "/work/owner", color: "#336699", selected: true, unread: 0,
    description: ["owner", ...names.map((n) => n + ": sonnet · " + fields[n]), "@home: " + HOME].join(" | "),
    tabs: names.map((n, i) => tab(i + 1, "[" + n + "] t" + i, { id: E(i + 1), focused: n === "e-lead" })),
    agents: names.map((n, i) => agent(n, E(i + 1), n === "e-ask" ? "needs_input" : "idle", "claude",
      n === "e-ask" ? { sinceEpoch: EPOCH - 300 } : { lastActivityAt: EPOCH - since[n] })),
    prs: [],
  }];
};
const isCard = (n) => linesOf(cardOf(n)).length === 3;
check("NEEDS YOU holds a dialog wait and a \"Next: you ...\" wait, longest wait first, each with one tag", () => {
  ctx.__setData("workspaces", JSON.stringify(ownerData()));
  for (const n of ["e-ask", "e-run", "e-cut", "e-decide", "e-kids", "e-lead"]) must(withText((t) => t === "[" + n + "]").length === 1, n + " does not show once");
  for (const n of ["e-ask", "e-run", "e-cut", "e-decide"]) must(isCard(n), n + " is not a card of NEEDS YOU");
  // Subagents still run: it waits on them first. A step for the lead is not the owner's.
  for (const n of ["e-kids", "e-lead"]) must(!isCard(n), n + " shows in NEEDS YOU");
  must(withText((t) => t === "6 · 4 above").length === 1, "the band does not say that 4 of its 6 sessions stand above");
  const first = (n) => reachable().map((x) => x.props.text).indexOf("[" + n + "]");
  must(first("e-run") < first("e-cut") && first("e-cut") < first("e-ask") && first("e-ask") < first("e-decide"),
    "NEEDS YOU is not sorted by wait: " + ["e-run", "e-cut", "e-ask", "e-decide"].map(first).join(" "));
  const tagOf = (n) => subtree(cardOf(n)).filter((x) => x.props.weight === "semibold" && x.props.color === ORANGE).map((x) => x.props.text);
  // "you run the merge command" names a merge, but the run verb at the start wins; "you approve, then run" is decide.
  for (const [n, t] of [["e-ask", "asked"], ["e-run", "run"], ["e-cut", "run"], ["e-decide", "decide"]]) {
    must(tagOf(n).includes(t), n + " has no tag " + t + ": " + tagOf(n).join(" | "));
  }
  must(rowText("e-run").includes("20m"), "the step card does not say how long it waited: " + rowText("e-run").join(" | "));
  // The step stands on the card in full: two lines at most, without "you" and without the verb that the tag says.
  for (const [n, t] of [["e-run", "the merge command"], ["e-cut", "paste the deploy line"], ["e-decide", "approve, then run the deploy"]]) {
    const step = subtree(cardOf(n)).filter((x) => x.props.text === t);
    must(step.length === 1 && step[0].props.lineLimit === 2 && step[0].props.help === t, n + " does not show its step once, in two lines at most: " + rowText(n).join(" | "));
  }
});
check("a step that is the owner's has an orange dot, and no orange fill: it asks, it is not blocked", () => {
  // Card, chip and dot say the same thing in one colour; the fill stays for a session that waits on a prompt.
  must(cardOf("e-run").props.background !== "#FF9F0A26" && cardOf("e-ask").props.background === "#FF9F0A26", "the fill does not tell a step from a prompt");
  const marks = subtree(cardOf("e-run")).filter((n) => n.props.size === 7);
  must(marks.length === 1 && marks[0].props.fill === ORANGE, "the dot of a step for the owner is not orange: " + JSON.stringify(marks.map((n) => n.props.fill)));
});
check("a run card copies its exact command and runs nothing; a cut step without one has no Copy", () => {
  const copy = (n) => subtree(cardOf(n)).filter((x) => x.props.text === "Copy");
  must(copy("e-run").length === 1, "the run card with a cmd field has no Copy button");
  must(copy("e-run")[0].props.help === "copies: gh pr merge 7", "the Copy hover does not show the exact command: " + JSON.stringify(copy("e-run")[0].props.help));
  must(copy("e-cut").length === 0 && copy("e-decide").length === 0 && copy("e-ask").length === 0, "a card without an exact command has a Copy button");
  const before = cmuxCalls().length;
  tap(copy("e-run")[0]);
  must(clipboard[clipboard.length - 1] === "gh pr merge 7", "Copy wrote " + JSON.stringify(clipboard[clipboard.length - 1]));
  must(cmuxCalls().length === before, "Copy made a cmux call");
});
check("the head counts both kinds of wait, and each session once; the you chip stays as it was", () => {
  must(withText((t) => t === "4 need you").length === 1, "no head count \"4 need you\"");
  // 6 sessions: a step for the owner is in "need you", so it is not in "idle" too.
  must(withText((t) => t === "2 idle").length === 1, "the head counts a session twice: " + withText((t) => / idle$/.test(t)).map((n) => n.props.text).join(" | "));
  const you = withText((t) => t === "you").find((x) => parentOf(x.id)?.children.map(node).some((m) => m?.props.text === "4"));
  must(you, "the you chip does not count the 4 sessions whose step is yours");
  // The head count taps into the needs filter, which shows both kinds.
  tap(withText((t) => t === "4 need you")[0]);
  for (const n of ["e-ask", "e-run"]) must(withText((t) => t === "[" + n + "]").length >= 1, n + " is not under the needs filter");
  must(withText((t) => t === "[e-lead]").length === 0, "e-lead shows under the needs filter");
  tap(withText((t) => t === "4 need you")[0]);
});
// Seen on a real Mac: a band said "1 · 1 above" with nothing under it, and the owner read that as a session that is missing.
check("a session that stands above leaves one dim line in its group: it says where the session is, and a click opens its tab", () => {
  ctx.__setData("workspaces", JSON.stringify(ownerData()));
  const texts = () => reachable().map((n) => n.props.text);
  const line = (n) => withText((t) => t === "↑ " + n);
  const why = (n) => texts()[texts().indexOf("↑ " + n) + 1];
  for (const n of ["e-decide", "e-ask", "e-cut", "e-run"]) {
    must(line(n).length === 1 && line(n)[0].props.color === META && why(n) === " · needs you", n + " has no dim line in its group: " + textOf());
    must(withText((t) => t === "[" + n + "]").length === 1, n + " shows a second row, not a line");
  }
  must(!line("e-kids").length && !line("e-lead").length, "a session that stands in its group has the line too");
  // The line stands where the row would be: under the band, in the order of the tabs.
  const at = ["6 · 4 above", "↑ e-decide", "↑ e-ask", "↑ e-cut", "↑ e-run", "[e-kids]"].map((t) => texts().indexOf(t));
  must(at.every((x, i) => x >= 0 && (!i || x > at[i - 1])), "the order: " + at.join(" "));
  must(withText((t) => t === "4 need you").length === 1 && withText((t) => t === "2 idle").length === 1, "the lines change the head counts");
  const before = cmuxCalls().length;
  tap(tapTarget(line("e-ask")[0]));
  const calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "surface.focus" && calls[0].params.surface_id === "SF-2" && calls[0].params.workspace_id === "ws-owner", "the tap: " + JSON.stringify(calls));
  // A pinned session stands above too, and a folded group hides its lines with its rows.
  const pinned = ownerData();
  pinned[0].description += " | @pin: e-lead";
  ctx.__setData("workspaces", JSON.stringify(pinned));
  must(line("e-lead").length === 1 && why("e-lead") === " · pinned", "a pinned session has no line: " + textOf());
  tap(withText((t) => t === "▾")[0]);
  must(!texts().some((t) => String(t).startsWith("↑ e-")), "a folded group shows the lines");
  tap(withText((t) => t === "▸")[0]);
  ctx.__setData("workspaces", JSON.stringify(ownerData()));
});
check("the view by state shows a step for the owner in NEEDS YOU only; a card that turns into run gets Copy", () => {
  tap(withText((t) => t === "By state")[0]);
  must(withText((t) => t === "[e-run]").length === 1 && withText((t) => t === "[e-lead]").length === 1, "e-run is not in one section only");
  tap(withText((t) => t === "Sessions")[0]);
  ctx.__setData("workspaces", JSON.stringify(ownerData({ "e-decide": "next you run the release · cmd make release" })));
  const copy = subtree(cardOf("e-decide")).filter((x) => x.props.text === "Copy");
  must(copy.length === 1, "the card did not gain Copy when its step became run");
  tap(copy[0]);
  must(clipboard[clipboard.length - 1] === "make release", "Copy wrote " + JSON.stringify(clipboard[clipboard.length - 1]));
  // A line end inside the command would run it on paste: no Copy then.
  ctx.__setData("workspaces", JSON.stringify(ownerData({ "e-run": "next you run the merge command · cmd gh pr merge 7\nrm -rf x" })));
  must(subtree(cardOf("e-run")).filter((x) => x.props.text === "Copy").length === 0, "a command with a line end has a Copy button");
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});
// The owner answers most steps within an hour. The few waits of more than a day stood on top, as the longest wait is first.
const DAY = 86400;
const oldWaits = (over = {}) => { const d = ownerData(over); for (const a of d[0].agents) { if (a.id === "e-run") a.lastActivityAt = EPOCH - 4 * DAY; if (a.id === "e-cut") a.lastActivityAt = EPOCH - DAY - 60; } return d; };
check("a step that starts with a contraction keeps its first word", () => {
  ctx.__setData("workspaces", JSON.stringify(ownerData({ "e-run": "next you'll run the tests" })));
  must(rowText("e-run").includes("you'll run the tests"), "the step lost a part of a word: " + rowText("e-run").join(" | "));
});
check("a wait of more than a day leaves the cards for one line, stays in its group, and is a card again on a click, a filter or a search", () => {
  ctx.__setData("workspaces", JSON.stringify(oldWaits()));
  const line = () => withText((t) => t === "2 older than a day");
  const once = () => ["e-ask", "e-decide", "e-run", "e-cut"].every((n) => withText((t) => t === "[" + n + "]").length === 1);
  must(line().length === 1 && once(), "no line for the 2 old waits, or a session shows twice or not at all");
  must(isCard("e-ask") && isCard("e-decide") && !isCard("e-run") && !isCard("e-cut"), "an old wait is still a card, or a new one is not");
  must(withText((t) => t === "4 need you").length === 1 && withText((t) => t === "6 · 2 above").length === 1, "the head does not count the old waits, or the band counts them as above");
  tap(tapTarget(line()[0]));
  must(line().length === 1 && once() && isCard("e-run") && isCard("e-cut") && withText((t) => t === "6 · 4 above").length === 1, "a click did not open the old waits");
  must(rowText("e-run").includes("4d") && rowText("e-cut").includes("1d"), "an old card does not give its wait in days");
  tap(tapTarget(line()[0]));
  must(!isCard("e-run") && once(), "a second click did not close them");
  tap(withText((t) => t === "4 need you")[0]);
  must(line().length === 0 && once() && isCard("e-run"), "the needs filter leaves an old wait behind the line");
  tap(withText((t) => t === "4 need you")[0]);
  const field = reachable().find((n) => n.type === "textfield" && n.props.placeholder === "Search agents");
  ctx.__dispatch(field.id, "edit", JSON.stringify({ text: "e-run" }));
  must(line().length === 0 && withText((t) => t === "[e-run]").length === 1 && isCard("e-run"), "a search does not show an old wait as a card");
  ctx.__dispatch(field.id, "edit", JSON.stringify({ text: "" }));
  // Just under a day is not older than a day.
  const d = oldWaits();
  for (const a of d[0].agents) if (a.id === "e-cut") a.lastActivityAt = EPOCH - DAY + 60;
  ctx.__setData("workspaces", JSON.stringify(d));
  must(withText((t) => t === "1 older than a day").length === 1 && isCard("e-cut"), "a wait of less than a day counts as older than a day");
});
check("details and subagents open under a card, and a session that waits and has a pin shows once", () => {
  ctx.__setData("workspaces", JSON.stringify(ownerData({ "e-ask": "waits permission prompt · sub 1/2: Lint rules" })));
  tap(subtree(cardOf("e-ask")).find((n) => n.props.text === "›"));
  mustContain(textOf(), "Needs input for 5m");
  tap(subtree(cardOf("e-ask")).find((n) => /^▸\d/.test(n.props.text ?? "")));
  mustContain(textOf(), "Lint rules");
  tap(subtree(cardOf("e-ask")).find((n) => /^▾\d/.test(n.props.text ?? "")));
  tap(subtree(cardOf("e-ask")).find((n) => n.props.text === "⌄"));
  const d = ownerData();
  d[0].description += " | @pin: e-run";
  ctx.__setData("workspaces", JSON.stringify(d));
  must(withText((t) => t === "[e-run]").length === 1 && isCard("e-run") && withText((t) => t === "PINNED").length === 0, "a pinned session that waits is not in NEEDS YOU only");
});
check("the word that the last reply starts with is a pill after the turn ended, never while it works, and never the model", () => {
  const said = (...words) => ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-said", title: "ignored", directory: "/work/words", color: "#336699", selected: true, unread: 0,
    description: ["/work/words", "@home: " + HOME, ...words.map((x, i) => "s-" + i + ": sonnet · said " + x)].join(" | "),
    tabs: words.map((x, i) => tab(i + 1, "[s-" + i + "] t", { id: E(i + 1) })),
    agents: words.map((x, i) => agent("s-" + i, E(i + 1), i === 3 ? "working" : "idle", "claude")), prs: [],
  }]));
  said("done", "not done", "blocked", "done", "hello");
  const pill = (n) => subtree(cardOf(n)).filter((x) => x.props.cornerRadius === 4 && x.props.text).map((x) => [x.props.text, x.props.color]);
  must(JSON.stringify([0, 1, 2, 3, 4].map((i) => pill("s-" + i))) === JSON.stringify([[["done", "#30D158"]], [["not done", YELLOW]], [["blocked", YELLOW]], [], []]),
    "pills: " + JSON.stringify([0, 1, 2, 3, 4].map((i) => pill("s-" + i))));
  must(withText((t) => /hello|^said/.test(t)).length === 0, "a word that is no state shows, or stands as the model");
});
check("the compaction pill shows from 10; below it the details give the count and no advice", () => {
  const data = (n) => JSON.stringify([{ id: "ws-comp", title: "ignored", directory: "/work/comp", color: "#336699", selected: true, unread: 0,
    description: "/work/comp | @home: " + HOME + " | c-1: sonnet · comp " + n, tabs: [tab(1, "[c-1] t", { id: E(9) })], agents: [agent("c-1", E(9), "idle", "claude")], prs: [] }]);
  ctx.__setData("workspaces", data(9));
  tap(subtree(cardOf("c-1")).find((n) => n.props.text === "›"));
  must(withText((t) => /^⟳/.test(t)).length === 0 && withText((t) => t === "9×").length === 1 && !textOf().includes("compacted often"), "9 compactions, which is usual, read as a problem");
  ctx.__setData("workspaces", data(10));
  must(withText((t) => t === "⟳10").some((n) => n.props.color === YELLOW), "no yellow pill at 10 compactions");
  mustContain(textOf(), "compacted often: start a fresh session");
  tap(subtree(cardOf("c-1")).find((n) => n.props.text === "⌄"));
});
check("a title without the host text of the tool; long times in days and hours; no time on a tab that cmux has no record of", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-host", title: "ignored", directory: "/work/host", color: "#336699", selected: true, unread: 0,
    description: ["/work/host", "@home: " + HOME, "t-1: sonnet · title Fix the login form", "t-2: sonnet", "t-4: sonnet", E(3) + ": ended · sess not-an-id · dir /tmp/x"].join(" | "),
    tabs: [tab(1, "[t-1] [my-mac-of-demo] Claude Code", { id: E(1) }), tab(2, "[t-2] [a-b] Review the diff", { id: E(2) }), tab(3, "[t-3 ended] Old work", { id: E(3) }), tab(4, "[t-4] [fix-the-login-form] now", { id: E(4) })],
    agents: [agent("t-1", E(1), "working", "claude", { sinceEpoch: EPOCH - 3 * DAY - 15 * 3600 }), agent("t-2", E(2), "idle", "claude"), agent("t-4", E(4), "idle", "claude")], prs: [],
  }]));
  must(withText((t) => t.includes("my-mac-of-demo")).length === 0 && rowText("t-1").includes("Fix the login form"), "the host text shows, or the session title does not replace it: " + rowText("t-1").join(" | "));
  must(rowText("t-2").includes("[a-b] Review the diff"), "a short part in brackets that the owner wrote was dropped: " + rowText("t-2").join(" | "));
  must(rowText("t-4").includes("[fix-the-login-form] now"), "a long part in brackets that the owner wrote was dropped: " + rowText("t-4").join(" | "));
  must(rowText("t-1").includes("3d 15h"), "87 hours do not read 3d 15h: " + rowText("t-1").join(" | "));
  must(!rowText("t-3 ended").some((t) => /^\d+[smhd]/.test(t)), "a tab with no record has a time: " + rowText("t-3 ended").join(" | "));
});
check("two sessions of one tool with the same id from cmux have a row each, and open their details one at a time", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-twin", title: "ignored", directory: "/work/twin", color: "#336699", selected: true, unread: 0, description: "/work/twin | w-1: sonnet · tok 1000 | w-2: sonnet · tok 2000",
    tabs: [tab(1, "[w-1] t", { id: E(1) }), tab(2, "[w-2] t", { id: E(2) })], agents: [agent("same", E(1), "idle", "claude"), agent("same", E(2), "idle", "claude")], prs: [],
  }]));
  must(cardOf("w-1") && cardOf("w-2"), "one of the two has no row");
  tap(subtree(cardOf("w-1")).find((n) => n.props.text === "›"));
  must(withText((t) => t === "⌄").length === 1 && withText((t) => t === "›").length === 1, "a click opened the details of both");
  tap(withText((t) => t === "⌄")[0]);
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});
// A workspace that began with no description: label-tabs.py left only its own parts there, so the text starts
// with "| ". The group must take the folder name, not that label text.
const B = (n) => "DDDDDDDD-0000-0000-0000-00000000000" + n;
check("a workspace whose description holds no folder is named by its folder, not by the label text", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", description: "| b-one: sonnet · $1.00", color: "#336699", selected: true, unread: 0,
    tabs: [tab(1, "[b-one] t", { id: B(1), focused: true })], agents: [agent("b-one", B(1), "idle", "claude")], prs: [],
  }]));
  must(withText((t) => t === "bare").length >= 1, "the group is not named \"bare\"");
  must(withText((t) => t.startsWith("| b-one")).length === 0, "the label text shows as a group name");
  // The one row of the group: its model is on the band, its cost on the row.
  must(withText((t) => t === "sonnet").length >= 1 && rowText("b-one").includes("$1.00"), "the session lost its fields: " + rowText("b-one").join(" | "));
});
check("a tab title that the shell left (user@host, or a start command with a variable) is not shown as the work", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", description: "/work/bare | b-two: sonnet · title Fix the login form", color: "#336699", selected: true, unread: 0,
    tabs: [tab(1, "[b-one] me@my-laptop: ~/work", { id: B(2), focused: true }), tab(2, "[b-two] TOOL_HOME=~/.tool-x tool", { id: B(3) }), tab(3, "[b-three] Review the diff", { id: B(4) })],
    agents: [agent("b-one", B(2), "idle", "claude"), agent("b-two", B(3), "idle", "claude"), agent("b-three", B(4), "idle", "claude")], prs: [],
  }]));
  must(withText((t) => /my-laptop|TOOL_HOME/.test(t)).length === 0, "a shell title shows on a row");
  must(rowText("b-two").includes("Fix the login form"), "the session title does not replace the start command: " + rowText("b-two").join(" | "));
  must(rowText("b-three").includes("Review the diff"), "a real tab title was dropped");
});
// The start menu of a group: its items come from the tools and accounts in "@limits", never from a list in the panel.
// The fixture mixes the 7-part items of the current watcher (reset epoch last, an empty account before it) with
// 5- and 6-part items: an account with a reset time once dropped out of the menu.
check("the group menu starts a plain terminal first, then each tool with each account, by a fixed command", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: true, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "@primary: main", "@limits: claude,week,4,Sat 09:39,1799999300,,1794700000;claude,5h,7,12:00,1799999300,work,1794700000;claude,,,,0,work;codex,,,,0;codex,,,,0,team;grok,,,,0;agy,,,,0", "b-one: sonnet"].join(" | "),
    tabs: [tab(1, "[b-one] t", { id: B(5), focused: true })], agents: [agent("b-one", B(5), "idle", "claude")], prs: [],
  }]));
  const want = ["New Terminal", "New Claude", "main  \u2605 default", "work", "New Codex", "team", "New Grok", "New Antigravity", "Add Account", "Claude…", "Codex…", "Grok…"];
  const once = [...new Set(withText((t) => want.includes(t)).map((n) => n.props.text))];
  must(JSON.stringify(once) === JSON.stringify(want), "menu items: " + JSON.stringify(once));
  must(withText((t) => t.endsWith("Antigravity…")).length === 0, "a tool with no account support got an add item");
  let before = cmuxCalls().length;
  tap(withText((t) => t === "team")[0]);
  let calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "surface.create" && calls[0].params.workspace_id === "ws-bare", "got " + JSON.stringify(calls));
  must(calls[0].params.initial_command === "\"$SHELL\" -lic 'AGENT_ACCOUNT=team \"$HOME/.config/cmux/scripts/agent-run.sh\" codex; exec env ${ZDOTDIR:+\"CMUX_ZSH_ZDOTDIR=$ZDOTDIR\"} ${CMUX_SHELL_INTEGRATION_DIR:+\"ZDOTDIR=$CMUX_SHELL_INTEGRATION_DIR\"} \"$SHELL\" -l'", "command: " + calls[0].params.initial_command);
  before = cmuxCalls().length;
  tap(withText((t) => t.endsWith("Codex…"))[0]);
  calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].params.initial_command === "\"$SHELL\" -lic 'printf \"New Codex account name (a-z, 0-9, -): \"; read -r n; \"$HOME/.config/cmux/scripts/agents-account-add.sh\" codex \"$n\"; exec env ${ZDOTDIR:+\"CMUX_ZSH_ZDOTDIR=$ZDOTDIR\"} ${CMUX_SHELL_INTEGRATION_DIR:+\"ZDOTDIR=$CMUX_SHELL_INTEGRATION_DIR\"} \"$SHELL\" -l'", "add command: " + JSON.stringify(calls));
  before = cmuxCalls().length;
  tap(withText((t) => t === "New Grok")[0]);
  calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].params.initial_command === "\"$SHELL\" -lic 'AGENT_ACCOUNT=main \"$HOME/.config/cmux/scripts/agent-run.sh\" grok; exec env ${ZDOTDIR:+\"CMUX_ZSH_ZDOTDIR=$ZDOTDIR\"} ${CMUX_SHELL_INTEGRATION_DIR:+\"ZDOTDIR=$CMUX_SHELL_INTEGRATION_DIR\"} \"$SHELL\" -l'", "grok command: " + JSON.stringify(calls));
  before = cmuxCalls().length;
  tap(withText((t) => t === "New Terminal")[0]);
  calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "surface.create" && !("initial_command" in calls[0].params), "a plain terminal got a command: " + JSON.stringify(calls));
});
// Closing tabs: each close is behind a second, named "Yes, close ..." item, so one stray click closes nothing.
check("Close finished lists idle sessions only (not the open one, not pinned, not working) and closes after Yes", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: true, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "@pin: b-pin", "b-open: sonnet", "b-done: sonnet", "b-busy: sonnet", "b-pin: sonnet"].join(" | "),
    tabs: [tab(1, "[b-open] t", { id: B(1), focused: true }), tab(2, "[b-done] t", { id: B(2) }), tab(3, "[b-busy] t", { id: B(3) }), tab(4, "[b-pin] t", { id: B(4) })],
    agents: [agent("b-open", B(1), "idle", "claude"), agent("b-done", B(2), "idle", "claude"), agent("b-busy", B(3), "working", "claude"), agent("b-pin", B(4), "idle", "claude")], prs: [],
  }]));
  must(withText((t) => t === "Close Finished Tabs (1)").length === 1, "no Close finished (1): " + JSON.stringify(withText((t) => t.startsWith("Close")).map((n) => n.props.text)));
  const yes = withText((t) => t === "Yes, close b-done");
  must(yes.length >= 2, "b-done has no Yes item in the group menu and its row menu");
  must(withText((t) => t === "Yes, close all 1: b-done").length === 1, "no Close all confirm item");
  // The submenu titles do nothing on their own.
  let before = cmuxCalls().length;
  tap(withText((t) => t === "Close Finished Tabs (1)")[0]);
  for (const n of withText((t) => t === "Close Tab")) tap(n);
  must(cmuxCalls().slice(before).every((c) => c.method !== "surface.close"), "a submenu title closed a tab");
  before = cmuxCalls().length;
  tap(withText((t) => t === "Yes, close all 1: b-done")[0]);
  const calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "surface.close" && calls[0].params.surface_id === "SF-2" && calls[0].params.workspace_id === "ws-bare" && String(calls[0].params.force) === "true", "close calls (force is needed for a tab with a running process): " + JSON.stringify(calls));
  // Every session row has its own Close tab, the open one too: the owner chose it by hand.
  must(withText((t) => t === "Yes, close b-open").length === 1 && withText((t) => t === "Yes, close b-busy (working)").length === 1, "a row has no Close tab");
});
// Approve once was removed (2026-11-18): in cmux its key never reached the tab, and the click failed with no sign.
// A permission prompt is answered in the tab itself.
check("a row that waits on a permission prompt has no Approve item", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: true, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "b-ask: sonnet · waits permission prompt"].join(" | "),
    tabs: [tab(1, "[b-ask] t", { id: B(1) })], agents: [agent("b-ask", B(1), "needs_input", "claude")], prs: [],
  }]));
  // The only "approve" text is the cue that the panel approves nothing; past 10 minutes it shows, and still no item.
  const approveText = () => withText((t) => /approve/i.test(t.replace(/no auto-approve/g, "")));
  must(approveText().length === 0, "an Approve item shows");
  ctx.__setData("clock", JSON.stringify({ epoch: EPOCH + 600 }));
  must(withText((t) => t === "permission prompt · allow or deny in its tab · no auto-approve").length === 1, "no no-auto-approve cue past 10 minutes");
  must(approveText().length === 0, "an Approve item shows past 10 minutes");
  ctx.__setData("clock", JSON.stringify({ epoch: EPOCH }));
});
// Send /compact cannot be undone, so it asks first; the Close Tab item says when a session is busy or cannot come back.
check("Send /compact asks first and Close Tab names a busy or non-resumable session", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: true, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "b-idle: sonnet", "b-cx: x"].join(" | "),
    tabs: [tab(1, "[b-idle] t", { id: B(1) }), tab(2, "[b-cx] t", { id: B(2) })],
    agents: [agent("b-idle", B(1), "idle", "claude"), agent("b-cx", B(2), "working", "codex")], prs: [],
  }]));
  let before = cmuxCalls().length;
  for (const n of withText((t) => t === "Send /compact")) tap(n);
  must(cmuxCalls().length === before, "the Send /compact title alone typed into the tab");
  tap(withText((t) => t === "Yes, send to b-idle")[0]);
  const calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "surface.send_text" && calls[0].params.text === "/compact\n", "compact calls: " + JSON.stringify(calls));
  must(withText((t) => t.startsWith("Yes, close b-idle (")).length === 0 && withText((t) => t === "Yes, close b-idle").length >= 1, "an idle Claude row got a note");
  must(withText((t) => t === "Yes, close b-cx (working, cannot resume)").length === 1, "the Codex row does not say it is busy and cannot resume");
});
check("an account name that is not plain (it could carry shell text) gives no menu item", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: true, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "@limits: claude,,,,0,a;rm -rf x;codex,,,,0,$(id);claude,,,,0,ok-1", "b-one: sonnet"].join(" | "),
    tabs: [tab(1, "[b-one] t", { id: B(5), focused: true })], agents: [agent("b-one", B(5), "idle", "claude")], prs: [],
  }]));
  const once = [...new Set(withText((t) => ["a", "ok-1", "$(id)", "x"].includes(t) || t.endsWith("Terminal")).map((n) => n.props.text))];
  must(JSON.stringify(once) === JSON.stringify(["New Terminal", "a", "ok-1"]), "menu items: " + JSON.stringify(once));
});

// Start profiles: "@profiles" gives names only. An account becomes a submenu "normal" + names, and a name reaches the
// shell only as AGENT_PROFILE=<plain name>; agent-run.sh reads the arguments from the user's own file.
check("a start profile nests under the account and starts with AGENT_PROFILE; a name that is not plain gives no item", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: true, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "@limits: claude,,,,0;codex,,,,0,team", "@profiles: claude=sandbox,$(id),normal,A b;agy=x;codex=ro", "b-one: sonnet"].join(" | "),
    tabs: [tab(1, "[b-one] t", { id: B(5), focused: true })], agents: [agent("b-one", B(5), "idle", "claude")], prs: [],
  }]));
  const once = [...new Set(withText((t) => ["New Claude", "New Codex", "normal", "sandbox", "ro", "$(id)", "A b", "x"].includes(t)).map((n) => n.props.text))];
  must(JSON.stringify(once) === JSON.stringify(["New Claude", "normal", "sandbox", "New Codex", "ro"]), "menu items: " + JSON.stringify(once));
  const run = (label, i = 0) => { const before = cmuxCalls().length; tap(withText((t) => t === label)[i]); return cmuxCalls().slice(before); };
  const cmd = (inner) => "\"$SHELL\" -lic '" + inner + "; exec env ${ZDOTDIR:+\"CMUX_ZSH_ZDOTDIR=$ZDOTDIR\"} ${CMUX_SHELL_INTEGRATION_DIR:+\"ZDOTDIR=$CMUX_SHELL_INTEGRATION_DIR\"} \"$SHELL\" -l'";
  let calls = run("sandbox");
  must(calls.length === 1 && calls[0].params.initial_command === cmd('AGENT_PROFILE=sandbox "$HOME/.config/cmux/scripts/agent-run.sh" claude'), "sandbox: " + JSON.stringify(calls));
  calls = run("ro");
  must(calls.length === 1 && calls[0].params.initial_command === cmd('AGENT_PROFILE=ro AGENT_ACCOUNT=team "$HOME/.config/cmux/scripts/agent-run.sh" codex'), "ro: " + JSON.stringify(calls));
  calls = run("normal");
  must(calls.length === 1 && calls[0].params.initial_command === cmd('"$HOME/.config/cmux/scripts/agent-run.sh" claude'), "normal: " + JSON.stringify(calls));
});

// A session that runs with a start profile: "profile sandbox" from the watcher puts a shield before the name.
check("a session with a start profile has a shield before its name; a field that is not plain gives none", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: true, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "b-sb: sonnet · profile sandbox", "b-no: sonnet", "b-bad: sonnet · profile $(id)"].join(" | "),
    tabs: [tab(1, "[b-sb] t", { id: B(1) }), tab(2, "[b-no] t", { id: B(2) }), tab(3, "[b-bad] t", { id: B(3) })],
    agents: [agent("b-sb", B(1), "idle", "claude"), agent("b-no", B(2), "idle", "claude"), agent("b-bad", B(3), "idle", "claude")], prs: [],
  }]));
  must(withText((t) => t === "\u26E8 [b-sb]").length >= 1, "no shield on b-sb: " + JSON.stringify(withText((t) => /b-sb/.test(t)).map((n) => n.props.text)));
  must(withText((t) => t === "\u26E8 [b-no]" || t === "\u26E8 [b-bad]").length === 0, "a session without a plain profile got a shield");
});

// What every row of a group shares moves to the band: the account when all rows have it, the model most rows use.
check("a group whose rows share an account and a model names both once on its band, and the rows leave them out", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: true, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "g-1: opus · acct team · $1.00", "g-2: opus · acct team · $2.00", "g-3: sonnet · acct team"].join(" | "),
    tabs: [tab(1, "[g-1] t", { id: B(1) }), tab(2, "[g-2] t", { id: B(2) }), tab(3, "[g-3] t", { id: B(3) })],
    agents: [agent("g-1", B(1), "idle", "claude"), agent("g-2", B(2), "idle", "claude"), agent("g-3", B(3), "idle", "claude")], prs: [],
  }]));
  must(withText((t) => t === "team").some((n) => n.props.cornerRadius !== 4), "the band does not name the shared account");
  must(!withText((t) => t === "team").some((n) => n.props.cornerRadius === 4), "a row still has the shared account pill");
  must(withText((t) => t === "opus").length === 1, "the usual model is not named once (on the band)");
  must(rowText("g-3").includes("sonnet"), "a row with another model does not name it");
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

check("mixed accounts leave the band and return to the rows; a model tie names no model on the band", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: true, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "m-1: opus · acct team", "m-2: opus · acct team", "m-3: sonnet · acct solo", "m-4: sonnet · acct team"].join(" | "),
    tabs: [1, 2, 3, 4].map((k) => tab(k, "[m-" + k + "] t", { id: B(k) })),
    agents: [1, 2, 3, 4].map((k) => agent("m-" + k, B(k), "idle", "claude")), prs: [],
  }]));
  // The band names an account in a 10 pt text with no pill shape; the filter chips above use 11 pt.
  must(!withText((t) => t === "team" || t === "solo").some((n) => n.props.font === 10 && n.props.cornerRadius !== 4), "the band names an account that not every row has");
  must(withText((t) => t === "solo").some((n) => n.props.cornerRadius === 4), "m-3 lost its account pill");
  must(withText((t) => t === "opus").length === 2 && withText((t) => t === "sonnet").length === 2, "with a 2 to 2 tie every row must name its own model");
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

// Workspaces with no session fold into one line at the end; two workspaces in one folder get a number.
check("two or more empty workspaces fold into one line that opens on a click; a repeated group name gets a number", () => {
  const empty = (id, dir) => ({ id, title: "ignored", directory: dir, description: dir, color: "#336699", selected: false, unread: 0, tabs: [], agents: [], prs: [] });
  ctx.__setData("workspaces", JSON.stringify([
    { ...empty("ws-a", "/work/same"), selected: true, description: ["/work/same", "@home: " + HOME, "e-1: opus"].join(" | "),
      tabs: [tab(1, "[e-1] t", { id: B(1) })], agents: [agent("e-1", B(1), "idle", "claude")] },
    empty("ws-b", "/work/same"), empty("ws-c", "/work/other"),
  ]));
  must(withText((t) => t === "2 idle workspaces").length === 1, "the empty workspaces did not fold into one line");
  must(withText((t) => t === "other" || t === "same 2").length === 0, "a folded workspace still shows its own line");
  must(withText((t) => t === "same").length === 1, "the workspace with a session lost its band");
  tap(parentOf(withText((t) => t === "2 idle workspaces")[0].id));
  must(withText((t) => t === "same 2").length === 1 && withText((t) => t === "other").length === 1, "a click did not open the idle workspaces, or the repeated name has no number");
  tap(parentOf(withText((t) => t === "2 idle workspaces")[0].id));
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

// Seen on a real Mac: two ended sessions stood in a workspace that the panel called idle, and nothing said so.
check("an idle workspace says how many ended sessions its tabs hold", () => {
  const ws = (id, dir, over) => ({ id, title: "ignored", directory: dir, description: dir, color: "#336699", selected: false, unread: 0, tabs: [], agents: [], prs: [], ...over });
  ctx.__setData("workspaces", JSON.stringify([ws("ws-d", "/work/plain", { selected: true }),
    ws("ws-e", "/work/held", { tabs: [tab(1, "[h-1 ended] t", { id: B(1) }), tab(2, "[h-2 ended] t", { id: B(2) })],
      // One with a cmux record (and a helper run in the same tab), one that only the watcher knows.
      agents: [agent("h-1", B(1), "ended", "claude", { lastActivityAt: EPOCH - 86400 }), agent("h-1b", B(1), "ended", "claude", { lastActivityAt: EPOCH - 90000 })],
      description: "/work/held | " + B(2) + ": ended · sess 11111111-2222-3333-4444-555555555555 · gone · safe" })]));
  const fold = () => parentOf(withText((t) => t === "2 idle workspaces")[0].id);
  tap(fold());
  const notes = withText((t) => /^\d+ ended$/.test(t));
  must(notes.length === 1 && notes[0].props.text === "2 ended" && subtree(parentOf(notes[0].id)).some((n) => n.props.text === "held"),
    "the idle line: " + notes.map((n) => n.props.text).join(" | "));
  tap(fold());
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

check("the new mark keeps its own width on one line, so a full row cannot squeeze it into one letter a line", () => {
  const marks = withText((t) => t === "new");
  must(marks.length >= 1 && marks.every((n) => n.props.fixedSize === true && n.props.lineLimit === 1), "a new mark can wrap");
});

check("a cmd field is kept apart and never shows as the model", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-cmd", title: "ignored", directory: "/work/cmd", color: "#336699", selected: false, unread: 0,
    description: ["/work/cmd", "@home: " + HOME, "n-1: opus · next you run make sample · cmd make sample"].join(" | "),
    tabs: [tab(1, "[n-1] t", { id: B(1) })], agents: [agent("n-1", B(1), "idle", "claude")], prs: [],
  }]));
  must(withText((t) => /cmd make sample/.test(t)).length === 0, "the cmd field shows as text: " + rowText("n-1").join(" | "));
  must(withText((t) => /opus|Opus/.test(t)).length >= 1, "the model is gone: " + rowText("n-1").join(" | "));
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

check("after state words the next step says next itself, and no bare next label stands before the state", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: false, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "n-1: opus · next the lead merges"].join(" | "),
    tabs: [tab(1, "[n-1] t", { id: B(1), hasUnread: true })], agents: [agent("n-1", B(1), "idle", "claude")], prs: [],
  }]));
  must(withText((t) => t === "finished · not seen · next the lead merges").length === 1, "the line is not \"finished · not seen · next the lead merges\": " + rowText("n-1").join(" | "));
  must(withText((t) => t === "next").length === 0, "a bare next label stands before the state words");
  // A seen row has no state words, so the bare label stays at the start of the line.
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: false, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "n-1: opus · next the lead merges"].join(" | "),
    tabs: [tab(1, "[n-1] t", { id: B(1) })], agents: [agent("n-1", B(1), "idle", "claude")], prs: [],
  }]));
  must(withText((t) => t === "next").length === 1 && withText((t) => t === "the lead merges").length === 1, "a seen row lost its bare next label: " + rowText("n-1").join(" | "));
  // Line 2 shows that short next step in full, so the details do not repeat it.
  tap(withText((t) => t === "›")[0]);
  must(withText((t) => t === "the lead merges").length === 1, "the details repeat a next step that line 2 shows in full");
  must(withText((t) => t === "tokens" || t === "folder").length >= 1, "the details did not open");
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

check("a tool from @tools gets a flat item with a neutral dot and starts by its command word", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: true, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "@limits: claude,,,,0;grok,,,,0", "@tools: gemini=gemini=Gemini CLI;kiro=kiro-cli=Kiro CLI", "b-one: sonnet"].join(" | "),
    tabs: [tab(1, "[b-one] t", { id: B(5), focused: true })], agents: [agent("b-one", B(5), "idle", "claude")], prs: [],
  }]));
  const want = ["New Terminal", "New Claude", "New Grok", "New Gemini CLI", "New Kiro CLI"];
  const once = [...new Set(withText((t) => want.includes(t)).map((n) => n.props.text))];
  must(JSON.stringify(once) === JSON.stringify(want), "menu items: " + JSON.stringify(once));
  const before = cmuxCalls().length;
  tap(withText((t) => t === "New Kiro CLI")[0]);
  const calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "surface.create" && calls[0].params.initial_command === "\"$SHELL\" -lic 'kiro-cli; exec env ${ZDOTDIR:+\"CMUX_ZSH_ZDOTDIR=$ZDOTDIR\"} ${CMUX_SHELL_INTEGRATION_DIR:+\"ZDOTDIR=$CMUX_SHELL_INTEGRATION_DIR\"} \"$SHELL\" -l'", "command: " + JSON.stringify(calls));
});
check("a tool in @tools with a command, id or label that is not plain gives no menu item", () => {
  const bad = ["a=$(id)=Aaa", "b=a;b=Bbb", "c=../x=Ccc", "d=x y=Ddd", "e=ok=$(id)", "f=ok=Fff`x`", "claude=ok=Claude2", "G=ok=Ggg", "h=ok=Hhh=extra", "i=1x=Iii", "j=" + "x".repeat(25) + "=Jjj"];
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: true, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "@limits: claude,,,,0", "@tools: " + [...bad, "good=good-1=Good One"].join(";"), "b-one: sonnet"].join(" | "),
    tabs: [tab(1, "[b-one] t", { id: B(5), focused: true })], agents: [agent("b-one", B(5), "idle", "claude")], prs: [],
  }]));
  const once = [...new Set(withText((t) => t === "New Claude" || t === "New Good One" || /^(New )?(Aaa|Bbb|Ccc|Ddd|\$\(id\)|Fff.*|Claude2|Ggg|Hhh.*|Iii|Jjj)$/.test(t)).map((n) => n.props.text))];
  must(JSON.stringify(once) === JSON.stringify(["New Claude", "New Good One"]), "menu items: " + JSON.stringify(once));
});

// "Open Config": the files come from "@cfg" (user level) and "@proj" (project) in the descriptions. The command is fixed
// text and a path of plain parts from a fixed table of names; anything else gives no item.
const cfgData = (...parts) => ctx.__setData("workspaces", JSON.stringify([{
  id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: true, unread: 0,
  description: ["/work/bare", "@home: " + HOME, "@limits: claude,,,,0", ...parts, "b-one: sonnet"].join(" | "),
  tabs: [tab(1, "[b-one] t", { id: B(5), focused: true })], agents: [agent("b-one", B(5), "idle", "claude")], prs: [],
}]));
const cfgLabels = () => [...new Set(withText((t) => /^(Claude|Codex|OpenCode|Grok|Gemini CLI|Project) · /.test(t)).map((n) => n.props.text))];
const editorCommand = (rel) => "\"$SHELL\" -lic 'sh -c \"${EDITOR:-vi} \\\"\\$1\\\"\" sh \"$HOME/" + rel + "\"; exec env ${ZDOTDIR:+\"CMUX_ZSH_ZDOTDIR=$ZDOTDIR\"} ${CMUX_SHELL_INTEGRATION_DIR:+\"ZDOTDIR=$CMUX_SHELL_INTEGRATION_DIR\"} \"$SHELL\" -l'";
check("with no @cfg and no @proj there is no Open config menu", () => {
  cfgData();
  must(withText((t) => t === "Open Config").length === 0, "an Open config menu shows with no file");
});
check("Open config lists the user files by tool and the project files, and opens one in the editor by a fixed command", () => {
  cfgData("@cfg: claude,,.claude,settings.json;claude,work,.claude-work,settings.json;claude,,.claude,CLAUDE.md;codex,,.codex,config.toml;opencode,,.config/opencode,opencode.jsonc",
    "@proj: Projects/app=CLAUDE.md,.claude/settings.json,.mcp.json");
  const want = ["Claude · settings.json", "Claude · work · settings.json", "Claude · CLAUDE.md", "Codex · config.toml", "OpenCode · opencode.jsonc",
    "Project · CLAUDE.md", "Project · .claude/settings.json", "Project · .mcp.json"];
  must(withText((t) => t === "Open Config").length >= 2, "the header menu and the row menu both need an Open config item");
  must(JSON.stringify(cfgLabels()) === JSON.stringify(want), "items: " + JSON.stringify(cfgLabels()));
  for (const [label, rel] of [["Claude · work · settings.json", ".claude-work/settings.json"], ["Project · .claude/settings.json", "Projects/app/.claude/settings.json"]]) {
    const before = cmuxCalls().length;
    tap(withText((t) => t === label)[0]);
    const calls = cmuxCalls().slice(before);
    must(calls.length === 1 && calls[0].method === "surface.create" && calls[0].params.workspace_id === "ws-bare", "got " + JSON.stringify(calls));
    must(calls[0].params.initial_command === editorCommand(rel), "command: " + calls[0].params.initial_command);
  }
});
check("the Colour menu of a group sets or clears the cmux workspace colour of that workspace only", () => {
  cfgData();
  must(withText((t) => t === "Workspace Colour").length === 1, "the group menu needs one Colour item");
  for (const [label, want] of [["Teal", { workspace_id: "ws-bare", action: "set_color", color: "Teal" }], ["No Colour", { workspace_id: "ws-bare", action: "clear_color" }]]) {
    const before = cmuxCalls().length;
    tap(withText((t) => t === label)[0]);
    const calls = cmuxCalls().slice(before);
    must(calls.length === 1 && calls[0].method === "workspace.action" && JSON.stringify(calls[0].params) === JSON.stringify(want), label + " sent " + JSON.stringify(calls));
  }
});
check("a config item with an account, folder, file or project part that is not plain gives no menu item and no command", () => {
  cfgData("@cfg: " + ["claude,wo rk,.claude,settings.json", "claude,a;b,.claude,settings.json", "claude,$(id),.claude,settings.json", "claude,,../etc,settings.json",
    "claude,,.claude,auth.json", "claude,,.claude,settings.json$(id)", "claude,,.cl aude,settings.json", "claude,,.claude,.claude.json", "codex,,.codex/..,config.toml",
    "claude,,.claude-auth,settings.json", "claude,,.claude,config.toml", "claude,,.claude,credentials.json", "claude,,.claude'x,settings.json", "claude,,/etc,settings.json",
    "rm,,.claude,settings.json", "claude,,.claude,settings.json"].join(";"),
    "@proj: Projects/a b=CLAUDE.md", "@proj: ../x=CLAUDE.md");
  must(JSON.stringify(cfgLabels()) === JSON.stringify(["Claude · settings.json"]), "items: " + JSON.stringify(cfgLabels()));
  cfgData("@proj: Projects/app=CLAUDE.md,auth.json,.claude.json,$(id),.mcp.json,x y,;id");
  must(JSON.stringify(cfgLabels()) === JSON.stringify(["Project · CLAUDE.md", "Project · .mcp.json"]), "project items: " + JSON.stringify(cfgLabels()));
  for (const bad of ["@proj: Projects/a b=CLAUDE.md", "@proj: ../x=CLAUDE.md", "@proj: Projects/x'y=CLAUDE.md", "@proj: /etc=CLAUDE.md", "@proj: Projects/auth-kit=CLAUDE.md"]) {
    cfgData(bad);
    must(cfgLabels().length === 0 && withText((t) => t === "Open Config").length === 0, "an item for " + bad);
  }
});

check("a tab whose session has gone shows as an ended row, also with no cmux record, with its session and resume command", () => {
  const SID = "11111111-2222-3333-4444-555555555555";
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-gone", title: "ignored", directory: "/work/gone", color: "#336699", selected: true, unread: 0,
    description: ["/work/gone", "@home: " + HOME,
      T(8) + ": ended · sess " + SID + " · title Ship notes · dir ~/work/my app · home ~/.claude-work · last /tmp/lane-x · brief ~/briefs/s8.md · gone · safe · acct work",
      T(9) + ": ended · sess not-an-id · dir /tmp/x"].join(" | "),
    tabs: [tab(8, "[gone-8 ended] Ship notes"), tab(9, "[gone-9 ended] Claude Code")],
    agents: [], prs: [],
  }]));
  // gone-8 has nothing to read and nothing to lose, so the list leaves it out until "ended" is on. It can still be closed.
  must(withText((t) => t === "[gone-8 ended]" || t === "Ship notes").length === 0, "a safe tab whose folder is gone shows while ended rows are off");
  must(withText((t) => t === "Close Safe Tabs (1)").length === 1 && parentOf(withText((t) => t === "ended")[0].id).children.map(node).some((n) => n?.props.text === "2"), "the tab that the list leaves out is not counted, or cannot be closed");
  tap(tapTarget(withText((t) => t === "ended")[0]));
  mustContain(textOf(), "Ship notes");
  must(withText((t) => /gone-9/.test(t)).length >= 1, "the tab with no session id has no row: " + textOf().slice(0, 600));
  for (const m of withText((t) => t === "›")) tap(m);
  const text = textOf();
  mustContain(text, "Ended");
  mustContain(text, "cd '~/work/my app' && CLAUDE_CONFIG_DIR=~/.claude-work claude --resume " + SID);
  must(!text.includes("not-an-id"), "a session id of another form reached the panel");
  mustContain(text, "unknown: no record of this tab");
  // Safe to close and lane gone: pills on the row, the state line, a problem line and a band item.
  must(withText((t) => t === "safe").length === 1 && withText((t) => t === "lane gone").length === 1, "the safe or lane-gone pill is missing");
  mustContain(text, "Ended: safe to close");
  mustContain(text, "lane folder deleted: /tmp/lane-x");
  mustContain(text, "~/briefs/s8.md");
  must(withText((t) => t === "Close Safe Tabs (1)").length === 1, "the band has no Close Safe Tabs item for the one safe tab");
  const before = cmuxCalls().length;
  tap(withText((t) => t === "Yes, close all 1: gone-8")[0]);
  const closed = cmuxCalls().slice(before);
  must(closed.length === 1 && closed[0].method === "surface.close" && closed[0].params.workspace_id === "ws-gone", "close calls: " + JSON.stringify(closed));
  const copy = withText((t) => t === "Copy");
  must(copy.length === 2, "the resume and brief lines do not each have a Copy button: " + copy.length);
  tap(copy[0]);
  must(clipboard.includes("cd '~/work/my app' && CLAUDE_CONFIG_DIR=~/.claude-work claude --resume " + SID), "Copy wrote " + JSON.stringify(clipboard.slice(-1)));
  tap(tapTarget(withText((t) => t === "ended")[0]));
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

check("a tool that runs in a tab has one row, also when cmux has no live agent for that tab", () => {
  // Seen on a real Mac: Codex ran in a tab for two days, cmux had lost its record, and the panel had no row for it.
  const show = (part, agents) => ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-tool", title: "ignored", directory: "/work/tool", color: "#336699", selected: true, unread: 0,
    description: ["/work/tool", "@home: " + HOME, E(1) + ": " + part].join(" | "),
    tabs: [tab(1, "Assess the skill | app", { id: E(1) })], agents, prs: [],
  }]));
  const row = () => withText((t) => t === "Assess the skill | app").map(tapTarget).filter((n) => n && n.props.cornerRadius === 10);
  const texts = () => subtree(row()[0]).map((n) => n.props.text);
  const old = agent("run-1", E(1), "ended", "codex", { lastActivityAt: EPOCH - DAY });
  for (const agents of [[], [old]]) {
    show("screen idle · tool codex · ctx 20% · said done", agents);
    must(row().length === 1, "no row for the tool, or more than one, with " + agents.length + " old records: " + textOf().slice(0, 300));
    must(["20%", "done"].every((t) => texts().includes(t)), "the row has no context or state word: " + texts().join(" | "));
    must(withText((t) => t === "codex").length === 1, "the group line does not name the tool that all its rows share");
    must(!texts().some((t) => /^\d+[smhd]/.test(t ?? "")), "the row has a time that nobody measured: " + texts().join(" | "));
    must(withText((t) => t === "1 idle").length === 1, "the head does not count it");
  }
  const before = cmuxCalls().length;
  tap(row()[0]);
  must(cmuxCalls().slice(before).some((c) => c.method === "surface.focus"), "a click does not go to the tab");
  show("screen asks · tool codex", []);
  must(withText((t) => t === "1 need you").length === 1 && row().length === 1, "a question on its screen does not reach NEEDS YOU");
  show("screen idle · tool codex", [agent("run-2", E(1), "working", "codex")]);
  must(row().length === 1 && withText((t) => t === "1 working").length === 1, "the agent that cmux lists does not win");
  show("screen idle", []);
  must(row().length === 0, "a tab with no tool in it has a row");
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});
check("a Claude Code session that moved to the background keeps its row", () => {
  // Seen on a real Mac: cmux stops reporting such a session, and its tab, which still shows it, had no row.
  const show = (part, agents = []) => ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-moved", title: "ignored", directory: "/work/app", color: "#336699", selected: true, unread: 0,
    description: ["/work/app", "@home: " + HOME, "moved plan: Fable 5.2 high · " + part + " · ctx 20%"].join(" | "),
    tabs: [tab(1, "[moved plan] Plan the work", { id: E(1) })], agents, prs: [],
  }]));
  const rows = () => withText((t) => t === "Plan the work").map(tapTarget).filter((n) => n && n.props.cornerRadius === 10);
  show("tool claude · state working", [agent("run-1", E(1), "ended", "claude", { lastActivityAt: EPOCH - DAY })]);
  must(rows().length === 1 && withText((t) => t === "1 working").length === 1, "no row, or not as working: " + textOf().slice(0, 300));
  show("tool claude · state needs_input · waits permission prompt · asked " + (EPOCH - 120));
  must(withText((t) => t === "1 need you").length === 1, "its question does not reach NEEDS YOU: " + textOf().slice(0, 300));
  // Its state comes from a file, one pass old at most: a typed command could answer a prompt that opened since then.
  show("tool claude · state idle");
  must(withText((t) => t === "Copy /compact").length === 1 && withText((t) => t === "Send /compact").length === 0, "the menu types into its tab");
  show("tool claude · state idle", [agent("run-2", E(1), "idle", "claude")]);
  must(rows().length === 1 && withText((t) => t === "Send /compact").length === 1, "the session that cmux lists lost its row or its Send");
  // cmux has no time for such a row: the watcher gives the time of the last change of the state.
  const times = () => subtree(rows()[0]).map((n) => n.props.text);
  show("tool claude · state working · since " + (EPOCH - 120));
  must(times().includes("2m"), "the row has no time: " + times().join(" | "));
  show("tool claude · state idle · since " + (EPOCH - 7300));
  must(times().includes("2h") && withText((t) => t === "1h+").length === 1, "an idle row has no time, or is not in the 1h+ chip: " + times().join(" | "));
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});
check("the time of a state that the watcher reads wins over the time of cmux", () => {
  // Seen on a real Mac: cmux missed a pause of an Antigravity session and showed 2h 29m for a turn of 23 seconds.
  const show = (part) => ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-since", title: "ignored", directory: "/work/app", color: "#336699", selected: true, unread: 0,
    description: ["/work/app", "@home: " + HOME, E(1) + ": Neon 4 high · tool agy · " + part].join(" | "),
    tabs: [tab(1, "[app-b8] Improve the work", { id: E(1) })],
    agents: [agent("run-1", E(1), "working", "antigravity", { sinceEpoch: EPOCH - 8940, lastActivityAt: EPOCH - 9000 })], prs: [],
  }]));
  const texts = () => subtree(withText((t) => t === "Improve the work").map(tapTarget).find((n) => n && n.props.cornerRadius === 10)).map((n) => n.props.text);
  show("state working · since " + (EPOCH - 23));
  must(texts().includes("23s") && !texts().includes("2h 29m"), "the row shows the time of cmux: " + texts().join(" | "));
  show("state working · since soon");
  must(texts().includes("2h 29m"), "a malformed time hides the time of cmux: " + texts().join(" | "));
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});
check("a title that only repeats the session name stands once, also with the mark of a stalled session", () => {
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-twice", title: "ignored", directory: "/work/twice", color: "#336699", selected: true, unread: 0,
    description: ["/work/twice", "@home: " + HOME, "Focus drift: sonnet · title Focus drift"].join(" | "),
    tabs: [tab(1, "[Focus drift ?] Claude Code", { id: E(1) })], agents: [agent("f-1", E(1), "working", "claude")], prs: [],
  }]));
  must(rowText("Focus drift ?").filter((t) => t === "Focus drift").length === 0, "the name stands twice: " + rowText("Focus drift ?").join(" | "));
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});
check("Close Safe Tabs takes only the tabs of the account that is chosen, also those that the list leaves out", () => {
  const gone = (n, acct) => T(n) + ": ended · sess 11111111-2222-3333-4444-55555555555" + n + " · dir ~/x · last /tmp/lane-" + n + " · gone · safe · acct " + acct;
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-accts", title: "ignored", directory: "/work/accts", color: "#336699", selected: true, unread: 0,
    description: ["/work/accts", "@home: " + HOME, "k-1: sonnet · acct home", "k-2: sonnet · acct office", gone(3, "home"), gone(4, "office")].join(" | "),
    tabs: [tab(1, "[k-1] t"), tab(2, "[k-2] t"), tab(3, "[k-3 ended] t"), tab(4, "[k-4 ended] t")],
    agents: [agent("k-1", T(1), "working", "claude"), agent("k-2", T(2), "working", "claude")], prs: [],
  }]));
  const chip = () => tapTarget(withText((t) => t === "office").find((n) => parentOf(n.id)?.children.map(node).some((c) => c?.props.text === "1")));
  must(withText((t) => t === "Close Safe Tabs (2)").length === 1, "the two safe tabs are not both offered without a filter");
  tap(chip());
  must(withText((t) => t === "Close Safe Tabs (1)").length === 1 && withText((t) => t === "Yes, close all 1: k-4").length === 1, "the item closes a tab of an account that the filter hides");
  tap(tapTarget(withText((t) => t === "✕ Reset")[0]));
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

check("the message box in the details types into an idle session, and a pin keys on the session id", () => {
  const SID = "11111111-2222-3333-4444-555555555555";
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-bare", title: "ignored", directory: "/work/bare", color: "#336699", selected: true, unread: 0,
    description: ["/work/bare", "@home: " + HOME, "b-idle: sonnet · sess " + SID, "b-work: sonnet"].join(" | "),
    tabs: [tab(1, "[b-idle] t", { id: B(1) }), tab(2, "[b-work] t", { id: B(2) })],
    agents: [agent("b-idle", B(1), "idle", "claude"), agent("b-work", B(2), "working", "claude")], prs: [],
  }]));
  for (const m of withText((t) => t === "›")) tap(m);
  const box = (name) => reachable().find((n) => n.type === "textfield" && String(n.props.placeholder ?? "").startsWith("Message to " + name + " "));
  must(box("b-idle") && box("b-work"), "a live Claude row has no message box");
  let before = cmuxCalls().length;
  ctx.__dispatch(box("b-idle").id, "submit", JSON.stringify({ text: "tell lead\nPR is green" }));
  const sent = cmuxCalls().slice(before);
  must(sent.length === 1 && sent[0].method === "surface.send_text" && sent[0].params.text === "tell lead PR is green\n", "send calls: " + JSON.stringify(sent));
  before = cmuxCalls().length;
  ctx.__dispatch(box("b-work").id, "submit", JSON.stringify({ text: "hello" }));
  must(cmuxCalls().length === before, "a message was typed into a working session");
  before = cmuxCalls().length;
  tap(withText((t) => t === "Pin to Top")[0]);
  must(cmuxCalls().slice(before).some((c) => String(c.params?.description ?? "").endsWith("@pin: " + SID)), "the pin is not keyed on the session id: " + JSON.stringify(cmuxCalls().slice(before)).slice(0, 300));
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

check("Antigravity watcher state overrides stale cmux working status, shows title/model/next, and launch passes working_directory", () => {
  const SID = "f3f31ab0-7400-4812-ae0f-fbca884a50fc";
  ctx.__setData("workspaces", JSON.stringify([
    {
      id: "ws-cosmic", title: "cosmic", directory: "/Users/test/Projects/cosmic", color: "#336699", selected: true, unread: 0,
      description: ["~/Projects/cosmic", "@home: /Users/test", "@limits: agy,5h,13,22:00,1795994801",
        B(1) + ": Neon 4 medium · state idle · tool agy · ctx 22% · tok 220000 · next you check the diff · title Cosmic Audit · sess " + SID].join(" | "),
      tabs: [tab(1, "Terminal", { id: B(1) })],
      agents: [agent("antigravity", B(1), "working", "antigravity")], prs: [],
    },
    {
      id: "ws-aeo", title: "aeo-platform", directory: "/Users/test/Projects/aeo", color: "#34C759", selected: false, unread: 0,
      description: "~/Projects/aeo",
      tabs: [], agents: [], prs: [],
    },
  ]));
  const texts = reachable().map((n) => n.props?.text).filter(Boolean);
  must(texts.includes("Cosmic Audit"), "generic Terminal title was not replaced by sessTitle: " + texts.join(" | "));
  // Only an idle session can owe a step, and the head counts it once: in "need you", not in "idle" too.
  must(texts.includes("1 need you") && !texts.includes("1 idle") && !texts.includes("1 working"), "stale cmux working status was not overridden by state idle: " + texts.join(" | "));
  must(texts.includes("review") && texts.includes("check the diff"), "no card with the step of the idle Antigravity session");
  must(texts.includes("Neon"), "model column missing for Antigravity session");
  const before = cmuxCalls().length;
  const agyButtons = withText((t) => t === "New Antigravity");
  must(agyButtons.length >= 2, "expected New Antigravity on both workspaces, got " + agyButtons.length);
  tap(agyButtons[1]);
  const calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "surface.create"
    && calls[0].params.workspace_id === "ws-aeo"
    && calls[0].params.working_directory === "/Users/test/Projects/aeo",
    "launch did not pass target workspace working_directory: " + JSON.stringify(calls));
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

check("Antigravity approval highlight, wait timer, Details, counts, resume note, search, steps, and Open Config", () => {
  const SID = "aaaaaaaa-1111-4111-8111-111111111111";
  const ASKED = EPOCH - 300;
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-agy", title: "app", directory: "/Users/test/Projects/app", color: "#336699", selected: true, unread: 0,
    description: ["~/Projects/app", "@home: " + HOME, "@cfg: agy,,.gemini/antigravity-cli,settings.json",
      B(1) + ": Helium xhigh · state needs_input · tool agy · asked " + ASKED + " · waits permission: glab · steps 2/5: Patch extractor · prompt a · title Deploy Helper · sess " + SID,
      B(2) + ": Neon 4 high · state working · tool agy · steps 1/3: Write tests · prompt unique-agy-query · title Build Runner · sess " + SID.replace(/1/g, "2")].join(" | "),
    tabs: [tab(1, "[app-aa] agy", { id: B(1) }), tab(2, "[app-bb] agy", { id: B(2) })],
    agents: [agent("antigravity", B(1), "working", "antigravity"), agent("antigravity", B(2), "working", "antigravity")], prs: [],
  }]));
  let texts = withText(() => true).map((n) => n.props.text);
  must(texts.includes("NEEDS YOU") && texts.includes("asked") && texts.includes("permission: glab · allow or deny in its tab"), "waiting agy missing from NEEDS YOU: " + texts.join(" | "));
  must(rowText("app-aa").includes("5m"), "wait timer missing or wrong: " + rowText("app-aa").join(" | "));
  must(texts.includes("1 need you") && texts.includes("1 working"), "head counts did not reflect agy state needs_input: " + texts.join(" | "));
  must(texts.includes("1/3 · Write tests"), "active steps not shown on working agy row: " + texts.join(" | "));
  must(texts.includes("Antigravity · settings.json"), "Open Config missing Antigravity settings.json");
  must(!texts.some((t) => /cannot resume/.test(t)), "Close Tab falsely warned cannot resume for agy: " + texts.filter((t) => /cannot resume/.test(t)).join(" | "));
  for (const m of withText((t) => t === "›")) tap(m);
  const details = textOf();
  mustContain(details, "Needs input for 5m");
  mustContain(details, "2/5 · Patch extractor");
  // Search matches agy prompt and title keyed by tab id.
  const search = reachable().find((n) => n.type === "textfield" && n.props.placeholder === "Search agents");
  ctx.__dispatch(search.id, "edit", JSON.stringify({ text: "unique-agy-query" }));
  texts = withText(() => true).map((n) => n.props.text);
  must(texts.includes("Build Runner") && !texts.includes("Deploy Helper"), "search failed to match agy prompt: " + texts.join(" | "));
  ctx.__dispatch(search.id, "edit", JSON.stringify({ text: "Deploy Helper" }));
  texts = withText(() => true).map((n) => n.props.text);
  must(texts.includes("Deploy Helper") && !texts.includes("Build Runner"), "search failed to match agy title: " + texts.join(" | "));
  ctx.__dispatch(search.id, "edit", JSON.stringify({ text: "" }));
  // Malformed steps/asked never show as model.
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-agy-bad", title: "app", directory: "/Users/test/Projects/app", color: "#336699", selected: true, unread: 0,
    description: ["~/Projects/app", "@home: " + HOME, B(1) + ": state idle · tool agy · asked nope · steps 9/2: bad · title Bad Fields"].join(" | "),
    tabs: [tab(1, "[app-cc] agy", { id: B(1) })],
    agents: [agent("antigravity", B(1), "idle", "antigravity")], prs: [],
  }]));
  texts = withText(() => true).map((n) => n.props.text);
  must(!texts.includes("asked") && !texts.includes("steps"), "malformed asked/steps leaked as model: " + texts.join(" | "));
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

// READY TO LAUNCH is hidden: a packet makes no card and no block, in Sessions and in By state.
check("a packet makes no READY TO LAUNCH block or card", () => {
  const P = "/private/tmp/claude/session-prompts-demo.md", H = "0123456789abcdef";
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-pk", title: "pk", directory: "/work/pk", color: "#336699", selected: true, unread: 0,
    description: ["/work/pk", "@home: " + HOME, "@primary: main", "@packets: " + P + "=3=lead-1==" + H + "=Launch workers"].join(" | "),
    tabs: [], agents: [], prs: [],
  }]));
  ctx.__setData("selectedId", JSON.stringify("ws-pk"));
  const shown = () => withText(() => true).map((n) => n.props.text);
  for (const view of ["Sessions", "By state"]) {
    tap(withText((t) => t === view)[0]);
    must(!shown().some((t) => t === "READY TO LAUNCH" || t === "Session 3 · Launch workers" || t === "Open Packet"), view + ": " + shown().join(" | "));
  }
  tap(withText((t) => t === "Sessions")[0]);
  ctx.__setData("selectedId", JSON.stringify("ws-api"));
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

// Report back: a worker stands under its lead; a report gets "Send report to <lead>", which runs only report-send.sh
// with four ids in a tab of its own. No lead session id, a lead name on two tabs or no report gives no item (fail
// closed: the session id comes by name); a report that was sent leaves the lead's count.
check("a worker's report counts in its lead's line, and Send report runs only report-send.sh with ids", () => {
  const W = (n) => "99999999-0000-0000-0000-00000000000" + n, WS = "99999999-0000-0000-0000-0000000000AA";
  const SIDL = "aaaaaaaa-1111-2222-3333-444444444444", SIDW = "bbbbbbbb-1111-2222-3333-444444444444";
  const crewData = (worker, lead = "lead-1: sonnet · sess " + SIDL, more = []) => ctx.__setData("workspaces", JSON.stringify([{
    id: WS, title: "crew", directory: "/work/crew", color: "#336699", selected: true, unread: 0,
    description: ["/work/crew", "@home: " + HOME, "@crew: " + W(2) + "=" + W(1) + "=Write the report",
      lead, "wk-2: sonnet · sess " + SIDW + (worker ? " · " + worker : "")].join(" | "),
    tabs: [tab(1, "[lead-1] t", { id: W(1) }), tab(2, "[wk-2] t", { id: W(2).toLowerCase() }), ...more],
    agents: [agent("lead-1", W(1), "idle", "claude"), agent("wk-2", W(2).toLowerCase(), "idle", "claude")], prs: [],
  }]));
  const texts = () => withText(() => true).map((n) => n.props.text);
  const send = () => withText((t) => t === "Send report to lead-1");
  crewData("report ready");
  must(texts().includes("Write the report") && texts().includes("report") && texts().includes("1 report"), "no worker line or report count: " + texts().join(" | "));
  must(send().length === 1, "Send report items: " + send().length);
  const before = cmuxCalls().length;
  tap(send()[0]);
  const calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "surface.create" && calls[0].params.workspace_id === WS && String(calls[0].params.focus) === "false"
    && calls[0].params.initial_command === "\"$SHELL\" -lic '\"$HOME/.config/cmux/scripts/report-send.sh\" "
      + [W(2).toLowerCase(), SIDW, W(1), SIDL].join(" ") + "'", "Send report: " + JSON.stringify(calls));
  for (const m of withText((t) => t === "›")) tap(m);
  mustContain(textOf(), "wk-2 idle (report)");
  mustContain(textOf(), "ready: Send report to lead-1 (row menu)");
  crewData("report sent");
  tap(tapTarget(withText((t) => t.includes("1 worker"))[0]));  // a worker with nothing to say folds into the line of its lead
  must(texts().includes("sent") && !texts().includes("1 report"), "a report that was sent still counts: " + texts().join(" | "));
  must(send().length === 0, "a report that was sent still offers Send: " + send().length);
  crewData("report unsafe-hidden");
  must(texts().includes("unsafe") && send().length === 1, "an unsafe report: " + texts().join(" | "));
  mustContain(textOf(), "copied: unsafe text (hidden characters)");
  crewData("report nolead");
  must(texts().includes("no lead"), "a report with no lead record: " + texts().join(" | "));
  mustContain(textOf(), "copied: lead-1 does not run in its tab now");
  crewData("report ready", "lead-1: sonnet");
  must(texts().includes("Write the report") && send().length === 0, "a lead with no session id got a Send item");
  crewData("report ready", undefined, [tab(3, "[lead-1] other", { id: W(3) })]);
  must(texts().includes("Write the report") && send().length === 0, "a lead name on two tabs got a Send item, or lost its worker");
  crewData("");
  must(texts().includes("Write the report") && send().length === 0, "a worker with no report got a Send item");
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

// An old wait is no card, so the worker stands under its lead. A folded line there would leave it in no place at all.
check("a worker that has waited for more than a day keeps its line under an idle lead", () => {
  const W = (n) => "99999999-0000-0000-0000-00000000000" + n;
  ctx.__setData("workspaces", JSON.stringify([{
    id: "99999999-0000-0000-0000-0000000000AA", title: "crew", directory: "/work/crew", color: "#336699", selected: true, unread: 0, prs: [],
    description: ["/work/crew", "@home: " + HOME, "@crew: " + W(8) + "=" + W(7) + "=Write the report", "lead-1: sonnet", "wk-2: sonnet"].join(" | "),
    tabs: [tab(1, "[lead-1] t", { id: W(7) }), tab(2, "[wk-2] t", { id: W(8) })],
    agents: [agent("lead-1", W(7), "idle", "claude"), { ...agent("wk-2", W(8), "needs_input", "claude"), lastActivityAt: EPOCH - DAY - 3600, sinceEpoch: EPOCH - DAY - 3600 }],
  }]));
  const shown = (t) => withText((x) => x === t).length;
  must(shown("1 older than a day") === 1 && shown("1 needs you") === 1 && shown("Write the report") === 1, "the worker has no line: " + textOf());
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

// "Show Changes" opens cmux's own diff viewer on the repo that the watcher names. The folder is text from a file path, so
// it goes only as the tab's folder and never into the command; a folder with other characters gives no item.
check("Show Changes runs one fixed command in the session's repo, and a session with no safe repo has no item", () => {
  const W = (n) => "99999999-0000-0000-0000-00000000000" + n, WS = "99999999-0000-0000-0000-0000000000AA";
  const show = (repo) => {
    ctx.__setData("workspaces", JSON.stringify([{
      id: WS, title: "shop", directory: "/work", color: "#336699", selected: true, unread: 0, prs: [],
      description: ["/work", "@home: " + HOME, "app-1: opus" + (repo ? " · repo " + repo : "")].join(" | "),
      tabs: [tab(1, "[app-1] t", { id: W(1) })], agents: [agent("app-1", W(1), "idle", "claude")],
    }]));
    return withText((t) => t === "Show Changes");
  };
  for (const repo of ["", "/work/$(id)", "/work/a'b", "/work/../etc", "work/shop"]) must(show(repo).length === 0, "an item for the repo \"" + repo + "\"");
  must(withText((t) => t === "opus").length >= 1, "the repo took the place of the model");
  const item = show("~/work/shop app")[0], before = cmuxCalls().length;
  tap(item);
  const calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "surface.create" && calls[0].params.workspace_id === WS
    && calls[0].params.working_directory === HOME + "/work/shop app", "Show Changes: " + JSON.stringify(calls));
  // The check of the repo comes before the viewer: the diff runs the programs that a repo sets for itself.
  const [, guard] = calls[0].params.initial_command.match(/^"\$SHELL" -lic 'if (.*?); then cd; echo /) ?? [];
  must(guard && calls[0].params.initial_command.includes("; else SWIFT_DETERMINISTIC_HASHING=1 cmux diff --branch --workspace " + WS + " --surface " + W(1)
    + " --cwd \"$PWD\" --focus true && exec cmux close-surface --surface \"$CMUX_SURFACE_ID\" --force; fi; exec env "), "command: " + calls[0].params.initial_command);
  // The same check with real git: it refuses each way that ran a program in a test, and no ordinary repo.
  const box = fs.mkdtempSync(path.join(os.tmpdir(), "changes-")), prog = path.join(box, "prog.sh");
  const env = { PATH: process.env.PATH, HOME: box, GIT_CONFIG_NOSYSTEM: "1" };
  const git = (dir, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "protocol.file.allow=always", ...args], { cwd: dir, env, stdio: "pipe" });
  const repo = (name, setUp) => {
    const dir = path.join(box, name);
    fs.mkdirSync(dir);
    git(dir, "init", "-q");
    git(dir, "commit", "-q", "--allow-empty", "-m", "first");
    setUp(dir);
    return dir;
  };
  try {
    fs.writeFileSync(path.join(box, ".gitconfig"), "[filter \"lfs\"]\n\tclean = git-lfs clean\n");
    const set = (key, value) => (dir) => git(dir, "config", key, value);
    const hook = (dir, folder) => { fs.mkdirSync(path.join(dir, folder), { recursive: true }); fs.writeFileSync(path.join(dir, folder, "post-index-change"), "", { mode: 0o755 }); };
    const plain = repo("plain", set("remote.origin.url", "https://example.invalid/x"));
    // The same folder in another letter case, as a session can name it (on a disk that ignores the case, the usual one on a Mac).
    const shout = path.join(box, "PLAIN");
    const open = [plain, ...(fs.existsSync(shout) ? [shout] : []), repo("own-hooks-folder", set("core.hooksPath", ".husky")), repo("usual-settings", (dir) => {
      // The settings that git, gh, VS Code and Git LFS write for themselves.
      for (const key of ["branch.a.b.remote", "branch.a.b.github-pr-owner-number", "branch.a.b.vscode-merge-base", "remote.up.stream.fetch", "remote.origin.gh-resolved",
        "extensions.worktreeConfig", "lfs.repositoryformatversion", "submodule.active", "pull.rebase", "user.email"]) set(key, "false")(dir);
    })];
    const refused = [repo("fsmonitor", set("core.fsmonitor", prog)), repo("textconv", set("diff.x.textconv", prog)), repo("filter", set("filter.x.clean", prog)),
      repo("bytes", (dir) => fs.appendFileSync(path.join(dir, ".git", "config"), Buffer.from("[diff \"\xff\"]\n\ttextconv = x\n", "latin1"))),
      // A diff in a partial clone downloads files, and the download runs more programs of the repo (uploadpack, sshCommand).
      repo("partial", set("remote.origin.promisor", "true")), repo("partial-extension", set("extensions.partialClone", "origin")), repo("hook", (dir) => hook(dir, ".git/hooks")),
      repo("hooks-path", (dir) => { set("core.hooksPath", ".husky")(dir); hook(dir, ".husky"); }), repo("submodule", (dir) => git(dir, "submodule", "--quiet", "add", plain, "sub")),
      // The check must look at the repo that cmux takes: an empty ".git" in a folder of a repo is no repo, so git goes up.
      path.join(repo("folder-in-repo", (dir) => { git(dir, "submodule", "--quiet", "add", plain, "sub"); git(dir, "config", "--unset", "submodule.sub.active"); fs.mkdirSync(path.join(dir, "in", ".git"), { recursive: true }); }), "in"),
      repo("submodule-not-listed", (dir) => git(dir, "update-index", "--add", "--cacheinfo", "160000," + "1".repeat(40) + ",sub")),
      repo("config-hook", set("hook.x.command", prog)), repo("lfs-extension", set("lfs.extension.x.clean", prog)), repo("diff-submodule", set("diff.submodule", "diff")),
      repo("include", set("include.path", "/nowhere")), repo("looks-usual", set("remote.a.url.uploadpack", prog)), repo("unreadable", (dir) => { fs.rmSync(path.join(dir, ".git"), { recursive: true }); fs.writeFileSync(path.join(dir, ".git"), "gitdir: /nowhere\n"); })];
    // The check prints nothing: a name from the repo's config can hold codes that the terminal obeys.
    const stops = (dir) => {
      const r = spawnSync("sh", ["-c", guard], { cwd: dir, env: { ...env, PWD: dir } });
      must(r.stdout.length + r.stderr.length === 0, path.basename(dir) + ": the check prints " + r.stdout + r.stderr);
      return r.status === 0;
    };
    must(open.every((dir) => !stops(dir)), "an ordinary repo is refused: " + open.filter(stops).map((d) => path.basename(d)));
    must(refused.every(stops), "opened, though a program of the repo would run: " + refused.filter((d) => !stops(d)).map((d) => path.basename(d)));
    // The login shell can have its own "git" and "grep" (an alias, a function) that answer otherwise.
    const own = spawnSync("sh", ["-c", "git() { :; }; grep() { return 1; }; " + guard], { cwd: refused[0], env });
    must(own.status === 0, "a grep of the login shell opens a repo that sets a program");
  } finally {
    fs.rmSync(box, { recursive: true, force: true });
  }
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

// AACC (a board that starts workers): a worker that it queued waits for the owner's Start, so it gets a NEEDS YOU card.
// The panel starts nothing: a tap opens the board with one fixed command.
check("an AACC worker that waits for Start is a NEEDS YOU card, and a tap opens the board only", () => {
  const ID = "0123456789ab";
  const board = (part) => ctx.__setData("workspaces", JSON.stringify([{ ...workspaces[0], description: apiDescription + " | @aacc: " + part }, ...workspaces.slice(1)]));
  const shown = (t) => withText((x) => x === t);
  const TITLE = "Fix the login test now", good = ID + "=codex=" + (EPOCH - 300) + "=shop api=" + TITLE;
  board(good);
  must(shown("2 need you").length === 1, "the head does not count the card: " + withText((t) => t.includes("need you")).map((n) => n.props.text).join(" | "));
  must(shown(TITLE).length === 1 && shown("start").length === 1, "no card: " + textOf());
  const row = tapTarget(shown(TITLE)[0]), under = (n) => [n, ...n.children.map(node).filter(Boolean).flatMap(under)];
  const line = under(row).find((n) => String(n.props.text ?? "").includes("AACC board"));
  must(line?.props.text === "click opens the AACC board · shop api" && ["codex", "5m"].every((t) => under(row).some((n) => n.props.text === t)), "the card does not say how long, what to do, where and who");
  // A gap with the same rank as a text takes half of the line, so the text is cut while the line still has space.
  for (const text of [shown(TITLE)[0], line]) {
    const gaps = [...row.children, ...parentOf(text.id).children].map(node).filter((n) => n?.type === "spacer");
    must(gaps.length === 1 && (text.props.layoutPriority ?? 0) > (gaps[0].props.layoutPriority ?? 0), "a gap cuts the text: " + text.props.text);
  }
  must(under(row).some((n) => n.type === "circle" && n.props.fill === "#FF9F0A"), "the card has no orange dot, as the rows above it have");
  const before = cmuxCalls().length;
  ctx.__dispatch(tapTarget(shown(TITLE)[0]).id, "tap", null);
  const calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "surface.create" && calls[0].params.initial_command.startsWith("\"$SHELL\" -lic 'aacc open; exec ")
    && !JSON.stringify(calls[0]).includes(ID) && !JSON.stringify(calls[0]).includes("login"), "the tap: " + JSON.stringify(calls));
  tap(shown("By state")[0]);
  must(shown(TITLE).length === 1, "By state shows the card " + shown(TITLE).length + " times");
  tap(shown("Sessions")[0]);
  // With a known lead, the card names it, and the line under the lead counts this worker.
  board(good + "=" + T(2));
  must(shown("click opens the AACC board · for worker-2").length === 1, "the card does not name its lead: " + textOf());
  must(shown("1 worker").length === 1 && shown("1 needs you").length === 1 && shown("1 needs you")[0].props.color === ORANGE, "the lead does not count the worker that waits for Start");
  // The filters: the card belongs to "needs you" and to no other chip.
  tap(shown("2 need you")[0]);
  must(shown(TITLE).length === 1, "the needs filter hides the card");
  tap(shown("2 working")[0]);
  must(shown(TITLE).length === 0, "the working filter shows the card");
  tap(shown("2 working")[0]);
  // A start that waits for more than a day goes behind the line of the old waits, and opens with them.
  board(good.replace(String(EPOCH - 300), String(EPOCH - 90000)));
  must(shown(TITLE).length === 0 && shown("1 older than a day").length === 1 && shown("2 need you").length === 1, "an old start is still a card, or is not counted");
  tap(tapTarget(shown("1 older than a day")[0]));
  must(shown(TITLE).length === 1, "a click did not open the old start");
  tap(tapTarget(shown("1 older than a day")[0]));
  // A malformed item is left out: an extra field, a tool or an id of another form, a title with a mark that the watcher removes.
  for (const bad of [good + "=x", good + "==x", good.replace("codex", "co dex"), good.replace(ID, "../x"), good.replace("Fix", "$(id)"), good.replace(String(EPOCH - 300), "soon")]) {
    board(bad);
    must(shown("1 need you").length === 1 && shown("start").length === 0, "a malformed item made a card: " + bad);
  }
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

// A Codex tab has no "[name]" in its title. Its line has the task, and the details of its lead have its tool.
check("a Codex worker with no session name stands under its lead by its task, and the lead's details list it", () => {
  const W = (n) => "99999999-0000-0000-0000-00000000000" + n;
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-cx", title: "cx", directory: "/work/cx", color: "#336699", selected: true, unread: 0,
    description: ["/work/cx", "@home: " + HOME, "@crew: " + W(2) + "=" + W(1) + "=Fix it", "lead-1: sonnet"].join(" | "),
    tabs: [tab(1, "[lead-1] t", { id: W(1) }), tab(2, "codex", { id: W(2) })],
    agents: [agent("lead-1", W(1), "idle", "claude"), agent("cx", W(2), "working", "codex")], prs: [],
  }]));
  must(withText((t) => t === "Fix it").length === 1 && withText((t) => t === "codex").length === 1, "no worker line: " + textOf());
  for (const m of withText((t) => t === "›")) tap(m);
  mustContain(textOf(), "codex working");
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

// A lead and its workers ("@crew: <worker's tab>=<lead's tab>=<task>;..."). The lead has a name with spaces, its workers
// run in another workspace, one of them in a Codex tab with no name.
const C = (n) => "77777777-0000-0000-0000-00000000000" + n;
const LINKS = [C(3) + "=" + C(1) + "=Build the API", C(4) + "=" + C(1) + "=Write the tests"];
const TEAM = { lead: "idle", codex: "working", tests: "idle", fields: "said done", links: LINKS, marks: [], sess: " · sess aaaaaaaa-1111-2222-3333-444444444444" };
const team = (over = {}) => {
  const d = { ...TEAM, ...over };
  const ws = (id, name, color, parts, tabs, agents) => ({ id, title: name, directory: "/work/" + name, color, selected: id === "ws-lead", unread: 0,
    description: ["/work/" + name, ...parts].join(" | "), tabs, agents, prs: [] });
  ctx.__setData("workspaces", JSON.stringify([
    ws("ws-lead", "office", "#336699", ["@home: " + HOME, "@crew: " + d.links.join(";"), "Site search rework: opus" + d.sess, "solo-2: opus"],
      [tab(1, "[Site search rework] Reuse it", { id: C(1) }), tab(2, "[solo-2] Alone", { id: C(2) })],
      [agent("t1", C(1), d.lead, "claude"), agent("t2", C(2), "idle", "claude")]),
    ws("ws-build", "workshop", "#996633", ["wk-4: sonnet · " + d.fields, ...d.marks],
      [tab(3, "codex", { id: C(3) }), tab(4, "[wk-4] session", { id: C(4) })],
      [agent("t3", C(3), d.codex, "codex"), agent("t4", C(4), d.tests, "claude")]),
  ]));
};
const all = () => reachable().map((n) => n.props.text).filter((t) => typeof t === "string" && t);
const has = (t) => all().filter((x) => x === t).length;
const shownTeam = () => all().slice(all().indexOf("Search agents") + 1).join(" | ");
const teamLine = () => withText((t) => /^(?:[▾▸] )?\d+ workers?\b/.test(t))[0];
check("workers stand under their lead, also from another workspace, and every session has one place", () => {
  team();
  must(teamLine()?.props.text === "▾ 2 workers · 1 working · 1 done", "the line of the lead: " + teamLine()?.props.text);
  for (const t of ["Build the API", "Write the tests", "[Site search rework]", "[solo-2]"]) must(has(t) === 1, t + " shows " + has(t) + " times: " + shownTeam());
  must(has("[wk-4]") === 0, "a worker shows under its lead and as a row");
  const at = ["[Site search rework]", teamLine().props.text, "Build the API", "Write the tests", "[solo-2]", "workshop"].map((t) => all().indexOf(t));
  must(at.every((x, i) => x >= 0 && (!i || x > at[i - 1])), "the order: " + shownTeam());
  must(has("├") === 1 && has("└") === 1 && has("codex") === 1 && has("claude") >= 1, "no tree marks or tools: " + shownTeam());
  const word = (t) => withText((x) => x === t)[0]?.props.color;
  must(word("working") === "#5AA9FF" && word("done") === "#30D158", "the state words have no state colour: " + word("working") + " " + word("done"));
  must(has("2 · 2 with lead") === 1, "the band does not say where its sessions are: " + shownTeam());
  must(!all().some((t) => t.startsWith("← ")), "a worker under its lead also has a lead pill");
  // A click goes to the worker's own tab, in its own workspace.
  const before = cmuxCalls().length;
  ctx.__dispatch(tapTarget(withText((t) => t === "Write the tests")[0]).id, "tap", null);
  const calls = cmuxCalls().slice(before);
  must(calls.length === 1 && calls[0].method === "surface.focus" && calls[0].params.surface_id === "SF-4" && calls[0].params.workspace_id === "ws-build", "the tap: " + JSON.stringify(calls));
});
check("a worker that waits for the owner is a NEEDS YOU card that names its lead, and the lead's line counts it", () => {
  team({ fields: "next you choose the page" });
  const text = rowText("wk-4");
  must(has("[wk-4]") === 1 && text.includes("decide") && text.includes("for Site search rework"), "the card: " + text.join(" | "));
  must(has("Write the tests") === 0 && teamLine().props.text === "▾ 2 workers · 1 working", "the worker shows twice, or the line is wrong: " + shownTeam());
  must(has("1 needs you") === 1 && withText((t) => t === "1 needs you")[0].props.color === ORANGE, "the lead does not say in orange that a worker needs the owner");
  must(has("2 · 2 elsewhere") === 1, "the band: " + shownTeam());
  // The lead itself waits: its workers go with it into NEEDS YOU, and their band says so.
  team({ lead: "needs_input" });
  const at = ["NEEDS YOU", "[Site search rework]", "Build the API", "Write the tests", "2 · 1 above"].map((t) => all().indexOf(t));
  must(at.every((x, i) => x >= 0 && (!i || x > at[i - 1])) && has("2 · 2 above") === 1, "the workers are not with their lead: " + shownTeam());
  must(has("↑ wk-4") === 1 && has(" · with its lead") === 2 && has(" · needs you") === 1, "the groups do not say where the workers and the lead are: " + shownTeam());
});
check("workers that are all done fold into the line of their lead; a click opens and closes them", () => {
  const dots = () => subtree(tapTarget(teamLine())).filter((n) => n.type === "circle").length;
  must(dots() === 0, "dots on an open line");
  // The Codex worker ended its turn while the owner looked elsewhere: that is news, so the lines stay open.
  team({ codex: "idle" });
  must(has("finished") === 1 && teamLine().props.text === "▾ 2 workers · 1 idle · 1 done", "a finish that the owner did not see is folded: " + shownTeam());
  team({ links: [LINKS[1]] });
  must(teamLine().props.text === "▸ 1 worker · 1 done" && has("Write the tests") === 0 && dots() === 1, "a team that is done is not folded: " + shownTeam());
  for (const fields of ["said blocked", "said not done", "report ready"]) {
    team({ links: [LINKS[1]], fields });
    must(has("Write the tests") === 1 && teamLine().props.text.startsWith("▾"), "a worker that is not done, or has a report, is folded: " + fields);
  }
  team({ links: [LINKS[1]] });
  tap(tapTarget(teamLine()));
  must(teamLine().props.text === "▾ 1 worker · 1 done" && has("Write the tests") === 1 && dots() === 0, "a click does not open the team");
  tap(tapTarget(teamLine()));
  must(teamLine().props.text.startsWith("▸") && has("Write the tests") === 0, "a second click does not fold the team");
});
check("a report that cannot be sent any more asks nothing of the owner, and its worker folds", () => {
  team({ links: [LINKS[1]], fields: "report unconfirmed" });
  must(has("1 report") === 1 && has("report") === 1 && has("Write the tests") === 1, "a report that can still be sent does not show");
  // Refused for good and copied, or a lead with no session id (Codex): there is no later click that could clear the count.
  for (const over of [{ fields: "report unsafe-tag" }, { fields: "report nolead" }, { fields: "report sent" }, { fields: "report ready", sess: "" }]) {
    team({ links: [LINKS[1]], ...over });
    must(has("1 report") === 0 && teamLine().props.text === "▸ 1 worker · 1 idle", "a report with nothing left to do: " + JSON.stringify(over) + " " + teamLine().props.text);
  }
  // The result of a try comes before the other marks of the worker.
  team({ fields: "ctx 91% · report unconfirmed" });
  must(has("unconfirm…") === 1, "the worker's line does not say what became of the report: " + shownTeam());
});
check("the line of a lead stays narrow with many workers, and folds nothing while a search or a filter is on", () => {
  const ws = (tabs, links) => ({ id: "ws-many", title: "many", directory: "/work/many", color: "#336699", selected: true, unread: 0, prs: [],
    description: ["/work/many", "@home: " + HOME, "@crew: " + links.join(";"), "boss: opus"].join(" | "), tabs, agents: tabs.map((t, i) => agent("m" + i, t.id, "idle", "claude")) });
  const ids = Array.from({ length: 13 }, (_, i) => "66666666-0000-0000-0000-0000000000" + (10 + i));
  ctx.__setData("workspaces", JSON.stringify([ws(ids.map((id, i) => tab(20 + i, i ? "[w" + i + "] x" : "[boss] x", { id })), ids.slice(1).map((id, i) => id + "=" + ids[0] + "=Task " + i))]));
  must(teamLine().props.text === "▸ 12 workers · 12 idle", "the line: " + teamLine().props.text);
  must(subtree(tapTarget(teamLine())).filter((n) => n.type === "circle").length === 6, "a dot for each of 12 workers makes the row wider than a narrow panel");
  const field = reachable().find((n) => n.type === "textfield" && n.props.placeholder === "Search agents");
  ctx.__dispatch(field.id, "edit", JSON.stringify({ text: "many" }));
  must(teamLine().props.text === "12 workers · 12 idle" && has("Task 3") === 1, "a search does not open the lines, or shows a fold mark that does nothing");
  tap(tapTarget(teamLine()));
  ctx.__dispatch(field.id, "edit", JSON.stringify({ text: "" }));
  must(teamLine().props.text.startsWith("▸"), "a click during a search changed the fold");
});
check("a worker whose lead is not in view keeps its own row, with a pill that names the lead", () => {
  const alone = (why) => must(has("[wk-4]") === 1 && helpText().includes("← Site search rework") && all().some((t) => t.startsWith("← Site")), why + ": " + shownTeam());
  // The group of the lead is folded: a worker of another workspace must not go with it.
  team();
  tap(withText((t) => t === "▾")[0]);
  must(has("[Site search rework]") === 0, "the group of the lead did not fold");
  alone("the folded group of the lead hides a worker of another workspace");
  tap(withText((t) => t === "▸")[0]);
  // A search finds a worker by its task, the text that its line shows.
  const field = reachable().find((n) => n.type === "textfield" && n.props.placeholder === "Search agents");
  ctx.__dispatch(field.id, "edit", JSON.stringify({ text: "write the tests" }));
  alone("a search for the task of a worker");
  must(has("[solo-2]") === 0, "the search shows other sessions");
  ctx.__dispatch(field.id, "edit", JSON.stringify({ text: "" }));
  // A filter that leaves the lead out, and the view by state (no groups there, so no lines under a lead).
  tap(withText((t) => t === "1 working")[0]);
  must(has("[Site search rework]") === 0 && all().filter((t) => t.startsWith("← Site")).length === 1, "the filter: " + shownTeam());
  tap(withText((t) => t === "1 working")[0]);
  tap(withText((t) => t === "By state")[0]);
  must(!teamLine(), "the view by state has the line of a lead");
  alone("the view by state");
  tap(withText((t) => t === "Sessions")[0]);
  // A pin is the owner's own place for a session.
  team({ marks: ["@pin: wk-4"] });
  must(has("PINNED") === 1, "no pinned block");
  alone("a pinned worker");
});
check("a chain of leads, a circle or a malformed link never hides a session", () => {
  const names = ["[Site search rework]", "[solo-2]"];
  // wk-4 works for the Codex worker, which works for the lead: one level stands under a lead, the next keeps its row.
  team({ links: [LINKS[0], C(4) + "=" + C(3) + "=Write the tests"] });
  must(names.every((t) => has(t) === 1) && has("Build the API") === 1 && has("[wk-4]") === 1 && has("← codex") === 1, "a chain: " + shownTeam());
  team({ links: [C(3) + "=" + C(1) + "=A", C(1) + "=" + C(3) + "=B"] });
  must(names.every((t) => has(t) === 1) && withText((t) => t === "codex" || t === "Codex").length >= 1 && has("[wk-4]") === 1, "a circle: " + shownTeam());
  for (const bad of [C(4) + "=" + C(4) + "=Own lead", C(4) + "=x=Task", C(4) + "=" + C(1), C(4) + "=" + C(1) + "=Task=more", C(4) + "=" + C(1) + "=$(id)", C(4) + "=" + C(9) + "=No such tab"]) {
    team({ links: [bad] });
    must(has("[wk-4]") === 1 && !teamLine() && !all().some((t) => t.startsWith("← ")), "a malformed link counts: " + bad);
  }
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});
// The watcher's time is that of the tab, so it says nothing about which of two records of the tab is the newer one.
check("with the watcher's time on a tab, the newest of its two cmux records still wins", () => {
  const W = (n) => "99999999-0000-0000-0000-00000000000" + n;
  ctx.__setData("workspaces", JSON.stringify([{
    id: "99999999-0000-0000-0000-0000000000AA", title: "two", directory: "/work/two", color: "#336699", selected: true, unread: 0, prs: [],
    description: ["/work/two", "@home: " + HOME, W(1) + ": tool opencode · since " + (EPOCH - 60)].join(" | "),
    tabs: [tab(1, "two records", { id: W(1) })],
    agents: [{ ...agent("old", W(1), "idle", "claude"), lastActivityAt: EPOCH - 9000 }, { ...agent("new", W(1), "idle", "opencode"), lastActivityAt: EPOCH - 90 }],
  }]));
  must(withText((t) => t === "Send /context").length === 0, "the row is that of the old claude record: it offers a command that opencode does not have");
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});
// A Claude Code session in VS Code, in another terminal or in the background has no cmux tab, so cmux does not know it.
check("a session that runs outside cmux has a row and is in the head counts; a tap does nothing, as the panel cannot open it", () => {
  const item = (pid, where, look, name, folder = "docs") => [pid, where, look, EPOCH - 300, folder, name].join("=");
  const outside = (...items) => ctx.__setData("workspaces", JSON.stringify([{ ...workspaces[0], description: apiDescription + " | @outside: " + items.join(";") }, ...workspaces.slice(1)]));
  const shown = (t) => withText((x) => x === t).length;
  const field = () => reachable().find((n) => n.type === "textfield" && n.props.placeholder === "Search agents");
  const search = (text) => ctx.__dispatch(field().id, "edit", JSON.stringify({ text }));
  ctx.__setData("workspaces", JSON.stringify(workspaces));
  must(shown("OUTSIDE CMUX") === 0, "the block shows with nothing in it");
  outside(item(206, "VS Code", "idle", "tokens report"), item(208, "background", "needs_input", "far-g8", ""));
  must(shown("OUTSIDE CMUX") === 1 && shown("[tokens report]") === 1 && shown("VS Code · docs") === 1 && shown("[far-g8]") === 1 && shown("background") === 1, "no rows: " + textOf());
  must(shown("2 need you") === 1 && shown("3 idle") === 1 && shown("2 working") === 1, "the head does not count them");
  const row = parentOf(parentOf(withText((t) => t === "[tokens report]")[0].id).id);
  must(subtree(row).some((n) => n.props.text === "5m") && subtree(row).some((n) => /cannot open it/.test(n.props.help ?? "")), "the row does not say since when, or that the panel cannot open it");
  must(!tapTarget(withText((t) => t === "[tokens report]")[0]), "a tap on the row does something");
  // The one that waits is a card, as a session in a tab is; a wait of more than a day goes back to the block.
  const block = (name) => { const texts = withText(() => true).map((n) => n.props.text); return texts.slice(0, texts.indexOf("[" + name + "]")).filter((t) => ["NEEDS YOU", "OUTSIDE CMUX"].includes(t)).pop(); };
  must(block("far-g8") === "NEEDS YOU" && block("tokens report") === "OUTSIDE CMUX", "a session outside cmux that waits is no card: " + block("far-g8"));
  const outsideCount = () => { const texts = withText(() => true).map((n) => n.props.text); return texts[texts.indexOf("OUTSIDE CMUX") + 1]; };
  must(outsideCount() === "1", "the block also counts the one that is a card: " + outsideCount());
  outside(item(206, "VS Code", "idle", "tokens report"), item(208, "background", "needs_input", "far-g8", "").replace(String(EPOCH - 300), String(EPOCH - 90000)));
  must(shown("1 older than a day") === 1 && shown("[far-g8]") === 1 && block("far-g8") === "OUTSIDE CMUX", "an old wait outside cmux is a card, or is gone: " + block("far-g8"));
  outside(item(206, "VS Code", "idle", "tokens report"), item(208, "background", "needs_input", "far-g8", ""));
  // A chip keeps the rows that it counts; "Here" and the view by state.
  tap(withText((t) => t === "2 need you")[0]);
  must(shown("[far-g8]") === 1 && shown("[tokens report]") === 0, "the needs filter");
  tap(withText((t) => t === "2 need you")[0]);
  tap(tapTarget(withText((t) => t === "Here")[0]));
  must(shown("OUTSIDE CMUX") === 0, "Here shows a session of no workspace");
  search("vs code");
  must(shown("[tokens report]") === 1, "a search with Here on does not find a session outside cmux");
  search("");
  tap(tapTarget(withText((t) => t === "Here")[0]));
  tap(withText((t) => t === "By state")[0]);
  must(shown("OUTSIDE CMUX") === 1 && shown("[tokens report]") === 1, "the view by state leaves them out");
  must(shown("[far-g8]") === 1 && block("far-g8") === "NEEDS YOU", "the view by state has the one that waits in another section: " + block("far-g8"));
  tap(withText((t) => t === "Sessions")[0]);
  search("vs code");
  must(shown("[tokens report]") === 1 && shown("[far-g8]") === 0, "a search by place");
  search("");
  // Text from another program: an item of another form is left out.
  for (const bad of ["x=VS Code=idle=1=docs=a", "1=VS Code=asleep=1=docs=a", "1=VS Code=idle=1=docs=$(id)", "1=VS Code=idle=1=docs=a=b", "1=VS Code=idle"]) {
    outside(bad);
    must(shown("OUTSIDE CMUX") === 0, "a malformed item shows: " + bad);
  }
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});
check("five chips with a two-digit count stand on one line", () => {
  // Seen on a real Mac: "you 3" stood alone on a second line, for 0.4 pt.
  const id = (n) => "ABABABAB-0000-0000-0000-0000000000" + String(n).padStart(2, "0");
  const ns = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  ctx.__setData("workspaces", JSON.stringify([{
    id: "ws-chips", title: "ignored", directory: "/work/chips", color: "#336699", selected: true, unread: 0,
    description: ["/work/chips", "@home: " + HOME, ...ns(1, 7).map((n) => "s-" + n + ": sonnet" + (n <= 3 ? " · next you read it" : "") + (n === 4 ? " · pr #7 open" : ""))].join(" | "),
    tabs: ns(1, 17).map((n) => tab(1, n <= 7 ? "[s-" + n + "] Work " + n : "zsh " + n, { id: id(n), surfaceId: "SF-c" + n })),
    agents: [...ns(1, 7).map((n) => agent("c" + n, id(n), "idle", "claude", { lastActivityAt: EPOCH - 7200 })),
      ...ns(8, 17).map((n) => agent("c" + n, id(n), "ended", "claude", { lastActivityAt: EPOCH - 86400 }))], prs: [],
  }]));
  for (const n of withText((x) => x === "✕ Reset")) tap(n);  // a filter of an earlier check
  const chips = reachable().filter((n) => n.props.cornerRadius === 12);
  const shown = chips.map((c) => (c.children ?? []).map(node).map((n) => n.props.text).filter(Boolean).join(" "));
  must(["PR 1", "1h+ 7", "you 3", "ended 10"].every((t) => shown.includes(t)), "the fixture has other chips: " + shown.join(", "));
  const lineOf = (n) => { let p = parentOf(n.id); while (p && !/HStack/i.test(p.type)) p = parentOf(p.id); return p?.id; };
  must(new Set(chips.map(lineOf)).size === 1 && lineOf(chips[0]), "the chips take more than one line: " + shown.join(", "));
  ctx.__setData("workspaces", JSON.stringify(workspaces));
});

console.log(failed === 0 ? "\nOK: all checks passed (runtime: " + path.basename(path.dirname(runtimePath)) + ")" : "\nFAILED: " + failed + " check(s)");
process.exit(failed === 0 ? 0 : 1);
