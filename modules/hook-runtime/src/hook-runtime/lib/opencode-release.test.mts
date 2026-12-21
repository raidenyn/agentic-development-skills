import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { tempDir } from '../../../../../tests/support/temp.mts';
import { opencodeSkillRelease } from './opencode-release.mts';

const KEY = 'agentic-development-skills-release';

/** The text of a published skill whose frontmatter stamps `release` inside `metadata`. */
const stamped = (release: string) =>
  `---\nname: demo-skill\ndescription: A demo skill.\nmetadata:\n  ${KEY}: "${release}"\n---\n# Demo\n`;

/** The text of a published skill without a stamp. */
const unstamped = () => '---\nname: demo-skill\ndescription: A demo skill.\n---\n# Demo\n';

/** A cache with `catalog/skill/SKILL.md` per entry, under a temporary XDG cache home. */
async function cacheWith(t: TestContext, skills: Record<string, Record<string, string>>) {
  const cache = await tempDir();
  t.after(cache.cleanup);
  for (const [catalog, entries] of Object.entries(skills)) {
    for (const [skill, text] of Object.entries(entries)) {
      await cache.write(join('opencode', 'skills', catalog, skill, 'SKILL.md'), text);
    }
  }
  return { dir: cache.dir, env: { XDG_CACHE_HOME: cache.dir } };
}

const names = (count: number, prefix: string, width: number): string[] =>
  Array.from({ length: count }, (_, index) => `${prefix}${String(index).padStart(width, '0')}`);

const skills = (count: number, text: (index: number) => string): Record<string, string> =>
  Object.fromEntries(names(count, 's', 3).map((name, index) => [name, text(index)]));

const catalogs = (count: number, entries: (index: number) => Record<string, string>) =>
  Object.fromEntries(names(count, 'c', 2).map((name, index) => [name, entries(index)]));

test('one stamped release is returned', async (t) => {
  const { env } = await cacheWith(t, { c00: { one: stamped('0.9.0'), two: stamped('0.9.0') } });
  assert.equal(opencodeSkillRelease(env), '0.9.0');
});

test('no cache and a cache without stamps yield undefined', async (t) => {
  const missing = await tempDir();
  t.after(missing.cleanup);
  assert.equal(opencodeSkillRelease({ XDG_CACHE_HOME: missing.dir }), undefined);

  const { env } = await cacheWith(t, { c00: { one: unstamped() } });
  assert.equal(opencodeSkillRelease(env), undefined);
});

test('a dropped skill keeps an older stamp', async (t) => {
  const { env } = await cacheWith(t, { c00: { one: stamped('0.9.0'), two: stamped('0.8.0') } });
  assert.equal(opencodeSkillRelease(env), '0.9.0');
});

test('version order is numeric, with a plain release before a suffix', async (t) => {
  const { env } = await cacheWith(t, {
    c00: { one: stamped('0.10.0'), two: stamped('0.9.0'), three: stamped('0.10.0-rc.1') },
  });
  assert.equal(opencodeSkillRelease(env), '0.10.0');
});

test('catalog folders past the cap are not read', async (t) => {
  const cache = catalogs(33, (index) => ({ one: index === 32 ? stamped('0.9.0') : unstamped() }));
  const { env } = await cacheWith(t, cache);
  assert.equal(opencodeSkillRelease(env), undefined);
});

test('SKILL.md reads stop after 512 files', async (t) => {
  const cache = catalogs(3, (index) =>
    skills(200, (skill) => (index === 2 && skill === 199 ? stamped('0.9.0') : unstamped())),
  );
  const { env } = await cacheWith(t, cache);
  assert.equal(opencodeSkillRelease(env), undefined);
});

test('unstamped skills are ignored', async (t) => {
  const { env } = await cacheWith(t, { c00: { one: stamped('0.9.0'), two: unstamped() } });
  assert.equal(opencodeSkillRelease(env), '0.9.0');
});

test('without XDG_CACHE_HOME the cache comes from the home folder', async (t) => {
  const home = await tempDir();
  t.after(home.cleanup);
  await home.write(join('.cache', 'opencode', 'skills', 'c00', 'one', 'SKILL.md'), stamped('0.9.0'));
  assert.equal(opencodeSkillRelease({ HOME: home.dir }), '0.9.0');
});

test('a stamp that is not a release is ignored', async (t) => {
  const invalid = await cacheWith(t, {
    c00: { one: stamped('main'), two: stamped(`1.2.3-${'a'.repeat(70)}`) },
  });
  assert.equal(opencodeSkillRelease(invalid.env), undefined);

  const mixed = await cacheWith(t, { c00: { one: stamped('main'), two: stamped('0.9.0') } });
  assert.equal(opencodeSkillRelease(mixed.env), '0.9.0');
});

test('double-quoted, single-quoted and plain stamp values are each read on their own', async (t) => {
  for (const value of ['"0.9.0"', "'0.9.0'", '0.9.0']) {
    const { env } = await cacheWith(t, {
      c00: { one: `---\nname: demo-skill\nmetadata:\n  ${KEY}: ${value}\n---\n` },
    });
    assert.equal(opencodeSkillRelease(env), '0.9.0', value);
  }
});

