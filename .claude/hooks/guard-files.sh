#!/bin/bash
if ! command -v jq >/dev/null 2>&1; then
  echo "Hook guard needs jq. Ask Dhruv to run: brew install jq" >&2
  exit 2
fi
INPUT=$(cat)
TOOL=$(printf '%s' "$INPUT" | jq -r '.tool_name // ""')
P=$(printf '%s' "$INPUT" | jq -r '.tool_input.file_path // .tool_input.notebook_path // .tool_input.path // ""')
PAT=$(printf '%s' "$INPUT" | jq -r '.tool_input.pattern // ""')
GLOB=$(printf '%s' "$INPUT" | jq -r '.tool_input.glob // ""')
TYPE=$(printf '%s' "$INPUT" | jq -r '.tool_input.type // ""')
CWD=$(printf '%s' "$INPUT" | jq -r '.cwd // ""')
ROOT=$(git -C "${CLAUDE_PROJECT_DIR:-${CWD:-.}}" rev-parse --show-toplevel 2>/dev/null)
deny() {
  jq -n --arg r "$1" '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:$r}}'
  exit 0
}
SEALED="Sealed test set: only eval/final_eval.py and eval/claude_zeroshot.py read data/test.csv or reports/claude_baseline_ids.csv."
case "$P" in
  *test.csv|*claude_baseline_ids.csv) deny "$SEALED" ;;
esac
case "$P" in
  *.env.example) ;;
  *.env|*.env.*|*/.env/*) deny "Secrets file. Dhruv manages it. Never read or write .env files." ;;
esac
REL="$P"
if [ -n "$ROOT" ]; then
  case "$P" in
    "$ROOT") REL="" ;;
    "$ROOT"/*) REL="${P#"$ROOT"/}" ;;
  esac
  case "$ROOT" in
    "$P"|"$P"/*) REL="" ;;
  esac
fi
REL="${REL%/}"
if [ "$TOOL" = "Grep" ] || [ "$TOOL" = "Glob" ]; then
  case "$REL" in
    data|data/*|./data|./data/*) deny "Do not search inside data/. It contains the sealed test split." ;;
  esac
  case "$PAT $GLOB" in
    *test.csv*|*claude_baseline_ids*) deny "$SEALED" ;;
  esac
fi
if [ "$TOOL" = "Grep" ]; then
  case "$REL" in
    ""|"."|reports|./reports)
      SAFE=no
      if [ -n "$TYPE" ] && [ "$TYPE" != "csv" ]; then SAFE=yes; fi
      case "$GLOB" in
        *csv*|"") ;;
        *.[a-zA-Z{]*) SAFE=yes ;;
      esac
      if [ "$SAFE" = "no" ]; then
        deny "A search of the repo root or reports/ reads the sealed test files. Set path to a code directory, or set glob (for example *.py) or type."
      fi
      ;;
  esac
fi
if [ "$TOOL" = "Edit" ] || [ "$TOOL" = "Write" ] || [ "$TOOL" = "NotebookEdit" ]; then
  case "$REL" in
    data/*) deny "Frozen splits: data/ is read-only." ;;
    reports/*.json) deny "reports/*.json must be produced by committed scripts, never edited by hand." ;;
    .claude/settings.json|.claude/hooks/*) deny "Guardrail files change only through a PR, on Dhruv's explicit instruction." ;;
  esac
fi
exit 0
