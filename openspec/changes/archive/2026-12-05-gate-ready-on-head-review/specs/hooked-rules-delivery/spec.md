## MODIFIED Requirements

### Requirement: Gate that requires a proof
At `tool.before` of kind `shell`, a rule with `requires` SHALL apply when some segment of the masked command (see "Command text a rule sees"), split at `;`, `&`, `|` and newlines, matches one of its `gates` and none of its `exempt` patterns. The handler SHALL resolve each named proof through `context.proof(name)`, except the reserved name `head-review` (see "Built-in head-review proof").

#### Scenario: Exempt segment
- **WHEN** the same rule has `exempt: ["--dry-run"]` and `git push --dry-run` is about to run
- **THEN** no proof is resolved and the command is not denied

#### Scenario: Exempt only in another segment
- **WHEN** `git push --dry-run && git push` is about to run
- **THEN** the proof is resolved for the second segment and the command is denied while it fails

#### Scenario: Proof not registered
- **WHEN** a rule requires `verify-pass` and the verify gate is not installed
- **THEN** the command is denied with the rule's text and `proof verify-pass is not registered`

#### Scenario: Exempt text in a comment
- **WHEN** a rule gates `git push` with `exempt: ["--dry-run"]` and `git push # --dry-run` is about to run
- **THEN** the proof is resolved, because the comment is masked

#### Scenario: Push only inside a heredoc
- **WHEN** a rule gates `git push` per segment with `requires: ["verify-pass"]`, `verify-pass` fails, and `cat <<'EOF'` with a body line `git push` and a closing `EOF` line is about to run
- **THEN** no proof is resolved, fail-closed is not armed and the command is not denied

#### Scenario: Reserved name not asked of the runtime
- **WHEN** a rule requires `head-review` and another installed handler registers a runtime proof named `head-review`
- **THEN** `context.proof("head-review")` is never called and the built-in check decides

### Requirement: Proofs bounded inside the handler deadline
The handler SHALL resolve the proofs of every applying `requires` rule before it takes the ledger lock, in parallel: each distinct runtime proof name once, and `head-review` once per distinct selector and `-R` value of its matching segments. A proof not answered 1500 ms before the handler's deadline SHALL count as failed with the text `<name>: proof timed out`, and a rejected `context.proof` call as failed with its error. The handler's `tool.before` budget SHALL be 20 seconds.

#### Scenario: Slow proof denies
- **WHEN** `verify-pass` takes longer than the handler's deadline minus 1.5 seconds
- **THEN** the command is denied with `verify-pass: proof timed out`, and the result arrives before the handler's deadline

#### Scenario: Requires denial over the text cap
- **WHEN** a `requires` rule has a 4096-byte body and its proof fails with a 6000-byte text
- **THEN** the command is denied with a text of at most 9000 bytes that ends with `…`

#### Scenario: One resolution per name
- **WHEN** two applying rules both require `verify-pass`
- **THEN** `context.proof("verify-pass")` is called once for the event

#### Scenario: One head-review check per PR
- **WHEN** `gh pr ready 12 && gh pr merge 12 --auto && gh pr ready 34` is about to run under a rule requiring `head-review`
- **THEN** the check runs once for PR 12 and once for PR 34

## ADDED Requirements

### Requirement: Built-in head-review proof
The handler SHALL resolve `head-review` itself, by the check of the `head-review-coverage` capability, with the PR each matching segment names. Its processes SHALL be started through the supervisor's `context.spawn`, or a runner given to the handler factory, never by the worker itself. Without either, `head-review` SHALL fail with `head-review: no process runner in this host`.

#### Scenario: No runner
- **WHEN** a rule requires `head-review`, the context has no `spawn` and the factory was given no runner
- **THEN** the command is denied with the rule's text and `head-review: no process runner in this host`

#### Scenario: Injected runner in tests
- **WHEN** the handler is created with a fake runner that answers `gh pr view` and the `git` calls of a covered PR
- **THEN** `gh pr ready` is not denied and no real process is started

### Requirement: Built-in head-review proof: result
For each checked PR a pass or a notice SHALL hold the proof; the failures of all checked PRs SHALL join, in segment order and separated by blank lines, into the one failure text of `head-review`, which the denial then shows as for any proof. The fail-closed text armed before the check SHALL name `head-review`.

#### Scenario: Two PRs, one failing
- **WHEN** `gh pr ready 12 && gh pr ready 34` runs, PR 12 is covered and PR 34 is not
- **THEN** the command is denied with the rule's text and PR 34's failure text only

#### Scenario: Not a Superspec PR
- **WHEN** `gh pr merge 7 --squash` runs and PR 7 changes no path under `openspec/changes/`
- **THEN** the command is not denied

### Requirement: Head-review selector from the segment
The handler SHALL read the PR from the unmasked text of the matched call: the words after the gate's match, read by the option table below, stopping at a word that is or holds `)` or a backtick (cut before it) and at a redirection after the selector; a redirection before the selector fails closed. With no selector it SHALL check the current branch's PR in the hook's checkout.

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
This repository SHALL install `.agents/hooked-rules/repo-head-review-ready.md` with `requires: ["head-review"]` and one gate: `gh` at a command position (the prefix of `repo-commit-types.md`, which also starts a command after `(` and a backtick), then any `-R`/`--repo` value, then `pr`, then any `-R`/`--repo` value, then `ready` or `merge` as a whole word. It SHALL exempt `--undo` after `ready` and `--disable-auto` after `merge`, as whole words.

#### Scenario: Rule body
- **WHEN** a reader opens `.agents/hooked-rules/repo-head-review-ready.md`
- **THEN** its body names the check, the recovery and that the owner may run the command by hand

#### Scenario: Repository flag before pr
- **WHEN** `gh -R a/b pr merge 5 --auto` is about to run
- **THEN** the rule applies

#### Scenario: Ready on an uncovered head
- **WHEN** an agent in this repository runs `gh pr ready 5` and PR 5's newest commit after its `Head review:` line changes `src/`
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
- **THEN** the test finishes within the existing no-blow-up bound