test('every metadata header the publisher keeps is read', async (t) => {
  const headers = [
    'metadata:',
    '"metadata":',
    "'metadata':",
    'metadata: # release',
    '"metadata": # release',
    "'metadata': # release",
  ];
  for (const header of headers) {
    const { env } = await cacheWith(t, {
      c00: { one: `---\nname: demo-skill\n${header}\n  ${KEY}: "0.9.0"\n---\n` },
    });
    assert.equal(opencodeSkillRelease(env), '0.9.0', header);
  }
});

test('blank and comment lines between the header and the stamp do not hide it', async (t) => {
  const { env } = await cacheWith(t, {
    c00: { one: `---\nname: demo-skill\nmetadata:\n\n  # owner: team\n  ${KEY}: "0.9.0"\n---\n` },
  });
  assert.equal(opencodeSkillRelease(env), '0.9.0');
});

test('a stamp on a deeper line is not a direct metadata child', async (t) => {
  const nested = await cacheWith(t, {
    c00: { one: `---\nname: demo-skill\nmetadata:\n  owner:\n    ${KEY}: "9.0.0"\n---\n` },
  });
  assert.equal(opencodeSkillRelease(nested.env), undefined);

  const blockScalar = await cacheWith(t, {
    c00: {
      one: `---\nname: demo-skill\nmetadata:\n  description: |\n    ${KEY}: "9.0.0"\n  ${KEY}: "1.2.3"\n---\n`,
    },
  });
  assert.equal(opencodeSkillRelease(blockScalar.env), '1.2.3');

  const laterKey = await cacheWith(t, {
    c00: { one: `---\nname: demo-skill\nmetadata:\n  owner: team\ndescription:\n  ${KEY}: "0.9.0"\n---\n` },
  });
  assert.equal(opencodeSkillRelease(laterKey.env), undefined);
});

test('the key outside the frontmatter metadata is ignored', async (t) => {
  const described = await cacheWith(t, {
    c00: {
      one: `---\nname: demo-skill\ndescription: '${KEY}: "0.1.0"'\nmetadata:\n  ${KEY}: "0.9.0"\n---\n`,
    },
  });
  assert.equal(opencodeSkillRelease(described.env), '0.9.0');

  const after = await cacheWith(t, {
    c00: { one: `---\nname: demo-skill\nmetadata:\n  owner: team\n---\n${KEY}: "0.1.0"\n` },
  });
  assert.equal(opencodeSkillRelease(after.env), undefined);
});

test('a nested stamp does not override a direct one', async (t) => {
  const { env } = await cacheWith(t, {
    c00: { one: `---\nname: demo-skill\nmetadata:\n  owner:\n    ${KEY}: "9.0.0"\n  ${KEY}: "1.2.3"\n---\n` },
  });
  assert.equal(opencodeSkillRelease(env), '1.2.3');
});

test('an anchor at a deeper indent keeps the two-space direct stamp', async (t) => {
  const { env } = await cacheWith(t, {
    c00: {
      one: `---\nname: demo-skill\nmetadata:\n    &details\n  owner:\n    ${KEY}: "9.0.0"\n  ${KEY}: "1.2.3"\n---\n`,
    },
  });
  assert.equal(opencodeSkillRelease(env), '1.2.3');
});

test('a two-space anchor keeps the four-space direct stamp', async (t) => {
  const { env } = await cacheWith(t, {
    c00: { one: `---\nname: demo-skill\nmetadata:\n  &details\n    ${KEY}: "0.9.0"\n    owner: team\n---\n` },
  });
  assert.equal(opencodeSkillRelease(env), '0.9.0');
});

test('standalone property lines before the children do not set the indent', async (t) => {
  for (const property of ['&details', '!!map', '&a !!map']) {
    const { env } = await cacheWith(t, {
      c00: { one: `---\nname: demo-skill\nmetadata:\n  ${property}\n  ${KEY}: "0.9.0"\n  owner: team\n---\n` },
    });
    assert.equal(opencodeSkillRelease(env), '0.9.0', property);
  }
});

test('an anchor or tag on the header line still yields the stamp', async (t) => {
  for (const header of ['metadata: &details', 'metadata: !!map', 'metadata: &a !!map']) {
    const { env } = await cacheWith(t, {
      c00: { one: `---\nname: demo-skill\n${header}\n  ${KEY}: "0.9.0"\n---\n` },
    });
    assert.equal(opencodeSkillRelease(env), '0.9.0', header);
  }
});

test('a property-led entry beside a nested decoy keeps the direct stamp', async (t) => {
  const { env } = await cacheWith(t, {
    c00: {
      one: `---\nname: demo-skill\nmetadata:\n  &details owner:\n    ${KEY}: "9.0.0"\n  ${KEY}: "0.9.0"\n---\n`,
    },
  });
  assert.equal(opencodeSkillRelease(env), '0.9.0');
});

