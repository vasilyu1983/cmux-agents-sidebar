// SPDX-License-Identifier: GPL-3.0-or-later
// Agents panel for the cmux right sidebar. Started from a panel template that ships with cmux (GPL-3.0-or-later).
// panel-subagents: right-sidebar demo. Every coding-agent session cmux is
// tracking (Claude Code, Codex, ...), grouped by workspace: status dot,
// first-prompt title, live elapsed time, kind + directory metadata, and a
// working/needs-input/idle summary. Click a row to jump to the workspace and
// focus the terminal the agent runs in.
//   cmux right-sidebar set custom panel-subagents

// Colours of the rows, bands, child and detail rows. META is the dim text: times, counts, marks.
const META = "#B4B4BA";
const TEXT2 = "#D1D1D6";
// Text hues. Orange means the owner is needed.
const ORANGE = "#FF9F0A";
const BLUE_TEXT = "#5AA9FF";
const PURPLE_TEXT = "#D68BFF";
const RED_TEXT = "#FF6B61";
// The dot and fill of a session that finished and was not seen.
const DONE_DOT = "#BF5AF2";
// The fill of a pill that only informs.
const NEUTRAL = "#FFFFFF14";

const [query, setQuery] = signal("");
const [showLimitsS, setShowLimitsS] = signal(null);
// The view (chip, sort, scope, ended rows, folded groups) survives a panel reload. A panel has no storage of its
// own, so each change goes into a workspace description as one part: "@view: t=<epoch>,c=<chip|all>,a=0,s=1,e=0,l=0,f=0"
// ("l" = the Limits view; a part without it reads as 0).
// label-tabs.py rebuilds the description and keeps that part. A signal here holds null until a click; before
// the first click the value comes from the newest "@view" part (t). "f" is the fold of the workspace that carries it.
const [scopeAllS, setScopeAllS] = signal(null);
const [showEndedS, setShowEndedS] = signal(null);
const [filterS, setFilterS] = signal(null);
// Groups folded or opened since the reload (workspace id -> Bool) and sessions whose subagent rows are open (row id -> true).
const [collapsedS, setCollapsedS] = signal({});
const VIEW_RE = /^@view: ([a-z]=[a-z0-9]{1,12}(?:,[a-z]=[a-z0-9]{1,12}){0,7})$/;
// A workspace description as text. One that began empty holds only the parts of label-tabs.py, and cmux trims it to
// "| api-3f: Fable ...": the empty folder part comes back, so the first part is always the folder and never a session.
const descOf = (w) => { const d = String(w.description ?? ""); return d.startsWith("| ") ? " " + d : d; };
const saved = computed(() => {
  let best = {};
  let bestT = -1;
  const folds = {};
  for (const w of data.workspaces() ?? []) {
    for (const part of descOf(w).split(" | ")) {
      const m = VIEW_RE.exec(part);
      if (!m) continue;
      const v = Object.fromEntries(m[1].split(",").map((kv) => kv.split("=")));
      if (v.f === "1") folds[w.id] = true;
      if ((Number(v.t) || 0) > bestT) { bestT = Number(v.t) || 0; best = v; }
    }
  }
  return { c: best.c ?? "", a: best.a === "1", s: best.s !== "0", e: best.e === "1", l: best.l === "1", folds };
});
// Pinned sessions: "@pin: api-3f,lead-1" in the description of their workspace, by session name. A pinned row shows
// in the "PINNED" block at the top of the list in place of in its group. A click changes pinsS at once; the
// description follows.
const PIN_NAME = /^[A-Za-z0-9._-]{1,40}$/;
const [pinsS, setPinsS] = signal({});
const pinsOf = (w) => pinsS()[w.id] ?? (descOf(w).split(" | ").find((p) => p.startsWith("@pin: ")) ?? "").slice(6).split(",").filter((n) => PIN_NAME.test(n));
// A pin keys on the session id when the watcher gives one, so a renamed session keeps its pin; else on the name.
const pinKey = (row) => (row.sid || row.sessName || "");
const isPinned = (w, row) => pinsOf(w).some((p) => p && (p === row.sid || p === row.sessName));
function togglePin(row) {
  const w = (data.workspaces() ?? []).find((x) => x.id === row.wsId);
  if (!w || !PIN_NAME.test(pinKey(row))) return;
  const now = pinsOf(w);
  const next = isPinned(w, row) ? now.filter((n) => n !== row.sid && n !== row.sessName) : [...now, pinKey(row)];
  setPinsS({ ...pinsS(), [w.id]: next });
  const parts = descOf(w).split(" | ").filter((p) => !p.startsWith("@pin: "));
  cmux("workspace.action", { workspace_id: w.id, action: "set_description", description: [...parts, ...(next.length ? ["@pin: " + next.join(",")] : [])].join(" | ") });
}
const scopeAll = () => scopeAllS() ?? saved().s;
const showEnded = () => showEndedS() ?? saved().e;
const showLimits = () => showLimitsS() ?? saved().l;
const collapsed = () => ({ ...saved().folds, ...collapsedS() });
// Rows grouped by state (needs you, running, finished, recent, idle) in place of by workspace. Not saved.
const [byState, setByState] = signal(false);
// The Limits view grouped per tool (which account of a tool has room) in place of per account. Not saved.
const [limitsByTool, setLimitsByTool] = signal(false);
// The end of a window line in Limits: the time left ("1d 12h", default) or the reset time ("Wed 23:00"). Not saved.
const [limitsAt, setLimitsAt] = signal(false);
const [openKids, setOpenKids] = signal({});
const [openInfo, setOpenInfo] = signal({});
// The workspaces with no session fold into one line at the end of the list; a click opens them. Not saved.
const [openIdle, setOpenIdle] = signal(false);
// The same for the sessions that have waited for more than a day: one line at the end of NEEDS YOU. Not saved.
const [openOld, setOpenOld] = signal(false);
// The lines of a lead's workers, by the lead's tab id: true is open, false is folded, none is the panel's own choice
// (expandTeam). Not saved.
const [openCrew, setOpenCrew] = signal({});
// The account filter: "" = every account. Not saved; it lasts until the panel reloads.
const [acctFilter, setAcctFilter] = signal("");
// One fixed colour per account name. The status line script uses the same list and the same sum, so a session
// and its row carry one colour.
const ACCT_COLORS = ["#5fd7ff", "#af87ff", "#ff87d7", "#00d7af", "#d7d75f", "#5fafff"];
const acctColor = (name) => {
  let h = 0;
  for (const ch of String(name ?? "")) h = (h * 31 + ch.charCodeAt(0)) % 1000003;
  return ACCT_COLORS[h % ACCT_COLORS.length];
};
const flip = (get, set, id) => set({ ...get(), [id]: !get()[id] });
// One filter chip at a time ("" = all rows), and the row order: tab order, or the sessions that need attention first.
const filter = () => { const c = filterS() ?? saved().c; return FILTERS.some((f) => f[0] === c) ? c : ""; };
// Each chip is a short mark, so the row fits a narrow panel; the full name shows on hover.
const FILTERS = [["needs", "!", "needs you"], ["done", "✓", "finished, not seen"], ["working", "▶", "working"], ["ctx", "80%", "context 80% or more"], ["pr", "PR", "has a PR"], ["idle", "1h+", "idle for 1 hour or more"], ["you", "you", "the next step is yours"], ["push", "push", "commits that no remote holds"]];
// "Next: you push both repos": the next step is the reader's when the line starts with "you" or "owner".
const yours = (next) => /^(you|owner)\b/i.test(next ?? "");
// The kind of a step that names the owner, for its NEEDS YOU card: "run", "decide", "review" or "do"; "" when the
// line says the owner has nothing to do. The rules and their order are those of classify_wait in the workflow audit
// (analyze.py): a run verb at the start wins, so "you run the merge command" is run, not decide.
const stepTag = (next) => {
  const n = String(next ?? "").toLowerCase().replace(/^[*_ .]+|[*_ .]+$/g, "");
  if (/^(nothing\b|none\b|no action)/.test(n) || n.includes("nothing from you")) return "";
  if (/^(you |the owner |owner )?(run|paste|type|execute|copy|push|restart|reload|install|log ?in|grant|start|stop|add|set|open)\b/.test(n)) return "run";
  if (/approv|merge|confirm|go-ahead|go ahead|\byes\b|decid|choose|pick|answer|reply|\bsay\b|tell me|which|whether|sign[- ]off|green[- ]light/.test(n)) return "decide";
  if (/\brun\b|\btype\b|paste|execute|install|log ?in|login|auth|restart|reload|open |grant|set |add .*(key|secret|token)|!/.test(n)) return "run";
  if (/review|read|check|look|verify|test|try|inspect|confirm/.test(n)) return "review";
  return "do";
};
// The step without the words that its card says already: "you run git push" after the tag "run" reads "git push".
const stepText = (next, tag) => {
  const s = String(next ?? "").replace(/^(?:you|the owner|owner)\b(?!['’])[\s:,]*/i, "");
  const m = /^([a-z]+):?\s+(.+)$/i.exec(s);
  return (m && m[1].toLowerCase() === tag ? m[2] : s) || String(next ?? "");
};
// sess.look is the state the row shows (lookOf); sess.done marks "finished, not seen". Without them, the cmux status counts.
const chipHit = (id, a, sess, epoch) =>
  id === "needs" ? (sess.look ?? a.status) === "needs_input" || owes(a, sess)
    : id === "done" ? Boolean(sess.done)
    : id === "working" ? (sess.look ?? a.status) === "working"
    : id === "ctx" ? sess.ctx >= 80
    : id === "pr" ? Boolean(sess.pr)
    : id === "idle" ? (sess.look ?? a.status) === "idle" && epoch - (a.lastActivityAt ?? epoch) > 3600
    : id === "you" ? (sess.look ?? a.status) !== "working" && yours(sess.next)
    : id === "push" ? sess.ahead > 0
    : false;

// Writes the view into the description of one workspace. Nothing is written while no description carries
// "@home" (label-tabs.py does not run then, and the part would stay as loose text in the workspace list).
function persist(next, wsId, fold) {
  const all = data.workspaces() ?? [];
  const w = all.find((x) => x.id === wsId);
  if (!w || !all.some((x) => /(?:^| \| )@home: /.test(String(x.description ?? "")))) return;
  const on = (b) => (b ? 1 : 0);
  const part = "@view: t=" + (data.clock()?.epoch ?? 0) + ",c=" + (next.c || "all") + ",a=" + on(next.a)
    + ",s=" + on(next.s) + ",e=" + on(next.e) + ",l=" + on(next.l) + ",f=" + on(fold ?? collapsed()[wsId]);
  const parts = descOf(w).split(" | ").filter((p) => !p.startsWith("@view: "));
  cmux("workspace.action", { workspace_id: wsId, action: "set_description", description: [...parts, part].join(" | ") });
}
// One change of the view: c = chip, a = attention sort, s = all workspaces, e = ended rows, l = the Limits view.
function setView(patch) {
  // "a" was the attention sort; the panel has no such control now, and the saved view keeps the field as off.
  const next = { c: filter(), a: false, s: scopeAll(), e: showEnded(), l: showLimits(), ...patch };
  setFilterS(next.c); setScopeAllS(next.s); setShowEndedS(next.e); setShowLimitsS(next.l);
  persist(next, data.selectedId());
}
function toggleFold(wsId) {
  const fold = !collapsed()[wsId];
  setCollapsedS({ ...collapsedS(), [wsId]: fold });
  persist({ c: filter(), a: false, s: scopeAll(), e: showEnded(), l: showLimits() }, wsId, fold);
}
// Fold or open every group that the list shows now (a filter narrows the list, so it narrows this too).
const foldable = () => entries().filter((e) => e.kind === "header" && e.wsId && e.count > 0);
const anyOpen = () => foldable().some((e) => !e.folded);
function foldAll(fold) {
  const ids = foldable().map((e) => e.wsId);
  setCollapsedS({ ...collapsedS(), ...Object.fromEntries(ids.map((id) => [id, fold])) });
  const next = { c: filter(), a: false, s: scopeAll(), e: showEnded(), l: showLimits() };
  for (const id of ids) persist(next, id, fold);
}

// One agent record per tab: cmux can keep an older live record for the same tab. The record that waits or works
// wins, then the newest, then the first in the list. An ended record is never picked. The rows and the hive use this.
// Newest by cmux's own time (cmuxAt): the watcher's time is one per tab, so both records have the same.
const tabOf = (w, a) => (w.tabs ?? []).find((t) => t.id === a.panelId || (a.surfaceId && t.surfaceId === a.surfaceId));
// A tool that runs in a tab while cmux has no live agent for it (cmux can lose its record of a session that runs): the
// watcher names the tool ("tool codex"), so the tab gets an agent here. It is idle, or what the watcher says (lookOf);
// cmux reported no time, so it has the watcher's ("since") or none. A Claude Code session that moved to the background
// is such a case too. The watcher's time also wins over the time of an agent that cmux lists: cmux can miss a pause.
function agentsOf(w) {
  const models = sessionsOf(w);
  const timed = (a, since) => (since ? { ...a, sinceEpoch: since, lastActivityAt: since, cmuxAt: a.lastActivityAt } : a);
  const agents = (w.agents ?? []).map((a) => (a.status === "ended" ? a : timed(a, sessFields(models, tabOf(w, a)).since)));
  const taken = new Set(agents.filter((a) => a.status !== "ended").map((a) => tabOf(w, a)?.id));
  return [...agents, ...(w.tabs ?? []).flatMap((t) => {
    const s = sessFields(models, t);
    return s.tool && !s.ended && !taken.has(t.id) ? [timed({ id: "tool:" + t.id, status: "idle", panelId: t.id, kind: s.tool, title: "", directory: "" }, s.since)] : [];
  })];
}
function onePerTab(w, agents = agentsOf(w)) {
  const best = new Map();
  const at = (a) => a.cmuxAt ?? a.lastActivityAt ?? 0;
  for (const a of agents) {
    if (a.status === "ended") continue;
    const tab = tabOf(w, a);
    const key = tab?.id ?? a.panelId ?? a;
    const old = best.get(key)?.a;
    const better = !old || statusOf(a).rank < statusOf(old).rank
      || (statusOf(a).rank === statusOf(old).rank && at(a) > at(old));
    if (better) best.set(key, { a, tab });
  }
  return [...best.values()];
}
const costOf = (w) => Object.values(sessionsOf(w)).reduce((sum, x) => sum + (parseFloat(String(x.cost ?? "").slice(1)) || 0), 0);

// Fast commands, per tool. Each name was read in that tool's own documentation on 2026-11-14; a tool that is not
// listed here gets no command item. Antigravity (agy) compacts by itself and has no compact command.
// The match is on the tool name that cmux reports, in lower case.
const COMMANDS = [
  { match: "claude", compact: "/compact", usage: "/context", send: true },
  { match: "codex", compact: "/compact", usage: "/status" },
  { match: "opencode", compact: "/compact" },
  { match: "grok", compact: "/compact", usage: "/context" },
  { match: "agy", usage: "/context" },
  { match: "antigravity", usage: "/context" },
];
const commandsOf = (a) => {
  const tool = (String(a?.kind ?? "") + " " + String(a?.name ?? "")).toLowerCase();
  const found = COMMANDS.find((c) => tool.includes(c.match)) ?? {};
  // A row that cmux does not report (agentsOf) can be one pass old: a prompt can be open there by now, so copy only.
  return String(a?.id ?? "").startsWith("tool:") ? { ...found, send: false } : found;
};
// Types a command into the tab of an idle session and submits it (a line end submits; measured 2026-11-14).
// A session that works or waits is left alone: there the text could answer a prompt.
// Only tools with "send: true" get this: for them cmux was seen to report a waiting session as "needs_input".
// For the other tools the menu copies the command, and the owner pastes it.
// A row that the terminal screen shows as working or asking (row.look) is left alone too.
function sendCommand(row, text) {
  if (!text || !row.surfaceId || row.agent.status !== "idle" || row.look !== "idle") return;
  cmux("surface.send_text", { surface_id: row.surfaceId, workspace_id: row.wsId, text: text + "\n" });
}
// Close session tabs. The menus ask first: "Close tab" and "Close finished" are submenus whose only action is a
// named "Yes, close ..." item, so one stray click closes nothing. A closed Claude session comes back with /resume.
// "force": cmux refuses to close a tab with a running process without it (measured 2026-11-17), and every session
// tab has one. The named Yes item is the confirmation.
const closeTabs = (wsId, list) => { for (const x of list) cmux("surface.close", { surface_id: x.surfaceId, workspace_id: wsId, force: true }); };
const closeConfirm = (title, yes, run) => Menu(title, [Button(yes, run)]);

// label-tabs.py leaves "<folder> | api-3f: Fable 5.2 high · ctx 42% · $12.34 · lane lane/x · pr #644 needs grant ·
// cold 198K · waits permission prompt | ..." in the description. Returns session name -> its fields.
// "@" parts belong to the strip.
function sessionsOf(w) {
  const models = {};
  for (const part of descOf(w).split(" | ").slice(1)) {
    const at = part.indexOf(": ");
    if (at <= 0 || part.startsWith("@")) continue;
    const s = {};
    for (const f of part.slice(at + 2).split(" · ")) {
      if (f.startsWith("ctx ")) s.ctx = parseInt(f.slice(4), 10);
      // "tok 420000": the context tokens of the last call. Another form is left out.
      else if (f.startsWith("tok ")) { if (/^tok [1-9]\d{0,6}$/.test(f)) s.tok = Number(f.slice(4)); }
      else if (f.startsWith("$")) s.cost = f;
      else if (f.startsWith("waits ")) s.wait = f.slice(6);
      else if (f.startsWith("lane ")) s.lane = f.slice(5);
      else if (f.startsWith("pr ")) s.pr = f.slice(3);
      else if (f.startsWith("cold ")) s.cold = f;
      // "next you push": the last "Next:" line of the last reply. "comp 3": compactions. "ahead 2": commits that
      // no remote holds. "dup": another live session works in the same folder on the same branch.
      else if (f.startsWith("next ")) s.next = f.slice(5);
      // "cmd git push": the whole first `...` span of that line, uncut: the only text a Copy button copies. The
      // "next" text is cut and loses its marks, so it is never copied as a command.
      else if (f.startsWith("cmd ")) s.cmd = f.slice(4);
      // "said done": the word that the last reply starts with. Another form is left out.
      else if (f.startsWith("said ")) { const m = /^said (done|not done|blocked)$/.exec(f); if (m) s.said = m[1]; }
      else if (/^comp \d{1,4}$/.test(f)) s.comp = Number(f.slice(5));
      else if (/^ahead \d{1,3}$/.test(f)) s.ahead = Number(f.slice(6));
      else if (f === "dup") s.dup = true;
      // "prompt fix the login test": the owner's last request to the session, cut to 60 characters here.
      else if (f.startsWith("prompt ")) s.prompt = f.slice(7, 67);
      // "title Fix the login test": the title of the session in its tool, for a tab with no title of its own.
      else if (f.startsWith("title ")) s.title = f.slice(6, 54);
      // An ended tab (its session has gone): "ended", "sess <id>", "dir <folder>", "home <Claude Code folder>".
      // A field that does not have this form is left out.
      else if (f === "ended" || f === "gone" || f === "safe") s[f] = true;
      // "report ready": the last reply is a worker's report; "report sent" (nolead, unconfirmed): what
      // report-send.sh did with it. A word only; the report text never reaches the description.
      else if (f.startsWith("report ")) { const m = /^report (ready|sent|unsafe-hidden|unsafe-tag|unsafe-long|nolead|unconfirmed)$/.exec(f); if (m) s.report = m[1]; }
      else if (f.startsWith("sess ")) { if (/^sess [0-9a-f-]{36}$/.test(f)) s.sid = f.slice(5); }
      // "repo ~/work/app": the git checkout that the session works in, for "Show Changes".
      else if (/^(dir|home|last|brief|repo) /.test(f)) { const m = /^(dir|home|last|brief|repo) ([~/][^\t]{0,199})$/.exec(f); if (m) s[m[1]] = m[2]; }
      else if (f.startsWith("screen ")) {
        // "screen asks": the state read from the terminal screen, for a tool that publishes no state.
        // Only "working", "asks" and "idle" count; another form is left out.
        const m = /^screen (working|asks|idle)$/.exec(f);
        if (m) s.screen = m[1];
      }
      else if (f.startsWith("state ")) {
        // "state idle": authoritative state from the watcher (e.g. Antigravity DB), overriding stale cmux status.
        const m = /^state (working|idle|needs_input)$/.exec(f);
        if (m) s.state = m[1];
      }
      // "since 1797935044": epoch seconds when that state started. Another form is left out.
      else if (f.startsWith("since ")) { const m = /^since ([1-9]\d{8,11})$/.exec(f); if (m) s.since = Number(m[1]); }
      else if (f.startsWith("asked ")) {
        // "asked 1797935044": epoch seconds when the session started waiting (e.g. Antigravity DB).
        const m = /^asked ([1-9]\d{8,11})$/.exec(f);
        if (m) s.asked = Number(m[1]);
      }
      else if (f.startsWith("steps ")) {
        // "steps 2/5: Patch extractor": active checklist progress from update_steps.
        const m = /^steps (\d{1,3})\/([1-9]\d{0,2})(?:: (.*))?$/.exec(f);
        if (m && Number(m[1]) <= Number(m[2])) s.steps = { done: Number(m[1]), total: Number(m[2]), current: (m[3] ?? "").slice(0, 48) };
      }
      else if (f.startsWith("tool ")) {
        // "tool agy": identifies the tool for resume commands and display when cmux kind is generic.
        const m = /^tool ([a-z][a-z0-9-]{0,11})$/.exec(f);
        if (m) s.tool = m[1];
      }
      else if (f.startsWith("acct ")) {
        // "acct work": the account of the session, a short name from your account list. Another form is left out.
        const m = /^acct ([a-z0-9-]{1,16})$/.exec(f);
        if (m) s.acct = m[1];
      }
      else if (f.startsWith("profile ")) {
        // "profile sandbox": the start profile the tool runs with (AGENT_PROFILE). Another form is left out.
        const m = /^profile ([a-z0-9-]{1,16})$/.exec(f);
        if (m) s.profile = m[1];
      }
      else if (f.startsWith("wrong ")) {
        // "wrong work": the folder rules name this account for the session's folder, and the session runs on another.
        const m = /^wrong ([a-z0-9-]{1,16})$/.exec(f);
        if (m) s.wrong = m[1];
      }
      else if (f.startsWith("sub ")) {
        // "sub 2/7: Explore repo; Review diff": subagents from the Claude Code records, running ones by name.
        // A field that does not have this form is left out.
        const m = /^sub (\d{1,4})\/(\d{1,4})(?:: (.*))?$/.exec(f);
        if (m) s.subs = { run: Number(m[1]), total: Number(m[2]), names: m[3] ? m[3].split("; ") : [] };
      }
      else if (f.startsWith("with ")) {
        // "with app.py ↔ web-9c; db.py ↔ api-3f": the files of an overlap, each with the other session that edits it.
        // 3 pairs at most; a pair that does not have this form is left out.
        const pairs = f.slice(5).split("; ").map((p) => p.split(" ↔ ").map((x) => x.trim())).filter((p) => p.length === 2 && p[0] && p[1]);
        if (pairs.length) s.overlapWith = pairs.slice(0, 3).map((p) => p[0] + " ↔ " + p[1]);
      }
      else if (/^(err|loop|overlap|silent) /.test(f)) {
        // Health from the watcher: "err 3" failed tool calls and API errors, "loop 6" failed tool calls in a row,
        // "overlap 2" files that another session also edited, "silent 1" subagents with no output for 10 minutes.
        // Only a whole number from 1 to 9999 counts; another form is left out (and is not taken for the model).
        const m = /^(err|loop|overlap|silent) ([1-9]\d{0,3})$/.exec(f);
        if (m) s[m[1]] = Number(m[2]);
      }
      else s.model = f;
    }
    models[part.slice(0, at)] = s;
  }
  return models;
}
// The command that resumes an ended Claude Code or Antigravity session in its folder and with its account folder.
const shq = (x) => (/^[\w~/.+-]+$/.test(x) ? x : "'" + x.replace(/'/g, "'\\''") + "'");
const resumeOf = (s) => (!(s.ended && s.sid) ? ""
  : s.tool === "agy"
    ? (s.dir ? "cd " + shq(s.dir) + " && " : "") + "agy --resume " + s.sid
    : (s.dir ? "cd " + shq(s.dir) + " && " : "") + (s.home && s.home !== "~/.claude" ? "CLAUDE_CONFIG_DIR=" + shq(s.home) + " " : "")
      + "claude --resume " + s.sid);
// The tabs whose session has gone and that cmux lists no agent for: the watcher still names them ("ended"), so each
// gets a row of its own, with the folder that the watcher kept.
const endedTabs = (w, models) => (w.tabs ?? []).filter((t) => models[String(t.id ?? "").toUpperCase()]?.ended
  && !(w.agents ?? []).some((b) => b.panelId === t.id || (b.surfaceId && b.surfaceId === t.surfaceId)))
  .map((t) => ({ id: "ended:" + t.id, status: "ended", panelId: t.id, kind: "claude", title: "", directory: models[String(t.id).toUpperCase()].dir ?? "",
    lastActivityAt: data.clock()?.epoch ?? 0 }));
const sessionName = (tabTitle) => (/^\[(.+?)(?: [!?]| ended)?\]/.exec(tabTitle ?? "") ?? [])[1];
// Context tokens, short: "420K", "1.2M" (one decimal only from 1M); "" when unknown.
const tokText = (t) => (!(t > 0) ? "" : t >= 999500 ? (t / 1e6).toFixed(1) + "M" : t >= 1000 ? Math.round(t / 1000) + "K" : String(t));
// "1 file", "2 files".
const many = (n, one, more) => n + " " + (n === 1 ? one : more);
// The fields of the session in a tab: by session name, and by tab id for a tool without a session name.
const sessFields = (models, tab) => ({ ...(models[sessionName(tab?.title)] ?? {}), ...(models[String(tab?.id ?? "").toUpperCase()] ?? {}) });

// Status vocabulary (workspaces[i].agents[j].status). In-flight states get a
// strong dot; settled states are muted, matching how a roster reads at a
// glance: color answers "does anything need me?", text answers "what is it?".
const STATUS = {
  needs_input: { color: "#FF9F0A", label: "Needs input", rank: 0 },
  working: { color: "#4DA3FF", label: "Working", rank: 1 },
  idle: { color: "#34C75990", label: "Idle", rank: 2 },
  ended: { color: "#7f7f7f66", label: "Ended", rank: 3 },
};
const statusOf = (a) => STATUS[a.status] ?? { color: "#7f7f7f66", label: a.status, rank: 9 };
// Running subagents: what cmux reports; when it reports none, what label-tabs.py found in the Claude Code records.
const runningKids = (a, sess) => ((a.children ?? []).length > 0 ? a.children.filter((c) => c.running).length : sess.subs?.run ?? 0);
// A session that ended its turn while its subagents still run waits on its agents, not on the owner. cmux can report
// it as "needs_input". It is that case only with the plain "input" that label-tabs.py writes when the tool names no
// ask. A named reason (a permission, a question), a menu on the screen, or no reason yet (the description can trail
// the cmux state by one watcher pass) always asks.
const onAgents = (a, sess) => a.status === "needs_input" && sess.screen !== "asks"
  && sess.wait === "input" && runningKids(a, sess) > 0;
// The state a row shows. An authoritative watcher state (sess.state, e.g. Antigravity DB) wins while the session is
// live; otherwise a cmux "working" or "needs_input" wins, and an ended record stays ended. A session on its agents
// shows idle: its turn ended. Otherwise "screen asks" / "screen working" from the watcher counts.
const lookOf = (a, sess) =>
  onAgents(a, sess) ? "idle"
    : sess.ended && a.status !== "working" && a.status !== "needs_input" ? "ended"
    : a.status !== "ended" && sess.state ? sess.state
    : a.status === "working" || a.status === "needs_input" || a.status === "ended" ? a.status
    : sess.screen === "asks" ? "needs_input" : sess.screen === "working" ? "working" : a.status;
// A session whose turn ended with a step for the owner ("Next: you run ...") waits for the owner as an ask does, so
// NEEDS YOU and its head count hold it too. Not while its subagents run: it waits on them first. Its state stays idle.
const owes = (a, sess) => lookOf(a, sess) === "idle" && yours(sess.next) && runningKids(a, sess) === 0 && stepTag(sess.next) !== "";
// A session whose next step is the reader's has the orange of "needs you", as its card and its chip. Only a session
// that is blocked on a prompt also has the fill and the halo.
const dotColor = (row) => (row.done ? DONE_DOT : row.owed ? ORANGE : (STATUS[row.look] ?? statusOf(row.agent)).color);

// Ended sessions stay visible briefly (a just-finished agent is still news),
// then hide behind the Ended toggle.
const ENDED_VISIBLE_SECS = 15 * 60;
// A wait older than this leaves the cards of NEEDS YOU: the owner answers most steps within an hour, and the few that
// stay longer stood on top for days (the longest wait is first) and hid the new ones.
const OLD_WAIT_SECS = 24 * 3600;

const matches = (text) => {
  const q = query().trim().toLowerCase();
  if (!q) return true;
  return String(text ?? "").toLowerCase().includes(q);
};

function fmtElapsed(secs) {
  const s = Math.max(0, Math.floor(secs));
  if (s < 60) return s + "s";
  const m = Math.floor(s / 60);
  if (m < 60) return m + "m";
  const h = Math.floor(m / 60);
  return h < 24 ? h + "h " + String(m % 60).padStart(2, "0") + "m" : Math.floor(h / 24) + "d " + (h % 24) + "h";
}

// Time until a reset: "42m", "5h 10m", "2d 5h".
function fmtLeft(secs) {
  const m = Math.max(0, Math.floor(secs / 60)), h = Math.floor(m / 60), d = Math.floor(h / 24);
  return d ? d + "d " + (h % 24) + "h" : h ? h + "h " + (m % 60) + "m" : m + "m";
}
function fmtAgo(secs) {
  const s = Math.max(0, Math.floor(secs));
  if (s < 60) return s + "s";
  const m = Math.floor(s / 60);
  if (m < 60) return m + "m";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "h";
  return Math.floor(h / 24) + "d";
}

// Right-aligned time column: live elapsed for in-flight states (ticks with
// the 1s clock), the time since the last activity for settled ones.
function timeText(a, epoch, look, asked) {
  // A tab that only the watcher names has no time in cmux.
  if (String(a.id).startsWith("ended:")) return "";
  if (look === "needs_input" && asked) {
    return fmtElapsed(epoch - asked);
  }
  if ((a.status === "working" || a.status === "needs_input") && a.sinceEpoch) {
    return fmtElapsed(epoch - a.sinceEpoch);
  }
  if (a.lastActivityAt) return fmtAgo(epoch - a.lastActivityAt);
  return "";
}

// The text before the first " | " of a workspace description: the project folder.
const descHead = (w) => descOf(w).split(" | ")[0];
// The group name: the repository of a lane or worktree folder ("@repo:" from label-tabs.py), else the folder.
const repoOf = (w) => (descOf(w).split(" | ").find((p) => p.startsWith("@repo: ")) ?? "").slice(7, 47);
const groupName = (w) => repoOf(w) || dirTail(descHead(w)) || dirTail(w.directory) || w.title;
const dirTail = (d) => {
  const parts = String(d ?? "").split("/").filter((p) => p.length > 0);
  return parts.length ? parts[parts.length - 1] : "";
};

const PR_ALERT = /needs grant|refused|blocked/;
// The pills a row shows: 2 places and "+N" (cappedPills), then a bare "next" label when a place is free and the
// text of the line is the next step. A row with a "+N" pill has no room for the label.
const finishPills = (raw, nextl) => ((shown) => [...shown,
  ...(shown.length <= 2 && nextl ? [{ id: "nextl", text: "next", color: TEXT2, bg: "clear" }] : [])])(cappedPills(raw));
// The model that most rows of a group use; the first in tab order wins a tie. None for an empty group.
const usualModel = (rows) => {
  const n = {};
  for (const r of rows) if (r.model) n[r.model] = (n[r.model] ?? 0) + 1;
  // A tie names no model: with 2 Opus and 2 Sonnet rows neither is the usual one, and each row names its own.
  const [top, next] = Object.keys(n).sort((x, y) => n[y] - n[x]);
  return top && n[top] !== n[next] ? top : "";
};
// The pills of a row, in the order in which they matter. Orange: the owner is needed. Red: context 80% or more.
// An account keeps its colour, the view by state adds the workspace in its colour, every other pill is neutral.
function pillsOf(a, sess, w) {
  const out = [];
  const add = (id, text, color, bg, help) => { if (text) out.push({ id, text: String(text), color, bg, ...(help ? { help } : {}) }); };
  const plain = (id, text) => add(id, text, META, NEUTRAL);
  const wsName = groupName(w);
  if (byState()) add("ws", wsName, w.color || "#A0A0A5");
  add("wrong", sess.wrong ? "≠ " + sess.wrong : "", ORANGE);
  const alert = PR_ALERT.test(sess.pr ?? "");
  if (alert) add("pr", sess.pr, ORANGE);
  // One health mark at most, loop > overlap > silent. A loop is red, files that another session also edits and
  // silent subagents are yellow: they come before the context pill. The error count is a total of the whole session,
  // so every long session has one: it is in the row details and in the Inside view, not on the row.
  // The hover of an overlap names each file and the other session.
  const health = sess.loop ? ["loop " + sess.loop, RED_TEXT] : sess.overlap ? ["overlap " + sess.overlap, "#FFD60A", NEUTRAL, (sess.overlapWith ?? []).join(", ")]
    : sess.silent ? ["silent " + sess.silent, "#FFD60A", NEUTRAL] : null;
  if (health) add("health", ...health);
  add("ctx", sess.ctx >= 80 ? sess.ctx + "%" : "", RED_TEXT);
  // A worker that does not stand under its lead (a card, a filter, the view by state) names the lead here.
  plain("lead", sess.lead ? "← " + sess.lead : "");
  // The state word of the last reply, so "is it done?" needs no question. Only after the turn ended.
  if (sess.look === "idle") add("said", sess.said, sess.said === "done" ? "#30D158" : "#FFD60A", NEUTRAL, "the last reply starts with this word");
  // A lead with reports of its workers that are not sent yet (the line under the lead says it, but the view by state
  // has no such line); a worker's report that was sent, copied or not.
  if (byState()) add("reports", sess.reports ? sess.reports + (sess.reports > 1 ? " reports" : " report") : "", ORANGE);
  plain("report", sess.lead && sess.report !== "ready" ? (sess.report === "nolead" ? "no lead" : String(sess.report ?? "").startsWith("unsafe") ? "unsafe" : sess.report ?? "") : "");
  plain("ahead", sess.ahead > 0 ? "↑" + sess.ahead : "");
  plain("dup", sess.dup ? "dup" : "");
  // 10 compactions or more: yellow, a fresh session with a hand-over costs less. Fewer are normal for a long session
  // and stand in the details only.
  add("comp", sess.comp >= 10 ? "⟳" + sess.comp : "", "#FFD60A", NEUTRAL);
  plain("cold", sess.look === "idle" ? String(sess.cold ?? "").replace(/^cold /, "❄") : "");
  // An ended tab: "safe" when closing it loses no work (label-tabs.py close_safe), "lane gone" when its lane was deleted.
  add("gone", sess.ended && sess.gone ? "lane gone" : "", ORANGE);
  add("safe", sess.ended && sess.safe ? "safe" : "", "#30D158", NEUTRAL);
  // The account has a pill, in its colour. The tool has none: the end of the second line names the model or the tool.
  // A PR without an alert and the lane folder are not exceptions: they are in the detail lines only.
  add("tool", sess.acct, acctColor(sess.acct));
  return out;
}
// The second line shows 2 pills, each cut to 10 characters; "+N" stands for the rest and names them on hover.
// The pills have a fixed size, so their total must stay small: a row wider than the panel makes the whole panel
// wider than its place, and cmux then cuts it on both sides.
function cappedPills(all) {
  // A pill with a hover text of its own keeps it after its name.
  const full = (p) => (p.help ? p.text + ": " + p.help : p.text);
  const short = (p) => (p.text.length > 10 ? { ...p, text: p.text.slice(0, 9) + "…", help: full(p) } : p);
  if (all.length <= 2) return all.map(short);
  const rest = all.slice(2);
  return [...all.slice(0, 2).map(short), { id: "more", text: "+" + rest.length, color: META, bg: NEUTRAL, help: rest.map(full).join(" · ") }];
}
// A one-line row shows 2 bare marks: no tool and no folder. The workspace counts, in the view by state.
// A row has 3 pill places: cappedPills gives 3 pills at most. Each place is a plain text of the row. A pill in a
// group (a ForEach) shares the free width with the gap of the row in equal parts, so it is cut while the row has
// space; a fixed pill holds the row wider than a narrow sidebar, and cmux then cuts the panel at both edges.
// A place ranks above the text after it: the pills keep their whole text until the row has no space for them.
// An empty place has no text, no padding and no fill, so it takes no width.
const pillAt = (entry, i) => {
  const p = () => entry().pills[i];
  return Text(() => p()?.text ?? "").font(10).monospaced().weight("medium").lineLimit(1).truncation("tail")
    .color(() => p()?.color ?? META).paddingHorizontal(() => (p() ? 5 : 0)).paddingVertical(1)
    .background(() => (p() ? p().bg ?? p().color + "26" : "clear")).cornerRadius(4)
    .help(() => p()?.help ?? null)
    .marginLeading(() => (i && p() ? 5 : 0));
};
const pillRow = (entry) => [0, 1, 2].map((i) => pillAt(entry, i));
// Tabs whose session ended its turn (working or asking, then idle: a turn end can pass through "needs_input" before
// its wait reason arrives) while another tab had the focus: "finished, not seen", like
// the unread flag of cmux. The mark clears when the owner focuses the tab or the session works again. A session that
// is idle when the panel first sees it gets no mark. Kept in memory only: the one store of the panel is the "@view"
// part of a description, written on a click; a write from here would run on every data change.
const lastLook = {};
const unseenSet = {};
const unseenTabs = computed(() => {
  const live = new Set();
  for (const w of data.workspaces() ?? []) {
    const models = sessionsOf(w);
    for (const { a, tab } of onePerTab(w)) {
      if (!tab) continue;
      live.add(tab.id);
      const look = lookOf(a, sessFields(models, tab));
      if ((w.selected && tab.focused) || look === "working") delete unseenSet[tab.id];
      else if (look === "idle" && (lastLook[tab.id] === "working" || lastLook[tab.id] === "needs_input")) unseenSet[tab.id] = true;
      lastLook[tab.id] = look;
    }
  }
  for (const id of Object.keys(lastLook)) if (!live.has(id)) { delete lastLook[id]; delete unseenSet[id]; }
  // A string, so an unchanged set does not run the list again.
  return Object.keys(unseenSet).sort().join(",");
});

// READY TO LAUNCH: the worker blocks of a lead's packet, "@packets: <path>=<n>=<lead>=<tab>=<hash>=<title>;..." from
// label-tabs.py (the path, the block number, the lead's name, the tab of its launch, the prompt's hash and a short
// title; never the prompt text). Launch passes the hash, so agent-run.sh refuses a file changed since then. The path and the number reach a shell, so they are checked here again with the rule of agent-run.sh,
// which checks them once more and builds the prompt itself.
const PACKET_PATH = /^\/private\/tmp\/claude\/session-prompts-[A-Za-z0-9._-]+\.md$/;
const PACKET_TOOLS = ["claude", "codex", "agy"];
// The launches of this panel that the watcher has not reported yet: the card says "launched" at once, so a second
// click does not start a second worker. Not saved.
const [launchedNow, setLaunchedNow] = signal({});
const packets = computed(() => {
  const found = {};
  for (const w of data.workspaces() ?? []) {
    const part = descOf(w).split(" | ").find((p) => p.startsWith("@packets: "));
    for (const item of part ? part.slice(10).split(";").slice(0, 24) : []) {
      const [path, n, lead, tab, hash, title, ...more] = item.split("=");
      if (more.length || !PACKET_PATH.test(path ?? "") || !/^\d{1,3}$/.test(n ?? "") || !/^[A-Za-z0-9._-]{0,24}$/.test(lead ?? "")
        || !/^(?:[0-9A-F-]{36})?$/.test(tab ?? "") || !/^[0-9a-f]{16}$/.test(hash ?? "") || !/^[A-Za-z0-9 .,:()\/'-]{0,48}$/.test(title ?? "")) continue;
      found[path + "#" + n] = { path, n, lead, tab, hash, title, name: path.slice(36, -3) };
    }
  }
  return Object.values(found);
});
// Workers that AACC (a board that starts workers) has in its queue until the owner clicks Start there:
// "@aacc: <card id>=<tool>=<epoch>=<project>=<title>=<its lead's tab or nothing>;..." from label-tabs.py. Each is a
// NEEDS YOU card (startRow), and the line under its lead counts it.
const aaccStarts = computed(() => {
  const found = {};
  for (const w of data.workspaces() ?? []) {
    const part = descOf(w).split(" | ").find((p) => p.startsWith("@aacc: "));
    for (const item of part ? part.slice(7).split(";").slice(0, 12) : []) {
      const [id, tool, at, project, title, lead = "", ...more] = item.split("=");
      if (more.length || !/^(?:[0-9A-F-]{36})?$/.test(lead) || !/^[0-9a-f]{12}$/.test(id ?? "") || !/^[a-z]{1,12}$/.test(tool ?? "") || !/^\d{1,12}$/.test(at ?? "")
        || !/^[A-Za-z0-9 .,:()\/'-]{0,24}$/.test(project ?? "") || !/^[A-Za-z0-9 .,:()\/'-]{0,48}$/.test(title ?? "")) continue;
      // owed and wsColor: the orange "your turn" dot and a grey rail in the gutter, as the other rows have.
      found[id] = { key: "s:" + id, kind: "start", tool, askedAt: Number(at), project, title, lead, owed: true, wsColor: "#A0A0A5" };
    }
  }
  return Object.values(found);
});
// Claude Code sessions that run in no cmux tab (VS Code, another terminal, the background): "@outside: <pid>=<where>=<state>=
// <epoch>=<folder>=<name>;..." from label-tabs.py. cmux does not know them, so the panel lists them but cannot open them.
const outsideRuns = computed(() => {
  const found = {};
  for (const w of data.workspaces() ?? []) {
    const part = descOf(w).split(" | ").find((p) => p.startsWith("@outside: "));
    for (const item of part ? part.slice(10).split(";").slice(0, 24) : []) {
      const [pid, where, look, at, folder, name, ...more] = item.split("=");
      if (more.length || !/^\d{1,10}$/.test(pid ?? "") || !/^(?:needs_input|working|idle)$/.test(look ?? "") || !/^\d{1,12}$/.test(at ?? "")
        || !/^[A-Za-z0-9 .,:()\/'-]{0,12}$/.test(where ?? "") || !/^[A-Za-z0-9 .,:()\/'-]{0,24}$/.test(folder ?? "") || !/^[A-Za-z0-9 .,:()\/'-]{1,48}$/.test(name ?? "")) continue;
      found[pid] = { key: "o:" + pid, kind: "outside", look, at: Number(at), askedAt: Number(at), name: "[" + name + "]", place: [where, folder].filter(Boolean).join(" · "), wsColor: "#A0A0A5" };
    }
  }
  return Object.values(found);
});
// Workers and their leads: "@crew: <the worker's tab>=<the lead's tab>=<task>;..." from label-tabs.py. The link goes by tab, so
// a lead can have any name, and a Codex tab, which has none, can lead or work too. leadOf: worker tab id -> { tab: the
// lead's tab id, task }. leads: lead tab id -> { name, tabId, wsId, sid, queued: its workers that wait for a Start on the
// AACC board, workers: [{ tabId, name, look, word, due }] }. Tab ids are keys in capitals.
const CREW_LINK = /^([0-9A-F-]{36})=([0-9A-F-]{36})=([A-Za-z0-9 .,:()\/'-]{0,48})$/;
const crew = computed(() => {
  const leads = {}, leadOf = {}, tabs = {}, seen = {};
  const all = data.workspaces() ?? [];
  for (const w of all) {
    const models = sessionsOf(w), live = onePerTab(w);
    for (const t of w.tabs ?? []) {
      const a = live.find((x) => x.tab === t)?.a, sess = sessFields(models, t), title = sessionName(t.title);
      if (title) seen[title] = (seen[title] ?? 0) + 1;
      // Only Claude Code and Antigravity tabs carry a session name; another one goes by the name of its tool.
      tabs[String(t.id ?? "").toUpperCase()] = { tabId: String(t.id ?? ""), wsId: w.id, title, name: title || String(a?.kind ?? "") || "session", a, sess };
    }
  }
  // The session id of a lead comes by its name, so a name on two tabs gives none, and then no report can be sent.
  const leadAt = (id) => leads[id] ??= { name: tabs[id].name, tabId: tabs[id].tabId, wsId: tabs[id].wsId,
    sid: seen[tabs[id].title] > 1 ? "" : tabs[id].sess.sid ?? "", queued: 0, workers: [] };
  for (const w of all) {
    const part = descOf(w).split(" | ").find((p) => p.startsWith("@crew: "));
    for (const item of part ? part.slice(7).split(";").slice(0, 24) : []) {
      const [, worker, lead, task] = CREW_LINK.exec(item) ?? [];
      if (!tabs[worker] || !tabs[lead] || worker === lead || leadOf[worker]) continue;
      const { a, sess, name } = tabs[worker], look = a ? lookOf(a, sess) : "ended";
      leadOf[worker] = { tab: lead, task };
      leadAt(lead).workers.push({ tabId: worker, name, look, due: reportDue(sess.report, leadAt(lead).sid),
        word: look === "needs_input" || (a && owes(a, sess)) ? "needs" : look === "idle" ? sess.said ?? "idle" : look });
    }
  }
  for (const s of aaccStarts()) if (tabs[s.lead]) leadAt(s.lead).queued += 1;
  return { leads, leadOf };
});
// The details line of a worker's report, by the word from the watcher.
const REPORT_LINE = {
  ready: (lead) => "ready: Send report to " + lead + " (row menu)",
  sent: (lead) => "sent to " + lead + ": a busy lead reads it during its work",
  "unsafe-hidden": () => "copied: unsafe text (hidden characters); read it before you paste it",
  "unsafe-tag": () => "copied: unsafe text (closing tag); read it before you paste it",
  "unsafe-long": () => "copied: unsafe text (over 32 KB); read it before you paste it",
  nolead: (lead) => "copied: " + lead + " does not run in its tab now; paste it by hand",
  unconfirmed: () => "unconfirmed: cmux took no message; the report was copied when it could be",
};
// A report waits for the owner while a message to its lead can still work: not after it was sent, not when the script refused
// the text for good (unsafe, no record of the lead) and copied it, and not when the lead has no session id.
const reportDue = (report, leadSid) => Boolean(leadSid && /^(?:ready|unconfirmed)$/.test(report ?? ""));
// The ids that report-send.sh gets for a worker's report, or null: the worker's tab and session, the lead's tab
// and session. Only ids of these forms reach the shell.
const ID = /^[0-9A-Fa-f-]{36}$/, SID = /^[0-9a-f-]{36}$/;
function reportTarget(sess, tab) {
  const lead = crew().leads[sess.leadTab];
  // After "sent" the lead has the report: a second click would send it twice.
  if (!sess.report || sess.report === "sent" || !lead) return null;
  const t = { lead: sess.lead, workerTab: String(tab?.id ?? ""), workerSid: sess.sid ?? "", leadTab: lead.tabId, leadSid: lead.sid };
  return ID.test(t.workerTab) && SID.test(t.workerSid) && ID.test(t.leadTab) && SID.test(t.leadSid) ? t : null;
}
// The cards, with "launched" from the watcher or from this panel. The key holds that state and the tools of the
// menu, because a card is built once per key.
const readyCards = () => {
  // No packet, no menu: the panel's computed values run at load, before launchList exists.
  if (!packets().length) return [];
  const tools = launchList().filter((x) => PACKET_TOOLS.includes(x.tool));
  const sig = tools.map((x) => x.tool + "." + x.acct + "/" + x.profiles.join("/")).join(",");
  return packets().map((p) => {
    const launched = Boolean(p.tab || launchedNow()[p.path + "#" + p.n]);
    return { ...p, kind: "packet", launched, tools, key: "k:" + p.path + "#" + p.n + ":" + p.hash + (launched ? ":l:" : "::") + sig };
  });
};

// One flat entry list: workspace headers + agent rows, so a single keyed
// ForEach owns the whole roster (kind is encoded in the key, so templates
// stay stable across live updates).
const view = computed(() => {
  const epoch = data.clock()?.epoch ?? 0;
  const all = data.workspaces() ?? [];
  // A search text looks in every workspace, whatever the scope: a typed query must find the session.
  const scoped = scopeAll() || query().trim() ? all : all.filter((w) => w.selected);
  // Rows per account, counted before the filters: the number on each account chip.
  const accts = {};
  const out = [];
  const flat = [];  // every row of every workspace, for the view by state
  const waiting = [];
  const pinned = [];
  const waits = (r) => r.look === "needs_input" || r.owed;
  // A wait of more than a day is not a card, until the owner opens that line, filters or searches: the session stays in
  // its group, so no session is hidden.
  const oldWait = (r) => r.askedAt > 0 && epoch - r.askedAt > OLD_WAIT_SECS;
  const foldOld = !openOld() && filter() !== "needs" && !query().trim();
  const onTop = (r) => waits(r) && !(foldOld && oldWait(r));
  // A card of NEEDS YOU, in the top block and in the view by state. It stands outside its group, so its first pill is
  // the workspace. A key of its own keeps its template (agentRow) fixed. A worker's card names its lead in words.
  const asCard = (r) => ({ ...r, key: "n:" + r.key, needsCard: true, forLead: r.lead ? "for " + r.lead : "",
    pills: cappedPills([{ id: "ws", text: r.wsName, color: ink(r.wsColor), bg: NEUTRAL }, ...r.rawPills.filter((p) => p.id !== "ws" && p.id !== "lead")]) });
  const teams = {};  // lead's tab id -> the rows that stand under the lead, filled below
  // Under a lead: one line that counts its workers, then a line for each worker that stands here. A worker that stands
  // elsewhere (NEEDS YOU, PINNED) or waits for a Start is in the count only. The lines are open while there is something
  // to follow (a worker that works, waits for the owner, is not done or is blocked, an end that the owner did not see, a
  // report to send) and fold by themselves after that; a click on the line decides otherwise. The fold and the count are those of Orca's
  // nested sessions.
  const expandTeam = (r, into) => {
    const team = crew().leads[r.tabId];
    if (!team || byState()) return;
    const lines = team.workers.map((x) => (teams[r.tabId] ?? []).find((y) => y.tabId === x.tabId)).filter(Boolean);
    const shown = team.workers.filter((x) => x.word !== "ended" || lines.some((y) => y.tabId === x.tabId));
    const total = shown.length + team.queued;
    if (!total) return;
    const count = (word) => shown.filter((x) => x.word === word).length;
    const wait = count("needs") + team.queued, due = shown.filter((x) => x.due).length;
    const busy = lines.some((x) => x.look === "working" || waits(x) || x.done || x.focused || /^(?:not done|blocked)$/.test(x.said) || x.due);
    // A search or a filter shows each match, so then the line has nothing to fold and no mark.
    const forced = Boolean(query().trim() || filter() || acctFilter()), open = forced || (openCrew()[r.tabId] ?? busy), folds = lines.length > 0 && !forced;
    into.push({
      key: "g:" + r.key, kind: "crew", tabId: r.tabId, wsId: r.wsId, surfaceId: r.surfaceId, wsColor: r.wsColor, folds, open, auto: busy,
      text: (folds ? (open ? "▾ " : "▸ ") : "") + [many(total, "worker", "workers"),
        ...["working", "blocked", "not done", "idle", "done", "ended"].filter(count).map((word) => count(word) + " " + word)].join(" · "),
      alert: [wait ? many(wait, "needs you", "need you") : "", due ? many(due, "report", "reports") : ""].filter(Boolean).join(" · "),
      dots: open ? [] : lines.slice(0, 6).map(dotColor),  // more of them would make the row wider than a narrow panel
    });
    if (open) lines.forEach((x, i) => expand({ ...x, key: "w:" + (r.needsCard ? "n:" : "") + x.key, kind: "worker", wsColor: r.wsColor, last: i === lines.length - 1,
      // One pill. The result of a report that was not sent comes first: the owner has just asked for it.
      pills: cappedPills([x.rawPills.find((p) => p.id === "report" && p.text !== "sent") ?? x.rawPills.find((p) => /^(?:wrong|pr|health|ctx|report)$/.test(p.id))].filter(Boolean)) }, into));
  };
  // A row, then its detail lines and its subagent rows when the owner opened them, then its workers.
  const expand = (r, into) => {
    into.push(r);
    if (openInfo()[r.rowId]) {
      // All detail lines are one item: the list puts 3 pt between items, which broke the group line at every line.
      into.push({
        key: "d:" + r.key + ":" + r.info.map((l) => l[0] + "=" + l[1]).join("|"), kind: "detail", wsId: r.wsId,
        wsColor: r.wsColor, surfaceId: r.surfaceId,
        send: r.canSend ? { name: r.sessName || r.tabTitle, row: { surfaceId: r.surfaceId, wsId: r.wsId, agent: r.agent, look: r.look } } : null,
        warns: r.info.filter((l) => l[2] === "warn").map((l) => ({ id: l[0], value: l[1] })),
        // A gap opens each new group, and the first fact line when problem lines stand above it.
        lines: ((facts, warned) => facts.map((l, i) => ({ id: l[0], label: l[0], value: l[1], gap: i > 0 ? facts[i - 1][2] !== l[2] : warned,
          mono: /^(lane|branch|folder|pr|ports|resume|brief|last folder)$/.test(l[0]) })))(r.info.filter((l) => l[2] !== "warn"), r.info.some((l) => l[2] === "warn")),
      });
    }
    if (openKids()[r.rowId]) {
      // Records from disk carry a name and a state, no times and no id: the position is the key.
      const children = r.subs
        ? hiveSubs(r.subs).map((c, k) => ({ id: "s" + k, label: c.n, running: c.r, noTime: true }))
        : [...(r.agent.children ?? [])];
      children.sort((x, y) => (x.running === y.running ? (x.startedEpoch ?? 0) - (y.startedEpoch ?? 0) : x.running ? -1 : 1));
      for (const c of children) {
        into.push({ key: "c:" + r.key + ":" + c.id, kind: "child", wsId: r.wsId, surfaceId: r.surfaceId, wsColor: r.wsColor, agent: r.agent, child: c });
      }
    }
    // One row per tab: a worker's line must not stand in the list twice.
    if (r.kind === "agent" && rowAt[r.tabId]?.rowId === r.rowId) expandTeam(r, into);
  };
  // Rows per chip, counted before the chip filter: the number on each chip.
  const chips = Object.fromEntries(FILTERS.map((f) => [f[0], 0]));
  // Two workspaces in one folder have one group name: the second reads "api 2", the third "api 3".
  const seenNames = {};
  const shownName = {};
  for (const w of all) {
    const n = groupName(w);
    seenNames[n] = (seenNames[n] ?? 0) + 1;
    shownName[w.id] = seenNames[n] > 1 ? n + " " + seenNames[n] : n;
  }
  const idle = [];  // the bands of workspaces with no session
  const groups = [];
  for (const w of scoped) {
    const rows = [];
    const leftovers = [];  // ended tabs with nothing to lose, which the list leaves out
    const models = sessionsOf(w);
    const agents = agentsOf(w);
    const winners = new Set(onePerTab(w, agents).map((x) => x.a));
    for (const a of [...agents, ...endedTabs(w, models)]) {
      // The title of the tab that hosts the agent. label-tabs.py puts the session name there ("[api-3f] title"),
      // so the row shows which session it is, not only "Claude".
      const tab = tabOf(w, a);
      const tabTitle = tab?.title ?? "";
      // One live row per tab (onePerTab), even when Ended is on: cmux can keep stale non-ended records for one tab.
      if (a.status !== "ended" && !winners.has(a)) continue;
      // An ended session in a tab that still hosts a live one is a helper run or an earlier session of that tab
      //. It shows only with the Ended toggle.
      const liveInTab = agents.some((b) => b !== a && b.status !== "ended" && b.panelId === a.panelId);
      if (a.status === "ended" && !showEnded()
          && (liveInTab || epoch - (a.lastActivityAt ?? 0) > ENDED_VISIBLE_SECS)) continue;
      const ms = sessFields(models, tab);
      if (!matches(tabTitle) && !matches(a.title) && !matches(a.name) && !matches(a.kind)
          && !matches(w.title) && !matches(a.directory) && !matches(ms.acct) && !matches(accountMarks().tabs[String(tab?.id ?? "").toUpperCase()])
          && !matches(ms.prompt) && !matches(ms.title) && !matches(crew().leadOf[String(tab?.id ?? "").toUpperCase()]?.task)) continue;
      // Fields come by session name; the screen state of a tool without a session name comes by tab id.
      // An ended run in a tab that hosts a live session is an earlier run of that tab. The data of the tab (marks,
      // model, cost, request, focus) belongs to the live session, so the earlier run shows none of it.
      const earlier = a.status === "ended" && liveInTab;
      // All ended runs of one tab share one row: the newest of them. A closed session leaves helper runs behind in
      // its tab (a hook that starts the tool again, for one), and each of them would be a row of its own.
      const runs = a.status === "ended" ? (w.agents ?? []).filter((b) => b.status === "ended" && b.panelId === a.panelId) : [];
      if (runs.some((b) => b !== a && ((b.lastActivityAt ?? 0) > (a.lastActivityAt ?? 0)
          || ((b.lastActivityAt ?? 0) === (a.lastActivityAt ?? 0) && runs.indexOf(b) < runs.indexOf(a))))) continue;
      const sess = earlier ? {} : { ...(models[sessionName(tabTitle)] ?? {}), ...(models[String(tab?.id ?? "").toUpperCase()] ?? {}) };
      if (!sess.acct) sess.acct = accountMarks().tabs[String(tab?.id ?? "").toUpperCase()] ?? "";
      sess.look = lookOf(a, sess);
      // A worker: its lead, by tab and name. A lead: its workers' reports not sent yet ("1 report").
      const tabId = earlier ? "" : String(tab?.id ?? "").toUpperCase();
      const link = crew().leadOf[tabId];
      sess.leadTab = link?.tab ?? "";
      sess.lead = crew().leads[sess.leadTab]?.name ?? "";
      const crewOf = crew().leads[tabId];
      sess.reports = crewOf ? crewOf.workers.filter((x) => x.due).length : 0;
      const reportTo = reportTarget(sess, tab);
      // "Finished, not seen": the turn ended and the tab has output that the owner has not looked at, or the panel saw
      // the turn end while another tab had the focus (unseenTabs).
      sess.done = sess.look === "idle" && (Boolean(tab?.hasUnread) || (Boolean(tab?.id) && unseenTabs().split(",").includes(tab.id)));
      // The account of the row: a listed one, or the primary for a tool that can have several.
      const who = sess.acct || (/claude|codex/.test(String(a.kind ?? "")) ? accountMarks().primary : "");
      // A helper run leaves an ended tab whose lane folder is gone: nothing to read and nothing to lose, and a dozen of
      // them hid the live rows. It shows with Ended, in a search, when it has the focus or a pin; "Close Safe Tabs" has it.
      if (sess.look === "ended" && sess.gone && sess.safe && !showEnded() && !query().trim() && !(w.selected && tab?.focused)
          && !isPinned(w, { sid: sess.sid, sessName: sessionName(tabTitle) })) {
        // The filters count here as for a row: "Close Safe Tabs" never takes a tab that they hide.
        if ((!acctFilter() || who === acctFilter()) && (!filter() || chipHit(filter(), a, sess, epoch))) leftovers.push({ name: sessionName(tabTitle) || tabTitle, surfaceId: tab?.surfaceId || a.panelId });
        continue;
      }
      const agentsWait = onAgents(a, sess);
      const owed = !earlier && owes(a, sess);
      // Every row has the same two lines, so a row keeps its height when its state changes and the list does not jump.
      const settled = (sess.look === "idle" && !sess.done) || sess.look === "ended";
      const stalled = /^\[[^\]]* \?\]/.test(tabTitle);
      if (who) accts[who] = (accts[who] ?? 0) + 1;
      if (acctFilter() && who !== acctFilter()) continue;
      for (const id of Object.keys(chips)) if (chipHit(id, a, sess, epoch)) chips[id] += 1;
      if (filter() && !chipHit(filter(), a, sess, epoch)) continue;
      // Subagents: what cmux reports; when it reports none, what label-tabs.py found in the Claude Code records.
      const subs = (a.children ?? []).length > 0 ? null : sess.subs;
      const promptText = (earlier ? [] : [sess.prompt, tab?.latestPrompt]).map((t) => String(t ?? "").replace(/\s+/g, " ").trim())
        .find((t) => t && !/^(<|\[SYSTEM)/.test(t))?.slice(0, 120) ?? "";
      const stepLine = sess.steps && sess.steps.done < sess.steps.total
        ? sess.steps.done + "/" + sess.steps.total + (sess.steps.current ? " · " + sess.steps.current : "") : "";
      rows.push({
        // Order for the attention sort: asked, in a loop of failed tool calls, finished not seen, stalled, context
        // nearly full, working, idle, ended.
        rank: sess.look === "needs_input" ? 0 : sess.loop ? 1 : sess.done ? 2 : stalled ? 3 : sess.ctx >= 80 ? 4 : sess.look === "working" ? 5 : sess.look === "idle" ? 6 : 7,
        look: sess.look,
        tool: sess.tool ?? "",
        asked: sess.asked ?? 0,
        done: sess.done,
        // The second line: "asked" when the agent asks a question or waits for a permission, "finished · not seen"
        // when its turn ended and the tab is unread, "quiet 20m+" when it stalled. "from screen": the state comes
        // from the terminal screen. A plain working row shows no state word: its dot says it.
        // A session on its agents shows idle and asks nothing.
        state: [sess.look === "needs_input" && (a.status === "needs_input" || sess.state === "needs_input") ? "asked"
          : sess.look === "needs_input" ? "asked · from screen"
          : sess.done ? "finished · not seen" : "", stalled ? "quiet 20m+" : ""].filter(Boolean).join(" · "),
        sessName: sessionName(tabTitle) ?? "",
        sessTitle: sess.title ?? "",
        // The name on the workspace band: the second line leaves the folder out when it only repeats this name.
        wsName: groupName(w),
        // The PR of the lane branch where the session works, with the state from your merge tool: "#644 needs grant".
        prText: sess.pr ?? "",
        acct: sess.acct ?? "",
        profile: sess.profile ?? "",
        wrong: sess.wrong ?? "",
        // Work marks (pillsOf): a duplicate session, commits that no remote holds, 10 or more compactions.
        // The request the session works on: what label-tabs.py read from the transcript, else what cmux reports.
        // A text that starts with "<" or "[SYSTEM" is a notice that the tool added, not a request of the user.
        prompt: promptText,
        // After the pills, a bare "next" label when the text of the line is the next step and not the request.
        // A row with a "+N" pill has no room for the label.
        rawPills: pillsOf(a, sess, w),
        nextl: sess.look !== "needs_input" && sess.look !== "working" && Boolean(sess.next),
        // The second line: why it waits ("agents running" for a session on its agents); else what comes next for a
        // session that does not work; else "agents running" for an idle one whose subagents run; else active steps
        // when working or when the last prompt is short; else the request.
        line2: earlier ? (runs.length > 1 ? runs.length + " earlier runs in this tab" : "earlier run in this tab")
          : (agentsWait && "agents running") || (sess.look === "needs_input" && sess.wait) || (sess.look !== "working" && sess.next)
            || (sess.look === "idle" && runningKids(a, sess) > 0 && "agents running")
            || ((sess.look === "working" || promptText.length <= 12) && stepLine) || "",
        // The end of the second line, in three columns: the model (the tool when no model is known), the context
        // share (yellow from 50%; from 80% it is a red pill, not a column value) and the cost.
        model: String(sess.model ?? "").split(" ")[0] || String(a.kind ?? ""),
        ctxText: sess.ctx >= 0 && sess.ctx < 80 ? sess.ctx + "%" : "",
        ctxWarm: sess.ctx >= 50,
        // The context tokens of the last call, beside the share: "420K".
        tokText: tokText(sess.tok),
        costText: sess.cost ?? "",
        stalled,
        cold: sess.look === "idle" ? String(sess.cold ?? "").replace(/^cold /, "❄") : "",
        folder: String(a.directory ?? ""),
        repo: fullDir(sess.repo),
        resume: resumeOf(sess),
        sid: sess.sid ?? "",
        due: reportDue(sess.report, crew().leads[sess.leadTab]?.sid),
        reportTo,
        tabId,
        leadTab: sess.leadTab,
        lead: sess.lead,
        task: link?.task ?? "",
        said: sess.said ?? "",
        safe: Boolean(sess.ended && sess.safe),
        // A message box in the details: only for a live session of a tool that takes typed text (sendCommand).
        canSend: Boolean(commandsOf(a).send) && !sess.ended && a.status !== "ended",
        // When the wait began, for a NEEDS YOU card: authoritative wait start (e.g. Antigravity DB), else cmux
        // state time for an ask, else last activity (screen menu). A step for the owner waits since last activity.
        askedAt: sess.look === "needs_input" ? sess.asked || (a.status === "needs_input" && a.sinceEpoch) || a.lastActivityAt || 0
          : owed ? a.lastActivityAt || 0 : 0,
        // A NEEDS YOU card: "asked" for an ask, else the kind of the owner's step. A "run" card with a "cmd" field
        // copies that exact command; without one it has no Copy button.
        owed,
        tag: sess.look === "needs_input" ? "asked" : owed ? stepTag(sess.next) : "",
        step: owed ? stepText(sess.next, stepTag(sess.next)) : "",
        // A command with a control character (a line end would run it on paste) gets no Copy: fail closed.
        copyStep: owed && !/[\x00-\x1f\x7f]/.test(sess.cmd ?? "") ? sess.cmd ?? "" : "",
        // Why the session waits, and its context share when that is 80% or more (the row shows it in red).
        wait: agentsWait ? "agents running" : sess.look === "needs_input" ? sess.wait ?? "" : "",
        // The menu of the row is built with it, so the key also carries the files of "Open config".
        // With the tab: cmux can give two sessions of one tool the same id, and then one row would take the place of the other.
        key: "a:" + w.id + ":" + a.id + ":" + a.panelId + ":" + cfgKey(w.id) + (reportTo ? ":r" + reportTo.lead : "") + (fullDir(sess.repo) ? ":d" : ""),
        kind: "agent",
        focused: !earlier && Boolean(w.selected && tab?.focused),
        unread: !earlier && Boolean(tab?.hasUnread),
        rowId: w.id + ":" + a.id + ":" + a.panelId,
        // Detail lines, shown when the owner opens the row with the "›" mark. Empty values are left out, and so is
        // what the row or its band already shows (tool, cost, context share, title). Three groups, in this order:
        // run (how the session runs), work (where it works), history (what was asked).
        info: [
          ["state", (agentsWait ? STATUS.idle : STATUS[sess.look] ?? statusOf(a)).label + (sess.look === "ended" && sess.safe ? ": safe to close" : "") + (sess.look === "needs_input" && sess.asked ? " for " + fmtElapsed(epoch - sess.asked) : a.sinceEpoch && a.status !== "idle" ? " for " + fmtElapsed(epoch - a.sinceEpoch) : ""), "run"],
          ["waits", agentsWait ? "agents running: its subagents still work after its turn ended" : sess.look === "needs_input" ? sess.wait ?? "" : "", "run"],
          ["next", sess.look === "working" ? "" : sess.next ?? "", "run"],
          ["steps", sess.steps ? sess.steps.done + "/" + sess.steps.total + (sess.steps.current ? " · " + sess.steps.current : "") : "", "run"],
          ["report", sess.lead ? REPORT_LINE[sess.report]?.(sess.lead) ?? "" : "", "run"],
          // Problems form the "warn" group: amber lines on top of the details, one problem a line, with no label.
          ["errors", sess.err ? many(sess.err, "failed tool call or API error", "failed tool calls or API errors") : "", "warn"],
          ["loop", sess.loop ? many(sess.loop, "failed tool call", "failed tool calls") + " in a row" : "", "warn"],
          ["overlap", sess.overlap ? many(sess.overlap, "file", "files") + " also edited by another session"
            + (sess.overlapWith ? ": " + sess.overlapWith.join(", ") : "") : "", "warn"],
          ["silent", sess.silent ? many(sess.silent, "subagent", "subagents") + " silent for 10 min or more" : "", "warn"],
          ["duplicate", sess.dup ? "duplicate: another live session works in this folder on this branch" : "", "warn"],
          // The tab worked in a lane clone that was deleted: what was not pushed from there is gone.
          ["gone", sess.gone ? "lane folder deleted: " + (sess.last ?? "") : "", "warn"],
          // Ten compactions or more is a problem: a fresh session with a hand-over costs less context.
          // The count is on the row (⟳17), so the problem line gives only the advice.
          ["compacted", sess.comp > 0 ? (sess.comp >= 10 ? "compacted often: start a fresh session" : sess.comp + "×") : "", sess.comp >= 10 ? "warn" : "run"],
          ["cache", sess.cold ? sess.cold + " tokens to rewrite on the next message" : "", "run"],
          // The model line adds the version and effort to the one word of the row ("Opus 5.5 medium").
          ["model", sess.model ?? "", "run"],
          // An ended tab: the session id, and the command that resumes it (also in the menu, "Copy Resume Command").
          // The session id matches a tab with the /resume list; the brief is the file its first request named.
          ["session", sess.sid ?? (sess.ended ? "unknown: no record of this tab" : ""), "run"],
          ["resume", resumeOf(sess), "run"],
          ["brief", sess.brief ?? "", "run"],
          ["tokens", sess.tok > 0 ? tokText(sess.tok) + " in context" : "", "run"],
          // The account shows here only when the row does not name it: the primary account of the tool.
          ["account", !sess.acct && accountMarks().primary && /claude|codex/.test(String(a.kind ?? "")) ? accountMarks().primary + " (primary)" : "", "run"],
          ["profile", sess.profile ?? "", "run"],
          ["rule", sess.wrong ? "the folder rule names " + sess.wrong + "; start the session again on that account" : "", "warn"],
          ["lead", sess.lead, "work"],
          ["workers", (crewOf?.workers ?? []).map((x) => x.name + " " + (STATUS[x.look]?.label ?? x.look).toLowerCase()
            + (x.due ? " (report)" : "")).join(", "), "work"],
          ["lane", sess.lane ?? (/\/lane-([^/]+)/.exec(String(a.directory ?? "")) ?? [])[1] ?? "", "work"],
          ["pr", sess.pr ?? "", "work"],
          ["branch", tab?.branch ? tab.branch + (tab.dirty ? " (changed files)" : "") : "", "work"],
          ["unpushed", sess.ahead > 0 ? sess.ahead + " commit(s) that no remote holds" : "", "work"],
          ["folder", String(a.directory ?? "").replace(/^\/Users\/[^/]+/, "~"), "work"],
          ["last folder", sess.gone ? "" : sess.last ?? "", "work"],
          ["ports", (tab?.ports ?? []).join(", "), "work"],
          // A text that starts with "<" or "[SYSTEM" is a notice that the tool added (an event, a reminder), not an
          // ask of the owner. The same text twice shows once, and a one-word ask ("done", "closed") says too little.
          ...((asks) => asks.filter((l, k) => l[1] && !/^(<|\[SYSTEM)/.test(l[1].trim()) && /\s/.test(l[1].trim())
            && asks.findIndex((m) => m[1] === l[1]) === k))([
            ["first ask", a.title ?? "", "history"],
            ["last ask", tab?.latestPrompt ?? "", "history"],
            ["prompt", sess.prompt ?? "", "history"],
          ]),
        ].filter((l) => l[1]),
        kids: subs ? subs.total : (a.children ?? []).length,
        kidsRunning: subs ? subs.run : (a.children ?? []).filter((c) => c.running).length,
        subs,
        // Dim a session with no activity for over an hour.
        old: settled && epoch - (a.lastActivityAt ?? epoch) > 3600,
        wsId: w.id,
        wsSelected: w.selected,
        tabTitle,
        wsColor: w.color || "#A0A0A5",
        tabIndex: tab ? w.tabs.indexOf(tab) : 9999,
        // label-tabs.py marks a busy session with no transcript write for 20 minutes as "[name ?]".
        stalled,
        pr: (w.prs ?? []).find((p) => p.branch && p.branch === tab?.branch),
        // The agent's own surfaceId is not the ID of its tab here. The tab found through panelId carries the ID that focus accepts.
        surfaceId: tab?.surfaceId || a.panelId || a.surfaceId,
        agent: a,
      });
    }
    // A workspace with no agent still gets its band, so the panel can stand in for the left list. Not during a search.
    if (rows.length === 0 && (query().trim() || filter() || acctFilter())) continue;
    // Same order as the tabs of the workspace.
    // The "attention" toggle puts the sessions that need the owner first, and keeps tab order inside each rank.
    rows.sort((x, y) => x.tabIndex - y.tabIndex);
    // Items 7 and 8: what every row of the group shares moves to the band. The account when all rows have the same
    // one, the model that most rows use. Rows outside their group (the top block, the view by state) keep both.
    // The bare "next" label stands first on the line, so it marks the next step only when no state words come before it.
    for (const r of rows) {
      r.pills = finishPills(r.rawPills, r.nextl && !r.state);
      // Line 2 holds about 28 characters before it cuts the text; a next step it shows in full is not repeated below.
      const shown = (r.state ? r.state.length + 8 : 0) + String(r.line2).length;
      r.info = r.info.filter((l) => !(l[0] === "next" && l[1] === r.line2 && shown <= 28));
    }
    // Each session has one place: NEEDS YOU while it waits for the owner, else PINNED, else under its lead, else its group.
    for (const r of rows) {
      r.pinned = isPinned(w, r);
      r.place = onTop(r) || r.pinned ? "above" : "";
    }
    groups.push({ w, rows, leftovers });
  }
  // A worker stands under its lead, also when it runs in another workspace, and goes with it into NEEDS YOU or PINNED. One
  // level only: a lead that has a lead in view gets no lines, so two sessions that lead each other both stay in view. A
  // folded group does not take a worker of another workspace with it.
  const rowAt = Object.fromEntries(groups.flatMap((g) => g.rows).filter((r) => r.tabId).map((r) => [r.tabId, r]));
  for (const r of byState() ? [] : Object.values(rowAt)) {
    const lead = rowAt[r.leadTab];
    if (r.place || !lead || rowAt[lead.leadTab]) continue;
    if (!lead.place && lead.wsId !== r.wsId && collapsed()[lead.wsId] && !query().trim()) continue;
    r.place = lead.place || (lead.wsId === r.wsId ? "inside" : "lead");
    (teams[r.leadTab] ??= []).push(r);
  }
  for (const { w, rows, leftovers } of groups) {
    const groupAcct = rows.length && rows.every((r) => r.acct && r.acct === rows[0].acct) ? rows[0].acct : "";
    const groupModel = usualModel(rows);
    const inGroup = (r) => ({
      ...r,
      pills: groupAcct ? finishPills(r.rawPills.filter((p) => p.id !== "tool"), r.nextl && !r.state) : r.pills,
      model: r.model === groupModel ? "" : r.model,
    });
    // "Close finished": the idle sessions of the group that are not pinned and not the open one. The menu is built
    // with the row, so the key carries the list and the menu is built again when it changes.
    const finished = rows.filter((r) => r.look === "idle" && !r.focused && r.surfaceId && !isPinned(w, r))
      .map((r) => ({ name: r.sessName || r.tabTitle, surfaceId: r.surfaceId }));
    // "Close safe": ended tabs whose work is pushed or whose lane is gone (the "safe" pill).
    const safeTabs = [...rows.filter((r) => r.safe && !r.focused && r.surfaceId && !isPinned(w, r))
      .map((r) => ({ name: r.sessName || r.tabTitle, surfaceId: r.surfaceId })), ...leftovers];
    const above = rows.filter((r) => r.place === "above").length, led = rows.filter((r) => r.place === "lead").length;
    for (const r of rows) {
      if (waits(r)) waiting.push(asCard(r));
      if (r.pinned && !onTop(r)) pinned.push({ ...r, key: "p:" + r.key });
      flat.push({ ...r, age: epoch - (r.agent.lastActivityAt ?? epoch) });
    }
    // A filter or a search whose rows all stand above leaves no empty band.
    if (rows.length && above + led === rows.length && (query().trim() || filter() || acctFilter())) continue;
    out.push({
      // An empty workspace is a thin line, not a band: the key carries the form, as for the rows.
      // The start menu is built with the row, so the key also carries its items.
      key: "h:" + w.id + (rows.length ? "" : ":e") + ":" + launchList().map((x) => x.tool + "." + x.acct + (x.cmd ?? "") + (x.name ?? "") + "/" + x.profiles.join("/")).join(",") + ":" + cfgKey(w.id) + ":f" + finished.map((f) => f.surfaceId).join(",") + ":s" + safeTabs.map((f) => f.surfaceId).join(","),
      launch: launchList(),
      finished,
      safeTabs,
      kind: "header",
      wsId: w.id,
      // The project folder names the group. w.title is the title of the focused tab, which reads like one more session.
      // The description starts with the project folder; w.directory follows the focused tab (it read "app" for one project).
      wsTitle: shownName[w.id],
      wsColor: w.color || "#A0A0A5",
      // "4 · 1 above": one of them stands in NEEDS YOU or PINNED. "4 · 1 with lead": one stands under its lead, in another group.
      count: rows.length,
      away: above && led ? " · " + (above + led) + " elsewhere" : above ? " · " + above + " above" : led ? " · " + led + " with lead" : "",
      acct: groupAcct,
      model: groupModel,
      cost: costOf(w),
      unread: w.unread ?? 0,
      folded: Boolean(collapsed()[w.id]) && !query().trim(),
      wsSelected: w.selected,
      dots: rows.map(dotColor),
      ended: rows.length ? 0 : endedIn(w, sessionsOf(w)),
    });
    if (rows.length === 0) idle.push(out.pop());
    // A search looks inside folded groups too: a match in a folded group must show.
    if (collapsed()[w.id] && !query().trim()) continue;
    // A session that stands above leaves one line (upRow) in its place, so that its group does not look as if it lost it.
    for (const r of rows) {
      if (!r.place) expand(inGroup(r), out);
      else if (r.place === "above") out.push({ ...r, key: "u:" + r.key, kind: "up", why: onTop(r) ? "needs you" : r.pinned ? "pinned" : "with its lead" });
    }
  }
  // The AACC workers that wait for a Start belong to no workspace and no account: only a chip, an account or a search
  // hides them.
  const starts = acctFilter() ? [] : aaccStarts().filter((s) => matches(s.title) || matches(s.project) || matches(s.tool))
    .map((s) => ({ ...s, forLead: crew().leads[s.lead] ? "for " + crew().leads[s.lead].name : "" }));
  chips.needs += starts.length;
  if (!filter() || filter() === "needs") waiting.push(...starts);
  // The sessions outside cmux belong to no workspace and no account. The needs and working chips keep those that they count.
  // One that waits is a card, as a session in a tab is.
  const runs = acctFilter() || !(scopeAll() || query().trim()) ? [] : outsideRuns().filter((o) => matches(o.name) || matches(o.place));
  chips.needs += runs.filter((o) => o.look === "needs_input").length;
  chips.working += runs.filter((o) => o.look === "working").length;
  if (!filter() || filter() === "needs") waiting.push(...runs.filter(waits));
  const outside = runs.filter((o) => !(byState() ? waits(o) : onTop(o)) && (!filter() || (filter() === "working" && o.look === "working")));
  if (outside.length) outside.unshift({ key: "h:outside", kind: "header", needsYou: true, wsTitle: "OUTSIDE CMUX", wsColor: "#A0A0A5", count: outside.length });
  // "Needs you": every waiting session of every workspace (an ask or a step for the owner), longest wait first, above
  // the groups. A wait with no known start sorts first. The idea of one place per session, by state, is that of the
  // session lists of Zellij, Orca and T3 Code.
  waiting.sort((x, y) => x.askedAt - y.askedAt);
  // READY TO LAUNCH is hidden: the owner does not launch workers from packets. The packets still link workers to
  // their leads (crew). To show the block again, put back: readyCards() under a "READY TO LAUNCH" header.
  const ready = [];
  if (byState()) {
    // Sections in the order in which they need the owner; inside a section, the most recent activity first.
    const SECTIONS = [
      ["NEEDS YOU", "#FF9F0A", (r) => r.look === "needs_input" || r.owed],
      ["FINISHED · NOT SEEN", "#BF5AF2", (r) => r.done && !r.owed],
      ["RUNNING", "#4DA3FF", (r) => r.look === "working"],
      ["RECENT", "#34C759", (r) => r.look === "idle" && !r.done && !r.owed && r.age <= 3600],
      ["IDLE", "#A0A0A5", (r) => r.look === "idle" && !r.done && !r.owed && r.age > 3600],
      ["ENDED", "#A0A0A5", (r) => r.look === "ended"],
    ];
    const list = [];
    const noTab = (r) => r.kind === "start" || r.kind === "outside";  // in no workspace, so not in flat
    for (const [title, color, test] of SECTIONS) {
      const rows = [...(title === "NEEDS YOU" ? waiting.filter(noTab) : []), ...flat.filter(test).sort((x, y) => x.age - y.age)];
      if (rows.length === 0) continue;
      list.push({ key: "h:state:" + title, kind: "header", needsYou: true, wsTitle: title, wsColor: color, count: rows.length });
      for (const r of rows) expand(title === "NEEDS YOU" && !noTab(r) ? asCard(r) : r, list);
    }
    const after = list.findIndex((e) => e.kind === "header" && e.key !== "h:state:NEEDS YOU");
    list.splice(after < 0 ? list.length : after, 0, ...ready);
    list.push(...outside);
    return { rows: list, chips, accts };
  }
  out.push(...outside);
  // Two or more empty workspaces fold into "N idle workspaces"; one keeps its own line.
  if (idle.length === 1) out.push(idle[0]);
  else if (idle.length > 1) {
    out.push({ key: "h:idle", kind: "header", fold: "idle", label: idle.length + " idle workspaces", count: idle.length });
    if (openIdle()) out.push(...idle);
  }
  const top = [];
  if (waiting.length) {
    top.push({ key: "h:needs-you", kind: "header", needsYou: true, wsTitle: "NEEDS YOU", wsColor: ORANGE, count: waiting.length });
    for (const r of waiting) if (!oldWait(r)) expand(r, top);
    const old = waiting.filter(oldWait);
    // Under the needs-you chip or a search every wait is a card, so the line has nothing to open.
    if (old.length && filter() !== "needs" && !query().trim()) top.push({ key: "h:old", kind: "header", fold: "old", label: old.length + " older than a day", count: old.length });
    if (!foldOld) for (const r of old) expand(r, top);
  }
  top.push(...ready);
  if (pinned.length) {
    top.push({ key: "h:pinned", kind: "header", needsYou: true, wsTitle: "PINNED", wsColor: "#A0A0A5", count: pinned.length });
    for (const r of pinned) expand(r, top);
  }
  return { rows: [...top, ...out], chips, accts };
});
// A search text brings the session list back, also while Limits is on: a search must always find sessions.
const limitsShown = () => showLimits() && !query().trim();
const entries = computed(() => (limitsShown() ? [] : view().rows));

// The project strip: the "@train", "@queue" and "@unpushed" parts that label-tabs.py puts in a workspace description.
// Read from every workspace, also when the list shows one workspace only.
const STRIP = { train: ["train", "secondary"], queue: ["run", "#FF9F0A"], unpushed: ["unpushed", "#FF9F0A"] };
// The watcher writes "@beat: <epoch>" at each pass, at least every 5 minutes. With none, or one older than 400 seconds, the data stops
// changing: the header says so, because the views and the start menu go on showing what they last got.
const WATCHER_HINT = "the watcher is not running; run ~/.config/cmux/scripts/agents-watch.sh (Ctrl+Cmd+A if you set the shortcut)";
const watcherOff = () => {
  const now = data.clock()?.epoch ?? 0;
  const part = (data.workspaces() ?? []).flatMap((w) => descOf(w).split(" | ")).find((p) => p.startsWith("@beat: "));
  return now > 0 && (!part || now - Number(part.slice(7)) > 400);
};

// The Limits view: "@limits: claude,5h,42,14:10,1794650000;codex,week,4,Sat 09:39,1794600000;grok,,,,0".
// label-tabs.py reads the limit windows that each tool leaves in local files. An item with no window is a tool
// that is installed and leaves no limit data.
const TOOLS = { claude: "Claude", codex: "Codex", opencode: "OpenCode", grok: "Grok", agy: "Antigravity" };
// "@primary: personal" names the account of the tool's normal folder; "@accts: <tab id>=work,..." names the account
// of a tab whose tool keeps no session record (Codex). Both come from label-tabs.py.
const accountMarks = computed(() => {
  const out = { primary: "", tabs: {} };
  for (const w of data.workspaces() ?? []) {
    for (const part of descOf(w).split(" | ")) {
      const p = /^@primary: ([a-z0-9-]{1,16})$/.exec(part);
      if (p) out.primary = p[1];
      if (!part.startsWith("@accts: ")) continue;
      for (const item of part.slice(8).split(",").slice(0, 200)) {
        const m = /^([0-9A-F-]{36})=([a-z0-9-]{1,16})$/.exec(item);
        if (m) out.tabs[m[1]] = m[2];
      }
    }
  }
  return out;
});
// The start menu of a group: one item per tool and account. The list is the tools and accounts of "@limits"
// (label-tabs.py names there every installed tool and every account of your accounts file), so nothing is fixed here.
// LAUNCH tools start through agent-run.sh, with an account. PLAIN tools keep one account, so their own command starts them.
const LAUNCH = ["claude", "codex", "opencode", "grok"];
const PLAIN = { agy: "agy" };
const STARTS = [...LAUNCH, ...Object.keys(PLAIN)];
// A system menu draws no icon beside a label and no text colour (both tried with cmux 0.65, 2026-11-15), so a
// coloured emoji dot is the mark of a tool there.
// Other tools: "@tools: gemini=gemini=Gemini CLI;kiro=kiro-cli=Kiro CLI" (id=command=label), written by label-tabs.py
// from its list and from ~/.config/cmux/agents-tools. This text reaches a shell, so every part is checked here again:
// the command is one word (a-z, 0-9, "-"; no path, no argument) that the login shell finds by name.
const EXTRA_ID = /^[a-z][a-z0-9-]{0,11}$/, EXTRA_CMD = /^[a-z][a-z0-9-]{0,23}$/, EXTRA_LABEL = /^[A-Za-z0-9][A-Za-z0-9 .-]{0,19}$/;
const extraTools = computed(() => {
  const found = {};
  for (const w of data.workspaces() ?? []) {
    const part = descOf(w).split(" | ").find((p) => p.startsWith("@tools: "));
    for (const item of part ? part.slice(8).split(";").slice(0, 20) : []) {
      const [id, cmd, name, ...more] = item.split("=");
      if (more.length || !EXTRA_ID.test(id ?? "") || TOOLS[id] || !EXTRA_CMD.test(cmd ?? "") || !EXTRA_LABEL.test(name ?? "")) continue;
      found[id] = { tool: id, acct: "", cmd, name, label: "" };
    }
  }
  return Object.values(found);
});
// Start profiles: "@profiles: claude=sandbox,plan;codex=sandbox" (names only; agent-run.sh reads the arguments from
// ~/.config/cmux/agents-profiles). A name holds a-z, 0-9 and "-", so it can reach the shell as AGENT_PROFILE.
const PROFILE = /^[a-z0-9-]{1,16}$/;
const profiles = computed(() => {
  const found = {};
  for (const w of data.workspaces() ?? []) {
    const part = descOf(w).split(" | ").find((p) => p.startsWith("@profiles: "));
    for (const item of part ? part.slice(11).split(";").slice(0, 8) : []) {
      const [tool, names, ...more] = item.split("=");
      if (more.length || !LAUNCH.includes(tool)) continue;
      found[tool] = (names ?? "").split(",").filter((n) => PROFILE.test(n) && n !== "normal").slice(0, 8);
    }
  }
  return found;
});
const launchList = computed(() => {
  const found = {};
  for (const w of data.workspaces() ?? []) {
    const part = descOf(w).split(" | ").find((p) => p.startsWith("@limits: "));
    for (const item of part ? part.slice(9).split(";").slice(0, 60) : []) {
      const m = /^([a-z]{1,12}),[^,]*,[^,]*,[^,]*,[^,]*(?:,([a-z0-9-]{0,16})(?:,\d{1,12})?)?$/.exec(item);  // the 7th part is the reset epoch
      if (m && LAUNCH.includes(m[1])) found[m[1] + "," + (m[2] || "")] = { tool: m[1], acct: m[2] || "" };
      else if (m && PLAIN[m[1]]) found[m[1] + ","] = { tool: m[1], acct: "" };
    }
  }
  const primary = accountMarks().primary;
  // The tool's normal folder first, then the other accounts by name. The other tools come last, by name.
  const rank = (t) => (STARTS.includes(t) ? STARTS.indexOf(t) : STARTS.length);
  return [...Object.values(found), ...extraTools()].sort((a, b) => rank(a.tool) - rank(b.tool) || (a.tool < b.tool ? -1 : a.tool > b.tool ? 1 : 0) || (a.acct < b.acct ? -1 : a.acct > b.acct ? 1 : 0))
    .map((x) => ({ ...x, profiles: (LAUNCH.includes(x.tool) && profiles()[x.tool]) || [],
      label: PLAIN[x.tool] || x.cmd ? "" : (x.acct || primary || "default") + (x.acct ? "" : "  \u2605 default") }));
});
const STALE_LIMIT = 15 * 60;
const limits = computed(() => {
  const epoch = data.clock()?.epoch ?? 0;
  let newest = null;
  for (const w of data.workspaces() ?? []) {
    const part = descOf(w).split(" | ").find((p) => p.startsWith("@limits: "));
    if (part && (!newest || part.length > newest.text.length)) newest = { text: part.slice(9), wsId: w.id };
  }
  const out = [];
  for (const item of newest ? newest.text.split(";") : []) {
    // The sixth part, the account, is optional: "claude,5h,42,14:10,1794650000,work". The seventh, the reset time as
    // epoch, is optional too and feeds the countdown: "claude,5h,42,14:10,1794650000,,1794660000".
    const m = /^([a-z]{1,12}),([\w]{0,8}),(\d{0,3}),([\w: ]{0,12}),(\d{1,12})(?:,([a-z0-9-]{0,16}))?(?:,(\d{1,12}))?$/.exec(item);
    if (!m || !TOOLS[m[1]]) continue;
    const seen = Number(m[5]);
    const age = seen && epoch >= seen ? " · seen " + fmtAgo(epoch - seen) + " ago" : "";
    let value = "no limit data on this Mac";
    let color = META;
    let bar = -1;  // no bar for a line without a live window
    // A live window shows in columns: bar, percent, then the rest of the text (window, reset time, age).
    let pct = "";
    let rest = "";
    let long = "";  // the strip of the session list keeps window and reset time: "week · resets Wed 23:00"
    if (m[3] !== "") {
      const used = Number(m[3]);
      if (m[4] === "ended") value = (m[2] || "limit") + " window ended · last value " + used + "%" + age;
      else {
        const left = m[7] && Number(m[7]) > epoch && epoch ? fmtLeft(Number(m[7]) - epoch) : "";
        value = (m[2] || "limit") + " " + used + "%" + (m[4] ? " · resets " + m[4] + (left ? " (in " + left + ")" : "") : "") + age;
        bar = Math.min(100, used);
        pct = used + "%";
        // The line shows the time left, or the reset time when "reset time" is on; the hover shows both and the age
        // of the figure. With no reset epoch (an older watcher) the reset time stays on the line.
        rest = !limitsAt() && left ? left : m[4];
        // A tool reports its limit only with a reply, so an idle account keeps an old figure. Past 15 minutes the
        // line says how old it is instead of the time left; the hover keeps both.
        if (seen && epoch - seen > STALE_LIMIT) rest = fmtAgo(epoch - seen) + " old";
        long = (m[2] || "limit") + (m[4] ? " · resets " + m[4] : "");
      }
    }
    const primary = (m[1] === "claude" || m[1] === "codex") ? accountMarks().primary : "";
    const label = TOOLS[m[1]] + (m[6] ? " " + m[6] : primary ? " " + primary : "");
    // The key carries the form (with or without a bar), because a row's template is fixed per key.
    const acct = m[6] || primary;
    if (held().includes(m[1] + "/" + (acct || "default"))) continue;
    out.push({ key: "limit" + out.length + m[1] + m[2] + (bar >= 0 ? ":b" : ""), label, value, color, copy: label + " " + value, bar, pct, rest, long, wsId: newest.wsId, tool: Object.keys(TOOLS).indexOf(m[1]), toolId: m[1], win: m[2], acct });
  }
  // Lines of one tool stay together, and inside a tool the lines of one account.
  out.sort((a, b) => a.tool - b.tool || (a.acct < b.acct ? -1 : a.acct > b.acct ? 1 : 0));
  // The cost estimate per account, summed over the sessions that report one (Claude Code only).
  const sums = {};
  for (const w of accountMarks().primary ? data.workspaces() ?? [] : []) {
    for (const s of Object.values(sessionsOf(w))) {
      const cost = parseFloat(String(s.cost ?? "").slice(1)) || 0;
      if (!cost) continue;
      const who = s.acct || accountMarks().primary;
      sums[who] = { sum: (sums[who]?.sum ?? 0) + cost, n: (sums[who]?.n ?? 0) + 1 };
    }
  }
  for (const who of Object.keys(sums).sort()) {
    const value = "$" + sums[who].sum.toFixed(2) + " · " + sums[who].n + (sums[who].n === 1 ? " session" : " sessions");
    out.push({ key: "cost-" + who, label: "cost " + who, value, color: "secondary", copy: "cost " + who + " " + value, wsId: data.selectedId(), acct: who });
  }
  if (out.length === 0) out.push({ key: "limit-none", label: "limits", value: watcherOff() ? "no data: " + WATCHER_HINT : "no data yet: the watcher writes it within 5 minutes", color: META, copy: "", wsId: data.selectedId() });
  return out;
});
// The Limits view groups the lines of limits() per account: a muted header with the account name, then its tools with
// their windows (the tool name once), the tools with no data on one muted line, and the cost line of the account.
// The tools with no account come last, in a group "other". With no account name at all, there is no header.
const limitRows = computed(() => {
  const all = limits();
  if (all.length === 1 && all[0].key === "limit-none") return all.map((x) => ({ ...x, kind: "text", tname: x.label }));
  if (limitsByTool()) return [...roomRows(all), ...limitRowsByTool(all), ...noDataRows(all, true), ...heldRows()];
  const groups = {};
  const group = (who) => (groups[who] ??= { wins: [], cost: null });
  for (const x of all) {
    if (x.key.startsWith("cost-")) group(x.acct).cost = x;
    else if (!noData(x)) group(x.acct).wins.push(x);
  }
  const primary = accountMarks().primary;
  const names = Object.keys(groups).filter(Boolean).sort((a, b) => (b === primary) - (a === primary) || (a < b ? -1 : a > b ? 1 : 0));
  const out = [];
  // An account shows as a group only with a window or a cost; one with no data at all goes to the "no data" block.
  for (const who of groups[""] ? [...names, ""] : names) {
    const g = groups[who];
    if (!g.wins.length && !g.cost) continue;
    const cost = g.cost ? g.cost.value : "";
    if (who || names.length) out.push({ key: "head-" + who, kind: "head", label: who || "other", acct: who, cost, first: out.length === 0 });
    let last = -1;
    for (const x of g.wins) {
      out.push({ ...x, kind: "win", tname: x.tool === last ? "" : TOOLS[Object.keys(TOOLS)[x.tool]], wname: x.win || "limit" });
      last = x.tool;
    }
    if (g.cost && !(who || names.length)) out.push({ ...g.cost, kind: "cost", tname: "cost" });
  }
  return [...roomRows(all), ...out, ...noDataRows(all, false), ...heldRows()];
});
const noData = (x) => x.bar < 0 && x.value === "no limit data on this Mac";
// One "no data" block at the end for every tool and account with no figures: "team-a: Claude, Codex · OpenCode, Grok"
// (per account or per tool, as the view is grouped), then the tools with no account.
function noDataRows(all, byTool) {
  const named = {}, bare = [];
  const tname = (x) => TOOLS[Object.keys(TOOLS)[x.tool]];
  for (const x of all.filter(noData)) {
    if (!x.acct) { bare.push(tname(x)); continue; }
    const [k, v] = byTool ? [tname(x), x.acct] : [x.acct, tname(x)];
    (named[k] ??= []).push(v);
  }
  const parts = [...Object.keys(named).sort().map((k) => k + ": " + named[k].join(", ")), ...(bare.length ? [bare.join(", ")] : [])];
  if (!parts.length) return [];
  const value = parts.join(" · ");
  return [{ key: (byTool ? "t:" : "") + "limit-nodata", kind: "none", wide: byTool, tname: "no data", value, color: META, copy: "no limit data on this Mac: " + value, bar: -1, wsId: all[0]?.wsId, gap: true }];
}
// "Room left": for each tool with two accounts or more that report a weekly window, how many of them are under 80%.
// Accounts on hold are not counted. One muted line per tool at the top of the Limits view.
function roomRows(all) {
  const out = [];
  for (const tool of Object.keys(TOOLS)) {
    const weeks = all.filter((x) => x.toolId === tool && x.win === "week" && x.bar >= 0);
    if (weeks.length < 2) continue;
    const free = weeks.filter((x) => x.bar < 80).length;
    const value = free + " of " + weeks.length + " under 80% this week";
    // One dot per account, in the order of the accounts: red from 80%, green under it.
    const dots = weeks.map((x) => (x.bar >= 80 ? "#FF453A" : "#34C759"));
    out.push({ key: "room-" + tool + "-" + weeks.length, kind: "room", tname: TOOLS[tool], value, dots, color: free ? "secondary" : ORANGE, copy: TOOLS[tool] + ": " + value, bar: -1, wsId: all[0]?.wsId });
  }
  return out;
}
// Accounts on hold: "@hold: claude/work,codex/default" in the description of the workspace that carries "@limits".
// Their lines leave the Limits view; an "on hold" group at the end lists them, and its menu resumes one.
const HOLD_KEY = /^[a-z]{1,12}\/[a-z0-9-]{1,16}$/;
const [holdS, setHoldS] = signal(null);
const limitsWs = () => (data.workspaces() ?? []).find((w) => descOf(w).split(" | ").some((p) => p.startsWith("@limits: ")));
const held = () => holdS() ?? (((limitsWs() && descOf(limitsWs()).split(" | ").find((p) => p.startsWith("@hold: "))) ?? "").slice(7).split(",").filter((k) => HOLD_KEY.test(k)));
function setHold(key, on) {
  const w = limitsWs();
  if (!w || !HOLD_KEY.test(key)) return;
  const next = on ? [...new Set([...held(), key])] : held().filter((k) => k !== key);
  setHoldS(next);
  const parts = descOf(w).split(" | ").filter((p) => !p.startsWith("@hold: "));
  cmux("workspace.action", { workspace_id: w.id, action: "set_description", description: [...parts, ...(next.length ? ["@hold: " + next.join(",")] : [])].join(" | ") });
}
const holdLabel = (key) => { const [t, a] = key.split("/"); return (TOOLS[t] ?? t) + " " + a; };
function heldRows() {
  const keys = held();
  if (!keys.length) return [];
  return [{ key: "head-held", kind: "head", label: "on hold", first: false },
    ...keys.map((k) => ({ key: "held-" + k, kind: "held", tname: "", value: holdLabel(k), hold: k, color: META, copy: holdLabel(k), bar: -1, wsId: limitsWs()?.id }))];
}
// The same lines per tool: a header with the tool name, under it each account with its windows (the account name
// once), then the accounts of that tool with no data on one muted line. A tool with no window and no account name
// goes to the last group "other". The cost lines, one per account, follow in a group "cost".
// The keys start with "t:" because these rows have a wider name column, and a row's template is fixed per key.
function limitRowsByTool(all) {
  const primary = accountMarks().primary;
  const order = (a, b) => (b.acct === primary) - (a.acct === primary) || (a.acct < b.acct ? -1 : a.acct > b.acct ? 1 : 0);
  const lines = all.filter((x) => !x.key.startsWith("cost-") && !noData(x));
  const out = [];
  const head = (label) => out.push({ key: "t:head-" + label, kind: "head", label, first: out.length === 0 });
  for (const tool of [...new Set(lines.map((x) => x.tool))]) {
    head(TOOLS[Object.keys(TOOLS)[tool]]);
    let last = null;
    for (const x of lines.filter((y) => y.tool === tool).sort(order)) {
      out.push({ ...x, key: "t:" + x.key, kind: "win", wide: true, tname: x.acct === last ? "" : x.acct || "default", wname: x.win || "limit" });
      last = x.acct;
    }
  }
  const costs = all.filter((x) => x.key.startsWith("cost-")).sort(order);
  if (costs.length) head("cost");
  for (const x of costs) out.push({ ...x, key: "t:" + x.key, kind: "cost", wide: true, tname: x.acct });
  return out;
}

// "merged #12; refused none; skipped none" reads "merged #12": a clause that only says "none" is left out.
// A text with nothing but such clauses stays as it is.
const dropNone = (text) => {
  const kept = text.split("; ").filter((c) => !/^\w+ none$/.test(c.trim()));
  return kept.length ? kept.join("; ") : text;
};
// A train line that only reports merges (and "none" clauses) needs no action, so the strip leaves it out.
const quietTrain = (text) => text.split("; ").every((c) => /^(?:\w+ none|merged\b.*)$/.test(c.trim()));
const strip = computed(() => {
  const out = [];
  for (const w of data.workspaces() ?? []) {
    for (const part of descOf(w).split(" | ").slice(1)) {
      const at = part.indexOf(": ");
      const kind = STRIP[part.slice(1, at)];
      if (part.startsWith("@") && kind) {
        const raw = part.slice(at + 2);
        const name = part.slice(1, at);
        const value = name === "train" ? dropNone(raw) : raw;
        if (name === "train" && quietTrain(raw)) continue;
        out.push({
          key: w.id + part.slice(0, at), label: kind[0], value, wsId: w.id, color: kind[1], bar: -1,
          // The menu copies the text as it is. Nothing here builds or runs a command.
          copy: raw,
        });
      }
    }
  }
  return out;
});
// The panel head names a tool whose highest live window is at 80% or more: an exception to act on. Lower limits are
// in the Limits view only.
const headLimits = computed(() => {
  const top = {};
  for (const x of limits()) {
    if (x.bar >= 0 && (!top[x.tool] || x.bar > top[x.tool].bar)) top[x.tool] = x;
  }
  return Object.values(top).filter((x) => x.bar >= 80).map((x) => ({
    key: "hl:" + x.toolId, tool: x.toolId, pct: x.pct, bar: x.bar,
    help: [x.label, x.value, x.long].filter(Boolean).join(" · "),
  }));
});

// The ended sessions in the tabs of a workspace. Ended runs of one tab count as one.
const endedIn = (w, models) =>
  new Set((w.agents ?? []).filter((a) => a.status === "ended").map((a) => a.panelId)).size + endedTabs(w, models).length;
const counts = computed(() => {
  const all = data.workspaces() ?? [];
  // owed: idle sessions whose next step is the owner's. They stay in idle too; the head counts them in "need you" only.
  const c = { working: 0, needs_input: 0, idle: 0, ended: 0, owed: 0 };
  for (const w of all) {
    // One live agent per tab (matching onePerTab in the list), and ended runs of one tab count as one.
    const models = sessionsOf(w);
    for (const { a, tab } of onePerTab(w)) {
      const sess = sessFields(models, tab);
      const status = lookOf(a, sess);
      if (c[status] !== undefined) c[status] += 1;
      if (owes(a, sess)) c.owed += 1;
    }
    c.ended += endedIn(w, models);
  }
  for (const o of outsideRuns()) c[o.look] += 1;
  return c;
});

// The summed cost of the sessions that report one (Claude Code only; the estimate at list price).
const totalCost = computed(() => {
  let sum = 0;
  for (const w of data.workspaces() ?? []) sum += costOf(w);
  return sum;
});

// The hive graph is a page (scripts/hive.html) that draws what this panel knows: workspaces, their
// sessions and the subagents of each session. The data travels in the link, after "#". The page reads no file.
function hiveSubs(subs) {
  if (!subs) return [];
  const out = subs.names.map((n) => ({ n, r: true }));
  if (subs.run > subs.names.length) out.push({ n: "+" + (subs.run - subs.names.length) + " more running", r: true });
  if (subs.total > subs.run) out.push({ n: (subs.total - subs.run) + " finished", r: false });
  return out;
}

// mark: the tab of a jump ({ ws, tab }), shown as the open tab; without it, the tab that has the focus now.
// view: the view that the page opens on ("timeline", "limits", ...); without it, the view that the page had last.
// sel: a session name that the Timeline view marks.
function hiveUrl(mark, view, sel) {
  const all = data.workspaces() ?? [], home = homeDir();
  const ws = [];
  for (const w of all) {
    const models = sessionsOf(w);
    const agents = [];
    for (const { a, tab } of onePerTab(w)) {
      // Fields by session name, and by tab id for a tool without a session name (the context of a Codex tab).
      const sess = { ...(models[sessionName(tab?.title)] ?? {}), ...(models[String(tab?.id ?? "").toUpperCase()] ?? {}) };
      agents.push({
        n: rowTitle(tab?.title ?? "") || a.title || a.name || "session", k: a.kind ?? "", s: lookOf(a, sess),
        i: tab?.id ?? "", w: w.id, f: mark ? mark.ws === w.id && mark.tab === tab?.id : Boolean(w.selected && tab?.focused), m: sess.model ?? "", u: sess.acct ?? "", x: sess.ctx ?? null, ...(sess.tok > 0 ? { z: sess.tok } : {}), c: sess.cost ?? "", p: sess.pr ?? "", l: sess.lane ?? "",
        // Subagents: what cmux reports for the agent; when it reports none, what label-tabs.py found on disk.
        ch: (a.children ?? []).length > 0
          ? a.children.map((c) => ({ n: c.label || "subagent", r: Boolean(c.running) }))
          : hiveSubs(sess.subs),
      });
    }
    ws.push({ n: groupName(w), c: w.color || "#A0A0A5", f: mark ? mark.ws === w.id : Boolean(w.selected), a: agents });
  }
  if (!home) return "";
  return "file://" + home + "/.config/cmux/scripts/hive.html#" + encodeURIComponent(JSON.stringify({ t: data.clock()?.epoch ?? 0, v: view ?? "", sel: sel ?? "", ws }));
}

// Opens the views page (hive.html) as a browser tab inside cmux: it opens a local page and keeps the data after "#".
// openURL did not open this link.
// mark: { ws, tab } of a session. The Hive view draws that tab as the open one and scrolls to it.
function openViews(view, sel, mark) {
  const url = hiveUrl(mark, view, sel);
  if (url) cmux("browser.open_split", { url, workspace_id: data.selectedId(), focus: true });
  else log("views: the description carries no home folder yet; the watcher writes it within 5 minutes");
}

// A click on a session in the hive page asks for a jump. A web page cannot call cmux, so the page puts the
// request in its tab title: "go:<workspace id>:<tab id>:<epoch seconds>". The panel gets tab titles from cmux,
// and it focuses the tab when the two ids name a tab that it knows and the request is fresh. A page can ask
// for nothing but a focus change (and, across workspaces, for its own page to move along). Each request runs once.
let lastGo = "";
function hiveGo() {
  const now = data.clock()?.epoch ?? 0;
  for (const w of data.workspaces() ?? []) {
    for (const t of w.tabs ?? []) {
      const m = /^go:([0-9A-Fa-f-]{1,40}):([0-9A-Fa-f-]{1,40}):(\d{1,12})$/.exec(String(t.title ?? ""));
      if (!m || m[0] === lastGo) continue;
      lastGo = m[0];
      if (Math.abs(now - Number(m[3])) > 20) continue;
      const target = (data.workspaces() ?? []).find((x) => x.id === m[1]);
      if (target && (target.tabs ?? []).some((x) => x.id === m[2])) {
        // The hive page is a split of one workspace. A jump to another workspace opens a new page there
        // and closes this one, so the graph stays in view.
        // A workspace that already shows a hive page keeps it, and this page stays where it is.
        const there = (target.tabs ?? []).some((x) => x.title === "Agent hive");
        const url = w.id === m[1] || there ? "" : hiveUrl({ ws: m[1], tab: m[2] });
        if (url) cmux("browser.open_split", { url, workspace_id: m[1], focus: false });
        cmux("surface.focus", { surface_id: m[2], workspace_id: m[1] });
        if (url) cmux("surface.close", { surface_id: t.id, workspace_id: w.id });
      }
    }
  }
  return "";
}

function jump(row) {
  // One call only. surface.focus with workspace_id selects the workspace and the tab (checked with `cmux rpc`).
  // The template sent workspace.select first; the two calls ran side by side, and inside one workspace the
  // select could land last and put the focus back on the tab the workspace remembered.
  if (row.surfaceId) cmux("surface.focus", { surface_id: row.surfaceId, workspace_id: row.wsId });
  else cmux("workspace.select", { workspace_id: row.wsId });
}

// The home folder comes from label-tabs.py ("@home: ..." in a description), not from a folder that an agent reports.
function homeDir() {
  for (const w of data.workspaces() ?? []) {
    const found = /(?:^| \| )@home: (\/Users\/[A-Za-z0-9._-]{1,64})(?: \| |$)/.exec(descOf(w));
    if (found) return found[1];
  }
  return "";
}
// A folder for surface.create, whole ("~/" opened), or "" when it holds a character that a folder here never needs.
function fullDir(path) {
  const s = String(path ?? "").trim(), full = s.startsWith("~/") ? (homeDir() || "~") + s.slice(1) : s;
  return /^\/[A-Za-z0-9._\/ -]{1,300}$/.test(full) && !/(?:^|\/)\.\.(?:\/|$)/.test(full) ? full : "";
}
// Target folder of a workspace, for surface.create so a tab opened from another workspace's menu starts in that
// workspace's folder rather than inheriting the currently focused tab's folder.
function wsDir(wsId) {
  const w = (data.workspaces() ?? []).find((x) => x.id === wsId);
  if (!w) return "";
  return [descHead(w), w.directory, ...(w.tabs ?? []).map((t) => t.directory), ...(w.agents ?? []).map((a) => a.directory)].map(fullDir).find(Boolean) ?? "";
}
// Opens a new terminal tab in a workspace and focuses it. "surface.create" with these parameters comes from another
// published panel and is not checked here yet. Nothing is typed into the tab: the panel does not reliably learn its id.
function newTab(wsId) {
  if (!wsId) return;
  const dir = wsDir(wsId);
  cmux("surface.create", dir ? { workspace_id: wsId, focus: true, working_directory: dir } : { workspace_id: wsId, focus: true });
}
// The shell that stays in a tab when its command ends. A plain "exec $SHELL -l" loads your profile files again but not
// the cmux shell setup, so a "claude" typed there could start without cmux's hooks and get no row in this panel (seen
// 2026-11-28: ~/.zshrc put ~/.local/bin first in PATH). ZDOTDIR on cmux's integration folder loads that setup again,
// as in a new cmux tab; it keeps your own ZDOTDIR in CMUX_ZSH_ZDOTDIR. A shell other than zsh ignores both.
const STAY_SHELL = 'exec env ${ZDOTDIR:+"CMUX_ZSH_ZDOTDIR=$ZDOTDIR"} ${CMUX_SHELL_INTEGRATION_DIR:+"ZDOTDIR=$CMUX_SHELL_INTEGRATION_DIR"} "$SHELL" -l';
// The workspace of a packet's lead, found by the name label of its tab ("[aah-1b] ..."); "" when none.
const leadWs = (lead) => (lead ? (data.workspaces() ?? []).find((w) => (w.tabs ?? []).some((t) => {
  const title = String(t.title ?? "");
  return title.startsWith("[" + lead + "]") || title.startsWith("[" + lead + " ");
}))?.id ?? "" : "");
// Launch of a packet card: a tab in the lead's workspace (else the selected one) that runs only
// "agent-run.sh <tool> --packet <path> <n>", with the account and profile of the chosen item as in launch().
function launchPacket(pk, item, profile) {
  // A block that was not in the packet when the owner opened it has no kept hash: no launch until it is opened again.
  const hash = openedHashes[pk.path] ? openedHashes[pk.path][pk.n] : pk.hash;
  if (!PACKET_PATH.test(pk.path) || !/^\d{1,3}$/.test(pk.n) || !/^[0-9a-f]{16}$/.test(hash ?? "") || !PACKET_TOOLS.includes(item.tool)) return;
  const who = item.tool === "agy" ? "" : item.acct || accountMarks().primary;
  if (!/^[a-z0-9-]{0,16}$/.test(who)) return;
  if (profile !== undefined && !(LAUNCH.includes(item.tool) && PROFILE.test(profile) && (item.profiles ?? []).includes(profile))) return;
  const wsId = leadWs(pk.lead) || data.selectedId();
  if (!wsId) return;
  const run = (profile ? "AGENT_PROFILE=" + profile + " " : "") + (who ? "AGENT_ACCOUNT=" + who + " " : "")
    + '"$HOME/.config/cmux/scripts/agent-run.sh" ' + item.tool + " --packet " + pk.path + " " + pk.n + " " + hash;
  const dir = wsDir(wsId);
  cmux("surface.create", { workspace_id: wsId, focus: true, ...(dir ? { working_directory: dir } : {}), initial_command: '"$SHELL" -lic \'' + run + '; ' + STAY_SHELL + '\'' });
  setLaunchedNow({ ...launchedNow(), [pk.path + "#" + pk.n]: true });
}
// Opens a new tab that starts a tool with an account, through agent-run.sh of this kit (it sets the one folder
// variable of the tool and reads no login data). The command has a fixed form: the tool is one of LAUNCH and the
// account name holds only a-z, 0-9 and "-", so no text from a description reaches the shell. A tool from "@tools" starts by its
// one checked command word (EXTRA_CMD), with no account and no argument. The login shell runs it
// (your PATH), and a shell stays in the tab when the tool ends. "initial_command" checked with `cmux rpc`, 2026-11-15.
// A profile adds AGENT_PROFILE=<name> (checked by PROFILE, and only for a LAUNCH tool that lists it).
// "Send report to <lead>": a tab of its own, not focused, runs only report-send.sh with four ids. The script reads
// the report from the worker's transcript now, sends it to the lead's tab as a cmux agent message or copies it,
// records one word for the watcher, and closes its tab. No report text passes through this panel.
function sendReport(row) {
  const t = row.reportTo;
  if (!t) return;
  const ids = [t.workerTab, t.workerSid, t.leadTab, t.leadSid];
  if (!ID.test(ids[0]) || !SID.test(ids[1]) || !ID.test(ids[2]) || !SID.test(ids[3])) return;
  cmux("surface.create", { workspace_id: row.wsId, focus: false, initial_command: '"$SHELL" -lic \'"$HOME/.config/cmux/scripts/report-send.sh" ' + ids.join(" ") + "'" });
}
// "Show Changes": a tab in the session's repo that runs only "cmux diff", cmux's own viewer, beside the session's tab. It
// opens on the branch's changes; the viewer itself switches to the uncommitted or the last turn's ones. The folder goes as
// a parameter, never into the command, and the two ids are checked. The tab closes when the viewer is open, and stays
// with the error when it is not. SWIFT_DETERMINISTIC_HASHING: without it "cmux diff" of cmux 0.65.2 fails at random
// with "Broken pipe" (manaflow-ai/cmux issue 40251; report-send.sh says why).
// The cmux app makes the diff, and git then runs programs that the repo itself sets. No setting given to "cmux diff"
// reaches the app, so the tab first checks the repo. The app diffs the repo that git finds from the folder, and that can be
// one above it, so the folder must be the top of that repo: else the checks look at one place and the diff at another.
// The tab opens the repo only when its own config has no key outside SAFE_KEYS (what
// git, gh, VS Code and Git LFS write for themselves), and it has no post-index-change hook and no submodule (that has its
// own config). A list of the keys that run a program was tried first, and reviews found a missing one each time. A partial
// clone is out too: the diff downloads files, and that runs more programs. So is a repo that git cannot read. The tab gives
// no name from the config, as a name can hold codes that the terminal obeys. LC_ALL=C: a name that is no UTF-8 must match too.
// "command": an alias or a function of the login shell ("grep" as another tool) must not answer for the program.
const SAFE_KEYS = '(branch|user|pull)[.].*|core[.](bare|filemode|hookspath|ignorecase|logallrefupdates|precomposeunicode|repositoryformatversion|sparsecheckout|sparsecheckoutcone|symlinks)|extensions[.](objectformat|refstorage|worktreeconfig)|lfs[.]repositoryformatversion|remote[.].*[.](fetch|gh-resolved|pushurl|url)|submodule[.](active|.*[.]url)';
const OWN_PROGRAMS = '! command git config --list >/dev/null 2>&1'
  + ' || [ "$(command git rev-parse --show-toplevel 2>/dev/null)" != "$(pwd -P)" ]'
  + ' || command git config --show-scope --name-only --list | LC_ALL=C command grep -E "^(local|worktree)" | LC_ALL=C command grep -vE "^[a-z]+[[:space:]](' + SAFE_KEYS + ')$" >/dev/null'
  + ' || [ -e "$(command git rev-parse --git-path hooks/post-index-change)" ]'
  + ' || command git ls-files --stage | command grep "^160000 " >/dev/null';
const NOT_OPENED = 'cd; echo "Show Changes did not open this repo. It is a partial clone, git cannot read it from this folder, or it has a hook, a submodule or a git setting that the panel does not know as safe."';
function showChanges(row) {
  if (!row.repo || !ID.test(row.wsId) || !ID.test(row.tabId)) return;
  const run = "if " + OWN_PROGRAMS + "; then " + NOT_OPENED + "; else SWIFT_DETERMINISTIC_HASHING=1 cmux diff --branch --workspace " + row.wsId + " --surface " + row.tabId + ' --cwd "$PWD" --focus true && exec cmux close-surface --surface "$CMUX_SURFACE_ID" --force; fi; ';
  cmux("surface.create", { workspace_id: row.wsId, focus: true, working_directory: row.repo, initial_command: '"$SHELL" -lic \'' + run + STAY_SHELL + "'" });
}
// Open Packet: a tab that shows the packet in less, read-only (LESSSECURE turns off its editor and shell commands),
// in the same workspace as Launch. An empty LESS drops options of the login shell such as -R, so an escape sequence
// shows as ^[ and cannot hide text; -U shows carriage returns and backspaces too. The checked path is the only variable text.
// The hashes of the packet's blocks at that moment are kept (in this panel's memory only): a later Launch sends the
// hash of what the owner read, so agent-run.sh refuses a packet changed since then. Without Open Packet, Launch sends
// the card's current hash.
const openedHashes = {}; // packet path -> { block number: hash }
function openPacket(pk) {
  const wsId = leadWs(pk.lead) || data.selectedId();
  if (!PACKET_PATH.test(pk.path) || !wsId) return;
  openedHashes[pk.path] = Object.fromEntries(packets().filter((p) => p.path === pk.path).map((p) => [p.n, p.hash]));
  cmux("surface.create", { workspace_id: wsId, focus: true, initial_command: '"$SHELL" -lic \'LESS= LESSSECURE=1 less -U -- ' + pk.path + '; ' + STAY_SHELL + '\'' });
}
// Opens the AACC board in the browser: a tab runs the fixed command "aacc open" (a one-time sign-in link).
function openAacc() {
  const wsId = data.selectedId();
  if (wsId) cmux("surface.create", { workspace_id: wsId, focus: true, initial_command: '"$SHELL" -lic \'aacc open; ' + STAY_SHELL + '\'' });
}
function launch(wsId, item, profile) {
  const who = item.acct || accountMarks().primary;
  const extra = item.cmd !== undefined;
  if (!wsId || !(extra ? EXTRA_ID.test(item.tool) && !TOOLS[item.tool] && EXTRA_CMD.test(item.cmd) : STARTS.includes(item.tool)) || !/^[a-z0-9-]{0,16}$/.test(who)) return;
  if (profile !== undefined && !(LAUNCH.includes(item.tool) && PROFILE.test(profile) && (item.profiles ?? []).includes(profile))) return;
  const run = extra ? item.cmd : PLAIN[item.tool] ?? (profile ? "AGENT_PROFILE=" + profile + " " : "") + (who ? "AGENT_ACCOUNT=" + who + " " : "") + '"$HOME/.config/cmux/scripts/agent-run.sh" ' + item.tool;
  const dir = wsDir(wsId);
  cmux("surface.create", { workspace_id: wsId, focus: true, ...(dir ? { working_directory: dir } : {}), initial_command: '"$SHELL" -lic \'' + run + '; ' + STAY_SHELL + '\'' });
}

// A plain toggle of the control row: dim when off, primary on a light fill when on. At least 24 pt tall.
// In a narrow sidebar the toggle with the lowest rank loses its text first.
function toggleButton(labelFn, activeFn, onTapFn, rank) {
  return Text(labelFn)
    .font(11).monospaced().weight("medium").lineLimit(1).truncation("tail").layoutPriority(rank)
    .paddingHorizontal(6).frame({ minHeight: 24 })
    .cornerRadius(6)
    .color(() => (activeFn() ? "primary" : META))
    .background(() => (activeFn() ? "#FFFFFF26" : null))
    .hoverBackground("#FFFFFF14")
    .onTap(onTapFn);
}
// One segment of the Here | All | Limits group. The selected one has the light fill and no hover.
// "weak" is for a control under another selected segment: its fill is fainter, so the upper one reads as the parent.
const segment = (label, activeFn, onTapFn, weak) =>
  Text(label).font(11).monospaced().weight("medium").lineLimit(1).fixedSize()
    .paddingHorizontal(10).paddingVertical(5).frame({ minHeight: 24 }).cornerRadius(6)
    .color(() => (activeFn() ? "primary" : META))
    // No hover fill: a hover fill beside the selected one reads as two selections.
    .background(() => (activeFn() ? (weak ? "#FFFFFF14" : "#FFFFFF2E") : "clear"))
    .onTap(onTapFn);
// A capsule chip: a label and its count.
// With a colour, the label carries it (the colour of that state or account on the rows); the active chip is white on a tint of it.
// With a dot colour, a small dot comes first and the label stays neutral: a coloured label is a state, a dot an account.
const chip = (labelFn, countFn, activeFn, onTapFn, colorFn, dotFn) =>
  HStack({ spacing: 4 }, [
    ...(dotFn ? [Circle({ size: 6 }).fill(dotFn)] : []),
    Text(labelFn).font(11).monospaced().weight("medium").lineLimit(1).fixedSize().color(() => (activeFn() ? "primary" : colorFn?.() ?? TEXT2)),
    ...(countFn ? [Text(countFn).font(10).monospaced().lineLimit(1).fixedSize().color(META)] : []),
  ])
    .paddingHorizontal(9).paddingVertical(5).frame({ minHeight: 24 }).cornerRadius(12)
    .background(() => (activeFn() ? (colorFn?.() ? colorFn() + "40" : "#FFFFFF26") : "#FFFFFF0F"))
    .hoverBackground("#FFFFFF1A")
    .onTap(onTapFn);
// A used share as a bar on a grey track: green below 50%, orange from 50%, red from 80%. The fill is at least 3 pt.
// A bar that fills the free width: 20 equal segments (5% each), as the runtime has no view that knows its width.
// A share above 0 lights one segment at least.
const BAR_SEGMENTS = Array.from({ length: 20 }, (_, i) => i);
const wideBar = (pctFn, height) =>
  HStack({ spacing: 1 }, BAR_SEGMENTS.map((i) =>
    Rectangle().fill(() => {
      const on = Math.max(pctFn() > 0 ? 1 : 0, Math.round(pctFn() / 5));
      return i < on ? (pctFn() >= 80 ? "#FF453A" : pctFn() >= 50 ? ORANGE : "#34C759") : "#7f7f7f40";
    }).frame({ minWidth: 3, maxWidth: "infinity", height }))).frame({ minWidth: 60, maxWidth: "infinity", height });
const usedBar = (pctFn, width, height) =>
  ZStack({}, [
    Capsule().fill("#7f7f7f40").frame({ width, height }),
    HStack({ spacing: 0 }, [
      Capsule().fill(() => (pctFn() >= 80 ? "#FF453A" : pctFn() >= 50 ? ORANGE : "#34C759"))
        .frame(() => ({ width: Math.max(3, width * pctFn() / 100), height })),
      Rectangle().fill("clear").frame({ maxWidth: "infinity", height }),
    ]).frame({ width, height }),
  ]).frame({ width, height });

// The workspace colour at a given alpha ("14" is about 8%). A colour that is not "#RRGGBB" gets a faint white.
// A cell with a fixed width and the text at one side. A frame alone centres its text.
const cell = (text, width, side) =>
  HStack({ spacing: 0 }, side === "trailing" ? [Spacer(), text.fixedSize()] : [text.fixedSize(), Spacer()]).frame({ width });
// A workspace colour that shows on a dark panel: a dark colour is mixed with white up to a fixed brightness.
const seen = (color, floor = 120) => {
  if (!/^#[0-9A-Fa-f]{6}$/.test(color ?? "")) return floor > 120 ? META : "#A0A0A5";
  const c = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const lum = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  if (lum >= floor) return color;
  const t = (floor - lum) / (255 - lum);
  return "#" + c.map((v) => Math.round(v + (255 - v) * t).toString(16).padStart(2, "0")).join("");
};
// The same colour for text: brighter, so a name reads on its own tint (4.5:1 or more).
const ink = (color) => seen(color, 170);
const tint = (color, alpha) => (/^#[0-9A-Fa-f]{6}$/.test(color ?? "") ? seen(color) + alpha : "#FFFFFF0A");
// The rows of a workspace sit 12 pt inside its band. The top block and the view by state have no band above them.
const inset = (entry) => () => (byState() || /^(?:[dcgw]:)*n:/.test(String(entry().key ?? "")) ? 0 : 12);
// Right-click on a workspace band or line: "New tab here".
// Opens a tab that asks for a name and then runs agents-account-add.sh of this kit, which checks the name itself.
// The command is fixed text but for the tool, one of LAUNCH.
function addAccount(wsId, tool) {
  if (!wsId || !LAUNCH.includes(tool)) return;
  const run = 'printf "New ' + TOOLS[tool] + ' account name (a-z, 0-9, -): "; read -r n; "$HOME/.config/cmux/scripts/agents-account-add.sh" ' + tool + ' "$n"';
  cmux("surface.create", { workspace_id: wsId, focus: true, initial_command: '"$SHELL" -lic \'' + run + '; ' + STAY_SHELL + '\'' });
}
// The menu of a group: a plain terminal first, then the tools found on this Mac. A tool with several accounts is a
// submenu with its normal folder first, marked "default"; a tool with one account is one item. Last: add an account.
// The tool items of a start menu, also used by the Launch menu of a packet card. pick(item, profile) starts one.
const startMenus = (items, pick, verb) => {
  const tools = [...new Set(items.map((x) => x.tool))];
  // Plain names, no colour marks: a colour per tool is used nowhere else in the panel. A tool that is not one of
  // the five has its label in the item.
  const name = (t) => TOOLS[t] ?? items.find((x) => x.tool === t).name;
  // With profiles, an account is a submenu: "normal" (no profile), then each profile name.
  const one = (x, title) => x.profiles?.length
    ? Menu(title, [Button("normal", () => pick(x)), Divider(), ...x.profiles.map((p) => Button(p, () => pick(x, p)))])
    : Button(title, () => pick(x));
  return tools.map((t) => {
    const mine = items.filter((x) => x.tool === t);
    if (mine.length < 2) return one(mine[0], verb + name(t));
    const first = mine.filter((x) => !x.acct), rest = mine.filter((x) => x.acct);
    return Menu(verb + name(t), [...first.map((x) => one(x, x.label)), ...(first.length && rest.length ? [Divider()] : []),
      ...rest.map((x) => one(x, x.label))]);
  });
};
const bandMenu = (entry) => {
  const items = entry().launch ?? [], ws = () => entry().wsId;
  const tools = [...new Set(items.map((x) => x.tool))];
  const start = startMenus(items, (x, p) => launch(ws(), x, p), "New ");
  const adds = tools.filter((t) => LAUNCH.includes(t)).map((t) => Button(TOOLS[t] + "…", () => addAccount(ws(), t)));
  const done = entry().finished ?? [];
  const names = (list) => list.map((x) => x.name).join(", ");
  // One level: the submenu is the guard, and each item names what it closes.
  const close = done.length ? [Divider(), Menu("Close Finished Tabs (" + done.length + ")", [
    Button("Yes, close all " + done.length + ": " + (names(done).length > 60 ? names(done).slice(0, 59) + "…" : names(done)), () => closeTabs(ws(), done)),
    Divider(),
    ...done.map((x) => Button("Yes, close " + x.name, () => closeTabs(ws(), [x]))),
  ])] : [];
  const safe = entry().safeTabs ?? [];
  if (safe.length) close.push(...(close.length ? [] : [Divider()]), Menu("Close Safe Tabs (" + safe.length + ")", [
    Button("Yes, close all " + safe.length + ": " + (names(safe).length > 60 ? names(safe).slice(0, 59) + "…" : names(safe)), () => closeTabs(ws(), safe)),
    Divider(),
    ...safe.map((x) => Button("Yes, close " + x.name, () => closeTabs(ws(), [x]))),
  ]));
  // The colour of the group is the cmux workspace colour, so the band, the hive page and the cmux sidebar change together.
  const setColor = (color) => cmux("workspace.action", color ? { workspace_id: ws(), action: "set_color", color } : { workspace_id: ws(), action: "clear_color" });
  const colour = Menu("Workspace Colour", [Button("No Colour", () => setColor()), Divider(), ...WS_COLORS.map((c) => Button(c, () => setColor(c)))]);
  // Three groups: start something, set up the workspace, close (last, as it removes tabs).
  return [Button("New Terminal", () => newTab(ws())), ...start,
    Divider(), ...(adds.length ? [Menu("Add Account", adds)] : []), ...configMenu(entry), colour, ...close];
};
// The named colours of cmux (cmux workspace-action --help).
const WS_COLORS = ["Red", "Crimson", "Orange", "Amber", "Olive", "Green", "Teal", "Aqua", "Blue", "Navy", "Indigo", "Purple", "Magenta", "Rose", "Brown", "Charcoal"];
const selectWs = (entry) => () => cmux("workspace.select", { workspace_id: entry().wsId });
// "+" opens a plain terminal tab in the workspace, the first item of the right-click menu. A Menu() as the mark was
// tried: the host draws it as a system pull-down button that ignores the frame and covers the cost.
const plusMark = (entry) => Text("+").font(11).monospaced().color(TEXT2).frame({ width: 22, height: 22 }).onTap(() => newTab(entry().wsId));

// A header: a section of the view by state (and the "NEEDS YOU" block), an empty workspace, or a workspace band.
// The form is fixed per key.
function headerRow(entry) {
  const first = entry();
  if (first.needsYou) return sectionRow(entry);
  if (first.fold) return foldRow(entry, ...(first.fold === "old" ? [openOld, setOpenOld] : [openIdle, setOpenIdle]));
  return first.count ? bandRow(entry) : emptyRow(entry);
}

// A section: its name in the section colour, the count, then a hairline to the right edge. No tint, no menu.
function sectionRow(entry) {
  return VStack({ spacing: 0 }, [
    Rectangle().fill("clear").frame({ height: 8 }),
    HStack({ spacing: 6 }, [
      Text(() => entry().wsTitle).font(10).monospaced().weight("bold").lineLimit(1).fixedSize().color(() => entry().wsColor),
      Text(() => String(entry().count)).font(10).monospaced().color(META),
      Rectangle().fill("#7f7f7f40").frame({ height: 1, maxWidth: "infinity" }),
    ]).paddingHorizontal(8).paddingVertical(5).frame({ maxWidth: "infinity" }),
  ]).frame({ maxWidth: "infinity" });
}

// One line for a folded part of the list: "▸ 6 idle workspaces", "▸ 3 older than a day" (waits), dim, at the left edge of
// the bands. A click opens or closes it.
function foldRow(entry, open, setOpen) {
  return VStack({ spacing: 0 }, [
    Rectangle().fill("clear").frame({ height: 7 }),
    Rectangle().fill("#7f7f7f33").frame({ height: 1, maxWidth: "infinity" }),
    Rectangle().fill("clear").frame({ height: 5 }),
    HStack({ spacing: 4 }, [
      Text(() => (open() ? "▾" : "▸")).font(11).monospaced().color(TEXT2).frame({ width: 22, height: 18 }),
      Text(() => entry().label).font(11).monospaced().color(META).lineLimit(1),
      Spacer(),
    ])
      .paddingHorizontal(4).paddingVertical(2)
      .hoverBackground("#FFFFFF0D").cornerRadius(8)
      .frame({ maxWidth: "infinity" })
      .onTap(() => setOpen(!open())),
  ]).frame({ maxWidth: "infinity" });
}

// A workspace with no session: one flat line in its own colour, at the left edge of the bands. No fill; a hairline above it
// ends the group before it. A click selects the workspace.
function emptyRow(entry) {
  return VStack({ spacing: 0 }, [
    Rectangle().fill("clear").frame({ height: 7 }),
    Rectangle().fill("#7f7f7f33").frame({ height: 1, maxWidth: "infinity" }),
    Rectangle().fill("clear").frame({ height: 5 }),
    HStack({ spacing: 4 }, [
      HStack({ spacing: 7 }, [
        Capsule().fill(() => seen(entry().wsColor)).frame({ width: 4, height: 12 }),
        Text(() => entry().wsTitle || "untitled").font(11).monospaced().weight("medium").color(() => ink(entry().wsColor)).lineLimit(1).truncation("tail"),
        // Its tabs still hold sessions that ended: a click selects the workspace, where the tabs are.
        Text(() => (entry().ended ? entry().ended + " ended" : "")).font(10).monospaced().color(META).lineLimit(1).fixedSize(),
        Spacer(),
      ]).frame({ maxWidth: "infinity" }).onTap(selectWs(entry)),
      plusMark(entry).showOnHover(),
    ])
      .paddingLeading(30).paddingTrailing(4).paddingVertical(2)
      .hoverBackground(() => tint(entry().wsColor, "2E"))
      .cornerRadius(8)
      .frame({ maxWidth: "infinity" })
      .contextMenu(bandMenu(entry)),
  ]).frame({ maxWidth: "infinity" });
}

// A workspace band, tinted in the workspace colour: fold mark, name, unread, then "sessions · cost" and "+".
// The dots, one per session, show while the band is folded (the roster's shape at a glance).
function bandRow(entry) {
  return VStack({ spacing: 0 }, [
    Rectangle().fill("clear").frame({ height: 12 }),
    HStack({ spacing: 4 }, [
      Text(() => (entry().folded ? "▸" : "▾"))
        .font(11).monospaced().color(TEXT2).frame({ width: 22, height: 22 })
        .onTap(() => toggleFold(entry().wsId)),
      HStack({ spacing: 7 }, [
        Capsule().fill(() => seen(entry().wsColor)).frame({ width: 4, height: 16 }),
        Text(() => entry().wsTitle || "untitled")
          .font(12).monospaced().weight("bold").lineLimit(1).truncation("tail").color(() => ink(entry().wsColor)),
        Spacer(),
        ForEach(
          { items: () => (entry().folded ? entry().dots.map((c, i) => ({ id: String(i) + c, color: c })) : []), key: (d) => d.id },
          (d) => Circle({ size: 5 }).fill(() => d().color)
        ),
        // Unread notifications of the workspace, as the left list shows them.
        ForEach({ items: () => (entry().unread ? [{ id: "unread" }] : []), key: (x) => x.id },
          () => HStack({ spacing: 3 }, [
            Circle({ size: 6 }).fill(DONE_DOT),
            Text(() => String(entry().unread)).font(10).monospaced().color(PURPLE_TEXT),
          ])),
        // The session count comes first, so "4 team Opus" does not read as a model "Opus 4".
        // It ranks above the gap and has no fixed size, so in a narrow panel its end is cut and not the panel.
        Text(() => entry().count + entry().away).font(10).monospaced().lineLimit(1).truncation("tail").layoutPriority(1).color(META),
        // What all rows share: the account in its colour, and the model that most of them use.
        Text(() => entry().acct ?? "").font(10).monospaced().weight("medium").lineLimit(1).fixedSize().color(() => acctColor(entry().acct)),
        Text(() => entry().model ?? "").font(10).monospaced().weight("medium").lineLimit(1).fixedSize().color(MODEL_INK),
        // The summed cost estimate of the workspace's sessions (Claude Code only).
        Text(() => (entry().cost >= 1 ? "$" + Math.round(entry().cost) : ""))
          .font(10).monospaced().lineLimit(1).fixedSize().color(META),
      ]).frame({ maxWidth: "infinity" }).onTap(selectWs(entry)),
      plusMark(entry),
    ])
      .paddingHorizontal(4).paddingVertical(5)
      .background(() => tint(entry().wsColor, entry().wsSelected ? "3D" : "29"))
      .hoverBackground(() => tint(entry().wsColor, "47"))
      .cornerRadius(8)
      .frame({ maxWidth: "infinity" })
      .contextMenu(bandMenu(entry)),
  ]).frame({ maxWidth: "infinity" });
}

// A thin line in the workspace colour on the left of each row: the rows read as the inside of their group.
// It is faint and takes the whole height of its row, so the lines of a group read as one rail and the status dot
// beside it stays the strongest mark. "height" is the least height, for a row with little text.
const DOT_RING = "#2B2B2B";
const guide = (entry, height) =>
  Rectangle().fill(() => seen(entry().wsColor)).opacity(0.35).frame({ width: 2, minHeight: height, maxHeight: "infinity" });

// "[name] title" where the title only repeats the name (a session with a custom name): show it once.
const rowTitle = (t) => {
  const m = /^\[([^\]]+)\] (.*)$/.exec(t ?? "");
  return m && m[1].replace(/ (?:[!?]|ended)$/, "") === m[2] ? "[" + m[1] + "]" : t;
};

// One line of the project strip: a dim label and its text on one line; the hover shows the whole text. A week
// line that starts with a percent shows the percent, a bar, then the rest. A click opens the workspace that carries it.
// The view of the views page that fits a strip or Limits line, with the text of its menu item.
const VIEW_OF = (key) => (/^(t:)?cost-/.test(String(key)) ? ["cost", "Show the cost map"]
  : /^(t:)?limit/.test(String(key)) ? ["limits", "Show the limit forecast"] : ["timeline", "Show the timeline"]);

function stripRow(entry) {
  const value = entry().bar >= 0
    ? [
      Text(() => entry().pct).font(11).monospaced().lineLimit(1).fixedSize().color(() => entry().color),
      usedBar(() => entry().bar, 44, 4),
      Text(() => entry().rest).font(10).monospaced().color(META).lineLimit(1).truncation("tail").layoutPriority(1).help(() => entry().value),
    ]
    : [Text(() => entry().value).font(11).monospaced().color(() => entry().color).lineLimit(1).truncation("tail").layoutPriority(1).help(() => entry().value)];
  return HStack({ spacing: 8 }, [
    cell(Text(() => entry().label).font(10).monospaced().color(META).lineLimit(1), 56, "leading"),
    ...value,  // plain parts of the row: a text inside an inner HStack is cut while the row has space
    Spacer(),
  ])
    .paddingHorizontal(10)
    .frame({ maxWidth: "infinity" })
    .onTap(() => cmux("workspace.select", { workspace_id: entry().wsId }))
    .contextMenu([
      Button("Copy the text", () => clipboard.write(entry().copy)),
      Button(() => VIEW_OF(entry().key)[1], () => openViews(VIEW_OF(entry().key)[0])),
    ]);
}

// A line of the Limits view, in fixed columns so the bars line up: tool, bar, percent (primary from 80%), then
// the window, reset time and age. A line without a live window, and a cost line, shows its text after the tool column.
// The account name of a group is a small muted header with space above it (no box, no rule).
const limitHead = (entry) =>
  HStack({ spacing: 5 }, [
    // An account header has the dot of that account, as its chip has; the name stays neutral beside the bars.
    Circle({ size: 6 }).fill(() => (entry().acct ? acctColor(entry().acct) : "clear")),
    Text(() => entry().label).font(11).monospaced().weight("semibold").color(TEXT2).lineLimit(1).truncation("tail"),
    Spacer(),
    // The cost of the account sits at the right end of its header.
    Text(() => entry().cost ?? "").font(10).monospaced().color(META).lineLimit(1),
  ]).paddingHorizontal(10).paddingTop(() => (entry().first ? 0 : 12));
function limitRow(entry) {
  if (entry().kind === "head") return limitHead(entry);
  // A window line: window name, a bar over the free width, percent, time left (clock time and age on hover).
  // The room line: one dot per account before its text. Every other line: its text after the name column.
  const cells = entry().bar >= 0
    ? [
      cell(Text(() => entry().wname ?? "").font(10).monospaced().color(META).lineLimit(1), 34, "leading"),
      wideBar(() => entry().bar, 5),
      cell(Text(() => entry().pct).font(10).monospaced().lineLimit(1)
        .color(() => (entry().bar >= 80 ? "primary" : META)), 34, "trailing"),
      cell(Text(() => entry().rest).font(10).monospaced().color(META).lineLimit(1).help(() => entry().value), 60, "trailing"),
    ]
    : [
      ...(entry().kind === "room" ? [HStack({ spacing: 3 }, (entry().dots ?? []).map((_, i) => Circle({ size: 6 }).fill(() => entry().dots?.[i] ?? "clear")))] : []),
      Text(() => entry().value).font(10).monospaced().color(() => entry().color).lineLimit(4).truncation("tail").layoutPriority(1).help(() => entry().value),
    ];
  return HStack({ spacing: 8, alignment: entry().bar >= 0 ? "center" : "top" }, [
    cell(Text(() => entry().tname).font(10).monospaced().color(() => (entry().kind === "win" ? TEXT2 : META)).lineLimit(1).truncation("tail"), entry().wide ? 100 : 66, "leading"),
    ...cells,
    ...(entry().bar >= 0 ? [] : [Spacer()]),
  ])
    .paddingLeading(18).paddingTrailing(10).paddingTop(entry().gap ? 12 : 0)
    .frame({ maxWidth: "infinity" })
    .onTap(() => cmux("workspace.select", { workspace_id: entry().wsId }))
    .contextMenu([
      Button("Copy the text", () => clipboard.write(entry().copy)),
      Button(() => VIEW_OF(entry().key)[1], () => openViews(VIEW_OF(entry().key)[0])),
      // A window line puts its account on hold; a line of the "on hold" group resumes it.
      // A row's kind is fixed per key, so the item is chosen once when the row is built.
      ...(entry().hold ? [Button(() => "Resume " + entry().value, () => setHold(entry().hold, false))]
        : entry().kind === "win" ? [Button(() => "Put " + holdLabel(entry().toolId + "/" + (entry().acct || "default")) + " on hold",
          () => setHold(entry().toolId + "/" + (entry().acct || "default"), true))] : []),
    ]);
}


// Open config: opens a config file in your editor, in a new tab of the workspace. The files that exist come from
// label-tabs.py ("@cfg: tool,account,folder,file;..." for the user level, "@proj: folder=file,file" in the description
// of a workspace for the project), which only checks that a file exists and never reads it. Nothing here reads a file.
// The path is built from a fixed table of file names and a folder of plain characters below $HOME; no part comes from
// a title or any other free text. A name with auth, credentials, .key, .pem or .claude.json is never offered.
const CFG_USER = { claude: ["Claude", ["settings.json", "CLAUDE.md"]], codex: ["Codex", ["config.toml", "AGENTS.md"]], grok: ["Grok", ["config.toml"]],
  opencode: ["OpenCode", ["opencode.json", "opencode.jsonc"]], gemini: ["Gemini CLI", ["settings.json", "GEMINI.md"]], agy: ["Antigravity", ["settings.json"]] };
const CFG_PROJECT = ["CLAUDE.md", ".claude/settings.json", ".claude/settings.local.json", ".mcp.json", "AGENTS.md", ".codex/config.toml"];
const CFG_NAMES = new Set([...Object.values(CFG_USER).flatMap((t) => t[1]), ...CFG_PROJECT]);
const CFG_DIR = /^[A-Za-z0-9._-]{1,64}(?:\/[A-Za-z0-9._-]{1,64}){0,5}$/, CFG_NEVER = /auth|credentials|\.key|\.pem|\.claude\.json/i;
// The path below $HOME, or "" when the folder or the file name is not one of the fixed forms.
const cfgPath = (dir, name) => (CFG_NAMES.has(name) && CFG_DIR.test(dir) && !dir.split("/").some((p) => /^\.{1,2}$/.test(p)) && !CFG_NEVER.test(dir + "/" + name) ? dir + "/" + name : "");
const cfgItems = (wsId) => {
  const user = [], project = [];
  for (const w of data.workspaces() ?? []) {
    const part = descOf(w).split(" | ").find((p) => p.startsWith("@cfg: "));
    if (!part) continue;
    for (const item of part.slice(6).split(";").slice(0, 60)) {
      const m = /^([a-z]{1,12}),([a-z0-9-]{0,16}),([^,]{1,400}),([A-Za-z0-9._-]{1,24})$/.exec(item);
      const t = m && CFG_USER[m[1]];
      if (t && t[1].includes(m[4]) && cfgPath(m[3], m[4])) user.push({ tool: m[1], dir: m[3], name: m[4], label: t[0] + (m[2] ? " · " + m[2] : "") + " · " + m[4] });
    }
    break;
  }
  const here = (data.workspaces() ?? []).find((w) => w.id === wsId);
  const part = here && descOf(here).split(" | ").find((p) => p.startsWith("@proj: "));
  const m = part && /^@proj: ([^=,]{1,400})=([^=]{1,300})$/.exec(part);
  for (const name of m ? m[2].split(",").slice(0, 6) : []) {
    if (CFG_PROJECT.includes(name) && cfgPath(m[1], name)) project.push({ dir: m[1], name, label: "Project · " + name });
  }
  return { user, project };
};
// A new tab runs the user's editor on the file: EDITOR, else vi. The login shell reads your EDITOR (it may hold
// arguments, "code -w"), and sh splits it. The path is the only variable text; its characters are a-z, A-Z, 0-9, ".", "-", "_", "/".
// macOS "open -t" was not used: it starts the app for plain text, not your editor, and says nothing in the tab.
function openConfig(wsId, dir, name) {
  const rel = cfgPath(dir, name);
  if (!wsId || !rel) return;
  const run = 'sh -c "${EDITOR:-vi} \\"\\$1\\"" sh "$HOME/' + rel + '"';
  cmux("surface.create", { workspace_id: wsId, focus: true, initial_command: '"$SHELL" -lic \'' + run + '; ' + STAY_SHELL + '\'' });
}
// The submenu "Open config": the user files by tool, then the files of this project. No item when nothing exists.
// The menu is built with the row or the header, so their keys carry cfgKey().
const configMenu = (entry) => {
  const { user, project } = cfgItems(entry().wsId);
  const items = [];
  user.forEach((x, i) => items.push(...(i && user[i - 1].tool !== x.tool ? [Divider()] : []), Button(x.label, () => openConfig(entry().wsId, x.dir, x.name))));
  if (user.length && project.length) items.push(Divider());
  for (const x of project) items.push(Button(x.label, () => openConfig(entry().wsId, x.dir, x.name)));
  return items.length ? [Menu("Open Config", items)] : [];
};
const cfgKey = (wsId) => { const c = cfgItems(wsId); return [...c.user, ...c.project].map((x) => x.label).join(","); };
// The views after Hive and Timeline, as the page lists them (VIEWS in scripts/hive.html).
const PLAIN_VIEWS = [["cost", "Cost"], ["flow", "Flow"], ["limits", "Limits"], ["queue", "Queue"], ["context", "Context"], ["inside", "Inside"], ["rhythm", "Rhythm"], ["setup", "Setup"]];
// Right-click menu of a session row. The command items type into the session's tab, and only while it is idle.
function rowMenu(entry) {
  const cmd = commandsOf(entry().agent);
  const items = [
    // First the two items that change only this panel. Only a session with a name can be pinned: the name is the
    // key of the pin.
    ...(PIN_NAME.test(pinKey(entry())) ? [Button(() => (entry().pinned ? "Unpin" : "Pin to Top"), () => togglePin(entry()))] : []),
    Button(() => (openInfo()[entry().rowId] ? "Hide Details" : "Show Details"), () => flip(openInfo, setOpenInfo, entry().rowId)),
    Divider(),
    // A plain click on the row goes to the session, so the menu has no item for it. The name comes first: it is
    // what a reader passes to another session.
    Button(() => "Copy name" + (entry().sessName ? ": " + entry().sessName : ""), () => clipboard.write(entry().sessName || entry().tabTitle)),
    Button("Copy Folder Path", () => clipboard.write(entry().folder)),
    ...(entry().resume ? [Button("Copy Resume Command", () => clipboard.write(entry().resume))] : []),
    // No item when the session has no PR: the menu cannot grey an item out.
    ...(entry().prText ? [Button(() => "Copy PR " + String(entry().prText).split(" ")[0], () => clipboard.write(String(entry().prText).split(" ")[0]))] : []),
    Divider(),
    ...(entry().repo ? [Button("Show Changes", () => showChanges(entry()))] : []),
    // Every view, in the page's tab order and with its tab name. Hive and Timeline mark this session; the
    // others show all sessions, as they ignore the selection.
    Menu("Show in Views", [
      Button("Hive", () => openViews("hive", "", { ws: entry().wsId, tab: entry().agent.panelId })),
      Button("Timeline", () => openViews("timeline", entry().sessName)),
      ...PLAIN_VIEWS.map(([v, label]) => Button(label, () => openViews(v))),
    ]),
    ...configMenu(entry),
  ];
  // The commands type into the tab, and they change the session, so they sit below the items that only read.
  // Compact cannot be undone, so it asks first, like Close.
  const idle = () => entry().agent.status === "idle" && entry().look === "idle", who = () => entry().sessName || entry().tabTitle;
  if (cmd.compact || cmd.usage) items.push(Divider());
  if (cmd.compact) items.push(cmd.send
    ? Menu("Send " + cmd.compact, [Button(() => (idle() ? "Yes, send to " + who() : "Session busy: sends nothing"), () => sendCommand(entry(), cmd.compact))])
    : Button("Copy " + cmd.compact, () => clipboard.write(cmd.compact)));
  if (cmd.usage) items.push(cmd.send
    ? Button(() => "Send " + cmd.usage + (idle() ? "" : " (session busy)"), () => sendCommand(entry(), cmd.usage))
    : Button("Copy " + cmd.usage, () => clipboard.write(cmd.usage)));
  // A worker's report reaches its lead only on this click (sendReport).
  if (entry().reportTo) items.push(Divider(), Button("Send report to " + entry().reportTo.lead, () => sendReport(entry())));
  // The Yes item says when the session is busy, and when its tool cannot bring it back (Claude and Antigravity can resume).
  const closeNote = () => {
    const a = entry().agent, s = entry().look === "working" ? "working" : entry().look === "needs_input" ? "waiting" : "";
    const canResume = /claude|agy|antigravity/i.test(String(a.kind ?? "") + " " + String(entry().tool ?? ""));
    const n = [s, canResume ? "" : "cannot resume"].filter(Boolean).join(", ");
    return n ? " (" + n + ")" : "";
  };
  if (entry().surfaceId) items.push(Divider(), closeConfirm("Close Tab", () => "Yes, close " + who() + closeNote(), () => closeTabs(entry().wsId, [entry()])));
  return items;
}

// "new": unread output. A finished-not-seen row leaves it out: its tint and its state say it already.
const unreadBadge = (entry) =>
  // One line at its own width: in a full row an unsized text was squeezed into one letter a line ("n", "e", "w").
  Text(() => (entry().unread && !entry().done ? "new" : "")).font(10).monospaced().weight("semibold").lineLimit(1).fixedSize().color(PURPLE_TEXT);
// "▸ 2 sub running": the subagents of a session as a count. A click opens or closes their rows.
// The subagent count: blue while one runs, else a calm teal, so it reads apart from the grey time.
const KIDS = "#6AC4DC";
// One soft hue per kind of figure at the end of a row, so model, context and cost read apart at a glance.
// The saturated colours stay for states: blue works, orange waits for you, yellow and red warn.
const MODEL_INK = "#BDB2E8";  // lavender
const VALUE_INK = "#E6E6EA";  // detail values: 9.7:1 on the detail area
const WARN_INK = "#F5A524";   // detail problems: 5.9:1 on the detail area
const CTX_INK = "#A9C0D4";    // slate blue
const COST_INK = "#D8BE8C";   // sand
const kidsBadge = (entry) =>
  Text(() => {
    const e = entry();
    if (!e.kids) return "";
    return (openKids()[e.rowId] ? "▾" : "▸") + (e.kidsRunning ? e.kidsRunning + "/" + e.kids : e.kids);
  }).font(10).monospaced().lineLimit(1).fixedSize()
    .color(() => (entry().kidsRunning ? BLUE_TEXT : KIDS))
    .onTap(() => flip(openKids, setOpenKids, entry().rowId));
// "›" at the end of a row opens its detail lines and shows on hover only; "⌄" closes them and stays in view.
const infoMark = (entry) =>
  Text(() => (openInfo()[entry().rowId] ? "⌄" : "›"))
    // 14 pt semibold in a fixed 14 pt place: the 11 pt glyph was thin and read as cut off.
    .font(14).monospaced().weight("semibold").color(TEXT2).frame({ width: 14, height: 14 })
    .showOnHover(() => !openInfo()[entry().rowId])
    .onTap(() => flip(openInfo, setOpenInfo, entry().rowId));

// Child and detail lines start under the title of their row: past the 13 pt dot and its 6 pt gap.
// A detail or subagent line starts under the title of its session: 2 line + 8 gap + 9 = the 13 pt column + 6.
const UNDER_TITLE = 9;

// One detail line under an agent row: a dim label and its value.
// The detail lines of an open row: one shaded area beside the group line, which runs on at the same place as in the
// rows (the 13 pt column of the gutter), so the group keeps one unbroken line and the area carries "inside this row".
function detailRow(entry) {
  return HStack({ spacing: 6 }, [
    ZStack({}, [guide(entry, 16)]).frame({ width: 13 }),
    // Advice of a design review: values 11.5 pt in the system font (monospace only for paths and names), quieter
    // 10 pt labels in a 72 pt column, 4 pt between lines and 8 pt between groups, problems first in amber.
    VStack({ spacing: 4 }, [
      ForEach({ items: () => entry().warns, key: (l) => l.id }, (l) =>
        HStack({ spacing: 0 }, [Text(() => l().value).font(11.5).weight("medium").color(WARN_INK).lineLimit(2).truncation("tail"), Spacer()])),
      ...(entry().send ? [HStack({ spacing: 6 }, [
        cell(Text("message").font(10).color(META), 72, "leading"),
        // Enter types the text into the session's tab and submits it, only while the session is idle (sendCommand).
        // Line breaks become spaces: a line break would submit early.
        TextField("", {
          placeholder: "Message to " + entry().send.name + " (sent only when idle)",
          autofocus: false,
          onSubmit: (t) => sendCommand(entry().send.row, String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 2000)),
        }),
      ]).paddingBottom(4)] : []),
      ForEach({ items: () => entry().lines, key: (l) => l.id }, (l) =>
        HStack({ spacing: 0, alignment: "top" }, [
          cell(Text(() => l().label).font(10).color(META), 72, "leading").paddingTop(1.5),
          l().mono
            ? Text(() => l().value).font(10.5).monospaced().color(VALUE_INK).lineLimit(2).truncation("middle")
            : Text(() => l().value).font(11.5).color(VALUE_INK).lineLimit(3).truncation("tail"),
          Spacer(),
          // The resume line has its own Copy button: the command is too long to read whole, and the menu item is hidden.
          ...(/^(resume|brief)$/.test(l().id) ? [Text("Copy").font(10.5).weight("medium").color(BLUE_TEXT).paddingLeading(6).onTap(() => clipboard.write(l().value))] : []),
        ]).paddingTop(() => (l().gap ? 8 : 0))),  // 12 pt read as holes around one-line groups
    ])
      .paddingHorizontal(10).paddingVertical(8)
      .background("#FFFFFF0A")
      .cornerRadius(8)
      .frame({ maxWidth: "infinity" }),
  ])
    .paddingLeading(9).paddingTrailing(8)
    .frame({ maxWidth: "infinity" })
    .marginLeading(inset(entry))
    .onTap(() => jump(entry()));
}

// A card: tinted orange with an orange border when the session asks, purple when it finished and was not seen.
// Only a row that says something has a fill: the focused one, one that asks, one that finished unseen.
// Every other row is flat, so the list is not a stack of boxes; the band and the rail carry the group.
const rowBackground = (entry) => () =>
  (entry().focused ? "#FFFFFF24" : entry().look === "needs_input" ? "#FF9F0A26" : entry().done ? "#BF5AF217" : "clear");
// The status dot, with a halo for a row that works, asks or finished unseen. The 13 pt frame is always there,
// so the titles line up.
const haloDot = (entry) => {
  const halo = () => entry().look === "working" || entry().look === "needs_input" || entry().done;
  return ZStack({}, [
    Circle({ size: 13 }).fill(() => (halo() ? dotColor(entry()) + "33" : "clear")),
    // A dark ring: the dot sits on the group line, and the ring keeps the two apart.
    Circle({ size: 10 }).fill(() => (rowBackground(entry)() === "clear" ? DOT_RING : "clear")),
    Circle({ size: 7 }).fill(() => dotColor(entry())),
  ]).frame({ width: 13, height: 13 });
};
// The left column of a session row, 13 pt wide: the group line runs down it and the status dot sits on the line at
// the height of the title, as a node on a rail. One column for both marks: side by side they took 29 pt, here 19.
const gutter = (entry) =>
  ZStack({}, [
    guide(entry, 42),
    VStack({ spacing: 0 }, [haloDot(entry).paddingTop(5), Spacer()]),
  ]).frame({ width: 13 });
// "[name] rest": the name in bold, the rest dim, and the rest truncates first. The rest is left out when it only
// names the tool.
const titleParts = (entry) => {
  const a = entry().agent;
  const t = rowTitle(entry().tabTitle) || a.title || a.name || "";
  const m = /^(\[[^\]]+\]) (.+)$/.exec(t);
  // A tab with no title of its own shows the title of the session in its tool. The request is on the second line.
  const ask = entry().sessTitle;
  const bare = /^\[[^\]]+\]$/.exec(t);
  if (bare) return { name: t, rest: ask };
  const isGeneric = (s) => !s || [a.name, a.kind, "Claude Code", "Terminal", "agy", "antigravity"].some((x) => x && String(x).toLowerCase() === s.toLowerCase())
    || /^(?:[\w.-]+@[\w.-]+|[A-Z_][A-Z0-9_]*=\S)/.test(s);
  if (!m) return { name: ask && isGeneric(t) ? ask : t, rest: "" };
  // A tool can put the name of the Mac before its own ("[name] [my-mac-of-demo] Claude Code"): it says nothing here. With
  // other words after it, the bracket is a part of the title.
  const rest = isGeneric(m[2].replace(/^\[[a-z0-9]+(?:-[a-z0-9]+){3,}\] ?/i, "")) ? ask : m[2];
  return { name: m[1], rest: rest === sessionName(m[1]) ? "" : rest };
};
// The first line of a row: dot, name, unread mark, then subagents, time and the detail mark. An old settled row
// shows its name dim.
// 11.5 pt: the system monospaced font is wider than a terminal font, so 11.5 here reads as 12 pt in the terminal.
const TITLE_PT = 11.5;
const titleLine = (entry) => {
  const a = () => entry().agent;
  return HStack({ spacing: 6 }, [
    // Both parts are plain texts of the row and rank above the gap, so a title is cut only when the row is full.
    // A text inside a wrapper (a ForEach, an inner HStack) is cut while the row still has space.
    // A session with a start profile ("sandbox") has a shield before its name. The mark is part of the name text, in
    // its colour: a separate text would leave a gap on every row without one, and a hue of its own read as "working".
    Text(() => (entry().profile ? "\u26E8 " : "") + titleParts(entry).name)
      .font(TITLE_PT).monospaced().weight("semibold").lineLimit(1).truncation("tail").layoutPriority(3)
      .color(() => (a().status === "ended" || entry().old ? META : "primary")),
    Text(() => titleParts(entry).rest).font(TITLE_PT).monospaced().lineLimit(1).truncation("tail").layoutPriority(2).color(META),
    unreadBadge(entry),
    Spacer(),
    kidsBadge(entry),
    // On a card the time is the wait, in one unit.
    cell(Text(() => ((epoch) => (!entry().needsCard ? timeText(a(), epoch, entry().look, entry().asked)
      : entry().askedAt ? fmtAgo(epoch - entry().askedAt) : ""))(data.clock()?.epoch ?? 0))
      .font(10).monospaced().lineLimit(1)
      // Grey reads 4.36:1 on the fill of the focused row, so the time is lighter there.
      .color(() => (entry().needsCard || entry().look === "needs_input" ? ORANGE : entry().focused ? TEXT2 : META)), 33, "trailing"),
    infoMark(entry),
  ]);
};
const card = (entry, row) => row
  .paddingLeading(9).paddingTrailing(8)
  .background(rowBackground(entry))
  .cornerRadius(10)
  .borderWidth(1)
  // The focused row has a fill and an outline; a row under the pointer has a faint fill only, so the two differ.
  .borderColor(() => (entry().look === "needs_input" ? "#FF9F0A73" : entry().focused ? "#FFFFFF47" : "clear"))
  .hoverBackground("#FFFFFF0D")
  .frame({ maxWidth: "infinity" })
  .marginLeading(inset(entry))
  .onTap(() => jump(entry()))
  .contextMenu(rowMenu(entry));

// Every session takes the same two lines. The first: name, title, subagents and time. The second: the state word,
// the pills, then why it waits, what comes next or the request, and at the end model, context share and cost.
// A NEEDS YOU card says between them what the owner has to do: the step, or why the session asks and where to answer.
// The wait itself is the time of the first line. The panel approves nothing, so from 10 minutes on an ask also says that
// it is never approved for you, in orange. A wait with no start time or no reason from the tool yet says so, so no card
// hides what the panel does not know.
const NEED_CUE_SECS = 600;
const needText = (r, epoch) => [
  ...(r.owed ? [r.step] : [r.wait || "reason not read yet", /permission/.test(r.wait) ? "allow or deny in its tab" : "answer in its tab",
    r.askedAt && epoch - r.askedAt >= NEED_CUE_SECS ? "no auto-approve" : "", r.state.includes("from screen") ? "from screen" : ""]),
  r.askedAt ? "" : "wait time not known"].filter(Boolean).join(" · ");

// A packet card: "Session 3 · <title>", then "from <lead> · <packet name>", and "launched" once a tab runs it. Launch
// gives the tools and accounts of the start menu (Claude, Codex, Antigravity only). A launched card opens its tab
// on a click; its right-click menu can launch the block again.
function packetRow(entry) {
  const first = entry();
  // Open Packet first, so the owner can read the prompt before a click launches it.
  const starts = startMenus(first.tools, (x, p) => launchPacket(entry(), x, p), "");
  const menu = [Button("Open Packet", () => openPacket(entry())), ...(starts.length ? [Divider(), ...starts] : [])];
  // The watcher gives the tab id in capitals; focus takes the surface id of that tab, as jump() does.
  const goTab = () => {
    for (const w of data.workspaces() ?? []) {
      const t = (w.tabs ?? []).find((x) => String(x.id ?? "").toUpperCase() === entry().tab);
      if (t) return cmux("surface.focus", { surface_id: t.surfaceId || t.id, workspace_id: w.id });
    }
  };
  return HStack({ spacing: 6 }, [
    VStack({ spacing: 3 }, [
      Text(() => "Session " + entry().n + (entry().title ? " · " + entry().title : "")).font(12).monospaced().weight("semibold").lineLimit(1).truncation("tail"),
      // "from unknown" in orange: no tracked session wrote this text, so read it first.
      Text(() => "from " + (entry().lead || "unknown") + " · " + entry().name + (entry().launched ? " · launched" : "")).font(11).monospaced()
        .color(() => (entry().lead ? META : ORANGE)).lineLimit(1).truncation("tail"),
    ]),
    Spacer(),
    ...(first.launched ? [] : [Menu("Launch", menu)]),
  ])
    .paddingLeading(9).paddingTrailing(8).paddingVertical(5)
    .background("#FFFFFF0A").cornerRadius(10).hoverBackground("#FFFFFF0D")
    .frame({ maxWidth: "infinity" })
    .onTap(goTab)
    // The right-click menu has the same items, as every other start action of the panel.
    .contextMenu([Menu(first.launched ? "Launch Again" : "Launch", menu)]);
}

// A worker that AACC queued: its title, its tool and how long it waits, then "start", what a click does and its
// lead (its project when the lead is not known). The panel starts no worker: a click opens a tab that runs the fixed command "aacc open", which opens the board.
function startRow(entry) {
  const text = () => ["click opens the AACC board", entry().forLead || entry().project].filter(Boolean).join(" · ");
  // Each text ranks above the gap of its line, as in titleLine: a gap of the same rank would take half of the line.
  return HStack({ spacing: 6 }, [gutter(entry), VStack({ spacing: 4 }, [
    HStack({ spacing: 6 }, [
      Text(() => entry().title || "AACC worker").font(TITLE_PT).monospaced().weight("semibold").lineLimit(1).truncation("tail").layoutPriority(1)
        .help(() => entry().title),
      Spacer(),
      Text(() => entry().tool).font(10).monospaced().weight("medium").lineLimit(1).fixedSize().color(MODEL_INK),
      Text(() => (entry().askedAt ? fmtAgo((data.clock()?.epoch ?? 0) - entry().askedAt) : "")).font(10).monospaced().lineLimit(1).fixedSize().color(ORANGE),
    ]),
    HStack({ spacing: 0 }, [
      Text("start").font(11).monospaced().weight("semibold").lineLimit(1).fixedSize().color(ORANGE).paddingTrailing(6),
      Text(text).font(11).monospaced().color(META).lineLimit(1).truncation("tail").layoutPriority(1).help(text),
      Spacer(),
    ]),
  ]).paddingVertical(4)])
    .paddingLeading(9).paddingTrailing(8)
    .cornerRadius(10).hoverBackground("#FFFFFF0D")
    .frame({ maxWidth: "infinity" })
    .onTap(openAacc);
}

// A session outside cmux: its name and the time of its state, then where it runs and its folder. No tap: it has no tab.
function outsideRow(entry) {
  const help = "Runs outside cmux, so the panel cannot open it.";
  return HStack({ spacing: 6 }, [gutter(entry), VStack({ spacing: 4 }, [
    HStack({ spacing: 6 }, [
      Text(() => entry().name).font(TITLE_PT).monospaced().weight("semibold").lineLimit(1).truncation("tail").layoutPriority(1)
        .help(() => entry().name + " · " + help),
      Spacer(),
      Text(() => (entry().at ? fmtAgo((data.clock()?.epoch ?? 0) - entry().at) : "")).font(10).monospaced().lineLimit(1).fixedSize().color(META),
    ]),
    HStack({ spacing: 0 }, [
      Text(() => entry().place).font(11).monospaced().color(META).lineLimit(1).truncation("tail").layoutPriority(1).help(help),
      Spacer(),
    ]),
  ]).paddingVertical(4)])
    .paddingLeading(9).paddingTrailing(8)
    .background(rowBackground(entry)).cornerRadius(10)
    .frame({ maxWidth: "infinity" });
}

// The place of a session that stands in NEEDS YOU or PINNED, in its own group: one dim line with no state and no menu,
// which its row at the top has. A click opens its tab, as on any row.
function upRow(entry) {
  return HStack({ spacing: 0 }, [
    ZStack({}, [guide(entry, 18)]).frame({ width: 13 }),
    Text(() => "↑ " + (entry().sessName || entry().tabTitle)).font(10).monospaced().lineLimit(1).truncation("tail").layoutPriority(1).color(META).marginLeading(6)
      .help(() => entry().tabTitle),
    Text(() => " · " + entry().why).font(10).monospaced().lineLimit(1).fixedSize().color(META),
    Spacer(),
  ])
    .paddingLeading(9).paddingTrailing(8).paddingVertical(1)
    .cornerRadius(7).hoverBackground("#FFFFFF0D")
    .frame({ maxWidth: "infinity" })
    .marginLeading(inset(entry))
    .onTap(() => jump(entry()));
}

function agentRow(entry) {
  const hot = () => entry().look === "needs_input" || entry().stalled;
  const need = () => needText(entry(), data.clock()?.epoch ?? 0);
  // The tag first ("asked", "run", "decide", "review", "do"), then the step in two lines at most. A tap on the card opens
  // the tab, as on any row; there is no approve target. A "run" card with an exact command copies it: the owner pastes
  // and runs it, the panel runs nothing.
  const isCard = entry().needsCard;
  const needLine = isCard ? [HStack({ spacing: 0, alignment: "top" }, [
    Text(() => entry().tag).font(11).monospaced().weight("semibold").lineLimit(1).fixedSize().color(ORANGE).paddingTrailing(6),
    Text(need).font(11).monospaced().lineLimit(2).truncation("tail").layoutPriority(1).help(need)
      .color(() => (!entry().owed && need().includes("no auto-approve") ? ORANGE : TEXT2)),
    Spacer(),
    optional("copy", () => entry().tag === "run" && Boolean(entry().copyStep), () => Text("Copy").font(10.5).weight("medium").lineLimit(1).fixedSize().color(BLUE_TEXT).paddingLeading(6)
      // The hover shows the exact text that Copy writes, so the owner sees the whole command before pasting it.
      .help(() => "copies: " + entry().copyStep).onTap(() => clipboard.write(entry().copyStep))),
  ])] : [];
  return card(entry, HStack({ spacing: 6 }, [gutter(entry), VStack({ spacing: 4 }, [
    titleLine(entry),
    ...needLine,
    // The texts are plain parts of the line: a text inside a wrapper is cut while the line still has space.
    // No spacing of the line: an empty pill place would add a gap. Each part has its own 5 pt margin.
    HStack({ spacing: 0 }, [
      ...pillRow(entry),
      // After state words ("finished · not seen"), the next step carries its own "next": the label would stand before them.
      ...(isCard ? [] : [Text(() => [entry().state, (entry().state && entry().nextl ? "next " : "") + (entry().line2 || entry().prompt)].filter(Boolean).join(" · "))
        .font(11).monospaced().lineLimit(1).truncation("tail").layoutPriority(-1)
        .color(() => (hot() ? ORANGE : entry().done ? PURPLE_TEXT : META))
        .marginLeading(() => (entry().pills.length ? 5 : 0))]),
      // A worker's card stands away from its lead, so it names the lead.
      ...(isCard ? [Text(() => entry().forLead ?? "").font(11).monospaced().lineLimit(1).truncation("tail").layoutPriority(-1).color(META)
        .marginLeading(() => (entry().pills.length ? 5 : 0))] : []),
      Spacer().layoutPriority(-2),
      // The model takes the width of its name, so the text before it gets the rest. Then two columns with
      // fixed widths, so context and cost line up down the list. The token count is in the detail lines.
      Text(() => entry().model).font(10).monospaced().weight("medium").lineLimit(1).fixedSize().color(MODEL_INK).marginLeading(5),
      cell(Text(() => entry().ctxText).font(10).monospaced().lineLimit(1)
        .color(() => (entry().ctxWarm ? "#FFD60A" : CTX_INK)), 27, "trailing").marginLeading(5),
      cell(Text(() => entry().costText).font(10).monospaced().lineLimit(1).color(COST_INK), 49, "trailing").marginLeading(5),
    ]).frame({ minHeight: 16 }),
  ]).paddingVertical(4)]));
}

// Child (subagent) row: under the title of its parent with a tree tick. Running
// children tick a live elapsed; settled ones show their total, muted.
function childRow(entry) {
  const c = () => entry().child;
  return HStack({ spacing: 8 }, [
    guide(entry, 18),
    HStack({ spacing: 6 }, [
      Text("└").font(10).monospaced().color(META),
      Circle({ size: 5 })
        .fill(() => (c().running ? "#4DA3FF" : "#7f7f7f55")),
      Text(() => c().label || "subagent")
        .font(11).monospaced().lineLimit(1).truncation("tail")
        .color(() => (c().running ? TEXT2 : META)),
      Spacer(),
      Text(() => {
        if (c().noTime) return c().running ? "running" : "";
        const epoch = data.clock()?.epoch ?? 0;
        const end = c().running ? epoch : (c().endedEpoch ?? epoch);
        return fmtElapsed(end - (c().startedEpoch ?? end));
      })
        .font(10).monospaced().color(META),
    ]).paddingLeading(UNDER_TITLE),
  ])
    .paddingLeading(9).paddingTrailing(10).paddingVertical(1)
    .cornerRadius(7)
    .hoverBackground("#7f7f7f1c")
    .frame({ maxWidth: "infinity" })
    .marginLeading(() => inset(entry)() + 12)
    .onTap(() => jump(entry()));
}

// The line under a lead: how many workers it has and what they do. What the owner can do for them is orange. A click opens
// or folds the lines of the workers; with nothing to fold (each worker stands elsewhere, a search) it goes to the lead. A click back to what the
// panel does by itself leaves the line to the panel again.
function crewRow(entry) {
  const toggle = () => setOpenCrew({ ...openCrew(), [entry().tabId]: !entry().open === entry().auto ? undefined : !entry().open });
  return HStack({ spacing: 6 }, [
    ZStack({}, [guide(entry, 18)]).frame({ width: 13 }),
    Text(() => entry().text).font(10).monospaced().lineLimit(1).truncation("tail").layoutPriority(1).color(META),
    Text(() => entry().alert).font(10).monospaced().lineLimit(1).fixedSize().color(ORANGE),
    Spacer(),
    ForEach({ items: () => entry().dots.map((c, i) => ({ id: String(i) + c, color: c })), key: (d) => d.id }, (d) => Circle({ size: 5 }).fill(() => d().color)),
  ])
    .paddingLeading(9).paddingTrailing(8).paddingVertical(1)
    .cornerRadius(7).hoverBackground("#FFFFFF0D")
    .frame({ maxWidth: "infinity" })
    .marginLeading(inset(entry))
    .onTap(() => (entry().folds ? toggle() : jump(entry())));
}
// What a worker does, in one word. Blue works, orange waits for the owner, purple is an end that the owner did not see; the
// word of its last reply ("done", "blocked") says more than "finished", so it goes first.
const workerWord = (r) => (r.stalled || r.look === "needs_input" || r.owed ? [r.stalled ? "quiet" : "waits", ORANGE]
  : r.look === "working" ? ["working", BLUE_TEXT] : r.look === "ended" ? ["ended", META]
  : r.said ? [r.said, r.said === "done" ? "#30D158" : "#FFD60A"] : r.done ? ["finished", PURPLE_TEXT] : ["idle", META]);
// A worker under its lead, on one line: tree mark, dot, tool, task, then its state and its time, or "report" when its report
// waits for the owner's paste. It is a session row all the same: the click, the menu and the details are those of any row.
function workerRow(entry) {
  const tool = () => { const t = String(entry().tool || entry().agent.kind || "session"); return t === "antigravity" ? "agy" : t; };
  const task = () => entry().task || titleParts(entry).rest || String(titleParts(entry).name).replace(/^\[|\]$/g, "");
  return HStack({ spacing: 0 }, [
    ZStack({}, [guide(entry, 18)]).frame({ width: 13 }),
    Text(() => (entry().last ? "└" : "├")).font(10).monospaced().fixedSize().color(META).marginLeading(6),
    Circle({ size: 6 }).fill(() => dotColor(entry())).marginLeading(6),
    Text(tool).font(10).monospaced().weight("medium").lineLimit(1).fixedSize().color(MODEL_INK).marginLeading(6),
    Text(task).font(11).monospaced().lineLimit(1).truncation("tail").layoutPriority(2).marginLeading(6)
      .color(() => (entry().look === "ended" ? META : TEXT2)).help(() => entry().tabTitle + " · " + entry().wsName),
    ...pillRow(entry).slice(0, 1),
    Spacer(),
    Text(() => workerWord(entry())[0]).font(10).monospaced().lineLimit(1).fixedSize().color(() => workerWord(entry())[1]).marginLeading(6),
    kidsBadge(entry).marginLeading(() => (entry().kids ? 6 : 0)),
    cell(Text(() => (entry().due ? "report" : timeText(entry().agent, data.clock()?.epoch ?? 0, entry().look, entry().asked)))
      .font(10).monospaced().lineLimit(1).color(() => (entry().due ? ORANGE : entry().focused ? TEXT2 : META)), 38, "trailing").marginLeading(6),
    infoMark(entry).marginLeading(6),
  ])
    .paddingLeading(9).paddingTrailing(8).paddingVertical(2)
    .background(rowBackground(entry))
    .cornerRadius(7).hoverBackground("#FFFFFF0D")
    .frame({ maxWidth: "infinity" })
    .marginLeading(inset(entry))
    .onTap(() => jump(entry()))
    .contextMenu(rowMenu(entry));
}

// The view differs from the default: a chip, an account, the attention sort, one workspace, ended rows, or the
// view by state. The Reset chip shows then.
const viewChanged = () => Boolean(filter() || acctFilter() || !scopeAll() || showEnded() || byState());
// Back to the default view: no chip, no account, tab order, all workspaces, no ended rows, no view by state.
// The search text stays.
function resetView() {
  setAcctFilter("");
  setByState(false);
  setView({ c: "", a: false, s: true, e: false, l: false });
}

// The filter chips. Each shows the number of rows that it would show; a chip with none is left out.
// "needs" and "working" are the counts in the panel head; their chip shows only while it is the active filter.
const HEAD_CHIPS = ["needs", "working"];
const chipItems = () => FILTERS
  .filter((f) => (view().chips[f[0]] ?? 0) > 0 && (filter() === f[0] || !HEAD_CHIPS.includes(f[0])))
  .map((f) => ({ id: f[0], label: f[1], help: f[2] }));
// A filter has a colour only when its rows show that colour: orange asks, purple finished, blue works, red context
// from 80%. The others (PR, push, idle, ended) are neutral, as their marks on the rows are.
const CHIP_COLORS = { needs: ORANGE, you: ORANGE, done: PURPLE_TEXT, working: BLUE_TEXT, ctx: RED_TEXT };
const filterChip = (f) =>
  chip(() => f().label, () => String(view().chips[f().id] ?? 0), () => filter() === f().id, () => setView({ c: filter() === f().id ? "" : f().id }),
    () => CHIP_COLORS[f().id])
    .help(() => f().help);
// An account chip: a dot in the colour of the account. A second click shows all accounts again.
const acctChip = (a) =>
  chip(() => a().acct, () => String(a().n), () => acctFilter() === a().acct, () => setAcctFilter(acctFilter() === a().acct ? "" : a().acct),
    null, () => acctColor(a().acct)).help("Filter by account");
const anyChip = (it) => (it().acct ? acctChip(it) : filterChip(it));
const resetChip = () =>
  Text("✕ Reset").font(11).monospaced().weight("medium").lineLimit(1).fixedSize().color(ORANGE)
    .paddingHorizontal(9).paddingVertical(5).cornerRadius(12)
    .background("#FFFFFF0F").hoverBackground("#FFFFFF1A")
    .onTap(resetView);
// cmux does not wrap a row, and a row wider than the sidebar cuts the panel at both edges. So the chips are packed
// by an estimate of their width (11 pt monospaced, about 6.7 pt a character) into a first row of 280 pt at most,
// the space of the narrowest sidebar (300 pt); the rest goes to a second row.
const CHIP_ROW = 280;
const chipW = (label, count, dot) => 22 + 6.7 * String(label).length + (count ? 4 + 6.1 * String(count).length : 0) + (dot ? 10 : 0);
// The chips keep their order: a chip that does not fit starts the next row. Row 0 always exists.
const packChips = (items, widthOf, reserved) => {
  const rows = [[]];
  let used = reserved;
  for (const it of items) {
    const w = widthOf(it);
    if (used + w > CHIP_ROW && (rows[rows.length - 1].length || rows.length > 1)) { rows.push([]); used = 0; }
    rows[rows.length - 1].push(it);
    used += w;
  }
  return rows;
};
const endedShown = () => counts().ended > 0 || showEnded();
const chipRows = () => packChips([...chipItems(), ...acctItems().map((a) => ({ ...a, id: "acct:" + a.id, acct: a.id }))],
  (f) => (f.acct ? chipW(f.acct, f.n, true) : chipW(f.label, view().chips[f.id] ?? 0)),
  chipW("Here") + (endedShown() ? chipW("ended", counts().ended) : 0) + (viewChanged() ? chipW("✕ Reset") : 0));
// One chip per account, shown when the sessions run on two accounts or more (or while one is the filter).
const acctItems = () => {
  const all = Object.entries(view().accts);
  return all.length > 1 || acctFilter() ? all.sort().map(([id, n]) => ({ id, n })) : [];
};
// A count in the panel head, hidden at zero. With a chip id, a tap shows only those rows and a second tap all rows.
const headCount = (n, word, color, chipId) =>
  ForEach({ items: () => (n() > 0 ? [{ id: word }] : []), key: (x) => x.id }, () => {
    const t = Text(() => n() + " " + word).font(10).monospaced().lineLimit(1).truncation("tail").layoutPriority(1).color(color);
    return chipId ? t.onTap(() => setView({ c: filter() === chipId ? "" : chipId })) : t;
  });
// A zero-or-one list: the row takes no height while it has nothing to show.
const optional = (id, showFn, template) => ForEach({ items: () => (showFn() ? [{ id }] : []), key: (x) => x.id }, template);
// What the list says when it shows no session row: no live session at all, or nothing that matches the filters.
const emptyState = () => {
  // A folded band that holds sessions counts as a match.
  if (limitsShown() || entries().some((e) => e.kind === "agent" || (e.kind === "header" && e.count > 0))) return "";
  if (counts().working + counts().needs_input + counts().idle === 0) return "none";
  return filter() || acctFilter() || !scopeAll() || query().trim() ? "nomatch" : "";
};

sidebar(() =>
  // The top block: 8 pt between its rows, each inset 10 pt so the left edges line up. The 4 pt gap below it and the
  // 8 pt clear line on top of the first band make 12 pt between the search field and the band.
  VStack({ spacing: 4 }, [VStack({ spacing: 8 }, [
    HStack({ spacing: 8 }, [
      Text("Agents").font(14).monospaced().weight("semibold").lineLimit(1).fixedSize(),
      Spacer(),
      // One count per state in words: orange needs you, blue working, green idle. Then the cost estimate.
      headCount(() => counts().needs_input + counts().owed + aaccStarts().length, "need you", ORANGE, "needs"),
      headCount(() => counts().working, "working", BLUE_TEXT, "working"),
      // The idle chip means idle for 1 hour or more, and this count holds every idle session: no tap.
      headCount(() => counts().idle - counts().owed, "idle", "#34C759"),
      headCount(() => (showEnded() ? counts().ended : 0), "ended", META),
      optional("watcher", () => watcherOff(), () => Text("watcher off").font(10).monospaced().lineLimit(1).fixedSize().color("#FF453A").help(WATCHER_HINT)),
      optional("cost", () => totalCost() >= 1, () => Text(() => "$" + Math.round(totalCost())).font(10).monospaced().color(META)),
      // A limit at 80% or more: tool, percent and a short bar. A click opens the Limits view.
      ForEach({ items: () => (limitsShown() ? [] : headLimits()), key: (x) => x.key }, (x) => HStack({ spacing: 4 }, [
        Text(() => x().tool + " " + x().pct).font(10).monospaced().lineLimit(1).fixedSize().color("#FF453A"),
        usedBar(() => x().bar, 20, 4),
      ]).help(() => x().help).onTap(() => setView({ l: true }))),
    ]).paddingHorizontal(10),

    ZStack({}, [
      // No text: this view reads the tab titles, so it runs again when one changes, and serves the hive page's jumps.
      // It sits under the control row, so it adds no gap to a row.
      Text(() => hiveGo()).font(1),
      // Row 1, what you look at: the sessions by workspace, the sessions by state, or the limits. The link at the
      // right leaves the panel: it opens the views page in the browser (the hive tree, the timeline, cost, flow, ...).
      HStack({ spacing: 4 }, [
        HStack({ spacing: 0 }, [
          segment("Sessions", () => !showLimits() && !byState(), () => { setByState(false); setView({ l: false }); }),
          segment("By state", () => !showLimits() && byState(), () => { setByState(true); setView({ l: false }); }),
          segment("Limits", () => showLimits(), () => setView({ l: !showLimits() })),  // a second click goes back to the sessions
        ]),
        Spacer(),
        toggleButton("views ↗", () => false, () => openViews(), 1).color(BLUE_TEXT),
      ]).paddingHorizontal(10),
    ]),

    // Limits: per account (what one account uses and costs) or per tool (which account of a tool has room).
    optional("limits-group", limitsShown, () => HStack({ spacing: 0 }, [
      segment("by account", () => !limitsByTool(), () => setLimitsByTool(false), true),
      segment("by tool", () => limitsByTool(), () => setLimitsByTool(true), true),
      Spacer(),
      segment("time left", () => !limitsAt(), () => setLimitsAt(false), true),
      segment("reset time", () => limitsAt(), () => setLimitsAt(true), true),
    ]).paddingHorizontal(10)),

    // Row 2, what is filtered (sessions only). "Here" keeps the open workspace only. A second click on the active
    // chip shows all rows again. The chip "ended" adds the ended sessions to the list. Then the Reset chip.
    optional("chips", () => !limitsShown(), () => HStack({ spacing: 4 }, [
      chip("Here", null, () => !scopeAll(), () => setView({ s: !scopeAll() })).help("Only the open workspace"),
      ForEach({ items: () => chipRows()[0], key: (f) => f.id }, anyChip),
      optional("ended", endedShown, () =>
        chip("ended", () => String(counts().ended), () => showEnded(), () => setView({ e: !showEnded() }))
          .help("Show the ended sessions too")),
      Spacer(),
      optional("reset", viewChanged, resetChip),
    ]).paddingHorizontal(10)),
    // The chips that did not fit in the first row, one more row each time the last is full.
    ForEach({ items: () => (limitsShown() ? [] : chipRows().slice(1).map((_, i) => ({ id: "chips" + (i + 1), i: i + 1 }))), key: (r) => r.id },
      (r) => HStack({ spacing: 4 }, [
        ForEach({ items: () => chipRows()[r().i] ?? [], key: (f) => f.id }, anyChip),
        Spacer(),
      ]).paddingHorizontal(10)),
    optional("strip", () => !limitsShown() && strip().length, () => VStack({ spacing: 2 }, [ForEach({ items: strip, key: (s) => s.key }, (s) => stripRow(s))])),
    // The Limits view takes the place of the session list.
    optional("limits", limitsShown, () => VStack({ spacing: 3 }, [ForEach({ items: limitRows, key: (s) => s.key }, (s) => limitRow(s))])),

    // The search looks in the session list, so the Limits view does not show it.
    optional("search", () => !limitsShown(), () => HStack({ spacing: 0 }, [
      HStack({ spacing: 6 }, [
        Image("magnifyingglass").font(10).monospaced().color(META),
        TextField("", {
          placeholder: "Search agents",
          autofocus: false,
          onEdit: (t) => setQuery(t ?? ""),
          onSubmit: (t) => setQuery(t ?? ""),
        }),
      ]).paddingHorizontal(8).paddingVertical(5).background("#FFFFFF0F").cornerRadius(8),
      // Fold or open all groups: the mark shows what a click does. Mixed counts as open, so the first click folds.
      // Not in the view by state (no groups there) and not during a search (a search ignores folds).
      optional("foldall", () => !byState() && !query().trim() && foldable().length > 0, () =>
        Text(() => (anyOpen() ? "\u25BE\u25BE" : "\u25B8\u25B8")).font(11).monospaced().color(TEXT2)
          .frame({ width: 30, height: 24 }).onTap(() => foldAll(anyOpen()))),
    ]).paddingHorizontal(10)),
  ]),

    VStack({ spacing: 3 }, [ForEach(
      { items: entries, key: (e) => e.key },
      (e) => {
        const entry = e(); // kind is stable per key
        if (entry.kind === "header") return headerRow(e);
        if (entry.kind === "child") return childRow(e);
        if (entry.kind === "detail") return detailRow(e);
        if (entry.kind === "packet") return packetRow(e);
        if (entry.kind === "start") return startRow(e);
        if (entry.kind === "outside") return outsideRow(e);
        if (entry.kind === "up") return upRow(e);
        if (entry.kind === "crew") return crewRow(e);
        if (entry.kind === "worker") return workerRow(e);
        return agentRow(e);
      }
    )]),

    // The empty list: no session yet, or nothing that matches; "Clear filters" resets the view and the search text.
    // The form is fixed per key.
    optional("none", () => emptyState() === "none", () => VStack({ spacing: 4 }, [
      Text("No sessions yet").font(12).monospaced().weight("semibold"),
      Text("Start an agent in a cmux tab and it shows up here.").font(11).monospaced().color(META),
    ]).paddingVertical(16).paddingHorizontal(10)),
    optional("nomatch", () => emptyState() === "nomatch", () => VStack({ spacing: 4 }, [
      Text("Nothing matches").font(12).monospaced().weight("semibold"),
      Text("Clear filters").font(11).monospaced().color(BLUE_TEXT).onTap(() => { resetView(); setQuery(""); }),
    ]).paddingVertical(16).paddingHorizontal(10)),
    Spacer(),
  ]).paddingHorizontal(6),
  { surface: "glass" }
)
