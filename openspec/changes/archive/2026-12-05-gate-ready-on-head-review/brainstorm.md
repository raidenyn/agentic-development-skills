## Design Summary

Issue #146: nothing ties a review to the commit that merges. In PR #141 three production commits landed
after the last review round and auto-merge was armed on them; in PR #127 a merge of `main` went in after
the reviewed head.

The change adds three pieces, all reading the record the Superspec finalize step already writes: the
`Head review: <rounds> rounds, reviewer <model>, <outcome>, head <sha>` line in the PR body's
orientation section (schema finalize step 9). #145 closed without a separate machine-readable review
record (owner, 2026-12-05), so this line is the record the issue's "newest head review record" means.

1. **A `head-review` check** in the hooked-rules tool (`src/hooked-rules/lib/head-review.mts`). It
   applies to a PR that changes a path under `openspec/changes/`; any other PR passes with a notice.
   Given such a PR, it passes when the PR body has a `Head review:` line (any outcome; a
   `Head review stopped` line never counts) whose `<sha>` is an ancestor of the PR's head, and every
   commit in `git rev-list <head> ^<sha> ^<base tip>` (the base fetched into a private ref) is exempt:
   - a commit that changes only paths under `openspec/changes/` (the change's receipts, archived or
     not), or
   - a two-parent merge whose second parent is an ancestor of `origin/<base>` and whose tree equals
     `git merge-tree --write-tree` of its parents (a merge of the base branch with no hand-resolved
     conflict).
   Otherwise it returns a failure text that names the oldest commit not covered and says what to do
   (run the head review again; the owner can run the command themselves). `gh` or `git` missing,
   unauthenticated or offline each have their own failure text.
2. **An agent-session gate**: a rule file `.agents/hooked-rules/repo-head-review-ready.md` with `gates`
   on `gh pr ready` and `gh pr merge`, `exempt` for `gh pr ready --undo` (finalize step 7 turns a PR back
   into a draft with it) and `gh pr merge --disable-auto`, and `requires: ["head-review"]`. The
   hooked-rules handler resolves `head-review` as a reserved built-in proof with the gated command in
   hand, so it checks the PR the command names (number, URL or branch), else the current branch's PR.
   Other merge paths (`gh api`, the web UI) are not gated; CI is the backstop.
3. **A CI check**: a `hooked-rules` CLI command (`head-review --pr <n>`) and a workflow
   `.github/workflows/head-review.yml` in this repository that runs the base commit's copy of it, like
   `pr-title.yml`, with full history, the PR head fetched and a read-only token, on `opened`, `edited`,
   `synchronize`, `reopened` and `ready_for_review`. A draft PR passes with a notice (it cannot merge),
   and so does a base whose copy has no `head-review` command yet (the PR that adds it). Finalize pushes
   before it writes the new `Head review:` line, so the push's run fails until the body edit's run
   passes.
4. **The harness-audit checklist** gains an item: a review that covers the merged head, enforced by the
   agent gate and the CI check, with the onboarding steps (rule file, workflow, required status check).

## Alternatives Considered

### Alternative A: A new proof in a new handler (or in verify-gate)
- **Approach**: a handler exposes `head-review` through the runtime's `proofs` map, like `verify-pass`.
- **Pros**: uses the existing runtime contract unchanged.
- **Cons**: a runtime proof receives only the context, not the gated command, so it cannot tell which PR
  `gh pr ready 123` names and would check the current branch's PR instead; a new handler is a new tool to
  install and lock.
- **Why not chosen**: it can pass a command that targets another, unreviewed PR.

### Alternative B: A built-in proof in hooked-rules plus a CLI command for CI (chosen)
- **Approach**: hooked-rules resolves `head-review` itself, with the command, and its CLI runs the same
  check in CI.
- **Pros**: one implementation for the gate and CI; checks the PR the command names; no runtime or event
  contract change; ships with an existing tool, so onboarding is a rule file and a workflow.
