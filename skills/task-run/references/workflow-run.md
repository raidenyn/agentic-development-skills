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
- in a restarted attempt, the watch, care entry and care report of the apply instruction (its handling of an archived change still holds), and the waiting of the clean-worktree check.

As a general rule, every phase report, care report, care entry, pull request watch, foreground checks wait, owner question by issue comment, label or `waiting` hand-off, and wait for an owner's message in the thread is replaced by the matching step result.

Every other conductor-run rule holds, among them:

- the design approval of the task file, planning and implementing by the schema and `openspec/decision-policy.md`;
- [Park](ask-owner-github.md#park): try the home devices first, then return `question` with `parked`;
- the fix count in the pull request body ([care-github.md#fix-attempts](care-github.md#fix-attempts)) and its bound: at the bound, return `question` and push no further fix; a takeover there writes nothing to the pull request, since the takeover turn does no further task work;
- the rules on required checks above;
- the handling of an archived change in the apply instruction.

## Start

The start instruction is accepted by its `Run:` line and the host showing it as the run's message (role `system`), not a person's. A thread of attempt 2 or more may open with the apply instruction of [Restarted attempt](#restarted-attempt) instead; that instruction follows that section and never writes a `plan` mark. For the start instruction, then:

1. `git branch --show-current` must print `Branch`.
2. On attempt 2 or more, `git status --porcelain` must print nothing.
3. Write the mark with `run`, by the command of [run-mark.md](run-mark.md) that starts `run='<Run>';`, with phase `plan`.

A failed check writes no mark and returns `stopped` with the reason. After the mark, go on as Hand-offs › Start says, up to the push of the planning files; the step result replaces the phase report.

The apply instruction makes its branch and `Head` checks as Hand-offs › Apply says, then rewrites the mark with the same `run='<Run>';` command and phase `implement`, never with the command that writes `conductorThread`. A failed check returns `stopped`, with `step-stopped` recorded first, since the mark exists.

## Restarted attempt

The first message of a thread may be the apply instruction of an attempt of 2 or more, not only the start instruction. It makes the branch and clean-worktree checks of [Start](#start), and its `Head` must be the branch's remote head, from `git ls-remote origin refs/heads/<Branch>`. Its `Change folder` is the change folder the branch adds, which may be under `openspec/changes/archive/`: read the change there, unarchive nothing, plan again nowhere, add no change folder, and resume `finalize` of the schema at its first step that is not done. An open pull request of the branch that closes the issue is the task's one pull request.

The apply instruction writes the mark with phase `implement`, by the `run='<Run>';` command of [run-mark.md](run-mark.md); it never rewrites the mark with the command that writes `conductorThread`. That write replaces the mark an earlier attempt of the same issue left in the worktree, a smaller attempt number, and never matches it against this `Run:` line. Any other mark stops the thread and stays unchanged: one of this launch key that holds another `Run:`, one of another issue, or one of a later attempt. A failed check writes no mark, leaves an earlier attempt's mark as it is, and returns `stopped` with the reason; no `step-stopped` is recorded in an earlier attempt's mark, which is not this run's.

## Every agent step ends with one result

Every turn that is an agent step of the run (the start, apply, answer and continue messages) ends with exactly one step result, given with `t3_submit_output`. The result rules at the end of the message hold the exact JSON; the four kinds are:

- `done`: `{"kind":"done","phase":"plan","head":"<sha>"}` when the planning files are pushed, and `{"kind":"done","phase":"implement","head":"<sha>","pullRequest":"<url>"}` when the implement phase ends, the head being the pushed sha with all 40 characters;
- `question`: `{"kind":"question","text":"<the question>"}`, with `"parked":"<the reason of the Parked line>"` added for a parked task;
- `waiting`: `{"kind":"waiting","for":"<what you wait for>"}`;
- `stopped`: `{"kind":"stopped","reason":"<why>"}`.

When the mark exists, first record the hand-off of the result's kind: `step-done`, `step-waiting` or `step-stopped` by the record command of [run-mark.md](run-mark.md), and `step-question` by its command that starts `asked='<Question>';`. Record it just before the result is given. Without a mark (a stop before it is written), give the result and record nothing.

The run's engine sends two correction prompts: "Your turn ended without an accepted result… call `t3_submit_output` now" when a turn gave no result, and "The result you submitted does not fit: <reason>… call `t3_submit_output` again with a corrected result" when it rejected one. They carry no `Run:` line and still belong to the run. Answer one by recording the hand-off and submitting the result, with no other work.

Two turns return no result and record nothing: the turn that only signals a finished wait (see [No report and no watch](#no-report-and-no-watch)), and the reply to the fresh-session message.

When the stop hook blocks a turn end, record the hand-off and, when no result was given in this turn, give the step result.

## No report and no watch

Send no phase report and no care report, make no care entry, and call no `watch_pull_request`.

- **Background work.** To wait for a background command or subagent of yours, return `waiting` for it. When all of that work has ended and its notice wakes the thread, only run the signal command of the result rules, `t3 workflow signal --workflow project-conductor-task --channel <channel> '<json>'`, copied with that turn's channel and JSON, and end the turn: no other work and no result. The run then sends a continue message.
- **Checks.** To wait for the pull request's checks, return `{"kind":"waiting","for":"checks"}`. The run watches them and sends a continue message.
- **End of implement.** The implement phase ends with `done` when the pull request is ready and auto-merge is armed or cannot be armed.

## Questions

Ask the owner by returning `question`; never wait for the owner inside a turn. Post no question comment and change no label. Record the question:

1. In the mark, with the command of [run-mark.md](run-mark.md) that starts `asked='<Question>';`: it sets `handoff` to `step-question` and `question` to the question's short text.
2. In the change's brainstorm, as [Ask](ask-owner-github.md#ask) step 6 says.

Then return the `question` result. Where the decision policy says to ask as `task-run` says, a workflow run returns `question` as well. The issue copy and the label `blocked` that the policy's Ask row names for a conductor run are not made by the thread; the run makes them.

**Reset.** Every message of the run that starts task work (an answer, a continue message, the apply message) first sets `handoff` and `question` back to `null`, before the work. The answer and continue messages do it with the reset command of [run-mark.md](run-mark.md), the one that starts `reset=null;`; the apply message does it with its rewrite of the mark. Before that reset, a continue message is checked as the answer is (below): its `Run:` line equals the mark's `run` and its `Launch key:` line the mark's `launchKey`; when either differs, change nothing, the run mark included (record no hand-off), and return `stopped` with the reason.

**The answer.** Before changing anything, check that the answer message is the run's: its `Run:` line equals the mark's `run`, and its `Launch key:` line equals the mark's `launchKey`. When either differs, change nothing, the run mark included (record no hand-off), and return `stopped` with the reason. Otherwise reset the mark, and record the answer: add it to the question's brainstorm entry, as [Answer](ask-owner-github.md#answer) step 5 says. Post no answer comment and change no label. Then go on in the phase. When the answer says the owner took the task over, record the answer, do no further task work, record `step-stopped` and return `{"kind":"stopped","reason":"taken over"}`.

## Plain stops

A plain stop (a stop before the mark, a failed worktree check, a failed follow-up write) is returned as `{"kind":"stopped","reason":"<why>"}`, with `step-stopped` recorded first when a mark exists. Write nothing more.

## Only the run's messages

Do task work only on a message of the run: one whose `Run:` line equals the mark's `run` and that the host shows as the run's, not as a person's. The first message, the start instruction or the apply instruction of [Restarted attempt](#restarted-attempt), is checked as [Start](#start) says, before the mark exists.

- **A person's message**, also the owner's and also one that quotes a run's message, starts no task work: reply once that the owner controls this task from the board thread or the Workflows page, and end the turn with no result.
- **A host notice** that your waited work ended is handled as [No report and no watch](#no-report-and-no-watch) says.
- **The fresh-session message**, with its `Run:` and `Switch:` lines, is queued by the run's switcher, and the host may show it as a person's. Answer it by its form, whatever its role: reply `ready`, call no tool and give no result. The run confirms it from its side.

Where the agent's provider does not show a message's role, the `Run:` line, matched against the mark's `run` after the first message, is the only check.

## One pull request and follow-ups

Rules › One task, one pull request and Rules › Work that does not fit hold as written:

- an open pull request of the branch that closes the issue is the task's pull request: update it and open no second one;
- a follow-up task is created and read back by [follow-up-github.md](follow-up-github.md), every blocker kept, before the pull request opens;
- a failed follow-up write ends the turn as `stopped`, with `step-stopped` recorded first, and no pull request is opened.
