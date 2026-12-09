# Retrospective: readme-opencode-catalog-refresh

## Wins

- The experiment answered the question with before/after `.opencode-version` for every trigger,
  on a scratch cache and a private `opencode serve`; the real cache, config and shared service were
  measured unchanged.
- The README sentence is tied one-to-one to the finding lines, and the whole-branch review could
  reproduce each reading from the raw captures.
- A config reload with a folder open was shown to refresh, so the section no longer oversimplifies
  the old "start or config reload" claim.

## Misses

- No physical iPhone was reachable, so the readability check was parked and then dropped by the
  owner.
- The plan's `ls -la /tmp/opencode` baseline was not captured; the evidence says so openly instead
  of asserting a full comparison.

## Plan deviations

- The plan was implemented directly in the session rather than with fresh per-task subagents,
  because the live experiment needed tight control of the shared machine state.
- The owner dropped the physical-iPhone criterion (2026-12-09); no screenshot was taken.
- The README names OpenCode 2.4.6, the version measured.

## Skill/workflow compliance

- Superspec apply → verify → finalize, with the owner's reviewer
  `claudeAgent/claude-fable-5-2#medium` for the whole-branch and head reviews.
- `pnpm run check` (1239 tests), `node scripts/skills.mts validate` and `claude plugin validate .`
  pass; the checked tree was stable across verify.
- No code, build, workflow or dependency changed.

## Surprises

- A config reload re-boots open locations (`reloaded count=1`) and therefore refreshes the catalog,
  while a reload with no folder open logs `count=0` and does not.
- Reopening an already-booted folder does not refresh; each folder's first open on a server does.
- The 11:37 background-service refresh still ended at 1.5.0 for all 12 skills despite eight
  `failed to refresh skill` rename errors.

## Promote candidates

- A small, reusable recipe for driving an isolated `opencode serve` with a scratch `XDG_*` cache
  and reading `location services` log lines, so future OpenCode-behaviour questions can be answered
  without touching the shared service.