- **Cons**: hooked-rules gains a proof name that is not another handler's, and network calls (`gh`) in a
  `tool.before`, bounded by the handler's deadline and fail-closed.
- **Why not chosen**: chosen.

### Alternative C: CI check only (required status check)
- **Approach**: no session gate; branch protection requires the check.
- **Pros**: covers every merge path.
- **Cons**: an agent still arms auto-merge on an unreviewed head and learns of it only from a red check;
  repositories without branch protection get nothing.
- **Why not chosen**: the issue asks for the session gate; the owner chose gate and CI check together.

## Agreed Approach

Alternative B. The owner chose the session gate plus a CI check, and an item in the harness-audit
checklist so onboarding a repository adds the CI check (2026-12-05). Any `Head review:` outcome passes,
as in the schema's Ready step (owner, 2026-12-05).

## Key Decisions

- The record is the PR body's `Head review:` line; no new record is written.
- Any outcome of a `Head review:` line passes (`clean`, `capped`, `fixed after cap`, `owner cleared`);
  `Head review stopped` never passes. Owner's answer.
- The check compares with the PR's head on GitHub (`headRefOid`), which is what merges, not local
  `HEAD`; a head commit missing locally is a failure that says to fetch.
- Exempt commits: only-`openspec/changes/` commits (any change folder, broader than the issue's "the change's receipts", since no code lives there) and clean merges of the base branch.
- Gate and CI check both; harness-audit checklist item for onboarding. Owner's answer.

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): fails — hooked-rules-delivery, harness-audit-checklist and a new head-review check capability
- No breaking spec change: holds — additive gate, CLI command and workflow
- No migration: holds — other repositories opt in by adding the rule file and workflow
- Small work (8 or fewer checkboxes): fails — about 10 tasks expected
- No sensitive area: fails — the gate denies merges, a permission-like control

## Decided without you

