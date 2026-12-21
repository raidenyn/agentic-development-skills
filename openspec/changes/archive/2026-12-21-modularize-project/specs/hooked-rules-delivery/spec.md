## MODIFIED Requirements

### Requirement: Paths that open before arming
The hooked-rules skill documentation SHALL list the failures that let a gated command run because the rules handler never armed, and SHALL name CI as the backstop. The list SHALL cover: a runtime crash, a hook killed before it starts, a broken `.agents/harness.json`, an event budget an earlier handler used up, a hooked-rules copy that differs from the lock or loads too slowly, no free worker or a disposed plugin on OpenCode, an unreadable rules folder, an invalid rule file.

#### Scenario: Documented residual paths
- **WHEN** a reader opens the `agent-harness-hooked-rules` skill's `SKILL.md`
- **THEN** a section lists each of these paths and says CI is the backstop

### Requirement: Paths that open before arming: checkouts and timeouts
The list SHALL cover: a `git rev-parse` timeout while resolving the checkout, a command in a linked worktree whose copy has no hook runtime or an older one, a session project runtime older than 0.3.0 delegating to a newer worktree, a settings timeout so low that checkout resolution and loading use the whole budget, a session started before the update whose hook snapshot keeps the old 10-second timeout.

#### Scenario: Checkout and timeout paths listed
- **WHEN** a reader opens the list in the `agent-harness-hooked-rules` skill's `SKILL.md`
- **THEN** it covers a `git rev-parse` timeout while resolving the checkout, a command in a linked worktree whose copy has no hook runtime or an older one, a session project runtime older than 0.3.0 delegating to a newer worktree, a settings timeout so low that checkout resolution and loading use the whole budget and a session started before the update whose hook snapshot keeps the old 10-second timeout

