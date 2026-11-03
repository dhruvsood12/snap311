#!/usr/bin/env bash
# The pre-registered ViT-L experiment (docs/DECISIONS.md, 2026-11-03) on one rented GPU. Started by ml/pod/ship.sh.
# Stage 1 probes both ViT-L backbones on frozen features. Stage 2 fine-tunes only those that pass the val gate.
# Every stage has a hard time cap. When the run ends, fails or hits a cap, the pod waits up to PULL_WINDOW
# for ml/pod/pull.sh, then deletes itself (or stops, keeping /workspace, if nothing was pulled).
set -uo pipefail
WORK=${WORK:-/workspace/snap311}
cd "$WORK"
mkdir -p runs/logs reports
exec > >(tee -a runs/logs/cloud_run.log) 2>&1

CPUS=$(nproc)
WORKERS=$(( CPUS > 11 ? 10 : CPUS - 1 ))
export OMP_NUM_THREADS=${OMP_NUM_THREADS:-8} MKL_NUM_THREADS=${MKL_NUM_THREADS:-8}
GATE_MARGIN=0.02
declare -A VIT_B_PROBE=([siglip2_l]=0.71566 [dinov2_l]=0.69503)

finish() {
  echo "RUN_END $(date -u +%FT%TZ)"
  touch runs/RUN_END
  [ "${KEEP_POD:-0}" = 1 ] && return
  for _ in $(seq 1 $(( ${PULL_WINDOW:-1800} / 10 ))); do
    [ -f runs/PULLED ] && break
    sleep 10
  done
  if ! command -v runpodctl >/dev/null || [ -z "${RUNPOD_POD_ID:-}" ]; then
    echo "POD_STILL_RUNNING: no runpodctl here; stop or terminate this pod in the RunPod console"
    return
  fi
  if [ -f runs/PULLED ]; then
    runpodctl pod delete "$RUNPOD_POD_ID" || runpodctl remove pod "$RUNPOD_POD_ID"
  else
    runpodctl pod stop "$RUNPOD_POD_ID" || runpodctl stop pod "$RUNPOD_POD_ID"
  fi
}
trap finish EXIT
trap 'exit 143' TERM INT
if [ -r /etc/rp_environment ]; then
  set +u
  . /etc/rp_environment
  set -u
fi
if { [ -z "${RUNPOD_POD_ID:-}" ] || [ -z "${RUNPOD_API_KEY:-}" ]; } && [ -r /proc/1/environ ]; then
  while IFS= read -r -d '' kv; do
    case "$kv" in RUNPOD_POD_ID=*|RUNPOD_API_KEY=*) export "$kv" ;; esac
  done < /proc/1/environ
fi

echo "RUN_START $(date -u +%FT%TZ) commit $(cat POD_COMMIT 2>/dev/null) cpus $CPUS workers $WORKERS"
[ -x /root/venv/bin/python ] || python -m venv --system-site-packages /root/venv
export PATH=/root/venv/bin:$PATH
timeout -k 1m 10m python -m pip install -q "timm>=1.0.15" "scikit-learn>=1.4" "pandas>=2.0" "tqdm>=4.66" || exit 1
python -c "import torch, timm; assert torch.cuda.is_available(), 'no CUDA GPU'; print('torch', torch.__version__, torch.cuda.get_device_name(), 'timm', timm.__version__)" || exit 1

fetch() { timeout -k 1m "${FETCH_CAP:-20m}" python scripts/fetch_images.py --split "$1" --workers 48; }
fetch train || fetch train || exit 1
fetch val || fetch val || exit 1

for bb in siglip2_l dinov2_l; do
  [ -f "runs/probes/$bb-square/metrics.json" ] && continue
  timeout -k 1m "${PROBE_CAP:-25m}" python -m ml.extract_features --backbone "$bb" --crop-mode square --batch 64 --workers "$WORKERS" || exit 1
  timeout -k 1m 10m python -m ml.probe --only "$bb-square" || exit 1
done

PASSED=""
for bb in siglip2_l dinov2_l; do
  verdict=$(python - "$bb" "${VIT_B_PROBE[$bb]}" "$GATE_MARGIN" <<'PY'
import json, sys
bb, base, margin = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
f1 = json.load(open(f"runs/probes/{bb}-square/metrics.json"))["val_macro_f1"]
print(("PASS" if f1 >= base + margin else "FAIL") + f" {f1:.5f} vs ViT-B {base:.5f} + {margin}")
PY
)
  echo "GATE $bb $verdict"
  [ "${verdict%% *}" = PASS ] && PASSED="$PASSED $bb"
done
[ -n "$PASSED" ] || { echo "NO_FINETUNE: no ViT-L probe cleared the gate"; exit 0; }

for bb in $PASSED; do
  timeout -k 1m "${TRAIN_CAP:-120m}" python -m ml.train --backbone "$bb" --crop-mode square --recipe default --seed 13 \
    --epochs 10 --batch 16 --accum 4 --grad-checkpointing --workers "$WORKERS" || echo "TRAIN_FAILED $bb rc=$?"
done
echo "FINETUNE_DONE$PASSED"
