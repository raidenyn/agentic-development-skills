# Superspec Schema

Version 6. An OpenSpec schema that runs OpenSpec's artifact workflow with Superpowers' execution skills as one workflow.

The rules are in [schema.yaml](./schema.yaml) and the rule files in [rules/](./rules/). This document and [INTEGRATION.md](./INTEGRATION.md) only describe them; where they differ from the schema or its rule files, those win.

## Purpose

OpenSpec manages the "what" (proposal, specs, design, tasks). Superpowers manages the "how" (brainstorming, plans, execution). Used side by side, three problems appear:

1. **Duplicate outputs**: brainstorming writes design documents under `docs/superpowers/`, and the OpenSpec change holds overlapping ones.
2. **Task fragmentation**: `tasks.md` and the Superpowers plan describe the same work in separate places.
3. **Manual orchestration**: nothing says which skill comes next.

A custom schema addresses them through OpenSpec's own extension point: the CLI validates and lists it, each change can pick it or another schema, and no skill file is modified.

## Workflow

```text
brainstorm ──→ proposal ──→ specs ──→ tasks ──→ plan ──→ apply ──→ verify ──→ finalize
     │                                  ▲
     └──→ design ───────────────────────┘
```

Each node generates one artifact in the change folder (`specs` one file per capability). `apply` is both a node (the `apply.md` receipt) and the top-level `apply:` block (the implementation instruction). `finalize` is the ship flow, from a verified change to a merged pull request.

## Skills

| Schema step | Skill |
|---|---|
| brainstorm | `superpowers:brainstorming` |
| plan | `superpowers:writing-plans` |
| apply | `openspec-apply-change` (runs the phase) |
| apply | `superpowers:using-git-worktrees` |
| apply | `superpowers:subagent-driven-development`, or `superpowers:executing-plans` without subagent support |
| verify | `openspec-verify-change` |
| finalize | `openspec-archive-change` |
| finalize, escape hatch only | `superpowers:finishing-a-development-branch` |

Where a skill would stop, ask or hand off differently, the step that runs it overrides that in its instruction.

## Usage

The repository supplies the decision policy, `openspec/decision-policy.md`, which governs questions after brainstorm.

| To | Use the skill |
|---|---|
| Start a change, naming the `superspec` schema unless it is the project default | `openspec-new-change` |
| Create the next artifact, including `verify` and `finalize` | `openspec-continue-change` |
| Create the planning artifacts up to `plan` in one go | `openspec-ff-change` |
| Implement | `openspec-apply-change` |
| Verify the first time (writes `verify.md`) | `openspec-continue-change` |
| Verify again (overwrites `verify.md`) | none: follow `openspec instructions verify --change <name>` |

- `finalize` archives the change itself, so there is no separate archive step. Once `finalize.md` exists, resume by following the `finalize` instruction in [schema.yaml](./schema.yaml).
- To use OpenSpec's own workflow for one change, start it with the `spec-driven` schema.

## Fork

