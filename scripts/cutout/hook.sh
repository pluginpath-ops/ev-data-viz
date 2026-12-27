#!/bin/bash
# Claude Code PostToolUse hook (Bash): after any command that touches LocalDev/curation/photos, cut out the
# front / side / rear images that have no alpha yet. Silent unless it cut something out. Reads the hook JSON
# on stdin; the quick grep keeps it free for every other Bash call.
HERE="$(cd "$(dirname "$0")" && pwd)"
input="$(cat)"
case "$input" in *curation/photos*) ;; *) exit 0 ;; esac
out="$("$HERE/cutout.sh" scan 2>&1)" || true
case "$out" in *cutout:*) ;; *) exit 0 ;; esac          # nothing was cut out (setup notices alone are not news)
python3 -I -c 'import json,sys; print(json.dumps({"hookSpecificOutput": {"hookEventName": "PostToolUse", "additionalContext": sys.argv[1]}}))' "$out"
