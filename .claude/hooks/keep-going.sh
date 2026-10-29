#!/bin/bash
INPUT=$(cat)
ACTIVE=$(printf '%s' "$INPUT" | jq -r '.stop_hook_active // false' 2>/dev/null)
[ "$ACTIVE" = "true" ] && exit 0
ROOT="${CLAUDE_PROJECT_DIR:-.}"
[ -f "$ROOT/.claude/state/keep-going" ] || exit 0
[ -f "$ROOT/.claude/state/waiting-on-dhruv" ] && exit 0
jq -n '{decision:"block",reason:"Keep-going is on. Re-read docs/STATUS.md, pick the next unblocked task in the current milestone, and continue. If you need Dhruv, write the question under Waiting on Dhruv in docs/STATUS.md, create .claude/state/waiting-on-dhruv, and stop."}'
exit 0
