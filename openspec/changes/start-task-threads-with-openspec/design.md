## Context

The `project-conductor` launches one T3 thread per claimed task on the plan model with the **start instruction**, and after the plan report switches the thread to the implement model and sends the **apply instruction** with a fresh context. Both texts live verbatim in `skills/project-conductor/references/run-github.md` › Instructions (anchors `#start`, `#apply`) and both open with "Use the task-run skill to…".

`skills/task-run/SKILL.md` (214 lines) holds the protocol (fields, run mark, hand-offs, Ask the owner, phase report, trusted input, one pull request, Work that does not fit) and also a walkthrough per instruction that restates the schema ("Plan by the schema up to its plan step", "Implement by the schema's apply, verify and finalize steps", "Follow the schema's ship flow…"). The hooked-rules runtime holds a turn end once per phase while the run mark's `handoff` is `null` (`conductor-phase-open`), and then delivers the body of `.agents/hooked-rules/repo-conductor-run.md`.

Other code that reads the texts:
- Switch (`run-github.md` › Switch, step 1 "A half-done switch", around line 1026) finds the sent apply message by `index("Launch key: …")` and `index("Head: …")`. Those lines do not move.
- Claim step 6 sends the start instruction as the launch `message`; Switch step 3 sends the apply instruction with `t3_thread_send`.
- The conductor already knows each role's provider instance from [Models](#): `.model.plan` and `.model.implement` split at the first `/`.
- No onboarding step reads the instruction texts, so no "texts are current" check exists to update.
- Onboarding (`project-conductor` SKILL.md, the install check around lines 184 and 222) asks the owner to confirm `project-conductor` and `task-run` are installed at account level per provider instance.

## Goals / Non-Goals

**Goals:**
- The first token of each instruction invokes the OpenSpec skill on the receiving host, so its own instructions drive the phase.
- `task-run` holds only the protocol; `SKILL.md` is under about 80 lines.
- A stop waiting for the owner's decision (Reconcile, a plan gate) uses Ask the owner, so the issue shows it and the slot is freed (#132).
- `task-run` is loaded before the first write even though only the leading command is an invocation.

