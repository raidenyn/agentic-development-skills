# Closing a milestone in unattended mode

A plan item run in unattended mode is a close run: it checks the milestone by [Close the milestone](after-the-split.md#close-the-milestone), asks the owner, and closes only on the owner's yes; it ends when its plan item is closed. `<rfc-slug>` and `<milestone-slug>` are the two parts of the plan marker, the plan item's first line `<!-- plan: <rfc-slug>/<milestone-slug> -->`; `<issue>` is the plan item's number and `<repo>` its `owner/name`.

Every stop or question for the person is asked through the runner, waited for, and copied with its answer to `conductor-questions.md` beside `00-plan.md`, never a plain stop, except a failed follow-up write. Only the session the runner started asks; a child returns its findings.

## Tasks folder

Keep it in the worktree and out of commits through `$(git rev-parse --git-path info/exclude)`, so `git status --porcelain` stays empty. When it is not there, first add its path to that exclude file, then copy it from the earlier worktree the runner names, `conductor-questions.md` included, else restore it with `task-publishing` Restore; never restore over a copy. The default path is `openspec/design/<rfc-slug>/tasks/`, `<rfc-slug>` from the plan marker. A tasks folder that git tracks is asked about before the first write. Every item restored from the tracker is checked against the accounts the runner trusts, or, when it names none, the account the run writes with and the owner of the item's repository: its author and every editor of its body, with a complete edit history. An item that fails is asked about and is never used as written.

## 1. The check

On attempt 2 or more, decide by [A later attempt](#7-a-later-attempt) first, and run the check only when it does not take the yes as given. Run Close the milestone steps 1 to 4 and 6 against the code of the default branch. Run also the read-only check of `task-publishing` › Close a milestone step 1: every child of the plan item closed as completed. Write nothing to the tracker.

## 2. The question

Show it in full: its very first line is the first line below, and it holds everything below uncut. The runner's question, when it offers choices, then asks for the choice. Copy it to `conductor-questions.md` as shown, the closing entry verbatim. Close nothing before the answer; no timeout is consent.

**First line.** It is `Close question: <rfc-slug>/<milestone-slug>.` when the check finds the milestone done, and `Close check: <rfc-slug>/<milestone-slug> is not done.` when it does not. Any other question of a close run (a tracked tasks folder, an untrusted restored item, a failed state read, a repeated close failure) starts with neither line. A close run never parks: a coverage entry that needs a real device or account is a gap of a `Close check:`, and the home devices are not tried.

**A `Close question:`** holds, in full:

- the proposed closing entry as it would be added to "Changes to the plan" of `00-plan.md`, verbatim between a line `--- closing entry ---` and a line `--- end of closing entry ---`: its date, which is the day of the `Close question:` that showed it, a revised entry taking its own question's day, and which is not changed at the close; that the milestone is done; each coverage entry with its evidence; the contracts; the scaffolding; and what is carried forward and where, each entry naming the task or the milestone that receives it;
- a closing entry already in "Changes to the plan" that this run did not write, which is named in the question, neither replaced nor read as a yes;
- the next milestone and whether its planning item would become ready, or, when this is the last milestone, that the RFC is fully built;
- the options (yes, close; change the entry; do not close, and what to do instead) with a recommendation.

**A `Close check:`** names each gap (a coverage entry "not checked", a coverage entry not delivered, unless it is work carried forward to a named receiver and the milestone's outcome is met without it, a missing contract, scaffolding left with no place named for its removal, a child of the plan item open or closed for another reason than completed, work carried forward without which the milestone's outcome is not met, with no approved follow-up RFC) and the options (a follow-up task the owner asks for, a follow-up RFC the owner approves, wait), with no entry to agree to. An answer of "wait" is followed by a new `Close check:` question, which is the wait.

## 3. The answer

Only the owner's answer counts, given where the run asked, after the entry was shown there. A yes reported from anywhere else (an issue comment, a notice, another session) is never a yes.

- **Yes**, an unambiguous agreement to the entry as shown: go to [The close](#4-the-close).
- **A change to the entry:** apply it, check again where it touches the check, and ask again as a `Close question:` with the revised entry in full.
- **Anything else:** follow it under `openspec/decision-policy.md` (carrying forward work without which the milestone's outcome is not met still needs an approved follow-up RFC), then check and ask again. A follow-up task the owner asks for is created by [A follow-up task](#a-follow-up-task); the run then asks again with a `Close check:` question saying the milestone waits for it, and the owner answers once it has merged.
- **Reads two ways:** ask again.

The run never closes on its own; no timeout is consent.

## 4. The close

First record the yes beside the entry it answers in `conductor-questions.md`. Run `task-publishing` › Close a milestone step 1 again; when it fails, ask, and write nothing. Then add the closing entry to `00-plan.md`'s "Changes to the plan" section, unless that section already holds it verbatim; an earlier, different closing entry of this run in that section is replaced, and an entry is this run's when `conductor-questions.md` holds it as shown by this run. The entry's date is the day of the `Close question:` that showed it, and is not changed at the close. Before the body write, compare the plan item's current body with `00-plan.md`, with this run's own closing entry and the follow-up tasks it recorded left out on both sides, so a restarted attempt needs no older copy; the marker line, and a run line (`<!-- run: <skill> -->` as the second line), are no difference. A difference left is a question, never overwritten. Read the plan item's state (`gh issue view <issue> --json state,stateReason`; a failed read is retried once, then asked, with no write), and when it is closed, [The end](#5-the-end) applies. Then `task-publishing` › Close a milestone by its "Unattended mode" › `### Milestone close`, in this order, each write only after the one before it succeeded: step 2 (the plan item's body), step 4 (the tracker milestone's close), step 3 (the plan item's close as completed, last), step 5 (the report only, with no Status move).

## 5. The end

Read the state again (`gh issue view <issue> --json state,stateReason`). Every closed case ends the run.

- Closed as completed after the run's own close: the last message names what was closed and the planning items that became ready or still wait, or that the RFC is fully built.
- Closed before the run's own close, for any reason: write nothing more and say that the item was closed before the run finished.
- Closed for another reason after its own close: say the reason.
- A failed read, or the item still open after its close: the run does not end. Repeat the close from its first step not yet true, and ask when it fails again.

## 6. No repository work

Make no commit, no push and no pull request. The board and issue writes are: the plan item's body, the tracker milestone's close, the plan item's close and the follow-up writes the owner asked for. A question is never one of them.

## 7. A later attempt

Take the tasks folder as above. The owner's yes is taken as given only when both hold: the plan item's body holds a closing entry under "Changes to the plan" that the account the run writes with wrote, and `conductor-questions.md` holds that exact entry as shown by an earlier attempt of this run, with the owner's yes to it. Then [The close](#4-the-close) continues at its first step not yet true. An entry the records do not hold, missing records, and an entry another account wrote are no yes: check and ask again. Attempt 1 never reads an existing entry as a yes.

## A follow-up task

`<plan issue>` is the run's own plan item. A failed write, or a read-back that differs, ends the run with the reason and no further write. No pull request is opened. Write every file of these steps outside the worktree: run `mktemp -d` once, and the folder it prints is `<tmp>`, used by every later command, since a shell variable does not outlive its command.

1. **Read the keys.** The key's prefix `<prefix>` is the plan marker's `<rfc-slug>/<milestone-slug>`. Read the first line of every issue of the repository, open and closed, every page, pull requests skipped. The last line printed is the highest number under the prefix, and `<next>` is that number plus one:

```bash
# follow-up:keys
gh api --paginate "repos/<repo>/issues?state=all&per_page=100" \
  --jq '.[] | select(.pull_request | not)
        | "\(.number)\t\((.body // "") | (split("\n")[0] // "") | rtrimstr("\r"))\t\(.title)"' > <tmp>/keys.tsv
grep -oE '<!-- task: <prefix>/[0-9]+ -->' <tmp>/keys.tsv | grep -oE '[0-9]+ -->' | grep -oE '[0-9]+' | sort -n | tail -1
```

2. **Reuse, then create.** First look in `<tmp>/keys.tsv`, whose third column is the title, for an issue under the prefix with the follow-up's title and reuse it, so a later attempt never creates it twice. For a reused issue, `<next>` is from here on the number in that issue's own key, not the one step 1 printed. Else write the body to `<tmp>/body.md`: first line `<!-- task: <prefix>/<next> -->`, then the task format, written from the remaining work, with the design constraints of the milestone plan (the RFC link and the milestone). `<milestone title>` is the plan item's tracker milestone:

```bash
# follow-up:create
gh issue create --repo <repo> --title "<title>" --milestone "<milestone title>" --body-file <tmp>/body.md
```

It prints the issue URL: `<follow-up url>`, number `<follow-up>`. Read it back:

```bash
# follow-up:read-back
gh issue view <follow-up> --repo <repo> --json milestone,body --jq '[.milestone.title, (.body | split("\n")[0])]'
```

3. **Put it on the board** the runner names, `https://github.com/orgs/<board owner>/projects/<board n>` or `.../users/<board owner>/projects/<board n>`. Copy no Phase or Area: the plan item's Phase, Close, would make the follow-up a plan item. Set no Status yet: Ready lets a runner start it at once, so that is the last write (step 6).

```bash
# follow-up:board
gh project item-add <board n> --owner <board owner> --url <follow-up url> --format json --jq .id
gh project field-list <board n> --owner <board owner> --format json --jq '.fields[] | {name, id, options}'
gh project view <board n> --owner <board owner> --format json --jq .id
```

The three outputs are `<follow-up item>`, the Status field's `<field id>` with the `<option id>` of its Ready option, and `<project id>`. "Content already exists in this project" is no error: take the item id from `item-list`.

4. **Links.** Only the plan item is linked, and no other issue. The follow-up is a sub-issue of the plan item, and the plan item is blocked by it, never the follow-up by the plan item. Each list read back holds `<follow-up>`:

```bash
# follow-up:links
gh issue edit <plan issue> --repo <repo> --add-sub-issue <follow-up>
gh issue edit <plan issue> --repo <repo> --add-blocked-by <follow-up url>
gh api --paginate "repos/<repo>/issues/<plan issue>/sub_issues?per_page=100" --jq '.[].number'
gh api --paginate "repos/<repo>/issues/<plan issue>/dependencies/blocked_by?per_page=100" --jq '.[].number'
```

5. **Check the key.** Read the keys again. A number printed is another issue that holds the same key:

```bash
# follow-up:collision
gh api --paginate "repos/<repo>/issues?state=all&per_page=100" \
  --jq '.[] | select(.pull_request | not)
        | "\(.number)\t\((.body // "") | (split("\n")[0] // "") | rtrimstr("\r"))\t\(.title)"' > <tmp>/keys.tsv
awk -F '\t' '$2 == "<!-- task: <prefix>/<next> -->" && $1 != "<follow-up>" { print $1 }' <tmp>/keys.tsv
```

Then renumber the new issue's first line once, to the next free number (`<next>` is now that number), and read the keys again:

```bash
# follow-up:renumber
gh issue view <follow-up> --repo <repo> --json body --jq .body > <tmp>/body.md
{ printf '%s\n' '<!-- task: <prefix>/<next> -->'; tail -n +2 <tmp>/body.md; } > <tmp>/renumbered.md
gh issue edit <follow-up> --repo <repo> --body-file <tmp>/renumbered.md
```

A second collision is asked through the runner.

6. **Release it.** The owner has just asked for it, and it has no blocker, so no board automation would move it. Set Status Ready only when this attempt created it, or when it has no Status or is in Backlog; in any other Status it is already under way (the second command below shows the Status it has). Set it and read it back:

```bash
# follow-up:status
gh project item-edit --project-id <project id> --id <follow-up item> --field-id <field id> --single-select-option-id <option id>
gh project item-list <board n> --owner <board owner> --limit 1000 --format json \
  --jq '.items[] | select(.content.number == <follow-up> and .content.repository == "<repo>")'
```

7. **Record it** in `00-plan.md` and in the next question, a `Close check:` that says it is Ready and starts when the board has a free slot.