### Requirement: Paths that open before arming: settings, sessions and pushes
The list SHALL cover: a runtime hook registered in user or managed settings with a lower timeout, a state folder the runtime cannot create, an OpenCode session owned by another folder (only that folder's instance gates it), and pushes the gate pattern misses (wrapper options, command substitution, commands inside a quoted argument such as `bash -c`, `eval` or `ssh`, aliases, scripts, pushes by other tools such as `gh`) or checks against the wrong checkout (a push of another worktree).

#### Scenario: Settings, session and push paths listed
- **WHEN** a reader opens the list in the `agent-harness-hooked-rules` skill's `SKILL.md`
- **THEN** it covers a runtime hook registered in user or managed settings with a lower timeout, a state folder the runtime cannot create, an OpenCode session owned by another folder (only that folder's instance gates it) and pushes the gate pattern misses (wrapper options, command substitution, commands inside a quoted argument such as `bash -c`, `eval` or `ssh`, aliases, scripts, pushes by other tools such as `gh`) or checks against the wrong checkout (a push of another worktree)

### Requirement: Shipped patterns at a command position
The `gates` and `commands` patterns of `repo-commit-types.md`, `superspec-reminder.md` and `repo-harness-tools.md` in this repository, of the `superspec-setup` skill's `references/superspec-reminder.md`, and the example rule in the `agent-harness-hooked-rules` skill's `SKILL.md` SHALL match their program only at a command position: the start of the command, or after `;`, `&`, `|`, a newline, `(` or a backtick, optionally past the assignments and leading words `repo-search-first.md`'s gate allows plus `if`, `elif`, `while` and `until`, and a path before the program name. The `git` patterns SHALL allow git's global options before the subcommand. In these patterns and in that of `repo-harness-event-contract.md`, whose anchor includes `(` and a backtick, an assignment value, a prefix word's value (`timeout`, `nice -n`), an option value or a path SHALL be matched only when it holds no unquoted `;`, `&`, `|`, newline, backtick, `(` or `)`, a quoted value spans no newline, and any `$(…)` in it holds none of these and no nested substitution. In `repo-search-first.md`, whose anchor is `;`, `&`, `|` and newline only, such a value SHALL hold no unquoted `;`, `&`, `|` or newline and a quoted value no newline. In all of them the words of the command SHALL be separated by whitespace other than a newline (`[^\S\n]`).

#### Scenario: Commit after `&&` is gated
- **WHEN** `repo-commit-types.md` was not delivered and `pnpm run check && git commit -m "fix: x"` is about to run
- **THEN** the command is denied with that rule's text

#### Scenario: Commit inside `if` is gated
- **WHEN** `repo-commit-types.md` was not delivered and `if git commit -m "fix: x"; then :; fi` is about to run
- **THEN** the command is denied with that rule's text

#### Scenario: Quoted config value before the subcommand
- **WHEN** `repo-commit-types.md` was not delivered and `git -c user.name="A B" commit -m "fix: x"` is about to run
- **THEN** the command is denied with that rule's text

#### Scenario: Long command stays fast
- **WHEN** a shipped pattern is tested against `";a"` repeated 30000 times, `"("` repeated 60000 times, or `git ` followed by `-c a=b `, `-c x=" ` or `-c x=' ` repeated 26 times
- **THEN** the backtrack counter reports no fallback and the shape check reports no repeat (`node-test-suites`, Requirements: Backtrack counter for nested quantifiers, Shape check for separator-crossing prefixes)

#### Scenario: Unquoted mention is not gated
- **WHEN** `repo-commit-types.md` was not delivered and `git log --grep commit` is about to run
- **THEN** the command is not denied

#### Scenario: Global options before the subcommand
- **WHEN** `repo-commit-types.md` was not delivered and `git -C sub commit -m "fix: x"` is about to run
- **THEN** the command is denied with that rule's text

### Requirement: Shipped patterns at a command position: copies and guide
The two reminder copies SHALL stay byte-identical. The `agent-harness-hooked-rules` skill's `SKILL.md` SHALL describe the masking, the command-position prefix for rule authors and the commands masking leaves unseen.

#### Scenario: Reminder copies match
- **WHEN** `.agents/hooked-rules/superspec-reminder.md` and the `superspec-setup` skill's `references/superspec-reminder.md` are compared
- **THEN** they are byte-identical

#### Scenario: Authoring guide
- **WHEN** a reader opens the `agent-harness-hooked-rules` skill's `SKILL.md`
- **THEN** it names what the handler masks, gives the command-position prefix and lists `bash -c`, `eval` and `ssh` arguments as unseen

### Requirement: Function-size rule template
The `agent-harness-hooked-rules` skill SHALL ship `references/function-size-rule.md`, linked from its `SKILL.md`. The file SHALL give a generic part that is copied unchanged into every repository, and SHALL mark the repo part that a repository fills in. It SHALL NOT state a numeric limit or name a concrete linter.

#### Scenario: Linked from the skill
- **WHEN** the `agent-harness-hooked-rules` skill's `SKILL.md` is searched for `references/function-size-rule.md`
- **THEN** a link to it is found

### Requirement: Conductor rule text: waiting
The text of `repo-conductor-run.md` SHALL say that on Claude Code a conductor run starts host subagents in the foreground (`Agent` with `run_in_background: false`), so that the turn waits on the call; that ending the turn is the correct way to wait for work whose end the host reports to the thread and that does not block the turn (a subagent still running after its call, a background command on Claude Code); that the stop hook does not hold a turn while host subagents run; that for other waits this stop comes once per phase and the agent ends the turn again; and that the agent MUST NOT poll in a loop. Its front matter SHALL stay as "Conductor rule text" requires.

#### Scenario: Waiting is a correct turn end
- **WHEN** a conductor stop block carries `repo-conductor-run.md`
- **THEN** its text says to start host subagents on Claude Code with `run_in_background: false`, that ending the turn is the correct way to wait for work whose end the host reports to the thread, names a subagent still running after its call and a background command on Claude Code, names no pull request watch, says that the stop hook does not hold a turn while host subagents run, that for other waits this stop comes once per phase and the agent ends the turn again, and that the agent must not poll with `sleep`, `git log` or `gh pr checks`

#### Scenario: Example copy matches
- **WHEN** the `agent-harness-hooked-rules` skill's `SKILL.md` shows the example `.agents/hooked-rules/repo-conductor-run.md`
- **THEN** the example's front matter and text equal this repository's file

### Requirement: Head-review rule in this repository
This repository SHALL install `.agents/hooked-rules/repo-head-review-ready.md` with `requires: ["head-review"]` and one gate: `gh` at a command position (the prefix of `repo-commit-types.md`, which also starts a command after `(` and a backtick), then any `-R`/`--repo` value, then `pr`, then any `-R`/`--repo` value, then `ready` or `merge` as a whole word. A value counts only under the value rule of Requirement: Shipped patterns at a command position: a `-R` value that is a backtick substitution, or a `$(…)` holding a separator or a nested substitution, is not matched, and such a command runs without the head-review check (owner's choice, so that the gate stays linear). It SHALL exempt `--undo` after `ready` and `--disable-auto` after `merge`, as whole words.

#### Scenario: Rule body
- **WHEN** a reader opens `.agents/hooked-rules/repo-head-review-ready.md`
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

