import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';
import { commandChar, resolveCell, resolveHelper, splitCell } from './models.mts';

const FIXTURES = new URL('../../../tests/support/fixtures/conductor/', import.meta.url);
const HOME = '/t3';

function reader(reads: string[] = []) {
  return async (path: string): Promise<string> => {
    reads.push(path);
    const name = /\/caches\/([A-Za-z0-9_-]+)\.json$/.exec(path)?.[1];
    if (name !== 'opencode' && name !== 'claudeAgent') throw new Error('ENOENT');
    return readFile(new URL(`snapshot-${name}.json`, FIXTURES), 'utf8');
  };
}

const resolve = (cell: string | null, role = 'plan', reads: string[] = []) =>
  resolveCell(role, cell, reader(reads), HOME);

describe('splitCell', () => {
  test('splits at the first slash and the last hash', () => {
    assert.deepEqual(splitCell('opencode/ollama-cloud/deepseek-v4.1-flash:1017#high'), {
      kind: 'split',
      instance: 'opencode',
      model: 'ollama-cloud/deepseek-v4.1-flash:1017',
      effort: 'high',
    });
    assert.deepEqual(splitCell('a/b#c#d'), { kind: 'split', instance: 'a', model: 'b#c', effort: 'd' });
  });

  test('null is missing; no slash, no hash after the slash or an empty part is bare', () => {
    assert.deepEqual(splitCell(null), { kind: 'missing' });
    for (const cell of ['Opus-5.5', 'a/#x', 'a/b#', '/b#x', 'a#b/c', 'a/b']) {
      assert.deepEqual(splitCell(cell), { kind: 'bare', cell });
    }
  });
});

describe('commandChar', () => {
  test('is / for claudeAgent, $ for opencode and / otherwise', () => {
    assert.equal(commandChar('claudeAgent'), '/');
    assert.equal(commandChar('opencode'), '$');
    assert.equal(commandChar('codex'), '/');
  });
});

describe('resolveCell', () => {
  test('effort resolved against the snapshot option', async () => {
    const cell = 'opencode/ollama-cloud/deepseek-v4.1-flash:1017#high';
    assert.deepEqual(await resolve(cell), {
      ok: true,
      value: {
        cell,
        effort: 'high',
        c: '$',
        engine: {
          instanceId: 'opencode',
          model: 'ollama-cloud/deepseek-v4.1-flash:1017',
          options: [{ id: 'variant', value: 'high' }],
        },
        configure: {
          instanceId: 'opencode',
          model: 'ollama-cloud/deepseek-v4.1-flash:1017',
          options: { variant: 'high' },
        },
      },
    });
  });

  test('the three cells of the scratch board resolve to their modelSelections', async () => {
    const table: [string, string, string, string][] = [
      ['claudeAgent/claude-opus-5-5#medium', 'claudeAgent', 'claude-opus-5-5', 'effort'],
      ['opencode/openai/gpt-6.2-sol#medium', 'opencode', 'openai/gpt-6.2-sol', 'variant'],
      [
        'opencode/ollama-cloud/deepseek-v4.1-flash:1017#high',
        'opencode',
        'ollama-cloud/deepseek-v4.1-flash:1017',
        'variant',
      ],
    ];
    for (const [cell, instanceId, model, id] of table) {
      const out = await resolve(cell);
      assert.ok(out.ok, cell);
      const value = cell.endsWith('#high') ? 'high' : 'medium';
      assert.deepEqual(out.value.configure, { instanceId, model, options: { [id]: value } });
      assert.deepEqual(out.value.engine.options, [{ id, value }]);
      assert.equal(out.value.c, instanceId === 'opencode' ? '$' : '/');
    }
  });
});

describe('resolveCell effort gaps', () => {
  test('unsupported effort is a gap that lists the offered values', async () => {
    const out = await resolve('opencode/ollama-cloud/deepseek-v4.1-flash:1017#xhigh', 'implement');
    assert.deepEqual(out, {
      ok: false,
      gap:
        'The `model.implement` line of the board readme block, `opencode/ollama-cloud/deepseek-v4.1-flash:1017#xhigh`, ' +
        'asks for the effort `xhigh`; the model offers `low, high, max`: change the effort.',
    });
  });

  test('t3:default never matches an effort', async () => {
    const out = await resolve('opencode/openai/gpt-6.2-sol#t3:default');
    assert.equal(out.ok, false);
    assert.match(
      out.ok ? '' : out.gap,
      /asks for the effort `t3:default`; the model offers `low, medium, high, xhigh, max`/,
    );
  });

  test('a boolean option never supplies an effort', async () => {
    const out = await resolve('claudeAgent/claude-haiku-5-5#ultracode');
    assert.equal(out.ok, false);
    assert.match(out.ok ? '' : out.gap, /asks for the effort `ultracode`/);
  });

  test('missing cell gap names the role', async () => {
    assert.deepEqual(await resolve(null, 'review'), {
      ok: false,
      gap:
        'The `model.review` line of the board readme block is missing: ' +
        'add `model.review: <providerInstanceId>/<model id>#<effort>`.',
    });
  });

  test('bare cells gap with the role and the cell, and read no file', async () => {
    for (const cell of ['Opus-5.5', 'a/#x', 'a/b#']) {
      const reads: string[] = [];
      assert.deepEqual(await resolve(cell, 'plan', reads), {
        ok: false,
        gap:
          `The \`model.plan\` line of the board readme block, \`${cell}\`, is not provider-qualified: ` +
          'write it as `<providerInstanceId>/<model id>#<effort>`.',
      });
      assert.deepEqual(reads, []);
    }
  });
});

