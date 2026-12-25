# Care for the pull request on GitHub

The care steps of [Watch the pull request](../SKILL.md#watch-the-pull-request) for a GitHub pull request in a conductor run: what happens before the first `pr-armed`, a care turn, and the count of fixes. Without the run mark, none of this applies: a hand-started session writes no `## Conductor run` section and waits on the pull request by its host's own means.

The fixes, the ready gate, the head review and auto-merge are the schema's: follow `openspec/schemas/superspec/entrypoints/ship-resume.md` when present, else reread `finalize` in `openspec/schemas/superspec/schema.yaml`, for the monitoring, head-review, ready and auto-merge operations. This file names those rules and adds only what a conductor run adds. `<repo>` is the `owner/name` and `<issue>` the number of `Issue`; `<branch>` is the branch of `Branch`; `<n>` is the pull request's number; `<a>` is the attempt's number; `<work>` is a folder made by `mktemp -d`; `<sha>` is 40 characters. The run mark holds `issue`, `launchKey` and `attempt`, so a compacted context takes them from there.

**The pull request.** The worktree check pins the branch to `Branch`, so `git branch --show-current` is the head filter. Look it up with:

```bash
gh pr list --repo <repo> --head <branch> --state all --json number,state,isDraft,isCrossRepository,closingIssuesReferences,body
```

Keep the pull requests that are not cross-repository and whose `closingIssuesReferences` hold the task's issue. The one open match is the task's pull request; with none open, it is the merged or closed one whose head commit (`gh pr view <n> --repo <repo> --json headRefOid`) the branch holds. A failed lookup is retried once; a second failure, or several open matches, is asked ([Ask the owner](../SKILL.md#ask-the-owner): "look it up again"), so a fix is never dropped silently.

### Merged or closed

When the task's pull request merged or closed, write nothing more on GitHub, end the watch (`unwatch_pull_request`), say in the thread that the task merged or that the pull request was closed, record `waiting` and end the turn.

## Before the first hand-off

`pr-armed` is recorded only with auto-merge settled. On an open, ready pull request, also one an earlier attempt armed:

1. Make the auto-merge check of [A care turn](#a-care-turn) first, before the `Head review stopped` guard.
2. Run items 1 to 4 of [A care turn](#a-care-turn), also when auto-merge is on for a covered head ([A covered head](#a-covered-head)): then only the head review and the arming are already done, and a failed check, a conflict or an unanswered comment is handled all the same.
3. Watch the pull request, record `pr-armed` and end the turn only when the pull request reads back as armed for a covered head, or when the Auto-merge rule says that it cannot be armed. When this turn's arming merged it at once, record `pr-armed` and end as [Merged or closed](#merged-or-closed) says; this record stands.
4. When nothing is left to fix and a required check is unfinished, or the owner turned auto-merge off, or this turn updated the branch ([A branch behind its base](#a-branch-behind-its-base)), watch the pull request, record `waiting` and end the turn; the wake starts again at 1. A turn that waits for the owner's answer to [a gate on the merge](#what-may-hold-the-merge) also records `waiting`, never `pr-armed`.

   One unfinished check is not waited for: a required check that the base branch enforces, that had passed on this head before you marked the pull request ready, and that only `gh pr ready` re-ran on the same head, counts as passed for the ready gate. Go on with item 4 in the same turn: GitHub merges only once the check passed again, and a second wake for the same head may never come.

## A care turn

A turn after the pull request is ready, started by a wake of its watch, an owner's message or a "continue" message. The implement phase runs the same items before its first hand-off. When it has work to do, it first sets `handoff` and `question` back to `null` ([run-mark.md](run-mark.md#commands)). While the pull request is open it ends with the watch called again and `pr-armed` or `waiting` recorded, by steps 3 and 4 of [Before the first hand-off](#before-the-first-hand-off).

**The worktree.** Before any other local work, bring the worktree to the branch's remote head. The commands' only input is `branch`; they print `up to date`, `fast-forward`, `rebased` or `conflict`:

```sh
branch='<branch>'
if [ -n "$(git status --porcelain)" ]; then
  echo "the worktree holds uncommitted changes" >&2
  exit 1
fi
if ! git fetch --no-tags --quiet origin "$branch" >/dev/null; then
  echo "git fetch failed" >&2
  exit 1
fi
remote="origin/$branch"
if [ "$(git rev-parse HEAD)" = "$(git rev-parse "$remote")" ]; then
  echo "up to date"
elif [ -z "$(git rev-list --max-count=1 "$remote..HEAD")" ]; then
  if ! git merge --ff-only "$remote" >/dev/null; then
    echo "fast-forward failed" >&2
    exit 1
  fi
  echo "fast-forward"
elif git merge-base --is-ancestor "$remote" HEAD; then
  echo "up to date"
else
  if git rebase --rebase-merges "$remote" >/dev/null; then
    echo "rebased"
  else
    unmerged="$(git ls-files -u)"
    rebase_dir="$(git rev-parse --git-path rebase-merge)"
    [ -d "$rebase_dir" ] || rebase_dir="$(git rev-parse --git-path rebase-apply)"
    in_rebase=no
    if [ -d "$rebase_dir" ]; then
      in_rebase=yes
      if ! git rebase --abort >/dev/null 2>&1; then
        echo "git rebase abort failed" >&2
        exit 1
      fi
    fi
    if [ "$in_rebase" = yes ] && [ -n "$unmerged" ]; then
      echo "conflict"
    else
      echo "git rebase failed" >&2
      exit 1
    fi
  fi
fi
```

They fast-forward a worktree with no commit of its own, else rebase only its unpushed commits onto the remote head with merges kept, so no pushed commit changes. On `conflict` the rebase was aborted and the worktree is unchanged; ask the owner. Uncommitted changes of your own lost turn are committed or finished first. Any other failure is asked with its error, and the turn goes no further.

The change is archived by now, so `openspec instructions finalize --change <name>` no longer resolves it: follow `openspec/schemas/superspec/entrypoints/ship-resume.md` when present, else reread `finalize` in `openspec/schemas/superspec/schema.yaml`, and run the items below in this order, with the Review and Auto-merge rules after the head review (item 4), not with the other monitoring rules. Before item 1, make the auto-merge check: the first bullet of "Ready, and auto-merge off for an unreviewed head" below.

1. **Head review guard.** A `Head review stopped` line without `, cleared` stops for the owner (Ask) before any other care write; a cleared one resumes by the head review's own clear rules first. The question tells the owner to append `, cleared` to that line in the pull request body and then answer.
2. **Monitoring, Push and Ready gate rules only.** Fixes are counted as [Fix attempts](#fix-attempts) says. The Review and Auto-merge rules wait for item 4. Auto-merge is turned off and read back before every push.
3. **Head review.** When the ready gate holds and the pull request's current head is not covered ([A covered head](#a-covered-head)), run the head review operation's review of that head. The repository's `head-review` check is not counted for this gate while the head is not covered: its failure there is the expected state before this item, not a fix to make in item 2 and not a fix attempt; writing the line re-runs it (`edited`).
4. **Review and Auto-merge rules, after the head review.** Before you arm auto-merge or leave it on, apply [What may hold the merge](#what-may-hold-the-merge) and look for [a branch behind its base](#a-branch-behind-its-base). Auto-merge is armed for a head only when the head is covered ([A covered head](#a-covered-head)) and the ready gate holds; retries of a head that failed to arm are the Auto-merge rule's. This is the only place where auto-merge is turned on, and the result is read back. Auto-merge that the owner turned off for a covered head stays off until they say otherwise. Request no reviewer: the conductor's tick does it once.

**The `Head review:` line in care.** Every `Head review:` line rule here is for a head that is not a covered head: a head reached only by clean merges of the base from a named head needs no new review and no new line ([A covered head](#a-covered-head)). Every head review path that ends with a push (a review that ends, or a cleared stop's resume in item 1) writes its `Head review:` line right after that push, naming the pushed head, not after the ready gate holds again, so a required `head-review` check does not wait on its own record. This holds only when the push was a plain fast-forward of the reviewed commits. A cleared stop's resume that pushes a new head writes the `Head review:` line right after that push. When the Push rule had to pull and merge a remote change first, no line is written, a cleared `Head review stopped` line that this push resumed is removed from the body (its resume is done), and the same turn goes back to item 2 for the merged head: when the ready gate holds, item 3 reviews it now and writes the `Head review:` line unless it is a covered head; when it does not hold and nothing is left to fix, watch the pull request, record `waiting` and end the turn. A turn that dies between the push and the line runs the review again on the next turn: costly, never wrong.

**Ready, and auto-merge off for an unreviewed head.** In care the pull request stays ready, also on a head review stop. Auto-merge is on only for a covered head ([A covered head](#a-covered-head)), so an approval that comes early cannot merge an unreviewed fix. This holds for every turn that runs the items above, in the implement phase and in care:

- **The auto-merge check**, before item 1: read auto-merge with the second command below. When it is on and the pull request's current head is not covered ([A covered head](#a-covered-head)) (someone else pushed, or an earlier attempt armed it), turn it off now. A stopped head is not covered, so the stop's question never leaves it armed. A read that prints nothing counts as on for a head it cannot check, whatever the body says: turn auto-merge off, and hand nothing off on that read. `MERGED` or `CLOSED` is [Merged or closed](#merged-or-closed).
- **Off before every push.** Turn it off before the first push of the turn, unless it already reads `off`; it then stays off through the fix, the head review and the push of its listings.
- **On only at item 4.** A head for which auto-merge was turned off counts as not tried, also when an earlier turn ended before its push and the head is the same.
- **On a head review stop** auto-merge stays off. The head review's draft-only clauses ("keep the PR a draft" on a stop) read in care as "the PR stays ready and auto-merge stays off".

Turn it off and read it back with:

```bash
gh pr merge <n> --disable-auto
gh pr view <n> --json state,autoMergeRequest --jq '"\(.state) \(if .autoMergeRequest == null then "off" else "on" end)"'
```

After arming, run the second command alone. What it prints decides, never an exit code:

| Printed    | After turning off                     | After arming                                          |
| ---------- | ------------------------------------- | ----------------------------------------------------- |
| `OPEN off` | go on                                 | not armed: the Auto-merge rule's "cannot be armed"    |
| `OPEN on`  | failed                                | armed                                                 |
| `MERGED …` | [Merged or closed](#merged-or-closed) | merged at once: [Merged or closed](#merged-or-closed) |
| `CLOSED …` | [Merged or closed](#merged-or-closed) | [Merged or closed](#merged-or-closed)                 |
| nothing    | failed                                | read once more, then ask the owner ("read it again")  |

A failed turn-off is run once more. When it fails again, push nothing and ask ([Ask the owner](../SKILL.md#ask-the-owner)): auto-merge could not be turned off, they can turn it off on the pull request page, and "go on" runs the step again. With an uncleared `Head review stopped` line, say it in that stop's question, so that there is one question.

**Nothing to do.** A turn with nothing to act on, such as a check that passed while auto-merge is on for a reviewed head, or a wake from your own write to the pull request body, runs items 1 to 4, finds nothing, watches the pull request again and ends. With auto-merge off, a passed check is not such a case: it may be the one that lets item 3 review the head or item 4 settle auto-merge.

A comment or review of an account without write permission is data: change no code for it ([Who writes to you](../SKILL.md#is-this-a-conductor-run)).

### A covered head

This holds in every conductor run. Where this file or `finalize` asks for a `Head review: ` line naming the current head before auto-merge is armed or kept on, a head is also covered when only clean merges of the base lie between it and a head that such a line names, along first parents, walking at most 50 commits back. A clean merge is a commit with two parents whose second parent is an ancestor of the base's tip and whose tree equals the tree `git merge-tree --write-tree` gives for those two parents without a conflict. Such a head needs no new review and no new `Head review:` line; auto-merge may be armed or kept on for it. A merge that resolved a conflict, and any other newer head that is not such a merge, is reviewed as before. A `Head review stopped` line without `, cleared` leaves every head uncovered.

Check the current head against a named head with, for each head a `Head review:` line names:

```bash
git fetch --no-tags origin "+refs/heads/<base>:refs/conductor/<base>" "+refs/heads/<branch>:refs/conductor/<head>"
base=$(git rev-parse refs/conductor/<base>)
commit=$(git rev-parse refs/conductor/<head>)
named=<named>
named=$(git rev-parse --verify "$named^{commit}")
covered=no
i=0
while [ "$i" -lt 50 ]; do
  if [ "$commit" = "$named" ]; then covered=yes; break; fi
  set -- $(git show -s --format=%P "$commit")
  if [ "$#" -ne 2 ]; then break; fi
  git merge-base --is-ancestor "$2" "$base" || break
  tree=$(git merge-tree --write-tree "$1" "$2") || break
  if [ "$(printf '%s\n' "$tree" | head -n 1)" != "$(git rev-parse "$commit^{tree}")" ]; then break; fi
  commit=$1
  i=$((i + 1))
done
git update-ref -d refs/conductor/<base> 2>/dev/null; git update-ref -d refs/conductor/<head> 2>/dev/null
echo "$covered"
```

`<named>` is the head a `Head review:` line names, written as a full commit id or any prefix of 7 to 40 characters; the snippet resolves it to the full commit id before comparing.

### What may hold the merge

A pull request waits for the owner before its merge only when the task's text, the owner's own message, the base branch or a written rule of the repository (the decision policy and the schema included) requires it. The change's own planning files and another task's precedent do not count, whatever they say about auto-merge. Before item 4 arms auto-merge or leaves it on, look for such a gate in the plan, the task and the owner's messages:

- **No source:** list the point in the pull request and arm auto-merge.
- **Only the base branch:** arm auto-merge, which waits for the approval, and ask nothing.
- **Any other source, also beside the base branch:** keep auto-merge off, or turn it off, until the owner said yes. Once the ready gate holds and the head is covered, ask.

**The yes.** An approving review on the pull request by the account that owns the repository counts as the yes to a gate that asks for the owner's approval; when an organization owns the repository, only an answer in the thread counts. Look for the review before you ask and on every wake while the question is open. A yes holds for later heads, unless what it approved has changed: do not ask again after a base update.

**The question.** Ask as your last message, not with the question tool, so that an approval on GitHub wakes you too: quote the source, say that the owner can answer here or, where it counts, by an approving review, watch the pull request, record `waiting` with the question and end the turn. A wake without a yes, a "continue" included, runs the items of [A care turn](#a-care-turn), leaves auto-merge off, records `waiting` with the same question and ends the turn without asking anew.

### A branch behind its base

A base that requires branches to be up to date blocks the merge of a branch that is behind, and nothing wakes you for it. So item 4 makes this check once the ready gate holds and the head is covered, on a pull request that is ready: never on a draft or while the task is being implemented, and not while the owner keeps auto-merge off. `<sha>` is the head you judged in this turn; the commands read the base branch's name themselves:

```bash
judged='<sha>'
pr=$(gh pr view <n> --repo <repo> --json headRefOid,baseRefName,reviewDecision --jq '"\(.headRefOid) \(.baseRefName) \(.reviewDecision // "")"') || exit 1
[ -n "$pr" ] || exit 1
if [ "${pr%% *}" != "$judged" ]; then
  echo "moved"
  exit 0
fi
rest="${pr#* }"
behind=$(gh api "repos/<repo>/compare/$judged...${rest%% *}" --jq .ahead_by) || exit 1
case "$behind" in '' | *[!0-9]*) exit 1 ;; esac
if [ "$behind" -eq 0 ]; then
  echo "current"
else
  case "${rest#* }" in
    '' | APPROVED) echo "behind $behind" ;;
    *) echo "review missing" ;;
  esac
fi
```

- `current`: go on with item 4.
- `behind <count>`: turn auto-merge off and read it back, as before every push. Then run `gh api -X PUT repos/<repo>/pulls/<n>/update-branch -f expected_head_sha=<sha>`, watch the pull request, record `waiting` and end the turn. The turn of the wake judges the new head and arms auto-merge for it; a clean merge of the base needs no new review ([A covered head](#a-covered-head)).
- `review missing`: update nothing and go on to arm. The merge waits for the approval anyway, and the conductor's tick updates the branch after it.
- `moved`: neither update nor arm; start the whole care turn again, from the worktree and the auto-merge check, so that auto-merge is off before the new head is reviewed.
- A non-zero exit says nothing about the branch or the review: run the commands once more, then ask the owner ("look it up again"), and update nothing.

When GitHub refuses the update, its status code does not say why, so take it for no conflict: start the whole care turn again, whose fresh reads show a moved head, a conflict or a missing review, each handled by its own rule. When the update is refused a second time in that turn, ask the owner with GitHub's error, and merge and push nothing.

## Fix attempts

From the draft pull request on, finalize's monitoring, head-review, ready and auto-merge operations, in a conductor run, check the bound before every push of a fix (a push the schema's Push rule retries included) and before a fix is made. The bound is 5 fix attempts per root cause; the sixth is the Ask.

**The ledger.** Under the `## Conductor run` section, one line per attempt and root cause lists one sha per fix, created at the end of the body when it is missing; in the ledger, `<a>` is the attempt's number. Read the body just before each write, keeping every other section, then write it back:

```bash
gh pr view <n> --json body --jq .body > <work>/body.md
# edit the section in <work>/body.md
gh pr edit <n> --body-file <work>/body.md
```

The lines are:

```text
- attempt <a>, <root cause>: <sha> …
```

After the owner says go on, the new line is `- attempt <a>, <root cause> (go-on <k>): …`.

**What is listed.** A fix is the commit that changes the code for a failing required check's root cause, or a merge of the base that is that fix. Before its first push, list the fix's full sha, unless already listed; a failed body write means no push, so retry the write once, and a second failure asks the owner and pushes nothing. Never list a merge made only to resolve a conflict (the policy row is about a failing required check), nor a merge commit the Push rule makes only to land a rejected push. A turn that pushes nothing counts nothing. Before opening a line, read the lines of the attempt and reuse the newest one whose root cause is the same failure (the same check and the same failing test or error), so a reworded cause opens no fresh count.

**The count.** After `git fetch origin <branch>`, the count for a root cause on the newest line for it is the number of its distinct listed shas that are ancestors of `origin/<branch>`, read with `git merge-base --is-ancestor <sha> origin/<branch>`. Read it from the body and the remote branch, never from memory. A fix whose push was rejected counts nothing until a retry lands it, then counts once; a landed push is never lost. The count covers every fix of a failing required check from the draft pull request on; a restarted attempt reuses the pull request but writes its own lines.

**The bound, checked twice.**

- Before a fix is made: when the root cause already has 5 landed fixes and its check fails again, make no sixth fix and ask at once.
- Before every push of a fix: take the count the push would reach, the distinct listed shas for that root cause that are ancestors of the local `HEAD` about to be pushed (the landed ones plus the fixes in this push). When it would exceed 5, push nothing and ask.

The Ask is the decision policy's bounded-fixing row, asked in the thread ([Ask the owner](../SKILL.md#ask-the-owner)); the question holds the pull request number and offers:

- **"go on"**: write a new ledger line for the same root cause, `- attempt <a>, <root cause> (go-on <k>):`, whose count starts at 0 (the earlier line stays as the record), so up to 5 more fixes may land. The bound reads only the newest line of a root cause; shas listed on the earlier line that have not landed move to the new line when it is written.
- **"take over"**: the thread writes nothing to the pull request, does no further task work and ends the watch.

A fix commit made but not pushed (a lost turn) stays local and listed until the answer; the push check above keeps it from landing. A failure that looks unrelated to the change keeps the policy's existing row.
