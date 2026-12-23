// verify-gate cli.mjs (design D6 install/update/check, spec "Manual run"), spawned against temp
// repos, plus a real node:test failure counted across turn ends.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { runNode } from '../../../../tests/support/process.mts';
import { tempRepo } from '../../../../tests/support/temp.mts';
import {
  fire,
  installBoth,
  markAgentEdited,
  proofCtx,
  turnEnd,
  verifyRepo,
} from '../../../../tests/support/verify.mts';
import { tieredRepo } from '../../../../tests/support/tiered.mts';
import { stretchChildTimeouts } from '../../../../tests/support/test-clock.mts';

// This file runs shipped code itself: load must not cut off the gate's 2 s git calls.
stretchChildTimeouts();

const { createVerifyHandler } = await import(pathToFileURL(join(ASSETS.verifyGate, 'handler.mjs')).href);
const HR_CLI = join(ASSETS.hookRuntime, 'cli.mjs');
const VG_CLI = join(ASSETS.verifyGate, 'cli.mjs');
const cleanups: any[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

const vg = (r: any, ...args: any[]) => runNode(VG_CLI, [...args, '--repo', r.dir], { cwd: r.dir });
const installedVg = (r: any, ...args: any[]) =>
  runNode(join(r.dir, '.agents/harness/verify-gate/cli.mjs'), args, { cwd: r.dir });
const json = (r: any, rel: any) => JSON.parse(readFileSync(join(r.dir, rel), 'utf8'));

async function repo(opts: any = {}) {
  const r = await tempRepo(opts);
  cleanups.push(r.cleanup);
  return r;
}

async function withRuntime(files: any = {}) {
  const r = await repo({ files });
  const out = await runNode(HR_CLI, ['install', '--repo', r.dir], { cwd: r.dir });
  assert.equal(out.code, 0, out.stderr);
  return r;
}

const setSection = (r: any, section: any) => {
  const cfg = json(r, '.agents/harness.json');
  cfg['verify-gate'] = section;
  writeFileSync(join(r.dir, '.agents/harness.json'), `${JSON.stringify(cfg, null, 2)}\n`);
};

test('install refuses without hook-runtime', async () => {
  const r = await repo();
  const out = await vg(r, 'install');
  assert.equal(out.code, 1);
  assert.ok(
    out.stderr.includes(
      'hook-runtime is not installed in this repo (no entry in .agents/harness/lock.json); install hook-runtime first, with the harness-setup skill.',
    ),
    out.stderr,
  );
  assert.equal(existsSync(join(r.dir, '.agents')), false);
});

test('install adds the command stub and check fails with "set verify-gate.command"', async () => {
  const r = await withRuntime();
  const out = await vg(r, 'install');
  assert.equal(out.code, 0, out.stderr);
  assert.deepEqual(json(r, '.agents/harness.json')['verify-gate'], { command: [] });
  assert.ok(json(r, '.agents/harness/lock.json').tools['verify-gate'].files['handler.mjs']);
  const check = await installedVg(r, 'check');
  assert.equal(check.code, 1);
  assert.match(check.stderr, /set verify-gate\.command/);
});

test('check passes once the command is set', async () => {
  const r = await withRuntime();
  assert.equal((await vg(r, 'install')).code, 0);
  setSection(r, { command: ['node', '-e', '0'] });
  const check = await installedVg(r, 'check');
  assert.equal(check.code, 0, check.stderr);
  assert.match(check.stdout, /verify-gate: ok/);
});

test('check accepts editFiles', async () => {
  const r = await withRuntime();
  assert.equal((await vg(r, 'install')).code, 0);
  setSection(r, { command: ['node', '-e', '0'], editFiles: ['**/*.ts', 'src/**'] });
  const check = await installedVg(r, 'check');
  assert.equal(check.code, 0, check.stderr);
});

test('maxBlocks 5 is rejected by check; other bad values too', async () => {
  const r = await withRuntime();
  assert.equal((await vg(r, 'install')).code, 0);
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ command: ['x'], maxBlocks: 5 }, /maxBlocks.*1.*3/],
    [{ command: ['x'], maxBlocks: 0 }, /maxBlocks.*1.*3/],
    [{ command: ['x'], timeoutSeconds: -1 }, /timeoutSeconds/],
    [{ command: ['x'], taskFiles: 'a' }, /taskFiles/],
    [{ command: 'npm test' }, /set verify-gate\.command/],
    [{ command: ['x'], editFiles: '**/*.ts' }, /verify-gate\.editFiles/],
    [{ command: ['x'], editFiles: [] }, /verify-gate\.editFiles/],
    [{ command: ['x'], editFiles: [''] }, /verify-gate\.editFiles/],
    [{ command: ['x'], testFiles: 'x' }, /verify-gate\.testFiles/],
    [{ command: ['x'], testFiles: [''] }, /verify-gate\.testFiles/],
  ];
  for (const [section, re] of cases) {
    setSection(r, section);
    const check = await installedVg(r, 'check');
    assert.equal(check.code, 1, JSON.stringify(section));
    assert.match(check.stderr, re);
  }
});

