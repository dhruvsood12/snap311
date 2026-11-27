#!/bin/bash
if ! command -v jq >/dev/null 2>&1; then
  echo "Hook guard needs jq. Ask Dhruv to run: brew install jq" >&2
  exit 2
fi
INPUT=$(cat)
CMD=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // ""')
CMD=${CMD//$'\\\n'/ }
CWD=$(printf '%s' "$INPUT" | jq -r '.cwd // "."')
LC=$(printf '%s' "$CMD" | tr '[:upper:]' '[:lower:]')
deny() {
  jq -n --arg r "$1" '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:$r}}'
  exit 0
}
has() { printf '%s' "$CMD" | grep -Eq -- "$1"; }
has_lc() { printf '%s' "$LC" | grep -Eq -- "$1"; }
START='(^|[;&|(][[:space:]]*)'
PY='(python[0-9.]*|uv[[:space:]]+run|conda[[:space:]]+run[^|;&]*)'
SEALED="Sealed test set: only eval/final_eval.py and eval/claude_zeroshot.py read data/test.csv or reports/claude_baseline_ids.csv, and Dhruv runs them."

if has 'test\.csv|claude_baseline_ids|data/[^/[:space:]]*[*?[]' || has "(^|[[:space:]])(\./)?data/?[[:space:]]*(\$|[|;&)])"; then
  deny "$SEALED"
fi
if has_lc "$PY" && has_lc 'test' && has_lc 'csv'; then
  deny "$SEALED Python that names both test and csv is blocked; use val.csv or the eval scripts."
fi
SEARCH="${START}(git[[:space:]]+grep|rg|ag|ack|grep[[:space:]]+(-[a-zA-Z]*[rR][a-zA-Z]*|--recursive))([[:space:]]|\$)"
if has "$SEARCH"; then
  SCOPED="[[:space:]](\./)?(serve|ml|eval|mobile|convex|contracts|scripts|docs|\.github|\.claude)(/[^[:space:]]*)?([[:space:]]|\$|[|;&)])"
  EXCLUDED="(:!|:\(exclude\)|--exclude-dir[= ]|(-g|--glob)[= ]*['\"]?!)[^[:space:]]*data"
  TYPED="--include[= ]|(-g|--glob)[= ]*['\"]?[^!'\"[:space:]]*\.(py|ts|tsx|js|jsx|mjs|json|md|sh|yml|yaml|toml|txt)['\"]?([[:space:]]|\$)|(-t|--type)[= ]*(py|ts|js|md|json|sh)([[:space:]]|\$)"
  if ! has "$SCOPED" && ! has "$EXCLUDED" && ! has "$TYPED"; then
    deny "A recursive search of the repo root reads data/test.csv. Search a code directory (serve ml eval mobile convex contracts scripts docs), exclude data (rg -g '!data/**', git grep ... -- ':!data'), or filter by file type."
  fi
fi
if has "${PY}([[:space:]]+-[^[:space:]]+)*[[:space:]]+([^[:space:]]*/)?final_eval\.py|-m[[:space:]]+eval\.final_eval|${START}(\./)?([^[:space:]]*/)?final_eval\.py"; then
  deny "The sealed test eval is run once, by Dhruv, after its TEST_LEDGER.md line is committed. Prepare the exact command and ask him."
fi
if has "claude_zeroshot(\.py)?[^|;&]*[[:space:]]test([[:space:]]|\$|[|;&])" && has "${PY}|-m[[:space:]]+eval\.claude_zeroshot|${START}(\./)?([^[:space:]]*/)?claude_zeroshot\.py"; then
  deny "claude_zeroshot.py test is part of the sealed eval. Dhruv runs it. Use examples or dev (val) only."
fi

STRIPPED=$(printf '%s' "$CMD" | sed 's/\.env\.example//g')
if printf '%s' "$STRIPPED" | grep -Eq '\.env([^a-zA-Z0-9_]|$)'; then
  deny "Secrets: never read, print, copy, or source .env files. Dhruv manages them."
fi
if has 'printenv|\$\{?ANTHROPIC_API_KEY' || has "${START}(env|set|export[[:space:]]+-p|declare[[:space:]]+-x)[[:space:]]*(\$|[|;&>)])"; then
  deny "Secrets: never print environment variables or API keys."
fi
if has_lc '(curl|wget|httpie|(^|[[:space:]])http[[:space:]]|(^|[[:space:]])nc[[:space:]]|requests|urllib|httpx|fetch\()' && has_lc 'open311|mobile311|311\.sfgov|sfgov\.org/311|sf311\.org/(api|service|request)'; then
  deny "Never call SF 311 endpoints. Use the DataSF read-only datasets."
fi

if has 'git[[:space:]].*(filter-branch|filter-repo|rebase|commit[[:space:]].*--amend|reset[[:space:]]+--hard|replace[[:space:]])'; then
  deny "No history rewrite: no rebase (including pull --rebase), amend, filter-branch, filter-repo, reset --hard. Use git pull --ff-only on main and git merge origin/main on branches."
fi
if has "git([[:space:]]+-C[[:space:]]+[^[:space:]]+)?[[:space:]]+clean([[:space:]]|\$)"; then
  deny "git clean deletes untracked files such as .env and artifacts/. Delete specific files instead."
fi
if has 'rm[[:space:]]+-[a-zA-Z]*r[a-zA-Z]*f|rm[[:space:]]+-[a-zA-Z]*f[a-zA-Z]*r'; then
  deny "Recursive force delete is blocked. Delete specific files, or ask Dhruv."
fi
if has 'gh[[:space:]]+(repo|release)[[:space:]]+delete|gh[[:space:]]+api.*(-X|--method)[[:space:]]*DELETE|gh[[:space:]]+repo[[:space:]]+(rename|archive)|gh[[:space:]]+repo[[:space:]]+edit.*--visibility'; then
  deny "Destructive or public repository changes are Dhruv's to make."
fi
if has_lc 'dhruvsood12/calhacks' && has_lc "(git[^|;&]*push|gh[[:space:]]+(pr|issue|release|repo|label)[[:space:]]+(create|merge|comment|review|close|reopen|edit|delete|ready)|(-x|--method)[[:space:]]*(post|patch|put|delete))"; then
  deny "The old dhruvsood12/CalHacks repo is read-only. Work in dhruvsood12/snap311."
fi
GHAPI_WRITE='(-x|--method)(=|[[:space:]]*)(post|put|patch|delete)|(^|[[:space:]])(-f|--field|--raw-field|--input)([[:space:]=]|$)'
if has 'gh[[:space:]]+api' && { has_lc 'mergepullrequest|mergebranch|createcommitonbranch|updateref' || { has_lc 'pulls/[0-9]+/merge|/merges([^[:alnum:]_]|$)|git/refs/heads/(main|master)|/contents/' && has_lc "$GHAPI_WRITE"; }; }; then
  deny "Merging, committing or moving branches through gh api is blocked. Use gh pr merge after the merge checklist in CONTRIBUTING.md."
fi
NQ=$(printf '%s' "$CMD" | tr -d "\"'")
UQ=$(printf '%s' "$CMD" | sed -E "s/\"([0-9a-f]{40})\"/\1/g; s/'([0-9a-f]{40})'/\1/g; s/\"[^\"]*\"/ Q /g; s/'[^']*'/ Q /g")
MERGE_TRIGGER='(^|[^[:alnum:]_-])gh[[:space:]]+pr[[:space:]]+((-R|--repo)(=|[[:space:]]+)[^[:space:]]+[[:space:]]+)?merge([[:space:]]|$)'
if printf '%s' "$NQ" | grep -Eq -- "$MERGE_TRIGGER"; then
  MERGE_RULE="Merge one PR per command: gh pr merge <number> -R dhruvsood12/snap311 --merge --delete-branch --match-head-commit <the 40-character head sha the checks ran on>, never squash, rebase, admin or auto, after the merge checklist in CONTRIBUTING.md. If this is text in a commit message or PR body, pass it from a file with -F or --body-file."
  if [ "$(printf '%s\n' "$NQ" | grep -oE -- "$MERGE_TRIGGER" | wc -l | tr -d ' ')" != "1" ]; then
    deny "$MERGE_RULE"
  fi
  if has '--admin|--auto|--squash|--rebase|(^|[[:space:]])-[sr]([[:space:]]|$)' \
    || ! printf '%s' "$UQ" | grep -Eq -- '--merge([[:space:]]|$)|(^|[[:space:]])-m([[:space:]]|$)' \
    || ! printf '%s' "$UQ" | grep -Eq -- '--match-head-commit(=|[[:space:]]+)[0-9a-f]{40}([[:space:]]|$)'; then
    deny "$MERGE_RULE"
  fi
  if has 'GH_REPO|GH_HOST'; then
    deny "Name the repository with -R dhruvsood12/snap311, not GH_REPO or GH_HOST. $MERGE_RULE"
  fi
  for R in $(printf '%s' "$NQ" | grep -oE "(^|[[:space:]])(-R|--repo)(=|[[:space:]]*)[^[:space:]]+" | sed -E "s/^[[:space:]]*(-R|--repo)(=|[[:space:]]*)//"); do
    if [ "$(printf '%s' "$R" | tr '[:upper:]' '[:lower:]')" != "dhruvsood12/snap311" ]; then
      deny "Only dhruvsood12/snap311 PRs are merged under this checklist. $MERGE_RULE"
    fi
  done
  SEL=$(printf '%s\n' "$NQ" | sed -nE 's/^(.*[^[:alnum:]_-])?gh[[:space:]]+pr[[:space:]]+((-R|--repo)(=|[[:space:]]+)[^[:space:]]+[[:space:]]+)?merge[[:space:]]+([^[:space:]]+).*/\5/p' | head -n 1)
  PR_NUM=$(printf '%s' "$SEL" | grep -iE '^([0-9]+|https://github\.com/dhruvsood12/snap311/pull/[0-9]+/?)$' | grep -oE '[0-9]+/?$' | tr -d /)
  if [ -z "$PR_NUM" ]; then
    deny "Put the PR number (or its dhruvsood12/snap311 URL) right after merge. $MERGE_RULE"
  fi
  if [ "$SEL" = "$PR_NUM" ] && [ -z "$(printf '%s' "$NQ" | grep -oE "(^|[[:space:]])(-R|--repo)(=|[[:space:]]*)[^[:space:]]+")" ]; then
    deny "Name the repository with -R dhruvsood12/snap311 so the merge and the CI check hit the same repo. $MERGE_RULE"
  fi
  if [ "${SNAP311_GUARD_OFFLINE:-}" != "1" ]; then
    if ! perl -e 'alarm shift; exec @ARGV' 30 gh pr checks "$PR_NUM" -R dhruvsood12/snap311 >/dev/null 2>&1; then
      deny "CI is not green on PR #$PR_NUM (checks failing, pending, unreadable, or too slow to read). Wait for green checks before merging."
    fi
  fi
fi

if has 'git([[:space:]]+-C[[:space:]]+[^[:space:]]+)?[[:space:]]+push'; then
  PUSH=$(printf '%s' "$CMD" | perl -0777 -ne '
    my ($q, $d, $b, $bad, $c, @p) = ("", 0, 0, 0, "");
    my @ch = split //;
    for (my $i = 0; $i < @ch; $i++) {
      my $x = $ch[$i];
      if ($q eq "\x27") { $c .= $x; $q = "" if $x eq "\x27"; next }
      if ($x eq "\\") { $c .= $x . ($ch[++$i] // ""); next }
      if ($q) { $c .= $x; $q = "" if $x eq $q; next }
      if ($x eq "\x27" || $x eq "\"" || $x eq "`") { $q = $x; $c .= $x; next }
      if ($x eq "(") { $d++ } elsif ($x eq ")") { if ($d > 0) { $d-- } else { $bad = 1 } }
      if ($x eq "{") { $b++ } elsif ($x eq "}" && $b > 0) { $b-- }
      my $prev = $i > 0 ? $ch[$i - 1] : "";
      my $next = $ch[$i + 1] // "";
      my $redir = ($x eq "&" && ($prev eq ">" || $prev eq "<" || $next eq ">")) || ($x eq "|" && $prev eq ">");
      if ($d == 0 && $b == 0 && !$redir && $x =~ /[;&|\n]/) { push @p, $c; $c = ""; next }
      $c .= $x;
    }
    push @p, $c;
    if ($bad || $q || $d || $b) { print; exit }
    print "$_\n" for grep { /git(\s+-C\s+\S+)?\s+push\b/ } @p;
  ' 2>/dev/null)
  [ -n "$PUSH" ] || PUSH="$CMD"
  in_push() { printf '%s\n' "$PUSH" | grep -Eq -- "$1"; }
  if in_push '--force|--force-with-lease|--mirror|--delete|(^|[[:space:]])-[a-zA-Z]*[fd]([[:space:]]|$)|[[:space:]]\+[^[:space:]]+'; then
    deny "Force, mirror, delete and + refspec pushes are blocked."
  fi
  if in_push '(^|[^[:alnum:]_.-])(main|master)([^[:alnum:]_./-]|$)'; then
    deny "Never push to main. Push a feature branch and open a PR."
  fi
  BR=$(git -C "$CWD" rev-parse --abbrev-ref HEAD 2>/dev/null)
  if [ "$BR" = "main" ] || [ "$BR" = "master" ]; then
    deny "Current branch is main. Switch to a feature branch before pushing."
  fi
fi
if has 'git([[:space:]]+-C[[:space:]]+[^[:space:]]+)?[[:space:]]+commit'; then
  ROOT=$(git -C "$CWD" rev-parse --show-toplevel 2>/dev/null)
  if [ -n "$ROOT" ] && [ -f "$ROOT/scripts/guard_repo.py" ]; then
    if ! OUT=$(cd "$ROOT" && python3 scripts/guard_repo.py 2>&1); then
      deny "guard_repo.py failed. Fix before committing: $(printf '%s' "$OUT" | tail -n 20)"
    fi
  fi
fi
exit 0
