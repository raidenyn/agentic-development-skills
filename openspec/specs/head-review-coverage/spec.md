# head-review-coverage Specification

## Purpose

A pull request that carries a Superspec change merges only the commits its head review covered. The
`conductor-guards` plug-in of the rule engine ships the `head-review` check, which reads the PR body's
`Head review:` record and fails while a later commit other than the change's own records or a clean merge
of the base sits on the PR head; the rule engine's gate and a CI workflow run it before an agent marks a
PR ready or merges.

## Requirements

### Requirement: Head-review check
The tool `conductor-guards` SHALL ship a check, `head-review`, that decides for one PR whether its `Head review:` record covers its head. The check SHALL run in this order: read the PR with `gh pr view`, check its repository, fetch, decide the scope, (in CI) pass a draft, read the record, check ancestry and coverage. It SHALL end with a pass, a pass with a notice, or a failure text starting `head-review: `.

#### Scenario: Covered head
- **WHEN** a Superspec PR's body has `Head review: 2 rounds, reviewer fable, clean, head <H>` and `<H>` is the PR head
- **THEN** the check passes

#### Scenario: Unreviewed commit after the record
- **WHEN** the record names `<H>` and one later commit changes `modules/rule-engine/src/rule-engine/handler.mts`
- **THEN** the check fails with `commit <sha7> "<subject>" after the reviewed head is not covered`

### Requirement: Head-review check: PR and repository
The check SHALL read `number`, `url`, `body`, `headRefOid`, `baseRefName` and `isDraft` of the PR. The PR's `owner/name` SHALL equal the checkout's `origin` (https or ssh form, compared without regard to letter case); otherwise it SHALL fail with `PR <url> is not in this checkout's repository`. A PR from a fork SHALL be checked like any other.

#### Scenario: Another repository
- **WHEN** the PR named is `https://github.com/x/y/pull/3` and `origin` is `a/b`
- **THEN** the check fails with `PR https://github.com/x/y/pull/3 is not in this checkout's repository`

#### Scenario: Fork PR
- **WHEN** PR 9 of `a/b` has its head in a fork and is covered
- **THEN** the check passes, its head fetched from `refs/pull/9/head`

### Requirement: Head-review check: fetch and head
The check SHALL fetch the base branch tip and `refs/pull/<n>/head` from `origin` into refs under `refs/agent-harness/head-review/<n>-<epochms>-<random>/`, without moving remote-tracking refs, and SHALL delete them when it ends. The head SHALL be `headRefOid`; when the fetched head differs, the check SHALL read the PR and fetch once more, then fail with `the PR head moved during the check; run the command again`.

#### Scenario: Refs left behind
- **WHEN** the check ends, passed or failed
- **THEN** no ref under `refs/agent-harness/head-review/` from that run remains and `origin/<base>` is unchanged

#### Scenario: Push during the check
- **WHEN** the fetched `refs/pull/<n>/head` differs from `headRefOid` twice
- **THEN** the check fails with `the PR head moved during the check; run the command again`

### Requirement: Head-review check: scope
A PR whose `git diff --name-only <base tip>...<head>` names no path under `openspec/changes/` SHALL pass with the notice `not a Superspec PR`, before any record is read.

#### Scenario: Dependency update
- **WHEN** a PR changes only `package.json` and `pnpm-lock.yaml` and its body has no `Head review:` line
- **THEN** the check passes with the notice `not a Superspec PR`

### Requirement: Head-review check: record
The record SHALL be the one line, between the PR body's first two `<!-- superspec:orientation -->` lines and before a `## Decided without you` line, that starts with `Head review: ` or `- Head review: `. No such line SHALL fail with `no Head review line`, two or more with `several Head review lines`, and one without a trailing `, head <7–40 hex digits>` with `the Head review line names no head sha`. Lines starting `Head review stopped` SHALL be ignored. Any outcome SHALL be accepted.

#### Scenario: Stopped review only
- **WHEN** the orientation section holds `Head review stopped: 5 rounds, reviewer fable, open after check x, head <H>` and no `Head review:` line
- **THEN** the check fails with `no Head review line`

#### Scenario: Cleared stop and a newer record
- **WHEN** the section holds a cleared `Head review stopped` line and a `Head review: …, owner cleared, head <H>` line naming the head
- **THEN** the check passes

#### Scenario: Line quoted under Decided without you
- **WHEN** the only `Head review:` line is below `## Decided without you`
- **THEN** the check fails with `no Head review line`

