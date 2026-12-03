## Why

Both conductor instructions start with "Use the task-run skill to…", so a task thread loads `task-run` first and follows its one-line summaries of the OpenSpec workflow instead of the OpenSpec skills' own instructions. In #108's implement phase this skipped every per-task review that the schema's apply step requires. Also, a Reconcile stop that waits for the owner is a plain stop: the issue gets no comment and no `blocked`, and the conductor keeps counting the slot (#132). The task thread should start with the OpenSpec skill, and `task-run` should only hold the conductor protocol.

## What Changes

**Conductor instructions** (`skills/project-conductor/references/run-github.md` › Instructions)
- From: "Use the task-run skill to run this task." / "Use the task-run skill to run the phase implement of this task."
- To: `<c>openspec-ff-change within <c>task-run: plan the task of the issue below; follow its Start section; its task file is the design approval.` / `<c>openspec-apply-change <change> within <c>task-run`, with `<c>` the command character of the receiving thread's host (`/` for `claudeAgent`, `$` for `opencode`, `/` otherwise). Every field line stays, and `Launch key:` and `Head:` keep their exact form.
- Reason: the host loads the leading command; the OpenSpec skill then drives the phase.
- Impact: threads already in flight keep their old messages and finish under the old wording; new claims and switches use the new texts.

**`task-run` skill**
- From: about 214 lines, including a walkthrough of each instruction and the rule "The schema decides".
- To: the conductor protocol only, `SKILL.md` under about 80 lines: instruction fields, run mark and hand-offs, Ask the owner (commands in `references/ask-owner-github.md`), the phase report, trusted input, one pull request, Work that does not fit, and the two hand-off points.
- Reason: no second copy of the OpenSpec workflow.

**Stops that wait for the owner** (from #132)
- From: a Reconcile stop is a plain stop with no hand-off.
- To: a stop that waits for the owner's decision, from Reconcile or from a gate in the plan, uses Ask the owner. Plain stops stay only for failures the owner must repair: a failed worktree check, a failed follow-up write.

**Load `task-run` first.** Each instruction's body says to load `task-run` before the first write, because the leading command loads only the OpenSpec skill and `task-run` writes the run mark that the schema's steps read.

**`project-conductor` install check** also names `openspec-ff-change` and `openspec-apply-change`.

**Decision policy** gets a conductor-run row: a Start-section or plan-gate stop that waits for the owner is asked as `task-run` says.

**Wake report** names a provider instance with no known command character.

The issue's acceptance run (each host, one task from claim to armed pull request) needs the released skills, so the pull request refers to #134 without closing it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conductor-wake`: the Start instruction and Apply instruction requirements name the OpenSpec skill as the leading command with the host's command character, and `task-run` as the protocol.
- `conductor-wake`: a new Wake report requirement names an instance with no known command character.
- `task-run-thread`: the skill holds only the protocol; the OpenSpec skills drive planning and implementation; a Reconcile stop that waits for the owner asks by Ask the owner.
- `board-onboarding`: "Skills confirmed at account level" also names `openspec-ff-change` and `openspec-apply-change`.

## Impact

- `skills/project-conductor/references/run-github.md` (Instructions, Claim and Switch where they name the instruction), `skills/project-conductor/SKILL.md` (install check).
- `skills/task-run/SKILL.md`, new `skills/task-run/references/ask-owner-github.md` and `references/run-mark.md`, `references/follow-up-github.md` (takes the follow-up steps).
- `.claude-plugin/marketplace.json` (`task-run` description).
- `openspec/decision-policy.md` and its template `skills/superspec-setup/references/decision-policy.md` (one row); `README.md` Skills row for `task-run`.
- Specs `conductor-wake`, `task-run-thread`, `board-onboarding`.
- No code, no shipped tool, no dependency.