test('check fails when hook-runtime is missing from the lock', async () => {
  const r = await withRuntime();
  assert.equal((await vg(r, 'install')).code, 0);
  setSection(r, { command: ['node', '-e', '0'] });
  const lock = json(r, '.agents/harness/lock.json');
  delete lock.tools['hook-runtime'];
  writeFileSync(join(r.dir, '.agents/harness/lock.json'), JSON.stringify(lock));
  const check = await installedVg(r, 'check');
  assert.equal(check.code, 1);
  assert.match(check.stderr, /hook-runtime/);
});

for (const mode of ['install', 'update']) {
  test(`${mode}: an edited copy refused`, async () => {
    const r = await withRuntime();
    assert.equal((await vg(r, 'install')).code, 0);
    appendFileSync(join(r.dir, '.agents/harness/verify-gate/handler.mjs'), '// edited\n');
    const out = await vg(r, mode);
    assert.equal(out.code, 1);
    assert.match(out.stderr, /handler\.mjs differs from the lock/);
    assert.match(out.stderr, /git checkout --/);
  });

  test(`${mode}: an unknown own key rejected`, async () => {
    const r = await withRuntime();
    setSection(r, { command: ['x'], bogus: 1 });
    const out = await vg(r, mode);
    assert.equal(out.code, 1);
    assert.match(out.stderr, /unknown key "bogus"/);
    assert.equal(json(r, '.agents/harness/lock.json').tools['verify-gate'], undefined, 'nothing written');
  });

  test(`${mode}: a foreign top-level key ignored`, async () => {
    const r = await withRuntime();
    const cfg = json(r, '.agents/harness.json');
    cfg['other-tool'] = { anything: true };
    writeFileSync(join(r.dir, '.agents/harness.json'), JSON.stringify(cfg));
    const out = await vg(r, mode);
    assert.equal(out.code, 0, out.stderr);
    assert.deepEqual(json(r, '.agents/harness.json')['other-tool'], { anything: true });
  });
}

test('run exits 0 on a pass and 1 on a failure', async () => {
  const r = await verifyRepo({ files: { 'src/a.js': 'a\n' } });
  cleanups.push(r.cleanup);
  const ok = await vg(r, 'run');
  assert.equal(ok.code, 0, ok.stderr + ok.stdout);
  assert.match(ok.stdout, /verify: passed/);
  const h = createVerifyHandler();
  assert.equal(await h.proofs['verify-pass'](proofCtx(r)), null, 'verify-pass holds afterwards');
  const again = await vg(r, 'run');
  assert.equal(again.code, 0);
  assert.match(again.stdout, /no change since the last full pass/);
  assert.equal(r.log().length, 1);
  r.fail('E7 broken\n');
  await r.write('src/a.js', 'b\n');
  const bad = await vg(r, 'run');
  assert.equal(bad.code, 1);
  assert.match(bad.stdout + bad.stderr, /E7 broken/);
});

