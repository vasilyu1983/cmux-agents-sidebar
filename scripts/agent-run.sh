#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Starts a coding-agent tool with the account that belongs to the current folder.
#   agent-run.sh <tool> [arguments for the tool...]
#   agent-run.sh --which <tool>    prints the account name, or "default" for the tool's normal folder
#   agent-run.sh <claude|codex|agy|grok|opencode> --packet <file> <n> <hash> [--model <model>] [--effort <effort>]
#                                  starts a worker from block <n> of a lead's packet file; opencode takes no effort
# Accounts and rules come from ~/.config/cmux/agents-accounts (see examples/agents-accounts.example).
# Without that file the tool starts exactly as before. AGENT_ACCOUNT=<name> overrides the rules for one start.
# AGENT_PROFILE=<name> adds the arguments of that profile line of ~/.config/cmux/agents-profiles (see
# examples/agents-profiles.example) before your own. They pass to the tool as separate words; no shell reads them.
# The script sets one folder variable for the tool. A packet start of opencode with a model also sets
# OPENCODE_CONFIG_CONTENT. It reads no login data.
set -u
conf="$HOME/.config/cmux/agents-accounts"
die() { echo "agent-run: $*" >&2; exit 2; }
name_ok() { [[ "$1" =~ ^[a-z0-9-]{1,16}$ ]]; }

which_only=0
if [ "${1:-}" = "--which" ]; then which_only=1; shift; fi
[ $# -ge 1 ] || die "usage: agent-run.sh [--which] <claude|codex|opencode|grok> [arguments...]"
tool="$1"; shift
case "$tool" in
  claude) var=CLAUDE_CONFIG_DIR ;;
  codex) var=CODEX_HOME ;;
  opencode) var=XDG_DATA_HOME ;;
  grok) var=GROK_HOME ;;
  # Antigravity has one account, so it starts here only from a packet, by its fixed word, with no folder variable.
  agy) [ "${1:-}" = "--packet" ] && [ "$which_only" = 0 ] || die "agy starts here only with --packet" ;;
  *) die "no account support for this tool (supported: claude, codex, opencode, grok)" ;;
esac

# A packet start: the panel's Launch button runs "agent-run.sh <tool> --packet <file> <n> <hash>". A model and an
# effort are arguments, not variables, so that an older copy of this script refuses them. The prompt is the
# COMMON block and block <n> of the lead's packet, built here as lane-start.sh builds it, and it reaches the tool as
# one argument: no shell reads its text. <hash> is the prompt's hash when the panel listed it (label-tabs.py
# packet_hash), so a file changed since then refuses the start. Any doubt about the file or the number refuses too.
packet=""; model=""; effort=""
if [ "${1:-}" = "--packet" ]; then
  usage="usage: agent-run.sh <claude|codex|agy|grok|opencode> --packet <file> <n> <hash> [--model <model>] [--effort <effort>]"
  [ "$which_only" = 0 ] && [ $# -ge 4 ] || die "$usage"
  packet="$2"; block_n="$3"; want="$4"; shift 4
  # "]" comes first in the set, the one place where a regular expression reads it as a plain character.
  model_pattern='^[A-Za-z0-9][]A-Za-z0-9._:/[-]{0,63}$'
  if [ "${1:-}" = "--model" ] && [ $# -ge 2 ]; then
    model="$2"; shift 2
    [[ "$model" =~ $model_pattern ]] || die "the model has 1 to 64 characters from A-Z, a-z, 0-9 and ._:/[]- and starts with a letter or digit"
  fi
  if [ "${1:-}" = "--effort" ] && [ $# -ge 2 ]; then
    effort="$2"; shift 2
    case "$effort" in low | medium | high | xhigh | max) ;; *) die "the effort must be low, medium, high, xhigh or max" ;; esac
    [ "$tool" != opencode ] || die "opencode takes no effort"
  fi
  [ $# -eq 0 ] || die "$usage"
  [[ "$packet" =~ ^/private/tmp/claude/session-prompts-[A-Za-z0-9._-]+\.md$ ]] || die "the packet must be /private/tmp/claude/session-prompts-<name>.md"
  # /tmp is shared: only a folder of yours that no one else can write keeps another user from swapping the file.
  folder_mode="$(ls -ld /private/tmp/claude 2>/dev/null)"
  ! [ -L /private/tmp/claude ] && [ -O /private/tmp/claude ] && [[ "$folder_mode" =~ ^d....-..-. ]] ||
    die "/private/tmp/claude must be your folder, writable by you only"
  # -f follows a link, so the link test comes first.
  ! [ -L "$packet" ] && [ -f "$packet" ] || die "the packet is not a regular file"
  [ -O "$packet" ] || die "the packet is not yours"
  [[ "$block_n" =~ ^[0-9]{1,3}$ ]] || die "the block number must be digits"
  [[ "$want" =~ ^[0-9a-f]{16}$ ]] || die "the hash must be 16 hex digits"
  # block <heading pattern>: the text under that "## " heading, up to the next "## " heading (as in lane-start.sh).
  block() { awk -v p="$1" '/^## / { on = ($0 ~ p) ; next } on' "$packet"; }
  session="$(block "^## Session $block_n:")"
  [ -n "$session" ] || die "no block '## Session $block_n:' in the packet"
  # Two blocks with one number would launch as one prompt; the panel shows one card for them.
  [ "$(awk -v p="^## Session $block_n:" '$0 ~ p { c++ } END { print c + 0 }' "$packet")" = 1 ] ||
    die "the packet has more than one '## Session $block_n:' block"
  prompt="$(block '^## COMMON')

$session"
  # A prompt that starts with "-" would read as an option of the tool.
  case "$prompt" in -*) die "the prompt starts with '-'; put a line of text first under '## COMMON'" ;; esac
  got="$(printf '%s' "$prompt" | shasum -a 256)" || die "shasum failed; the prompt is not checked"
  [ "${got:0:16}" = "$want" ] || die "the packet changed since the panel listed it; open it again before you launch"
  # Each tool names the model and the effort in its own way. An unset one adds no word.
  case "$tool" in
    claude) set -- ${model:+--model "$model"} ${effort:+--effort "$effort"} "$prompt" ;;
    codex) set -- ${model:+-m "$model"} ${effort:+-c "model_reasoning_effort=$effort"} "$prompt" ;;
    agy) set -- ${model:+--model "$model"} ${effort:+--effort "$effort"} -i "$prompt" ;;
    grok) set -- ${model:+-m "$model"} ${effort:+--reasoning-effort "$effort"} "$prompt" ;;
    opencode)
      # The interactive start has no model flag; the model goes in this variable. --standalone, because the shared
      # background service would not see it. The model pattern lets no quote or backslash into the JSON.
      if [ -n "$model" ]; then
        [ -z "${OPENCODE_CONFIG_CONTENT+x}" ] || die "OPENCODE_CONFIG_CONTENT is already set; unset it or launch without --model"
        export OPENCODE_CONFIG_CONTENT="{\"model\":\"$model\"}"
      fi
      set -- --standalone --prompt "$prompt" ;;
  esac
