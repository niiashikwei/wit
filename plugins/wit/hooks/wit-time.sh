#!/usr/bin/env bash
# Times one Claude Code hook run and logs it for Wit, then exits exactly as the hook did.
#
#   "command": "bash \"$CLAUDE_PROJECT_DIR\"/.claude/hooks/wit-time.sh bash \"$CLAUDE_PROJECT_DIR\"/.claude/hooks/guard.sh"
#
# `wit init` writes these for you. The hook gets the same stdin; its stdout, stderr and exit
# code pass through untouched. One JSON line per run goes to ~/.claude/wit/logs/<project>/runs.jsonl
# (under WIT_HOME when that is set; <project> is the main checkout's path with every other character a dash): when, which script, how long, the exit code, and the
# event, tool, tool call and session from the hook's input. Nothing else is recorded, and nothing at all with WIT_METRICS=off. If logging
# fails, the hook's result still stands.

input=$(cat)
now_ms() { perl -MTime::HiRes=time -e 'printf "%.0f", time*1000' 2>/dev/null || echo $(($(date +%s) * 1000)); }
t0=$(now_ms)
printf '%s' "$input" | "$@"
code=$?
t1=$(now_ms)

# WIT_METRICS=off, in any case: Wit records nothing (PRIV-2).
case $WIT_METRICS in [oO][fF][fF]) exit "$code" ;; esac

{
  root=${CLAUDE_PROJECT_DIR:-$PWD}
  common=$(git -C "$root" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
  case "$common" in */.git) root=${common%/.git} ;; esac
  key=$(printf '%s' "$root" | sed 's/[^A-Za-z0-9]/-/g')
  # Wit's home as Wit itself reads it (PRIV-4): WIT_HOME, a leading ~ the home folder and empty the same as unset.
  home=$WIT_HOME
  [ -n "$home" ] || home='~/.claude/wit'
  case $home in '~' | '~/'*) home=$HOME${home#?} ;; esac
  dir=${WIT_LOG_DIR:-${MORPHEUS_LOG_DIR:-$home/logs/$key}} # @legacy: the old variable, for one release
  mkdir -p "$dir"
  script=""
  for a in "$@"; do
    case "$a" in *.sh | *.py | *.js | *.mjs | *.cjs | *.ts | *.rb) script=${a##*/} && script=${script%.*} && break ;; esac
  done
  [ -n "$script" ] || script=${1##*/}
  WIT_HOOK_INPUT=$input WIT_HOOK_SCRIPT=$script WIT_HOOK_MS=$((t1 - t0)) WIT_HOOK_EXIT=$code WIT_HOOK_T1=$t1 \
    perl -MJSON::PP -MPOSIX=strftime -e '
      my $in = eval { JSON::PP->new->decode($ENV{WIT_HOOK_INPUT}) } || {};
      my $t = $ENV{WIT_HOOK_T1};
      my $ts = strftime("%Y-%m-%dT%H:%M:%S", gmtime(int($t / 1000))) . sprintf(".%03dZ", $t % 1000);
      my %r = (ts => $ts, script => $ENV{WIT_HOOK_SCRIPT}, ms => $ENV{WIT_HOOK_MS} + 0,
               exit => $ENV{WIT_HOOK_EXIT} + 0, event => $in->{hook_event_name},
               tool => $in->{tool_name}, tool_use_id => $in->{tool_use_id}, session => $in->{session_id});
      delete $r{$_} for grep { !defined $r{$_} } keys %r;
      print JSON::PP->new->canonical->encode(\%r), "\n";
    ' >>"$dir/runs.jsonl"
} 2>/dev/null || true

exit "$code"
