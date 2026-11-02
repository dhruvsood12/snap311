#!/bin/bash
ROOT="$(git rev-parse --show-toplevel)" || exit 2
cd "$ROOT" || exit 2
MAIN="$(cd "$(git rev-parse --git-common-dir)/.." && pwd)"
PY="$PYTHON"
if [ -z "$PY" ]; then
  PY=python3
  for venv in "$ROOT/.venv" "$MAIN/.venv"; do
    if [ -x "$venv/bin/python" ]; then
      PY="$venv/bin/python"
      break
    fi
  done
fi
BASE="${CHECK_BASE:-origin/main}"
ALL=0
[ "$1" = "--all" ] && ALL=1
[ "$(git rev-parse --abbrev-ref HEAD)" = main ] && ALL=1
OUT="$(mktemp -d)"
ART=ens2-siglip2-dinov2-s13
if [ -z "$MODEL_ARTIFACT_DIR" ] && [ ! -d "artifacts/$ART" ] && [ -d "$MAIN/artifacts/$ART" ]; then
  export MODEL_ARTIFACT_DIR="$MAIN/artifacts/$ART"
fi
LOCK="$(cd "$(git rev-parse --git-common-dir)" && pwd)/check_all.lock"
until mkdir "$LOCK" 2>/dev/null; do
  holder="$(cat "$LOCK/pid" 2>/dev/null)"
  if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then
    rm -f "$LOCK/pid"
    rmdir "$LOCK" 2>/dev/null
    continue
  fi
  if [ -z "$announced" ]; then
    echo "waiting for another local suite run on this machine (pid ${holder:-?}) to finish"
    announced=1
  fi
  sleep 3
done
echo $$ >"$LOCK/pid"
trap 'rm -f "$LOCK/pid"; rmdir "$LOCK" 2>/dev/null' EXIT
trap 'kill $(jobs -p) 2>/dev/null; exit 130' INT TERM
NAMES=()

run() {
  local name="$1"
  shift
  NAMES+=("$name")
  (
    start=$SECONDS
    "$@" >"$OUT/$name.log" 2>&1
    echo "$? $((SECONDS - start))" >"$OUT/$name.rc"
  ) &
}

skip() {
  NAMES+=("$1")
  echo "skip 0" >"$OUT/$1.rc"
  echo "$2" >"$OUT/$1.log"
}

tsc_in() {
  cd "$ROOT/$1" || return 1
  [ -d node_modules ] || npm ci --no-audit --no-fund || return 1
  npx tsc --noEmit && echo "tsc --noEmit: exit 0"
}

changed() {
  [ "$ALL" = 1 ] && return 0
  [ -n "$(git status --porcelain -- "$1")" ] && return 0
  ! git diff --quiet "$BASE"...HEAD -- "$1" 2>/dev/null
}

run verify_data "$PY" scripts/verify_data.py
run guard_repo "$PY" scripts/guard_repo.py
run selftest .claude/hooks/selftest.sh
run pytest "$PY" -m pytest -q eval/tests serve/tests
for dir in mobile convex; do
  if changed "$dir"; then
    run "tsc_$dir" tsc_in "$dir"
  else
    skip "tsc_$dir" "unchanged against $BASE"
  fi
done
wait

echo "snap311 local suite on $(git rev-parse HEAD) ($(git rev-parse --abbrev-ref HEAD))"
echo "python: $PY"
echo "model artifact: ${MODEL_ARTIFACT_DIR:-$ROOT/artifacts/$ART}"
if ! "$PY" -c "import torch, timm" >/dev/null 2>&1; then
  echo "note: $PY has no torch/timm, so the real-model tests skip. Set PYTHON to the env that serves the model."
fi
failed=0
for name in "${NAMES[@]}"; do
  read -r rc secs <"$OUT/$name.rc"
  case "$rc" in
    0) status=PASS ;;
    skip) status=SKIP ;;
    *) status=FAIL; failed=1 ;;
  esac
  last="$(grep -v '^[[:space:]]*$' "$OUT/$name.log" | tail -n 1)"
  printf '%-12s %-4s %4ss  %s\n' "$name" "$status" "$secs" "$last"
done
for name in "${NAMES[@]}"; do
  read -r rc _ <"$OUT/$name.rc"
  case "$rc" in
    0|skip) ;;
    *) printf '\n--- %s (exit %s, last 15 lines) ---\n' "$name" "$rc"; tail -n 15 "$OUT/$name.log" ;;
  esac
done
echo "logs: $OUT"
if [ "$failed" = 1 ]; then
  echo "RESULT: FAIL"
  exit 1
fi
echo "RESULT: PASS"
