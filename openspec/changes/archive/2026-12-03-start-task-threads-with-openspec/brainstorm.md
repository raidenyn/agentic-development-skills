## Design Summary

Issue #134 (with #132 folded in) is the owner's design; this change follows it. Brainstorming ran in a fast-forward request, so the issue counts as the design approval and the open points it lists are settled below by `openspec/decision-policy.md`.

**Why.** `task-run` today does two jobs: the conductor protocol, and a one-line copy of the OpenSpec workflow ("Plan by the schema up to its plan step", "Implement by the schema's apply, verify and finalize steps"). Both conductor instructions start with "Use the task-run skill to…", so the thread loads `task-run` first and its summaries replace the OpenSpec skills' own instructions. In #108's implement phase this skipped every per-task review that the schema's apply step requires.

**What changes.**

1. The conductor's two instruction texts (`skills/project-conductor/references/run-github.md` › Instructions) start with the OpenSpec skill as a command, and name `task-run` as the protocol around it:
   - Start: `<c>openspec-ff-change within <c>task-run: plan the task of the issue below; follow its Start section; its task file is the design approval.` followed by the same fields and report text as today.
   - Apply: `<c>openspec-apply-change <change> within <c>task-run` followed by the same fields as today. The `Launch key:` and `Head:` lines stay exactly as they are, because Switch finds the message by them.
   - `<c>` is the command character of the host the receiving thread runs on, from the model cell's provider instance: `/` for `claudeAgent`, `$` for `opencode`. The start instruction uses the plan model's instance; the apply instruction uses the implement model's instance.
2. `task-run` shrinks to the protocol, under about 80 lines in `SKILL.md`: instruction fields, run mark and hand-offs, Ask the owner, the phase report, trusted input, one pull request, Work that does not fit, and when to hand off (ff reaches the plan step; the ship flow has armed auto-merge). The step-by-step Start and Apply walkthroughs, the rule "The schema decides" and every restatement of a schema step go. The long Ask the owner command sequence moves to `references/ask-owner-github.md` unchanged in behavior.
3. From #132: a stop that waits for the owner's decision, from Reconcile or from a gate in the plan, goes through Ask the owner (question comment, `blocked`, `handoff: waiting`, slot freed). A plain stop stays only for failures the owner must repair: a failed worktree check, a failed follow-up write.
4. The `conductor-wake` (Start instruction, Apply instruction) and `task-run-thread` specs follow.

## Alternatives Considered

### Alternative A: Keep `task-run` first, and make it say "load openspec-ff-change / openspec-apply-change"
- **Approach**: leave the instruction texts; replace the walkthrough steps with "invoke the OpenSpec skill".
- **Pros**: no change to the conductor's texts or specs; no command-character question.
- **Cons**: `task-run` still loads first and frames the work; an agent that reads its summary can still skip the OpenSpec skill, which is what #108 showed.
- **Why not chosen**: it keeps the cause. The issue asks that the OpenSpec skill be the invoked command.

### Alternative B: Drop `task-run`, put the protocol into the instruction text
- **Approach**: each instruction carries the run-mark commands, Ask the owner and the hand-offs inline.
- **Pros**: one skill per phase; nothing to load besides OpenSpec.
- **Cons**: the instruction texts grow to hundreds of lines; the protocol would be copied into two messages and could not be updated without changing the conductor; Ask the owner on the answer path has no instruction at all.
- **Why not chosen**: the protocol needs a home that outlives one message.

### Alternative C (chosen): OpenSpec skill as the command, `task-run` named as the protocol
- As in the issue's proposal; see Agreed Approach.

## Agreed Approach

Alternative C, the issue's proposal. The OpenSpec skill is the leading command, so the host loads it and its own instructions drive planning and implementation. `task-run` is named in the same line and loaded from its description; it owns only what the conductor needs. Because "within `<c>task-run`" is plain text and nothing forces the host to load it, the body of each instruction also says to load `task-run` before the first write, since it checks the worktree and writes the run mark that the schema's steps and the phase-stop hold read.

## Key Decisions