fi

# The launch record: the panel marks the packet card "launched" and links it to this tab. It holds the tab id, the
# packet path, the block number and the time; no prompt text. Outside a cmux tab there is no tab to link.
note_launch() {
  [ -n "$packet" ] && [[ "${CMUX_SURFACE_ID:-}" =~ ^[0-9A-Fa-f-]{36}$ ]] || return 0
  # The folder is made with mode 700, as the watcher makes it; the file with mode 600.
  (umask 077 && mkdir -p "$HOME/.cache/cmux-agents" &&
    printf '%s\t%s\t%s\t%s\n' "$CMUX_SURFACE_ID" "$packet" "$block_n" "$(date +%s)" >>"$HOME/.cache/cmux-agents/launches") ||
    echo "agent-run: the launch is not recorded; the panel will not mark it" >&2
}

# The profile: "profile <tool> <name> <arguments...>". A word that starts with "~/" means your home folder.
extra=()
if [ -n "${AGENT_PROFILE:-}" ] && [ "$which_only" = 0 ]; then
  name_ok "$AGENT_PROFILE" || die "AGENT_PROFILE is not a valid profile name"
  pconf="$HOME/.config/cmux/agents-profiles"
  [ -f "$pconf" ] || die "profile '$AGENT_PROFILE': $pconf is missing"
  found=0; n=0
  while IFS= read -r line || [ -n "$line" ]; do
    n=$((n + 1))
    # Split into words with globbing off, so "*" stays a word. No here-string: bash 3.2 writes it to a temp file.
    set -f; w=(${line%$'\r'}); set +f
    [ "${w[0]:-}" = profile ] && [ "${w[1]:-}" = "$tool" ] && [ "${w[2]:-}" = "$AGENT_PROFILE" ] || continue
    [ "${#w[@]}" -ge 4 ] || die "profile line $n: write 'profile <tool> <name> <arguments...>'"
    for a in "${w[@]:3}"; do
      case "$a" in "~/"*) a="$HOME/${a#"~/"}" ;; esac
      extra+=("$a")
    done
    found=1; break
  done <"$pconf"
  [ "$found" = 1 ] || die "no line 'profile $tool $AGENT_PROFILE ...' in $pconf"
  # A model or an effort from both the profile and the launch: refuse, the order of the words must not decide.
  for a in "${extra[@]}"; do
    twice=""
    case "$tool:$a" in
      *:--model | *:--model=* | codex:-m* | grok:-m* | opencode:-m* | codex:model=* | codex:-cmodel=* | codex:--config=model=*)
        [ -z "$model" ] || twice=model ;;
      claude:--effort* | agy:--effort* | grok:--effort* | grok:--reasoning-effort* | codex:*model_reasoning_effort=*)
        [ -z "$effort" ] || twice=effort ;;
    esac
    [ -z "$twice" ] || die "profile '$AGENT_PROFILE' already sets the $twice; launch without --$twice or use another profile"
  done
