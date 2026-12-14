import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { type TestContext, test } from 'node:test';
import type { ExecFile } from './conductor.types.mts';
import { CommandError, commandCaller, decodeGraphql, decodeJson, fail, isNotFound, redact } from './github.mts';

const base = { stdout: '', stderr: '', timedOut: false };

test('redact hides credentials URLs, tokens and Authorization lines', () => {
  for (const text of [
    'clone https://user:secret@github.com/o/r.git failed',
    'token ghp_abc123 bad',
    'gho_x',
    'github_pat_11AB_cd',
    'Authorization: token x',
  ]) {
    const out = redact(text);
    assert.match(out, /\[redacted\]/);
    assert.doesNotMatch(out, /secret|abc123|gho_x|11AB|token x/);
  }
});

test('redact cuts to 300 characters', () => {
  assert.equal(redact('x'.repeat(1000)).length, 300);
});

const never = (() => ({})) as unknown as ExecFile;
// The settle timer fires `SETTLE_MS` (100 ms) after the time limit; the held clock moves only on `tick`.
const flush = () => new Promise((resolve) => setImmediate(resolve));

/** Starts `call` on a held clock and reports whether it has settled after each tick. */
async function settlesAt(t: TestContext, call: Promise<unknown>, before: number): Promise<[boolean, boolean]> {
  let settled = false;
  void call.then(() => {
    settled = true;
  });
  t.mock.timers.tick(before - 1);
  await flush();
  const early = settled;
  t.mock.timers.tick(1);
  await flush();
  return [early, settled];
}

test('a call that never finishes resolves timed out', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const call = commandCaller('gh', 50, never)(['api']);
  assert.deepEqual(await settlesAt(t, call, 150), [false, true]);
  const r = await call;
  assert.equal(r.timedOut, true);
  assert.equal(r.code, null);
});

test('a finished call resolves its output', async () => {
  const exec = ((_f: string, _a: string[], _o: unknown, cb: (e: null, o: string, s: string) => void) => {
    cb(null, 'out', '');
    return {};
  }) as unknown as ExecFile;
  const r = await commandCaller('gh', 50, exec)(['api']);
  assert.equal(r.code, 0);
  assert.equal(r.stdout, 'out');
});

test('every call disables prompts, passes its cwd and takes a per-call time limit over the default', async () => {
  const seen: any[] = [];
  const exec = ((_f: string, _a: string[], o: any, cb: (e: null, out: string, err: string) => void) => {
    seen.push(o);
    cb(null, '', '');
    return {};
  }) as unknown as ExecFile;
  const call = commandCaller('git', 50, exec);
  await call(['status']);
  await call(['status'], { cwd: '/w', timeoutMs: 7 });
  assert.equal(seen[0].env.GH_PROMPT_DISABLED, '1');
  assert.equal(seen[0].env.GIT_TERMINAL_PROMPT, '0');
  assert.equal(seen[0].timeout, 50);
  assert.equal(seen[1].timeout, 7);
  assert.equal(seen[1].cwd, '/w');
});

test('a per-call time limit bounds a call that never finishes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const call = commandCaller('gh', 60_000, never)(['api'], { timeoutMs: 10 });
  assert.deepEqual(await settlesAt(t, call, 110), [false, true]);
  assert.equal((await call).timedOut, true);
});

test('an exec that throws synchronously resolves its message, not timed out', async () => {
  const exec = (() => {
    throw new Error('bad argument');
  }) as unknown as ExecFile;
  const r = await commandCaller('gh', 50, exec)(['api']);
  assert.deepEqual(r, { code: null, stdout: '', stderr: '', timedOut: false, error: 'bad argument' });
});

test('a call with standard input writes it into the child and closes it', async () => {
  const written: string[] = [];
  const exec = ((_f: string, _a: string[], _o: unknown, cb: (e: null, o: string, s: string) => void) => {
    cb(null, '', '');
    return { stdin: { on: () => {}, end: (text: string) => written.push(text) } };
  }) as unknown as ExecFile;
  const r = await commandCaller('t3', 50, exec)(['thread', 'send', 'th-1', '-'], { input: 'hello' });
  assert.equal(r.code, 0);
  assert.deepEqual(written, ['hello']);
});