test('cli run unsets an inherited VERIFY_PHASES_FILE', async () => {
  const r = await verifyRepo({ files: { 'src/a.js': 'a\n' } });
  cleanups.push(r.cleanup);
  const out = await runNode(VG_CLI, ['run', '--repo', r.dir], {
    cwd: r.dir,
    env: { VERIFY_PHASES_FILE: '/tmp/agent-harness-inherited-phases.jsonl' },
  });
  assert.equal(out.code, 0, out.stderr + out.stdout);
  assert.equal(r.log()[0].phasesFile, '<unset>');
});

test('run prints no output of a passing run', async () => {
  const r = await verifyRepo({ files: { 'src/a.js': 'a\n' } });
  cleanups.push(r.cleanup);
  r.setOut('progress\n');
  const ok = await vg(r, 'run');
  assert.equal(ok.code, 0, ok.stderr + ok.stdout);
  assert.match(ok.stdout, /^verify: passed in \d+ ms\.\n?$/);
});

test('two real processes at once: the second waits for the lock, then takes the shortcut or runs', async () => {
  const r = await verifyRepo({ files: { 'src/a.js': 'a\n' } });
  cleanups.push(r.cleanup);
  r.setSleep(1);
  const [a, b] = await Promise.all([vg(r, 'run'), vg(r, 'run')]);
  assert.equal(a.code, 0, a.stderr);
  assert.equal(b.code, 0, b.stderr);
  const outs = [a.stdout, b.stdout].join('\n');
  assert.match(outs, /verify: passed/);
  assert.ok(r.log().length >= 1 && r.log().length <= 2);
  assert.doesNotThrow(() => JSON.parse(readFileSync(join(r.toolDir, 'pass.json'), 'utf8')));
});

test('four consecutive turn ends with a real, consistently failing node:test file (changing duration_ms) count as one failure, so the fourth gets the notice', async () => {
  const r = await verifyRepo({ files: { 'src/a.js': 'a\n' } });
  cleanups.push(r.cleanup);
  markAgentEdited(r);
  const testFile = join(r.gitDir, 'fail.test.mjs');
  writeFileSync(
    testFile,
    "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n" +
      "test('always fails', async () => { await new Promise((r) => setTimeout(r, Math.random() * 30)); assert.equal(1 + 1, 3); });\n",
  );
  // The outer node --test exports NODE_TEST_CONTEXT, which would make the inner run report to it.
  await r.setConfig({ command: ['env', '-u', 'NODE_TEST_CONTEXT', process.execPath, '--test', testFile] });
  const h = createVerifyHandler();
  const texts = [];
  for (let i = 1; i <= 4; i++) {
    await r.write('src/a.js', `edit ${i}\n`);
    const { result } = await fire(h, r, turnEnd());
    texts.push(result.block ?? result.context);
    if (i < 4) assert.match(result.block ?? '', new RegExp(`attempt ${i} of 3`), result.context);
  }
  assert.match(texts[0], /duration_ms/);
  assert.match(texts[3], /^verify: still failing after 3 blocks; continuing\./);
});

// ---- the tiered form ----------------------------------------------------------------------------

async function tiered() {
  const r = await tieredRepo();
  cleanups.push(r.cleanup);
  return r;
}
const FAST = 'verify: turn-end passed';

test('tiered: run and run turn-end start the fast commands, task-end adds the rest and reuses them', async () => {
  const r = await tiered();
  await r.write('src/a.js', 'b\n');
  const plain = await vg(r, 'run');
  assert.equal(plain.code, 0, plain.stderr + plain.stdout);
  assert.match(plain.stdout, /lint: passed in \d+ ms\nunit: passed in \d+ ms\nverify: turn-end passed in \d+ ms\./);
  const first = r.ran();
  assert.deepEqual(
    first.map((e) => e.id),
    ['lint', 'unit'],
  );
  assert.deepEqual(first[0], {
    id: 'lint',
    trigger: 'turn-end',
    pending: ['src/a.js'],
    changed: ['src/a.js'],
    file: '<unset>',
    phasesFile: '<unset>',
  });
  const again = await vg(r, 'run', 'turn-end');
  assert.equal(again.code, 0);
  assert.match(again.stdout, /verify: no change since the last turn-end pass\./);
  assert.deepEqual(r.ids(), []);
  const slow = await vg(r, 'run', 'task-end');
  assert.equal(slow.code, 0, slow.stderr + slow.stdout);
  assert.match(slow.stdout, /lint: no change since its last pass/);
  assert.deepEqual(r.ids(), ['build', 'integration']);
  await r.write('src/b.js', 'b\n');
  await vg(r, 'run');
  assert.deepEqual(
    r.ran().map((e) => [e.id, e.pending, e.changed]),
    [
      ['lint', ['src/b.js'], ['src/a.js', 'src/b.js']],
      ['unit', ['src/b.js'], ['src/a.js', 'src/b.js']],
    ],
  );
});