- Owner settings (listed in the PR, not done here): add `head-review` to the `main` ruleset's required checks; guard `.github/workflows/`.
- Open paths (named in `references/head-review.md`): `gh api` and the web UI; a push after auto-merge is armed without a required check; an option value that spells `--undo` or `--disable-auto` makes the segment exempt; a `GH_REPO`/`GH_HOST` assignment is denied rather than checked; a continuation before the subcommand; an `export GH_REPO` in an earlier segment; a fork clone whose `origin` is the fork; a second call inside an exempt segment; a multi-line `--body` (use `--body-file`); prefix forms (`X=$(cmd) gh`, quoted assignments, `time -p`, `env -u`, `sudo -E`, `xargs`, `bash -c`); the record is self-attested.
- Superspec fork follow-up: a step that returns from step 11 to the step 9 head review.
- After `harness:update`, an OpenCode session must be restarted to load the 0.9.0 handler (Claude Code loads the handler per hook call).
- A missing `git` ends with the PR's recovery line, not the no-PR line, since it is found after the PR is read.
- Review mode: per-artifact (criteria: scope, small work and sensitive area fail)
- Record read by the gate: the PR body's `Head review:` line, since #145 closed without a separate review record (assumption in the issue contradicted by the code; the line is what schema step 10 already reads).
- Gate also covers plain `gh pr merge` (it merges at once, which is worse than auto-merge); `--disable-auto` is exempt.
- The `head-review` proof is built into hooked-rules (resolved with the gated command) rather than a runtime proof of a new handler, so it checks the PR the command names.
- Scope: a PR that changes nothing under `openspec/changes/` passes the gate and CI with a notice, so the owner's own and dependency PRs are not blocked; CI also passes a draft (it cannot merge), the gate does not (`gh pr ready` is the transition it guards).
- A merge of the base is exempt only when its tree equals the automatic merge of its parents; a hand-resolved conflict needs a new head review.
- Proposal review round 1 (claude-opus-5-5): 0 critical, 4 high, 5 low. Fixed: `gh pr ready --undo` exempt; the CI workflow's history, head fetch, token and bootstrap; gate and CI share one scope; a conflict-resolved base merge is not exempt; failure texts for `gh`/`git` problems; the reserved built-in proof name; the push-then-edit CI flicker; the commit range `<head> ^<sha> ^origin/<base>`; other merge paths named as not gated.
- Proposal review round 2 (claude-opus-5-5): 0 critical, 2 high, 4 low. Fixed: a push after auto-merge is armed is stopped only by a required `head-review` check, which the owner adds to the `main` ruleset (listed, not done here); the denial on a ready PR names the recovery (`--undo`, head review, ready) and the schema's missing loop back to step 9 is a follow-up for the superspec fork; the Superspec-PR test uses `git diff --name-only`; the check fetches the base and PR head; CI permissions, `GH_TOKEN` and the bootstrap test; a Git older than 2.38; `-R`/`--repo` and another repository's PR.
- Proposal review round 3 (claude-opus-5-5): 0 critical, 2 high, 6 low. Fixed: `head-review` resolves once per matching segment with that segment's PR; the record is the single `Head review: ` line of the orientation section before `## Decided without you`, its sha resolved with `rev-parse --verify`, stopped lines ignored; the Push rule's merge is not exempt; each call bounded, with a timeout text; fetches go to private refs under `refs/agent-harness/head-review/`; the workflow's triggers, checkout, permissions and CLI call; the missing schema loop back to step 9 is to be named as an open path in the spec.
- Proposal review round 4 (claude-opus-5-5): 0 critical, 2 high, 7 low. Fixed: only the check's code is protected by the base checkout, guarding the workflow file is the owner's setting (listed); CI runs `gh auth setup-git` so the check's fetches work in private repositories; a notice passes silently in the gate; private refs carry the PR number and pid and are deleted; a conflicting `merge-tree` (exit 1) is not exempt; "first not covered" is in `rev-list --reverse --topo-order` order; the two deliberate differences from the issue and the draft difference are stated. Left to the specs: the two `hooked-rules-delivery` requirements to modify and the joined failure texts.
- Proposal review round 5 (claude-opus-5-5): 0 critical, 1 high, 8 low. Fixed: the path rule applies only to one-parent commits, a merge is exempt only by the merge rule, root and octopus commits never; the head is `headRefOid`, a differing fetched head retries once then fails; the step-9 push runs on a draft, so the flicker claim is replaced by the ready-PR case; the workflow tests for `lib/head-review.mjs`, sets up Node and has a per-PR `concurrency` group; "another repository" means a `-R`/URL target, not a fork; each call is bounded by the time left; `<sha>^{commit}`. Left to the specs: the two `hooked-rules-delivery` MODIFIED requirements and the joined failure format.
- Proposal check round (claude-opus-5-5): 0 critical, 0 high, 2 low; the round 5 high fix resolves its finding. Lows left as found (nothing is fixed after the check round): the root/octopus sentence sits in the scope bullet, not the coverage bullet; the "head moved during the check" failure has no named text (the specs give it one).
- Proposal review: 5 rounds, capped.
- Design review round 1 (claude-opus-5-5): 0 critical, 1 high, 11 low. Fixed: a table of `gh pr ready`/`merge` options that take a value, `--`, unknown options and shell expansions fail closed; the check's deadline is `ctx.deadline − 1500 − 200 ms` with no per-call cap; spawn errors and `gh` auth failures mapped to texts; exit codes 1 vs other for `merge-base`/`merge-tree`; an ambiguous short sha; `segmentSpans` for the unmasked segment text; CLI `--root`; `head-review` taken out of `resolveProofs`; an injectable runner for tests; a `cd` in the command is not followed, on purpose; the proposal's ref name aligned; how the workflow and pointer block are checked.
- Design review round 2 (claude-opus-5-5): 0 critical, 3 high, 7 low. Fixed (applied after round 4, as two edit scripts failed and left the file unchanged): truncated output fails the step in both runners; the check's order (D0: scope and CI draft notice before the record is parsed); the CLI keeps `--repo DIR`; `Ctx` gains `spawn`, the factory a `runner`; a quoted `-R` pattern test; an optional `- ` before `Head review:`; the workflow test; the build needs no listing. Rejected low 10 (map each decision to requirements): the specs name the decisions they implement.
- Design review round 3 (claude-opus-5-5, on the round-1 text): 0 critical, 1 high, 4 low. Same fixes, plus: usage errors exit 1 through `io.fail`; the runner is bound to `repoRoot`; `gh` missing reads `spawn gh ENOENT`; the workflow test matches lines with regexes; `--auto --disable-auto` is exempt; `head-review` is removed only from the list passed to `resolveProofs`.
- Design review round 4 (claude-opus-5-5, on the round-1 text): 0 critical, 2 high, 5 low. Fixed: the `--repo DIR` flag (as above); where a `gh` call starts (the gate match) and ends (`then`, `do`, `)`, redirections, a word holding `)` or a backtick) with tests; `git is not installed` and a rejected spawn mapped to one result shape; `tool.json` tools unchanged. Low 3 (delta specs) is the next step.
- Design review round 5 (claude-opus-5-5): 0 critical, 2 high, 7 low. Fixed: D7 names its own prefix (the `repo-commit-types.md` form, which gates `$(gh …)` and backticks), not the push rule's; D10 is item `C16`, appended after C15 with title, priority and Add steps that name no concrete tool; a `Head review:` line without a sha has its own text; one fail-closed character list; Git older than 2.38 is `merge-tree` exit 129; one `git log` call lists the commits and files; D0 moved first and `-h`/`--help` exempt; `-R` sits after `pr`, not before it. Low 5 (`execFile` overflow) fixed in the next edit.
- Design check round (claude-opus-5-5): 0 critical, 0 high, 1 low; both round 5 high fixes resolve their findings. Low left as found: C16's "Backed by" has no date, unlike C15's.
- Design review: 5 rounds, capped.
- Specs review round 1 (claude-opus-5-5): 0 critical, 0 high, 5 low; review clean. Low findings fixed: the option table copied into the spec; `-h`/`--help` no longer exempt (an unquoted `--subject --help` would have armed auto-merge unchecked); "once per distinct selector" wording; the self-attested record named as an open path; a requirement title matched to its body.
- Specs review: 1 round, clean.
- Tasks review round 1 (claude-opus-5-5): 0 critical, 1 high, 3 low. Fixed: task 4.2 lists the open paths and owner settings under "Decided without you" so finalize puts them in the PR body; pattern tests go in `tests/integrations/hooked-rules/delivery.test.mts`; `pointers --ci` is rejected; task 1.1 names the old-Git case.
- Tasks review round 2 (claude-opus-5-5): 0 critical, 0 high, 10 low; review clean. Low findings fixed: the reader re-runs the gate with `exec` for the match end; CLI argument parsing in its own function and USAGE tests updated; usage-error tests that fail only for the new reason; the no-blow-up inputs; the recovery text on drafts too and re-arming auto-merge; the exempt-path wording matches the check; the CI scenario allows a cancelled run; a two-PR integration case.
- Tasks review: 2 rounds, clean.
- Plan review round 1 (claude-opus-5-5): 0 critical, 1 high, 6 low. Fixed: `pnpm run build` before integration tests and commits, Task 2 imports the built copy; the plan's `HeadReviewInput` wins over D5; `ghRepo` vs the CLI's `dir`; `resolveHeadReview`'s own race; `ENOENT` normalised for `ctx.spawn`; the receipt-and-verify closing step; a note not to run `gh pr ready`/`merge` before Task 8.
- Plan review round 2 (claude-opus-5-5): 0 critical, 1 high, 6 low. Fixed: ref cleanup gets its own 500 ms after the check's end, which moves to `ctx.deadline − 2200` (spec, design D5 and plan aligned, with a timeout cleanup test); `resolveHeadReview` owns the one race; D9's `concurrency` uses `group:`; build and assets in each commit step; D5 renamed to `ghRepo`; tests for a line outside the markers and the ambiguous text; the pre-Task 8 warning covers every session on the branch.
- Plan review round 3 (claude-opus-5-5): 0 critical, 2 high, 6 low. Fixed: `readTarget` takes one segment's masked and original text; a shared `headReviewSegments` uses `requiredRules`' per-segment gate/exempt test, so an exempt segment is never checked; the gate regex written once in the plan; `readTarget` takes `rule.gates` regexes; the two-PR test's wording; Task 8's two commits' files; the fake runner matches by regex; other runner errors map to `<command> failed: <error>`.
- Plan review round 4 (claude-opus-5-5): 0 critical, 2 high, 6 low. Fixed (partly after round 5, as an edit script stopped midway): failures before the PR number is known get their own recovery line; cleanup calls get their own capped timeout; unit tests run with the unit preload; C16's "Backed by" dated in design and plan; the stale installed copy before Task 8 is harmless; duplicate PR keys tested; `readTarget` slices to the segment's end; the no-blow-up inputs match tasks.md.
- Plan review round 5 (claude-opus-5-5): 0 critical, 1 high, 3 low. Fixed: the no-PR recovery line is now in the spec ("Head-review check: failure texts", with a scenario) and design D4, and the plan points to it; cleanup's timeout is `min(500, deadline + 700 − now)` from `HeadReviewInput.deadline`; cleanup runs only once the fetch was attempted; an option value spelling an exempt word is named as an open path (spec and design risks).
- Plan check round (claude-opus-5-5): 0 critical, 0 high, 2 low; the round 5 high fix resolves its finding. Lows left as found (nothing is fixed after the check round), for apply to honour: (1) a missing `git` comes after the PR is read, so it ends with `RECOVERY(n)`, not `RECOVERY_NO_PR` as plan line 19 and D4 list it; (2) Task 8 Steps 2 and 3 must also name "an option value that spells `--undo` or `--disable-auto` makes the segment exempt" (spec "Head-review exempt words in option values").
- Plan review: 5 rounds, capped.
- Reviewer: fable for this review (owner instruction: "Review with Fable. Max 5 times."), a review of all planning artifacts together, at most 5 rounds.
- Fable review round 1 (fable): 0 critical, 2 high, 20 low. Fixed: the fetch adds `--refmap=` so `origin/<base>` does not move, and the integration test advances the remote's `main` first; a gated command continued with `\` fails closed with its own text (design D11, spec edge cases). Lows fixed: a second gated call, a `#` comment, `$(…)` groups and unterminated quotes, attached short options (gate and reader), `GH_REPO=`/`GH_HOST=` fail closed, exempt words before `)`, case-insensitive repository match, a missing `git` uses the PR's recovery line, one `update-ref --stdin` cleanup, the runner's own timer and no prompts, stale refs of dead pids swept, marker lines defined, unknown command still exits 2, the exempt-word open path in tasks and plan, the rule moved to the `hooked-rules-delivery` capability in the proposal, the stale "plan wins" note removed, docs in `references/head-review.md`, C16's "Backed by" without issue numbers, the owner's `openspec/changes/`-only PRs as a risk, an OpenCode restart after `harness:update`. Left: a renamed repository whose `origin` keeps the old name fails (listed in design).
- Fable review round 2 (fable): 0 critical, 1 high, 12 low. Fixed: ref cleanup is two argv-only `git update-ref -d` calls in parallel (the supervisor's spawn has no stdin), with a test through a fake `ctx.spawn`. Lows fixed: the stale sweep lists refs with `for-each-ref` and judges age from `<epochms>` in the ref name, not a pid; `GATE_SOURCE` and D7 include `-Rx`; group-versus-stop precedence stated; `repoSlug` takes the last two path segments so the integration tests' bare `origin` at `a/b.git` works; the `0.8.0` CLI test assertions and `references/head-review.md` in Task 8's files and commits; about 508 lines in the harness-audit skill accepted; runner timer and no-prompt env tested where the runners are made; two further open paths named; D11 referenced; `git -c core.quotePath=false -c log.showSignature=false`; the check's end moved to `ctx.deadline − 2400` and the result fixed before cleanup.
- Fable review round 3 (fable; its first attempt failed on the usage limit and was retried): 0 critical, 1 high, 11 low. Fixed: `-R`/`--repo` before `pr` is valid `gh` and is now gated and read (correcting design round 5's "`-R` sits after `pr`"). Lows fixed: Task 4's stale deadline; the check's end moved to `ctx.deadline − 2600` so cleanup ends 300 ms before the cutoff; `repoSlug` drops a PR URL's `/pull/<n>` first; more ungated prefix forms named as open paths; exempt words only after their subcommand; `--flag=<value>` on a no-value option fails closed; the feature-branch merge scenario's pulled-in commits pinned; the reader's texts get the prefix and `RECOVERY_NO_PR` in `resolveHeadReview`; the proposal's CLI call has `--ci`; `-c log.diffMerges=off`; the two-host clause dropped from the rule scenario.
- Fable review round 4 (fable): 0 critical, 0 high, 9 low; review clean. Low findings fixed: shell keywords no longer stop the read and a redirection before the selector fails closed; a selector starting with `-` fails; early timeouts use `RECOVERY_NO_PR` and the stale sweep's place in D0 is stated; a fork clone, a second call inside an exempt segment and a multi-line `--body` are named open paths; `-c diff.ignoreSubmodules=none` and `--no-recurse-submodules`; one test ties the rule's gate to `GATE_SOURCE` (moved to `tests/support/head-review-gate.mts`); "about 17 s"; the brainstorm's range uses the private base ref; a tasks-to-plan map. Left as found: the main spec's C15 walk-order scenario still holds but skips C16.
- Fable review: 4 rounds, clean.
- Reviewer: opus for apply reviews (owner instruction: "Use Opus for review")
- Apply: executor subagent-driven-development; implementers on Opus (tasks 1, 3, 4) and Sonnet (2, 5, 6, 7, 8); reviews on opus via `claude -p --model opus --permission-mode plan` (Apply reviews).
- Apply, task reviews (opus): tasks 1-7 clean on round 1 (lows only, ledgered); task 8 round 1 had 1 high (the reference told readers to copy two files "from this repository"), fixed by embedding the rule and workflow in `references/head-review.md`, re-review clean.
- Apply ruling: the 0.9.0 version bump and `harness:update` were brought forward from task 8 to task 1, because the verify gate needs the installed copy to match the assets; the version was bumped once, and later tasks ran `harness:update` at 0.9.0.
- Apply, whole-branch review round 1 (opus): 0 critical, 0 high, 4 low; fixed in 27f0fb61 (`--pr` with a flag value is a usage error, case-insensitive record sha, earliest gate match, workflow `timeout-minutes: 5`, the no-prompt env test).
- Apply, whole-branch review round 2 (opus): 0 critical, 0 high, 0 low.
- Unrelated failing check: timing tests (`gate pattern has no backtracking blow-up`, `a long command masks quickly`, a hook-runtime supervisor test) failed under machine load (load average 15-19) and passed on rerun.
- CI (git 2.56.1): `private refs removed` failed because the test pushed to the origin path, which newer git also records in the clone's `origin/main`; the test now has the bare origin fetch the commit itself. The validate job's `telemetry.test.mts` timing test (stalled receiver) is unrelated and was left to the rerun.
- Reviewer for head: claude-opus-5-5, the session's own model (no owner instruction covers the head review, no run mark).
- Head review round 1 (claude-opus-5-5, head 45467ff6): 0 critical, 0 high, 2 low; review clean. Lows left as found: the stale-ref sweep runs first and fails the check on a timeout (design D0/D11 text drift, already in verify.md); `repoSlug` compares `owner/name` only, not the host, as the spec asks.

## Open Questions

None.
