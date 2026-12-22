// rule-engine cli.mjs (design D7 pointers, D8 install/update/check), spawned against temp repos:
// the copied tool and its lock, the empty config section, the rules folder and the AGENTS.md block.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ASSETS, importAsset } from '../../../../tests/support/assets.mts';
import { HANG_GUARD_MS, runNode } from '../../../../tests/support/process.mts';
import { tempRepo } from '../../../../tests/support/temp.mts';
import { slowClockEnv } from '../../../../tests/support/test-clock.mts';

const HR_CLI = join(ASSETS.ruleEngine, 'cli.mjs');
const RT_CLI = join(ASSETS.hookRuntime, 'cli.mjs');
const HR_TOOL = '.agents/harness/rule-engine';
const LOCK = '.agents/harness/lock.json';
const HR_VERSION: string = JSON.parse(readFileSync(join(ASSETS.ruleEngine, 'tool.json'), 'utf8')).version;
const CONFIG = '.agents/harness.json';
const RULES = '.agents/hooked-rules';
const FIX = 'run: node .agents/harness/rule-engine/cli.mjs pointers';

const cleanups: any = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

async function repo(opts: any = {}) {
  const r = await tempRepo(opts);
  cleanups.push(r.cleanup);
  return r;
}

const hr = (r: any, ...args: any[]) => runNode(HR_CLI, [...args, '--repo', r.dir], { cwd: r.dir });
const installedHr = (r: any, ...args: any[]) => runNode(join(r.dir, HR_TOOL, 'cli.mjs'), args, { cwd: r.dir });
const json = (r: any, rel: any) => JSON.parse(readFileSync(join(r.dir, rel), 'utf8'));
const read = (r: any, rel: any) => readFileSync(join(r.dir, rel), 'utf8');
const write = (r: any, rel: any, text: any) => {
  mkdirSync(dirname(join(r.dir, rel)), { recursive: true });
  writeFileSync(join(r.dir, rel), text);
};

// A valid rule file: `---` frontmatter with a pointer and a skill, then a body.
const rule = (pointer: any, frontmatter = 'skills: ["s"]', body = 'Body.\n') =>
  `---\npointer: "${pointer}"\n${frontmatter}\n---\n${body}`;

async function withRuntime(files: any = {}) {
  const r = await repo({ files });
  const out = await runNode(RT_CLI, ['install', '--repo', r.dir], { cwd: r.dir });
  assert.equal(out.code, 0, out.stderr);
  return r;
}

// The plug-ins that offer the two stops, installed beside the engine.
async function installPlugins(r: any): Promise<void> {
  for (const tool of [ASSETS.conductorGuards, ASSETS.superspecGuards]) {
    const out = await runNode(join(tool, 'cli.mjs'), ['install', '--repo', r.dir], { cwd: r.dir });
    assert.equal(out.code, 0, out.stderr);
  }
}

const setLockVersion = (r: any, tool: any, version: any) => {
  const lock = json(r, LOCK);
  lock.tools[tool].version = version;
  write(r, LOCK, `${JSON.stringify(lock, null, 2)}\n`);
};

test('install: fresh install copies the tool, records the lock, adds the section and rules folder, and leaves host configs byte-identical', async () => {
  const r = await withRuntime();
  const claude = '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"foreign-hook"}]}]}}\n';
  const opencode = '{"plugins":["./foreign-plugin"]}\n';
  write(r, '.claude/settings.json', claude);
  write(r, 'opencode.json', opencode);

  const out = await hr(r, 'install');
  assert.equal(out.code, 0, out.stderr);

  assert.ok(existsSync(join(r.dir, HR_TOOL, 'cli.mjs')));
  assert.ok(existsSync(join(r.dir, HR_TOOL, 'handler.mjs')));
  const entry = json(r, LOCK).tools['rule-engine'];
  assert.equal(entry.version, HR_VERSION);
  assert.ok(entry.files['cli.mjs']);
  assert.ok(entry.files['lib/pointers.mjs']);
  assert.deepEqual(json(r, CONFIG)['rule-engine'], {});
  assert.ok(existsSync(join(r.dir, RULES)));
  assert.equal(read(r, '.claude/settings.json'), claude);
  assert.equal(read(r, 'opencode.json'), opencode);
});

