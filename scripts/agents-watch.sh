#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Shows the Agents panel in the right sidebar and refreshes its data when an agent event arrives.
# Run it in a cmux tab (it needs the cmux socket). It starts the refresh loop in the background, apart from the tab,
# and returns: closing the tab does not stop the loop. A second run stops the running loop and starts a fresh one,
# so the same command also repairs a loop that lost cmux. "agents-watch.sh --stop" only stops it.
# "agents-watch.sh --start" leaves a running loop alone and only shows the panel; it starts a loop when none runs.
# The loop's process id is kept in ~/.cache/cmux-agents/watch.pid, its error lines in ~/.cache/cmux-agents/watch.log.
here="$(cd "$(dirname "$0")" && pwd)"
# label-tabs.py needs Python 3.11 or newer (tomllib). A tab that cmux starts can have a PATH where python3 is the
# system 3.9, so take the first python3 that has tomllib.
py=""
for p in python3 /opt/homebrew/bin/python3 /usr/local/bin/python3; do
  "$p" -c 'import tomllib' 2>/dev/null && { py="$p"; break; }
done
[ -n "$py" ] || { echo "agents-watch: no python3 with tomllib (Python 3.11 or newer) found" >&2; exit 1; }
cache="$HOME/.cache/cmux-agents"
pidfile="$cache/watch.pid"
log="$cache/watch.log"

if [ "${1:-}" = "--loop" ]; then
  # A pass runs after an agent hook event of cmux (a session starts or ends, a turn starts or ends, a session asks) and
  # after a tab closes (the tab of report-send.sh closes when its result is recorded), and at the latest every 5 minutes, for the marks that only time changes (quiet, limits, tools read from the screen).
  # The wait starts at the event number from before the pass, so an event during the pass starts the next pass at once.
  # A pass takes about 1 second; the 3-second pause after it joins a burst of events into one pass.
  events=(--name agent.hook.SessionStart --name agent.hook.UserPromptSubmit --name agent.hook.Stop
    --name agent.hook.SubagentStop --name agent.hook.Notification --name agent.hook.SessionEnd
    --name surface.closed)
  while :; do
    # The log keeps error lines only; past 1 MB it starts again.
    [ "$(stat -f %z "$log" 2>/dev/null || echo 0)" -gt 1048576 ] && : > "$log"
    seq="$(cmux events --snapshot 2>/dev/null | python3 -c 'import json, sys; print(json.load(sys.stdin)["resume"]["latest_seq"])' 2>/dev/null)"
    "$py" "$here/label-tabs.py" || echo "agents-watch: label-tabs.py failed at $(date '+%H:%M:%S')" >&2
    if ! [[ "$seq" =~ ^[0-9]+$ ]]; then
      echo "agents-watch: cmux gave no event number at $(date '+%H:%M:%S'); next pass in 60 seconds" >&2
      sleep 60
      continue
    fi
    timeout=300
    pause=3
    if [ -f "$cache/active-poll" ]; then
      timeout=5
      pause=1
    fi
    start=$SECONDS
    # Exit 0: a matching event came. Exit 1 after timeout: none came. An error at once: wait, so a lost socket
    # does not turn the loop into a fast one.
    cmux events --after "$seq" --limit 1 --timeout "$timeout" --no-ack --no-heartbeat "${events[@]}" >/dev/null 2>&1 \
      || [ $((SECONDS - start)) -ge $((timeout > 10 ? timeout - 10 : timeout - 2)) ] || sleep 30
    sleep "$pause"
  done
fi
umask 077
mkdir -p "$cache"
old="$(cat "$pidfile" 2>/dev/null)"
if [[ "$old" =~ ^[0-9]+$ ]] && ps -p "$old" -o command= 2>/dev/null | grep -q 'agents-watch.sh --loop'; then
  if [ "${1:-}" = "--start" ]; then
    cmux right-sidebar set custom agents --no-focus >/dev/null || echo "agents-watch: the panel did not open; check 'cmux sidebar validate agents'" >&2
    echo "agents-watch: the loop already runs ($old); left as it is"
    exit 0
  fi
  kill "$old" && echo "agents-watch: stopped the running loop ($old)"
fi
[ "${1:-}" = "--stop" ] && { rm -f "$pidfile"; exit 0; }

cmux right-sidebar set custom agents --no-focus >/dev/null || echo "agents-watch: the panel did not open; check 'cmux sidebar validate agents'" >&2
# A new session (setsid) and no terminal: the loop does not get the hang-up signal when the tab closes.
python3 -c 'import os, sys; os.setsid(); os.execv(sys.argv[1], sys.argv[1:])' "$here/agents-watch.sh" --loop \
  </dev/null >/dev/null 2>>"$log" &
echo $! > "$pidfile"
echo "agents-watch: the loop runs in the background ($!); you can close this tab. Errors: $log"
