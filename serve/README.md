# serve/ (A hosts it; B owns the Claude part)
- `app.py`, `classifier.py`, `tests/`, `requirements.txt`: A ([brief](../docs/roles/A-training.md))
- `claude_report.py`, `prompts/`: B ([brief](../docs/roles/B-eval-claude.md))
API shapes: [contracts/](../contracts/README.md). Runs on the Mac (MPS) at `127.0.0.1:8000`; a physical phone reaches it through a tunnel such as cloudflared.

Behind the tunnel, set `TRUST_CF_CONNECTING_IP=1` so the `/report` rate limit counts each client by the `cf-connecting-ip` header Cloudflare sets. Without it the limit uses the socket peer, which behind a tunnel is the tunnel itself, so every client shares one per-IP budget.
