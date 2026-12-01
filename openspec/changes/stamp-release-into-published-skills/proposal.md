## Why

OpenCode's skill cache holds no release number, so `harness.versions` from an OpenCode session has no
`harness.skills`. These sessions can be compared only by tool versions, while Claude Code sessions are also compared
by skill release. This is the second task of the milestone Versions on sessions: once it lands, an OpenCode session
appears in `agent-stats report` under its skill release too.

## What Changes

- `build-pages` writes the release into the frontmatter `metadata` of every `SKILL.md` it publishes to the OpenCode
  catalog, under the key `agentic-development-skills-release`. Every other file and byte is copied as before, and
  `skills/` is untouched.
- On OpenCode, the hook runtime reads the stamp of the cached skills and sends it as `harness.skills` in
  `harness.versions`. If several releases are stamped, the highest one is sent. A skill dropped from the catalog keeps its
  old stamp in OpenCode's cache. If no stamp is a valid release, the field is left out and the event is still sent.
- The hook runtime skill documents the OpenCode source of `harness.skills`.
- Tool version: `hook-runtime` 0.6.0.

**Skill release on OpenCode**
- From: on OpenCode the event never carries `harness.skills`.
- To: it carries the highest release stamped in the cached skills.
- Reason: RFC decisions Release stamp and Versions content.
- Impact: non-breaking. The field is optional in the contract, and receivers already accept it.

Out of scope: version fields in the source files under `skills/`; `harness.skills` on Claude Code (#104); publishing
a release (the owner starts that); new dependencies.

## Capabilities

### New Capabilities

- `skill-distribution-catalogs`: the release stamp in the published OpenCode catalog. The capability's other
  requirements arrive with the unarchived change `publish-skills-releases`, and this delta only adds the stamp
  requirement.

### Modified Capabilities

- `skill-distribution-catalogs` (unarchived change `publish-skills-releases`): its "byte for byte" sentence names the
  `SKILL.md` stamp exception, edited in this PR so the two requirements never contradict.
- `agent-hook-runtime`: "Skill release on Claude Code" no longer says OpenCode always leaves the field out, and a
  new requirement covers the OpenCode source.

## Impact

- Code: `scripts/skills/pages.mts` and its test; `src/hook-runtime/lib/versions.mts`; a new
  `src/hook-runtime/lib/opencode-release.mts` with tests; the release pattern shared with `claude-release.mts`;
  `src/hook-runtime/tool.json`; the generated assets under `skills/agent-harness-hook-runtime/assets/` and
  `.agents/harness/`; `skills/agent-harness-hook-runtime/SKILL.md`.
- Machines: on OpenCode, session start reads a bounded number of small `SKILL.md` files from the skill cache.
- Dependencies: none added.

## Design constraints

- **RFC:** https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md · **Milestone:** Versions on sessions
- **Task:** https://github.com/raidenyn/agentic-development-skills/issues/105
- **Decisions this task implements:** [Release stamp](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve), [Versions content](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve)
- **Contracts:** [Harness event](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#harness-event) (provisional), produced in part
- **Conditions:** none
- **Rule:** Follow the frozen contracts and agreed decisions as written. If one turns out wrong, stop and propose a follow-up RFC. Do not diverge in this change's own design.