**Non-Goals:**
- Enforcing per-task reviews inside apply (#134 open point 5).
- Changing the run mark's fields, the report line, the Switch lookup, or the hooked-rules runtime code.
- Rewording threads already in flight.

## Decisions

1. **Leading command, `task-run` named in the same line.** Start: `<c>openspec-ff-change within <c>task-run: plan the task of the issue below; follow its Start section; its task file is the design approval.` Apply: `<c>openspec-apply-change <change> within <c>task-run`. The field lines are unchanged. Each body paragraph gains one sentence: "Load the task-run skill before the first write: it checks the worktree and writes the run mark." The apply body's "implement it by the repository's own process through to its pull request" becomes "implement it with the skill on the first line through to its pull request". Alternatives: keep `task-run` first and tell it to load OpenSpec (keeps the cause, #108); inline the whole protocol in the texts (two copies, no home for the answer path). See `brainstorm.md`.

2. **Command character per receiving host.** `<c>` comes from the provider instance of the model the receiving turn runs on: the plan model's instance for Start (Claim), the implement model's instance for Apply (Switch). Table in Instructions: `claudeAgent` → `/`, `opencode` → `$`, any other instance → `/`, and the wake report gets the line "Instance `<id>` has no known command character: sent `/`." This needs no new gap and no new read: Models already split the cell.

3. **`task-run` layout.** `SKILL.md` keeps: a two-paragraph intro (the thread was started by `<c>openspec-ff-change` or `<c>openspec-apply-change` "within task-run"; this skill is the protocol around that OpenSpec skill), the fields table, Rules (one branch, trusted input, one task one pull request, Work that does not fit as one rule linking to `references/follow-up-github.md`, which takes the six numbered steps and the failed-write stop, only the report line/follow-up/question, English), Run mark (where it lives, who writes it, the `handoff` values, and a link to new `references/run-mark.md`, which takes the field list and the write and record commands unchanged), Ask the owner (when, plus a link to `references/ask-owner-github.md` for the Ask and Answer command sequences, moved there unchanged), and Hand-offs:
   - **Start:** check the worktree, write the mark with phase `plan`, read the issue; the OpenSpec skill plans (its task file is the design approval; reconcile by the task's Start section first). When it reaches the plan step: commit and push, no background command, send the report line once, record `plan-reported`, end the turn.
   - **Apply:** check the worktree (at `Head` or later), write the mark with phase `implement`; the OpenSpec skill implements through its ship flow. When auto-merge is armed (or the flow reports it cannot be): record `pr-armed`, end the turn. No phase report.
   - **Stops:** a stop that waits for the owner's decision, from Reconcile or a gate in the plan, uses Ask the owner. Only a failed worktree check and a failed follow-up write are plain stops (tell the owner, no hand-off).
   The phrase "plan by the schema" and every step restatement go. A line budget: frontmatter and intro 8, fields table 15, Rules 12, Run mark 8, Ask the owner 6, Phase report 12, Hand-offs 15, about 76 with blank lines.

4. **Reconcile questions before the change exists.** Ask the owner already says the brainstorm entry is written once the change folder exists (step 6 and Answer step 5). Ask's comment line `Resume in phase: plan.` already fits. No new mechanism.

5. **No hooked-rule change.** `.agents/hooked-rules/repo-conductor-run.md` is delivered only at the `conductor-phase-open` stop, which needs a mark with `handoff` null, and only `task-run` writes the mark; so it cannot stand in for an unloaded `task-run`. It already says to hand off "as `task-run` says", and `hooked-rules-delivery` › Conductor rule text forbids restating a Superspec step. The body sentence of decision 1 covers the gap instead. The decision policy gains one conductor-run row for Start-section and plan-gate stops, in this repository's `openspec/decision-policy.md` and in the template `skills/superspec-setup/references/decision-policy.md` it is a copy of, so other repositories get it.

6. **Install check.** The confirmation names `project-conductor` and `task-run` at account level, and `openspec-ff-change` and `openspec-apply-change` at account level or in each repository's project skills (where `superspec-setup` puts them with `--scope project`), for every provider instance the models name.

7. **Specs.** `conductor-wake`: MODIFIED Start instruction, Apply instruction; ADDED Instruction command character, Instructions load task-run first, Wake report: command character, Apply instruction: leading command. `board-onboarding`: MODIFIED Skills confirmed at account level. `task-run-thread` also ADDS "Stops that wait for the owner ask the owner" and "Skill holds only the protocol"; `Run mark` › Wrong branch is unchanged and keeps its `git branch --show-current` check inline in Hand-offs. The `task-run-thread` Purpose paragraph is reworded during sync (deltas cannot change it): the OpenSpec skill drives each phase; `task-run` is the conductor protocol around it. `task-run-thread`: MODIFIED Skill exists (description, length), Reconcile before planning (asks the owner), Hand-offs recorded in the mark (plain stop list), Plan and implement by the schema and the decision policy (renamed in content: the OpenSpec skill drives; `task-run` restates no step), Implement from the saved files (the OpenSpec apply skill).

## Risks / Trade-offs

- [A host does not load a skill from a leading `<c>name` inside a T3-sent message] → Implementation probes each host (Claude Code `/`, OpenCode `$`) with a thread before the instruction texts change; a failure stops the change and asks the owner.
- [The host does not load `task-run`, since "within `<c>task-run`" is plain text] → `task-run`'s description names that phrase, and each instruction's body says to load it before the first write; the probe records whether it loaded.
- [A thread in flight receives a new-style apply message while it planned under the old text] → harmless: the run mark and report line are unchanged; the apply thread loads `task-run` from the same name.
- [Unknown provider instance gets `/`] → named in the wake report so the owner sees it.
- [Moving Ask the owner commands to a reference file means an extra read] → the section in `SKILL.md` says when to read it; behavior is the same.

## Migration Plan

Docs and skills only. Merge; the release publishes the skills. Owners re-install `task-run` and the OpenSpec skills at account level (onboarding's install check names them). Rollback: revert the commit; in-flight threads are unaffected either way. The end-to-end run (claim to armed pull request, on each host) is tracked on #134, which the pull request refers to without closing.

## Open Questions

- Does a T3 message whose first token is `$openspec-apply-change` load the skill in an OpenCode thread, and `/openspec-apply-change` in a Claude Code thread? Settled by the probe task before the texts change.
