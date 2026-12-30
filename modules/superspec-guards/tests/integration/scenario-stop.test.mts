// The scenario reminder through the installed hooks, as Claude Code calls them: the real runtime, engine
// and git (spec "Notice after an edit", "Block at a turn end").
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { runNode } from '../../../../tests/support/process.mts';
import { tempRepo } from '../../../../tests/support/temp.mts';
import { slowClockEnv } from '../../../../tests/support/test-clock.mts';

const cleanups: (() => Promise<unknown>)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

const SPEC =
  '# cart Specification\n\n## Requirements\n\n### Requirement: Clearing\nThe cart SHALL clear.\n\n#### Scenario: Cart is cleared\n- **WHEN** cleared\n- **THEN** empty\n';
const TEST = (body: string) => `test('Cart is cleared', () => {\n  ${body}\n});\n`;
const SETTINGS = { 'rule-engine': { rules: ['superspec-scenario'], stops: ['superspec-scenario-unchanged'] } };

async function setup() {
  const r = await tempRepo({ files: { 'openspec/specs/cart/spec.md': SPEC, 'cart.test.js': TEST('a()') } });
  cleanups.push(r.cleanup);
  const root = realpathSync(r.dir);
  for (const asset of [ASSETS.hookRuntime, ASSETS.ruleEngine, ASSETS.superspecGuards]) {
    const out = await runNode(join(asset, 'cli.mjs'), ['install', '--repo', root], { cwd: root });
    assert.equal(out.code, 0, out.stderr);
  }
  await r.write('.agents/harness.json', JSON.stringify(SETTINGS));
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'harness');
  const hook = async (event: string, extra: Record<string, unknown> = {}) => {
    const input = {
      session_id: 's1',
      transcript_path: '',
      cwd: root,
      permission_mode: 'default',
      hook_event_name: event,
      ...extra,
    };
    const out = await runNode(join(root, '.agents/harness/hook-runtime/claude.mjs'), [], {
      cwd: root,
      input: JSON.stringify(input),
      env: { CLAUDE_PROJECT_DIR: root, ...slowClockEnv() },
    });
    assert.equal(out.code, 0, out.stderr);
    return out.stdout === '' ? {} : JSON.parse(out.stdout);
  };
  return { r, root, hook };
}

test('an edited test is noticed, blocks one turn end, and a second stop passes', async () => {
  const { r, root, hook } = await setup();
  assert.deepEqual(await hook('UserPromptSubmit', { prompt: 'go' }), {});
  await r.write('cart.test.js', TEST('b()'));
  const edit = await hook('PostToolUse', {
    tool_name: 'Edit',
    tool_use_id: 'e1',
    tool_input: { file_path: join(root, 'cart.test.js'), old_string: 'a()', new_string: 'b()' },
    tool_response: { filePath: join(root, 'cart.test.js') },
  });
  assert.match(edit.hookSpecificOutput.additionalContext, /Cart is cleared/);
  const blocked = await hook('Stop', { stop_hook_active: false });
  assert.equal(blocked.decision, 'block');
  assert.match(blocked.reason, /`cart` "Cart is cleared", tested in cart\.test\.js/);
  assert.match(blocked.reason, /names an OpenSpec scenario/);
  assert.deepEqual(await hook('Stop', { stop_hook_active: true }), {});
});

test('a test written by a shell command blocks too, and a synced scenario does not', async () => {
  const { r, hook } = await setup();
  await hook('UserPromptSubmit', { prompt: 'go' });
  await r.write('cart.test.js', TEST('b()'));
  await r.write('openspec/specs/cart/spec.md', SPEC.replace('empty', 'gone'));
  assert.deepEqual(await hook('Stop', { stop_hook_active: false }), {});
  await r.write('openspec/specs/cart/spec.md', SPEC);
  assert.equal((await hook('Stop', { stop_hook_active: false })).decision, 'block');
});
