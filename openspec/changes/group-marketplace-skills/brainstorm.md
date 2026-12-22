## Design Summary

A user picks a set of skills instead of 16 single ones. A **group** is a small marketplace plugin that holds no skill and only depends on the existing skill plugins, so one command installs the set. Every skill's marketplace `category` names its group. OpenCode, which has no groups, gets one extra catalog URL per group next to the full catalog. No existing plugin is renamed, moved or removed.

| Group | Skills |
|---|---|
| `harness-onboarding` | `harness-audit`, `harness-setup`, `superspec-setup` |
| `harness-daily` | `agent-harness-commits`, `agent-harness-hook-runtime`, `agent-harness-hooked-rules`, `agent-harness-instruction-files`, `agent-harness-telemetry`, `agent-harness-verify-gate` |
| `feature-planning` | `feature-rfc`, `milestone-breakdown`, `rfc-breakdown`, `task-publishing` |
| `board-runs` | `project-conductor`, `task-run` |
| none | `skill-authoring`, with the category `skill-authoring` |

## Outcome

Outcome: ready
Authority: the owner's answers of 2026-12-22, quoted in Key Decisions and recorded under "Questions to the owner".
Assumptions:
- A plugin whose manifest holds only `name` and `dependencies` is valid and installs its members — the Claude Code docs (<https://code.claude.com/docs/en/plugin-dependencies>) and a probe with Claude Code 2.1.355 in a throwaway config: `claude plugin install gg@grpm` answered "Successfully installed plugin: gg@grpm (scope: user) (+ 2 dependencies: aa, bb)".
- It works in the published form, a `git-subdir` source at `groups/<name>` on a `dist-v<version>` tag — the same probe, with a `file://` remote.
- A release that adds a member reaches users of the group — the same probe: `claude plugin update` printed "updated from 1.0.0 to 1.1.0 … (+ 1 dependency: cc)". The docs give 2.1.319 as the lowest version that does this.
- Members stay their own plugins — the probe listed each with its own name and version. Disabling a member is refused while its group is enabled; uninstalling the group keeps the members until `claude plugin prune`.
- OpenCode accepts several catalog URLs, and the later one wins for a skill found in two — <https://opencode.ai/docs/skills/>. Both copies are the same bytes, so the order does not matter. Not run against an OpenCode host.
- The harness finds its release in a group catalog's cache too — `modules/hook-runtime/src/hook-runtime/lib/opencode-release.mts` walks every catalog folder of the cache.

Constraints:
- Every skill has exactly one marketplace entry, `source` is `./modules/<module>/skills/<name>`, and no entry has a `version` — `AGENTS.md`, Conventions.
- A built tag is made once and never moved; nothing built is committed — `openspec/specs/skill-release-pipeline/spec.md`, `AGENTS.md`.
- Functions stay under a cognitive complexity of 15 and 80 lines; no limit is raised — `.agents/hooked-rules/repo-function-size.md`.
- Unit tests start no outside program — `AGENTS.md`, Node code.
- No shipped tool changes, so no `tool.json` version is bumped.

## Approach and alternatives

**Chosen: group plugins plus category, four groups by use, one OpenCode catalog per group.**

- *Category only:* the smallest change, but nothing can be installed by category, and the docs do not say that `/plugin` shows it.
- *Bundles that replace the single plugins:* the shortest list, but it breaks installed plugins, changes skill prefixes and ends single installs.
- *One group per module:* 7 of the 10 modules with skills hold one skill, so most groups would hold one skill.
- *The README's three jobs:* puts the setup skills back into the daily set, which #206 had just separated.

## Key Decisions

- 2026-12-22, owner, on what a group is: "Group plugins + category (Recommended)".
- 2026-12-22, owner, on which groups: "Four groups by use (Recommended)".
- 2026-12-22, owner, on OpenCode: "One catalog URL per group (Recommended)".
- Installed plugins need no migration: this follows from the first answer.

## Work decisions

Design: detailed — where membership lives, what validation accepts and how the built tag changes could each be settled in incompatible ways.
Planning: detailed — the decision policy has no `Planning depth of a change` row.
Execution: direct — every task edits the same few files under `scripts/`, so write scopes are not disjoint.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — the owner settled the group kind and split; the rest is local to the repository scripts.
- Reversible: holds — no requirement is removed or renamed and nothing installed is migrated; a group could later be renamed through the marketplace's `renames` map.
- No staged review required: holds — no Ask or Stop row of the decision policy covers the planned work, and the owner asked for no staged review.
- Re-check: holds
- Re-check: holds (apply)
- Batched review: 1 rounds, clean

## Decided without you

- Review mode: `batch` (Source: criteria).
- Re-check: holds
- Re-check: holds (apply)
- Batched review: 1 rounds, clean
- Reviewer: claude-opus-5-6#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- A skill's `category` decides its group. The group's manifest repeats the members, because Claude Code reads them there, and `validate` fails when the two differ.
- `new` without `--category` uses the category the module's skills share, else the module's name, instead of `development`.
- `groups` becomes a reserved skill name, because the group catalogs live under `opencode/groups/`.
- The settings snippet on the Pages index keeps listing the single skills: that a group enabled only through `settings.json` installs its members was not tested.
- The six low findings of the batched review were fixed in the planning files.
- Reviewer: claude-opus-5-6#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Apply, whole-branch review: round 1 of 5 at 7ca08c2 had no critical or high finding. Deferred low findings: `new` writes the skill before it finds an already broken group manifest; group descriptions repeat their members by hand; two README sentences are slightly inexact; one header comment in `publish-built.mts` is not wrapped.

## Open Questions

None.

## Questions to the owner

### 2026-12-22: What is a skill group, which groups are there, and how does OpenCode get them?

1. What should a skill group be in the Claude Code marketplace? Options: group plugins + category (recommended); category only; bundles replace single plugins.
2. Which groups should there be? Options: four groups by use (recommended); three jobs from the README; one group per module.
3. How should OpenCode users get the same groups? Options: one catalog URL per group (recommended); documentation only.

Answer: "Group plugins + category (Recommended)"; "Four groups by use (Recommended)"; "One catalog URL per group (Recommended)".