#### Scenario: Capped outcome
- **WHEN** the record reads `Head review: 5 rounds, reviewer fable, capped, head <H>` and `<H>` is the head
- **THEN** the check passes

### Requirement: Head-review check: reviewed commit
The record's sha SHALL be resolved with `git rev-parse --verify <sha>^{commit}` after the fetch: an ambiguous one SHALL fail with `reviewed commit <sha> is ambiguous; write the full sha`, a missing one with `reviewed commit <sha> not found`. A reviewed commit that is not an ancestor of the head SHALL fail with `reviewed commit <sha7> is not on the PR head`.

#### Scenario: Rebased branch
- **WHEN** the branch was rewritten after the review, so the recorded commit is not an ancestor of the head
- **THEN** the check fails with `reviewed commit <sha7> is not on the PR head`

### Requirement: Head-review check: exempt commits
Every commit of `<head> ^<reviewed> ^<base tip>` SHALL be exempt, else the check SHALL fail naming the first one in `--reverse --topo-order` order. A one-parent commit SHALL be exempt when it changes only paths under `openspec/changes/`. A two-parent commit SHALL be exempt only when its second parent is an ancestor of the base tip and `git merge-tree --write-tree` of its parents exits 0 with its own tree. Other commits SHALL NOT be exempt.

#### Scenario: Receipts after the review
- **WHEN** the only commit after the record changes `openspec/changes/archive/2026-12-05-x/finalize.md`
- **THEN** the check passes

#### Scenario: Clean merge of the base
- **WHEN** the only commit after the record is `git merge origin/main` with no conflict
- **THEN** the check passes

#### Scenario: Merge with a resolved conflict
- **WHEN** the merge of `origin/main` after the record had a conflict resolved by hand
- **THEN** the check fails naming that merge commit

#### Scenario: Merge of the feature branch
- **WHEN** the commits after the record are the Push rule's `git pull --no-rebase origin <feature branch>` merge and the pulled-in commits, which touch only `openspec/changes/`
- **THEN** the check fails naming that merge commit

#### Scenario: Mixed commit
- **WHEN** a one-parent commit after the record changes `openspec/changes/x/tasks.md` and `README.md`
- **THEN** the check fails naming that commit

### Requirement: Head-review check: failure texts
A failure SHALL end with `Recover: run the finalize head review (step 9) on the current head (first gh pr ready <n> --undo if the PR is ready), then gh pr ready <n> and gh pr merge <n> --auto again. The owner can run the command by hand.`; a failure before the PR number is known SHALL end with `Fix the problem above and run the command again. The owner can run the command by hand.`

#### Scenario: Failure before the PR is known
- **WHEN** the check fails with `gh is not installed`
- **THEN** the text ends with `Fix the problem above and run the command again. The owner can run the command by hand.`

#### Scenario: Recovery on a draft
- **WHEN** the gate denies `gh pr ready 5` on a draft PR
- **THEN** the text ends with the recovery naming the head review, `gh pr ready 5` and `gh pr merge 5 --auto`

### Requirement: Head-review check: tool failure texts
Tool problems SHALL have their own texts: `gh is not installed`, `git is not installed`, `gh is not authenticated (gh auth status)`, `<command> failed: <first stderr line>`, `Git 2.38 or newer is needed (git merge-tree --write-tree)`, `<step> timed out` and `<step> output was over 1 MiB`.

#### Scenario: gh missing
- **WHEN** starting `gh` fails with `spawn gh ENOENT`
- **THEN** the check fails with `head-review: gh is not installed`

#### Scenario: Truncated output
- **WHEN** a `git log` call's output is cut at 1 MiB
- **THEN** the check fails with `head-review: git log output was over 1 MiB` and no commit is judged

#### Scenario: Old Git
- **WHEN** a two-parent commit is checked and `git merge-tree --write-tree` exits 129
- **THEN** the check fails with `head-review: Git 2.38 or newer is needed (git merge-tree --write-tree)`

### Requirement: Head-review check: time
Each process the check starts SHALL get at most the time left before the check's end: in the rule engine's gate 2600 ms before the handler's deadline, in the CLI 60 seconds after it starts. A call that runs out SHALL fail the check with `<step> timed out`. Deleting the private refs SHALL get its own 500 ms after the check's end, so it runs after a timeout too.