test('install: a repeated install exits 0 and changes nothing', async () => {
  const r = await withRuntime();
  assert.equal((await hr(r, 'install')).code, 0);
  const before = {
    lock: read(r, LOCK),
    config: read(r, CONFIG),
    cli: read(r, `${HR_TOOL}/cli.mjs`),
    handler: read(r, `${HR_TOOL}/handler.mjs`),
  };

  const again = await hr(r, 'install');
  assert.equal(again.code, 0, again.stderr);
  assert.match(again.stdout, /is up to date/);
  assert.equal(read(r, LOCK), before.lock);
  assert.equal(read(r, CONFIG), before.config);
  assert.equal(read(r, `${HR_TOOL}/cli.mjs`), before.cli);
  assert.equal(read(r, `${HR_TOOL}/handler.mjs`), before.handler);
});

const NO_RUNTIME =
  'hook-runtime is not installed in this repo (no entry in .agents/harness/lock.json); install hook-runtime first, with the harness-setup skill.';

test('install without the hook runtime is refused', async () => {
  const r = await repo();
  const out = await hr(r, 'install');
  assert.equal(out.code, 1);
  assert.ok(out.stderr.includes(NO_RUNTIME), out.stderr);
  assert.equal(existsSync(join(r.dir, HR_TOOL)), false);
  assert.equal(existsSync(join(r.dir, CONFIG)), false);
});

test('install: a lock with hook-runtime 0.2.2 refuses and changes nothing; check also fails', async () => {
  const r = await withRuntime();
  setLockVersion(r, 'hook-runtime', '0.2.2');
  const lockText = read(r, LOCK);

  const out = await hr(r, 'install');
  assert.equal(out.code, 1);
  assert.match(
    out.stderr,
    /rule-engine needs hook-runtime 0\.8\.0 or newer; update it first, with the harness-setup skill\./,
  );
  assert.equal(read(r, LOCK), lockText);
  assert.equal(existsSync(join(r.dir, HR_TOOL)), false);
  assert.equal(json(r, CONFIG)['rule-engine'], undefined);

  const check = await hr(r, 'check');
  assert.equal(check.code, 1);
  assert.match(check.stderr, /0\.8\.0 or newer/);
});

test('install: a lock with hook-runtime 0.7.0, the release before launch results, refuses and installs nothing', async () => {
  const r = await withRuntime();
  setLockVersion(r, 'hook-runtime', '0.7.0');
  const lockText = read(r, LOCK);

  const out = await hr(r, 'install');
  assert.equal(out.code, 1);
  assert.match(
    out.stderr,
    /rule-engine needs hook-runtime 0\.8\.0 or newer; update it first, with the harness-setup skill\./,
  );
  assert.equal(read(r, LOCK), lockText);
  assert.equal(existsSync(join(r.dir, HR_TOOL)), false);
});

test('install: versions compare numerically on major.minor.patch (0.10.0 is newer than 0.8.0)', async () => {
  const r = await withRuntime();
  setLockVersion(r, 'hook-runtime', '0.10.0');
  const out = await hr(r, 'install');
  assert.equal(out.code, 0, out.stderr);
  assert.equal(json(r, LOCK).tools['rule-engine'].version, HR_VERSION);
});

test('install and update: a 0.0.9 lock entry makes install refuse with "use update" and update installs the current version', async () => {
  const r = await withRuntime();
  assert.equal((await hr(r, 'install')).code, 0);
  setLockVersion(r, 'rule-engine', '0.0.9');

  const refused = await hr(r, 'install');
  assert.equal(refused.code, 1);
  assert.ok(
    refused.stderr.includes(`rule-engine 0.0.9 is installed; use update to install ${HR_VERSION}.`),
    refused.stderr,
  );
  assert.equal(json(r, LOCK).tools['rule-engine'].version, '0.0.9');

  const updated = await hr(r, 'update');
  assert.equal(updated.code, 0, updated.stderr);
  assert.equal(json(r, LOCK).tools['rule-engine'].version, HR_VERSION);
});

test('check and update: an edited copied file fails check with its path, and update refuses', async () => {
  const r = await withRuntime();
  assert.equal((await hr(r, 'install')).code, 0);
  appendFileSync(join(r.dir, HR_TOOL, 'handler.mjs'), '// edited\n');

  const check = await installedHr(r, 'check');
  assert.equal(check.code, 1);
  assert.match(check.stderr, /handler\.mjs differs from the lock/);

  const updated = await hr(r, 'update');
  assert.equal(updated.code, 1);
  assert.match(updated.stderr, /handler\.mjs differs from the lock/);
  assert.match(updated.stderr, /git checkout --/);
  assert.match(read(r, `${HR_TOOL}/handler.mjs`), /\/\/ edited/);
});

