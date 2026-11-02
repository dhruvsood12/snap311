#!/bin/bash
# Parity diagnostics for the served ensemble: device x precision, plus MPS against CPU.
# Resumable: a run whose report is complete (and whose saved logits exist, if it saves any) is skipped.
#   PYTHON=<interpreter with torch+timm> bash eval/run_parity_diagnostics.sh
#   DRY_RUN=1 ...  show what would run      FORCE=1 ...  rerun everything
cd "$(dirname "$0")/.." || exit 1
PY="${PYTHON:-python3}"
MV=ens2-siglip2-dinov2-s13
ART=(--artifact artifacts/$MV)
REL=(--released artifacts/val-logits-release)
LAST_RAN=0

complete() {
  "$PY" -c 'import json, sys; d = json.load(open(sys.argv[1])); sys.exit(0 if "pass" in d and "timing" in d else 1)' "$1" 2>/dev/null
}

saved() {
  [ -f "$1/siglip2-square-lpft-default-s13.val_logits.npz" ] && [ -f "$1/dinov2-square-lpft-default-s13.val_logits.npz" ]
}

run() {
  local name="$1" report="reports/parity_${MV}$2.json" logits="$3" force="$4"
  shift 4
  if [ -z "$FORCE" ] && [ -z "$force" ] && complete "$report" && { [ -z "$logits" ] || saved "$logits"; }; then
    echo "=== $name: skipped, $report is complete"
    LAST_RAN=0
    return 0
  fi
  LAST_RAN=1
  if [ -n "$DRY_RUN" ]; then
    echo "=== $name: would run -> $report"
    return 0
  fi
  echo "=== $name ($(date +%H:%M:%S))"
  "$PY" eval/parity.py "$@" 2>&1 | grep -v -iE "warn|deprecat" | tail -4
}

run "A mps fp32" "" artifacts/parity-logits/mps_fp32 "" \
  "${ART[@]}" "${REL[@]}" --save-logits-dir artifacts/parity-logits/mps_fp32
run "A2 mps bf16" "_bf16" "" "" \
  "${ART[@]}" "${REL[@]}" --autocast-bf16
run "B cpu fp32" "_cpu" artifacts/parity-logits/cpu_fp32 "" \
  "${ART[@]}" "${REL[@]}" --device cpu --save-logits-dir artifacts/parity-logits/cpu_fp32
B_RAN=$LAST_RAN
run "D mps fp32 vs cpu fp32" "_vs-cpu-fp32" "" "$([ "$B_RAN" = 1 ] && echo 1)" \
  "${ART[@]}" --released artifacts/parity-logits/cpu_fp32 --tag vs-cpu-fp32
run "C cpu bf16" "_cpu_bf16" "" "" \
  "${ART[@]}" "${REL[@]}" --device cpu --autocast-bf16
echo "=== done $(date +%H:%M:%S)"
ls reports/parity_*
