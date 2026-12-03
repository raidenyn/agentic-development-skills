## Why

The first unattended run (#126) stopped at once. Its conductor thread was started in OpenCode with
`$project-conductor <board URL>`, OpenCode's way of invoking a skill, and every wake failed its
identity check, because the launch line had to start with `/`. The owner did everything right; the
conductor must not depend on the host's command character.

## What Changes

**Launch line**
- From: the first line of the conductor thread's first message must be `/project-conductor <board URL>`
  (or `/project-conductor:project-conductor <board URL>`).
- To: any one non-space character, then `project-conductor` or `project-conductor:project-conductor`,
  whitespace, then the board URL. `/` (Claude Code) and `$` (OpenCode) both pass.
- Reason: hosts invoke skills with different command characters.
- Impact: non-breaking; every launch line accepted before is still accepted. A conductor thread that
  already starts with `$project-conductor <board URL>` passes the identity check on its next wake. If its
  onboarding stopped early because of this bug, that wake reports the missing settings block or triggers
  as gaps, and the owner reruns the onboarding in the same thread.

**Owner-facing messages** keep `/project-conductor <board URL>` as the example and add that any command
character, such as OpenCode's `$`, works.

**Test**: a new integration test runs the `sed` documented in `run-github.md` on example lines.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `board-onboarding`: the launch line accepts any one non-space command character.
- `conductor-wake`: the identity check accepts the same launch line.

## Impact

- `skills/project-conductor/references/run-github.md` › Identity: the `sed`, the definition above it, the
  sentence after it and the identity-failure message.
- `skills/project-conductor/references/onboarding-github.md` step 3 and `skills/project-conductor/SKILL.md`
  (opening paragraph, Launch line row, Preflight, report template, "The board" row, Run one wake step 1):
  wording. design.md › Wording lists each place.
- `tests/integrations/project-conductor/launch-line.test.mts`: new.
- No shipped Node tool changes, so no `tool.json` bump. A release after merge carries the fix to
  installed copies.