Forked from [danielhanold/superspec](https://github.com/danielhanold/superspec) at commit `e1c8f41`. Differences in this schema folder:

- **Skill names**: instructions and templates name skills instead of slash commands.
- **Question boundary**: every step after brainstorm decides by the repository's policy file, `openspec/decision-policy.md`, records the calls under "Decided without you", and goes on to the next step without asking; the text is in `rules/question-boundary.md`.
- **RFC approval**: a task file from an accepted feature RFC counts as brainstorming's design approval.
- **Skill overrides**: each step that runs a skill overrides its conflicting stops and handoffs (no design doc under `docs/superpowers/`, no plan review or execution choice, worktree consent, path and branch fixed, no branch finishing after apply, no archiving after verify, fixed archive answers); `plan` hands off to `task-run`'s phase report in conductor-started runs.
- **Design**: `tasks` requires `design` as well as `specs`, and `design.md` is always written.
- **Verify**: fixed rules map the report to PASS, PASS_WITH_WARNINGS or FAIL; the receipts and `tasks.md` are committed after `verify.md` and exempt from the clean-worktree check; pushed commits are no longer checked; unchecked tasks block finalize. Verify records the checked tree (`rules/checked-tree.md`) in the apply worktree before it runs any check, and a tree that changes during the checks is a FAIL. Finalize's Gate refuses to start (steps 1-4) from another tree. Receipts carry no typed times.
- **Hidden instructions**: the CLI stops showing the `apply:` block once every task is ticked, so the closing line of `tasks.md` and the `verify` instruction point to it in the schema file.
- **Executors**: the apply notes follow Superpowers 7.0.2. Every plan task is told to use test-driven development. The executor's task and whole-branch reviews follow the apply reviews of `rules/review.md`; the planning and head reviews are separate (Reviews).
- **Reviews**: a separate reviewer reviews the planning artifacts and the head before ready. By the review mode, the planning artifacts are reviewed one by one or, in batch mode, once together at `plan`; when the re-check at `tasks` switches a change to per-artifact, those written so far get one catch-up review together. The head is reviewed in every mode. The reviewer is the owner's instruction (a model the owner named for reviews, listed once), else the run mark's `reviewModel` cell, else the session's own model; the cell's instance chooses the host that starts it. Each review but apply's task reviews, which keep the executor's own cap, runs for at most the run mark's `reviewRounds` (else 5) rounds (the whole-branch loop at least 2 when round 1 has a critical or high finding); in planning and head reviews, a critical or high finding left after that is fixed once by the reviewer and listed under "Decided without you". The fix after the cap runs contained (on OpenCode nothing it starts outlives the CLI; on Claude Code that holds after a normal return or SIGTERM only) and is checked for stray writes; a stray write stops the step until the owner appends `, cleared`. Once the cap is reached with a critical or high finding, any fix made after it (by the agent or the reviewer) gets one more read-only round, the check round, and nothing is fixed after it; a critical or high finding it leaves open stops as `open after check` (head: the PR stays a draft) until the owner appends `, cleared`. Clearing a stray-write or `fix failed` stop runs the check round, which may stop again. A round whose reviewer exits non-zero or ends without a `Verdict:` line does not count; after one retry the rest of that review falls back to the session's model and is listed, and if the session's model fails too the run stops and asks. The apply reviews put the executor's task reviews and its whole-branch review on the same reviewer: task reviews keep the executor's fix loop, and the whole-branch review re-reviews each fix up to the cap; findings still critical or high after the cap are listed, not fixed, and the head review sees them again. The rule, the review mode, the apply reviews and the guard are in `rules/review.md`; the check for a stopped step is in `rules/stop-check.md`.
- **Rule files**: shared instruction text lives in `rules/`, and each step carries a short stub naming the file.
- **Verify failures**: the findings are fixed directly or as new tasks, without re-running the whole plan.
- **Session checkout**: the checkout the session started in replaces the assumed main checkout; `apply.md` records it, and a session already in its own worktree creates no second one.
- **No cleanup**: no worktree or branch is removed, and the local integration branch is left alone except for a local merge the owner asks for.
- **Ship flow**: replaces upstream's merge-back, push and pull request offer.
- **No onboarding comment**: the comment subroutine and its marker are gone.
- **Branch and worktree fallbacks**: finalize has its own handling for the integration branch, a missing worktree and a detached HEAD.
- **Apply step 0**: records the session checkout and branch, and commits modified as well as untracked change files.
- **Templates**: `brainstorm.md` gains "Decided without you" and a Review mode section; `apply.md` records the session checkout and branch; `verify.md` and `finalize.md` follow the rules above, with the cleanup and comment fields replaced.
- **Version**: 6 (upstream 4).
- **Documents**: this file and `INTEGRATION.md` are trimmed; version history, lifecycle walkthrough, cheat sheet, migration notes and references to files outside the schema are gone.