test('pointers and pointers --check without AGENTS.md exit 1 with "cannot be read"', async () => {
  const r = await repo();
  for (const args of [['pointers'], ['pointers', '--check']]) {
    const out = await hr(r, ...args);
    assert.equal(out.code, 1, args.join(' '));
    assert.match(out.stderr, /AGENTS\.md cannot be read/);
  }
});

test('install, update and check: a key in the config section is refused and named', async () => {
  for (const mode of ['install', 'update']) {
    const r = await withRuntime();
    const config = json(r, CONFIG);
    config['rule-engine'] = { x: 1 };
    write(r, CONFIG, `${JSON.stringify(config, null, 2)}\n`);

    const out = await hr(r, mode);
    assert.equal(out.code, 1, mode);
    assert.match(out.stderr, /unknown key "x" in "rule-engine"/);
    assert.equal(json(r, LOCK).tools['rule-engine'], undefined);
    assert.equal(existsSync(join(r.dir, HR_TOOL)), false);
  }

  const r = await withRuntime();
  const config = json(r, CONFIG);
  config['rule-engine'] = { x: 1 };
  write(r, CONFIG, `${JSON.stringify(config, null, 2)}\n`);
  const check = await hr(r, 'check');
  assert.equal(check.code, 1);
  assert.match(check.stderr, /unknown key "x" in "rule-engine"/);
});

test('check: an unknown stop predicate in the config section fails naming it and the known one', async () => {
  const r = await withRuntime();
  assert.equal((await hr(r, 'install')).code, 0);
  await installPlugins(r);
  const config = json(r, CONFIG);
  config['rule-engine'] = { stops: ['nope'] };
  write(r, CONFIG, `${JSON.stringify(config, null, 2)}\n`);

  const check = await installedHr(r, 'check');
  assert.equal(check.code, 1);
  assert.match(check.stderr, /\.agents\/harness\.json: .*nope/);
  assert.match(check.stderr, /superspec-finalize-pending/);
});

test('install and update: the stops switch is accepted and update keeps the section byte-for-byte', async () => {
  const r = await withRuntime();
  const section = '{\n  "rule-engine": {"stops": ["superspec-finalize-pending"]}\n}\n';
  write(r, CONFIG, section);

  const installed = await hr(r, 'install');
  assert.equal(installed.code, 0, installed.stderr);
  assert.equal(read(r, CONFIG), section);

  const updated = await hr(r, 'update');
  assert.equal(updated.code, 0, updated.stderr);
  assert.equal(read(r, CONFIG), section);
});

test('check: a rule with stops fails while the config switches no predicate on', async () => {
  const r = await withRuntime();
  assert.equal((await hr(r, 'install')).code, 0);
  write(r, `${RULES}/stop.md`, rule('p', 'stops: ["superspec-finalize-pending"]'));

  const check = await installedHr(r, 'check');
  assert.equal(check.code, 1);
  assert.match(check.stderr, /\.agents\/hooked-rules\/stop\.md/);
  assert.ok(check.stderr.includes('"rule-engine": {"stops": ["superspec-finalize-pending"]}'), check.stderr);
});

test('check: a rule with stops passes once the config switches the predicate on', async () => {
  const r = await withRuntime();
  assert.equal((await hr(r, 'install')).code, 0);
  await installPlugins(r);
  const config = json(r, CONFIG);
  config['rule-engine'] = { stops: ['superspec-finalize-pending'] };
  write(r, CONFIG, `${JSON.stringify(config, null, 2)}\n`);
  write(r, `${RULES}/stop.md`, rule('p', 'stops: ["superspec-finalize-pending"]'));

  const check = await installedHr(r, 'check');
  assert.equal(check.code, 0, check.stderr);
});

