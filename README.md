# cmux Agents sidebar

**Run ten coding agents and still know which one waits for you.**

A right-sidebar panel for [cmux](https://github.com/manaflow-ai/cmux) that puts every agent session of every workspace in one list: who waits for you, who works, who is idle, what each one costs, and how much of each limit is left. One click takes you to the session.

It works with Claude Code, Codex, OpenCode, Grok Build, Antigravity, and any other terminal agent that cmux detects.

| You want to know | The panel shows |
|---|---|
| Which session needs my answer? | The `NEEDS YOU` block at the top: one card per session that is blocked on a permission or whose last `Next:` line names you, with what to do and how long it waits |
| What did each one do last? | The session title and its next step, in two lines per session |
| Is a context window nearly full? | Context share per session, and a menu item that sends `/compact` to an idle session |
| What does this cost? | Cost per session, per workspace and per account |
| Will I hit a limit? | One line per tool and account with the share used and the reset time, and a warning at 80% |
| Where is my lead session? | `Pin to Top` keeps it in a block above all groups |
| Which tab is which `/resume` entry? | `[aah-7a ended] <title>`, with the session id and a `Copy` resume command in its details |
| How do I start one more? | Right-click a workspace: one item per agent tool found on your Mac, per account |

**Local only.** No script calls the network, reads a login token, or stores a whole message: the cache keeps the last `Next:` line and the start of the last request. One click hands a text to cmux, which keeps it: `Send report`. See [Privacy and safety](#privacy-and-safety).

**Install in three steps:** clone, `bash install.sh`, start the watcher in a cmux tab. See [Install](#install). `bash uninstall.sh` removes it.

![A cmux window with agent terminal tabs on the left, the hive graph page in the middle and the Agents panel on the right](examples/window.png)

A drawing of a cmux window with the panel, with sample names.

The panel opens a page of ten views of the same sessions. Four of them:

| | |
|---|---|
| [![Timeline view](examples/view-timeline.png)](#the-views-page) | [![Cost view](examples/view-cost.png)](#the-views-page) |
| **Timeline**: who worked, who waited for you, and when | **Cost**: where the money goes, by workspace, session and hour |
| [![Flow view](examples/view-flow.png)](#the-views-page) | [![Limits view](examples/view-limits.png)](#the-views-page) |
| **Flow**: cost from account to workspace to model | **Limits**: will a limit window reach 100% before its reset? |

All pictures in this file are renders with sample names and sample figures.

## What you get

| Part | What it shows |
|------|---------------|
| One band per workspace | Project folder, colour bar, agent count, summed session cost, unread count. A click opens the workspace |
| One row per session | Status dot, `[name]`, title, time since the last activity; under them the marks, the next step or your request, then model, context share and cost. A click goes to the tab. With an accounts file a pill names the account (`work`) in its colour, and search matches it |
| `NEEDS YOU` block | Sessions that wait for you, at the top, longest wait first: a dialog (a permission or a question) and a session whose last `Next:` line names you. Each card has one tag: `asked` (a dialog), or `run`, `decide`, `review` or `do` from the `Next:` line. A card has three lines: the title with the wait in orange at the right (`5m`); then the tag and the step in up to two lines, without the words that the tag says already; then the marks, the workspace first. A dialog says why it asks and where to answer, and from 10 min `no auto-approve`. The session has its card here only. In its workspace one dim line stands in its place, `↑ lead-1 · needs you`: a click opens the tab. The band counts it: `4 · 1 above`. A worker's card ends with `for <lead>` (see [Leads and workers](#leads-and-workers)). Waits of more than a day fold into one line at the end, `3 older than a day`: those sessions stay in their workspaces, and a click, the `need you` count or a search makes them cards again. A `run` card has `Copy` only when the watcher gives the exact command (a `cmd` field); its hover shows that command. A cut step is never copied. A worker that [AACC](#workers-from-aacc) queued is a card too, with the tag `start`, and so is a waiting session outside cmux |
| `READY TO LAUNCH` block | Hidden: the panel shows no packet cards. The watcher still lists packets, so a worker launched with `agent-run.sh --packet` still links to its lead (see [Leads and workers](#leads-and-workers)) |
| Leads and workers | A worker stands under its lead, also when it runs in another workspace: a line with the count (`3 workers · 1 working · 1 done`), then one line per worker with its tool, its task, its state and its time. A worker that waits for you is in `NEEDS YOU`, and its lead's line says `1 needs you` in orange. See [Leads and workers](#leads-and-workers) |
| Report back | When a worker's last reply starts with `Done`, `Not done` or `Blocked` and has a `Next:` line, its lead's line says `1 report`, the worker's line says `report`, and the worker's right-click menu has `Send report to <lead>`. It sends the report to the lead's session as a cmux message, also while the lead works. You do not read it first (see "Report back") |
| Filter chips | `80%` context nearly full, `PR` has a pull request, `1h+` idle for an hour, `you` the next step is yours, `push` commits that no remote holds. Each chip shows its count and names its filter on hover |
| Head counts | `1 need you` (dialogs, steps for you and AACC workers that wait for your `Start`, as in `NEEDS YOU`) and `2 working` at the top filter the list to those sessions; a second tap shows all. Each session is in one count: an idle session whose next step is yours is in `need you`, not in `idle`. The `idle` count has no tap (the `1h+` chip covers it) |
| `✕ Reset` | Shows when the view is not the default. Back to the default view: no chip, no account, all workspaces, no ended rows, no `By state` grouping. The search text stays |
| Subagents | `▸ 2 sub` on a row opens the subagent rows. The count comes from cmux, or from the Claude Code records when cmux reports none |
| Details | `›` on a row opens only what the row and its band do not show, in one shaded area beside the group line. Problems come first, one amber line each with no label: failed tool calls, a loop, overlapping edits, silent subagents, a duplicate session, 10 compactions or more, a wrong account. Then the facts, in three groups with a gap between them, as quiet labels and larger values (paths and branch names stay monospaced). Run: state, waits, next, compactions, full model, session id, resume command and brief (the "Read and follow" file of the first request), both with `Copy`, tokens, profile. Work: lane, PR, branch, unpushed commits, folder, last folder, ports. A live Claude Code session also gets a `message` box: Enter types the text into its tab, only while it is idle. History: first ask, last ask, prompt. A notice that the tool added (text that starts with `<` or `[SYSTEM`), a repeated ask and a one-word ask are left out. The `next` line is left out when line 2 of the row already shows the whole step |
| Ended tabs | A tab whose session closed (or cmux restarted) keeps a grey row, `[name ended]` with the `/resume` title. Its resume command `cd`s into the session's start folder (from its transcript), as `claude --resume` needs. `safe` (green): last folder gone, or clean and pushed. `lane gone` (orange): its lane folder was deleted. A tab with both marks is left out of the list, as helper runs leave many: the `ended` chip, a search, the focus or a pin shows it, and `Close Safe Tabs` closes it. A tab you rename is let go |
| Idle workspaces | Two or more workspaces with no session fold into one line at the end, `6 idle workspaces`; a click opens or closes them. `2 ended` on such a line: its tabs still hold 2 sessions that ended. Two workspaces in one folder read `api` and `api 2` |
| `OUTSIDE CMUX` block | The live Claude Code sessions that run in no cmux tab, below the workspaces: the name, where it runs (`VS Code`, `terminal`, `background`), the folder and how long it has its state. They are in the head counts. One that waits for you is in `NEEDS YOU`; after a day it is back here (in `By state` it stays there). cmux has no tab for them, so a click does nothing. Hidden while `Here`, an account or a chip is on that does not count them; a search finds them also with `Here` on. Runs of other tools outside cmux, and `claude -p` runs, are not listed |
| Right-click menu | On a session row, in groups: `Pin to Top` or `Unpin` and `Show Details`; `Copy Name`, `Copy Folder Path`, `Copy Resume Command` (ended tabs) and `Copy PR` (only when the session has a PR); `Show Changes` (the git changes of the repo that the session works in, in cmux's diff viewer; only when the watcher knows that repo), `Show in Views` (all 10 views of the page; Hive and Timeline mark this session) and `Open Config` (see "The start menu"); the commands (`Send /compact` asks first with `Yes, send to api-3f`, `Send /context` sends at once; both only when the session is idle); `Close Tab`. A plain click on the row goes to the session, so the menu has no item for that |
| Approve a permission | No approve item: a click on the row opens its tab, where you answer. For commands you approve every time, an allow rule in `settings.json` is better |
| Close sessions | Right-click a row → `Close Tab` → `Yes, close api-3f`. The Yes item adds `(working)` or `(waiting)` for a busy session, and `cannot resume` for a tool other than Claude Code. Right-click a group header → `Close Finished Tabs (N)` → `Yes, close all N: …`, or one session → `Yes, close …`. "Finished" means idle, not pinned and not the session you have open. `Close Safe Tabs (N)` works the same for ended tabs marked `safe`. Each close needs this second, named click (menus have no dialog). The list is the state when the menu opened. A closed Claude Code session comes back with `/resume` |
| Pin a session | Right-click a row → `Pin to Top`. The session moves into a `PINNED` block at the top of the list, so it stays in view while its group is folded; the group keeps one dim line, `↑ lead-1 · pinned`. `Unpin` puts it back. The pin is kept by session id (else by name) in the description of its workspace (`@pin: …`), so it survives reloads and renames. A pinned session that waits for you is in `NEEDS YOU` until you answer; after a day it is back in `PINNED`. `By state` does not show the block |
| `views ↗` | A page of pictures in a cmux browser tab, with a switch at the top: Hive, Timeline, Cost, Limits, Queue, Context, Inside, Rhythm, Setup (see "The views page"). The Hive view is a graph: workspace → session → subagent. It updates every 15 seconds. The open tab has a blue box. A click on a session goes to its tab, and the page follows you to another workspace |
| Next waiting | `next-waiting.sh` goes to the Claude Code session that has waited for you the longest |
| `Limits` | Next to `Sessions` in the first row: the rate limits of each agent tool on this Mac, per window (5 hours, week), with the reset time and the age of the figure. Grouped `by account`; `by tool` groups them per tool (see "The Limits view"). The panel remembers the choice |
| Search | Type in `Search agents`: rows stay when the text is in the tab title (with the session name), the tool, the account, the workspace name, the folder or the task of a worker. Capital letters do not matter. A search text looks in every workspace, also with `Here` on. A chip narrows the result further. While `Limits` is on, a search text shows the sessions again |
| Fold all groups | The mark at the right of the search field: `▾▾` folds every listed group, `▸▸` opens them. With some groups open it folds. A search looks inside folded groups; the folds come back when the search text is cleared |
| Account chips | With sessions on two accounts or more, one chip per account after the filter chips, in the same rows, with its row count. A click shows only that account; a second click, or `✕ Reset`, shows all |
| Account colour | Each account name has one fixed colour, the same on the row tag, on the hive page and at the start of the session's status line. There are six colours, so two names can share one |
| Wrong-account mark | `≠ work` in orange on a row: the folder rules name `work` for that folder, and the session runs on another account. Needs `rule` lines |
| Limit warning | One cmux notification when a limit window of any account passes 80% |
| Next step | If the last reply of a Claude Code session ends with a line `Next: ...`, the row details show it. When that line starts with `you` or `owner`, the session goes to `NEEDS YOU` once its turn ends, with the step on its card |
| Done or not | When the last reply of an idle session starts with `Done`, `Not done` or `Blocked`, the row has that word as a pill: green for `done`, yellow for the other two. It is the word of the session, not a check of the work. Your next message clears it. Claude Code, Codex and Antigravity |
| New tab or new session | Click a workspace header's `+` for a plain terminal tab. Right-click the header for the start menu (see "The start menu"): `New Terminal` first, then one item per tool found on your Mac, and a `Workspace Colour` submenu that sets the workspace colour. A tool with 2 or more accounts is a submenu (`Claude` → `personal ★ default`, `work`), with the tool's normal folder first and marked `★ default`. A tool with one account is one item. `Add account` is a submenu: `Claude…` asks for a name in a new tab and makes the account folder. The list comes from your installed tools and your accounts file, so it has no fixed names |
| Asked or finished | A session that waits for your answer has an orange outline, is a card at the top of the panel that says `asked`, why, and where to answer. A session that ended its turn while you looked elsewhere has a purple fill and shows `finished · not seen`. The `✓` chip filters the finished ones |
| Last prompt | The start of your last request to a Claude Code session, in the row details and in the search |
| State from the screen | Codex, OpenCode, Grok and Antigravity tabs publish no state. The row says `working · from screen` or `asked · from screen`, read from the last 12 lines with text of the tab's last 30 lines, so words quoted in older output do not count. Such a tab has a row while the tool runs, also when cmux lists no agent for it; that row has no time |
| Compact layout | The name of a session keeps the room: marks are short (`❄190K` cold cache, `83%` context, `▸2/11` subagents running of total) and never cut. Chips with no matching row are left out. The panel head counts states in words: orange needs you, blue working, green idle |
| Groups | A workspace band is tinted in the workspace colour and carries its name in that colour. Its sessions sit 12 pt inside it, and subagent rows one step further. A thin line in the workspace colour runs down the left of its rows, and the status dot of each session sits on that line, so the two marks share one narrow column. A workspace with no session is a flat line in its own colour. A settled session row is flat too: only the focused row, a row that asks and a row that finished unseen have a fill. A dark workspace colour is lightened so it shows on a dark panel |
| Row | Every session in a workspace takes the same two lines, whatever its state, so the list does not jump when a session starts or ends a turn (a card in `NEEDS YOU` has one more part, and a worker under its lead takes one line, see there). Line 1: `[name]`, the title, the subagent count and the time. The name and title are 11.5 pt: the system monospaced font is wider than a terminal font, so this reads as 12 pt terminal text. Line 2: at most 2 pills of at most 10 characters and a `+N` pill that names the rest on hover (a row must never be wider than the panel), then why it waits, the next step (after a `next` label) or your last request. After state words the label stands behind them: `finished · not seen · next the lead merges`. Line 2 ends with the model in lavender (the tool when no model is known; left out when it is the model that most rows of the group use, which the band names once; on a tie the band names no model and every row names its own) and two columns that line up down the list: the context share in slate blue (yellow from 50%) and the cost in sand. The token count is in the row details, so the next step has the width. The time stays grey, and orange for a session that waits; from one day it reads `3d 15h` |
| Title | `[name]` then the title of the tab. A tab with no title of its own shows the title of its session in Claude Code: the one you set with `/rename`, else the one the tool gave it. The name of your Mac that Claude Code puts before its title is left out |
| Limits | One group per account: the account name once as a small header, then each tool with its windows (5 hours and week on separate lines, the tool name once): bar, percent, window and reset time; the age shows on hover. The tools of that account with no data share one muted `no data` line, and the cost of the account ends its group. Tools with no account name come last, under `other`. With one account and no accounts file there is no header. The `tools` switch (where `state` sits in the other views) groups by tool instead. The session list has no limit lines. When the highest live window of a tool reaches 80%, the panel head names it in red with a short bar (`claude 96%`); a click opens `Limits` |
| Focus and hover | The session of the focused tab has a fill and a thin outline. A row under the pointer has a faint fill only |
| Request | The last request that you typed, with `…` when it is cut, on the second line of a session that works. A notice that the tool added (a text that starts with `<`) is never shown as a request |
| Cards and pills | Each session is a rounded card: orange tint when it is blocked on your answer, a light purple tint when it finished and you did not look. A session that ended its turn with a step for you has an orange dot and no tint, and a card in `NEEDS YOU`. Its marks are small coloured pills under the name, by priority: the wrong-account mark `≠ work`, a PR that needs you, `83%`, `done` or `not done` or `blocked`, `↑2`, `dup`, `⟳12`, `❄190K`, account. A row shows the first 2; `+N` names the rest on hover. A PR with no alert and the lane folder have no pill: they are in the row details. When all rows of a group run on one account, the band names it once and the rows have no account pill. The band reads count, account, model, cost: `4 team Opus $180`. The tool has no pill: the model column names it |
| Stalled | A session with no output for 20 minutes shows `quiet 20m+` in orange on its second line |
| Health | One mark per row, the worst first: `loop 6` (red: 6 failed tool calls in a row), `overlap 2` (yellow: 2 files also edited by another session; hover, details: `app.py ↔ web-9c`), `silent 1` (yellow: a subagent with no output for 10 minutes to 2 hours). The details list all, with a sum of failed tool calls and API errors: no mark, as every long session has one |
| On its agents | A session that ended its turn while its subagents still run shows `agents running` and is not counted in `NEEDS YOU` until they end, also when its `Next:` line names you. A permission or a question always counts |
| Not seen | A session that ended its turn in a tab without focus is `finished · not seen` until you open the tab (kept until the panel reloads) |
| `By state` | In row 1, between `Sessions` and `Limits`: groups the rows by state in place of by workspace: `NEEDS YOU` (dialogs and steps for you), `FINISHED · NOT SEEN`, `RUNNING`, `RECENT` (idle under 1 hour), `IDLE`. Each row then carries its workspace as a pill. Not saved across reloads |
| Limit bars | Each live limit window has a bar and its percent in fixed columns: green, orange from 50%, red from 80%. A limit of 80% or more in the panel head has a small bar too. The `train` line leaves out clauses such as `refused none`, and the strip leaves out a train line that only reports merges |
| Empty list | `No sessions yet` when no session runs. `Nothing matches` when a chip, an account, `Here` or the search hides every session; `Clear filters` resets the view and the search |
| Work marks | In orange on a row: `dup` when two live sessions work in one folder on one work branch, `↑2` for 2 commits that no remote holds. In yellow: `⟳12` from the tenth context compaction (fewer are usual in a long session and stand in the details) |
| Cost per account | In `Limits`, at the end of the group of each account (in the per-tool grouping: the group `cost`): the summed cost estimate of the open Claude Code sessions per account. It needs an accounts file |

With the optional Claude Code status line, each Claude Code row also shows the model and effort, the context share (red from 80%), the session cost estimate, a `cold` mark when the prompt cache went cold, and the count line shows the summed cost.

Status colours: orange = waits for you, blue = working, green = idle, grey = ended.

## Examples

The pictures use sample names. The panel picture is a drawing of the layout (`examples/panel.html`). The hive picture is a render of `scripts/hive.html` with sample data. It was opened without the watcher, so its top line says that the picture is fixed; with the watcher the page updates every 15 seconds.

<img src="examples/panel.png" alt="Drawing of the Agents panel: counts and cost, view switch, limit lines per tool, and one band per workspace with two-line session rows that end in model, context share and cost" width="420">

### How to read the panel

From top to bottom of the picture. "You do" says what the mark asks of you.

| Mark | Meaning | You do |
|---|---|---|
| `2 working` `4 idle` `$68` | Sessions that work now, sessions that wait, summed cost of the open sessions | Click a count to filter the list to those sessions |
| `Sessions` `By state` `Limits` | Row 1, what you look at: the sessions by workspace, the sessions by state, or the rate limits per tool and account. A control with no effect in a view is not shown there | Click one; a second click on `Limits` goes back to the sessions |
| `Here` chip | Row 2 of the session views, first chip: only the sessions of the open workspace. Off means every workspace | Click to turn on or off; the panel remembers it |
| `by account` `by tool` | Row 2 of `Limits`, at the left: the grouping of the limits, with a fainter fill than the `Limits` segment above it. The search field and the chips belong to the session list and do not show here | Click one |
| `time left` `reset time` | Row 2 of `Limits`, at the right: the end of each window line, the time left (`1d 12h`) or the reset time (`Wed 23:00`). The hover shows both | Click one |
| Chip colours | A filter chip has a colour only when its rows show that colour: orange asks you, purple finished, blue works, red context from 80%. `PR`, `push`, `1h+`, `ended` and `Here` are neutral, as their marks on the rows are. A chip with a count of 0 is not shown. The active chip is white on a tint; `views ↗` is blue because it leaves the panel | — |
| Account dot | An account name is neutral text with a small dot in the colour of that account: on its chip and on its header in `Limits`. Coloured text always means a state, a dot always means an account | Click an account chip to filter; click again for all |
| More chip rows | cmux does not wrap a row. When the filter and account chips are wider than a 300 pt sidebar (by an estimate of 6.7 pt a character), the next chip starts a new row | — |
| `ended` chip | Row 2 of the session views, with the filter chips, with the number of ended sessions. Also shows sessions that ended. The ended runs of a tab that hosts a live session share one row, `3 earlier runs in this tab`, with no marks, no cost and no focus: those belong to the live session | Click to turn on or off |
| `views ↗` | Opens the views page: the hive graph, and six more pictures of the same data | Click |
| `you 2` chip | 2 sessions whose next step is yours | Click to see only those |
| `train` line | One line of project state from a watcher of your own (optional). Hidden while it only reports merges | Read |
| `claude 36% ▬ personal · week · resets Wed 23:00` | The fullest limit window of that tool over all your accounts: share used, account, window, reset time. Red from 80% | Slow down or change account before 100% |
| Tinted band `shop-api  4 $55  +` | A workspace: name, session count, summed cost. A purple `●1` is 1 tab with unread output | Click to fold. `+` opens a new terminal tab there; right-click for the start menu |
| Flat line `docs-site` | A workspace with no agent session | Click to go to it |
| Green dot | The session is idle: it ended its turn, and the next step is not yours | Nothing |
| Blue dot | The session works now | Nothing |
| Orange dot, orange row tint | The session asks you something (a permission, a question) | Answer it first |
| Orange dot, no tint | The session ended its turn and the next step is yours; its card is in `NEEDS YOU` | Do the step, or answer in the tab |
| `▾ 2 workers · 1 working · 1 done` under a row | The session leads two workers, listed below it (see [Leads and workers](#leads-and-workers)). `1 needs you` in orange: one of them waits for you in `NEEDS YOU` | Click to fold or open the list |
| `← lead-1` on a row, `for lead-1` on a card | The session is a worker of `lead-1` and does not stand under it here | Nothing |
| `1 report` under a lead, `report` on a worker | The worker's report is not sent yet. After a try the worker's pill reads `sent`, `unsafe` (hidden characters, a closing tag or over 32 KB; copied, never sent), `no lead` (the lead does not run in its tab now; copied) or `unconfirmed` (cmux took no message) | Right-click the worker → `Send report to lead-1` |
| Purple dot, purple row tint | The session finished and you did not look at it yet | Open the tab |
| `[api-3f]` | The short name of the session; other sessions send messages to this name | Use it to name the session |
| Text after the name | The title of the tab, else the title of the session | — |
| `▸12` | The session started 12 subagents. `▸2/7` in blue: 2 of 7 run now | Click to list them |
| `2m` | Time since the last activity. Orange when the session waits for you | — |
| Row with a fill and an outline | The session of the tab that has the focus | — |
| `run` `decide` `review` `do` in orange | The last reply ended with a `Next:` line that names you; the text after the tag is the step | Do that step |
| `▸ 3 older than a day` | 3 sessions have waited for you for more than a day; they stay in their workspaces, under their lead, in `PINNED` or in `OUTSIDE CMUX` | Click to see them as cards |
| `4 · 1 above` on a band | The workspace has 4 sessions, and 1 of them stands in `NEEDS YOU` or `PINNED` | — |
| `↑ lead-1 · needs you` under a band | This session of the workspace stands at the top: in `NEEDS YOU`, in `PINNED` (`pinned`) or under a lead that stands there (`with its lead`) | Click to open its tab |
| `done` green, `not done` or `blocked` yellow | The word that the last reply starts with | Read the reply before you trust it |
| `⟳11` pill | The session compacted its context 11 times. Shows from 10 | Think about a fresh session |
| `83%` red pill | The context window is 80% full or more | Compact, or start a new session |
| `work` pill in a colour | The account the session runs on (only for an extra account) | — |
| `≠ work` orange pill | The folder rules name another account for this folder | Restart the session on that account |
| `↑2` pill | 2 local commits are not pushed | Push when ready |
| `dup` pill | Two live sessions work in one folder on one branch | Stop one of them |
| `❄190K` pill | The prompt cache is cold: the next message re-reads about 190K tokens at full price | Expect a slow, costly first reply |
| `+1` pill | 1 more mark does not fit on the row | Hover to read it; the details list all |
| `next` then text | The next step, from the `Next:` line of the last reply | Read; act when it names you |
| Grey text with no label | Your last request to a session that works | — |
| Orange text | Why the session waits, or `quiet 20m+`: no output for 20 minutes | Open the tab and check |
| `Opus` `Fable` `Sonnet` (lavender) | The model. A tool that reports no model shows its name (`codex`) | — |
| `42%` (slate blue) | Share of the context window in use. Yellow from 50%; from 80% it becomes the red pill. A Codex row shows it too, when only one Codex tab uses that Codex folder | — |
| Token count | Tokens in the context at the last call (`420K`, `1.2M` from 1 million). Not on the row: it is in the `tokens` detail line, so the next step has the width | Click `›` on the row |
| `$31.20` (sand) | Cost estimate of the session so far | — |

A row shows at most 2 pills. Their order of priority is: `≠`, a PR that needs you, `83%`, `done`, `↑2`, `dup`, `⟳`, `❄`, account. On a card of `NEEDS YOU` the workspace comes first.

### The start menu

Right-click a workspace header. The menu has these parts, from top to bottom:

1. `New Terminal`: a plain terminal tab.
2. One item per tool found on this Mac, named `New Claude`, `New Codex` and so on. A tool with 2 or more accounts is a submenu: the tool's normal folder first, marked `★ default`, then the other accounts. A tool with one account is one item. With start profiles (below), each account is a submenu too: `normal`, then the profile names.
3. `Add Account`, a submenu with one item per tool that has accounts (`Claude…`). It opens a tab that asks for a name and runs `agents-account-add.sh`.
4. `Open Config`, a submenu that opens a config file in your editor, in a new tab of the workspace (see "Open config" below). It is also in the right-click menu of a session row.
5. `Workspace Colour`, a submenu with `No Colour` and the 16 named colours of cmux. It sets the cmux workspace colour, so the band in this panel, the hive page and the cmux sidebar change together.

<img src="examples/start-menu.png" alt="Drawing of the start menu on a workspace header: Terminal, the tools by name, the Claude submenu open with personal (star default) and work, two extra tools, and Add account" width="420">

A drawing with sample names. The menu is a system menu: it cannot draw a logo or a text colour. The items are plain names with no colour mark, because a colour per tool is used nowhere else in the panel.

Claude Code, Codex, OpenCode and Grok start through `agent-run.sh`, with the account you pick. Antigravity (`agy`) and the extra tools below have one account and start by their own command.

#### Launch workers from a packet

A lead session writes its worker prompts once, in a packet: `/private/tmp/claude/session-prompts-<name>.md` with a `## COMMON` block and one `## Session <n>: <title>` block per worker (the format that `lane-start.sh` reads). The watcher lists each packet changed in the last 24 hours. The `READY TO LAUNCH` cards are hidden: the panel shows none, so the `Open Packet` and `Launch` items below are not on screen. Start a worker with `agent-run.sh <tool> --packet <file> <n> <hash>` instead.

- `Open Packet` opens a tab that shows the file in `less`, read-only (`LESSSECURE=1`: no editor, no shell command from it). `LESS=` drops the options of your login shell, and `-U` shows control characters, so a colour code or a carriage return cannot hide text. The panel keeps the hashes of the packet's blocks at that moment, in memory only: a later `Launch` sends the hash of what you read, so a packet changed after you opened it is refused until you open it again.
- `Launch` has the tools and accounts of the start menu, for Claude Code, Codex and Antigravity only. The new tab runs `agent-run.sh <tool> --packet <file> <n> <hash>`, in the workspace of the lead (else the selected one). `<hash>` is the hash of the prompt when you opened the packet, else when the watcher listed the card: if the file changed since then, `agent-run.sh` refuses, and the card gets the new hash on the next pass.
- `agent-run.sh` builds the prompt itself, as `lane-start.sh` does: the COMMON block, a blank line, then block `<n>`. It passes the prompt as one argument: `claude "<prompt>"`, `codex "<prompt>"`, `agy -i "<prompt>"`, `grok "<prompt>"`, `opencode --standalone --prompt "<prompt>"`.
- A start by hand can add `--model <model>`, then `--effort <effort>` (`low`, `medium`, `high`, `xhigh` or `max`), after `<hash>`. A model has 1 to 64 characters from `A-Z`, `a-z`, `0-9` and `._:/[]-`, and starts with a letter or a digit. OpenCode takes no effort. It has no model flag for this start, so `agent-run.sh` puts the model in `OPENCODE_CONFIG_CONTENT`; when that variable is already set, the start with a model is refused. An installed copy from before this change refuses the two options.
- `from <lead>` names the live Claude Code session whose Write or Edit call wrote the packet, or the Antigravity session whose `write_file` or `edit_file` call did. A packet written by a script or a shell command reads `from unknown`, and so does one that changed more than 60 seconds after its lead's last write. A packet from AACC is the exception (see "Workers from AACC").
- A launch is recorded in `~/.cache/cmux-agents/launches`, so the card says `launched` and opens its tab on a click.

#### Workers from AACC

AACC is a separate board that starts workers in cmux tabs. Without it, nothing here changes.

- A worker that waits for your `Start` on the board is a card in `NEEDS YOU`: its title and tool, then `start`, how long it waits and its project. The panel starts no worker. A click on the card opens a tab that runs `aacc open`, which opens the board. When AACC does not run, that command starts it, and AACC then starts the workers that you let their lead start by itself. Such a worker gets no card.
- A started worker stands under its lead, as a worker of a packet does. AACC writes the packet, so the lead comes from its board: the session in the tab where the lead's `aacc wait` command ran, or the first one in the tab where the board launched the lead. A lead that never ran that command and was not launched by the board is not known, and the worker keeps a row of its own. The card of a worker that waits for your `Start` names the lead too, when it is known, and the lead's line counts it in `1 needs you`.
- The watcher runs after an agent event or when a tab closes, and at the latest every 5 minutes, so a card can come or go that late.

#### Leads and workers

The watcher links a worker to its lead when the worker was started from a packet, by `agent-run.sh --packet` or by [AACC](#workers-from-aacc). A session that you started by hand and gave a prompt by copy and paste has no link. The link goes by tab, so the lead can have any name.

```text
● [shop plan] Split the work          12m
  ▾ 3 workers · 1 working · 1 done   1 needs you · 1 report
  ├ ● codex   Build the API        working    8m
  └ ● claude  Write the tests         done  report
```

- Each session has one place. A worker stands under its lead, also when it runs in another workspace; the band of its own workspace then says `3 · 1 with lead`, and `3 · 2 elsewhere` when another session of it is in `NEEDS YOU` or `PINNED`.
- A worker that waits for you is a card in `NEEDS YOU`, with `for <lead>` on it. The line of the lead counts it, and also a worker that waits for your `Start` in AACC, as `1 needs you`.
- A lead that is itself in `NEEDS YOU` or `PINNED` takes its workers with it. `1 report` counts a report only while it can still be sent: not after it was sent, and not one that was refused for good and copied.
- The list is open while a worker works, has waited for you for more than a day, says `not done` or `blocked`, ended and you did not look yet, or has a report to send. It folds by itself after that. A click on the line folds or opens it; this choice is not saved. During a search or a filter it stays open.
- A click on a worker goes to its tab. Its right-click menu and its details are those of any row.
- The state is one word: `working` in blue, `done` in green, `not done` or `blocked` in yellow (the first word of its last reply), `finished` in purple when it ended unseen, else `idle`. `ended`: its session is closed.
- A worker keeps a row of its own, with `← <lead>`, when its lead is not in the list (a filter, a search, a folded group of another workspace), when you pinned it, and in `By state`. A worker of a worker keeps its own row too: the list has one level.
- The link stays while the lead's session runs and the worker's tab is open. A new session in either tab (also after `/clear`) is not the lead or the worker.

#### Report back

A worker's last reply that starts with `Done`, `Not done` or `Blocked` (after `**` or similar marks) and has a `Next:` line is a report: its lead's line says `1 report`, its own line says `report`, and its right-click menu gets `Send report to <lead>`.

- The item opens a tab, not focused, that runs only `report-send.sh` with four ids: the worker's tab and session, the lead's tab and session. The tab closes itself when the script ends.
- `report-send.sh` reads the report from the worker's transcript at that moment (`label-tabs.py --report`) and wraps it as `<worker_report from="<worker>">`, with one line that says to treat it as data.
- It sends the report to the lead's tab with `cmux agent message`, in the worker's name, so a reply of the lead goes to the worker. cmux marks it as a message from another agent, not from you. It does not touch the lead's prompt or an open dialog, so a busy lead gets it too.
- **You do not read the report before the lead gets it.** To read it first, open the worker's tab before you click.
- cmux keeps the message, and the hooks of the lead's session pick it up: during its work, at its next prompt, or by waking an idle Claude Code session. `sent` means that cmux took the message, not that the lead has read it. `cmux agent inbox --surface <lead's tab>` shows that.
- A lead whose session does not run in its tab any more gets nothing, and neither does one whose cmux messages are off (`cmux agent messages status`): the report goes to the clipboard instead. The worker's pill then says `no lead` or `unconfirmed`.
- A report is never sent when it holds what you cannot see in the worker's tab: a control character other than tab and line end, a format character (bidi marks), a combining mark (except the emoji selector U+FE0F; accents are first joined with NFC), a private-use or unassigned code point, a line or paragraph separator, or a space other than the plain one. A closing `</worker_report>` tag in any letter case or width form, or a report over 32 KB with its wrapper (the limit of a cmux message), is not sent either. It is copied, and the pill says `unsafe`; the details line gives the reason. Visible text, such as `—`, `→`, emoji or Cyrillic, is sent.
- After `sent`, the item is gone for that reply. A newer report brings it back.
- The item shows only when the lead has a session name that is on exactly one tab, and that session has a session id. A Codex lead has no such name, so its workers get no item and no `report` mark. An Antigravity lead has no Claude Code record, so its report is always copied.
- Only Claude Code workers get reports; a Codex or Antigravity worker shows its lead only.

#### Start profiles

A start profile is a named set of extra arguments, for example a sandbox settings file. It works with every account of the tool. Write one line per profile in `~/.config/cmux/agents-profiles` (copy [examples/agents-profiles.example](examples/agents-profiles.example)):

```
profile <tool> <name> <arguments...>
```

Examples, with flags from each tool's `--help`:

| Tool | Line | Effect |
|------|------|--------|
| Claude Code | `profile claude sandbox --settings ~/.claude/worker-sandbox.json` | Adds a settings file to your own settings |
| Claude Code | `profile claude plan --permission-mode plan` | Starts in plan mode |
| Codex | `profile codex sandbox --sandbox workspace-write` | Sets the sandbox policy (`read-only`, `workspace-write`, `danger-full-access`) |
| OpenCode | `profile opencode plan --agent plan` | Starts with another agent of your OpenCode config. OpenCode has no sandbox flag |
| Grok | `profile grok sandbox --sandbox workspace` | Sets the sandbox profile (`workspace` is built in; your own go in `~/.grok/sandbox.toml`). Grok refuses to start with a profile it does not know |
| Grok | `profile grok plan --permission-mode plan` | Sets the permission mode |

Rules:

- `tool` is `claude`, `codex`, `opencode` or `grok`. Antigravity and the extra tools have no profiles.
- `name` holds `a-z`, `0-9` and `-`, at most 16 characters. `normal` is taken: it means no profile. At most 8 names per tool reach the menu, and the first line for a tool and name wins.
- The arguments go to the tool before your own, as separate words. No shell reads them, so quotes, `$VAR` and `*` stay literal. A word that starts with `~/` means your home folder.
- A packet start with `--model` or `--effort` is refused when the profile line already sets the same one.
- The panel sends only the name, as `AGENT_PROFILE=<name>`. `agent-run.sh` reads the arguments from your file. In a terminal, `AGENT_PROFILE=sandbox agent-run.sh claude` does the same.
- A session that runs with a profile shows a shield before its name in the panel: `⛨ [api-3f]`. The shield has the colour of the name: a hue of its own would read as a state. The detail lines (`Show Details`) name the profile. The watcher reads the name from `AGENT_PROFILE` in the tool's environment, so a tool that you start with the same flags by hand gets no mark.
- In a cmux tab, Claude Code starts through cmux's wrapper, which adds its own `--settings` for the session hooks. The wrapper merges your `--settings` file with its hooks (it uses `node` for that), so the panel still sees the session.

#### More terminal agents

The watcher knows 11 more terminal agents. Each is listed only when two things are true: its data folder exists, and your login shell finds its command. A folder alone is not enough, because an editor of the same vendor can leave one.

| Tool | Command | Data folder |
|------|---------|-------------|
| Gemini CLI | `gemini` | `~/.gemini` |
| Qwen Code | `qwen` | `~/.qwen` |
| Kimi Code | `kimi` | `~/.kimi-code` |
| Auggie | `auggie` | `~/.augment` |
| Cline | `cline` | `~/.cline` |
| Droid | `droid` | `~/.factory` |
| Kiro CLI | `kiro-cli` | `~/.kiro` |
| Crush | `crush` | `~/.local/share/crush` |
| Goose | `goose` | `~/.config/goose` |
| Copilot CLI | `copilot` | `~/.copilot` |
| Cursor Agent | `cursor-agent` | `~/.cursor` |

These items get one account and start by their command word. They have no `Add Account` item and no `Limits` line.

To add a tool of your own, write one line in `~/.config/cmux/agents-tools`:

```
tool <id> <command> <folder> <Label words>
```

| Part | Rule |
|------|------|
| `id` | `a-z`, `0-9` and `-`, at most 12 characters, a letter first. The ids of the five main tools (`claude`, `codex`, `opencode`, `grok`, `agy`) are refused. An id of an extra tool in the table above replaces that entry |
| `command` | One word of `a-z`, `0-9` and `-`, at most 24 characters. The login shell runs it by name through your `PATH`: no path, no arguments |
| `folder` | Starts with `~/` or `/` and must be inside your home folder. The tool counts as present when the folder exists and the command is found |
| `Label words` | The name in the menu: letters, digits, spaces, `.` and `-`, at most 20 characters |

A line that breaks a rule is skipped. The watcher names it by its number only (on standard error); it does not print the text. Lines that start with `#` and empty lines are ignored. The file is read up to 20000 characters. At most 20 extra tools reach the menu. An example with an invented tool:

```
tool mytool mytool ~/.mytool My Tool
```

![Render of the hive page: workspaces, their sessions, and subagents, with a blue box on the open tab and the account name in its colour](examples/hive.png)

#### Open config

`Open Config` lists the config files that exist on this Mac, by tool, then the files of the project of that workspace. An item reads `Claude · settings.json`, `Claude · work · settings.json` (an extra account) or `Project · .mcp.json`. A file that does not exist has no item, and a menu with no file is not shown. Click an item: a new tab opens and runs your editor on that file. The editor is `$EDITOR` of your login shell, else `vi`; `$EDITOR` may hold arguments (`code -w`). The panel never shows the content of a file, because these files can hold secrets.

| Level | Tool | Files |
|---|---|---|
| User | Claude Code | `settings.json`, `CLAUDE.md` in `~/.claude` and in the folder of each account of your accounts file |
| User | Codex | `config.toml`, `AGENTS.md` in `~/.codex` and in each account folder |
| User | Grok Build | `config.toml` in `~/.grok` and in each account folder |
| User | OpenCode | `opencode.json`, `opencode.jsonc` in `~/.config/opencode` (its account variable moves the data folder, not this one) |
| User | Gemini CLI | `settings.json`, `GEMINI.md` in `~/.gemini` |
| Project | any | `CLAUDE.md`, `.claude/settings.json`, `.claude/settings.local.json`, `.mcp.json`, `AGENTS.md`, `.codex/config.toml` in the folder of the workspace |

Limits: a folder whose path holds a space or another character outside `a-z`, `A-Z`, `0-9`, `.`, `_`, `-` gets no item, and nothing outside your home folder is offered. A file name with `auth`, `credentials`, `.key`, `.pem` or `.claude.json` is never offered. Antigravity, Cursor and the extra tools of the start menu have no item: their config file names were not checked against their docs, and a config folder can hold login data. A tool whose config file name was not checked is left out.

### The views page

`views ↗` opens one page with ten views. The page opens on the view that you used last. A click on a session, in any view, goes to its tab.

| View | The picture | The question it answers | Data |
|------|-------------|-------------------------|------|
| Hive | A tree: workspace → session → subagent. A session carries its context tokens beside the share. A Codex session gets its context share from its newest Codex session file | What runs where? | Live |
| Timeline | One lane per session; a block per state: blue works, orange waited for you, pale green idle. Ranges: auto (fits the history that exists), 1h, 6h, 24h, 7d. On top, `Agents at work`: how many sessions worked at one time (blue steps) and how many waited for you (orange). On a lane: `◇` = context compacted, `○` = prompt cache went cold, a thin grey bar under the blocks = one subagent run. On an open lane the `◇` and `○` marks sit on a rail under the blocks; marks of one kind that lie close together merge into one mark with `×N`. A red dashed line = a limit reached 80% | How long did each agent work, and how long did it wait for me? How many work at once? | History |
| Cost | One bar per workspace, one part per session, the largest first; the length is the cost, the tint is the model, a paler part is a session closed today. The three largest sessions of a workspace keep their own part; a grey part at the end holds the rest. Workspaces that share a name share one bar. A tile gives the rise since 00:00; it holds open sessions and those closed today, each with its whole cost. Below, a ranked list of sessions, then `Cost per hour` (last 12 hours, by model) and `Merged PRs` | Where does the money go, and how fast? | Live and history |
| Flow | Bands from workspace to model (and from account, when you use more than one); the width of a band is the cost. An account has the colour that it has in the panel. The columns fill the height of the window. It counts the open sessions and the ones closed today | Which workspace spends on which model? | Live and history |
| Limits | One card per limit window: the share in big figures, a verdict (`about 81% at the reset` or `100% Sat 19:57`), the readings, then a dashed line to the reset. A card draws only values that the watcher read, so its chart starts at the first reading. A quiet grey dashed 80% line turns red on a card whose readings or forecast cross it. A red card reaches 100% before the reset | Will I hit a limit before it resets? | History |
| Queue | One bar per waiting session; the longest wait is first. Orange asks you; a grey bar is a session that is done and waits for your next prompt. The bar and the time of a question take a colour by wait: grey under 1 minute, orange up to 5 minutes, red over 5 minutes. Below, `How fast you answer`: the waits of the last 7 days that ended with your answer, counted by length, with the median as a figure | Who waits for me longest? How long do I keep agents waiting? | Live and history |
| Context | One gauge per session, fullest first, with the number of compactions (`⟳`). A gauge at 80% or more also says `! nearly full`. `–` = not known: after a compaction or a resume Claude Code gives no figure until the next reply. The line under a gauge is the share over the last 6 hours, with its range (`6h: 40–72%`): it falls at a compaction; the dotted line is 80% | Which session must I compact or restart? | Live and history |
| Inside | One card per Claude Code session (a Codex session gets a card with its tool calls only): tool calls by tool (MCP servers and skills in a second grey), an estimate of what fills the context by kind (a kind that holds 70% or more is bold), failed tool calls (in red, with `!` when they are 3% or more of the calls) and API errors, hook runs with the hook errors and their total time, the edited files, files that another session also edited (yellow), silent subagents. Sessions with 5 failures in a row come first | What does each agent do inside, and is one stuck? | Live |
| Rhythm | A grid of hours × the last 7 days, then a calendar of days (a week per row, up to 5 weeks); one blue ramp for hours and days, darker = more agent work. Only the busiest fifth of hour cells and the current hour show a figure, the rest on hover. A past day with no history is hatched; then `Time to merge` | When do my agents work? | History |
| Setup | The first card is the user folder of Claude Code (`~/.claude`), which every session loads; then one card per workspace: the instruction files with their sizes, and counts of skills, agents, commands, rules, hooks and MCP servers. A file that imports others with `@path` lines shows the size of the imports too ("234 B + 9.1 KB imports"). A file over 40 KB with its imports is yellow. A workspace card also shows the project memory of Claude Code: the index file `memory/MEMORY.md` with its size, and the number of memory files. A second card shows the Codex folder. A tile counts the different skills that the open sessions called, beside the number of skills in the user folder. It shows what the folder holds, not what was loaded | What does this workspace give its agents? | Live |

![Timeline view: a strip with the number of agents at work, then one lane per session with blue, orange and pale green blocks, marks for compactions, and the worked and waited times at the right](examples/view-timeline.png)

![Limits view: one chart per limit window with the readings and a dashed forecast line](examples/view-limits.png)

![Cost view: one column per workspace, one box per session, coloured by model, then a ranked list and bars of cost per hour](examples/view-cost.png)

![Flow view: bands of cost from account to workspace to model](examples/view-flow.png)

![Context view: one gauge per session, each with a line of the share over the last 6 hours](examples/view-context.png)

![Queue view: one bar per waiting session, then bars of how fast you answer](examples/view-queue.png)

![Rhythm view: a grid of hours for the last 7 days, then a calendar of days with the agent work per day](examples/view-rhythm.png)

![Inside view: one card per session with its tool calls, an estimate of the context by kind, errors and edited files](examples/view-inside.png)

![Setup view: a card for the user folder, then one card per workspace, with instruction file sizes and counts](examples/view-setup.png)

The pictures are renders of `scripts/hive.html` with sample data.

- Each view starts with its main figures in big type, for example the time the agents worked and the time sessions waited for you.
- The caption of a view is one line. `?` at its right opens the whole caption. A view with history also shows `history up to` and a time at the right.
- The view switch stays at the top while you scroll. Each key under a view shows a sample of what it explains.
- A box that goes to a tab takes the keys `Enter` and `Space`, and shows a blue ring on focus.
- "History" views fill while the watcher runs. On the first day they hold little.
- The history covers Claude Code sessions. Other tools publish no session state.
- A gap in a lane is a time when the watcher did not run (the Mac slept, or the watcher was stopped).
- The forecast is a straight line from the last readings. It knows nothing about your plans.
- From the panel: right-click a row → `Show in Views` → `Timeline`; right-click a limit line → `Show the limit forecast`; right-click a cost line → `Show the cost map`; right-click a row → `Show in Views` → `Hive` (the session is the open box), `Inside` or `Setup`. `Cost`, `Queue` and `Context` have no item: they do not mark one session.

### The Limits view in the panel

The `Limits` view of the panel (next to `Sessions`) shows one line per window: the name (`5h`, `week`), a bar across the free width (20 steps of 5%; green, orange from 50%, red from 80%), the percent and the time to the reset. Two pairs change it, and neither choice is saved (a reload brings back the default): `by account` (default) / `by tool` sets the grouping, and `time left` (default, `1d 12h`) / `reset time` (`Wed 23:00`) sets the end of the line. The hover shows both times and the age of the figure.

**Per account** (`by account`). Each account is a group.

- The account name is a small muted header, with the cost of that account at its right end. The account of the tool's normal folder (the `default` line) comes first, the other accounts follow by name.
- Under it, each tool with its windows. The tool name shows once; the 5-hour and the week window are separate lines.
- An account with no window and no cost has no group.
- One muted `no data` block at the end names every account and tool with no limit data: `team-a: Claude, Codex · OpenCode, Grok`.
- With one account and no accounts file there is no header.

<img src="examples/limits.png" alt="Drawing of the Limits view grouped per account: personal, team-a, work and other, each with its tools, bars, windows, no-data tools and cost" width="420">

**Per tool** (`by tool`). Each tool is a group.

- The tool name is the header. Under it, each account once with its windows.
- The cost lines, one per account, follow in a group `cost`.
- One muted `no data` block at the end names, per tool, the accounts with no limit data: `Claude: team-a · Codex: team-a · OpenCode, Grok`.

<img src="examples/limits-tools.png" alt="Drawing of the Limits view grouped per tool: Claude with personal, team-a and work, Codex, other, and a cost group with one line per account" width="420">

Both are drawings with sample names of the earlier layout (the bar, window and `no data` lines have changed since), made from `examples/limits.html` and `examples/limits-tools.html`.

In both groupings:

- **Room left.** A tool with two accounts or more that report a week window gets one muted line at the top: one dot per account (red from 80%, green under it), then `3 of 4 under 80% this week`. The text turns orange when no account is under 80%.
- **Countdown.** A window with a known reset time shows the time left at the end of its line: `2d 5h`. A watcher that sends no reset epoch gets the clock time there instead (`Wed 23:00`).
- **Old reading.** A tool reports its limit only with a reply, so an account with no recent reply keeps an old figure. A reading older than 15 minutes shows its age instead of the time left: `2h old`. The hover keeps the reset time. A new reply in any session of that account brings the line up to date.
- **Highest reading wins.** Within one week window the share only rises, so the watcher keeps the highest Claude reading per account, also after its session closes. A lower figure from another session does not replace it. The watcher keeps it in `~/.cache/cmux-agents/limit-readings` (numbers and account names only, mode 600).
- **On hold.** Right-click a window line → `Put Claude work on hold`. The account leaves the view, the room-left count and the limit line of the strip, and an `on hold` group at the end lists it; right-click it → `Resume Claude work`. The list is kept in the description of the workspace that carries the limits (`@hold: claude/work`), so it survives a reload. Hold only hides; it changes no account and no login.

A tab title, as `label-tabs.py` writes it:

| Tab title | Meaning |
|-----------|---------|
| `[api-3f] Checkout retries` | Session `api-3f` |
| `[api-7a !] Rate limit tests` | The session waits for you |
| `[api-b2 ?] Schema migration` | The session is busy, and its transcript was quiet for 20 minutes |

A workspace description, as `label-tabs.py` writes it:

```text
shop-api | @week: 36% | api-3f: Fable 5.2 high · ctx 42% · $12.34 · sub 2/7: Explore payment client; Review retry diff | api-7a: Sonnet 5.5 medium · ctx 31% · $3.10 · waits permission prompt
```

The field `sub 2/7: Explore payment client; Review retry diff` means: the session started 7 subagents, 2 run now, and these are the names of the running ones.
The hive page shows the 2 by name and the other 5 as one box, `5 finished`.

## Before you install

You need:

- macOS with cmux. The panel was written against cmux 0.65.2. Custom sidebars must be available in your build: `cmux sidebar --help` must work.
- `jq`, and Python 3.11+ (`tomllib`); the watcher also tries `/opt/homebrew/bin` and `/usr/local/bin`.
- Claude Code, only if you want session names on tabs and the status line parts.

## Install

1. Clone the repository.

   ```sh
   git clone https://github.com/vasilyu1983/cmux-agents-sidebar.git
   cd cmux-agents-sidebar
   ```

2. Run the installer in Terminal.

   ```sh
   bash install.sh
   ```

   If you have your own Claude Code status line and want to keep it, run this instead:

   ```sh
   bash install.sh --no-statusline
   ```

3. Open a tab in cmux and start the watcher. It runs in the background, so you can close the tab afterwards. Run it again to restart it, with `--start` to start it only when it does not run, or with `--stop` to stop it. When it stops, the panel header shows `watcher off`.

   ```sh
   ~/.config/cmux/scripts/agents-watch.sh
   ```

The panel shows in the right sidebar. Claude Code sessions that start after the install show the status line.

### What the installer changes

| File | Action |
|------|--------|
| `~/.config/cmux/sidebars/agents.js` | The panel |
| `~/.config/cmux/scripts/label-tabs.py` | Puts session names on tabs and passes session data to the panel |
| `~/.config/cmux/scripts/agents-watch.sh` | Opens the panel and starts the background loop that runs `label-tabs.py` every 15 seconds (process id and error lines in `~/.cache/cmux-agents/watch.pid` and `watch.log`) |
| `~/.config/cmux/scripts/hive.html` | The graph page |
| `~/.config/cmux/scripts/next-waiting.sh` | Goes to the session that has waited the longest |
| `~/.config/cmux/scripts/agent-run.sh` | The launcher for several accounts. It does nothing until you use it |
| `~/.config/cmux/scripts/report-send.sh` | Sends or copies a worker's report when you click `Send report to <lead>` |
| `~/.config/cmux/scripts/agents-account-add.sh` | Makes the folder and the links of one extra account, when you run it |
| `~/.config/cmux/scripts/agents-shell.sh` | The short commands. They load only after you add the `source` line to your shell file |
| `~/.claude/statusline-command.sh` | The status line script (skipped with `--no-statusline`) |
| `~/.claude/settings.json` | Gets one key, `statusLine`, only when the file has none (skipped with `--no-statusline`) |
| `~/.config/cmux/scripts/agy-statusline.sh` | The Antigravity CLI status line script, only when `~/.gemini/antigravity-cli` exists (skipped with `--no-statusline`). It saves the share used and the reset time of each quota window, nothing else |
| `~/.gemini/antigravity-cli/settings.json` | Gets one key, `statusLine`, with `stack_with_default` so the usual Antigravity status line stays, only when the file has none (skipped with `--no-statusline`) |

If a target file exists and differs, the installer first copies it to `<name>.<date>.bak`.
The installer does not change `cmux.json`, your shell files or the accounts file.

Files that appear later, while the kit runs:

| File | Written by | Content |
|------|------------|---------|
| `~/.cache/cmux-agents/<session id>` | The status line | Model, context, cost and limit figures of one session |
| `~/.cache/cmux-agents/<session id>.seen` | `label-tabs.py` | How far the transcript was read, the compaction count, the last `Next:` line and its `cmd` span, the state word of the last reply (`done`, `not done`, `blocked`), the start of the last request, the session title and the record id of a last reply that is a report |
| `~/.cache/cmux-agents/<session id>.inside` | `label-tabs.py` | Counts from the transcript: tool calls per tool, errors, characters per part of the context, and the paths of edited files (mode 600) |
| `~/.cache/cmux-agents/limit-warned` | `label-tabs.py` | The limit windows that already got a warning, so each one warns once |
| `~/.config/cmux/scripts/hive-data.js` | `label-tabs.py` | The data of the hive page; it holds your session titles (mode 600) |
| `~/.config/cmux/scripts/history-data.js` | `label-tabs.py` | The history for the Timeline, Cost, Limits, Queue, Context and Rhythm views: at most 30 days (mode 600) |
| `~/.config/cmux/agents-accounts` | You, or `agents-account-add.sh` | The account list and the folder rules |
| `~/.config/cmux/agents-tools` | You | Start-menu tools of your own, one `tool` line each (see "The start menu") |
| `~/.config/cmux/agents-profiles` | You | Start profiles, one `profile` line each (see "Start profiles") |
| `~/.cache/cmux-agents/tools-on-path` | `label-tabs.py` | Which tool commands your login shell found; asked at most once in 10 minutes (mode 600) |
| `~/.cache/cmux-agents/launches` | `agent-run.sh` | One line per packet launch: tab id, packet path, block number, time (mode 600) |
| `~/.cache/cmux-agents/reports` | `report-send.sh` | One line per `Send report` click: the worker's tab id, `sent`, `unsafe-hidden`, `unsafe-tag`, `unsafe-long`, `nolead` or `unconfirmed`, the reply's record id, time; no report text (mode 600) |

The `statusLine` key that it adds:

```json
{ "statusLine": { "type": "command", "command": "bash ~/.claude/statusline-command.sh" } }
```

| State of `~/.claude/settings.json` | What the installer does |
|------------------------------------|-------------------------|
| No file | Creates the file with this key only |
| File without `statusLine` | Keeps a `.bak` copy, adds the key, changes no other key |
| File with this status line | Changes nothing |
| File with another `statusLine` | Changes nothing and says so |
| File that `jq` cannot read | Changes nothing and says so |

### Install by hand

Copy `sidebars/agents.js` to `~/.config/cmux/sidebars/`, then run:

```sh
cmux sidebar validate agents
cmux right-sidebar set custom agents
```

The panel works without the other files. You then get the rows, the status, the search and the jump. You do not get session names on tabs, model, context, cost, or the hive page.

### Optional: a palette entry and a shortcut

Add this to the `actions` object in `~/.config/cmux/cmux.json`, then run `cmux config validate` and `cmux reload-config`. The `Agents` shortcut (Ctrl+Cmd+A) shows the panel and starts the watcher only when it does not run, for example after a restart of the Mac.

```json
"agents-panel": {
  "type": "command",
  "title": "Agents",
  "command": "~/.config/cmux/scripts/agents-watch.sh --start; exit",
  "target": "newTabInCurrentPane",
  "shortcut": "cmd+ctrl+a",
  "palette": true
},
"agents-next-waiting": {
  "type": "command",
  "title": "Next waiting agent",
  "command": "~/.config/cmux/scripts/next-waiting.sh",
  "target": "newTabInCurrentPane",
  "shortcut": "cmd+ctrl+n",
  "palette": true
}
```

## Fast commands

A right-click on a session row offers the tool's own commands.

| Tool | Compact | Usage or context | Menu action |
|------|---------|------------------|-------------|
| Claude Code | `/compact` | `/context` | Sends the command to the tab, only while the session is idle |
| Codex | `/compact` | `/status` | Copies the command |
| OpenCode | `/compact` | none | Copies the command |
| Grok Build | `/compact` | `/context` | Copies the command |
| Antigravity (`agy`) | none, it compacts by itself | `/context` | Copies the command |

Two cautions about the send action:

- It types into the tab and submits. If you left a draft in the input box of that session, the draft is submitted with the command.
- It runs only on an idle session. On a session that works or waits, the text could answer a prompt, so the item does nothing.

The other tools only copy, because their waiting state in cmux is not confirmed yet. To change a tool to sending, add `send: true` to its line in `COMMANDS` at the top of `agents.js`. To add a tool, add a line there.

## Several accounts

The full guide, with setup, maintenance and a fault table, is [ACCOUNTS.md](ACCOUNTS.md).

You can keep a personal account and a work account of the same tool logged in at once, and let the folder decide which one a session uses. Each account is a separate data folder of the tool; a launcher sets one variable before the tool starts.

| Tool | Variable that the launcher sets | Status |
|------|--------------------------------|--------|
| Claude Code | `CLAUDE_CONFIG_DIR` | Documented by Claude Code for work and personal accounts. On macOS the Keychain entry is per folder. |
| Codex | `CODEX_HOME` | Named in `codex --help`. |
| OpenCode | `XDG_DATA_HOME` | Its login file and sessions are in the data folder. The variable also reaches each command that OpenCode runs. |
| Grok Build | `GROK_HOME` | xAI documents it as the home for config, auth, sessions, skills, plugins and logs ([settings reference](https://docs.x.ai/build/settings/reference)). The author moved Grok's data folder with `GROK_HOME` in a test and did not test a second Grok login. `agents-account-add.sh grok <name>` links nothing: the new account starts with its own settings, and you log in by hand with the command that the script prints. |
| Antigravity (`agy`) | none found in its help | One account. The launcher refuses it, except a packet start (`--packet`), which runs `agy` with no folder variable; start it as before. |

The accounts file is `~/.config/cmux/agents-accounts`. Without it, everything works as before. [`examples/agents-accounts.example`](examples/agents-accounts.example) is a start:

```
account claude work ~/.claude-work
account codex work ~/.codex-work
rule ~/Projects/work work
default personal
```

- `account <tool> <name> <folder>`: the data folder of one account. The name has 1 to 16 characters from `a-z`, `0-9` and `-`. The folder must be under your home folder.
- `rule <folder prefix> <name>`: a session started in that folder, or below it, uses that account. The longest matching prefix wins.
- `default <name>`: the account when no rule matches.
- Keep your first account in the tool's normal folder: name it on the `default` line and give it no `account` line. Only the extra accounts get a folder, so no account has two histories. `agents-account-add.sh` refuses a folder for the default name.
- A name with no `account` line for a tool means the tool's normal folder (`~/.claude`, `~/.codex`). In the example, `personal` is the login that you have today.

Two scripts:

- `scripts/agents-account-add.sh <tool> <name>` makes the folder `~/.<tool>-<name>` and adds the `account` line. With `--dry-run` it only prints. At the end it prints the one login command; you run it and log in yourself.
- `scripts/agent-run.sh <tool> [arguments]` chooses the account and starts the tool with your arguments unchanged. `agent-run.sh --which <tool>` prints the name. `AGENT_ACCOUNT=<name>` overrides the rules for one start. `AGENT_PROFILE=<name>` adds the arguments of a start profile. An unknown name or a missing folder is an error, and the tool does not start.
- `scripts/agent-run.sh <claude|codex|agy|grok|opencode> --packet <file> <n> <hash> [--model <model>] [--effort <effort>]` starts a worker from block `<n>` of a packet (see "Launch workers from a packet"), with the account rules as above; Antigravity has none.

To use the launcher for every start, add one line to `~/.zshrc` (or `~/.bashrc`) yourself:

```zsh
source ~/.config/cmux/scripts/agents-shell.sh
```

It gives short commands:

| Command | What it does |
|---|---|
| `claude`, `codex`, `opencode`, `grok` | Start with the account that the folder rules choose |
| `cla work` | Claude Code with the account `work`, for this start only |
| `cdx work` | Codex with the account `work`, for this start only |
| `accounts` | Prints the account list and the account that the current folder gets |
| `accounts doctor` | Checks the folder and the links of every extra account, and adds missing links |

What an account folder shares: `agents-account-add.sh` links a fixed list of setup files from the tool's normal folder, when they exist there. It never replaces a real file in the account folder. Run it again for an existing account to add links that a newer version of the list holds.

| Tool | Linked | Separate for each account |
|---|---|---|
| Claude Code | `settings.json`, `CLAUDE.md`, `hooks`, `rules`, `skills`, `agents`, `commands`, `output-styles`, `plugins`, `statusline-command.sh`, `workflows`, `keybindings.json`, `teams` | The login, sessions and `/resume`, project memory, history, MCP servers added at user level and every MCP sign-in (a plugin's server too) |
| Codex | `config.toml`, `AGENTS.md`, `instructions.md`, `hooks.json`, `rules`, `skills`, `agents`, `plugins`, `keybindings.json` | The login, sessions, memories, history |
| OpenCode | nothing; its settings stay in `~/.config/opencode` | The login and the sessions |
| Grok Build | nothing; `GROK_HOME` holds the settings too, so the account starts with its own | Everything: settings, login, sessions, skills, plugins, logs |

A tool that saves a linked file by replacing it turns the link into a real file of that account. Run the script again to see the state of each link.

Where you see the account:

- The status line of a Claude Code session starts with the account name when the session runs on an extra account. A session on the default account shows no name.
- A panel row names the account in a pill (`work`), in the colour of the account. For Codex the watcher reads one variable, `CODEX_HOME`, from the process of that tab. A Grok row has no account pill: the watcher does not read `GROK_HOME`.
- A session on the default account has an `account` detail line that reads `personal (primary)`, with the name from your `default` line. Any other account is on the row or on its band.
- `Limits` names the default account on the lines of the normal folder of Claude Code and Codex. A Grok account that you added has its own group, with a `no data` line.
- The account name has one fixed colour on the row tag, on the hive page and in the status line. The status line takes the name from the folder (`~/.claude-work` gives `work`), so the colours match when the folder follows that pattern.
- `≠ work` on a row means that the folder rules name another account for that folder than the one the session runs on. Start the session again with the right account.
- `accounts doctor` checks the folder and the links of every extra account in one run.

Limits to know:

- If a link is missing, that account runs without the part. A missing `hooks` or `settings.json` link means your hooks and permission rules do not run there. Read the table that the script prints.
- `/resume` and `--resume` see only the sessions of the account in use. Under cmux, `claude --resume <id>` with an id that is stored in `~/.claude` moves that start to the normal folder, and so to that account.
- The folder does not separate every sign-in. `ANTHROPIC_AUTH_TOKEN` and `CLAUDE_CODE_OAUTH_TOKEN` in the environment rank above the login of any folder; so does `ANTHROPIC_API_KEY` outside cmux (the cmux wrapper removes it). Claude Code stores a Console sign-in without an API key outside the folder.
- The linked `settings.json` applies to every account. If it sets `apiKeyHelper`, a credential in `env`, `forceLoginMethod` or `forceLoginOrgUUID`, all accounts get that sign-in rule, and `forceLoginOrgUUID` can refuse the login of the second account. In that case give the account its own `settings.json` in place of the link.
- With an accounts file, the launcher removes an inherited `CLAUDE_CONFIG_DIR`, `CODEX_HOME` or `GROK_HOME` when the chosen account uses the normal folder. It leaves `XDG_DATA_HOME` alone.
- MCP servers and their sign-ins belong to one account folder. `claude mcp add --scope user` adds a server to the folder it runs in, and a sign-in to a server (PostHog, Stripe and the like) is stored for that folder only. A plugin's server shows in every account, because `plugins` is linked, but it says "needs authentication" until you sign in on that account too. Add and sign in once per account, with the folder set (`work` is the example account):

  ```
  CLAUDE_CONFIG_DIR=~/.claude-work claude mcp list
  ```

  ```
  CLAUDE_CONFIG_DIR=~/.claude-work claude mcp add posthog https://mcp.posthog.com/mcp --transport http --scope user
  ```

  ```
  CLAUDE_CONFIG_DIR=~/.claude-work claude mcp login posthog
  ```

  A session that was open before the sign-in does not see it: type `/mcp` there and reconnect, or start a new session. Do not copy sign-in files or Keychain items from one folder to another; each account gets its own grant.
- The plan terms of each tool are your responsibility. Separate accounts for separate work are one thing; several accounts to pass a usage limit can break the terms.
- The scripts read, copy and move no login token. They make folders and links, write one line of text, and set one variable.

## How it works

A cmux panel gets workspaces, tabs and agents from cmux. It cannot read a file, and cmux does not know the model or the cost of a session. So the data takes this path:

1. The status line script runs inside each Claude Code session. It writes one small file per session to `~/.cache/cmux-agents/<session id>`: model, context share, cost, lane branch, cold-cache tokens, the limit figures (5 hours and 7 days, with reset times), the name of the account folder and the context tokens of the last call, separated by tabs.
2. `label-tabs.py` reads the Claude Code session registry (`~/.claude/sessions/`) and those files. It renames each tab to `[session name] title`, with `!` for a waiting session and `?` for a busy session whose transcript was quiet for 20 minutes.
3. `label-tabs.py` writes the session data into the workspace description: `<folder> | @week: 36% | api-3f: Fable 5.2 high · ctx 42% · $12.34`.
   For each Claude Code session it also adds the subagents that Claude Code recorded on disk: `sub 2/7: Explore repo; Review diff` means 2 run now, 7 in all.
4. The panel reads the description and joins it with the rows.

Facts that follow from this design:

- The workspace description belongs to this tool. The text before the first ` | ` is kept; the rest is rewritten every 15 seconds.
- Only Claude Code sessions get a name, model, context and cost. Other tools show their status, title and tool tag. A Codex tab also gets its context share and the `Next:` line of its last finished turn, but only when no other live Codex tab uses its Codex folder: the newest session file of a folder cannot be tied to one tab. A turn still in progress, a last reply with no `Next:` line, or a newest file that belongs to a subagent gives no line.
- The cost is the Claude Code estimate at list price for one session. It is not your bill.
- The `?` mark is a hint. A long silent command also leaves the transcript quiet.
- The hive page gets its first data in the link, after `#`. After that it reads `hive-data.js`, a file that `label-tabs.py` writes next to the page every 15 seconds (mode 600; it holds your session titles). The page loads nothing from the network. Only Claude Code sessions update, and Codex tabs that have a context figure; other tools keep the state of the first picture. Without a fresh file the page says "Fixed picture".
- The panel saves your view (chip, sort, scope, ended rows, folds) in a description part, `@view: ...`, on a click. `label-tabs.py` keeps that part, so the view returns after a panel reload.
- For the next step and the compaction count, `label-tabs.py` reads the transcript of each live Claude Code session, only the part that is new since the last pass. It keeps the position, the count, the one `Next:` line, its `cmd` span and the state word that the last reply starts with in `~/.cache/cmux-agents/<session id>.seen` (mode 600). A new request of yours clears the line, the span and the word. The `cmd` span is the first backtick span of a `Next:` line that starts with `you` or `owner`, whole, for a Copy button, and only when it follows `run`, `paste`, `type` or `execute`: "you click the `start` card" and "you run the `sed` command" name no whole command; a span over 300 characters, one with `|`, `·`, outer spaces or a control character, or one that looks like a secret is not passed. Claude Code, Antigravity and Codex tabs get it.
- For the work marks it asks `git` in the start folder of each session: the branch, and the commits of `HEAD` that no remote branch holds. It never fetches, so the count is as fresh as your last fetch or push. `main`, `master`, `dev`, `develop` and `trunk` never count as a duplicate.
- `label-tabs.py` deletes files in `~/.cache/cmux-agents` that are older than 14 days.
- The account of a session comes from its data folder: the status line passes the folder name for Claude Code, and `label-tabs.py` reads the variable `CODEX_HOME` of a Codex tab. The accounts file maps the folder to a name. A Claude Code row gets its account after the first reply of the session.
- The limit warning is a `cmux notify` call from `label-tabs.py`: one per limit window at 80% or more. A window that drops below 80% can warn again.
- A limit line stays empty until the tool sent a figure. Claude Code sends none before the first reply of a session, and it can send a week figure without a 5-hour figure.
- The `Limits` view reads local files only: the Claude Code status line data, the `rate_limits` record in the newest Codex session file (`~/.codex/sessions`), and the Antigravity quota windows its status line saves (`~/.cache/cmux-agents/agy-quota`). No login token, no network. Each line shows the age of its figure, as old as the tool's last reply. An installed tool with no limit data (today OpenCode and Grok Build) is named on the muted `no data` line. The Claude Code and Antigravity lines need this repository's status lines. Antigravity has five windows: `5h` and `week` (Gemini), `cg5h` and `cgwk` (Claude and GPT), `argon` (Gemini Argon week). A window with all its quota left has no reset time.
- A click on a session in the hive page goes to its tab. A web page cannot call cmux, so the page puts the request in its tab title for 5 seconds (`go:<workspace id>:<tab id>:<time>`), and the panel, which gets tab titles from cmux, focuses that tab. The panel must be open. It accepts only ids of tabs that it knows and a request younger than 20 seconds, and a request can do nothing but change the focus.
- The hive page shows subagents under their session. It uses what cmux reports; when cmux reports none, it uses the Claude Code records: the running ones by name, the finished ones as a count. A subagent counts as running while its record is not finished and its transcript got a line in the last 15 minutes.

### Optional project strip

The top of the panel can show a few lines of project state, such as a merge queue. A watcher of your own supplies them:

- Set `AGENTS_STRIP_WORKSPACE` to a workspace ref (`workspace:3`) and `AGENTS_STRIP_TEXT` to one line of text for `label-tabs.py`. The text shows as the `train` line.
- A PR badge needs `prs.json` (`gh pr list --json number,headRefName`) and `status.txt` (merge tool state lines) in `$TMPDIR/agents-board/`. Optional `merged.json` (`gh pr list --state merged --json number,createdAt,mergedAt`) feeds `Merged PRs` and `Time to merge`.

Without a watcher the strip shows only the limit lines, one per tool.

## Privacy and safety

- Everything stays on your Mac. No script calls the network.
- `label-tabs.py` reads the environment of your own agent processes to find three values: `CMUX_SURFACE_ID`, `CODEX_HOME` and `AGENT_PROFILE` (the name of a start profile, `a-z`, `0-9` and `-` only). It keeps nothing else from it. In the command line of an `aacc wait` process it reads the 12-digit id of the lead's card, and keeps that id with the id of the session in `~/.cache/cmux-agents/starts.json`.
- `label-tabs.py` opens the AACC database (`~/.local/share/piano/piano.db`) read-only when it exists. It reads the cards, the project names and the start permission of each lead. For a worker that waits for your `Start`, the card id, the tool, the time, the project name (24 characters), the title (48 characters, letters, digits and plain marks only) and the tab id of its lead, when known, go into the workspace description (`@aacc:`). Reports, messages and prompts are not read. A click on such a card runs one fixed command, `aacc open`, with no text from the card.
- The only message that the kit sends is a local cmux notification for a limit warning.
- A start item of a workspace menu opens a tab with one fixed command: `agent-run.sh`, a tool from a fixed list of four (`claude`, `codex`, `opencode`, `grok`), an account name and, for a start profile, a profile name (`AGENT_PROFILE`), both only `a-z`, `0-9` and `-`. Antigravity runs the fixed word `agy`; an extra tool runs one checked word (`a-z`, `0-9`, `-`; no path, no argument) that the login shell finds by name. `Add account` opens a tab that asks for a name and passes it to `agents-account-add.sh`, which checks it. No other text reaches the shell. The launcher sets the tool's one folder variable and reads no login data.
- A `Launch` item of a packet card opens a tab with one fixed command: `agent-run.sh`, a tool from a fixed list of three (`claude`, `codex`, `agy`), `--packet`, the packet path and the block number, with the account and profile names as above. The panel and `agent-run.sh` both check the path against `^/private/tmp/claude/session-prompts-[A-Za-z0-9._-]+\.md$` and the number as digits. `agent-run.sh` also refuses a link, a file that is not yours, a block that the file does not have or has twice, a prompt whose hash differs from the one the card was listed with, a prompt that starts with `-` (it would read as an option), and a `/private/tmp/claude` folder that is not yours or that others can write. It reads the prompt from the file itself and passes it to the tool as one argument, so no shell reads the prompt text. The watcher lists packets only from such a folder too.
- For the cards, `label-tabs.py` reads the packets: only the path, the block numbers and the block titles (cut to 48 characters, letters, digits and plain marks only) go into the workspace description (`@packets:`), never the prompt text; a 16-digit SHA-256 prefix of the prompt binds the click to the text the card was listed with. For the lead it uses the edited-file paths it already keeps per Claude Code session, and the `write_file` and `edit_file` paths in the tail of an Antigravity transcript. `~/.cache/cmux-agents/launches` holds tab ids, packet paths, block numbers and times only.
- For the `OUTSIDE CMUX` block, `label-tabs.py` reads the session records of Claude Code, as it does for the sessions in tabs. The process id, where it runs, the state, its time, the name of the folder (24 characters) and the session name (48 characters) go into the workspace description (`@outside:`), letters, digits and plain marks only, at most 24 sessions.
- For the lines under a lead, two tab ids and the title of the packet block (as above) go into the workspace description (`@crew:`), at most 24 links. `starts.json` keeps each link while the worker's tab is open: tab id, packet path, block number, hash, title, launch time and the ids of the two sessions.
- `Show Changes` opens a tab with one fixed command, `cmux diff`, and two checked ids. The watcher gives the folder (the git checkout of the session's newest edit, else of its folder). It goes as the tab's folder, never into the command, and only when it has plain characters. The cmux app then runs `git diff`, and git runs programs that a repo sets for itself, as it does when you type `git diff`. So the command looks first. cmux diffs the repo that git finds from the folder, so the folder must be the top of that repo. The command opens the repo only when its own git config holds no key outside a short list (`SAFE_KEYS` in `sidebars/agents.js`: what git, `gh`, VS Code and Git LFS write for themselves). A repo with a `post-index-change` hook or a submodule, a partial clone, and a repo that git cannot read are not opened. The tab says so, and prints no name from the repo. To see the settings yourself, run `git config --local --list | cat -v`. Your global settings (Git LFS, for example) do not count. It is no full protection, so do not open a folder that you do not trust. In the viewer you can switch to another repo beside this one; the panel does not check that one. The cmux app writes the page and the patch of the viewer into a temporary folder on this Mac.
- `Send report to <lead>` opens a tab with one fixed command: `report-send.sh` and four ids, which the panel and the script both check (`[0-9A-Fa-f-]`, 36 characters). The report text never passes through the panel or the workspace description: the script reads it from the transcript at the click and passes it on stdin to `cmux agent message` or to `pbcopy`, so no shell reads it. cmux stores the text of its messages on this Mac; `agentMessages.enabled: false` in `~/.config/cmux/cmux.json` turns them off. `~/.cache/cmux-agents/reports` holds ids, one word and times only.
- An `Open Config` item opens a tab with one fixed command: `sh -c` runs `${EDITOR:-vi}` on `$HOME/<folder>/<file>`. The file name comes from the fixed table above; the folder is a path below your home folder of plain characters (`a-z`, `A-Z`, `0-9`, `.`, `_`, `-`; no `..`), from the accounts file or the workspace folder. The watcher and the panel both check every part; no title, PR text or other free text reaches the command. `label-tabs.py` only tests with `os.path.isfile` that each file exists, reads no value, and publishes the folder and file name in the workspace description (`@cfg:` user files, `@proj:` project files).
- For each workspace folder that is a git clone, `label-tabs.py` asks git for the origin URL (`git config --get remote.origin.url`, once in 10 minutes; the folder comes from cmux `workspace.list` when the description names none) and keeps only its last part, the repository name. When that name differs from the folder name (a lane or worktree folder), it writes `@repo: <name>` into the workspace description, and the panel names the group after the repository. The rest of the URL, such as the host and owner, is not kept.
- `label-tabs.py` reads your own file `~/.config/cmux/agents-profiles` and writes only the tool and profile names into the workspace description (`@profiles:`). The arguments stay in the file; `agent-run.sh` reads them when a profile starts and passes them to the tool as separate words, with no shell.
- For the extra tools of the start menu, `label-tabs.py` does three things. It checks with `os.path.isdir` whether the data folder of each listed tool exists, and reads nothing inside it. It asks your login shell `command -v <name>` for the command names of the tools whose folder exists, at most once in 10 minutes, and keeps the answer (tool commands found or not) in `~/.cache/cmux-agents/tools-on-path` (mode 600). It reads your own file `~/.config/cmux/agents-tools`. The ids, commands and labels of the tools found go into the workspace description (`@tools:`), and the panel checks every part again before it builds a command.
- `label-tabs.py` reads the transcripts of your live Claude Code sessions on disk. One line of the last reply, the `Next:` line, goes into the workspace description and the hive data file; no other reply text leaves the transcript.
- From the same transcript `label-tabs.py` takes the title of the session (the one you set with `/rename`, else the one the tool gave it), cut to 48 characters. It goes into the workspace description and into `~/.cache/cmux-agents/<session id>.seen`, and the panel shows it on a tab with no title of its own.
- The start of your last request (60 characters) also goes into the workspace description.
- For a tab that runs Codex, OpenCode, Grok or Antigravity, `label-tabs.py` asks cmux for the last 30 lines on screen (`cmux read-screen`). In the last 12 with text, a busy line (`esc interrupt`, a spinner) wins over a menu. It keeps one word: `working`, `asks` or `idle`. No screen text is kept.
- `label-tabs.py` keeps a history file, `~/.config/cmux/scripts/history-data.js`, for the views page. Every 15 seconds it records per live Claude Code session: session id and name (at most 60 characters), workspace, state (working, needs input, idle) with start and end times, model, context share, cost and account. It also records each limit figure with its time; a sample of context share and cost per session (at most one a minute, on change, kept one day); the time of each compaction and cold prompt cache; and per subagent its agent type (`Explore`) with start and end times from its transcript's file times; PR numbers, cost and merge times. No request or reply text. It keeps 30 days, is readable by you only (mode 600) and never leaves your Mac; `uninstall.sh` removes it.
- For the context share of a Codex tab, `label-tabs.py` reads token counters (numbers only) from the newest Codex session file of that Codex folder. For the next step it reads the last reply of the last finished turn (`last_agent_message`) in memory and keeps only its `Next:` line, cut to 110 characters, the `cmd` span and the state word it starts with. They go into the workspace description as a Claude Code one does, not into the hive data file. No text from that file goes to a cache file.
- From the same part of the transcript `label-tabs.py` also keeps counts in `~/.cache/cmux-agents/<session id>.inside` (mode 600). It keeps:
  - the name of each tool that the session called, with a count. A tool of an MCP server counts under the server name. A skill counts under the skill name.
  - the number of tool results that failed, the number of API errors, and how many tool results failed in a row at the end.
  - the number of characters per part of the context since the last compaction: tool results, your messages, replies, thinking and attachments (instructions, skill and tool lists, hook output, files). Only the lengths, never the text.
  - the full path of each file that the session edited, with a count and a time. At most 50 paths.
  - It keeps no message text, no tool input and no tool output. The hive data file gets the counts, and the file names without their folders.
- Overlap: `git status` runs per checkout of live sessions and tool tabs (`lsof` folders). A file uncommitted in two checkouts of a repo overlaps till a commit; in one checkout or outside git, Claude Code edits of 6 h decide. Hive data and description name file and peer.
- From the same transcript it counts the runs of hooks: per run the kind of record, the exit code and the run time. From the hook summary at the end of a turn it takes the number of hooks that reported an error. It keeps three sums (runs, errors, time). It keeps no hook command, no hook output and no error text.
- For each workspace it looks at the project memory of Claude Code (`~/.claude/projects/<folder>/memory`): the size of `MEMORY.md` and the number of `.md` files. It reads no memory file.
- For the Codex folder `~/.codex` it keeps the size of `AGENTS.md`, the entry counts of `skills`, `agents`, `prompts` and `rules`, and the number of tables under `mcp_servers` in `config.toml`: no value. From the read part of the newest Codex session file it also counts the tool calls by tool name: no argument and no output.
- The description also counts errors, failed tool calls in a row, overlaps, silent subagents.
- For each workspace `label-tabs.py` looks at the start folder of its first session, and at `~/.claude`. It keeps the names and sizes of `CLAUDE.md`, `AGENTS.md`, `GEMINI.md` and `.claude/CLAUDE.md` (in `~/.claude`: `CLAUDE.md`), the entry counts of `skills`, `agents`, `commands` and `rules` (reading no file in them), and the key counts under `hooks` in `settings.json` and under `mcpServers` in a project's `.mcp.json`. It never keeps or shows a value; the counts go into the hive data file only. It follows `@path` imports up to 5 levels and keeps only their summed size: no path and no text.
- For ended tabs, `~/.cache/cmux-agents/tabs.json` (tab → session id, name, folders) and `starts.json` (session id → account folder, start folder, brief path; results of the `git status` safe check in a tab's last folder; the links of leads and workers, with the title of each worker's packet block) hold ids, paths and those titles only, mode 600.
- For the `?` mark, `label-tabs.py` also reads the file times of the subagent transcripts of a session. It reads no content from them. These file times and the "finished" mark in the subagent record give the count of silent subagents: not finished, and no line for 10 minutes.
- The views page stores two words in the browser's local storage of its cmux tab: the last view and the last time range.
- `~/.cache/cmux-agents` is created with mode 700.
- The panel writes to the clipboard only from a menu item or a `Copy` button that you click. The `Copy` of a `run` card copies only an exact command from the watcher, shows it on hover, and is left out for a command with a line end; the panel runs nothing.
- The panel builds no shell command. A strip menu copies the text of its line, or opens the views page; nothing else.

## Remove

Run this in Terminal, in the folder of the repo. The first line shows the plan; the second deletes.

```sh
bash uninstall.sh
bash uninstall.sh --yes
```

It removes the panel, the scripts and `~/.cache/cmux-agents` (that folder holds `tools-on-path`). It never touches your accounts file, your account folders, a login, or the Claude Code settings. It does not remove `~/.config/cmux/agents-tools` either, and its list of what is left for you does not name that file: delete it by hand if you made it.

If you installed the status line: delete `~/.claude/statusline-command.sh` and the `statusLine` key in `~/.claude/settings.json`, or restore your `.bak` copies. For Antigravity, delete the `statusLine` key in `~/.gemini/antigravity-cli/settings.json`.
Tab labels stay until you rename the tabs or close them.

## Known limits

- Tested on one Mac with cmux 0.65.2. A newer cmux can change the panel API.
- The tool names that cmux reports for Codex, OpenCode, Grok Build and Antigravity were not observed; only `claude` was. The fast-command match is on a part of the name.
- Fold states reset when the panel reloads.
- The jump from the hive page is new. In tests with a scripted title change it worked in 2 of 3 runs within 3 seconds; cmux can pass a title change late.
- The "Next waiting agent" entry was tested with sample data only. Its palette entry opens a tab to run the script.
- The saved view was tested for the restore; the save on a click was not observed.
- The `safe` and `lane gone` pills, `Close Safe Tabs` and the `message` box were tested in the runtime, not yet seen on screen. A resumed session gets a new derived name, so a message to its old name misses it.
- The session cost is a running total. The panel shows no cost per day.
- The wrong-account mark, the limit warning and the Codex account tag were tested with sample data and stub commands, not on live sessions.
- OpenCode and Grok Build leave no limit figure in their local files, as far as their table and key names show. OpenCode keeps a cost per session; the panel does not show it yet.
- The next step, the compaction count and the marks `dup` and `↑` were tested with sample data; on one Mac the next step and the count showed in the data. The new chips `you` and `push` were not seen on screen, and the chip row can be too wide for a narrow sidebar.
- The compact layout, the top rows and the limit bars were tested in the runtime with invented data; their look on screen (widths, cut text) was not checked.
- `Clear filters` clears the search text that filters the list. The search field may still show the typed text; this was not checked on screen.
- `New Terminal` opens a plain tab. A start item (`New Codex` → `team`) runs `agent-run.sh` with that tool and account in your login shell, which stays open when the tool ends. The start menu needs `agent-run.sh` installed by `install.sh`. Claude Code, Codex, OpenCode and Grok start through the launcher, one item per account. Antigravity keeps one account, so it gets one item that runs its own command (`agy`). An extra tool gets one item that runs its command word. Extra tools' commands and folders come from their docs; one that changes them drops out of the menu until you fix `agents-tools`.
- Several Grok accounts: the author moved Grok's data folder with `GROK_HOME` in a test. A second Grok login was not tested.
- `READY TO LAUNCH` was tested in the runtime with invented data, and `agent-run.sh --packet` with stub tools. The `Launch` pull-down on a card was not seen on screen, and no real worker was started from it. `from <lead>` misses a packet written from a script or a shell command. `launches` grows by one short line per launch and is not trimmed. The panel shows the title, not the prompt: a packet that any session of yours wrote can be launched, so read it before you click `Launch`.
- Report back was tested with invented data, and `report-send.sh` with stub `cmux` and `pbcopy`: no real worker's report was sent to a lead yet. `cmux agent message` with its text on stdin was tested with one message from a working Claude Code session to itself (2027-01-01, cmux 0.65.2). `reports` grows by one short line per click and is not trimmed. The lead's tab is the one of the last pass. At the click the script checks that the lead's session still runs in that tab, and copies the report when it does not. A lead that moved to the background had the id of another tab (one seen, 2027-01-02), so its report is copied too.
- cmux 0.65.2 refuses a large request at random: `cmux diff` failed with `Broken pipe` in 10 of 12 runs, and a 9 KB `cmux agent message` in 3 of 10 (manaflow-ai/cmux issue 40251, fixed on their main branch). `Show Changes` and `report-send.sh` set `SWIFT_DETERMINISTIC_HASHING=1` for that one command, which fixes the order of the keys: 6 of 6 and 10 of 10 runs then worked (2027-01-01). A `cmux diff` that you type yourself can still fail; run it again.
- The lines under a lead were tested in the runtime with invented data; their look on screen was not checked. In a narrow sidebar the task is cut first. Codex gives no session id, so a second Codex session in the tab of a lead or a worker still reads as that lead or worker.
- The state from the screen was tested with sample screens only, not with a live Codex or OpenCode tab. A tool that changes its interface lines breaks it. No documented cmux call for that was found.

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).
The panel started from a panel template that ships with cmux, and cmux is licensed under GPL-3.0-or-later.

This project is not affiliated with cmux or its authors.

## Test

```
node tests/smoke.mjs
python3 tests/history.py
```

The test runs the panel inside the sidebar runtime of your installed cmux, with invented data and no socket. It prints `SKIP` when cmux is not installed.
