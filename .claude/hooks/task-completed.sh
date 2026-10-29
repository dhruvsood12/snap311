#!/bin/bash
INPUT=$(cat)
CWD=$(printf '%s' "$INPUT" | jq -r '.cwd // "."' 2>/dev/null)
ROOT=$(git -C "${CWD:-.}" rev-parse --show-toplevel 2>/dev/null)
[ -z "$ROOT" ] && exit 0
if ! OUT=$(cd "$ROOT" && python3 scripts/guard_repo.py 2>&1); then
  printf 'Task not complete: guard_repo.py fails.\n%s\n' "$(printf '%s' "$OUT" | tail -n 20)" >&2
  exit 2
fi
exit 0