test('check: every invalid stops value in the config section fails', async () => {
  const r = await withRuntime();
  assert.equal((await hr(r, 'install')).code, 0);
  const base = json(r, CONFIG);
  const cases: [string, unknown, RegExp][] = [
    ['a string instead of a list', 'superspec-finalize-pending', /must be an array of strings/],
    ['a non-string entry', [1], /must hold only strings/],
    [
      'a duplicate predicate',
      ['superspec-finalize-pending', 'superspec-finalize-pending'],
      /duplicate stop predicate "superspec-finalize-pending"/,
    ],
  ];
  for (const [label, stops, expected] of cases) {
    write(r, CONFIG, `${JSON.stringify({ ...base, 'rule-engine': { stops } }, null, 2)}\n`);
    const check = await installedHr(r, 'check');
    assert.equal(check.code, 1, label);
    assert.match(check.stderr, /\.agents\/harness\.json: /, label);
    assert.match(check.stderr, expected, label);
  }
});

test('pointers: a stops rule loads when the config section switches it on', async () => {
  const r = await repo({ files: { 'AGENTS.md': 'keep\n' } });
  write(r, CONFIG, `${JSON.stringify({ 'rule-engine': { stops: ['superspec-finalize-pending'] } }, null, 2)}\n`);
  write(r, `${RULES}/stop.md`, rule('stop', 'stops: ["superspec-finalize-pending"]'));

  const out = await hr(r, 'pointers');
  assert.equal(out.code, 0, out.stderr);
  assert.match(read(r, 'AGENTS.md'), /- stop \u2014 \.agents\/hooked-rules\/stop\.md/);
  const check = await hr(r, 'pointers', '--check');
  assert.equal(check.code, 0, check.stderr);
});

test('check: an invalid rule file fails naming the file', async () => {
  const r = await withRuntime();
  assert.equal((await hr(r, 'install')).code, 0);
  write(r, `${RULES}/bad.md`, rule('p', 'when: "x"'));

  const check = await installedHr(r, 'check');
  assert.equal(check.code, 1);
  assert.match(check.stderr, /\.agents\/hooked-rules\/bad\.md/);
  assert.match(check.stderr, /when/);
});

test('install and check: a regular file at the rules path is refused, while an absent folder is no error', async () => {
  const r = await withRuntime();
  write(r, RULES, 'not a directory\n');
  const lock = read(r, LOCK);
  const config = read(r, CONFIG);

  const refused = await hr(r, 'install');
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /\.agents\/hooked-rules is not a directory/);
  assert.equal(existsSync(join(r.dir, HR_TOOL)), false, 'nothing is copied before the refusal');
  assert.equal(read(r, LOCK), lock, 'the lock is unchanged');
  assert.equal(read(r, CONFIG), config, 'the config is unchanged');

  const absent = await withRuntime();
  assert.equal((await hr(absent, 'install')).code, 0);
  rmSync(join(absent.dir, RULES), { recursive: true, force: true });
  const ok = await installedHr(absent, 'check');
  assert.equal(ok.code, 0, ok.stderr);

  const file = await withRuntime();
  assert.equal((await hr(file, 'install')).code, 0);
  rmSync(join(file.dir, RULES), { recursive: true, force: true });
  write(file, RULES, 'not a directory\n');
  const check = await installedHr(file, 'check');
  assert.equal(check.code, 1);
  assert.match(check.stderr, /\.agents\/hooked-rules: is not a directory/);
});

test('pointers appends the heading and block in name order; check passes; a pointer change fails with the fix line', async () => {
  const r = await repo({
    files: {
      'AGENTS.md': 'Intro\n',
      '.agents/hooked-rules/b.md': rule('second'),
      '.agents/hooked-rules/a.md': rule('first'),
    },
  });

  const out = await hr(r, 'pointers');
  assert.equal(out.code, 0, out.stderr);
  const expected =
    'Intro\n\n' +
    '## Hook-delivered rules\n' +
    '<!-- hooked-rules:begin -->\n' +
    '- first \u2014 .agents/hooked-rules/a.md\n' +
    '- second \u2014 .agents/hooked-rules/b.md\n' +
    '<!-- hooked-rules:end -->\n';
  assert.equal(read(r, 'AGENTS.md'), expected);

  const ok = await hr(r, 'pointers', '--check');
  assert.equal(ok.code, 0, ok.stderr);

  write(r, '.agents/hooked-rules/b.md', rule('changed'));
  const stale = await hr(r, 'pointers', '--check');
  assert.equal(stale.code, 1);
  assert.match(stale.stderr, /stale/);
  assert.ok(stale.stderr.includes(FIX), stale.stderr);
  assert.equal(read(r, 'AGENTS.md'), expected);
});

