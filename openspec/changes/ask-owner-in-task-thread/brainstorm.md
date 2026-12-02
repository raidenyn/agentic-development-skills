## Design Summary

Input: task [#39](https://github.com/raidenyn/agentic-development-skills/issues/39) (`unattended-task-runs/m2-unattended-task/2`), "Ask the owner in the task thread and free the slot while waiting". In a conductor run, the task file counts as brainstorming's design approval. This summary records what the task settles and the calls it left open, decided by `openspec/decision-policy.md` ("An open design choice ... wording no document fixes": Decide).

Three parts, each in a file that already exists:

1. **Policy template rows** (`skills/superspec-setup/references/decision-policy.md`). Rows that apply only in a conductor run, meaning a session whose worktree has the run mark `<git dir>/agent-harness/conductor-run.json`:
   - work beyond the task's size: continue, no size stop;
   - a criterion needs a real device or account: try the home devices, and if that fails, park the task (ask with the reason "parked"; M3 owns the mechanics);
   - a row says Ask: ask in the task's T3 thread, as `task-run` says. The question and answer are copied to the issue and to the brainstorm file, the issue carries `blocked` while the run waits, and the waiting run frees its slot;
   - no answer yet: keep waiting, because no timeout counts as consent.
   Every existing row and the default "No row fits: Ask" stay unchanged. A session without the mark reads the conductor rows as not applying.
2. **`task-run`'s ask handshake** (`skills/task-run/SKILL.md`):
   - **Ask:** write the question comment to the issue, add `blocked` (create the label as the conductor's reference does when it is missing), set the mark's `handoff` to `waiting` and `question` to the question, ask in the thread with options, consequences and a recommendation, then end the turn.
   - **Answer:** copy the answer to the issue. Remove `blocked` only when this thread's question is the newest stop or question comment on the issue. Set `handoff` and `question` back to `null`, then go on.
   - **Board-edit rule:** these label writes become the second exception to "Do not edit ... its labels".
3. **Conductor Slots** (`skills/project-conductor/references/run-github.md` › Slots, plus SKILL.md's one-line summary). An open item labelled `blocked` is not in use, whoever added the label. An item whose labels overflow their page still counts as in use, because the read cannot show whether it is blocked. Repair and Advance keep skipping `blocked` items.

Specs: `conductor-wake` changes "Parallel limit". `superspec-onboarding` changes "Decision policy file from the template". `task-run-thread` changes "Run mark", "Hand-offs recorded in the mark" and "Board edits only for the follow-up", and gains "Ask the owner in the task thread" and "Go on after the owner's answer".

## Alternatives Considered

### Alternative A: Put the ask handshake in the policy template itself
- **Approach**: Put the comment format, the label commands and the mark writes in the policy row.
- **Pros**: One file to read.
- **Cons**: The template is copied into every onboarded repository and is never updated there (`update` does not touch it), so mechanics written there could never be fixed. It also breaks the SF rule that the policy holds when to ask, not how.
- **Why not chosen**: Mechanics belong to the skill that runs them, `task-run`.

### Alternative B: Remove the waiting item from in-use only when the thread's own question is newest
- **Approach**: Slots reads the issue comments and frees the slot only for a thread-asked question.
- **Pros**: A conductor stop would keep holding its slot.
- **Cons**: Slots would need one extra comment read per item. The task also says "whoever added the label", and a conductor-stopped item waits for the owner just the same.
- **Why not chosen**: It contradicts the task's rule and costs reads.

### Alternative C (chosen): Generic rows in the template, handshake in `task-run`, a label test in Slots
- **Approach**: As in the Design Summary.
- **Pros**: Each fact has one home. Slots stays a pure jq filter over `board.json`, which already holds the labels.
- **Cons**: A repository onboarded before this change gets the rows only by hand (out of scope, `…/4` for this repository).
- **Why not chosen**: Chosen.

## Agreed Approach

Alternative C. It is the split the task describes, and it keeps the template generic, with mechanics only in skills.

## Key Decisions

- **Question comment.** It is one agent comment. The first line is exactly `Question from the task thread.`, the second is `Resume in phase: <plan|implement>.`, then a blank line (or the line `Label blocked was already set.`) and the question with its options and recommendation. The answer comment's first line is exactly `Answer from the task thread.`, followed by the owner's answer, quoted.
- **"Newest stop or question comment".** Among the issue's comments by the agent account, take those whose body starts with `Run stopped by the conductor.` or `Question from the task thread.`. The newest of them must be the thread's own question for `blocked` to be removed. Otherwise the label stays, and the thread says in its reply that a conductor stop still holds the issue. If `blocked` was already on the issue when the thread asked (a conductor stop earlier), the question comment carries `Label blocked was already set.` and the answer keeps the label too. One thread runs per issue, so a question comment by the agent account is the thread's own.
- **Brainstorm file placement.** Under a `## Questions to the owner` heading at the end of the change's `brainstorm.md`, one `### <date>: <short title>` entry per question, holding the question and, once answered, the answer. When no change folder exists yet (a question during reconcile), the entry goes in once the change is created.
- **Label creation.** `task-run` copies the conductor's lookup: `gh api repos/<repo>/labels/blocked`, then `gh label create blocked --color B60205 --description "Waiting for the owner"` only on a 404. A failed label read or create does not stop the question. The thread still asks in the thread and says there that the label could not be added.
- **Order of writes.** Comment first, then the label, then the mark, then the question in the thread. A crash before the mark write leaves the item blocked with a visible question, which is the safe side.
- **Labels overflow in Slots.** An item whose `labels.totalCount` is larger than the nodes returned counts as in use when it is assigned or has a "Run thread".
- **Template test.** Extend the existing policy test in `tests/integrations/superspec-setup/reminder.test.mts` with the new rows' phrases. Onboard copies the template unchanged (`cp`), so the test plus a recorded onboard into a throwaway repository proves "an onboard writes them".
- **Slots proof.** Add a fixture board JSON with two in-use items (one `Blocked`) and one Ready, keyed candidate under this change's `evidence/`, plus an overflow variant. Run the Ready filter and the Slots jq with `maxParallel=2` as a shell value and record the output.
- **Row-count test.** The existing assertion of ten policy rows becomes fourteen, because rows are added. No existing phrase assertion changes.

## Decided without you

- The wording of the rows, of the question comment's first line (`Question from the task thread.`) and of the answer comment's first line (`Answer from the task thread.`): open choices in the task, decided by the policy row "wording no document fixes".
- Where the question goes in the brainstorm file: a `## Questions to the owner` section at the end of `brainstorm.md`.
- An item whose labels overflow their page counts as in use: the task does not say, and this is the safe side.
- A failed label create does not stop the question: the task does not say, and the question still reaches the owner.
- A `blocked` already set when the thread asks is kept on answer (`Label blocked was already set.` in the question): the task says never remove a conductor's `blocked`, and this is how the thread knows.
- The "a row says Ask" conductor row excludes "Ask in the PR thread", which stays its own row (out of scope).

## Open Questions

None. The manual ask run in a scratch repository (criterion "Ask handshake") happens in apply (task 4.2), and its transcript goes in the PR.
