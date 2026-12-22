# Care for the pull request on GitHub

The care steps that `../SKILL.md` › Hand-offs points to, for a GitHub pull request in a conductor run: what the implement phase does before its `done`, a care turn, and the count of fixes. Without the run mark, none of this applies: a hand-started session writes no `## Conductor run` section and waits on the pull request by its host's own means.

The fixes, the ready gate, the head review and auto-merge are the schema's: follow `openspec/schemas/superspec/entrypoints/ship-resume.md` when present, else reread `finalize` in `openspec/schemas/superspec/schema.yaml`, for the monitoring, head-review, ready and auto-merge operations. This file names those rules and adds only what a conductor run adds. `<repo>` is the `owner/name` and `<issue>` the number of `Issue`; `<branch>` is the branch of `Branch`; `<n>` is the pull request's number; `<a>` is the attempt's number; `<work>` is a folder made by `mktemp -d`; `<sha>` is 40 characters. The run mark holds `issue`, `launchKey` and `attempt`, so a compacted context takes them from there.

**The pull request.** The worktree check pins the branch to `Branch`, so `git branch --show-current` is the head filter. Look it up with:

```bash
gh pr list --repo <repo> --head <branch> --state all --json number,state,isDraft,isCrossRepository,closingIssuesReferences,body
```