test('pointers: duplicate markers fail and leave AGENTS.md unchanged; check fails too', async () => {
  const markers =
    '<!-- hooked-rules:begin -->\n' +
    '<!-- hooked-rules:end -->\n\n' +
    '<!-- hooked-rules:begin -->\n' +
    '<!-- hooked-rules:end -->\n';
  const r = await repo({ files: { 'AGENTS.md': markers } });

  for (const args of [['pointers'], ['pointers', '--check']]) {
    const out = await hr(r, ...args);
    assert.equal(out.code, 1, args.join(' '));
    assert.match(out.stderr, /exactly one hooked-rules begin line followed by one end line/);
    assert.equal(read(r, 'AGENTS.md'), markers);
  }
});

test('pointers: an invalid rule file exits 1 and names the file in write and check mode', async () => {
  const r = await repo({
    files: {
      'AGENTS.md': 'keep\n',
      '.agents/hooked-rules/bad.md': rule('p', 'when: "x"'),
    },
  });

  const out = await hr(r, 'pointers');
  assert.equal(out.code, 1);
  assert.match(out.stderr, /\.agents\/hooked-rules\/bad\.md/);
  assert.match(out.stderr, /when/);
  assert.equal(read(r, 'AGENTS.md'), 'keep\n');

  const check = await hr(r, 'pointers', '--check');
  assert.equal(check.code, 1);
  assert.match(check.stderr, /\.agents\/hooked-rules\/bad\.md/);
  assert.match(check.stderr, /when/);
  assert.ok(check.stderr.includes(FIX), check.stderr);
  assert.equal(read(r, 'AGENTS.md'), 'keep\n');
});

test('install and check: a malformed hook-runtime version is refused instead of compared partially', async () => {
  for (const version of ['0.2junk.0', '0.3.invalid', '0.2']) {
    const r = await withRuntime();
    setLockVersion(r, 'hook-runtime', version);

    const out = await hr(r, 'install');
    assert.equal(out.code, 1, version);
    assert.match(
      out.stderr,
      /rule-engine needs hook-runtime 0\.8\.0 or newer; update it first, with the harness-setup skill\./,
    );
    assert.equal(json(r, LOCK).tools['rule-engine'], undefined, version);

    const check = await hr(r, 'check');
    assert.equal(check.code, 1, version);
    assert.match(check.stderr, /0\.8\.0 or newer/, version);
  }
});

test('install, update and check: a non-string hook-runtime version is refused', async () => {
  const r = await withRuntime();
  const lock = json(r, LOCK);
  lock.tools['hook-runtime'].version = ['0.2.0'];
  write(r, LOCK, `${JSON.stringify(lock, null, 2)}\n`);

  for (const mode of ['install', 'update']) {
    const out = await hr(r, mode);
    assert.equal(out.code, 1, mode);
    assert.match(
      out.stderr,
      /rule-engine needs hook-runtime 0\.8\.0 or newer; update it first, with the harness-setup skill\./,
    );
    assert.equal(json(r, LOCK).tools['rule-engine'], undefined, mode);
  }

  const check = await hr(r, 'check');
  assert.equal(check.code, 1);
  assert.match(check.stderr, /0\.8\.0 or newer/);
});

test('pointers: an undecodable AGENTS.md reports "cannot be read" and is left byte-identical', async () => {
  const r = await repo({ files: { '.agents/hooked-rules/a.md': rule('new') } });
  const valid = Buffer.from(
    'Intro\r\n\r\n' +
      '## Hook-delivered rules\r\n' +
      '<!-- hooked-rules:begin -->\r\n' +
      '- old \u2014 .agents/hooked-rules/a.md\r\n' +
      '<!-- hooked-rules:end -->\r\n\r\n' +
      'After\r\n',
    'utf8',
  );
  // 0xff is never valid UTF-8 and sits outside the block; a rewrite must not replace it.
  const bytes = Buffer.concat([valid, Buffer.from([0xff]), Buffer.from('tail\r\n')]);
  writeFileSync(join(r.dir, 'AGENTS.md'), bytes);

  for (const args of [['pointers'], ['pointers', '--check']]) {
    const out = await hr(r, ...args);
    assert.equal(out.code, 1, args.join(' '));
    assert.match(out.stderr, /AGENTS\.md cannot be read/);
    if (args.includes('--check')) assert.ok(out.stderr.includes(FIX), out.stderr);
    assert.ok(readFileSync(join(r.dir, 'AGENTS.md')).equals(bytes), 'the file is unchanged');
  }
});

