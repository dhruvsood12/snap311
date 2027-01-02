#!/bin/bash
export npm_config_offline=true
GITDIR="$(git rev-parse --git-common-dir)" || exit 2
if [ -z "$CHECK_ALL_LOCKED" ]; then
  export CHECK_ALL_LOCKED=1
  exec /usr/bin/perl -MFcntl=:flock -e '
    $^F = 255;
    open(my $fh, ">>", shift) or die "check_all: cannot open the lock file: $!\n";
    unless (flock($fh, LOCK_EX | LOCK_NB)) {
      print "waiting for another local suite run on this machine to finish\n";
      flock($fh, LOCK_EX) or die "check_all: lock failed: $!\n";
    }
    exec @ARGV or die "check_all: exec failed: $!\n";
  ' "$(cd "$GITDIR" && pwd)/check_all.flock" /bin/bash "$0" "$@"
fi
ROOT="$(git rev-parse --show-toplevel)" || exit 2
cd "$ROOT" || exit 2
REALROOT="$(pwd -P)"
for d in mobile convex; do
  nm="$ROOT/$d/node_modules"
  [ -e "$nm" ] || [ -L "$nm" ] || continue
  real="$(cd "$nm" 2>/dev/null && pwd -P)"
  bad=0
  if [ -L "$nm" ] || [ -z "$real" ]; then
    bad=1
  else
    case "$real" in
      "$REALROOT"/*) ;;
      *) bad=1 ;;
    esac
  fi
  if [ "$bad" = 1 ]; then
    echo "check_all: $d/node_modules is a symlink or resolves outside this worktree ($REALROOT); npm ci would rewrite the directory it points to. Remove it and run a real 'npm ci --offline' in $ROOT/$d, then re-run." >&2
    exit 2
  fi
done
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
NOCACHE=0
for arg in "$@"; do
  case "$arg" in
    --no-cache) NOCACHE=1 ;;
  esac
done
OUT="$(mktemp -d)"
ART=ens2-siglip2-dinov2-s13
if [ -z "$MODEL_ARTIFACT_DIR" ] && [ ! -d "artifacts/$ART" ] && [ -d "$MAIN/artifacts/$ART" ]; then
  export MODEL_ARTIFACT_DIR="$MAIN/artifacts/$ART"
fi
ARTDIR="${MODEL_ARTIFACT_DIR:-$ROOT/artifacts/$ART}"
PIDS=""
NAMES=()

killtree() {
  local child
  kill -STOP "$1" 2>/dev/null
  for child in $(pgrep -P "$1"); do
    killtree "$child"
  done
  kill -TERM "$1" 2>/dev/null
  kill -CONT "$1" 2>/dev/null
}

stop_all() {
  local pid
  for pid in $PIDS; do
    killtree "$pid"
  done
}

trap 'stop_all; exit 130' INT TERM HUP QUIT

SHA="$(git rev-parse HEAD)"
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
DIRTY="$(git status --porcelain | wc -l | tr -d ' ')"

run() {
  local name="$1"
  shift
  NAMES+=("$name")
  (
    start=$SECONDS
    "$@" >"$OUT/$name.log" 2>&1
    echo "$? $((SECONDS - start))" >"$OUT/$name.rc"
  ) &
  PIDS="$PIDS $!"
}

npm_ci_offline() {
  local npmlog found rc
  npmlog="$(mktemp "${OUT:-${TMPDIR:-/tmp}}/npm-ci-$1.XXXXXX")" || return 1
  npm ci --offline --no-audit --no-fund >"$npmlog" 2>&1
  rc=$?
  cat "$npmlog"
  [ "$rc" = 0 ] && return 0
  found="$(grep -E "ENOTCACHED|only-if-cached|No matching version|E404|(error|ERR!) 404" "$npmlog" | sed -E 's/^npm (error|ERR!) //' | awk '!seen[$0]++')"
  {
    echo "check_all: 'npm ci --offline' failed in $ROOT/$1 (exit $rc). This script installs from the local npm cache only and never downloads packages."
    if [ -n "$found" ]; then
      echo "check_all: npm could not find these packages offline:"
      printf '%s\n' "$found" | sed 's/^/  /'
    else
      echo "check_all: npm named no missing package; its full output is above and in $npmlog."
    fi
    echo "check_all: a one-time online 'npm ci' in $ROOT/$1 is a manual step for Dhruv, the owner, to run. Re-run check_all after that."
  } >&2
  return 1
}

tsc_in() {
  cd "$ROOT/$1" || return 1
  if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
    npm_ci_offline "$1" || return 1
  fi
  npx --no --offline -- tsc --noEmit || return 1
  if grep -q '"test":' package.json; then
    npm test --silent || return 1
    echo "tsc --noEmit: exit 0; npm test: pass"
  else
    echo "tsc --noEmit: exit 0"
  fi
}

TREE="$(git rev-parse 'HEAD^{tree}')"
CACHE="$(cd "$(git rev-parse --git-common-dir)" && pwd)/check_all-pass"
env_print() {
  echo "python $PY"
  "$PY" -c 'import importlib.metadata as m; print(sorted((d.metadata["Name"] or "") + "==" + d.version for d in m.distributions()))' 2>&1
  echo "node $(node --version 2>&1) npm $(npm --version 2>&1) jq $(jq --version 2>&1) perl $(perl -e 'print $^V' 2>&1)"
  for d in mobile convex; do
    echo "$d $(shasum -a 256 "$ROOT/$d/node_modules/.package-lock.json" 2>&1 | cut -c1-64)"
  done
  env | grep -E '^(MODEL_|PYTHON|CHECK_|CLASSIFIER|TRUST_|SNAP311_)' | sort
  echo "artifact $ARTDIR"
  find "$ARTDIR" -type f -exec ls -lT {} + 2>&1 | sort
}
ENVPRINT="$(env_print)"

cache_key() {
  printf 'tree %s\nchecks all\n%s\n' "$TREE" "$ENVPRINT" | shasum -a 256 | cut -c1-40
}

hit="$CACHE/$(cache_key)"
if [ "$DIRTY" = 0 ] && [ "$NOCACHE" = 0 ] && [ -f "$hit" ]; then
  echo "snap311 local suite on $SHA ($BRANCH)"
  echo "tree: clean"
  sed -n 1p "$hit"
  echo "cached: nothing re-ran, because this exact tree already passed in the same environment. Use --no-cache to run it again."
  sed 1d "$hit"
  echo "RESULT: PASS (cached)"
  exit 0
fi

run verify_data "$PY" scripts/verify_data.py
run guard_repo "$PY" scripts/guard_repo.py
run python_env "$PY" scripts/check_python_env.py
run selftest .claude/hooks/selftest.sh
run pytest "$PY" -m pytest -q eval/tests serve/tests
run tsc_mobile tsc_in mobile
run tsc_convex tsc_in convex
wait

echo "snap311 local suite on $SHA ($BRANCH)"
if [ "$DIRTY" = 0 ]; then
  echo "tree: clean"
else
  echo "tree: $DIRTY uncommitted paths, so this table is for the working tree, not $SHA"
fi
echo "python: $PY"
WEAK=0
if [ -d "$ARTDIR" ]; then
  echo "model artifact: $ARTDIR"
else
  echo "model artifact: MISSING at $ARTDIR, so the real-model tests skip"
  WEAK=1
fi
if ! "$PY" -c "import torch, timm" >/dev/null 2>&1; then
  echo "note: $PY has no torch/timm, so the real-model tests skip. Set PYTHON to the env that serves the model."
  WEAK=1
fi
failed=0
for name in "${NAMES[@]}"; do
  rc=missing
  secs=0
  [ -f "$OUT/$name.rc" ] && read -r rc secs <"$OUT/$name.rc"
  case "$rc" in
    0) status=PASS ;;
    *) status=FAIL; failed=1 ;;
  esac
  last="$(grep -v '^[[:space:]]*$' "$OUT/$name.log" 2>/dev/null | tail -n 1)"
  printf '%-12s %-4s %4ss  %s\n' "$name" "$status" "$secs" "$last" | tee -a "$OUT/table"
done
for name in "${NAMES[@]}"; do
  rc=missing
  [ -f "$OUT/$name.rc" ] && read -r rc _ <"$OUT/$name.rc"
  case "$rc" in
    0) ;;
    *) printf '\n--- %s (exit %s, last 15 lines) ---\n' "$name" "$rc"; tail -n 15 "$OUT/$name.log" 2>/dev/null ;;
  esac
done
if [ "$(git rev-parse HEAD)" != "$SHA" ]; then
  echo "HEAD moved to $(git rev-parse HEAD) during the run; re-run on a fixed head"
  failed=1
fi
echo "logs: $OUT"
if [ "$failed" = 1 ]; then
  echo "RESULT: FAIL"
  exit 1
fi
if [ "$DIRTY" != 0 ]; then
  echo "RESULT: PASS ON A DIRTY TREE, not merge evidence for $SHA"
  exit 0
fi
if [ "$WEAK" = 0 ] && [ -z "$(git status --porcelain)" ]; then
  ENVPRINT="$(env_print)"
  mkdir -p "$CACHE"
  {
    echo "ran on: $SHA ($BRANCH) at $(date '+%Y-%m-%d %H:%M %Z')"
    cat "$OUT/table"
  } >"$CACHE/$(cache_key)"
  ls -t "$CACHE" | tail -n +201 | while read -r old; do rm -f "$CACHE/$old"; done
fi
echo "RESULT: PASS"
