// The `.claude/` link group (design D8), porting veles's `test_missing_rules_symlink_fails` through
// `test_dot_claude_skill_marker_directory_fails` from `check_links`: the rules link, one link per
// skill under `.agents/skills/`, and an orphan check over `.claude/skills/`, without veles's
// settings-file and documented-skill-list parts. Full arrays are asserted in veles's emission order.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { memorySnapshot } from '../../../../../tests/support/instruction-snapshot.mts';
import type { MemorySnapshotSpec } from '../../../../../tests/support/instruction-snapshot.mts';
import type { Finding, Severity } from './finding.types.mts';
import { linkFindings } from './links.mts';
import { parseSettings } from './settings.mts';
import type { Settings } from './settings.types.mts';

const RULES_LINK = '.claude/rules';
const RULES_TARGET = '../.agents/rules';
const CLAUDE_SKILLS = '.claude/skills';
const SKILLS_DIR = '.agents/skills';
const MARKER = '.openspec-target';

const STAND_IN =
  'is not a symlink in this checkout; set `core.symlinks=true` and enable Developer Mode on Windows so git checks the link out';

function settingsFor(section: Record<string, unknown> = {}): Settings {
  const { settings, errors } = parseSettings(section);
  assert.deepEqual(errors, []);
  assert.notEqual(settings, null);
  return settings as Settings;
}

function findingsFor(settings: Settings, spec: MemorySnapshotSpec): Finding[] {
  return linkFindings(settings, memorySnapshot(spec));
}

function finding(severity: Severity, path: string, message: string): Finding {
  return { severity, path, message };
}

/** A skill's tracked `SKILL.md`, the path veles derives a top-level skill name from. */
function skillFiles(...names: string[]): Record<string, string> {
  return Object.fromEntries(names.map((name) => [`${SKILLS_DIR}/${name}/SKILL.md`, `# ${name}\n`]));
}

/** The correct link for each skill name. */
function skillLinks(...names: string[]): Record<string, string> {
  return Object.fromEntries(names.map((name) => [`${CLAUDE_SKILLS}/${name}`, `../../${SKILLS_DIR}/${name}`]));
}

/** Both links checked, `links.rules` requiring the `rules` section it points at. */
const ALL_LINKS = { rules: {}, links: { rules: true, skills: true } };

test('veles: test_missing_rules_symlink_fails', () => {
  const settings = settingsFor({ rules: {}, links: { rules: true } });
  assert.deepEqual(findingsFor(settings, {}), [
    finding('error', RULES_LINK, `is missing; expected a symlink to \`${RULES_TARGET}\``),
  ]);
});

test('veles: test_rules_regular_file_fails_on_linux_warns_on_windows', () => {
  const settings = settingsFor({ rules: {}, links: { rules: true } });
  const standIn = { [RULES_LINK]: { content: RULES_TARGET, target: RULES_TARGET } };
  assert.deepEqual(findingsFor(settings, { standIns: standIn, platform: 'linux' }), [
    finding('error', RULES_LINK, STAND_IN),
  ]);
  assert.deepEqual(findingsFor(settings, { standIns: standIn, platform: 'win32' }), [
    finding('warning', RULES_LINK, STAND_IN),
  ]);
});

test('veles: test_wrong_symlink_target_fails', () => {
  const settings = settingsFor({ rules: {}, links: { rules: true } });
  assert.deepEqual(findingsFor(settings, { links: { [RULES_LINK]: '../.agents/rulez' } }), [
    finding('error', RULES_LINK, `points to \`../.agents/rulez\`; expected \`${RULES_TARGET}\``),
  ]);
});

test('veles: test_skill_without_link_fails', () => {
  const settings = settingsFor(ALL_LINKS);
  const spec = { files: skillFiles('local-skill'), links: { [RULES_LINK]: RULES_TARGET } };
  assert.deepEqual(findingsFor(settings, spec), [
    finding(
      'error',
      `${CLAUDE_SKILLS}/local-skill`,
      `is missing; expected a symlink to \`../../${SKILLS_DIR}/local-skill\``,
    ),
  ]);
});

test('veles: test_untracked_skill_with_link_is_not_a_false_positive', () => {
  const settings = settingsFor(ALL_LINKS);
  const skillFile = `${SKILLS_DIR}/local-skill/SKILL.md`;
  const spec: MemorySnapshotSpec = {
    files: { [skillFile]: '# local\n' },
    untracked: [skillFile],
    untrackedLinks: skillLinks('local-skill'),
    links: { [RULES_LINK]: RULES_TARGET },
  };
  assert.deepEqual(findingsFor(settings, spec), []);
});

test('veles: test_orphan_claude_skill_link_fails', () => {
  const settings = settingsFor(ALL_LINKS);
  const ghost = `${CLAUDE_SKILLS}/openspec-ghost`;
  const spec = {
    links: { [RULES_LINK]: RULES_TARGET, [ghost]: `../../${SKILLS_DIR}/openspec-ghost` },
  };
  assert.deepEqual(findingsFor(settings, spec), [
    finding('error', ghost, `is an orphan entry; \`${SKILLS_DIR}/openspec-ghost\` does not exist`),
  ]);
});