Keep the pull requests that are not cross-repository and whose `closingIssuesReferences` hold the task's issue. The one open match is the task's pull request; with none open, it is the merged or closed one the care message names, or, in a turn with no care message, the merged or closed one whose head commit (`gh pr view <n> --repo <repo> --json headRefOid`) the branch holds. A failed lookup is retried once; a second failure, or several open matches, returns `question` ([Ask the owner](../SKILL.md#ask-the-owner): "look it up again"), so a fix is never dropped silently.

### Merged or closed

When the task's pull request merged or closed, the turn writes nothing more on GitHub and returns `done` with the pull request's head.

## Before the implement phase ends

The implement phase hands off only with auto-merge settled. On an open, ready pull request, also one an earlier attempt armed:

1. Make the auto-merge check of [A care turn](#a-care-turn) first, before the `Head review stopped` guard.
2. Auto-merge is on for a covered head ([A covered head](#a-covered-head)): the phase may end.
3. Otherwise run items 1 to 4 of [A care turn](#a-care-turn), also when a `Head review:` line names the current head or a clean merge of the base covers it. A failed check, a conflict or a comment that came meanwhile is then fixed by item 2.
4. Record `step-done` and return `done` only when the pull request reads back as armed for a covered head, when this turn's arming merged the pull request at once, or when the Auto-merge rule says that it cannot be armed.
5. When nothing is left to fix and a required check is unfinished, return `waiting` for `checks`; the turn of the continue message starts again at 1.

## A care turn

A care turn is started by a care message of the run and differs from these items as [workflow-run.md](workflow-run.md#care-turns) says. The implement phase runs the same items before it ends. Neither calls a pull request watch.

The change is archived by now, so `openspec instructions finalize --change <name>` no longer resolves it: follow `openspec/schemas/superspec/entrypoints/ship-resume.md` when present, else reread `finalize` in `openspec/schemas/superspec/schema.yaml`, and run the items below in this order, with the Review and Auto-merge rules after the head review (item 4), not with the other monitoring rules. Before item 1, make the auto-merge check: the first bullet of "Ready, and auto-merge off for an unreviewed head" below.

1. **Head review guard.** A `Head review stopped` line without `, cleared` stops for the owner (Ask) before any other care write; a cleared one resumes by the head review's own clear rules first. The question tells the owner to append `, cleared` to that line in the pull request body and then answer.
2. **Monitoring, Push and Ready gate rules only.** Fixes are counted as [Fix attempts](#fix-attempts) says. The Review and Auto-merge rules wait for item 4. Auto-merge is turned off and read back before every push.
3. **Head review.** When the ready gate holds and the pull request's current head is not covered ([A covered head](#a-covered-head)), the head review operation's review of that head. The repository's `head-review` check (the hooked-rules check its guidance asks owners to make required) is not counted for this gate while the head is not covered: its failure there is the expected state before this item, not a fix to make in item 2 and not a fix attempt; writing the line re-runs it (`edited`).
4. **Review and Auto-merge rules, after the head review.** Auto-merge is armed for a head only when the head is covered ([A covered head](#a-covered-head)) and the ready gate holds; retries of a head that failed to arm are the Auto-merge rule's. This is the only place where the implement phase turns auto-merge on, and it reads the result back; in a care turn the run turns it on, not the thread.

**The `Head review:` line in care.** Every `Head review:` line rule here is for a head that is not a covered head: a head reached only by clean merges of the base from a named head needs no new review and no new line ([A covered head](#a-covered-head)). Every head review path that ends with a push (a review that ends, or a cleared stop's resume in item 1) writes its `Head review:` line right after that push, naming the pushed head, not after the ready gate holds again, so a required `head-review` check does not wait on its own record. This holds only when the push was a plain fast-forward of the reviewed commits. A cleared stop's resume that pushes a new head writes the `Head review:` line right after that push. When the Push rule had to pull and merge a remote change first, no line is written, a cleared `Head review stopped` line that this push resumed is removed from the body (its resume is done), and the same turn goes back to item 2 for the merged head: when the ready gate holds, item 3 reviews it now and writes the `Head review:` line unless it is a covered head; when it does not hold and nothing is left to fix, the implement phase returns `waiting` for `checks`, and a care turn returns `done` when only checks of the pushed head are missing. A turn that dies between the push and the line runs the review again on the next turn: costly, never wrong.

**Ready, and auto-merge off for an unreviewed head.** In care the pull request stays ready, also on a head review stop. Auto-merge is on only for a covered head ([A covered head](#a-covered-head)), so an approval that comes early cannot merge an unreviewed fix. This holds for every turn that runs the items above, in the implement phase and in care:

- **The auto-merge check**, before item 1: read auto-merge with the second command below. When it is on and the pull request's current head is not covered ([A covered head](#a-covered-head)) (someone else pushed, or an earlier attempt armed it), turn it off now. A stopped head is not covered, so the stop's question never leaves it armed. A read that prints nothing counts as on for a head it cannot check, whatever the body says: turn auto-merge off, and hand nothing off on that read. `MERGED` or `CLOSED` is [Merged or closed](#merged-or-closed).
- **Off before every push.** Turn it off before the first push of the turn, unless it already reads `off`; it then stays off through the fix, the head review and the push of its listings.
- **On only at item 4**, and in a care turn not at all. A head for which auto-merge was turned off counts as not tried, also when an earlier turn ended before its push and the head is the same.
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

A failed turn-off is run once more. When it fails again, push nothing and return `question` ([Ask the owner](../SKILL.md#ask-the-owner)): auto-merge could not be turned off, they can turn it off on the pull request page, and "go on" runs the step again. With an uncleared `Head review stopped` line, say it in that stop's question, so that there is one question.

**Nothing to do.** A turn with nothing to act on, such as a check that passed while auto-merge is on for a reviewed head, runs items 1 to 4, finds nothing and returns its result. With auto-merge off, a passed check is not such a case: it may be the one that lets item 3 review the head or item 4 settle auto-merge.

Trusted input is as today ([Rules](../SKILL.md#rules)).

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

The Ask is the decision policy's bounded-fixing row, returned as `question` ([Ask the owner](../SKILL.md#ask-the-owner)); its text holds the pull request number and offers:

- **"go on"**: write a new ledger line for the same root cause, `- attempt <a>, <root cause> (go-on <k>):`, whose count starts at 0 (the earlier line stays as the record), so up to 5 more fixes may land. The bound reads only the newest line of a root cause; shas listed on the earlier line that have not landed move to the new line when it is written.
- **"take over"**: the thread writes nothing to the pull request, does no further task work and returns `stopped` ([workflow-run.md](workflow-run.md#questions)).

A fix commit made but not pushed (a lost turn) stays local and listed until the answer; the push check above keeps it from landing. A failure that looks unrelated to the change keeps the policy's existing row.
