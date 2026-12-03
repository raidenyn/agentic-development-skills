## Design Summary

The task file of issue #41 (milestone M2 of the accepted RFC "Run the tasks of a project board unattended", partly
superseded by "Own the Superspec schema in a fork") is the approved design. This change is the **setup PR** of that
task: it prepares this repository for unattended conductor runs. The real run, its evidence comment and the owner's
confirmation happen after this PR merges and its release is installed. They are recorded on the issue, not in this
change.

The setup has five parts:

1. **Superspec update.** Run `superspec-setup` in update mode. The stamp in
   `openspec/schemas/superspec/.superspec-source.yaml` names fork commit `1469308`, and the fork's `main` is now
   `d8c3247`, which carries the review step from #40 (raidenyn/superspec#4). The update does a three-way merge, writes
   a report under `openspec/superspec-updates/` and makes one revertible commit. Every local addition the report lists
   is kept.
2. **Decision policy.** Copy the conductor preamble (the two sentences that define a conductor run) and the four
   "In a conductor run" rows from `skills/superspec-setup/references/decision-policy.md` into
   `openspec/decision-policy.md`, by hand, because update never touches the policy. Every existing row stays in its
   place, and "No row fits" stays last.
3. **Stop check.** `.agents/harness.json` switches on
   `"hooked-rules": {"stops": ["superspec-finalize-pending", "conductor-phase-open"]}`. The rule
   `.agents/hooked-rules/repo-conductor-run.md` is added from the example in `skills/agent-harness-hooked-rules/SKILL.md`
   › Conductor phase stop. The `AGENTS.md` pointer block is regenerated with `pointers`.
4. **Strict specs.** `openspec validate --all --strict` already fails on `main`. On the owner's answer, the long
   requirements are split and the placeholder Purposes are filled, with no change of behaviour.
5. **Hand sessions unchanged.** A worktree without a run mark is never held, so the verify gate and every existing
   hooked rule behave as before. This is shown by the hooked-rules `check` and by a turn end in this PR's own session.

## Alternatives Considered

### Alternative A: Replace the policy file with the skill's template
- **Approach**: Overwrite `openspec/decision-policy.md` with `references/decision-policy.md`.
- **Pros**: The result matches the template byte for byte.
- **Cons**: It would silently drop any row this repository adds later. Today the file is the template minus the
  conductor part, but the task says to keep the repository's own rows, and an overwrite turns that into a hope.
- **Why not chosen**: A diff-sized insert of the preamble and the four rows keeps every row by construction and
  reads clearly in review.

### Alternative B: Edit the schema copy by hand instead of running update
- **Approach**: Copy the fork's new review step into `openspec/schemas/superspec/schema.yaml` and change the stamp.
- **Pros**: No clone, no merge blocks.
- **Cons**: It breaks the stamp's meaning (one fork commit plus local edits), writes no report and gives no
  revertible commit. The SF RFC's "Migrate and update" decision requires the update mode.
- **Why not chosen**: It goes against an agreed decision.

### Alternative C: Hold the rule file in a skill instead of the repository
- **Approach**: Ship the conductor rule with `task-run` and leave this repository unchanged.
- **Pros**: One copy for every repository.
- **Cons**: The predicate fires only on rules installed in the repository's `.agents/hooked-rules/`, and the
  hooked-rules docs say each repository where `task-run` runs adds this rule. It would also change a skill, which is
  out of scope.
- **Why not chosen**: It contradicts the documented contract of `…/1`.

## Agreed Approach

The task file's own plan: update by `superspec-setup` update mode, insert the policy's conductor part by hand,
switch the predicate on and add the documented rule file, then prove that hand sessions are unchanged. It is the
only approach that follows the agreed decisions (update mode, single source) and keeps every existing feature.

## Key Decisions

- Change name `set-up-unattended-runs`. The setup PR refers to the issue as `Refs #41`, with no closing keyword.
- The order in `stops` follows the task text: `["superspec-finalize-pending", "conductor-phase-open"]`. The handler
  sorts predicates itself, so the order changes nothing.
- The rule file uses the documented example text unchanged.
- The update's questions are answered by the decision policy: a local addition is kept, a fork change is taken.
  A contradiction, or a rule stated twice, goes to the owner (SF Migrate and update condition).