test('tiered: a failure exits 1, reports every command in order and is the only one retried', async () => {
  const r = await tiered();
  r.on('build', 'echo "E9 broken build"; exit 3');
  const out = await vg(r, 'run', 'task-end');
  assert.equal(out.code, 1);
  assert.match(
    out.stdout,
    /lint: passed .*\nunit: passed .*\nbuild: failed \(exit code 3\) .*\nintegration: not run \(waits for build\)\n/,
  );
  assert.match(out.stdout, /E9 broken build/);
  assert.match(out.stdout, /verify: task-end failed\./);
  assert.deepEqual(r.ids(), ['build', 'lint', 'unit']);
  r.on('build', '');
  assert.equal((await vg(r, 'run', 'task-end')).code, 0);
  assert.deepEqual(r.ids(), ['build', 'integration']);
});

test('tiered: an incomplete run still shows the output of what failed', async () => {
  const r = await tiered();
  r.on('lint', 'echo "E9 broken lint"; exit 1');
  r.on('unit', `echo late > "${join(r.dir, 'late.js')}"`);
  const out = await vg(r, 'run');
  assert.equal(out.code, 1);
  assert.match(out.stdout, /lint: failed \(exit code 1\) .*\nunit: passed .*\n\nlint output:\nE9 broken lint/);
  assert.match(out.stderr, /changed during verification; nothing was recorded/);
});

test('tiered: a dirty task-end passes with a warning, and a clean rerun starts nothing', async () => {
  const r = await tiered();
  await r.write('src/new.js', 'n\n');
  const dirty = await vg(r, 'run', 'task-end');
  assert.equal(dirty.code, 0, dirty.stderr);
  const warning =
    'PR proof requires a clean checkout. Commit and rerun node .agents/harness/verify-gate/cli.mjs run task-end.';
  assert.ok(dirty.stdout.includes(warning), dirty.stdout);
  r.ran();
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'work');
  const clean = await vg(r, 'run', 'task-end');
  assert.equal(clean.code, 0);
  assert.ok(!clean.stdout.includes(warning));
  assert.deepEqual(r.ids(), []);
});

test('tiered: an unknown level or argument fails before any command starts', async () => {
  const r = await tiered();
  for (const args of [
    ['run', 'pre-push'],
    ['run', 'turn-end', 'task-end'],
    ['check', 'turn-end'],
  ]) {
    const out = await vg(r, ...args);
    assert.equal(out.code, 1, args.join(' '));
    assert.match(out.stderr, /unknown argument/);
  }
  assert.deepEqual(r.ids(), []);
});

test('tiered: an invalid graph is diagnosed by run and check alike', async () => {
  const r = await tiered();
  await installBothTiered(r);
  r.section.gates['turn-end'].commands[0].dependsOn = ['build'];
  await r.setSection(r.section);
  for (const command of ['run', 'check']) {
    const out = await installedVg(r, command);
    assert.equal(out.code, 1);
    assert.match(
      out.stderr,
      /\.agents\/harness\.json: turn-end command "lint" cannot depend on task-end command "build"/,
    );
  }
  assert.deepEqual(r.ids(), []);
});

async function installBothTiered(r: any) {
  await installBoth(r);
  await r.setSection(r.section);
}

