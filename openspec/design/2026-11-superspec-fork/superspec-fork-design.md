# Design: Fork Superspec and ship the change through to merge

| Field | Value |
|---|---|
| Status | Draft |
| Date | 2026-11-29 |
| Decider | Repository owner (raidenyn) |
| Revises | [ADR: Override the schema's owner stops with a hooked rule](../archive/2026-11-unattended-task-runs/adr-override-schema-stops-with-a-hooked-rule.md) (its premise that the schema is not ours to edit) |

## Intent

Every repository of the owner that uses OpenSpec runs the `superspec` schema, copied from
[`danielhanold/superspec`](https://github.com/danielhanold/superspec) by `superspec-init`. Two things
in it get in the way:

- It points agents at `/opsx:*` commands. OpenSpec 2 has none; each workflow is a skill
  (`openspec-apply-change`, `openspec-continue-change`, …).
- It hands procedural next steps back to the user: "offer to open a PR", "proceed via
  `/opsx:continue`", and the OpenSpec skills' own "ask me to apply it". The owner wants the agent to
  carry a change from implementation to merge without being prompted at each step.

The fix must reach all repositories, not only this one.

## Goals

- One customized schema, maintained in one place, installed into every repository by `superspec-init`.
- No `/opsx:*` references in anything that steers an agent.
- After the last apply task the agent, in the same run, goes through verify, closeout, sync and
  archive, opens the PR, and keeps it moving until it is merged.
- Breakage caused by OpenSpec or Superpowers releases is caught by CI, not by a failed run.

## Non-goals

- Changing the OpenSpec CLI or the generated `openspec-*` skills. They stay as the CLI writes them.
- Changing Superpowers skills.
- Putting the schema into this repository or packaging it as a skill. It has no data specific to this
  repository (see Approaches).
- Repository-specific rules (Conventional Commits types, verify command, push-after-verify,
  unattended runs). They stay in each repository's `openspec/config.yaml` and `.agents/hooked-rules/`.
- A prescribed way to watch a PR. That is the host's business (see Monitoring).

## Anti-goals

- An agent that stops after "PR created, let me know" — the fork failed if this still happens.
- An agent that waits by blocking the session or polling in a loop.
- Skipping questions only the owner can answer. Design approval in brainstorm, open decisions and
  reviewer questions still go to the owner. Only procedural "shall I do the next step?" prompts go.
- Silent loss of an existing feature (see What is dropped).

## Facts that shaped this

- Upstream is one author, 71 commits, all between 2026-05-03 and 2026-05-26 (v1 → v4 in three weeks),
  nothing since; no open issues or PRs; MIT license. Our copy equals upstream `e1c8f41`.
- What steers agents is `schema.yaml` (776 lines) and 9 templates (396 lines). The rest of the repo is
  docs, design notes and images.
- `/opsx` occurs 13 times in `schema.yaml`, 9 times in the templates, about 50 times in the schema's
  README and INTEGRATION docs. In the generated `openspec-*` skills it appears only as a trigger alias
  in descriptions, which is harmless.
- The schema names 8 Superpowers skills. The real maintenance load is drift in OpenSpec and
  Superpowers, not upstream Superspec; the `/opsx` references are exactly such drift.
- OpenSpec schemas have no schema-wide instruction field; text reaches the agent through each
  artifact's `instruction` and the top-level `apply.instruction`, delivered by `openspec instructions`,
  which every `openspec-*` skill calls.

## Approaches

1. **GitHub fork of `danielhanold/superspec` (chosen).** `superspec-init` points at the fork. Keeps the
   upstream history, so `git merge upstream/main` takes any future upstream change. CI lives in the fork.
   Nothing here is specific to one repository, so nothing ties it to this repo.
2. **Ship the schema from this repo as a skill asset.** Gets this repo's release and CI machinery, but
   the schema is not a skill, and `superspec-init` lives in the owner's dotfiles, not here. Rejected as
   more machinery for no gain.
3. **No fork, overrides only** (`config.yaml` rules and hooked rules in each repository). The schema's
   text would keep saying `/opsx` and "offer the PR", every repository would carry the same overrides,
   and the overrides would argue against the text they override. Rejected.

## Design

### The fork

- [`raidenyn/superspec`](https://github.com/raidenyn/superspec), a GitHub fork that already exists and
  is even with upstream `main` (0 ahead, 0 behind on 2026-11-29). Schema name stays `superspec`, so each repository's
  `schema: superspec` keeps working and `superspec-init --force` is the upgrade path.
- Schema `version: 5`. The schema README gains a short "Fork" section: upstream URL, base commit
  `e1c8f41`, and the list of differences from upstream.
- Keep upstream's `LICENSE` and credit.

### Remove `/opsx`

Replace every `/opsx:<cmd>` in `schema.yaml`, the templates, the schema README and `INTEGRATION.md`
with the OpenSpec 2 skill (`/opsx:apply` → `openspec-apply-change`, `/opsx:continue` →
`openspec-continue-change`, `/opsx:verify` → `openspec-verify-change`, `/opsx:archive` →
`openspec-archive-change`, `/opsx:sync` → `openspec-sync-specs`). Upstream's historical design notes
and plans under `docs/superpowers/` stay as they are; they are history.

### The flow after the last apply task

All of it in the same run, without asking:

1. **Verify** (`openspec-verify-change`). On FAIL, fix and re-verify (the existing convergence loop and
   its iteration limit stay). Stop only when the limit is hit or a fix needs the owner.
2. **Closeout**, as v4 does it: merge the worktree branch into the feature branch, remove the worktree,
   write and commit `finalize.md`.
3. **Sync and archive** the change on the feature branch with `openspec-archive-change`, which syncs
   the delta specs into the main specs as part of archiving, and commit. The instruction tells the agent
   to answer the skill's own "sync first?" and "proceed?" confirmations with yes rather than ask the
   owner. The PR then carries the updated main specs.
4. **Push and open the PR.** Title in Conventional Commits form, type inferred from the proposal
   (upstream's step 11a inference stays). If a PR for the branch already exists, the push updates it and
   no new one is opened. The body orients the reviewer (see What is dropped).
5. **Keep the PR moving to merge** (see Monitoring).

`finalize`'s instruction becomes this whole sequence; the verify routing in `apply.instruction` step 4
points to it instead of to `/opsx:continue`.

### Monitoring

The schema states the outcome and leaves the mechanism to the host:

- React to failing checks, merge conflicts and review comments: fix, or answer a comment with the
  reason not to change; reply on the thread.
- Act only on comments and reviews from accounts with write access to the repository; others are
  noted in the report, not acted on.
- Run the repository's verify before every push.
- The agent never merges the PR itself; merging stays with the owner (or auto-merge the owner armed).
- Done when the PR is merged or closed, or when something needs an answer only the owner can give.
- Use whatever PR watching the host provides. Never wait by blocking the session or by polling in a loop.
- If the host cannot watch, say so in the final report: PR link, current state, and that monitoring is
  not running.

A review comment that changes the spec after archive is fixed in the archived change and the main specs
directly.

### No hand-back

Add one paragraph to the instruction of every artifact that ends a step (`brainstorm`, `plan`, `apply`,
`verify`, `finalize`) and to `apply.instruction`:

> When this step is done, go on to the next one yourself. Do not end with an offer such as "ask me to
> apply it" or "want me to open a PR?". Stop only for a decision only the owner can make, and then ask
> that question.

This reaches the `openspec-*` skills, because each of them fetches these instructions. A repository
that still sees a model stop can add a hooked rule; that is that repository's extra, not part of the fork.

### CI in the fork

A GitHub Action on push, PR and a weekly schedule:

- Install the OpenSpec CLI (latest), and run `openspec schema validate superspec` in a scratch project.
- Fail if `/opsx` appears in `schema.yaml`, the templates, the schema README or `INTEGRATION.md`.
- Check out the latest Superpowers and fail if any `superpowers:<name>` the schema names has no skill.
- Report (warn, not fail) when `danielhanold/superspec` has commits after the recorded base.

The weekly run is what turns OpenSpec and Superpowers drift into a visible failure.

### Outside the fork

- `superspec-init` (owner's dotfiles, `~/.config/superspec/`): `SUPERSPEC_REPO` points at the fork.
  The `superspec-setup` skill text is checked for the new flow (finalize now opens the PR).
- This repo: an ADR records that the schema is now ours and supersedes the "never edit the schema"
  premise; install the forked schema with `superspec-init --force`. The existing hooked rules stay:
  `repo-superspec-finalize` still enforces running finalize in the same turn.
- Other repositories: `superspec-init --force` and review the diff, one PR each.

## What is dropped

- **Finalize step 11's interactive PR offer.** Replaced by opening the PR without asking.
- **The code-reviewer onboarding comment** (step 12 subroutine). Its content — what the change is,
  capabilities affected, reading order, implementation summary — moves into the PR body, so nothing is
  lost; it is just not a separate comment. On an already existing PR, it is posted as a comment as today.
- Nothing else. The escape hatch (`superpowers:finishing-a-development-branch`) and the convergence loop
  stay.

## Compatibility

- Unattended runs ([ADR: archive before review](../archive/2026-11-unattended-task-runs/adr-archive-before-review-and-watch-from-the-thread.md))
  open the PR as a draft and archive when checks are green. A repository's hooked rule for unattended
  runs still takes precedence; the fork's default is a ready PR with archive before it, which also keeps
  the owner's approval as the last step.

## Calls made in writing this up (owner to confirm)

- Schema name unchanged, `version: 5`.
- The PR opens ready for review, not as a draft; unattended runs keep their draft flow through their
  hooked rule.
- The agent never merges; it acts only on comments from accounts with write access.
- The onboarding comment's content moves into the PR body.
- Upstream's historical `docs/superpowers/` notes are left untouched.

## Left to the builder

- Exact wording of the instructions, and how `finalize.md` records the PR (it is written before the PR
  exists; recording "opened after archive" is enough).
- How the scratch project for `openspec schema validate` is set up in CI.
- Whether `INTEGRATION.md` is rewritten in full or trimmed to what changed.
