# Workflow run

The workflow path of `../SKILL.md`: a task thread driven turn by turn by the T3 workflow `project-conductor-task`, the run, instead of by a conductor thread. The mark's fields and commands are in [run-mark.md](run-mark.md).

## When this applies

An instruction whose field lines hold `Run: <run id>` and no `Conductor thread:` line is a workflow run. Once the mark is written, a mark holding `run` marks a workflow run, and a mark holding `conductorThread` a run of the conductor thread. A run of the conductor thread follows `../SKILL.md` and its other references unchanged, also after compaction, when no instruction lines are in context: a pull request wake in such a thread is routed as before. Elsewhere in this skill, "a conductor run" keeps its meaning, a worktree with the run mark, and so covers both kinds.

## What it replaces

In a workflow run the sections below replace these parts of the conductor-run protocol:

- the phase report after planning;
- the care part of Hand-offs › Apply, the care entry after arming, the care report line, and the care items and the watch of the hand-off;
- the `watch_pull_request` wait and the foreground `gh pr checks --watch` of Rules › Waiting; its rules on required checks still hold: no wait without a required check, and no wait for checks that are not required;
- the stops that wait for the owner, the owner question of the task's Start section, [Ask the owner](../SKILL.md#ask-the-owner) with its issue comments and label, and going on after the owner's answer;
- the owner question of a failed follow-up write;
- the telling apart and routing of messages in a conductor run ([care-github.md#routing](care-github.md#routing));
- in a restarted attempt, the watch, care entry and care report of the apply instruction (its handling of an archived change still holds), and the waiting of the clean-worktree check;
- the conductor run's care wait after its care items, the `item-closed` hand-off of item and close runs, and the refresh message's check for a reported plan.

As a general rule, every phase report, care report, care entry, pull request watch, foreground checks wait, owner question by issue comment, label or `waiting` hand-off, and wait for an owner's message in the thread is replaced by the matching step result.

Every other conductor-run rule holds, among them:

- the design approval of the task file, planning and implementing by the schema and `openspec/decision-policy.md`;
- [Park](ask-owner-github.md#park): try the home devices first, then return `question` with `parked`;
- the fix count in the pull request body ([care-github.md#fix-attempts](care-github.md#fix-attempts)) and its bound: at the bound, return `question` and push no further fix; a takeover there writes nothing to the pull request, since the takeover turn does no further task work;
- the rules on required checks above;
- the handling of an archived change in the apply instruction.

## Start

The start, planning and close instructions are each accepted by its `Run:` line and the host showing it as the run's message (role `system`), not a person's. A thread of attempt 2 or more may open with the apply instruction of [Restarted attempt](#restarted-attempt) instead; that instruction follows that section and never writes a `plan` mark. For a start, planning or close instruction, then:

1. `git branch --show-current` must print `Branch`.
2. On attempt 2 or more, `git status --porcelain` must print nothing, else stop plainly with the reason `the worktree holds uncommitted changes of an earlier attempt` (the clean worktree of Restarted attempt: clean worktree).
3. A planning or close instruction checks its skills as [item-run.md](item-run.md) step 2 or [close-run.md](close-run.md) step 1 says, before the mark.
4. Write the mark with `run`, by the command of [run-mark.md](run-mark.md) that starts `run='<Run>';`, with phase `plan`.

A failed check writes no mark and returns `stopped` with the reason. After the mark, a start instruction goes on as Hand-offs › Start says, up to the push of the planning files; the step result replaces the phase report. A planning or close instruction follows [Item runs](#item-runs) and its reference.

The apply instruction makes its branch and `Head` checks as Hand-offs › Apply says, then rewrites the mark with the same `run='<Run>';` command and phase `implement`, never with the command that writes `conductorThread`. A failed check returns `stopped`, with `step-stopped` recorded first, since the mark exists.

## Restarted attempt

The first message of a thread may be the apply instruction of an attempt of 2 or more, not only the start instruction. The planning or close instruction may be the first message too, as [Start](#start) says. The apply instruction makes the branch and clean-worktree checks of [Start](#start), and its `Head` must be the branch's remote head, from `git ls-remote origin refs/heads/<Branch>`. Its `Change folder` is the change folder the branch adds, which may be under `openspec/changes/archive/`: read the change there, unarchive nothing, plan again nowhere, add no change folder, and follow `openspec/schemas/superspec/entrypoints/ship-resume.md` when present, else resume `finalize` of the schema at its first step that is not done. An open pull request of the branch that closes the issue is the task's one pull request.

The apply instruction writes the mark with phase `implement`, by the `run='<Run>';` command of [run-mark.md](run-mark.md); it never rewrites the mark with the command that writes `conductorThread`. That write replaces the mark an earlier attempt of the same issue left in the worktree, a smaller attempt number, and never matches it against this `Run:` line. Any other mark stops the thread and stays unchanged: one of this launch key that holds another `Run:`, one of another issue, or one of a later attempt. A failed check writes no mark, leaves an earlier attempt's mark as it is, and returns `stopped` with the reason; no `step-stopped` is recorded in an earlier attempt's mark, which is not this run's.

## Every agent step ends with one result

Every turn that is an agent step of the run (the start, apply, planning, close, care, answer and continue messages) ends with exactly one step result, given with `t3_submit_output`. The result rules at the end of the message hold the exact JSON; the four kinds are:

- `done`: `{"kind":"done","phase":"plan","head":"<sha>"}` when the planning files are pushed, `{"kind":"done","phase":"implement","head":"<sha>","pullRequest":"<url>"}` when the implement phase ends, `{"kind":"done","phase":"care","head":"<sha>"}` when a care turn ends, and `{"kind":"done","phase":"item"}` when an item run ends, the head being the pushed sha with all 40 characters;
- `question`: `{"kind":"question","text":"<the question>"}`, with `"parked":"<the reason of the Parked line>"` added for a parked task;
- `waiting`: `{"kind":"waiting","for":"<what you wait for>"}`;
- `stopped`: `{"kind":"stopped","reason":"<why>"}`.

When the mark exists, first record the hand-off of the result's kind: `step-done`, `step-waiting` or `step-stopped` by the record command of [run-mark.md](run-mark.md), and `step-question` by its command that starts `asked='<Question>';`. Record it just before the result is given. Without a mark (a stop before it is written), give the result and record nothing.

The run's engine sends two correction prompts: "Your turn ended without an accepted result… call `t3_submit_output` now" when a turn gave no result, and "The result you submitted does not fit: <reason>… call `t3_submit_output` again with a corrected result" when it rejected one. They carry no `Run:` line and still belong to the run. Answer one by recording the hand-off and submitting the result, with no other work.

Two turns return no result and record nothing: the turn that only signals a finished wait (see [No report and no watch](#no-report-and-no-watch)), and the reply to the fresh-session message. The turn of a refresh message ([Refresh](#refresh)) is a third: it returns no result and records nothing.

When the stop hook blocks a turn end, record the hand-off and, when no result was given in this turn, give the step result.

## No report and no watch

Send no phase report and no care report, make no care entry, and call no `watch_pull_request`.

- **Background work.** To wait for a background command or subagent of yours, return `waiting` for it. When all of that work has ended and its notice wakes the thread, only run the signal command of the result rules, `t3 workflow signal --workflow project-conductor-task --channel <channel> '<json>'`, copied with that turn's channel and JSON, and end the turn: no other work and no result. The run then sends a continue message.
- **Checks.** To wait for the pull request's checks, return `{"kind":"waiting","for":"checks"}`. The run watches them and sends a continue message.
- **End of implement.** The implement phase ends with `done` when the pull request is ready and auto-merge is armed or cannot be armed.
- **Care turns.** A care turn ([Care turns](#care-turns)) sends no care report and makes no care entry either.

## Questions

Ask the owner by returning `question`; never wait for the owner inside a turn. Post no question comment and change no label. Record the question:

1. In the mark, with the command of [run-mark.md](run-mark.md) that starts `asked='<Question>';`: it sets `handoff` to `step-question` and `question` to the question's short text.
2. In the change's brainstorm, as [Ask](ask-owner-github.md#ask) step 6 says.

Then return the `question` result. Where the decision policy says to ask as `task-run` says, a workflow run returns `question` as well. The issue copy and the label `blocked` that the policy's Ask row names for a conductor run are not made by the thread; the run makes them.

**Reset.** Every message of the run that starts task work (an answer, a continue message, the apply message) first sets `handoff` and `question` back to `null`, before the work. The answer and continue messages do it with the reset command of [run-mark.md](run-mark.md), the one that starts `reset=null;`; the apply message does it with its rewrite of the mark. A care message first sets both to `null` too, as [Care turns](#care-turns) says. Before that reset, a continue message is checked as the answer is (below): its `Run:` line equals the mark's `run` and its `Launch key:` line the mark's `launchKey`; when either differs, change nothing, the run mark included (record no hand-off), and return `stopped` with the reason.

**The answer.** Before changing anything, check that the answer message is the run's: its `Run:` line equals the mark's `run`, and its `Launch key:` line equals the mark's `launchKey`. When either differs, change nothing, the run mark included (record no hand-off), and return `stopped` with the reason. Otherwise reset the mark, and record the answer: add it to the question's brainstorm entry, as [Answer](ask-owner-github.md#answer) step 5 says. Post no answer comment and change no label. Then go on in the phase. When the answer says the owner took the task over, record the answer, do no further task work, record `step-stopped` and return `{"kind":"stopped","reason":"taken over"}`.

## Plain stops

A plain stop (a stop before the mark, a failed worktree check, a failed follow-up write) is returned as `{"kind":"stopped","reason":"<why>"}`, with `step-stopped` recorded first when a mark exists. Write nothing more.

## Only the run's messages

Do task work only on a message of the run: one whose `Run:` line equals the mark's `run` and that the host shows as the run's, not as a person's. The first message SHALL be accepted by its `Run:` line and the host showing it as the run's. It is the start, the planning or the close instruction or, in a thread of attempt 2 or more, the apply instruction of [Restarted attempt: apply instruction](#restarted-attempt). For either, the thread SHALL check its branch and, on attempt 2 or more, the clean worktree of "Restarted attempt: clean worktree" (when `git status --porcelain` prints anything, it stops plainly before the mark with the reason `the worktree holds uncommitted changes of an earlier attempt`), and for a first apply instruction also that `Head` is the branch's remote head; it then writes the mark with that `run`, with phase `plan` for a start, planning or close instruction and `implement` for an apply instruction. A failed check writes no mark, leaves an earlier mark as it is, and returns `stopped` with the reason; no `step-stopped` is recorded in an earlier attempt's mark.

- **A person's message**, also the owner's and also one that quotes a run's message, starts no task work: reply once that the owner controls this task from the board thread or the Workflows page, and end the turn with no result.
- **A host notice** that your waited work ended is handled as [No report and no watch](#no-report-and-no-watch) says.
- **The fresh-session message**, with its `Run:` and `Switch:` lines, is queued by the run's switcher, and the host may show it as a person's. Answer it by its form, whatever its role: reply `ready`, call no tool and give no result. The run confirms it from its side.
- **A refresh message** is accepted by its form, whatever its role, as [Refresh](#refresh) says; it is neither an instruction nor the owner's answer.

Where the agent's provider does not show a message's role, the `Run:` line, matched against the mark's `run` after the first message, is the only check.

## Care turns

A care message of the run starts a care turn in the same thread, in the phase `care`. It first sets `handoff` and `question` back to `null` with the reset command of [run-mark.md](run-mark.md), follows `openspec/schemas/superspec/entrypoints/ship-resume.md` when present, else rereads `finalize` in `openspec/schemas/superspec/schema.yaml`, brings its worktree to the branch's remote head before any other work, and then handles every case the message names by the items of [A care turn](care-github.md#a-care-turn), with the differences below. It sends no care report and calls no watch ([No report and no watch](#no-report-and-no-watch)).

**The worktree.** Before any other local work, bring the worktree to the remote head with this fence; `branch` is its only input, and it prints `up to date`, `fast-forward`, `rebased` or `conflict`:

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

It refuses to start when the worktree is dirty, and fails non-zero with the error on stderr when the fetch, the fast-forward or a rebase that is not a conflict fails, leaving the worktree unchanged. It fetches the branch, fast-forwards when the worktree has no commit of its own, and otherwise rebases only its unpushed commits onto the remote head with `--rebase-merges`, so local merges stay merges and no pushed commit changes; the branch is never merged into itself. On a conflict it aborts the rebase, leaves the worktree unchanged and prints `conflict`; return a `question` about the conflict, as [Questions](#questions) says, with nothing pushed. On any such non-zero failure return a `question` with the error, as [Questions](#questions) says, and do not go on.

**Auto-merge.** The care turn turns auto-merge off, and reads it back, before its first push and when it finds it on for a head that is not covered ([A covered head](care-github.md#a-covered-head)). It never turns auto-merge on: the run does. It writes no entry line; the fix attempts and their bound, the ready gate, the head review with its `Head review:` line and the trust rule for comments hold as written in [care-github.md](care-github.md).

**The result.** Return `done` with the remote head, `{"kind":"done","phase":"care","head":"<40-char>"}` (the remote head with all 40 characters), only when no fix and no review result is left unpushed. When the ready gate does not hold yet only because checks of the pushed head still run, return `done` and do not wait for them. A `question`, `waiting` or `stopped` result is given as [Questions](#questions) and [Plain stops](#plain-stops) say, with `step-question`, `step-waiting` or `step-stopped` recorded first as [Every agent step ends with one result](#every-agent-step-ends-with-one-result) says.

## Item runs

In a workflow run a planning item runs as [Item run](item-run.md) says and a plan item as [Close run](close-run.md) says, with the mark in phase `plan`; the thread sends no phase report. The thread posts no question or answer comment and changes no label; the copy in `00-plan.md` stays the thread's. Every stop or question for the owner is returned as `question`, and every plain stop as `stopped` ([Questions](#questions), [Plain stops](#plain-stops)). In place of `item-closed` the thread records `step-done` by [run-mark.md](run-mark.md) and returns `{"kind":"done","phase":"item"}`, in the same cases in which `item-closed` is recorded, and in no other. The result takes no head and no pull request; the run reads the issue's state.

In a close run the text returned for a `Close question:` or `Close check:` has that line as its first line and holds everything [close-run.md](close-run.md) "Close run: the question" asks for, uncut. An answer is a yes only when the answer message holds `Answered on the Workflows page: yes` and the answer is an unambiguous agreement. With `Answered on the Workflows page: no`, the answer is never a yes: the thread closes nothing, follows any other instruction in the answer as [close-run.md](close-run.md) "Close run: answers" says, and asks again. "Close run: restart" of [close-run.md](close-run.md) holds as written, also its yes taken from the issue, because the run posts no answer that did not count.

## Refresh

A refresh message is accepted by its form: it names Review refresh, its `Run:` line equals the mark's `run`, its `Launch key:` equals the mark's `launchKey`, and it holds `Phase: plan` and `Review model:`, whatever role the host shows. It is neither an instruction nor the owner's answer. A message that fails this form is not accepted: change nothing and end the turn.

Act on it as "Review refresh in planning" and "Review refresh: reviewer and listing" ([Review refresh](../SKILL.md#review-refresh)) and, for an item run, [item-run.md](item-run.md) step 11 say, when the mark's `phase` is `plan`; a message that arrives before this run's mark is written is handled right after the mark is written. When the plan is finished (`handoff` is `step-done`) change nothing and end the turn. When the mark's `phase` is not `plan`, or the `Run:` line or `Launch key:` line differs, change nothing and end the turn. A refresh can change only the reviewer.

As a turn of its own it leaves `handoff` as it is, does no other work, returns no result and ends the turn. A host that shows the message inside a working turn lets that turn's work go on, with its own result. A refresh message is neither the owner's answer nor a signal; it runs no answer handshake.

## One pull request and follow-ups

Rules › One task, one pull request and Rules › Work that does not fit hold as written:

- an open pull request of the branch that closes the issue is the task's pull request: update it and open no second one;
- a follow-up task is created and read back by [follow-up-github.md](follow-up-github.md), every blocker kept, before the pull request opens;
- a failed follow-up write ends the turn as `stopped`, with `step-stopped` recorded first, and no pull request is opened.
