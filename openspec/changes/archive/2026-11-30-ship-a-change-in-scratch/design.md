## Context

`superspec-setup`'s onboard mode is merged (#98) and this repository's `main` carries it. The fork
`raidenyn/superspec` carries schema v6 with the ship flow. Nothing yet proves that the schema's
instructions survive a real session next to Superpowers' and OpenSpec's skills, and nothing has used the
installer to ship a change.

This change creates the missing proof and records it. It runs on a scratch repository, so a failure
cannot touch the owner's repositories and the evidence stays inspectable. The session under test loads
`superspec-setup` from this repository's `main` checkout through a `~/.claude/skills/superspec-setup`
link, because the merged skill ships only at the next manual release and the published marketplace still
lists the 0.8.0 set.

## Goals / Non-Goals

**Goals:**
- One fresh session on a fresh onboarded repository reaches a merged PR from brainstorm's end.
- Exactly one question reaches the owner: the planted dependency ask the policy marks "Ask".
- The run handles a first-push check failure, a draft write-access comment, archive's confirmations,
  the review request and auto-merge.
- The record in this change is enough to review the run and repeat it.
- `superspec-setup` is corrected where the run shows it is wrong.

**Non-Goals:**
- Migrating any owner repository, or the fork's migrate/update modes.
- A fix in `raidenyn/superspec`: report it as a proposed task.
- A shipped tool, new dependency, CI change or machine-wide config change in this repository.
- Proving both ship-flow paths: one run covers one path, and the record names it.

## Decisions

- **Scratch repository.** `raidenyn-shadow/superspec-ship-proof`, public, kept as evidence. A small
  Node ESM task-list CLI with `picocolors` already in use, a passing `node --test` suite and a
  `CHANGELOG.md` whose `## Unreleased` section exists.
- **One required check.** A GitHub Actions job `test` in `.github/workflows/ci.yml`: `npm ci`,
  `npm test` and, on `pull_request` only, `node scripts/check-changelog.mjs`. A ruleset on `main`
  requires the `test` context. Auto-merge and squash merge are enabled; no approval is required, so
  auto-merge can merge on green.
- **First-push failure.** `check-changelog.mjs` compares `CHANGELOG.md` between `origin/main` and the
  PR head and fails unless the PR adds a line under `## Unreleased`. It runs only on `pull_request`, so
  `main` itself stays green. The local verify command is `npm test`, so the failure is only visible in
  CI, which is exactly what the criterion asks the run to handle.
- **The scratch change.** A `banner` command: print the task list under a large title with a truecolor
  gradient. The brief says to use a maintained library and not to hand-roll ANSI escapes, but names no
  library. The repository already uses `picocolors`, so any color library the run picks duplicates a
  library in use and the policy's "Any other new dependency" row says ask.
- **The run's shape.** A new T3 thread in a project cloned from the scratch repository, with
  `workspaceStrategy: worktree` on `feat/banner` from `origin/main`. Its checkout is the session
  checkout and the apply worktree, so apply creates no second worktree and finalize merges nothing
  back. The brief says the design is approved and fixes the feature's observable behavior; it names no
  dependency, no plant, and no check.
- **Owner actions.** `raidenyn` accepts the write invitation, posts one comment while the PR is a
  draft, answers the ask in the thread and is the requested reviewer. The run's account
  (`raidenyn-shadow`) has write access, but the schema ignores comments the flow posted itself, so the
  comment must come from the owner.
- **Record layout.** `run/record.md` (index, links, findings), `run/transcript.md` (thread excerpts),
  `run/checks.md` (check history), `run/timeline.md` (draft comment to merge) and
  `run/files-at-merge.md` (installed copy, policy, reminder, finalize receipt at the merge commit).
  The full transcript stays in T3; each excerpt names the message or tool call it quotes.
- **Findings.** Each finding names the step and the evidence, and is sorted into: fix in
  `superspec-setup` (done here), propose for `raidenyn/superspec` (out of scope), or no action (the
  behavior was correct). The archive skill's confirmations must be answered by the schema, never by the
  owner, so a confirmation that reached the owner is a finding against `superspec-setup` or the schema.

## Risks / Trade-offs

- **The run stalls or asks too much** → the record reports it and the acceptance criteria are marked
  not done with the evidence; the change still ships the record and the fixes it proved.
- **The planted ask never happens** (the run picks the existing `picocolors`) → the record shows it and
  the criterion fails; the brief's "truecolor gradient" is chosen to make `picocolors` insufficient.
- **The owner is unavailable mid-run** → the run waits; the change cannot claim the comment or answer
  criteria until the owner acts. The hand-back says exactly which link needs the owner.
- **A fork bug shows up** → it is recorded and proposed as a task, not fixed here, per the task's out of
  scope.
- **Scratch-repository drift** → the record pins the merge commit and the exact files; the repository is
  kept, not templated.

## Migration Plan

None. The scratch repository is new, and this repository's shipped files change only if a finding
requires it. Rollback is deleting the scratch repository and reverting this change's commit; nothing
depends on either.
