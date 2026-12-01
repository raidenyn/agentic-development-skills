## Context

The previous task (#104, change `send-versions-at-session-start`) sends `harness.versions` at root session start.
`versionFields` in `src/hook-runtime/lib/versions.mts` fills `harness.skills` only on Claude Code, through
`claudeSkillRelease` in `lib/claude-release.mts`. On OpenCode, skills from a URL catalog are cached under
`~/.cache/opencode/skills/<sha1 of the catalog URL>/<skill>/`, and `SKILL.md` has no release number. This was measured
on 2026-11-30 and again on the dev machine on 2026-12-01.

The pull logic in OpenCode 2.4.3 (`SkillDiscovery.pull`, read from the installed binary on 2026-12-01) works like
this:
- It fetches `<url>/index.json`. For each listed skill, it compares the index `version` with the skill's
  `.opencode-version` file.
- When the versions differ, it downloads every listed file into `<skill>.tmp-<uuid>`, writes `.opencode-version`, and
  renames the folder over the old one. A new release therefore always replaces the stamped `SKILL.md`.
- When the versions are equal, it only downloads missing files.
- Skills that are no longer listed are never deleted, so a renamed or dropped skill keeps its old files and stamp.
- `.opencode-version` holds the release, but OpenCode writes it for every catalog, so it cannot tell our catalog from
  another one. The namespaced stamp can, which is why the RFC's stamp decision still stands.

`scripts/skills/pages.mts` builds the catalog: `writeCatalog` calls `copySkill`, which copies each file byte for
byte. Constraints: the source files under `skills/` carry no version (`AGENTS.md`); shipped tools use Node built-ins
only, so the runtime cannot parse YAML with the `yaml` package that repo scripts use; `metadata` is a spec key whose
values must be strings (`validate.mts` `checkMetadata`).

## Goals / Non-Goals

**Goals:**
- Each `SKILL.md` in a built OpenCode catalog carries the release under one `metadata` key, and is otherwise
  unchanged.
- On OpenCode, `harness.versions` carries `harness.skills`: the highest valid release stamped in the cached skills.

**Non-Goals:**
- Reading OpenCode's config or fetching the catalog.
- Project-level skill folders (`.opencode/skills`) and skills installed by other means.
- Changing the Claude marketplace, `index.html`, or `harness.skills` on Claude Code.

## Decisions

### D1. Stamp key and value

The key is `agentic-development-skills-release` and the value is double-quoted: `"0.9.0"`. The key embeds the
marketplace name (`SKILL_MARKETPLACE` in the runtime), so a stamp written by another catalog's build never matches.
Quoting keeps the YAML type a string, which `checkMetadata` requires.

### D2. Text insertion, not re-serialization

`stampSkill(text, version, where)` in `pages.mts` edits the frontmatter text rather than re-dumping parsed YAML, so
comments, quoting and key order survive and "otherwise unchanged" can be tested exactly:
- No top-level `metadata` key: append `metadata:\n  <key>: "<version>"\n` just before the closing `---` line.
- A block `metadata:` (nothing after the colon): insert `<indent><key>: "<version>"` right after it, with
  `<indent>` taken from the first following line that is neither blank nor a `#` comment, or two spaces if the
  block has no such child.
- Flow-style `metadata` (`metadata: {...}`), an existing stamp key among the children of the top-level `metadata:`
  block, or no frontmatter: throw `BuildError`. A trailing `# comment` after `metadata:` is stripped before the style
  is decided, so `metadata: # note` counts as block style. The key mentioned in other text, such as a block-scalar
  `description`, is not a stamp.

The line ending is the file's own. After stamping, the build parses the new frontmatter with `readFrontmatter` and
checks that `metadata[key] === version`. If the stamp cannot be parsed back, the build fails. `copySkill` stamps only
the top-level `SKILL.md` of each skill and copies every other file unchanged.

Alternative considered: parse with `yaml` and re-dump. That rewrites unrelated bytes, which breaks the "otherwise
unchanged" acceptance criterion.

### D3. Runtime reader scans the cache (user choice)

New `src/hook-runtime/lib/opencode-release.mts` exports `opencodeSkillRelease(env)`:
- Root: `$XDG_CACHE_HOME/opencode/skills` when set, else `<HOME or homedir()>/.cache/opencode/skills`. This is
  OpenCode's xdg-basedir rule.
- It walks `<root>/<catalog>/<skill>/SKILL.md`, sorted, and reads only regular files of at most 64 KiB (checked with
  `statSync` before reading). It reads at most 32 catalogs, 256 skills per catalog and 512 `SKILL.md` files in total.
  The reads are synchronous, so the total cap is what bounds the work: about 512 small reads, a few milliseconds on
  a local disk. The real cache has 9 skills.
- It extracts the frontmatter, finds the top-level `metadata:` block, and reads `<key>:` from its indented children.
  A double-quoted, single-quoted or plain value is accepted.
- Skills without the stamp, and stamps that are not valid releases, are ignored. The highest remaining release is
  reported, or `undefined` when none remains. Releases are compared by numeric major, minor and patch. On a tie, a
  version without a suffix beats one with a suffix, and two suffixes are compared as strings.
- Why "highest" and not Claude Code's "one release, else undefined": OpenCode refreshes every listed skill to the
  index version on each pull and never prunes. Every stamp older than the newest belongs to a skill that left the
  catalog, or one whose refresh failed. "Undefined on mixed" would hide the release forever from anyone whose cache
  holds a dropped skill. This is the reviewer's round 1 finding 3.
- `RELEASE` and `MAX_RELEASE_LENGTH` move to a small shared `lib/release.mts`. `singleRelease` moves there too, and
  `newestRelease` is added beside it.
- It never throws. Any error yields `undefined`.

`versionFields` sets `'harness.skills'` from `claudeSkillRelease` on `claude-code` and from `opencodeSkillRelease`
on `opencode`.

Alternatives (follow the OpenCode config, fetch the catalog) are covered in `brainstorm.md`. The user chose the cache
scan on 2026-12-01.

### D4. Contract between build and runtime is tested once

`pages.test.mts` builds a catalog, copies it into a fixture laid out like OpenCode's cache, and calls
`opencodeSkillRelease` on it. Repo scripts' tests may import `src/`. One test thus proves that what the build writes
is what the runtime reads.

### D5. Spec placement

The "byte for byte" catalog requirement lives in the unarchived change `publish-skills-releases`, and has no main
spec yet. This change adds its stamp requirements to `skill-distribution-catalogs`. It also edits that change's
delta in this PR: "byte for byte" becomes "byte for byte, except the release stamp in `SKILL.md` (Requirement:
Release stamp in the OpenCode catalog)". Whichever change archives first, the main spec never contradicts itself.