test('tiered: the installed copy checks and runs both levels', async () => {
  const r = await tiered();
  await installBothTiered(r);
  const check = await installedVg(r, 'check');
  assert.equal(check.code, 0, check.stderr);
  assert.match((await installedVg(r, 'run')).stdout, new RegExp(FAST));
  assert.equal((await installedVg(r, 'run', 'task-end')).code, 0);
  assert.deepEqual(r.ids(), ['build', 'integration', 'lint', 'unit']);
  assert.equal((await vg(r, 'update')).code, 0, 'update accepts the tiered section');
});

test('the single-command form rejects both levels and never seeds the tiered records', async () => {
  const r = await tiered();
  const legacy = { command: ['sh', r.script], base: 'main' };
  await r.setSection(legacy);
  assert.equal((await vg(r, 'run')).code, 0);
  for (const level of ['turn-end', 'task-end']) {
    const out = await vg(r, 'run', level);
    assert.equal(out.code, 1);
    assert.match(out.stderr, new RegExp(`"${level}" needs the tiered form`));
  }
  assert.equal(r.log().length, 1);
  await r.setSection(r.section);
  assert.equal((await vg(r, 'run')).code, 0);
  assert.deepEqual(r.ids(), ['lint', 'unit']);
});

// ---- what the setup reference documents ---------------------------------------------------------

const SETUP = join(
  import.meta.dirname,
  '../../../../modules/onboarding/skills/harness-setup/references/verify-gate.md',
);
const documentedWrapper = () => {
  const [, text] = /^```sh\n(#!\/bin\/sh\n[\s\S]*?)^```$/m.exec(readFileSync(SETUP, 'utf8')) ?? [];
  assert.ok(text, 'the setup reference has no wrapper');
  return text;
};
const runIn = (cwd: string, file: string, ...args: string[]) => {
  const res = spawnSync(file, args, { cwd, encoding: 'utf8', env: { ...process.env, CDPATH: '/tmp' } });
  return { code: res.status, text: res.stdout + res.stderr };
};

test('the documented wrapper forwards the level and the exit status from any folder', async () => {
  const r = await tiered();
  await installBothTiered(r);
  writeFileSync(join(r.dir, 'verify'), documentedWrapper());
  chmodSync(join(r.dir, 'verify'), 0o755);
  mkdirSync(join(r.dir, 'src/deep'), { recursive: true });
  const at = (...args: string[]) => runIn(join(r.dir, 'src/deep'), '../../verify', ...args);
  const fast = at();
  assert.equal(fast.code, 0, fast.text);
  assert.match(fast.text, /turn-end passed/);
  assert.match(at('task-end').text, /task-end passed/);
  assert.equal(at('nope').code, 1);
  r.on('lint', 'exit 7');
  await r.write('src/a.js', 'b\n');
  assert.equal(at('turn-end').code, 1);
});

test('a related-test command selects a shared test again for each new input and never an unrelated one', async () => {
  const r = await tiered();
  const tests = join(r.gitDir, 'tests.log');
  r.on(
    'unit',
    `while IFS= read -r f; do case "$f" in
      src/a.js) echo a.test; echo shared.test;; src/b.js) echo shared.test;; *) echo unrelated.test;;
    esac; done < "$VERIFY_PENDING_FILES" | sort -u > "${tests}"`,
  );
  const selected = async () => {
    assert.equal((await vg(r, 'run')).code, 0);
    return readFileSync(tests, 'utf8').split('\n').filter(Boolean);
  };
  await r.write('src/a.js', 'b\n');
  assert.deepEqual(await selected(), ['a.test', 'shared.test']);
  await r.write('src/b.js', 'b\n');
  assert.deepEqual(await selected(), ['shared.test']);
});

// ---- accept and flagged manual runs -------------------------------------------------------------

const { flaggedText } = await import(pathToFileURL(join(ASSETS.verifyGate, 'lib', 'guard.mjs')).href);
const cli = (r: any, ...args: string[]) => runNode(VG_CLI, [...args, '--repo', r.dir], { cwd: r.dir });
const GUARDED = { 'src/a.js': 'a\n', 'a.test.js': '1\n' };