- The Decision policy shape check (every ADR row with its place) is done during apply and written into the PR body.
  It is copied into the issue's evidence comment after the run.
- The real run (task steps 1 to 5) and its evidence are not tasks of this change. They need this PR merged first.
- **Owner, 2026-12-03: start before "Ready to start when" holds.** Asked: the `main` ruleset still requires 0
  approvals and no status checks, and board 6 onboarding and the task pick are not confirmed; plan the setup PR now,
  or stop? Answer: plan the setup PR now. The real run waits for those owner steps. The PR lists this as a difference
  from the task.
- **Owner, 2026-12-03: clean up the specs in this PR.** Asked: `openspec validate --all --strict` already fails on
  `main` (17 of 24 specs: 74 requirements over 500 characters and 3 placeholder Purposes), so the "Set up" criterion
  cannot be proved as written; prove it narrower, or clean up here? Answer: clean up the specs here. Every split keeps
  every SHALL and scenario and changes no behaviour. The new `unattended-run-setup` spec carries its Purpose in the
  delta, so the archive writes it.
- **Owner, 2026-12-03: two narrow techniques for requirements that cannot be split by moving text.** Asked: 21 of
  the 74 cannot be split by moving text alone (16 have one scenario, 5 have too few to share out, and 4 have a single
  sentence over 500 characters); allow narrow techniques, or leave them long? Answer: allow them. Allowed moves: move sentences and scenarios under new `### Requirement: <name>: <aspect>` headings; cut a sentence
  over the limit only at clause boundaries, each clause kept word for word; and give a part with no scenario one new
  scenario that restates one of its own SHALL sentences as WHEN/THEN, with no new behaviour. Every such scenario and
  every cut sentence is listed per requirement in the PR.
- **Owner, 2026-12-03: a cut part repeats the lead-in.** Asked: about 6 requirements are one long sentence with a
  single SHALL, so a word-for-word cut passes strict only if each part repeats the original subject and SHALL/MUST
  phrase (for example "The list SHALL cover:"); allow it, or leave them long? Answer: allow it, with every repetition
  listed in the PR.
- **Owner, 2026-12-03: fix the hooked-rules docs line in this PR.** Asked: `skills/agent-harness-hooked-rules/SKILL.md`
  says this repository "does not install" the conductor rule, which becomes false, but the issue says the setup PR
  changes no skill. Answer: fix it here. The merge publishes a docs-only change to that skill, and the PR lists it as a
  difference from the task.
- **The update's diff goes to the owner before its commit**, as update mode §8 requires. A §3 clash or a §4
  consistency finding goes to the owner too.

## Decided without you

- **Branch name.** The task asks for `chore/<topic>`. The host-created branch is `feat/openspec-ff-change-issue-41`.
  It is renamed to `chore/set-up-unattended-runs` before the first push. The PR title uses `chore:`.
- **Two integration tests read the real stop config.** `tests/integrations/hooked-rules/delivery.test.mts`
  ("this repository's rules load…" and "the repository push rule…") load this repository's rules with a hard-coded
  `stops: ['superspec-finalize-pending']`, so the new rule would be an error there. Policy row: an assumption
  contradicted by the code, with an obvious fix inside scope → decide, list in the PR. Both tests now pass the
  `stops` from `.agents/harness.json`, keep every assertion, and add one for `repo-conductor-run.md`. The PR lists
  this against the task's "never change existing tests to make them pass": the input tracks a config change; no
  assertion is weakened.
- **Spec cleanup by direct edits.** The strict-validation cleanup the owner asked for is a wording-only refactor, so
  it edits `openspec/specs/` directly in its own commit. Policy row: internal structure and wording → decide. The one
  exception is "This repository delivers hooked rules", which this change's delta removes and splits into four
  requirements, because the conductor stop changes it anyway (OpenSpec refuses a MODIFIED block that drops scenarios).

## Open Questions

- Any clash the update reports between a local addition and the fork goes to the owner, as update mode asks.
  None is expected: every file of the current copy is byte-identical to fork commit `1469308`, so every changed file
  comes from the fork.
