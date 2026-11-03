#!/usr/bin/env bash
# Copy a pod run's logs, probes and fine-tune outputs into runs/cloud/<pod>/ (gitignored), then tell
# ml/pod/cloud_run.sh it may delete the pod. Feature files stay behind.
# Usage: bash ml/pod/pull.sh <ssh-host> <ssh-port> [--status]
set -euo pipefail
HOST=$1 PORT=$2
cd "$(git rev-parse --show-toplevel)"
OPTS=(-o StrictHostKeyChecking=accept-new -o ServerAliveInterval=30)
SSH=(ssh -p "$PORT" "${OPTS[@]}" "root@$HOST")
W=$("${SSH[@]}" cat /root/POD_WORK)
if [ "${3:-}" = --status ]; then
  "${SSH[@]}" "grep -E 'RUN_START|GATE|NO_FINETUNE|DONE|FAILED|RUN_END|POD_STILL|train_img_per_sec' $W/runs/logs/cloud_run.log | tail -n 25; ls $W/runs/RUN_END 2>/dev/null"
  exit 0
fi
DEST=runs/cloud/$HOST-$PORT
mkdir -p "$DEST"
ENDED=0
"${SSH[@]}" "test -f $W/runs/RUN_END" && ENDED=1
"${SSH[@]}" "cd $W && tar -cf - \$(ls -d POD_COMMIT runs/logs runs/probes runs/*-lpft-* 2>/dev/null)" | tar -xf - -C "$DEST"
ls -R "$DEST" | head -40
if [ "$ENDED" = 1 ]; then
  "${SSH[@]}" "touch $W/runs/PULLED"
  echo "pulled into $DEST; the run has ended, so the pod deletes itself within about 10 s"
else
  echo "interim pull into $DEST; the run is still going, so pull again after it ends"
fi
