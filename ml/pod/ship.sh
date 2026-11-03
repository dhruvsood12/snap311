#!/usr/bin/env bash
# Package the committed code plus the train and val splits (nothing else from data/) and start
# ml/pod/cloud_run.sh detached on a RunPod pod. Its per-stage caps bound the run: about 7 h at worst,
# including the 30 min wait for a pull, and much less when the gate stops it after the probes.
# Usage: bash ml/pod/ship.sh <ssh-host> <ssh-port>   (the pod's "SSH over exposed TCP" address)
#        DRY_RUN=1 bash ml/pod/ship.sh               (build and list the package only)
set -euo pipefail
HOST=${1:-} PORT=${2:-}
cd "$(git rev-parse --show-toplevel)"
[ -z "$(git status --porcelain)" ] || { echo "commit first: the pod runs exactly HEAD"; exit 1; }

STAGE=$(mktemp -d)
git archive HEAD ml scripts/fetch_images.py contracts data/train.csv data/val.csv | tar -x -C "$STAGE"
python3 - "$STAGE/data" <<'PY'
import csv, sys, pathlib
d = pathlib.Path(sys.argv[1])
rows = [r for s in ("train", "val") for r in csv.DictReader(open(d / f"{s}.csv"))]
with open(d / "metadata.csv", "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0]))
    w.writeheader()
    w.writerows(rows)
print(f"pod metadata.csv: {len(rows)} train and val rows")
PY
git rev-parse HEAD > "$STAGE/POD_COMMIT"
tar -czf "$STAGE.tgz" -C "$STAGE" .
if [ "${DRY_RUN:-0}" = 1 ]; then
  tar -tzf "$STAGE.tgz" | grep -v "/$" | sed "s|^\./||" | sort > "$STAGE.files"
  echo "dry run: $STAGE.tgz, $(wc -l < "$STAGE.files" | tr -d " ") files, list in $STAGE.files"
  exit 0
fi

OPTS=(-o StrictHostKeyChecking=accept-new -o ServerAliveInterval=30)
scp -P "$PORT" "${OPTS[@]}" "$STAGE.tgz" "root@$HOST:/root/snap311-pod.tgz"
ssh -p "$PORT" "${OPTS[@]}" "root@$HOST" "bash -s" <<REMOTE
set -e
W=/workspace/snap311
[ -d /workspace ] || W=/root/snap311
mkdir -p "\$W" && tar -xzf /root/snap311-pod.tgz -C "\$W"
echo "\$W" > /root/POD_WORK
cd "\$W"
WORK="\$W" setsid nohup bash ml/pod/cloud_run.sh > /root/cloud_run.out 2>&1 < /dev/null &
echo "started in \$W"
REMOTE