test('veles: test_tracked_ghost_skill_directory_fails', () => {
  // A committed real directory has no index entry of its own; only its descendants expose the name.
  const settings = settingsFor(ALL_LINKS);
  const spec = {
    files: { ...skillFiles('local-skill'), [`${CLAUDE_SKILLS}/openspec-ghost/SKILL.md`]: '# ghost\n' },
    links: { [RULES_LINK]: RULES_TARGET, ...skillLinks('local-skill') },
  };
  assert.deepEqual(findingsFor(settings, spec), [
    finding(
      'error',
      `${CLAUDE_SKILLS}/openspec-ghost`,
      `is an orphan entry; \`${SKILLS_DIR}/openspec-ghost\` does not exist`,
    ),
  ]);
});

test('veles: test_untracked_ghost_skill_directory_fails', () => {
  const settings = settingsFor(ALL_LINKS);
  const ghostFile = `${CLAUDE_SKILLS}/openspec-ghost/SKILL.md`;
  const spec: MemorySnapshotSpec = {
    files: { ...skillFiles('local-skill'), [ghostFile]: '# ghost\n' },
    untracked: [ghostFile],
    links: { [RULES_LINK]: RULES_TARGET, ...skillLinks('local-skill') },
  };
  assert.deepEqual(findingsFor(settings, spec), [
    finding(
      'error',
      `${CLAUDE_SKILLS}/openspec-ghost`,
      `is an orphan entry; \`${SKILLS_DIR}/openspec-ghost\` does not exist`,
    ),
  ]);
});

test('veles: test_regular_file_replacing_skill_link_fails', () => {
  const settings = settingsFor(ALL_LINKS);
  const path = `${CLAUDE_SKILLS}/openspec-apply-change`;
  const spec = {
    files: { ...skillFiles('openspec-apply-change'), [path]: '# not a link\n' },
    links: { [RULES_LINK]: RULES_TARGET },
  };
  assert.deepEqual(findingsFor(settings, spec), [
    finding(
      'error',
      path,
      `is committed as a regular file, not a symlink to \`../../${SKILLS_DIR}/openspec-apply-change\``,
    ),
  ]);
});

test('veles: test_wrong_skill_link_target_fails', () => {
  const settings = settingsFor(ALL_LINKS);
  const path = `${CLAUDE_SKILLS}/openspec-apply-change`;
  const spec = {
    files: skillFiles('openspec-apply-change'),
    links: { [RULES_LINK]: RULES_TARGET, [path]: `../../${SKILLS_DIR}/openspec-archive-change` },
  };
  assert.deepEqual(findingsFor(settings, spec), [
    finding(
      'error',
      path,
      `points to \`../../${SKILLS_DIR}/openspec-archive-change\`; expected \`../../${SKILLS_DIR}/openspec-apply-change\``,
    ),
  ]);
});

test('veles: test_openspec_target_marker_excluded', () => {
  const settings = settingsFor(ALL_LINKS);
  const marker = `${SKILLS_DIR}/${MARKER}`;
  const files = { ...skillFiles('local-skill'), [marker]: 'claude\n' };
  const links = { [RULES_LINK]: RULES_TARGET, ...skillLinks('local-skill') };
  assert.deepEqual(findingsFor(settings, { files, links }), []);
  assert.deepEqual(findingsFor(settings, { files: skillFiles('local-skill'), links }), []);
});

test('veles: test_dot_claude_skill_marker_directory_fails', () => {
  // Only the canonical `.agents/skills/.openspec-target` marker is exempt; the same name under
  // `.claude/skills/` is a tool-specific skill directory and must be rejected.
  const settings = settingsFor(ALL_LINKS);
  const marker = `${SKILLS_DIR}/${MARKER}`;
  const spec = {
    files: {
      ...skillFiles('local-skill'),
      [marker]: 'claude\n',
      [`${CLAUDE_SKILLS}/${MARKER}/SKILL.md`]: '# marker\n',
    },
    links: { [RULES_LINK]: RULES_TARGET, ...skillLinks('local-skill') },
  };
  assert.deepEqual(findingsFor(settings, spec), [
    finding('error', `${CLAUDE_SKILLS}/${MARKER}`, `is an orphan entry; \`${marker}\` does not exist`),
  ]);
});

test('no links section reports nothing', () => {
  const settings = settingsFor();
  assert.deepEqual(findingsFor(settings, { files: skillFiles('local-skill') }), []);
});

test('links.skills only does not check the rules link', () => {
  const settings = settingsFor({ links: { skills: true } });
  const spec = { files: skillFiles('local-skill'), links: skillLinks('local-skill') };
  assert.deepEqual(findingsFor(settings, spec), []);
});
