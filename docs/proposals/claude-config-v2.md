# Proposal: V2 governance changes (Dhruv applies)

Claude can't edit `.claude/hooks/**` and doesn't change governance on its own, so these V2 changes are a patch for Dhruv to apply.

**What `claude-config-v2.patch` changes:**
- **CLAUDE.md rule 7** now covers every city's 311: SF311, MyLA311 and its Salesforce back end, San Diego's Get It Done, and any other city's. City open data stays read-only: DataSF, data.lacity.org, data.sandiego.gov and seshat.datasd.org.
- **CLAUDE.md Sessions:**
  - The lead entry now says the lead runs the main API server (127.0.0.1:8000).
  - A new `snap311-v2` entry. That session works only in worktrees under `snap311-wt/v2-*` (a sibling of the main checkout), may run one keyless API on 127.0.0.1:8020 for V2 checks, and never runs `npx convex dev`. The lead deploys Convex.
- **`.claude/hooks/guard-bash.sh`** denies the common write forms when a command combines an HTTP client (curl, wget, httpie, requests, urllib, httpx, axios, XMLHttpRequest or fetch) with a 311 system host.
  - The hosts are MyLA311, `lacity.my.salesforce`, `.force.com`, `salesforce.com/services`, Get It Done, SeeClickFix, PublicStuff and Open311.
  - The write forms checked are:
    - curl's `-X`/`--request` with POST, PUT, PATCH or DELETE (including `-sXPOST`);
    - `-d`/`--data`, `-F`/`--form`, `--json`, `-T`/`--upload-file` (attached or spaced);
    - `.post(` and the like;
    - `method:` or `method=` with a write verb;
    - httpie's `http POST`;
    - `data=`.
  - Read-only calls stay allowed, including `curl -sI`, `curl -sI -D -` and `curl -fsSL`.
  - The hook sees only the command line. A script file that posts to a 311 host, or a client the rule doesn't name, is not visible to it, and CLAUDE.md rule 7 still forbids both.
- **`.claude/hooks/selftest.sh`** gets 15 cases for that rule: 10 that must be denied and 5 that must be allowed.

**Checked.** The patch was applied to scratch copies of these files from main `c0e2cb3`, and they are unchanged on main `9500df9`. With it, `.claude/hooks/selftest.sh` printed `guard selftest: 196 passed, 0 failed`. `git apply --check` passes on this branch.

**To apply:**
```bash
git apply docs/proposals/claude-config-v2.patch && .claude/hooks/selftest.sh
```

Not in the patch, by decision:
- No change to the `reports/*.json` deny rules. A committed script may already write those files, and the guard blocks only hand edits (`docs/DECISIONS.md`, 2026-12-17).
- Rule 10's rename to the new app name waits for Gate 1.
