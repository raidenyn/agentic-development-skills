# Scenario reminder

## How a test names a scenario

The words of the test's name equal the words of a `#### Scenario:` heading under `openspec/specs/`; letter case,
quotes and punctuation do not count. The name is one of:

- the title of a call such as `test`, `it`, `describe`, `t.Run` or `@DisplayName`, all of it or the part before the first `: `;
- the name of a function or method, in snake case or camel case, a leading `test` left out;
- a comment `Scenario: <name>` directly above the test, over its annotations or decorators.

A file is a test by its path: a folder such as `test`, `tests`, `__tests__`, `spec` or `e2e`, or a file name such as
`*.test.*`, `*_test.*`, `test_*` or `*Test.java`. A scenario name of one word links nothing. A name that several
capabilities share stands for all of them, and an update of one is enough.

## What counts

- **Changed test:** its text differs from the merge base with the default branch, or it is gone. Indentation, a move
  to another file and an added test do not count. A group such as `describe` that carries the name counts as one
  test, so a test added inside it is a change.
- **Updated scenario:** its text in `openspec/specs/` differs from the merge base, or an open change's delta
  modifies its requirement with another text for it, or removes the requirement.
- **When it speaks:** what was already so when the session began is left out until the test changes again. Each
  scenario is named by one edit notice and blocks one turn end in a session, also when a long list only counts it.
  Only the main agent is blocked.

## What it does not see

- whether the test and the scenario really disagree: it asks, and the answer is a judgement;
- a test that names no scenario, a scenario that is new on the branch, and a change in a helper or fixture the test calls;
- a change below a line inside the test that is not indented deeper than the test, such as text in a template literal;
- a test named on a line of more than 1000 characters;
- a name in a form it does not read, such as Bats' `@test "…"`, `[Fact(DisplayName = "…")]`, GoogleTest's `TEST(Suite, Name)` or a Java method with no modifier whose return type is not `void`: put the name in a `Scenario:` comment there;
- an annotation over several lines, or with parentheses nested more than two deep: put the name in a comment there;
- a scenario of an OpenSpec store outside the checkout, and a subagent's edits in another worktree;
- anything when git fails or takes too long; the `scenarios` command reports such an error.

## Counting

A blocked turn end is a `harness.rule` record with `rule` `superspec-scenario`, `moment` `stop` and `outcome`
`blocked`. It counts turn ends, not scenarios: one block can name several. The edit notice sends nothing.
