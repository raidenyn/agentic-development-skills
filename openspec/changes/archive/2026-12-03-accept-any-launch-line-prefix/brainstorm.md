## Design Summary

Input: the owner's bug report from the first unattended run of #126 (2026-12-03). The board's
conductor thread was started in OpenCode with `$project-conductor <board URL>`, OpenCode's way of
invoking a skill. Every wake then stopped with an identity failure:

> This thread starts with `$project-conductor`, but conductor wakes only accept
> `/project-conductor <board URL>`. How should I proceed?

The owner did everything right. The launch line is how a host invokes the skill, and that form
depends on the host, so the conductor must not depend on the host's command character.

How it works today (reconciled against `main` at a2450dc5):

- `skills/project-conductor/references/run-github.md` › Identity takes the board from the first line
  of the thread's first message with a `sed`:
  `^/(project-conductor:)?project-conductor[[:space:]]+https://github\.com/(users|orgs)/…`. No output
  is an identity failure, and the wake writes nothing.
- The sentence after it says the line must start with `/project-conductor` or the plugin form
  `/project-conductor:project-conductor`.
- Onboarding step 3 (`references/onboarding-github.md`), SKILL.md › Preflight and SKILL.md › Run one
  wake step 1 restate the rule as `/project-conductor <board URL>` and point back to Identity.
- The specs `board-onboarding` and `conductor-wake` state the launch line as
  `/project-conductor <board URL>`.
- No test covers the `sed`.

Change: the launch line is any one non-space character, then `project-conductor` (optionally the
plugin form `project-conductor:project-conductor`), whitespace, then the board URL. `/` (Claude Code)
and `$` (OpenCode) both pass, and so does any other single command character a host uses. The
owner-facing messages keep `/project-conductor <board URL>` as the example and say that any command
character, such as OpenCode's `$`, works.

An integration test runs the `sed` from `run-github.md` itself on example lines, so the documented command and
the test cannot drift apart.

## Alternatives Considered

### Alternative A: Accept `/` and `$` only
- **Approach**: `^[/$](project-conductor:)?project-conductor…`.
- **Pros**: tight; a line that only mentions the skill in prose cannot pass.
- **Cons**: the next host with another command character fails the same way.
- **Why not chosen**: the owner chose to accept any leading character (2026-12-03).

### Alternative B: Ask OpenCode owners to type `/project-conductor`
- **Approach**: no code change; document the `/` form for every host.
- **Pros**: nothing changes.
- **Cons**: in OpenCode `/` does not invoke a skill, so the thread would not run the onboarding.
- **Why not chosen**: it does not fix the bug.

### Alternative C: Any leading character, or none
- **Approach**: `^[^[:space:]]?(project-conductor:)?project-conductor…`.
- **Pros**: also accepts a bare `project-conductor <board URL>`.
- **Cons**: a bare line does not invoke the skill in any host, so it never starts an onboarding; the
  old conductor *title* has that form, and accepting it as a launch line blurs the two.
- **Why not chosen**: no host needs it.

## Agreed Approach

Exactly one leading non-space character of any kind, then `project-conductor` or
`project-conductor:project-conductor`, then the board URL. The owner chose "any leading character";
requiring exactly one non-space character is my reading of it (see below).

## Key Decisions

- Any single non-space character before `project-conductor` (owner, 2026-12-03).
- The plugin form `project-conductor:project-conductor` keeps working after any such character.
- Owner-facing messages keep `/project-conductor <board URL>` as the example form and add that any
  command character, such as OpenCode's `$`, works.
- The test extracts the `sed` from `run-github.md` rather than copying it.

## Decided without you

- "Any leading character" is read as exactly one non-space character. A missing character or a space
  still fails, because no host invokes a skill that way (decision policy: open design choice, Decide).
- The contract change is additive: every launch line accepted before is still accepted (decision
  policy: a contract needs an additive extension, Decide, list in the PR).
- The test reads `run-github.md` and runs its `sed` through `bash`. Unit tests may start no outside
  program, so it is an integration test, `tests/integrations/project-conductor/launch-line.test.mts`
  (decision policy: internal structure, Decide).

- Review of the planning artifacts (2026-12-03): the rule sentences that state the `/` form are rewritten,
  not only annotated, and the exact places are listed in design.md › Wording (high finding, fixed).
- The test runs the whole documented block with `<work>` replaced by a temporary folder, so nothing is
  stripped from it (high finding, fixed).
- The verify gate does not rerun the test when only `run-github.md` changes, because `scripts/affected.mts`
  selects integration tests by imports; CI and `pnpm run check` still run it. Accepted; no gate change in
  this fix (decision policy: internal structure, Decide).

## Open Questions

None.