async function manual(tiered: boolean, level: 'turn-end' | 'task-end') {
  const r = tiered ? await tieredRepo(GUARDED) : await verifyRepo({ files: GUARDED });
  cleanups.push(r.cleanup);
  if (!tiered) r.git('checkout', '-q', '-b', 'work');
  const id = level === 'task-end' ? 'integration' : 'unit';
  const set = (broken: boolean) => {
    if ('on' in r) (r as any).on(id, broken ? 'exit 1' : '');
    else if (broken) r.fail();
    else r.pass();
  };
  const run = () => cli(r, 'run', ...(tiered ? [level] : []));
  const what = tiered ? level : `sh ${r.script}`;
  const proof = () =>
    createVerifyHandler().proofs[level === 'task-end' ? 'verify-task-end-pass' : 'verify-pass'](proofCtx(r));
  const guardFile = () => readFileSync(join(r.toolDir, 'guard.json'), 'utf8');
  return { r, set, run, what, proof, guardFile };
}

for (const [name, tiered, level] of [
  ['single-command', false, 'turn-end'],
  ['tiered turn-end', true, 'turn-end'],
  ['tiered task-end', true, 'task-end'],
] as const) {
  test(`${name}: a flagged manual run exits 1 until the change is accepted`, async () => {
    const f = await manual(tiered, level);
    f.set(true);
    assert.equal((await f.run()).code, 1);
    f.set(false);
    await f.r.write('a.test.js', '2\n');
    f.r.git('commit', '-q', '-am', 'rewrite');
    const flagged = await f.run();
    assert.equal(flagged.code, 1);
    const said = `${flagged.stdout}${flagged.stderr}`;
    assert.ok(said.includes(flaggedText(f.what, { labels: ['a.test.js'], values: {}, key: '' })), said);
    assert.doesNotMatch(said, /^verify: (\S+ )?passed in/m);
    if (tiered) assert.match(said, /^lint: passed in/m);

    const saved = f.guardFile();
    for (const args of [[], ['--reason', ''], ['--reason', '  ']]) {
      const refused = await cli(f.r, 'accept', ...args);
      assert.equal(refused.code, 1, JSON.stringify(args));
      assert.match(refused.stderr, /--reason/);
    }
    assert.equal(f.guardFile(), saved);

    const accepted = await cli(f.r, 'accept', '--reason', 'the old value was wrong');
    assert.equal(accepted.code, 0, accepted.stderr);
    assert.match(accepted.stdout, /a\.test\.js. Reason: the old value was wrong/);
    assert.match(accepted.stdout, /node \.agents\/harness\/verify-gate\/cli\.mjs run/);
    const nothing = await cli(f.r, 'accept', '--reason', 'x');
    assert.equal(nothing.code, 1);
    assert.match(nothing.stderr, /verify: nothing to accept\./);

    await f.r.write('a.test.js', '3\n');
    f.r.git('commit', '-q', '-am', 'again');
    assert.equal((await f.run()).code, 1, 'a later change is flagged again');
    assert.equal((await cli(f.r, 'accept', '--reason', 'x')).code, 0);
    const passed = await f.run();
    assert.equal(passed.code, 0, passed.stderr);
    assert.equal(await f.proof(), null);
    assert.equal((await cli(f.r, 'accept', '--reason', 'x')).code, 1, 'no baseline is left');
  });
}

test('a failed tiered run lists the flagged items after its failures', async () => {
  const f = await manual(true, 'task-end');
  f.set(true);
  assert.equal((await f.run()).code, 1);
  await f.r.write('a.test.js', '2\n');
  const failed = await f.run();
  assert.equal(failed.code, 1);
  assert.match(
    failed.stdout,
    /integration: failed[\s\S]*verify: nothing was recorded, because what it is judged by changed after verification failed: a\.test\.js\.\nverify: task-end failed\./,
  );
});

test('run takes no --reason', async () => {
  const r = await verifyRepo();
  cleanups.push(r.cleanup);
  const out = await cli(r, 'run', '--reason', 'x');
  assert.equal(out.code, 1);
  assert.match(out.stderr, /unknown argument --reason/);
});
