import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gapMessage, isHeld, namesServer, parseSettings } from './settings.mts';
import { nudgeMs } from './pace.mts';

const FENCE = '```';
const block = (lines: string[], eol = '\n') =>
  ['# Board', '<!-- project-conductor -->', `${FENCE}text`, ...lines, FENCE, 'after'].join(eol);

const EXAMPLE = [
  'conductor: server:abc',
  'maxParallel: 3',
  'model.plan: claudeAgent/claude-opus-5-5#medium',
  'model.review: opencode/openai/gpt-6.2-sol#medium',
  'model.implement: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high',
];

describe('parseSettings', () => {
  test('example block gives defaults, cells as written and no gaps', () => {
    assert.deepEqual(parseSettings(block(EXAMPLE)), {
      settings: {
        conductor: 'server:abc',
        boardThread: null,
        maxParallel: 3,
        reviewRounds: 5,
        reconcileMinutes: 30,
        nudgeMinutes: 30,
        maxAttempts: 2,
        model: {
          plan: 'claudeAgent/claude-opus-5-5#medium',
          review: 'opencode/openai/gpt-6.2-sol#medium',
          implement: 'opencode/ollama-cloud/deepseek-v4.1-flash:1017#high',
          switch: null,
        },
        skill: { planning: null, outline: null, close: null },
      },
      gaps: [],
    });
  });

  test('missing marker', () => {
    const p = parseSettings('no block here');
    assert.deepEqual(p.gaps, ['missing-marker']);
    assert.equal(p.settings.conductor, null);
  });

  test('two markers read no block', () => {
    const text = `${block(EXAMPLE)}\n<!-- project-conductor -->`;
    const p = parseSettings(text);
    assert.deepEqual(p.gaps, ['two-markers']);
    assert.equal(p.settings.conductor, null);
    assert.equal(p.settings.maxParallel, 2);
  });

  test('missing block', () => {
    assert.deepEqual(parseSettings('<!-- project-conductor -->\ntext').gaps, ['missing-block']);
    assert.deepEqual(parseSettings(`<!-- project-conductor -->\n${FENCE}text\nconductor: x`).gaps, ['missing-block']);
  });

  test('unknown key', () => {
    assert.deepEqual(parseSettings(block([...EXAMPLE, 'foo: 1'])).gaps, ['unknown-key:foo']);
  });

  test('repeated key is null and a gap', () => {
    const p = parseSettings(block([...EXAMPLE, 'model.plan: other']));
    assert.deepEqual(p.gaps, ['repeated-key:model.plan']);
    assert.equal(p.settings.model.plan, null);
  });

  test('repeated number is null, never its default', () => {
    const p = parseSettings(block([...EXAMPLE, 'maxParallel: 4']));
    assert.equal(p.settings.maxParallel, null);
    assert.deepEqual(p.gaps, ['repeated-key:maxParallel']);
  });

  test('not a positive integer', () => {
    const p = parseSettings(block(['conductor: server:abc', 'maxParallel: 0']));
    assert.deepEqual(p.gaps, ['not-a-positive-integer:maxParallel=0']);
    assert.equal(p.settings.maxParallel, null);
    assert.deepEqual(parseSettings(block(['conductor: s', 'maxAttempts'])).gaps, [
      'not-a-positive-integer:maxAttempts=',
    ]);
  });

  test('missing conductor', () => {
    assert.deepEqual(parseSettings(block(['maxParallel: 1'])).gaps, ['missing-conductor']);
    assert.deepEqual(parseSettings(block(['conductor:'])).gaps, ['missing-conductor']);
  });

  test('boardThread is one token', () => {
    assert.equal(parseSettings(block([...EXAMPLE, 'boardThread: t-1'])).settings.boardThread, 't-1');
    const p = parseSettings(block([...EXAMPLE, 'boardThread: a b']));
    assert.deepEqual(p.gaps, ['not-a-token:boardThread']);
    assert.equal(p.settings.boardThread, null);
  });

  test('model.switch parses', () => {
    const p = parseSettings(block([...EXAMPLE, 'model.switch: opencode/x#low']));
    assert.equal(p.settings.model.switch, 'opencode/x#low');
    assert.deepEqual(p.gaps, []);
  });

  test('CRLF endings and trailing spaces parse', () => {
    const p = parseSettings(block(['conductor: server:abc   ', 'maxParallel: 3 '], '\r\n'));
    assert.equal(p.settings.conductor, 'server:abc');
    assert.equal(p.settings.maxParallel, 3);
    assert.deepEqual(p.gaps, []);
  });
});

test('nudgeMinutes: default, range and gap', () => {
  const read = (value: string) => parseSettings(block(['conductor: s', `nudgeMinutes: ${value}`]));
  assert.deepEqual([read('1').settings.nudgeMinutes, read('1440').settings.nudgeMinutes], [1, 1440]);
  assert.deepEqual(read('1441').gaps, ['out-of-range:nudgeMinutes=1441 (1 to 1440)']);
  assert.deepEqual(read('0').gaps, ['not-a-positive-integer:nudgeMinutes=0']);
  assert.equal(read('1441').settings.nudgeMinutes, null);
  assert.equal(nudgeMs(read('90').settings), 85 * 60_000);
  assert.ok(gapMessage('unknown-key:x').includes('`nudgeMinutes`'));
});

