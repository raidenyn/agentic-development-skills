## Design Summary

Issue #105 (RFC "Report harness versions and verify runs to the agent telemetry receiver", milestone Versions on
sessions, decisions **Release stamp** and **Versions content**). The goal is to compare OpenCode sessions by skill
release, not only by tool versions.

- **Build side.** `build-pages` writes the release into the frontmatter `metadata` of every `SKILL.md` it copies into
  `opencode/<skill>/`, under the key `agentic-development-skills-release`, as a quoted string. Every other byte of the
  file and every other catalog file stays a byte-for-byte copy. The skills under `skills/` are never touched. The
  Claude marketplace and `index.html` do not change.
- **Runtime side.** On OpenCode, `versionFields` fills `harness.skills` from a new reader that scans the OpenCode
  skill cache (`$XDG_CACHE_HOME/opencode/skills`, else `<home>/.cache/opencode/skills`). The reader looks at
  `<catalog>/<skill>/SKILL.md` in every catalog folder and collects the stamp value of each skill that carries it. The highest valid release among the stamps is reported. If no stamp holds a valid release, the field is left out and
  the event is still sent.
- **Facts found in the code.** `scripts/skills/pages.mts` `copySkill` copies bytes. No skill sets `metadata` today.
  `validate.mts` accepts `metadata` as a map of string values. `src/hook-runtime/lib/versions.mts` sets
  `harness.skills` to `undefined` on OpenCode. `claude-release.mts` already has the release pattern and the rule
  "one release, else absent". The cache layout and the sha1-of-URL folder name were confirmed on the dev machine on
  2026-12-01.

## Alternatives Considered

### Alternative A: Scan the cache (chosen)
- **Approach**: read every catalog folder under the OpenCode skill cache and keep only skills that carry our
  namespaced stamp key.
- **Pros**: no config parsing; Node built-ins only; the namespaced key ignores other catalogs; reads only what is
  actually installed.
- **Cons**: a stale catalog folder from an old URL with a newer release than the current catalog would win the
  "highest release" rule. That is rare: it means switching to an older catalog.
- **Why chosen**: the simplest reader that is never wrong. When it cannot decide, the field is absent, which the
  contract allows.

### Alternative B: Follow the OpenCode config
- **Approach**: parse the global and project `opencode.json(c)` with a hand-written JSONC reader, sha1 each `skills`
  URL and read only those cache folders.
- **Pros**: precise even when stale catalogs exist.
- **Cons**: a JSONC reader, config precedence rules and the sha1 naming rule all depend on OpenCode internals that can
  change between versions.
- **Why not chosen**: more code and more coupling to OpenCode internals, only to handle a rare stale-cache case.

### Alternative C: Fetch the catalog URL
- **Approach**: fetch the catalog's `index.json` at session start.
- **Pros**: no file parsing.
- **Cons**: it reports the catalog's current release, which may not be installed yet, and adds a network call to
  every session start.
- **Why not chosen**: it reports the wrong thing.

## Agreed Approach

Alternative A, chosen by the user on 2026-12-01. The stamp key and the rule for mixed releases were proposed and not
objected to.

## Key Decisions

- **Stamp key**: `metadata.agentic-development-skills-release`, with the value written as a double-quoted string
  (`"0.9.0"`). The name embeds the marketplace name, the same constant as `SKILL_MARKETPLACE` in the runtime.
- **Stamp placement**: with no `metadata` key, a `metadata:` block is appended as the last frontmatter entry, just
  before the closing `---`. With a block-style `metadata:` mapping, the key is inserted as its first child, using the
  indentation of the existing children. A flow-style `metadata`, an existing stamp key, or a `SKILL.md` without
  frontmatter fails the build with `BuildError`, so the build never writes a stamp the runtime cannot read.
- **Runtime reader**: a minimal line reader for the shape the build writes (the runtime cannot use the `yaml`
  package). It reads only regular files, with size and count caps so session start stays inside the send budget.
- **Mixed releases**: the highest stamped release is reported. This was first proposed as "left out" like Claude
  Code, and changed after review round 1. OpenCode 2.4.3 replaces a skill's whole folder when the catalog's version
  changes, but it never deletes a skill that left the catalog. A stale skill always carries an older release, and
  "left out" would hide the release from that user forever.
- **Spec conflict surfaced**: the unarchived change `publish-skills-releases` specifies byte-for-byte copies. This
  change adds a requirement that makes `SKILL.md` frontmatter the one exception, and leaves that change's text alone.
- **Tool version**: `hook-runtime` gets a minor bump (feat), followed by `pnpm run harness:update`.

## Open Questions

- None. The "byte for byte" sentence in `publish-skills-releases` is amended in this PR (design D5).
