#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Sends a finished worker's report to its lead with "cmux agent message", or copies it. cmux keeps the message and the
# lead's hooks give it to the session: during its work, at its next prompt, or by waking an idle Claude Code session.
# The panel's "Send report to <lead>" runs, in a tab of its own:
#   report-send.sh <worker tab id> <worker session id> <lead tab id> <lead session id>
# Only ids reach this script, and each is checked again here. label-tabs.py --report reads the report from the
# worker's transcript now; the text stays in this script's memory and reaches cmux or pbcopy on stdin, never inside a
# shell string. The record in ~/.cache/cmux-agents/reports holds the worker's tab id, one word and the reply's id:
# "sent" (cmux took the message); "unsafe-hidden|tag|long" (never sent) or "nolead" (the lead's session does not run in
# its tab now), each copied instead; or "unconfirmed" (cmux took no message, copied when it could be, or the last reply is no
# report). The tab closes itself at the end.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
uuid='^[0-9A-Fa-f-]{36}$'
sid='^[0-9a-f-]{36}$'

close_tab() {
  # --force: this script still runs in the tab. Without a cmux tab id there is no tab to close.
  [[ "${CMUX_SURFACE_ID:-}" =~ $uuid ]] || return 0
  cmux close-surface --surface "$CMUX_SURFACE_ID" ${CMUX_WORKSPACE_ID:+--workspace "$CMUX_WORKSPACE_ID"} --force >/dev/null 2>&1
}

if [ $# -ne 4 ] || ! [[ "$1" =~ $uuid && "$2" =~ $sid && "$3" =~ $uuid && "$4" =~ $sid ]]; then
  echo "report-send: usage: report-send.sh <worker tab id> <worker session id> <lead tab id> <lead session id>" >&2
  close_tab
  exit 2
fi
worker_tab="$1"; worker_sid="$2"; lead_tab="$3"; lead_sid="$4"

status=unconfirmed; reply=-
if out="$(python3 "$here/label-tabs.py" --report "$worker_sid" "$lead_sid" "$lead_tab")"; then
  head="${out%%$'\n'*}"; text="${out#*$'\n'}"
  mode="${head%% *}"; reply="${head#* }"
  [[ "$reply" =~ $sid ]] || reply=-
  # cmux takes the sender from CMUX_SURFACE_ID: with the worker's tab, a reply of the lead goes to the worker.
  # SWIFT_DETERMINISTIC_HASHING: cmux 0.65.2 writes a request's keys in random order, and refuses one over 4 KB that
  # does not start with the method (manaflow-ai/cmux issue 40251, fixed after 0.65.2). A fixed order puts it first.
  if [ "$mode" = send ] && printf '%s' "$text" | SWIFT_DETERMINISTIC_HASHING=1 CMUX_SURFACE_ID="$worker_tab" cmux agent message "$lead_tab" -- - >/dev/null 2>&1; then
    status=sent
  elif printf '%s' "$text" | pbcopy; then
    case "$mode" in unsafe-hidden | unsafe-tag | unsafe-long | nolead) status="$mode" ;; esac
  fi
fi

# The folder is made with mode 700, as the watcher makes it; the file with mode 600.
(umask 077 && mkdir -p "$HOME/.cache/cmux-agents" &&
  printf '%s\t%s\t%s\t%s\n' "$worker_tab" "$status" "$reply" "$(date +%s)" >>"$HOME/.cache/cmux-agents/reports") ||
  echo "report-send: the result is not recorded; the panel will not show it" >&2
echo "report-send: $status"
close_tab