fi

choice=""
start() {
  if [ "$which_only" = 1 ]; then echo "${choice:-default}"; exit 0; fi
  local real
  real="$(command -v "$tool")" || die "$tool is not on PATH"
  # A copy or link of this script named like the tool would call itself without end.
  [ "$real" -ef "$0" ] && die "$tool on PATH is this script; call the real tool from a shell function"
  note_launch
  # In a cmux tab the tool's name is a shell function that runs cmux's own wrapper, and the wrapper adds
  # the hooks that report the session to cmux. A script does not see that function, so it calls the wrapper.
  local wrap=""
  if [ -n "${CMUX_SURFACE_ID:-}" ] && [ -n "${CMUX_BUNDLED_CLI_PATH:-}" ]; then
    case "$tool" in
      claude) wrap="${CMUX_BUNDLED_CLI_PATH%/*}/cmux-claude-wrapper" ;;
      grok) wrap="${CMUX_BUNDLED_CLI_PATH%/*}/grok" ;;
    esac
  fi
  # Bash 3.2 (macOS) calls an empty array unset under "set -u", hence the ${extra[@]+...} form.
  if [ -n "$wrap" ] && [ -x "$wrap" ] && ! [ "$wrap" -ef "$0" ]; then exec "$wrap" ${extra[@]+"${extra[@]}"} "$@"; fi
  exec "$tool" ${extra[@]+"${extra[@]}"} "$@"
}

[ "$tool" = agy ] && start "$@"
[ -f "$conf" ] || start "$@"

known=" default "; best=""; best_len=-1; fallback=""; count=0; n=0
while IFS= read -r line || [ -n "$line" ]; do
  n=$((n + 1))
  line="${line%$'\r'}"
  read -r kw a b rest <<<"$line"
  case "$kw" in
    '' | '#'*) continue ;;
    account)
      case "$a" in claude | codex | opencode | grok) ;; *) die "line $n: the tool must be claude, codex, opencode or grok" ;; esac
      name_ok "$b" || die "line $n: an account name has 1 to 16 characters from a-z, 0-9 and -"
      [ -n "$rest" ] || die "line $n: an account line needs a folder"
      known="$known$b "
      acc_key[$count]="$a/$b"; acc_dir[$count]="$rest"; count=$((count + 1))
      ;;
    rule)
      # The name is the last word, so the folder prefix may hold spaces.
      read -r kw rest <<<"$line"
      name="${rest##*[[:space:]]}"
      prefix="${rest%"$name"}"
      prefix="${prefix%"${prefix##*[![:space:]]}"}"
      [ -n "$prefix" ] && name_ok "$name" || die "line $n: write 'rule <folder prefix> <account name>'"
      known="$known$name "
      case "$prefix" in "~") prefix="$HOME" ;; "~/"*) prefix="$HOME/${prefix#"~/"}" ;; esac
      prefix="${prefix%/}"
      # A prefix matches the folder itself and the folders below it, never a folder that only starts with the same letters.
      if [ "$PWD" = "$prefix" ] || [ "${PWD#"$prefix"/}" != "$PWD" ]; then
        if [ "${#prefix}" -gt "$best_len" ]; then best="$name"; best_len="${#prefix}"; fi
      fi
      ;;
    default)
      name_ok "$a" && [ -z "$b" ] || die "line $n: write 'default <account name>'"
      known="$known$a "; fallback="$a"
      ;;
    *) die "line $n: the first word must be account, rule or default" ;;
  esac
done <"$conf"

if [ -n "${AGENT_ACCOUNT:-}" ]; then
  name_ok "$AGENT_ACCOUNT" || die "AGENT_ACCOUNT is not a valid account name"
  case "$known" in *" $AGENT_ACCOUNT "*) ;; *) die "unknown account '$AGENT_ACCOUNT': no line in $conf names it" ;; esac
  choice="$AGENT_ACCOUNT"
elif [ -n "$best" ]; then
  choice="$best"
else
  choice="$fallback"
fi
[ "$choice" = default ] && choice=""

dir=""; i=0
while [ "$i" -lt "$count" ]; do
  [ "${acc_key[$i]}" = "$tool/$choice" ] && dir="${acc_dir[$i]}"
  i=$((i + 1))
done

if [ -z "$dir" ]; then
  # This account uses the tool's normal folder. An inherited variable would start another account under this name.
  # XDG_DATA_HOME is a general variable that the user may set on purpose, so it stays.
  [ "$var" = XDG_DATA_HOME ] || unset "$var"
  start "$@"
fi

case "$dir" in "~/"*) dir="$HOME/${dir#"~/"}" ;; esac
dir="${dir%/}"
case "$dir" in "$HOME"/?*) ;; *) die "account '$choice': the folder must be under your home folder" ;; esac
case "/$dir/" in */../* | */./*) die "account '$choice': the folder must not hold . or .. parts" ;; esac
[ -d "$dir" ] || die "account '$choice': the folder $dir is missing; run agents-account-add.sh $tool $choice"
export "$var=$dir"
start "$@"