test('check and pointers reject a rule file name containing a line break', async () => {
  const name = 'bad\nname.md';
  const r = await repo({
    files: {
      'AGENTS.md': 'keep\n',
      [`${RULES}/${name}`]: rule('p'),
    },
  });

  const check = await hr(r, 'check');
  assert.equal(check.code, 1);
  assert.match(check.stderr, /line break/);
  assert.match(check.stderr, /\.agents\/hooked-rules\/bad/);

  for (const args of [['pointers'], ['pointers', '--check']]) {
    const out = await hr(r, ...args);
    assert.equal(out.code, 1, args.join(' '));
    assert.match(out.stderr, /line break/);
    assert.match(out.stderr, /\.agents\/hooked-rules\/bad/);
    if (args.includes('--check')) assert.ok(out.stderr.includes(FIX), out.stderr);
    assert.equal(read(r, 'AGENTS.md'), 'keep\n');
  }
});

test('pointers: a missing heading fails check naming the heading, and pointers writes it right before the marker', async () => {
  const r = await repo({
    files: {
      'AGENTS.md':
        'before\n' +
        '<!-- hooked-rules:begin -->\n' +
        '- old \u2014 .agents/hooked-rules/a.md\n' +
        '<!-- hooked-rules:end -->\n',
      '.agents/hooked-rules/a.md': rule('new'),
    },
  });

  const check = await hr(r, 'pointers', '--check');
  assert.equal(check.code, 1);
  assert.match(check.stderr, /## Hook-delivered rules/);

  const out = await hr(r, 'pointers');
  assert.equal(out.code, 0, out.stderr);
  assert.equal(
    read(r, 'AGENTS.md'),
    'before\n' +
      '## Hook-delivered rules\n' +
      '<!-- hooked-rules:begin -->\n' +
      '- new \u2014 .agents/hooked-rules/a.md\n' +
      '<!-- hooked-rules:end -->\n',
  );
});

test('pointers: a heading without markers keeps a single heading and puts the block under it', async () => {
  const r = await repo({
    files: {
      'AGENTS.md': 'Intro\n\n## Hook-delivered rules\n\nSome text after.\n',
      '.agents/hooked-rules/a.md': rule('first'),
    },
  });

  const out = await hr(r, 'pointers');
  assert.equal(out.code, 0, out.stderr);
  const text = read(r, 'AGENTS.md');
  assert.equal(text.match(/^## Hook-delivered rules$/gm)?.length, 1, 'one heading');
  assert.ok(
    text.includes(
      '## Hook-delivered rules\n' +
        '<!-- hooked-rules:begin -->\n' +
        '- first \u2014 .agents/hooked-rules/a.md\n' +
        '<!-- hooked-rules:end -->\n\n' +
        'Some text after.\n',
    ),
    text,
  );
  const ok = await hr(r, 'pointers', '--check');
  assert.equal(ok.code, 0, ok.stderr);
});

test('pointers: a heading separated by a blank line fails check and pointers removes the blank line', async () => {
  const r = await repo({
    files: {
      'AGENTS.md':
        'before\n' +
        '## Hook-delivered rules\n' +
        '\n' +
        '<!-- hooked-rules:begin -->\n' +
        '<!-- hooked-rules:end -->\n',
    },
  });

  const check = await hr(r, 'pointers', '--check');
  assert.equal(check.code, 1);
  assert.match(check.stderr, /## Hook-delivered rules/);

  const out = await hr(r, 'pointers');
  assert.equal(out.code, 0, out.stderr);
  const expected =
    'before\n' + '## Hook-delivered rules\n' + '<!-- hooked-rules:begin -->\n' + '<!-- hooked-rules:end -->\n';
  assert.equal(read(r, 'AGENTS.md'), expected);

  const ok = await hr(r, 'pointers', '--check');
  assert.equal(ok.code, 0, ok.stderr);
});

test('pointers: a current block right under its heading is left byte-identical', async () => {
  const text =
    'Intro\n\n' +
    '## Hook-delivered rules\n' +
    '<!-- hooked-rules:begin -->\n' +
    '- p \u2014 .agents/hooked-rules/a.md\n' +
    '<!-- hooked-rules:end -->\n\n' +
    'After\n';
  const r = await repo({ files: { 'AGENTS.md': text, '.agents/hooked-rules/a.md': rule('p') } });

  const out = await hr(r, 'pointers');
  assert.equal(out.code, 0, out.stderr);
  assert.equal(read(r, 'AGENTS.md'), text);
  const check = await hr(r, 'pointers', '--check');
  assert.equal(check.code, 0, check.stderr);
});

test('pointers: a stale block under a correctly placed heading keeps the prefix bytes and its line ending', async () => {
  const begin = '<!-- hooked-rules:begin -->';
  const text =
    '# Rules\r\n\r\n' +
    '## Hook-delivered rules\n' +
    `${begin}\r\n` +
    '- old \u2014 .agents/hooked-rules/old.md\r\n' +
    '<!-- hooked-rules:end -->\r\n';
  const r = await repo({ files: { 'AGENTS.md': text, '.agents/hooked-rules/a.md': rule('new') } });

  const out = await hr(r, 'pointers');
  assert.equal(out.code, 0, out.stderr);
  const updated = read(r, 'AGENTS.md');
  const prefix = text.slice(0, text.indexOf(begin) + begin.length + 2);
  assert.ok(updated.startsWith(prefix), 'the heading and begin marker keep their bytes');
  assert.ok(updated.includes('## Hook-delivered rules\n<!-- hooked-rules:begin -->'));
  assert.match(updated, /\n- new \u2014 \.agents\/hooked-rules\/a\.md\r\n/);
  assert.ok(updated.endsWith('<!-- hooked-rules:end -->\r\n'));

  const check = await hr(r, 'pointers', '--check');
  assert.equal(check.code, 0, check.stderr);
});

test('pointers: a CRLF AGENTS.md keeps CRLF and leaves the bytes outside the block unchanged', async () => {
  const text =
    'Intro\r\n\r\n' +
    '## Hook-delivered rules\r\n' +
    '<!-- hooked-rules:begin -->\r\n' +
    '- old \u2014 .agents/hooked-rules/a.md\r\n' +
    '<!-- hooked-rules:end -->\r\n\r\n' +
    'After\r\n';
  const r = await repo({ files: { 'AGENTS.md': text, '.agents/hooked-rules/a.md': rule('new') } });

  const out = await hr(r, 'pointers');
  assert.equal(out.code, 0, out.stderr);
  const updated = read(r, 'AGENTS.md');
  assert.equal(
    updated,
    'Intro\r\n\r\n' +
      '## Hook-delivered rules\r\n' +
      '<!-- hooked-rules:begin -->\r\n' +
      '- new \u2014 .agents/hooked-rules/a.md\r\n' +
      '<!-- hooked-rules:end -->\r\n\r\n' +
      'After\r\n',
  );
  assert.ok(!/(?<!\r)\n/.test(updated), 'no bare LF is written');
  assert.ok(updated.startsWith('Intro\r\n\r\n'));
  assert.ok(updated.endsWith('\r\n\r\nAfter\r\n'));

  const check = await hr(r, 'pointers', '--check');
  assert.equal(check.code, 0, check.stderr);
});

// head-review: a bare origin at <tmp>/a/b.git, a clone with a feature commit, and a fake `gh` on PATH.
const USAGE = 'usage: node cli.mjs install|update|check|pointers [--check]|head-review [--pr X] [--ci] [--repo DIR]';
const IDENTITY = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};
const grun = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...IDENTITY },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

function reviewFixture(file: string, isDraft: boolean) {
  const root = mkdtempSync(join(tmpdir(), 'cli-head-review-'));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, 'a', 'b.git');
  const clone = join(root, 'clone');
  const bin = join(root, 'bin');
  for (const d of [origin, clone, bin]) mkdirSync(d, { recursive: true });
  grun(origin, 'init', '-q', '--bare', '-b', 'main');
  grun(clone, 'init', '-q', '-b', 'main');
  grun(clone, 'remote', 'add', 'origin', origin);
  writeFileSync(join(clone, 'README.md'), '# t\n');
  grun(clone, 'add', '.');
  grun(clone, 'commit', '-q', '-m', 'base');
  grun(clone, 'push', '-q', 'origin', 'main');
  grun(clone, 'checkout', '-q', '-b', 'feature');
  mkdirSync(dirname(join(clone, file)), { recursive: true });
  writeFileSync(join(clone, file), 'x\n');
  grun(clone, 'add', '.');
  grun(clone, 'commit', '-q', '-m', 'feature');
  const head = grun(clone, 'rev-parse', 'HEAD');
  grun(clone, 'push', '-q', 'origin', 'HEAD:refs/pull/5/head');
  const bodyText = `<!-- superspec:orientation -->\nHead review: 1 rounds, reviewer x, clean, head ${head}\n<!-- superspec:orientation -->\n`;
  const pr = {
    number: 5,
    url: 'https://github.com/a/b/pull/5',
    body: bodyText,
    headRefOid: head,
    baseRefName: 'main',
    isDraft,
  };
  writeFileSync(join(bin, 'pr-5.json'), JSON.stringify(pr));
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\ncat "$(dirname "$0")/pr-$3.json"\n');
  chmodSync(join(bin, 'gh'), 0o755);
  return {
    clone,
    bin,
    run: (...args: string[]) =>
      runNode(HR_CLI, [...args, '--repo', clone], {
        cwd: clone,
        // The slow clock: a loaded machine must not reach the command's 500 ms ref cleanup.
        env: { PATH: `${bin}:${process.env.PATH}`, ...IDENTITY, ...slowClockEnv() },
      }),
  };
}

test('head-review passes a covered head', async () => {
  const f = reviewFixture('openspec/changes/x/proposal.md', false);
  const out = await f.run('head-review', '--pr', '5');
  assert.equal(out.code, 0, out.stderr);
  assert.equal(out.stdout, '');
});

test('head-review prints the notice of a PR that is not a Superspec PR', async () => {
  const f = reviewFixture('other.txt', false);
  const out = await f.run('head-review', '--pr', '5');
  assert.equal(out.code, 0, out.stderr);
  assert.ok(out.stdout.includes('not a Superspec PR'), out.stdout);
});

test('head-review --ci lets a draft PR pass with a notice', async () => {
  const f = reviewFixture('openspec/changes/x/proposal.md', true);
  const out = await f.run('head-review', '--pr', '5', '--ci');
  assert.equal(out.code, 0, out.stderr);
  assert.ok(out.stdout.includes('draft PR; checked again when marked ready'), out.stdout);
});

test('head-review failure goes to stderr with exit 1', async () => {
  const f = reviewFixture('openspec/changes/x/proposal.md', false);
  const out = await f.run('head-review', '--pr', '6');
  assert.equal(out.code, 1);
  assert.ok(out.stderr.startsWith('head-review: '), out.stderr);
  assert.equal(out.stdout, '');
});

test('arguments that do not fit the command exit 1 with the usage text', async () => {
  const f = reviewFixture('openspec/changes/x/proposal.md', false);
  for (const args of [
    ['install', '--pr', '5'],
    ['head-review', '--pr'],
    ['head-review', '--pr', '--ci'],
    ['head-review', '--check'],
  ]) {
    const out = await f.run(...args);
    assert.equal(out.code, 1, args.join(' '));
    assert.ok(out.stderr.includes(USAGE), out.stderr);
  }
});

// execRunner: the CLI's process runner, loaded from the built copy.
const { execRunner } = await importAsset<typeof import('../../src/rule-engine/lib/exec-runner.mts')>(
  join(ASSETS.ruleEngine, 'lib', 'exec-runner.mjs'),
);

test('execRunner reports a missing program, a timeout and truncated output', async () => {
  const run = execRunner(tmpdir());
  const missing = await run(['no-such-program-xyz'], HANG_GUARD_MS);
  assert.equal(missing.error, 'spawn no-such-program-xyz ENOENT');
  const slow = await run([process.execPath, '-e', 'setTimeout(()=>{},5000)'], 200);
  assert.equal(slow.timedOut, true);
  const big = await run([process.execPath, '-e', 'process.stdout.write("x".repeat(2097152))'], HANG_GUARD_MS);
  assert.equal(big.truncated, true);
  const ok = await run(
    [process.execPath, '-e', 'process.stdout.write(process.env.GIT_TERMINAL_PROMPT + process.env.GH_PROMPT_DISABLED)'],
    HANG_GUARD_MS,
  );
  assert.deepEqual([ok.code, ok.stdout, ok.truncated], [0, '01', false]);
});