#### Scenario: Refs removed after a timeout
- **WHEN** `git fetch` times out after creating the private refs
- **THEN** the refs are deleted within the following 500 ms

#### Scenario: Slow fetch in the gate
- **WHEN** `git fetch` does not finish before the check's end
- **THEN** the gate denies with `head-review: git fetch timed out`, not `head-review: proof timed out`

### Requirement: Head-review CLI command
`node .agents/harness/conductor-guards/cli.mjs head-review [--pr <n|url|branch>] [--ci] [--repo DIR]` SHALL run the check for that PR (else the current branch's PR) in the checkout `--repo` names (default as the other commands), print a notice to stdout or the failure to stderr, and exit 0 on a pass or notice, 1 on a failure or a usage error. `--ci` SHALL make a draft PR pass with the notice `draft PR; checked again when marked ready`. The GitHub repository SHALL come from `GH_REPO` or `origin`.

#### Scenario: Draft in CI
- **WHEN** `head-review --pr 5 --ci` runs on a draft Superspec PR with no `Head review:` line
- **THEN** it prints `draft PR; checked again when marked ready` and exits 0

#### Scenario: Usage error
- **WHEN** `install --pr 5` runs
- **THEN** it exits 1 with the usage text

### Requirement: Head-review workflow in this repository
This repository SHALL have `.github/workflows/head-review.yml` with a job `head-review` on `pull_request` types `opened`, `edited`, `synchronize`, `reopened` and `ready_for_review`, with `contents: read` and `pull-requests: read` and a per-PR `concurrency` group that cancels in progress.

#### Scenario: Workflow lines checked
- **WHEN** `pnpm run test:unit` runs
- **THEN** a test reads the workflow file and fails if a trigger, a permission, the checkout ref or depth, the bootstrap test or the CLI call is missing

### Requirement: Head-review workflow in this repository: steps
The job SHALL check out the base commit with `fetch-depth: 0` and no persisted credentials, set up Node from `.nvmrc` and run `gh auth setup-git`. It SHALL run `cli.mjs head-review --pr <n> --ci` with `GH_TOKEN` from the first of `.agents/harness/conductor-guards/` and `.agents/harness/hooked-rules/` of that commit whose `lib/head-review.mjs` exists. When neither has it, the job SHALL read the base commit's `.agents/harness/lock.json`:

- When the lock lists neither `rule-engine` nor `conductor-guards`, or there is none, the job SHALL pass with a notice.
- Else it SHALL fetch the pull request's head and read that commit's tree, running nothing from it. When its lock lists `conductor-guards` and it has `conductor-guards/lib/head-review.mjs`, the job SHALL pass with a notice that this pull request brings the check. Else the job SHALL fail and name `conductor-guards` as the tool to install.

The workflow that the `agent-harness-conductor-guards` skill documents for other repositories SHALL have the same steps.

#### Scenario: The PR that adds the check
- **WHEN** the workflow runs on a PR whose base has neither `lib/head-review.mjs` and whose lock lists neither `rule-engine` nor `conductor-guards`
- **THEN** the job passes with a notice

#### Scenario: Before the migration
- **WHEN** the base commit has the check only under `.agents/harness/hooked-rules/`
- **THEN** the job runs that copy

#### Scenario: Migrated without the check
- **WHEN** the base lock lists `rule-engine`, neither folder has the check, and the PR changes only source files
- **THEN** the job fails and names `conductor-guards`

#### Scenario: The repair
- **WHEN** the base is as in "Migrated without the check" and the PR installs `conductor-guards`
- **THEN** the job passes with a notice, and no code of the PR ran

#### Scenario: Body edited after a push
- **WHEN** a ready PR gets a push after its record and then a body edit with a new `Head review:` line naming the head
- **THEN** the push's run fails or is cancelled, and the edit's run passes

### Requirement: Head-review known open paths
The check SHALL NOT be claimed to stop a merge by `gh api`, the web UI, or auto-merge armed before a later push, unless `head-review` is a required status check; adding it to the `main` ruleset, guarding `.github/workflows/`, and a Superspec schema step that returns from step 11 to the head review are outside this capability. The `agent-harness-conductor-guards` skill and the PR body SHALL name these.

#### Scenario: Skill names the open paths
- **WHEN** a reader opens the `agent-harness-conductor-guards` skill's `SKILL.md`
- **THEN** it describes the `head-review` proof, the CLI command, the workflow, and these open paths

### Requirement: Head-review exempt words in option values
The gate SHALL NOT be claimed to check a command whose option value spells an exempt word, such as `gh pr merge 5 --auto --subject --undo`: exemption is decided on the segment text. The `agent-harness-conductor-guards` skill SHALL name this next to the open paths.

#### Scenario: Exempt word as a value
- **WHEN** `gh pr merge 5 --auto --subject --undo` is about to run
- **THEN** the rule does not apply, and the skill's text has said so

### Requirement: Head-review record is self-attested
The check SHALL NOT be claimed to prove that a review ran: its record is the PR body line the finalize step writes, and whoever can edit the body can write it. The `agent-harness-conductor-guards` skill SHALL say so next to the open paths.

#### Scenario: Body edited by hand
- **WHEN** someone writes a `Head review:` line naming the head without a review
- **THEN** the check passes, and the skill's text has said this is not prevented

### Requirement: Head-review proof
The plug-in `conductor-guards` SHALL offer the proof `head-review`, by the check of this capability, with the PR each matching segment names. Its processes SHALL be started through the supervisor's `context.spawn`, or a runner given to the plug-in's factory, never by the worker itself. Without either, `head-review` SHALL fail with `head-review: no process runner in this host`.

#### Scenario: No runner
- **WHEN** a rule requires `head-review`, the context has no `spawn` and the factory was given no runner
- **THEN** the command is denied with the rule's text and `head-review: no process runner in this host`

#### Scenario: Injected runner in tests
- **WHEN** the plug-in is created with a fake runner that answers `gh pr view` and the `git` calls of a covered PR
- **THEN** `gh pr ready` is not denied and no real process is started

### Requirement: Head-review proof: result
For each checked PR a pass or a notice SHALL hold the proof; the failures of all checked PRs SHALL join, in segment order and separated by blank lines, into the one failure text of `head-review`, which the denial then shows as for any proof. One event SHALL check a PR once per distinct selector and `-R` value of the matching segments. When the check does not answer in time, the failure text SHALL be the one that names the recovery line. The fail-closed text armed before the check SHALL name `head-review`.

#### Scenario: Two PRs, one failing
- **WHEN** `gh pr ready 12 && gh pr ready 34` runs, PR 12 is covered and PR 34 is not
- **THEN** the command is denied with the rule's text and PR 34's failure text only

#### Scenario: One check per PR
- **WHEN** `gh pr ready 12 && gh pr merge 12 --auto && gh pr ready 34` is about to run
- **THEN** the check runs once for PR 12 and once for PR 34

#### Scenario: Not a Superspec PR
- **WHEN** `gh pr merge 7 --squash` runs and PR 7 changes no path under `openspec/changes/`
- **THEN** the command is not denied

### Requirement: Head-review selector from the segment
The proof SHALL read the PR from the unmasked text of the matched call: the words after the gate's match, read by the option table below, stopping at a word that is or holds `)` or a backtick (cut before it) and at a redirection after the selector; a redirection before the selector fails closed. With no selector it SHALL check the current branch's PR in the hook's checkout.

#### Scenario: Option with a value before the selector
- **WHEN** `gh pr merge --subject fix 12 --squash` is about to run
- **THEN** PR 12 is checked, not a PR or branch named `fix`

#### Scenario: Command substitution
- **WHEN** `x=$(gh pr merge 5 --auto)` is about to run
- **THEN** PR 5 is checked

#### Scenario: Repository flag after pr
- **WHEN** `/usr/bin/gh pr -R a/b ready 5` is about to run in a checkout whose `origin` is `a/b`
- **THEN** PR 5 of `a/b` is checked

#### Scenario: No selector
- **WHEN** `gh pr ready` is about to run on a branch with an open PR
- **THEN** that branch's PR is checked

### Requirement: Head-review selector from the segment: options
The selector reading SHALL treat `-R` and `--repo` (both subcommands) and `merge`'s `-t`, `--subject`, `-b`, `--body`, `-F`, `--body-file`, `-A`, `--author-email` and `--match-head-commit` as taking a value; `ready`'s `--undo`, `merge`'s `--auto`, `--admin`, `-d`, `--delete-branch`, `--disable-auto`, `-m`, `--merge`, `-r`, `--rebase`, `-s`, `--squash`, and `-h`, `--help` as taking none. `--opt=value` SHALL be one word; after `--` every word SHALL be an argument.

#### Scenario: Help word as a value
- **WHEN** `gh pr merge 5 --auto --subject --help` is about to run
- **THEN** PR 5 is checked

### Requirement: Head-review selector from the segment: unreadable
An unknown option, a missing value, a second argument, or a selector or `-R` value holding `$`, `(`, `)`, a backtick, `*`, `?` or `[` SHALL fail with `cannot tell which PR <segment> names`.

#### Scenario: Selector from a variable
- **WHEN** `gh pr ready "$N"` is about to run
- **THEN** the command is denied with `cannot tell which PR` and the segment

### Requirement: Head-review selector from the segment: edge cases
The reader SHALL fail closed when the matched segment ends in an unescaped `\` (`the command continues on the next line; write gh pr ready/merge on one line`), when a second gated call follows in the same segment, on an unterminated quote, `$(` or backtick, and on a `GH_REPO=` or `GH_HOST=` assignment before `gh`. It SHALL stop at a masked `#` comment, read `$(…)` and backtick groups as one word, and read attached short options (`-Ra/b`, `-tfoo`, `-sd`).

#### Scenario: Continued line
- **WHEN** `gh pr merge 5 --auto \` followed by a newline and `--squash` is about to run
- **THEN** the command is denied with `the command continues on the next line`

#### Scenario: Comment after the selector
- **WHEN** `gh pr ready 5 # mark ready` is about to run
- **THEN** PR 5 is checked

#### Scenario: Substitution as an option value
- **WHEN** `gh pr merge 5 --auto --match-head-commit $(git rev-parse HEAD)` is about to run
- **THEN** PR 5 is checked

#### Scenario: Repository from the environment
- **WHEN** `GH_REPO=x/y gh pr merge 5 --auto` is about to run
- **THEN** the command is denied with `cannot tell which repository`

### Requirement: Head-review rule in this repository
This repository SHALL enable the shipped rule `head-review-ready`, with `requires: ["head-review"]` and one gate: `gh` at a command position (the prefix of `commit-types.md`, which also starts a command after `(` and a backtick), then any `-R`/`--repo` value, then `pr`, then any `-R`/`--repo` value, then `ready` or `merge` as a whole word. A value counts only under the value rule of `hooked-rules-delivery`, "Shipped patterns at a command position": a `-R` value that is a backtick substitution, or a `$(…)` holding a separator or a nested substitution, is not matched, and such a command runs without the head-review check (owner's choice, so that the gate stays linear). It SHALL exempt `--undo` after `ready` and `--disable-auto` after `merge`, as whole words.

#### Scenario: Rule body
- **WHEN** a reader opens `modules/execution/rules/head-review-ready.md`
- **THEN** its body names the check, the recovery and that the owner may run the command by hand

#### Scenario: Repository flag before pr
- **WHEN** `gh -R a/b pr merge 5 --auto` is about to run
- **THEN** the rule applies

#### Scenario: Ready on an uncovered head
- **WHEN** an agent in this repository runs `gh pr ready 5` and PR 5's newest commit after its `Head review:` line changes `modules/`
- **THEN** the command is denied with the rule's text and the failure naming that commit

#### Scenario: Back to draft
- **WHEN** an agent runs `gh pr ready 5 --undo` on that PR
- **THEN** the rule does not apply and no check runs

#### Scenario: Disable auto-merge
- **WHEN** an agent runs `gh pr merge 5 --disable-auto`
- **THEN** the rule does not apply

#### Scenario: Gated forms
- **WHEN** `if gh pr ready 5; then :; fi`, `` `gh pr ready 5` ``, `x=$(gh pr merge 5 --auto)` or `gh pr -R 'a/b' merge 5 --auto` is about to run
- **THEN** the rule applies

#### Scenario: Mention not gated
- **WHEN** `git commit -m "gh pr ready"` or `grep "gh pr merge" notes.md` is about to run
- **THEN** the rule does not apply

#### Scenario: Long command stays fast
- **WHEN** the gate pattern is tested against `";a"` repeated 30000 times, `"("` repeated 60000 times, or `gh pr ` followed by `-R x ` repeated 26 times
- **THEN** the backtrack counter reports no fallback and the shape check reports no repeat (`node-test-suites`, Requirements: Backtrack counter for nested quantifiers, Shape check for separator-crossing prefixes)

#### Scenario: A computed repository is not gated
- **WHEN** `` gh -R `echo a/b` pr merge 5 `` or `gh -R "$(echo $(x))" pr merge 5` is about to run
- **THEN** the rule does not apply