- The command character comes from the receiving thread's provider instance: `claudeAgent` → `/`, `opencode` → `$`. Any other instance uses `/`, and the wake report says which character it used for it.
- Start uses the plan model's instance; Apply uses the implement model's instance.
- `Launch key:` and `Head:` lines keep their exact form (Switch's lookup).
- `task-run`'s description changes to name the new instructions: a message that invokes `openspec-ff-change` or `openspec-apply-change` "within task-run" (the start instruction, or the apply instruction after the model switch).
- Each instruction's body says to load `task-run` before the first write. The apply body says to implement "with the skill on the first line", not "by the repository's own process".
- The wake report names any provider instance other than `claudeAgent` and `opencode` with the line "Instance `<id>` has no known command character: sent `/`."
- There is no onboarding check that the instruction texts are current (issue open point 4): `onboarding-github.md` does not read them. Nothing to update there.
- Reconcile stops and plan gates that wait for the owner use Ask the owner. The "Stopped, not asking" scenario changes accordingly; failed worktree check and failed follow-up write stay plain stops.
- The Ask the owner commands move to `skills/task-run/references/ask-owner-github.md`, unchanged, so `SKILL.md` fits under about 80 lines.
- `project-conductor`'s install check also names `openspec-ff-change` and `openspec-apply-change` for every provider instance the models name, since the threads now invoke them.
- Per-task review enforcement (#134 open point 5) is out of scope.

## Decided without you

- **Hooked rule (open point 2):** no change to `.agents/hooked-rules/repo-conductor-run.md`. The rule is delivered only at the `conductor-phase-open` stop, which needs a run mark with `handoff` null, and only `task-run` writes the mark: a thread that never loaded `task-run` gets no rule (and in apply, the plan's mark reads `plan-reported`). The rule already says to hand off "as `task-run` says", and `hooked-rules-delivery` forbids it to restate a Superspec step. Instead, each instruction's body says to load `task-run` before the first write. Policy row: open design choice, decide. (Changed after the artifact review, round 1.)
- **Decision policy row:** add a conductor-run row: a stop from the task's Start section or a plan gate that waits for the owner is asked as `task-run` says. Reason: the policy file is the single home for when to ask or stop. Policy row: open design choice, decide.
- **Policy template too:** the new row also goes into `skills/superspec-setup/references/decision-policy.md`, which this repository's policy is a byte-identical copy of, so other conductor repositories get it. (Artifact review round 2, L1.)
- **More moved to references:** the run mark's field list and commands go to `references/run-mark.md`, and the follow-up steps into `references/follow-up-github.md`, so `SKILL.md` fits under 85 lines. (Artifact review round 2, H1.)
- **Issue stays open at merge:** the pull request says `Refs #134`, not `Closes`, because the issue's "Done when" names a run on each host and one task from claim to armed pull request on the released skills; a checklist comment on #134 tracks them. Policy row: procedural question whose options all complete the change.
- **Unknown provider instance:** falls back to `/` and is named in the wake report, rather than becoming a new preflight gap. Reason: adds no gate on boards that work today. Policy row: open design choice, decide.
- **Ask the owner moved to a reference file:** keeps `SKILL.md` under the target length without changing behavior. Policy row: internal structure, decide.
- **Contract change:** the decision policy says a contract whose logic changes stops for a brainstorm. The issue is that brainstorm, written and filed by the owner, so planning goes on from it.
- **Sync timing (tasks 5.3):** the `task-run-thread` Purpose paragraph is reworded at finalize step 6, during archive/sync; task 5.3 is ticked at apply time because the verify and finalize gates require every task box checked. Policy row: a procedural question whose every option completes the change.

## Open Questions

- Open point 1 (the command character loads the skill on each host, both as a launch `message` and as a `t3_thread_send` message) is checked during implementation by a probe thread on each host; if a host does not load the skill from a leading `<c>name`, the change stops and asks.
- The end-to-end run (claim to armed pull request with the new instructions) needs the released skills; it is tracked on #134, which stays open until it passes.

## Probe results

Run on 2026-12-03 in the T3 project `agentic-development-skills` (`fbfffea0-e020-4c45-add4-2aa74ebde829`), with the project root checkout and no worktree, so nothing was written. Each probe thread received the same text as a launch `message`, as a second `t3_thread_send` message, and then the `openspec-ff-change` line.

| Host (model) | Form | `openspec-apply-change` | `openspec-ff-change` | `task-run` |
|---|---|---|---|---|
| `claudeAgent` (`claude-sonnet-5-5#low`) | launch `/openspec-apply-change no-such-change within /task-run` | loaded, input `no-such-change` | — | loaded with the same text (Skill tool) |
| `claudeAgent` | `t3_thread_send`, same text | loaded again, input `no-such-change` | — | already loaded, instructions unchanged |
| `claudeAgent` | `t3_thread_send` `/openspec-ff-change within /task-run: …` | — | loaded, input `within /task-run: …` | loaded with the same text |
| `opencode` (`ollama-cloud/deepseek-v4.1-flash:1017#high`) | launch `$openspec-apply-change no-such-change within $task-run` | loaded, input `no-such-change` | — | loaded with the same text |
| `opencode` | `t3_thread_send`, same text | already in context, input `no-such-change` | — | already in context |
| `opencode` | `t3_thread_send` `$openspec-ff-change within $task-run: …` | — | loaded, input `within $task-run: …` | already in context |

Both hosts loaded the leading OpenSpec skill from the first token in every form, so the change goes on. `task-run` also loaded on both, although it arrived as plain text rather than an invocation. Neither thread wrote a file or ran a command. Both probe threads were archived with `t3_thread_organize`.
