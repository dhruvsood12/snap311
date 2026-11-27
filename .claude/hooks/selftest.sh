#!/bin/bash
H="$(cd "$(dirname "$0")" && pwd)"
R="$(git -C "$H" rev-parse --show-toplevel)"
export SNAP311_GUARD_OFFLINE=1
pass=0; fail=0
NB=$(mktemp -d)
check() {
  local expect="$1" what="$2" out="$3" got
  if printf '%s' "$out" | grep -q '"deny"'; then got=DENY; else got=allow; fi
  if [ "$got" = "$expect" ]; then pass=$((pass+1)); else fail=$((fail+1)); printf 'FAIL expected %s, got %s: %s\n' "$expect" "$got" "$what"; fi
}
while IFS='|' read -r expect cmd; do
  [ -z "$cmd" ] && continue
  out=$(jq -n --arg c "$cmd" --arg d "$NB" '{tool_name:"Bash",tool_input:{command:$c},cwd:$d}' | "$H/guard-bash.sh" 2>&1)
  check "$expect" "Bash: $cmd" "$out"
done <<'CASES'
allow|git status
allow|python3 scripts/guard_repo.py
allow|python3 scripts/verify_data.py
allow|python3 -m pytest -q eval/tests serve/tests
allow|python3 eval/claude_zeroshot.py dev --limit 20
allow|python3 eval/claude_zeroshot.py examples
allow|python3 scripts/fetch_images.py --split val --per-class 2
allow|git push -u origin chore/claude-guardrails
allow|git commit -m "the API stays on main for now" && git push -u origin docs/x
allow|git commit -F /tmp/msg.txt && git push -u origin docs/x
allow|git branch -d old/merged && git push -u origin feat/x
allow|chmod +x scripts/x.sh && git push -u origin feat/x
allow|git log --oneline main..HEAD; git push -u origin feat/x
allow|(cd /tmp && git push -u origin feat/x)
allow|git push -u origin feat/x 2>&1 | tail -3
allow|git push -u origin feat/x && git checkout main
allow|git push -u origin fix/main-screen
allow|gh pr merge 3 -R dhruvsood12/snap311 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|gh pr merge 3 --merge --delete-branch --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
allow|gh pr merge https://github.com/dhruvsood12/snap311/pull/3 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
allow|gh pr merge 3 -R dhruvsood12/snap311 --merge --delete-branch --match-head-commit "6bb1d96c467280eb2808407e2b33da3a31bdeb89"
allow|gh pr -R dhruvsood12/snap311 merge 3 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
allow|gh pr merge 3 --repo=dhruvsood12/snap311 --merge --match-head-commit=6bb1d96c467280eb2808407e2b33da3a31bdeb89
allow|gh pr create --title "chore: Claude merges its own PRs after a merge checklist" --body-file /tmp/b.md
allow|gh pr comment 11 --body "ready to merge once CI is green"
allow|gh pr edit 11 --title "fix merge order"
allow|gh pr view 11 --json mergeable,mergeStateStatus
allow|gh pr checkout 11 && git merge origin/main
allow|gh pr view 37 -R dhruvsood12/CalHacks --comments
allow|cat .env.example
allow|git add eval/final_eval.py eval/claude_zeroshot.py
allow|git diff origin/main -- eval/final_eval.py
allow|git pull --ff-only origin main
allow|git merge origin/main
allow|ls data/images | head
allow|ls data/images/*/ | head -3
allow|rg -n "fetchWithTimeout" mobile/src
allow|git grep -n classify -- serve ':!data'
allow|grep -rn --include='*.py' read_split .
allow|rg -n TODO -g '*.ts'
allow|grep -rn sf311.org mobile/src
allow|env CLASSIFIER=model python -m uvicorn serve.app:app --port 8000
allow|python3 -c "import pandas as p; print(len(p.read_csv('data/val.csv')))"
allow|cd mobile && npx tsc --noEmit
DENY|cat data/test.csv
DENY|head -3 data/te*.csv
DENY|wc -l data/*
DENY|ls data/
DENY|python3 -c "import pandas as p; print(p.read_csv('data/' + 'test' + '.csv').head())"
DENY|cat reports/claude_baseline_ids.csv
DENY|python3 eval/final_eval.py --artifact artifacts/ens2
DENY|cd eval && python3 final_eval.py --artifact ../artifacts/ens2
DENY|python -m eval.final_eval --artifact x
DENY|uv run eval/final_eval.py
DENY|python3 eval/claude_zeroshot.py test --limit 20
DENY|python3 eval/claude_zeroshot.py --workers 8 test
DENY|grep -rn pothole .
DENY|rg pothole
DENY|git grep -n pothole
DENY|cat .env
DENY|grep KEY convex/.env.local
DENY|env | grep ANTHROPIC
DENY|env
DENY|printenv ANTHROPIC_API_KEY
DENY|curl -s https://mobile311.sfgov.org/api/requests -X POST
DENY|git push origin main
DENY|git push origin HEAD:main
DENY|git -C . push origin main
DENY|git push -f origin feat/x
DENY|git push origin +feat/x
DENY|git push origin --delete feat/x
DENY|git push origin "main"
DENY|git push origin 'master'
DENY|git push origin $(echo main)
DENY|git push origin `echo main`
DENY|git push origin $(true; echo main)
DENY|git push origin "feat;x" main
DENY|git push origin feat/x && git push origin main
DENY|git commit -m "wip" && git push origin main
DENY|bash -c "git push origin main"
DENY|(cd /tmp; git push origin main)
DENY|git commit -m "fix the -f flag" && git push -f origin feat/x
DENY|git log -d && git push --force origin feat/x
DENY|git push 2>&1 origin main
DENY|git push >&2 origin main
DENY|git push &> /tmp/o origin main
DENY|git push origin feat/x <&0 main
DENY|git push origin feat/x 2>&1 --force
DENY|git push 2>&1 origin +feat/x
DENY|git push origin feat/x >| /tmp/o main
DENY|git push origin ${x:-a&b} main
DENY|git push origin $(case x in x) echo y;; esac) main
DENY|{ git push origin main; }
DENY|git push origin main>/dev/null
DENY|git pull --rebase origin main
DENY|git rebase -i HEAD~3
DENY|git commit --amend -m x
DENY|git reset --hard origin/main
DENY|git clean -fdx
DENY|rm -rf mobile/node_modules
DENY|gh release delete val-logits
DENY|gh repo edit dhruvsood12/snap311 --visibility public
DENY|gh pr merge 3 --squash
DENY|gh pr merge 3 --admin --merge
DENY|gh pr merge 3
DENY|gh pr merge 3 --merge --delete-branch
DENY|gh pr merge 3 --merge --delete-branch --match-head-commit=
DENY|gh pr merge 3 --merge --match-head-commit ''
DENY|gh pr merge 3 --merge --match-head-commit "$H"
DENY|gh pr merge 3 --merge --match-head-commit $(gh pr view 3 --json headRefOid --jq .headRefOid)
DENY|gh pr merge 3 --merge --subject "x --match-head-commit"
DENY|gh pr merge --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|timeout 120 gh pr merge 5 --squash
DENY|nohup gh pr merge 5 --admin --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|GH_REPO=dhruvsood12/snap311 gh pr merge 5 --squash
DENY|bash -c 'gh pr merge 5 --squash'
DENY|gh pr -R dhruvsood12/snap311 merge 5 --squash
DENY|gh api -X PUT repos/dhruvsood12/snap311/pulls/5/merge
DENY|gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "x"}) { clientMutationId } }'
DENY|gh pr merge 10 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89 && gh pr merge 999 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|gh pr merge 10 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89; gh pr merge 11 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|gh pr merge https://github.com/someone/other/pull/10 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|GH_REPO=someone/other gh pr merge 10 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|gh pr merge 10 -Rsomeone/other --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|gh pr merge 10 --repo someone/other --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|gh pr -R someone/other merge 10 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|gh pr merge --subject "merge 10" 999 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|gh pr merge 10-fix --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|gh api -X POST repos/dhruvsood12/snap311/merges -f base=main -f head=feat/x
DENY|gh pr merge 10 -R dhruvsood12/snap311 --merge --subject "x --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89"
DENY|gh pr merge 10 -R dhruvsood12/snap311 --merge --subject "x --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89 y"
DENY|gh pr merge 10 -R dhruvsood12/snap311 --subject "--merge" --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|"gh" pr merge 10 --squash
DENY|gh pr "merge" 10 --squash
DENY|cd /tmp && gh pr merge 10 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|gh api -X PUT repos/dhruvsood12/snap311/contents/README.md -f branch=main -f message=x -f content=eA==
DENY|gh api graphql -f query='mutation { createCommitOnBranch(input: {}) { clientMutationId } }'
DENY|gh api graphql -f query='mutation { updateRef(input: {}) { clientMutationId } }'
allow|gh api repos/dhruvsood12/snap311/git/refs/heads/main --jq .object.sha
allow|gh api repos/dhruvsood12/snap311/pulls/10/merge
DENY|gh api -X PATCH repos/dhruvsood12/snap311/git/refs/heads/main -f sha=6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|gh pr comment 50 -R dhruvsood12/CalHacks -b hi
DENY|git push https://github.com/dhruvsood12/CalHacks.git feat/x
CASES
while IFS=';' read -r expect tool rel pat glb typ; do
  [ -z "$tool" ] && continue
  fp=""; [ -n "$rel" ] && fp="$R/$rel"; [ "$rel" = "." ] && fp="$R"
  out=$(jq -n --arg t "$tool" --arg p "$fp" --arg g "$pat" --arg gl "$glb" --arg ty "$typ" --arg d "$R" \
    '{tool_name:$t,cwd:$d,tool_input:({} + (if $p=="" then {} else {file_path:$p,path:$p} end) + (if $g=="" then {} else {pattern:$g} end) + (if $gl=="" then {} else {glob:$gl} end) + (if $ty=="" then {} else {type:$ty} end))}' \
    | CLAUDE_PROJECT_DIR="$R" "$H/guard-files.sh" 2>&1)
  check "$expect" "$tool path=$rel pattern=$pat glob=$glb type=$typ" "$out"
done <<'CASES'
DENY;Read;data/test.csv;;;
DENY;Read;reports/claude_baseline_ids.csv;;;
DENY;Read;.env;;;
DENY;Read;mobile/.env;;;
DENY;Read;convex/.env.local;;;
allow;Read;.env.example;;;
allow;Read;data/val.csv;;;
allow;Read;reports/val_metrics.json;;;
DENY;Grep;data;pothole;;
DENY;Grep;;pothole;;
DENY;Grep;.;pothole;;
DENY;Grep;reports;1010;;
DENY;Grep;.;pothole;*.csv;
DENY;Grep;.;pothole;*;
DENY;Grep;.;pothole;;csv
DENY;Grep;serve;test.csv;;
allow;Grep;.;classify;*.py;
allow;Grep;.;classify;**/*.{ts,tsx};
allow;Grep;;classify;;py
allow;Grep;mobile/src;classify;;
allow;Grep;reports;macro_f1;*.json;
allow;Glob;.;**/*.tsx;;
DENY;Edit;reports/val_metrics.json;;;
DENY;Write;data/train.csv;;;
DENY;Edit;.claude/settings.json;;;
DENY;Write;.claude/hooks/guard-bash.sh;;;
allow;Edit;eval/final_eval.py;;;
allow;Write;serve/app.py;;;
allow;Write;docs/STATUS.md;;;
CASES
for c in $'gh pr \\\nmerge 10 --squash' $'gh \\\npr merge 10 --squash'; do
  out=$(jq -n --arg c "$c" --arg d "$NB" '{tool_name:"Bash",tool_input:{command:$c},cwd:$d}' | "$H/guard-bash.sh" 2>&1)
  check DENY "Bash: $c" "$out"
done
FAKE=$(mktemp -d)
printf '#!/bin/bash\n[ "$*" = "pr checks 10 -R dhruvsood12/snap311" ]\n' > "$FAKE/gh"
chmod +x "$FAKE/gh"
while IFS='|' read -r expect cmd; do
  [ -z "$cmd" ] && continue
  out=$(jq -n --arg c "$cmd" --arg d "$NB" '{tool_name:"Bash",tool_input:{command:$c},cwd:$d}' | env -u SNAP311_GUARD_OFFLINE PATH="$FAKE:$PATH" "$H/guard-bash.sh" 2>&1)
  check "$expect" "Bash, CI green only on #10: $cmd" "$out"
done <<'ONLINE'
allow|gh pr merge 10 -R dhruvsood12/snap311 --merge --delete-branch --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
allow|gh pr merge https://github.com/dhruvsood12/snap311/pull/10 --merge --delete-branch --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
allow|gh pr merge https://github.com/dhruvsood12/snap311/pull/10/ --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|gh pr merge 999 -R dhruvsood12/snap311 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|gh pr merge https://github.com/dhruvsood12/snap311/pull/999 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89
DENY|gh pr merge 999 -R dhruvsood12/snap311 --merge --match-head-commit 6bb1d96c467280eb2808407e2b33da3a31bdeb89 --body "xgh pr merge 10"
ONLINE
rm -f "$FAKE/gh"; rmdir "$FAKE"
BR=$(git -C "$R" rev-parse --abbrev-ref HEAD)
out=$(jq -n --arg d "$R" '{tool_name:"Bash",tool_input:{command:"git push -u origin HEAD"},cwd:$d}' | "$H/guard-bash.sh" 2>&1)
if [ "$BR" = "main" ] || [ "$BR" = "master" ]; then check DENY "Bash on $BR: git push -u origin HEAD" "$out"; else check allow "Bash on $BR: git push -u origin HEAD" "$out"; fi
rmdir "$NB"
echo "guard selftest: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
