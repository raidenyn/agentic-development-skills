## Why

Nothing ties a review to the commit that merges. In PR #141 three commits that changed production code
landed after the last review round and auto-merge was armed on them; in PR #127 a merge of `main` went
in after the reviewed head. The Superspec finalize step already records the reviewed head in the PR body
(`Head review: … head <sha>`), but no check reads it, so an agent can mark a PR ready or arm auto-merge
on an unreviewed head (issue #146).

## What Changes

- New: a `head-review` check, shipped in the hooked-rules tool, for one PR:
  - It reads the PR with `gh` and fetches the base branch tip and the PR head (`refs/pull/<n>/head`) into
    private refs `refs/agent-harness/head-review/<pr>-<epochms>-<random>/{base,head}`, deleted when it ends, so
    remote-tracking refs are not moved and two worktrees do not collide.
  - It applies to a PR whose `git diff --name-only <base tip>...<head>` names a path under
    `openspec/changes/` (a Superspec change); any other PR passes with a notice. A root commit or a
    merge of three or more parents is never exempt. The head is `headRefOid`; if the fetched
    `refs/pull/<n>/head` differs (a push in between), the check retries once, then fails.
  - The record is the one line starting `Head review: ` between the PR body's two
    `<!-- superspec:orientation -->` lines and before their `## Decided without you` heading, ending in
    `head <sha>` (7 to 40 hex digits, resolved with `git rev-parse --verify <sha>^{commit}`). No such line, or more
    than one, fails. `Head review stopped` lines, cleared or not, are not the record and are ignored
    when a `Head review:` line is there. Any outcome of a `Head review:` line passes.
  - It passes when the reviewed commit is an ancestor of the PR head and every commit in
    `git rev-list <head> ^<reviewed sha> ^<base tip>` is exempt: a one-parent commit whose diff with
    its parent changes only paths under `openspec/changes/`, or a two-parent merge (exempt by this rule
    only, never by the path rule) whose second parent is an ancestor of the base tip
    and whose tree equals `git merge-tree --write-tree` of its parents (its exit 1, a conflict, means
    not exempt; so a hand-resolved conflict is not exempt, nor is the Push rule's `git pull --no-rebase` merge of the feature branch).
  - Each failure has its own text: no or several records, a reviewed commit not on the head, the first
    commit not covered in `git rev-list --reverse --topo-order` order, `gh` or `git` missing, unauthenticated or offline, a Git older than 2.38, a `-R`/`--repo` or URL naming a repository other than the checkout's
    `origin` (a PR from a fork is fine), and a step that ran out of time (each `gh` and `git` call gets at most the time
    left before the gate's proof cutoff, in the gate about 17 s, so a slow call fails with its own text
    rather than the bare `proof timed out`). A notice (not a Superspec PR, a draft in CI) passes: the gate passes silently, the CLI
    prints it with exit 0. A failure tells the agent how to recover: the finalize head
    review again (after `gh pr ready <n> --undo` on a ready PR), then ready and auto-merge again.
- New: hooked-rules resolves `head-review` as a reserved built-in proof, once per matching command
  segment, with the PR that segment names (number, URL or branch, `gh`'s `-R`/`--repo` honoured; else
  the current branch's PR), and joins the failures of all segments. A handler's runtime proof of that
  name is not used.
- New: this repository's rule `.agents/hooked-rules/repo-head-review-ready.md` gates `gh pr ready` and
  `gh pr merge` on `head-review`; `gh pr ready --undo` and `gh pr merge --disable-auto` are exempt, so
  finalize can still turn a PR back into a draft. The owner can still run the commands by hand. Other
  merge paths (`gh api`, the web UI) are not gated; the CI check is the backstop there.
- New: a hooked-rules CLI command `head-review --pr <n> --ci` (exit 0 on pass or notice, 1 on failure) that
  runs the same check, and a workflow `.github/workflows/head-review.yml`, job `head-review`, on
  `pull_request` types `opened`, `edited`, `synchronize`, `reopened` and `ready_for_review`. It checks
  out the base commit with `fetch-depth: 0` and no persisted credentials, runs that commit's
  `node .agents/harness/hooked-rules/cli.mjs head-review --pr <n> --ci` with `GH_TOKEN`, `gh auth setup-git`
  for the check's own fetches (private repositories too), and `contents: read` plus
  `pull-requests: read`. The base checkout keeps a PR from changing the check's code; the workflow file
  itself is read from the PR, as for `pr-title.yml`, so guarding `.github/workflows/` (a code owner or a
  ruleset rule) is the owner's setting and is not done here. A draft PR passes with a
  notice (it cannot merge; the check runs again at `ready_for_review`), and so does a base without
  `.agents/harness/hooked-rules/lib/head-review.mjs` (the workflow tests for the file, since the base's
  CLI has no such command), which covers the PR that adds it. It sets up Node from `.nvmrc` as
  `pr-title.yml` does and has a `concurrency` group per PR with `cancel-in-progress`. On a ready PR,
  a push fails the check until a new `Head review:` line names the head; the agent recovers as the
  failure text says. The CI check is what stops a push made after auto-merge is armed (finalize
  step 11 keeps pushing fixes while auto-merge stays armed), but only once the owner adds `head-review`
  to the required status checks of the `main` ruleset, which this change does not do. Until then that
  case stays open, and the PR body says so.
- New: a harness-audit checklist item for a review that covers the merged head, with the steps to add
  the gate and the CI check when onboarding a repository.
- hooked-rules `tool.json` version bump, the hooked-rules skill documents the proof and the command,
  and this repository's installed copy is refreshed.

Two deliberate differences from the issue's wording: the check compares with the PR's head on GitHub
(`headRefOid`, what merges), not local `HEAD`; and it gates every `gh pr merge` but
`--disable-auto`, since a direct merge is worse than auto-merge. The gate checks a draft PR (it guards
`gh pr ready`); CI passes one.

## Capabilities

### New Capabilities
- `head-review-coverage`: the `head-review` check (record, coverage, exempt commits, failure texts), the
  CLI command and this repository's CI workflow.

### Modified Capabilities
- `hooked-rules-delivery`: this repository's `repo-head-review-ready.md` rule, and a gate that requires
  a proof resolves the reserved built-in `head-review`
  proof inside the handler, once per matching segment with that segment's PR, not through
  `context.proof` and not once per name.
- `harness-audit-checklist`: a new item for a review that covers the merged head.

## Impact

- `src/hooked-rules/` (new `lib/head-review.mts`, handler proof resolution, `cli.mts`, `tool.json`),
  rebuilt `skills/agent-harness-hooked-rules/assets/` and `.agents/harness/hooked-rules/`.
- `.agents/hooked-rules/repo-head-review-ready.md` and the `AGENTS.md` pointer block.
- `.github/workflows/head-review.yml`; making it a required status check of the `main` ruleset is the
  owner's setting and is not changed here.
- Not changed: the Superspec schema (it comes from the raidenyn/superspec fork). Its step 11 does not
  return to the head review after a fix pushed once the PR is ready; the denial text carries the
  recovery, and a follow-up for the fork is listed in the PR.
- `skills/agent-harness-hooked-rules/SKILL.md`, `skills/harness-audit/SKILL.md`.
- Runs `gh` and `git` inside a `tool.before` hook, bounded by the existing proof cutoff and fail-closed.
  No hook-runtime or harness event contract change.