test('a call without standard input leaves the child stdin alone', async () => {
  let ended = false;
  const exec = ((_f: string, _a: string[], _o: unknown, cb: (e: null, o: string, s: string) => void) => {
    cb(null, '', '');
    return {
      stdin: {
        on: () => {},
        end: () => {
          ended = true;
        },
      },
    };
  }) as unknown as ExecFile;
  await commandCaller('gh', 50, exec)(['api']);
  assert.equal(ended, false);
});

test('a child that refuses its standard input raises no error and still answers', async () => {
  const stdin = new EventEmitter();
  const exec = ((_f: string, _a: string[], _o: unknown, cb: (e: null, o: string, s: string) => void) => {
    const end = () => {
      stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
      setImmediate(() => cb(null, 'out', ''));
    };
    return { stdin: Object.assign(stdin, { end }) };
  }) as unknown as ExecFile;
  const r = await commandCaller('t3', 50, exec)(['thread', 'send', 'th-1', '-'], { input: 'hello' });
  assert.equal(r.code, 0);
  assert.equal(r.stdout, 'out');
});

test('a missing program resolves a spawn error', async () => {
  const exec = ((_f: string, _a: string[], _o: unknown, cb: (e: Error) => void) => {
    cb(Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' }));
    return {};
  }) as unknown as ExecFile;
  const r = await commandCaller('gh', 50, exec)(['api']);
  assert.equal(r.code, null);
  assert.equal(r.error, 'spawn gh ENOENT');
});

test('a nonzero exit resolves its code and stderr', async () => {
  const exec = ((_f: string, _a: string[], _o: unknown, cb: (e: unknown, o: string, s: string) => void) => {
    cb(Object.assign(new Error('x'), { code: 2 }), '', 'bad');
    return {};
  }) as unknown as ExecFile;
  const r = await commandCaller('git', 50, exec)(['status']);
  assert.equal(r.code, 2);
  assert.equal(r.stderr, 'bad');
});

test('fail throws a CommandError with the redacted stderr', () => {
  assert.throws(
    () => fail('gh api', { ...base, code: 2, stderr: 'ghp_x bad' }),
    (e: unknown) => e instanceof CommandError && e.message === 'gh api: exit 2: [redacted] bad',
  );
});

test('fail names a time limit', () => {
  assert.throws(() => fail('gh api', { ...base, code: null, timedOut: true }), /gh api: exit null \(time limit\): /);
});

test('decodeJson parses exit 0 and fails otherwise', () => {
  assert.deepEqual(decodeJson('x', { ...base, code: 0, stdout: '{"a":1}' }), { a: 1 });
  assert.throws(() => decodeJson('x', { ...base, code: 1 }), CommandError);
  assert.throws(() => decodeJson('x', { ...base, code: 0, stdout: 'nope' }), CommandError);
});

test('decodeGraphql throws on errors and on null data, else returns data', () => {
  const out = (stdout: string) => ({ ...base, code: 0, stdout });
  assert.throws(() => decodeGraphql('q', out('{"errors":[{"message":"x"}]}')), CommandError);
  assert.throws(() => decodeGraphql('q', out('{"data":null}')), CommandError);
  assert.deepEqual(decodeGraphql('q', out('{"data":{"a":1}}')), { a: 1 });
});

test('isNotFound is true for exit 1 with HTTP 404', () => {
  assert.equal(isNotFound({ ...base, code: 1, stderr: 'gh: Not Found (HTTP 404)' }), true);
  assert.equal(isNotFound({ ...base, code: 1, stderr: 'boom' }), false);
  assert.equal(isNotFound({ ...base, code: 2, stderr: 'HTTP 404' }), false);
});
