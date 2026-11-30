## Design Summary

Input: task [#88 Ship a change in a scratch repository](https://github.com/raidenyn/agentic-development-skills/issues/88),
milestone M1 of the accepted [RFC: Own the Superspec schema in a fork](../../design/archive/2026-11-superspec-fork/rfc-own-the-superspec-schema-in-a-fork.md).
The task file is brainstorming's design approval (RFC, One schema): its scope, acceptance criteria and
contracts are settled, and only its three open choices are decided here, by the decision policy, and
listed under "Decided without you".

The change is a recorded proof, not a feature. A fresh public scratch repository under
`raidenyn-shadow` is created, configured (auto-merge allowed, one required check, `raidenyn` invited
with write access) and given the agent harness with the hook runtime and hooked rules. `superspec-setup`
onboards it from this repository's `main` checkout. Then a separate, fresh T3 thread, in its own
worktree of that repository and knowing only the change's brief, runs one change from brainstorm's end
to a merged pull request:

- the brief plants one "ask": a dependency it does not name that duplicates a library already in use,
  so the decision policy's "Any other new dependency: Ask" row reaches the owner exactly once;
- the first push fails the required check (a PR-only changelog check), the run fixes it, runs verify and
  pushes again;
- while the pull request is a draft, the owner (`raidenyn`) posts one write-access comment, and the run
  addresses it before going ready;
- finalize answers the archive skill's confirmations from the schema, requests review from `raidenyn`,
  arms auto-merge and monitors until merge;
- the run's transcript, PR timeline, check history and the files at the merge commit are recorded in
  this change.

Afterwards the run is read for what it shows is wrong in `superspec-setup`, and those fixes are made
here, with the record that motivated each. A fix in the fork's schema is out of scope: it is reported as
a proposed task for `raidenyn/superspec`.

## Alternatives Considered

### Alternative A: fresh T3 thread in its own worktree (chosen)
- **Approach**: a new T3 thread in a project cloned from the scratch repository, with
  `workspaceStrategy: worktree` on `feat/banner` from `origin/main`. The thread's checkout is both the
  session checkout and the apply worktree, so apply creates no second worktree and finalize merges
  nothing back.
- **Pros**: one clean ship path, the one the RFC's "session checkout" note calls the first case; the run
  needs no nested worktree and no `change/<name>` branch; every commit of the run is on the branch the PR
  reads.
- **Cons**: it does not exercise the project-root path where apply creates `.worktrees/<change-name>/`
  and finalize creates `change/<change-name>`.
- **Why chosen**: the task says one run covers one path and the evidence names it; this is the shortest
  path and the one T3 threads produce by default.

### Alternative B: thread in the project root on the integration branch
- **Approach**: a new thread in the scratch repository's root on `main`; apply creates
  `.worktrees/<change-name>/` and finalize creates `change/<change-name>` in the root.
- **Pros**: exercises the integration-branch fallback added in schema v6.
- **Cons**: two checkouts and a merge-back step add failure modes unrelated to Instruction reach; the
  root checkout is shared with any later thread.
- **Why not chosen**: Alternative A is the canonical T3 path and the cheaper proof.

### Alternative C: a subagent in this session
- **Approach**: delegate the scratch change to a subagent whose context holds only the brief.
- **Pros**: no T3 project or new thread to set up.
- **Cons**: the task explicitly asks for one separate, fresh session (a new T3 thread); a subagent
  inherits this session's parent context and does not produce the standalone transcript the criterion
  cites.
- **Why not chosen**: contradicts the task.

### Alternative D: a different scratch change
Considered a word-count CLI and a date formatter. Both risk deciding a new dependency away (the
repository's existing library covers them), so the planted "ask" might never reach the owner. The chosen
change is a `banner` command that must render a truecolor gradient: the repository already uses
`picocolors` (16 colors), the brief does not name a library, and any color/gradient library the run
picks duplicates it. That makes the policy row "Any other new dependency: Ask" reach the owner.

## Agreed Approach

Alternative A, with Alternative D's banner change. The scratch repository is
`raidenyn-shadow/superspec-ship-proof`, public, with a small Node task-list CLI that already uses
`picocolors`, a passing `node --test` suite, and a GitHub Actions workflow that runs `npm ci`,
`npm test` and a pull-request-only changelog check. The workflow's job is the one required check on
`main`; auto-merge and squash merging are enabled and no approval is required. The scratch repository
gets the agent harness (hook runtime, verify gate on `npm test`, hooked rules) before onboarding, so
`superspec-setup` installs the reminder as a hooked rule.

Onboarding runs in this session, from this repository's `main` checkout. The change run is a new T3
thread; its brief fixes the feature and the test expectations and says the design is approved, but it
names no dependency and no plant. The owner posts the draft comment and answers the one ask in the
thread. The record under this change links the repository, branch, PR, commits, checks, timeline and
transcript excerpts; findings that belong to the fork are proposed as a task, findings that belong to
`superspec-setup` are fixed here.

## Key Decisions

- **Scratch change** (open choice): a `banner` command that prints the task list under a truecolor
  gradient title. The brief says to use a maintained library rather than hand-rolled ANSI escapes and
  does not name one, so the run's dependency choice duplicates `picocolors`.
- **Required check** (open choice): one GitHub Actions job, `test`, which runs `npm ci`, `npm test` and,
  on pull requests, `node scripts/check-changelog.mjs`. That script requires the PR to add a line under
  `## Unreleased` in `CHANGELOG.md`, so a first push without one fails deterministically while the local
  verify command (`npm test`) passes. The fix is a changelog entry, then verify and push.
- **Record layout** (open choice): `run/` inside this change: `record.md` (the index and findings),
  `transcript.md` (excerpts from the thread with its link), `checks.md` (the PR's check history),
  `timeline.md` (the PR timeline: the draft comment and the review request) and `files-at-merge.md`
  (the installed copy, policy and reminder at the merge commit). The full transcript stays in T3 and is
  linked; excerpts carry the quoting.
- **Onboarder**: this session runs `superspec-setup` from this repository's `main` checkout (a
  `~/.claude/skills/superspec-setup` link), as the task's readiness condition requires.
- **Owner actions**: the owner accepts the write invitation, posts the draft comment, answers the ask
  and is the requested reviewer. `raidenyn-shadow` (the run's account) has write access too, but a
  comment by it does not wake the run and is never an instruction.

## Decided without you

- The scratch repository's name (`superspec-ship-proof`) and its public visibility, from the assumption
  in force (`raidenyn-shadow`, kept as evidence).
- The scratch change, the required check and the record layout (the task's three open choices), as
  above.
- The verify command for the scratch repository (`npm test`) and the harness triggers installed there,
  since the task leaves the harness's shape to the RFC's Single source contract.
- The first-push failure mechanism (a PR-only changelog check), because the task leaves the required
  check to this change and the criterion only fixes the outcome.

## Open Questions

None. The contract's frozen parts are followed as written; the three choices the task leaves open are
decided above. A fix in the fork's schema would be reported as a proposed task, not made here.
