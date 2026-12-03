#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Pastes a finished worker's report into its lead's tab, or copies it. Never presses Enter: the owner reads the
# pasted text and sends it. The panel's "Paste report into <lead>" runs, in a tab of its own:
#   report-send.sh <worker tab id> <worker session id> <lead tab id> <lead workspace id> <lead session id>
# Only ids reach this script, and each is checked again here. label-tabs.py --report reads the report from the
# worker's transcript now; the text stays in this script's memory and reaches cmux or pbcopy as one argument or on
# stdin, never inside a shell string. The record in ~/.cache/cmux-agents/reports holds the worker's tab id, one
# word and the reply's id: "pasted"; "copied" (the lead was busy), "unsafe-hidden|tag|long" (never pasted) or
# "nolead" (no Claude Code record of the lead), each copied instead; or "unconfirmed" (the paste or the copy
# failed, or the last reply is no report). The tab closes itself at the end.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
uuid='^[0-9A-Fa-f-]{36}$'
sid='^[0-9a-f-]{36}$'

close_tab() {
  # --force: this script still runs in the tab. Without a cmux tab id there is no tab to close.
  [[ "${CMUX_SURFACE_ID:-}" =~ $uuid ]] || return 0
  cmux close-surface --surface "$CMUX_SURFACE_ID" ${CMUX_WORKSPACE_ID:+--workspace "$CMUX_WORKSPACE_ID"} --force >/dev/null 2>&1
}

if [ $# -ne 5 ] || ! [[ "$1" =~ $uuid && "$2" =~ $sid && "$3" =~ $uuid && "$4" =~ $uuid && "$5" =~ $sid ]]; then
  echo "report-send: usage: report-send.sh <worker tab id> <worker session id> <lead tab id> <lead workspace id> <lead session id>" >&2
  close_tab
  exit 2
fi
worker_tab="$1"; worker_sid="$2"; lead_tab="$3"; lead_ws="$4"; lead_sid="$5"

status=unconfirmed; reply=-
if out="$(python3 "$here/label-tabs.py" --report "$worker_sid" "$lead_sid")"; then
  head="${out%%$'\n'*}"; text="${out#*$'\n'}"
  mode="${head%% *}"; reply="${head#* }"
  [[ "$reply" =~ $sid ]] || reply=-
  # No --force: cmux refuses to paste over a draft in the lead's prompt or into an open dialog.
  if [ "$mode" = paste ] && cmux send --paste --workspace "$lead_ws" --surface "$lead_tab" -- "$text" >/dev/null 2>&1; then
    status=pasted
  elif printf '%s' "$text" | pbcopy; then
    case "$mode" in busy) status=copied ;; unsafe-hidden | unsafe-tag | unsafe-long | nolead) status="$mode" ;; esac
  fi
fi

# The folder is made with mode 700, as the watcher makes it; the file with mode 600.
(umask 077 && mkdir -p "$HOME/.cache/cmux-agents" &&
  printf '%s\t%s\t%s\t%s\n' "$worker_tab" "$status" "$reply" "$(date +%s)" >>"$HOME/.cache/cmux-agents/reports") ||
  echo "report-send: the result is not recorded; the panel will not show it" >&2
echo "report-send: $status"
close_tab