## Risks / Trade-offs

- [A skill dropped or renamed in a later release stays cached with its old stamp] → The "highest release" rule
  reports the current release. A test covers it.
- [A skill's refresh fails, so it keeps an older stamp] → The other skills carry the new release, and that release is
  reported.
- [A stale catalog folder from an old URL, or a fork's catalog built with this repo's build script (same stamp key),
  carries a newer release than the catalog in use] → That newer release is reported. This needs two catalogs of this
  skill set in one cache, and deleting the stale cache folder fixes it.
- [`Promise.race` against `SEND_TIMEOUT_MS` cannot interrupt synchronous file reads] → The reader caps its total
  work at 512 small files, and it runs after the report's `setTimeout(0)` yield, so the OpenCode hook that started it
  is not held.
- [OpenCode changes its cache layout] → The reader finds no stamp, and the field is left out. Nothing fails.
- [A future skill uses flow-style `metadata`] → The build fails with a clear `BuildError` naming the skill. The author
  switches to block style.
- [The stamp makes catalog `SKILL.md` differ from the git tag] → This is intended and limited to one `metadata` key.
  The Claude marketplace still installs from the tag unchanged.

## Migration Plan

No migration. The next release build stamps the catalog. The next OpenCode session after OpenCode refreshes its
cache reports the release, and older caches report nothing, as before. To roll back, revert the change. The old
runtime ignores stamps.

## Open Questions

- None.
