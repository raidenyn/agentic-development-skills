## Context

The decisions and their evidence are in `brainstorm.md`. This file adds only what an implementer needs beside it and the spec. The constraints are those of the Outcome section there: no repository path in the skill's files, a short `SKILL.md`, no tool change, and no private content in the checked-in eval files.

## Goals / Non-Goals

**Goals:**

- A person or agent can follow the procedure in any repository, on any host that can load a skill from a folder.
- The next eval of a skill finds the last delta without searching.

**Non-Goals:**

- A program that starts the runs, a check in CI or in the Release workflow, or a new telemetry event.
- An eval of every skill of this repository.
- Statistical proof from the pilot: one run per arm shows that the steps work, not that the skill helps.

## Decisions

- **Where the text lives.** The procedure is `references/held-out-eval.md`; `SKILL.md` gets a short section that says when to read it. Most uses of the skill create or check, and should not pay for the eval text.
- **Two files, not one.** The tasks and the results are separate, because the skill's writer needs the last delta but must not read the tasks before the skill's text is final.
- **Who picks the tasks.** A person or a separate agent that gets the skill's description and the picking rules, but not the skill's changes.
- **Score.** Each run passes or fails its task's check. A bucket's score in an arm is its passed runs divided by its runs, and a delta is in percentage points. Whether the skill was loaded is recorded per run beside the score, since a skill that never triggers cannot help.
- **After a bad result.** Measure again with more runs of the whole set in every arm, drop the change, edit the skill and replace the tasks that led to the edit, or ask the owner to accept. Rerunning one task alone, or removing it, is not allowed.
- **The pilot.** The tasks start from commits of this repository before `skill-authoring` was added (`eabe990f` and older), which have skills and a verify command and do not hold the skill. The new arm is the built skill of this branch, the previous arm the one in `dist-v7.1.1`. The model is `claude-opus-5-6`, the one this repository's threads run.

## Risks / Trade-offs

- [Nobody runs the eval, since nothing enforces it] → the release steps in the README name it; the owner chose this form knowing that.
- [Tasks from a public repository may be known to the model] → every arm has the same knowledge, so the difference stays fair even when the scores are high.
- [Every arm passes every task and the delta is zero] → the entry says so; the tasks were too easy to tell, which is a result and no reason to swap them in this eval.
- [The skill's text changes after the pilot, for example by a review] → an edit that changes what an agent is told makes the entry outdated; the entry names the commit it measured.
- [The pilot shows a negative delta] → it is recorded and blocks the next release until it is settled, not this merge; it is listed in the pull request.
