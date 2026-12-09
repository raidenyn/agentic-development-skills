## Why

The README tells OpenCode users that a new skill release "is picked up at the next start or config
reload". On 2026-12-09, after v1.5.0, `opencode reload` ran several times (the log shows six reloads of
the background service, v2.4.5, each with no folder open) and the cached `.opencode-version` stayed at
`1.4.0`; on 2026-12-07 the cache was refreshed when the server opened a
folder. Users and the conductor's runs rely on this sentence to know when a release is live, so it must
say what really refreshes the catalog and how to check which version is cached.

## What Changes

**README "### OpenCode (updates automatically)"**
- From: "a new release is picked up at the next start or config reload".
- To: the trigger or triggers that the recorded evidence shows refresh the cached catalog on OpenCode
  v2.4.6, plus one check: a sentence and a short command that prints the cached release
  (`.opencode-version` under OpenCode's cache folder).
- Reason: the current sentence is wrong for config reload, as observed on 2026-12-09.
- Impact: non-breaking; documentation only.

**Evidence**
- A new `evidence/opencode-refresh.md` in this change records, for each trigger tried (server start,
  config reload with and without a folder open, first and repeated folder open, server restart), the
  commands and `.opencode-version` before and after.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `skill-distribution-catalogs`: adds two requirements: that the README's OpenCode install section states
  what refreshes the cached catalog, matching recorded evidence, and that it shows how to check the
  cached release.

## Impact

- `README.md`, the corrected sentence and one added check in the OpenCode install section.
- `openspec/changes/readme-opencode-catalog-refresh/evidence/opencode-refresh.md` and
  `evidence/iphone-readme.png`, new.
- No code, build, workflow or dependency changes. Experiments use a scratch cache and a private
  OpenCode server, so the machine's shared OpenCode service and cache are not changed.
