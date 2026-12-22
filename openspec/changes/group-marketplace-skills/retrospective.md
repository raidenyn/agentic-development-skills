# Retrospective: group-marketplace-skills

## Wins
- Installing each of the four groups with Claude Code from a locally built tag showed that the members arrive, before any release (verify.md, check 6).
- Keeping `category` as the one source of membership left one validator to catch a manifest that drifts.

## Misses
- `new` writes the skill before it reads the group manifest, so a manifest that is already broken fails late (apply review, deferred).

## Plan deviations
- `pnpm run check` was run as its parts in parallel.

## Skill and workflow compliance
- Planning review and whole-branch apply review each had one round with no critical or high finding.

## Surprises
- `AGENTS.md` sits at the instruction-file line cap, so new convention text had to replace lines rather than add them.

## Promote candidates
- None.