test('out of range', () => {
  const p = parseSettings(block(['conductor: s', 'reconcileMinutes: 1441']));
  assert.deepEqual(p.gaps, ['out-of-range:reconcileMinutes=1441 (1 to 1440)']);
  assert.equal(p.settings.reconcileMinutes, null);
  assert.equal(parseSettings(block(['conductor: s', 'reconcileMinutes: 1440'])).settings.reconcileMinutes, 1440);
});

describe('the skill lines', () => {
  test('the skills of item runs are read by their Phase', () => {
    const lines = ['skill.Planning: a', 'skill.Outline: b:c', 'skill.Close: d'];
    const p = parseSettings(block([...EXAMPLE, ...lines]));
    assert.deepEqual(p.settings.skill, { planning: 'a', outline: 'b:c', close: 'd' });
    assert.deepEqual(p.gaps, []);
  });

  test('a skill line that names no skill is a gap', () => {
    for (const value of ['', 'My-Skill', 'a b', 'a:b:c', '/a', 'a'.repeat(129)]) {
      const p = parseSettings(block([...EXAMPLE, `skill.Close: ${value}`]));
      assert.deepEqual(p.gaps, ['not-a-skill:skill.Close'], value);
      assert.equal(p.settings.skill.close, null, value);
    }
    const long = 'a'.repeat(128);
    assert.equal(parseSettings(block([...EXAMPLE, `skill.Close: ${long}`])).settings.skill.close, long);
  });

  test('a repeated or unknown skill line is a gap', () => {
    const twice = parseSettings(block([...EXAMPLE, 'skill.Close: a', 'skill.Close: b']));
    assert.deepEqual(twice.gaps, ['repeated-key:skill.Close']);
    assert.equal(twice.settings.skill.close, null);
    assert.deepEqual(parseSettings(block([...EXAMPLE, 'skill.Feature: x'])).gaps, ['unknown-key:skill.Feature']);
  });

  test('the owner is told how to write a skill line', () => {
    assert.equal(
      gapMessage('not-a-skill:skill.Close'),
      'Write `skill.Close` in the board readme block as one skill name, such as `my-skill` or `my-plugin:my-skill`, or remove the line.',
    );
    const unknown = gapMessage('unknown-key:x');
    for (const key of ['skill.Planning', 'skill.Outline', 'skill.Close'])
      assert.ok(unknown.includes(`\`${key}\``), key);
  });
});

test('a key named like an Object prototype member is only an unknown key', () => {
  assert.deepEqual(parseSettings(block([...EXAMPLE, 'toString: 1'])).gaps, ['unknown-key:toString']);
  assert.deepEqual(parseSettings(block([...EXAMPLE, 'constructor: x'])).gaps, ['unknown-key:constructor']);
});

describe('namesServer', () => {
  const settings = (conductor: string | null) => parseSettings(block([`conductor: ${conductor}`])).settings;

  test('true only for server:<environment id>', () => {
    assert.equal(namesServer(settings('server:abc'), 'abc'), true);
    assert.equal(namesServer(settings('abc'), 'abc'), false);
    assert.equal(namesServer(settings('server:other'), 'abc'), false);
    assert.equal(namesServer(settings('t-1'), 'abc'), false);
  });
});

describe('isHeld', () => {
  test('held only for the exact value', () => {
    const held = (lines: string[]) => isHeld(parseSettings(block(lines)).settings);
    assert.equal(held(['conductor: held']), true);
    for (const value of ['Held', 'held # note', 'thread-1', 'server:env-1']) {
      assert.equal(held([`conductor: ${value}`]), false, value);
    }
    assert.equal(held(['maxParallel: 3']), false);
  });
});

describe('gapMessage', () => {
  test('wording of each gap', () => {
    assert.match(gapMessage('missing-marker'), /^Add the line `<!-- project-conductor -->`/);
    assert.match(gapMessage('missing-block'), /^Add a fenced `text` block/);
    assert.match(gapMessage('two-markers'), /more than once: keep one marker/);
    assert.match(gapMessage('unknown-key:foo'), /^Remove or correct the line `foo`.*`boardThread`.*`model\.switch`/);
    assert.equal(
      gapMessage('repeated-key:model.plan'),
      'The board readme block holds `model.plan` more than once: keep one line.',
    );
    assert.equal(
      gapMessage('not-a-positive-integer:maxParallel=0'),
      'Set `maxParallel` in the board readme block to a whole number of 1 or more.',
    );
    assert.equal(
      gapMessage('out-of-range:reconcileMinutes=1441 (1 to 1440)'),
      'Set `reconcileMinutes` in the board readme block to a whole number from 1 to 1440.',
    );
    assert.equal(
      gapMessage('missing-conductor'),
      'Add `conductor: <conductor id>` to the board readme block, or run the onboarding procedure of project-conductor for this board.',
    );
    assert.equal(
      gapMessage('not-a-token:boardThread'),
      'Write `boardThread` in the board readme block as one thread id without spaces.',
    );
  });
});