test('a property line with a comment still marks the anchor, not an entry', async (t) => {
  const { env } = await cacheWith(t, {
    c00: {
      one: `---\nname: demo-skill\nmetadata:\n    &details' # anchor\n  owner:\n    ${KEY}: "9.0.0"\n  ${KEY}: "0.9.0"\n---\n`,
    },
  });
  assert.equal(opencodeSkillRelease(env), '0.9.0');
});

test('a property-led block scalar metadata value does not yield a release', async (t) => {
  for (const indicator of ['|', '>']) {
    const { env } = await cacheWith(t, {
      c00: { one: `---\nname: demo-skill\nmetadata:\n  &details ${indicator}\n    ${KEY}: "9.0.0"\n---\n` },
    });
    assert.equal(opencodeSkillRelease(env), undefined, indicator);
  }
});

test('an inline block scalar header yields no release of its own', async (t) => {
  for (const indicator of ['|', '>', '|-', '&- |']) {
    const { env } = await cacheWith(t, {
      c00: { one: `---\nname: demo-skill\nmetadata: ${indicator}\n  ${KEY}: "9.9.9"\n---\n` },
    });
    assert.equal(opencodeSkillRelease(env), undefined, indicator);
  }
});

test('an inline block scalar header cannot outrank a stamped sibling', async (t) => {
  const { env } = await cacheWith(t, {
    c00: {
      one: `---\nname: demo-skill\nmetadata: |\n  ${KEY}: "9.9.9"\n---\n`,
      two: stamped('0.9.0'),
    },
  });
  assert.equal(opencodeSkillRelease(env), '0.9.0');
});

test('a staging folder does not outrank the installed skill', async (t) => {
  const { env } = await cacheWith(t, {
    c00: { one: stamped('0.9.0'), 'one.tmp-6f1c2d7e': stamped('1.0.0') },
  });
  assert.equal(opencodeSkillRelease(env), '0.9.0');
});

test('a byte order mark before the metadata key still yields the stamp', async (t) => {
  const { env } = await cacheWith(t, {
    c00: { one: `---\nname: demo-skill\n\uFEFFmetadata:\n  ${KEY}: "0.9.0"\n---\n` },
  });
  assert.equal(opencodeSkillRelease(env), '0.9.0');
});

test('a flow metadata value does not yield a release', async (t) => {
  const { env } = await cacheWith(t, {
    c00: { one: `---\nname: demo-skill\nmetadata:\n  {${KEY}: "9.0.0"}\n---\n` },
  });
  assert.equal(opencodeSkillRelease(env), undefined);
});

test('a lookalike key does not stand in for the metadata key', async (t) => {
  const both = await cacheWith(t, {
    c00: {
      one: `---\nname: demo-skill\nmetadata:legacy:\n  ${KEY}: "9.0.0"\nmetadata:\n  ${KEY}: "0.9.0"\n---\n`,
    },
  });
  assert.equal(opencodeSkillRelease(both.env), '0.9.0');

  const lookalikeOnly = await cacheWith(t, {
    c00: { one: `---\nname: demo-skill\nmetadata:legacy:\n  ${KEY}: "9.0.0"\n---\n` },
  });
  assert.equal(opencodeSkillRelease(lookalikeOnly.env), undefined);
});

test('a column-zero comment inside the block does not hide the stamp', async (t) => {
  const { env } = await cacheWith(t, {
    c00: {
      one: `---\nname: demo-skill\nmetadata:\n# docs\n  &details\n  ${KEY}: "0.9.0"\n  owner: team\n---\n`,
    },
  });
  assert.equal(opencodeSkillRelease(env), '0.9.0');
});

test('a closing delimiter with trailing spaces still ends the frontmatter', async (t) => {
  const { env } = await cacheWith(t, {
    c00: { one: `---\nname: demo-skill\nmetadata:\n  ${KEY}: "0.9.0"\n---  \n# Demo\n` },
  });
  assert.equal(opencodeSkillRelease(env), '0.9.0');
});

test('a non-regular SKILL.md is skipped', async (t) => {
  // A folder in place of the file: unit tests cannot make a FIFO, which the same gate refuses.
  const { dir, env } = await cacheWith(t, { c00: { one: stamped('0.9.0') } });
  mkdirSync(join(dir, 'opencode', 'skills', 'c00', 'two', 'SKILL.md'), { recursive: true });
  assert.equal(opencodeSkillRelease(env), '0.9.0');
});

test('a SKILL.md past 65536 bytes is skipped', async (t) => {
  const { env } = await cacheWith(t, { c00: { one: `${stamped('0.9.0')}${'#'.repeat(65536)}\n` } });
  assert.equal(opencodeSkillRelease(env), undefined);
});

test('a cache root that is a file yields undefined without throwing', async (t) => {
  const cache = await tempDir();
  t.after(cache.cleanup);
  await cache.write(join('opencode', 'skills'), 'not a folder');
  assert.equal(opencodeSkillRelease({ XDG_CACHE_HOME: cache.dir }), undefined);
});
