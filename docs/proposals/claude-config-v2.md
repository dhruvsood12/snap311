# Proposal: V2 governance changes (Dhruv applies)

Claude can't edit `.claude/hooks/**` and doesn't change governance on its own, so these V2 changes are a patch for Dhruv to apply.

**What `claude-config-v2.patch` changes:**
- **CLAUDE.md rule 7** now covers every city's 311: SF311, MyLA311 and its Salesforce back end, San Diego's Get It Done, and any other city's. City open data stays read-only.
- **CLAUDE.md Sessions** gets a `snap311-v2` entry. It works only in worktrees under `/Users/dhruvsood/snap311-wt/v2-*`, may run one keyless API on 127.0.0.1:8020 for V2 checks, and never runs `npx convex dev`. The lead deploys Convex.
- **`.claude/hooks/guard-bash.sh`** denies any HTTP client call that combines a 311 system host with a write method or body. The hosts are MyLA311, the Salesforce instance, `.force.com`, Get It Done, SeeClickFix, PublicStuff and Open311. Read-only GETs and `curl -I` stay allowed.
- **`.claude/hooks/selftest.sh`** gets 7 cases for that rule: 4 that must be denied and 3 that must be allowed.

**Checked.** The patch was applied to scratch copies of these files from main `c0e2cb3`, and `.claude/hooks/selftest.sh` printed `guard selftest: 188 passed, 0 failed`. `git apply --check` passes on this branch.

**To apply:**
```bash
git apply docs/proposals/claude-config-v2.patch && .claude/hooks/selftest.sh
```

Not in the patch, by decision: no change to the `reports/*.json` deny rules. A committed script may already write those files, and the guard blocks only hand edits (`docs/DECISIONS.md`, 2026-12-17). Rule 10's rename to the new app name waits for Gate 1.