describe('resolveCell no-match gaps', () => {
  test('an unknown model is a no-match gap', async () => {
    assert.deepEqual(await resolve('claudeAgent/claude-nope#high', 'implement'), {
      ok: false,
      gap:
        'The `model.implement` line of the board readme block, `claudeAgent/claude-nope#high`, ' +
        'names a model that instance `claudeAgent` does not offer: change it to a model the host lists.',
    });
  });

  test('an instance with a path character is a no-match gap and reads no file', async () => {
    const reads: string[] = [];
    const out = await resolve('../x/m#high', 'plan', reads);
    assert.deepEqual(out, {
      ok: false,
      gap:
        'The `model.plan` line of the board readme block, `../x/m#high`, ' +
        'names a model that instance `..` does not offer: change it to a model the host lists.',
    });
    assert.deepEqual(reads, []);
  });

  test('an unreadable snapshot is a no-match gap that names the file', async () => {
    const out = await resolveCell('plan', 'codex/gpt#high', reader(), HOME);
    assert.equal(out.ok, false);
    assert.match(out.ok ? '' : out.gap, /instance `codex` does not offer/);
    assert.match(out.ok ? '' : out.gap, /\(the snapshot \/t3\/caches\/codex\.json could not be read\)/);
  });

  test('a snapshot that is not JSON or has no models is a no-match gap', async () => {
    for (const text of ['not json', '{}', '{"models":{}}', 'null']) {
      const out = await resolveCell('plan', 'opencode/a#high', async () => text, HOME);
      assert.equal(out.ok, false, text);
      assert.match(out.ok ? '' : out.gap, /\/t3\/caches\/opencode\.json/);
    }
  });

  test('a model id that prefixes another slug matches only exactly', async () => {
    const exact = await resolve('opencode/openai/gpt-6.2-sol#high');
    assert.ok(exact.ok);
    assert.equal(exact.value.engine.model, 'openai/gpt-6.2-sol');
    const fast = await resolve('opencode/openai/gpt-6.2-sol-fast#high');
    assert.ok(fast.ok);
    assert.equal(fast.value.engine.model, 'openai/gpt-6.2-sol-fast');
    const partial = await resolve('opencode/openai/gpt-6.2#high');
    assert.equal(partial.ok, false);
    const longer = await resolve('opencode/openai/gpt-6.2-sol-fast-x#high');
    assert.equal(longer.ok, false);
  });

  test('two select options holding the effort are unsupported', async () => {
    const snap = JSON.stringify({
      models: [
        {
          slug: 'm',
          capabilities: {
            optionDescriptors: [
              { type: 'select', id: 'a', options: [{ id: 'high' }] },
              { type: 'select', id: 'b', options: [{ id: 'high' }, { id: 'low' }] },
            ],
          },
        },
      ],
    });
    const out = await resolveCell('plan', 'x/m#high', async () => snap, HOME);
    assert.equal(out.ok, false);
    assert.match(out.ok ? '' : out.gap, /asks for the effort `high`/);
  });
});

describe('resolveHelper', () => {
  const SWITCH = 'claudeAgent/claude-haiku-5-5#low';
  const IMPLEMENT = 'claudeAgent/claude-opus-5-5#high';
  const helper = async (cells: { switch: string | null; implement: string | null }) => {
    const { model, note } = await resolveHelper(
      { readFile: reader(), t3Home: HOME },
      { model: { plan: null, review: null, ...cells } },
    );
    return { cell: model?.cell ?? null, note };
  };

  test('model.switch is the helper model when it resolves', async () => {
    assert.deepEqual(await helper({ switch: SWITCH, implement: IMPLEMENT }), { cell: SWITCH, note: null });
    assert.deepEqual(await helper({ switch: SWITCH, implement: null }), { cell: SWITCH, note: null });
  });

  test('No switch model: the implement model helps and there is no note', async () => {
    assert.deepEqual(await helper({ switch: null, implement: IMPLEMENT }), { cell: IMPLEMENT, note: null });
  });

  test('Switch model does not resolve: the implement model helps and a note names the line', async () => {
    const { cell, note } = await helper({ switch: 'claudeAgent/nope#low', implement: IMPLEMENT });
    assert.equal(cell, IMPLEMENT);
    assert.match(note ?? '', /`model\.switch`.*claudeAgent\/nope#low.*helper turns run on `model\.implement`/);
  });

  test('with neither there is no helper model, and the note claims no stand-in', async () => {
    assert.deepEqual(await helper({ switch: null, implement: null }), { cell: null, note: null });
    const { cell, note } = await helper({ switch: 'claudeAgent/nope#low', implement: 'claudeAgent/nope#high' });
    assert.equal(cell, null);
    assert.doesNotMatch(note ?? 'model.implement', /model\.implement/);
  });
});
