# scenario-update-reminder Specification

## Purpose

Reminds an agent to update an OpenSpec scenario when a test that names it changes, so a spec and the tests that name its scenarios do not drift apart unnoticed.

## Requirements

### Requirement: Switched on by config
The plug-in `superspec-guards` SHALL offer the stop `superspec-scenario-unchanged` and ship the rule `superspec-scenario`, written in `modules/superspec-guards/rules/`, which lists that stop. The reminder SHALL act only when the `stops` list of the `rule-engine` settings names the stop and an enabled rule lists it; otherwise it SHALL run no git call and store nothing.

#### Scenario: Reminder switched on
- **WHEN** `.agents/harness.json` has `"rule-engine": {"rules": ["superspec-scenario"], "stops": ["superspec-scenario-unchanged"]}` and the engine's `check` runs
- **THEN** `check` passes the config section

#### Scenario: Stop not switched on
- **WHEN** the section does not name the stop and a test that names a scenario changes
- **THEN** there is no notice and no block, no git call is made and the session slot is unchanged

### Requirement: A test names its scenario
A test SHALL name a scenario when the words of its name equal the words of a `#### Scenario:` heading of a `spec.md` under `openspec/specs/` at the base. Letter case, quotes, punctuation, snake case and camel case SHALL NOT matter. The name SHALL be the title of a test call, all of it or its part before the first `: `, the name of a function or method without a leading `test`, or a comment `Scenario: <name>` directly above the test, over its annotations. The text of the test SHALL include the body of the declaration a named annotation or comment belongs to. A scenario name of one word SHALL link nothing. Test files SHALL be recognized by their folder or file name in any language, without a setting; nothing under `openspec/` is one.

#### Scenario: Title with a detail
- **WHEN** a scenario is `Cart is cleared` and a test's title is ``cart is `cleared`: twice``
- **THEN** the test names the scenario

#### Scenario: Name inside a longer sentence
- **WHEN** a test's title is `the old cart is cleared on logout`
- **THEN** the test does not name `Cart is cleared`

#### Scenario: Other languages
- **WHEN** the test is Python's `def test_cart_is_cleared():`, Java's `void cartIsCleared() {` or Go's `func TestCartIsCleared(t *testing.T) {`
- **THEN** each names `Cart is cleared`, and its text ends before the next function

#### Scenario: Name in an annotation or comment
- **WHEN** `@DisplayName("Cart is cleared")` or `// Scenario: Cart is cleared` stands above `void clears() {` and that method's body changes
- **THEN** the test of `Cart is cleared` counts as changed

#### Scenario: Parameterised test
- **WHEN** the test is `it.each(rows)('Cart is cleared', () => {`
- **THEN** it names `Cart is cleared`

#### Scenario: No test names a scenario
- **WHEN** a repository's tests name no scenario
- **THEN** the reminder never speaks

### Requirement: Changed tests of a scenario
The checkout, uncommitted and untracked files included, SHALL be compared with the merge base of HEAD and the default branch. A scenario's test SHALL count as changed when a text it had at the base is in no test of that name any more. Indentation, blank lines, a move to another test file, an added test and a change of another test in the file SHALL NOT count. A group such as `describe` that carries the name SHALL count as one test, its nested tests included.

#### Scenario: Removed or renamed test
- **WHEN** a test that names a scenario is deleted or gets another title
- **THEN** it counts as changed

#### Scenario: Moved test
- **WHEN** a test moves to another test file with the same text
- **THEN** it does not count as changed

#### Scenario: Test written by a shell command
- **WHEN** `sed -i` changes a test that names a scenario, or the change is already committed on the branch
- **THEN** it counts as changed

### Requirement: An updated scenario
A scenario SHALL count as updated when its text in the current spec differs from the base or is gone, or when an open change's delta for the capability lists its requirement under MODIFIED without the same text for it, or under REMOVED. White space SHALL NOT count. When several capabilities have a scenario of that name, one updated scenario SHALL be enough.

#### Scenario: Delta of an open change
- **WHEN** a test changed and `openspec/changes/clear/specs/cart/spec.md` modifies the requirement with another text for the scenario
- **THEN** the scenario counts as updated

#### Scenario: Delta that keeps the scenario
- **WHEN** the delta modifies the requirement and repeats the scenario as it was
- **THEN** the scenario does not count as updated

