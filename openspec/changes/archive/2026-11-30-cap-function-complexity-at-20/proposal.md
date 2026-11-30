## Why

The repository limits new functions to a cognitive complexity of 15 and 80 lines, but 24 legacy files
carry overrides up to 69 and 864 lines. Agents write this code and few people read it, so the worst
functions are where changes are most likely to go wrong, and an override lets new code in those files
be just as complex. The baseline was meant to shrink; this change shrinks it to a ceiling of 20.

## What Changes

**Complexity baseline**
- From: Per-file overrides from 16 to 69.
- To: No override above 20. The 28 functions over 20 are refactored; an override remains only where a
  file's worst function is between 16 and 20, at that score.
- Reason: Cap the complexity of every file.
- Impact: Non-breaking. No behaviour change.

**Length baseline**
- From: Length overrides in 5 files (864, 203, 201, 127 and 81 lines).
- To: No length override; every function is at most 80 lines.
- Reason: The same ceiling for length.
- Impact: Non-breaking. `opencode-adapter.mts` moves parts into new modules that ship with the tool.

**Tool releases**
- `hook-runtime`, `hooked-rules` and `verify-gate` get a patch version bump, rebuilt assets and a
  refreshed installed copy.

Out of scope: lowering the general limits, refactoring functions at 16 to 20 that are not otherwise
touched, a file length limit, behaviour changes or bug fixes, and `scripts/skills.py`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `code-quality-checks`: a complexity override may be at most 20, and no length override is allowed.

## Impact

- `biome.json`, `AGENTS.md`.
- 17 files with a function over 20, plus the two over only the length limit, under `src/`, `scripts/` and `tests/support/`.
- `skills/*/assets/` and `.agents/harness/` (generated), including the hooks that run in this repository.
- `.github/workflows/project-ready.yml` runs `scripts/project-ready.mts`.
- Repositories that installed these tools get the refactored copies when they run `update`.