#### Scenario: Archived without a sync
- **WHEN** the change is in `openspec/changes/archive/` and the spec still has the old text
- **THEN** the scenario does not count as updated

### Requirement: Starting point of a session
At the first session start, prompt or turn end of the main agent with the stop on, the plug-in SHALL record which tests are already changed without their scenario. Those SHALL be left out until their text changes again.

#### Scenario: Left over from before the session
- **WHEN** a session starts on a branch with such a test and changes nothing
- **THEN** no turn end is blocked for it

#### Scenario: Left over and changed again
- **WHEN** the session then changes that test and not the scenario
- **THEN** the next turn end is blocked

### Requirement: Notice after an edit
After a successful edit call of a test file, the plug-in SHALL add a notice that names each scenario whose test in that file changed while the scenario did not, with the test files, and asks to update the scenario in the same commit, or to ask the owner when the test may be the wrong one. A scenario SHALL be named by one notice per session. The notice SHALL NOT replace the block.

#### Scenario: Second edit of the same test
- **WHEN** the same test is edited twice
- **THEN** only the first edit gets the notice, and the turn end is still blocked

### Requirement: Block at a turn end
At a turn end of the main agent with no background work, the stop SHALL give one part of the engine's block that lists the scenarios whose test changed in this session while they did not, each with its capability, name and test files, except those of an earlier block of the session. It SHALL list at most five and the number of the others with the list command; the counted ones SHALL be settled by that block too. It SHALL say to update the scenario in the same commit, to ask the owner which one holds, or to say why the scenario still holds. A block the runtime does not deliver SHALL be given again.

#### Scenario: Test changed, scenario not
- **WHEN** the session changed the test of `Cart is cleared` and the turn ends
- **THEN** the turn end is blocked with a text that names `cart`, `Cart is cleared` and the test file, followed by the rule's text

#### Scenario: Second turn end
- **WHEN** the next turn end arrives and nothing changed
- **THEN** it is not blocked

#### Scenario: More than five scenarios
- **WHEN** a turn end is blocked for seven scenarios and the next turn end arrives with nothing changed
- **THEN** the first block lists five and says that two more are in the list command, and the next turn end is not blocked

#### Scenario: Scenario updated before the turn ends
- **WHEN** the scenario's text changed too
- **THEN** the turn end is not blocked

### Requirement: Counted as a rule outcome
A block SHALL be reported as one `harness.rule` record with `rule` `superspec-scenario`, `moment` `stop` and `outcome` `blocked`, by the existing contract. The skill's reference SHALL say that this counts turn ends, not scenarios.

#### Scenario: Two scenarios in one block
- **WHEN** a turn end is blocked for two scenarios
- **THEN** one record is reported for the rule

### Requirement: The check never holds the work
When git fails, prints too much or runs out of the event's time, the hook SHALL give no notice and no block. A part of the session slot the reminder cannot read SHALL be dropped alone, with the other data of `superspec-guards` kept.

#### Scenario: Git fails
- **WHEN** a git call of the check exits with an error at a turn end
- **THEN** the turn end is not blocked by this stop

#### Scenario: Broken part of the slot
- **WHEN** the stored `scenarios` value has another shape and the change set next to it is valid
- **THEN** the change set is kept and the next prompt sets a new starting point

### Requirement: List command
`node .agents/harness/superspec-guards/cli.mjs scenarios [--base REF] [--repo DIR]` SHALL print one line `<capability>: <scenario> (<test files>)` for each scenario whose test changed since the base while it did not, whatever the settings say, and exit 0 also when it lists some. It SHALL exit 1 with a message when git fails, the base is unknown or an argument is wrong.

#### Scenario: Committed test change
- **WHEN** the branch has a commit that changed the test and not the scenario, and the command runs
- **THEN** it prints `cart: Cart is cleared (tests/cart.test.js)` and exits 0

#### Scenario: Unknown base
- **WHEN** `--base nope` names no commit
- **THEN** it exits 1 and names `nope`

### Requirement: Reminder documented
The `agent-harness-superspec-guards` skill SHALL describe the reminder and the list command, and its reference `references/scenario-reminder.md` SHALL say how a test names a scenario, what counts as changed and updated, and what the reminder does not see.

#### Scenario: Reader of the skill
- **WHEN** an agent blocked by the stop opens the skill
- **THEN** it finds the three ways to answer and a link to the reference
