// The hooked-rule grammar (design D3): a line-by-line port of veles's scripts/agent_rules.py.
// A rule file is `---` frontmatter with a double-quoted `pointer` and flow or block lists of
// double-quoted strings, then a body.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeRepo } from '../../../../../tests/support/temp.mts';

import {
  parseRule,
  loadRules,
  ruleText,
  RuleError,
  RULES_DIR,
  BODY_LIMIT,
  RULE_FILE_LIMIT,
  SHIPPED_DIR,
  shippedNames,
  ruleOptions,
} from './rules.mts';

const rule = (frontmatter: any, body = 'Rule body.\n') => `---\n${frontmatter}\n---\n${body}`;

const errorOf = (text: any, options: any = {}) => {
  try {
    parseRule('a.md', text, options);
  } catch (err) {
    assert.ok(err instanceof RuleError, `expected a RuleError, got ${err}`);
    return err.message;
  }
  assert.fail('expected the rule to be rejected');
};

const errorFor = (frontmatter: any, body: any = 'Rule body.\n', options: any = {}) =>
  errorOf(rule(frontmatter, body), options);

test("the exported limits and folder are veles's", () => {
  assert.equal(RULES_DIR, '.agents/hooked-rules');
  assert.equal(BODY_LIMIT, 4096);
  assert.equal(RULE_FILE_LIMIT, 65536);
});

test('a rule with only a pointer and no entries is an error', () => {
  assert.match(errorFor('pointer: "read me"'), /at least one entry/);
});

test('pointer is required and must be a non-empty double-quoted string', () => {
  assert.match(errorFor('skills: ["a"]'), /pointer.*required/);
  assert.match(errorFor('pointer: ""\nskills: ["a"]'), /pointer.*empty/);
  assert.match(errorFor('pointer: "  "\nskills: ["a"]'), /pointer.*empty/);
});

test('Pattern.source is the written pattern, not RegExp.source', () => {
  const parsed = parseRule('a.md', rule('pointer: "p"\ncommands: ["a/b"]'));
  assert.equal(parsed.commands.length, 1);
  assert.equal(parsed.commands[0].source, 'a/b');
  assert.notEqual(parsed.commands[0].regex.source, parsed.commands[0].source, 'RegExp.source escapes /');
  assert.ok(parsed.commands[0].regex.test('a/b'));
  assert.equal(parsed.commands[0].regex.flags, 'u');
});

test('flow and block lists give equal skills', () => {
  const flow = parseRule('flow.md', rule('pointer: "p"\nskills: ["a", "b"]'));
  const block = parseRule('block.md', rule('pointer: "p"\nskills:\n  - "a"\n  - "b"'));
  assert.deepEqual(flow.skills, ['a', 'b']);
  assert.deepEqual(block.skills, flow.skills);
});

test('BOM and CRLF parse, the body has LF, and loadRules hashes the raw file bytes', async () => {
  const text = '\uFEFF---\r\npointer: "p"\r\nskills: ["a"]\r\n---\r\nThe body.\r\nTwo lines.\r\n';
  const r = await fakeRepo();
  try {
    await mkdir(join(r.dir, RULES_DIR), { recursive: true });
    await writeFile(join(r.dir, RULES_DIR, 'bom.md'), text);
    const { rules, errors } = loadRules(r.dir);
    assert.deepEqual(errors, []);
    assert.equal(rules.length, 1);
    const [parsed] = rules;
    assert.deepEqual(parsed.skills, ['a']);
    assert.equal(parsed.body, 'The body.\nTwo lines.\n');
    assert.equal(parsed.sha256, createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex'));
    assert.equal(parsed.name, 'bom.md');
  } finally {
    await r.cleanup();
  }
});

test('lone CR line endings parse too', () => {
  const parsed = parseRule('cr.md', '---\rpointer: "p"\rskills: ["a"]\r---\rBody.\r');
  assert.equal(parsed.body, 'Body.\n');
});

test('an unknown key names the key in the error', () => {
  assert.match(errorFor('pointer: "p"\nskills: ["a"]\nwhen: "x"'), /when/);
});

test('U+2028 and U+2029 inside quoted values are text, not line endings', () => {
  const parsed = parseRule('u.md', rule('pointer: "p\u2028q"\nskills: ["a\u2028b", "c\u2029d"]'));
  assert.equal(parsed.pointer, 'p\u2028q');
  assert.deepEqual(parsed.skills, ['a\u2028b', 'c\u2029d']);
});

test('a symlinked or non-regular rule file is an error and is not read', async () => {
  const r = await fakeRepo();
  try {
    await r.write('target.md', rule('pointer: "p"\nskills: ["a"]'));
    await mkdir(join(r.dir, RULES_DIR), { recursive: true });
    await symlink('../../target.md', join(r.dir, RULES_DIR, 'link.md'));
    await mkdir(join(r.dir, RULES_DIR, 'dir.md'));
    const { rules, errors } = loadRules(r.dir);
    assert.deepEqual(rules, []);
    assert.deepEqual(
      errors.map((e) => e.path),
      [`${RULES_DIR}/dir.md`, `${RULES_DIR}/link.md`],
    );
    assert.match(errors[0].message, /not a regular file/);
    assert.match(errors[1].message, /symlink/);
  } finally {
    await r.cleanup();
  }
});

test('a 4097-byte body errors naming the 4096 limit', () => {
  const message = errorFor('pointer: "p"\nskills: ["a"]', 'x'.repeat(BODY_LIMIT + 1));
  assert.match(message, /4097 bytes/);
  assert.match(message, /4096/);
});

test('the body cap counts bytes before CRLF is normalised', () => {
  const body = `${Array.from({ length: 200 }, () => 'x'.repeat(19)).join('\r\n')}\r\n`;
  assert.equal(body.replace(/\r\n/g, '\n').length, 4000);
  assert.equal(Buffer.byteLength(body), 4200);
  const text = `---\r\npointer: "p"\r\nskills: ["a"]\r\n---\r\n${body}`;
  const message = errorOf(text);
  assert.match(message, /4200 bytes/);
  assert.match(message, /4096/);
});

test('frontmatter and body errors', () => {
  const cases = [
    ['an empty body', rule('pointer: "p"\nskills: ["a"]', '')],
    ['a blank body', rule('pointer: "p"\nskills: ["a"]', '\n \n')],
    ['an empty list', rule('pointer: "p"\nskills: []')],
    ['a tab', rule('pointer:\t"p"\nskills: ["a"]')],
    ['a trailing tab', rule('pointer: "p"\t\nskills: ["a"]')],
    ['a tab in a block item', rule('pointer: "p"\nskills:\n  - "a\tb"')],
    ['an indented line', rule('pointer: "p"\nskills: ["a"]\n  nested: "x"')],
    ['a duplicate key', rule('pointer: "p"\nskills: ["a"]\nskills: ["b"]')],
    ['the \\n escape', rule('pointer: "p"\nskills: ["a\\nb"]')],
    ['a missing closing marker', '---\npointer: "p"\nskills: ["a"]\n'],
    ['a plain scalar pointer', rule('pointer: p\nskills: ["a"]')],
    ['a tab on the opening marker', '---\t\npointer: "p"\nskills: ["a"]\n---\nBody.\n'],
    ['a tab on the closing marker', '---\npointer: "p"\nskills: ["a"]\n---\t\nBody.\n'],
  ];
  for (const [label, text] of cases) {
    assert.throws(() => parseRule('a.md', text), RuleError, label);
  }
});

test('a block list with no items before the closing marker is an error', () => {
  assert.equal(errorOf('---\npointer: "p"\nskills:\n---\nBody.\n'), '`skills` has no list items');
});

test('a block list with no items before the next key is an error', () => {
  assert.equal(errorFor('pointer: "p"\nskills:\ngates: ["x"]'), '`skills` has no list items');
});

test('a frontmatter line that is neither a key nor a block item names the expected form', () => {
  const message = errorFor('pointer: "p"\nskills: ["a"]\nnot-a-key');
  assert.match(message, /expected `key: value` or `key:`/);
  assert.match(message, /"not-a-key"/);
});

test('a list key whose value is a plain string is an error', () => {
  const message = errorFor('pointer: "p"\nskills: "a"');
  assert.equal(message, '`skills` must be a list of double-quoted strings, got "\\"a\\""');
});

test('a tab error wins over a missing closing line', () => {
  const message = errorOf('---\npointer: "p"\t\nskills: ["a"]\n');
  assert.match(message, /tabs are not allowed in frontmatter/);
  assert.doesNotMatch(message, /missing its closing/);
});

test('requires parses, and exempt without requires is an error', () => {
  const frontmatter = `pointer: "p"\ngates: ["\\\\bgit\\\\s+push\\\\b"]`;
  const parsed = parseRule('a.md', rule(`${frontmatter}\nrequires: ["verify-pass"]`));
  assert.deepEqual(parsed.requires, ['verify-pass']);
  assert.deepEqual(parsed.exempt, []);
  assert.equal(errorFor(`${frontmatter}\nexempt: ["x"]`), '`exempt` needs a non-empty `requires` list');
});

test('requires needs gates', () => {
  const message = errorFor('pointer: "p"\nskills: ["a"]\nrequires: ["verify-pass"]');
  assert.ok(message.includes('`requires` needs a non-empty `gates` list'), message);
});

test('exempt needs requires', () => {
  const message = errorFor('pointer: "p"\ngates: ["x"]\nexempt: ["y"]');
  assert.ok(message.includes('`exempt` needs a non-empty `requires` list'), message);
});

test('duplicate proof name', () => {
  const message = errorFor('pointer: "p"\ngates: ["x"]\nrequires: ["verify-pass", "verify-pass"]');
  assert.match(message, /requires/);
  assert.match(message, /duplicate/);
});

test('requires names are trimmed and must not be empty', () => {
  const parsed = parseRule('a.md', rule('pointer: "p"\ngates: ["x"]\nrequires: ["  verify-pass  "]'));
  assert.deepEqual(parsed.requires, ['verify-pass']);
  assert.match(errorFor('pointer: "p"\ngates: ["x"]\nrequires: ["  "]'), /requires/);
});

test('unknown proof name parses', () => {
  const parsed = parseRule('a.md', rule('pointer: "p"\ngates: ["x"]\nrequires: ["nope"]'));
  assert.deepEqual(parsed.requires, ['nope']);
});

test('invalid exempt regex', () => {
  const message = errorFor('pointer: "p"\ngates: ["x"]\nrequires: ["verify-pass"]\nexempt: ["("]');
  assert.match(message, /exempt/);
  assert.match(message, /invalid regex/);
});

test('no key unsupported', () => {
  const parsed = parseRule(
    'a.md',
    rule('pointer: "p"\nstops: ["superspec-finalize-pending"]\ngates: ["x"]\nrequires: ["verify-pass"]\nexempt: ["y"]'),
    { stops: ['superspec-finalize-pending'] },
  );
  assert.deepEqual(parsed.requires, ['verify-pass']);
  assert.deepEqual(
    parsed.exempt.map((pattern) => pattern.source),
    ['y'],
  );
  assert.equal(parsed.exempt[0].regex.flags, 'u');
  assert.deepEqual(parsed.stops, ['superspec-finalize-pending']);
});

test('stops switched on: a known predicate the config switches on loads into the rule', () => {
  const parsed = parseRule('a.md', rule('pointer: "p"\nstops: ["superspec-finalize-pending"]'), {
    stops: ['superspec-finalize-pending'],
  });
  assert.deepEqual(parsed.stops, ['superspec-finalize-pending']);
});

test('a stop-only rule loads and is valid without skills, commands or gates', () => {
  const parsed = parseRule('a.md', rule('pointer: "p"\nstops: ["superspec-finalize-pending"]'), {
    stops: ['superspec-finalize-pending'],
  });
  assert.deepEqual(parsed.stops, ['superspec-finalize-pending']);
  assert.deepEqual(parsed.skills, []);
  assert.deepEqual(parsed.commands, []);
  assert.deepEqual(parsed.gates, []);
});

test('stops not switched on: the error names the predicate and shows the config that switches it on', () => {
  const message = errorFor('pointer: "p"\nstops: ["superspec-finalize-pending"]');
  assert.match(message, /superspec-finalize-pending/);
  assert.ok(message.includes('"hooked-rules": {"stops": ["superspec-finalize-pending"]}'), message);
});

test('a conductor predicate the config does not switch on is known and shows its switch', () => {
  const message = errorOf(rule('pointer: "p"\nstops: ["conductor-phase-open"]'), {
    stops: ['superspec-finalize-pending'],
  });
  assert.ok(message.includes('"hooked-rules": {"stops": ["conductor-phase-open"]}'), message);
});

test('an unknown stop predicate names the predicate and the known one', () => {
  const message = errorFor('pointer: "p"\nstops: ["x"]');
  assert.match(message, /"x"/);
  assert.match(message, /superspec-finalize-pending/);
});

test('an opsx: apply entry is rejected with its OpenSpec 2 replacement', () => {
  const message = errorFor('pointer: "p"\nskills: ["openspec-apply-change", "opsx:apply"]');
  assert.match(message, /opsx:apply/);
  assert.match(message, /OpenSpec 2 removed the \/opsx:\* commands/);
  assert.match(message, /openspec-apply-change/);
});

test('an opsx: sync entry is rejected with openspec-sync-specs', () => {
  const message = errorFor('pointer: "p"\nskills: ["opsx:sync"]');
  assert.match(message, /openspec-sync-specs/);
  assert.match(message, /\/opsx:\*/);
});

test('an unknown opsx: name is rejected without a replacement name', () => {
  const message = errorFor('pointer: "p"\nskills: ["opsx:zzz"]');
  assert.match(message, /opsx:zzz/);
  assert.match(message, /OpenSpec 2 removed the \/opsx:\* commands/);
  assert.ok(!/openspec-[a-z]/.test(message), message);
});

test('an opsx: name that only exists on Object.prototype gets the generic message', () => {
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    const message = errorFor(`pointer: "p"\nskills: ["opsx:${name}"]`);
    assert.match(message, /OpenSpec 2 removed the \/opsx:\* commands/, name);
    assert.match(message, /list the OpenSpec 2 skill that replaced it/, name);
    assert.ok(!/openspec-[a-z]/.test(message), `${name}: ${message}`);
    assert.ok(!/native code|function Object/.test(message), `${name}: ${message}`);
  }
});

test('an invalid regex names its key', () => {
  const message = errorFor('pointer: "p"\ncommands: ["("]');
  assert.match(message, /commands/);
  assert.match(message, /invalid regex/);
  assert.match(errorFor('pointer: "p"\ngates: ["["]'), /gates/);
});

test("veles's commit-types gates compile, stop at ; and newlines, and keep the grep false positive", () => {
  const parsed = parseRule(
    'commit.md',
    rule(String.raw`pointer: "p"
gates: ["\\bgit\\b[^;&|\\n]*?\\scommit\\b", "\\bgh\\s+pr\\s+(create|edit)\\b"]`),
  );
  assert.deepEqual(
    parsed.gates.map((gate) => gate.source),
    [String.raw`\bgit\b[^;&|\n]*?\scommit\b`, String.raw`\bgh\s+pr\s+(create|edit)\b`],
  );
  const [commit, pullRequest] = parsed.gates;
  assert.equal(commit.regex.test('git -C x commit -m y'), true);
  assert.equal(commit.regex.test('echo git; commit'), false);
  assert.equal(commit.regex.test('git log\nsay commit'), false, 'the separator class stops at a newline');
  assert.equal(commit.regex.test('git log --grep commit'), true, 'a known veles false positive, kept on purpose');
  assert.equal(pullRequest.regex.test('gh pr create --title x'), true);
  assert.equal(pullRequest.regex.test('gh pr edit 5 --body y'), true);
  assert.equal(pullRequest.regex.test('gh pr list'), false);
});

test('loadRules returns valid rules next to the errors of invalid ones, in file-name order', async () => {
  const r = await fakeRepo({
    files: {
      [`${RULES_DIR}/b.md`]: rule('pointer: "p"\nskills: ["b"]'),
      [`${RULES_DIR}/a.md`]: rule('pointer: "p"\nskills: ["a"]'),
      [`${RULES_DIR}/c.md`]: rule('pointer: "p"\nskills: ["a"]\nwhen: "x"'),
      [`${RULES_DIR}/notes.txt`]: 'not a rule\n',
    },
  });
  try {
    const { rules, errors } = loadRules(r.dir);
    assert.deepEqual(
      rules.map((item) => item.name),
      ['a.md', 'b.md'],
    );
    assert.equal(rules[0].sha256.length, 64);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].path, `${RULES_DIR}/c.md`);
    assert.match(errors[0].message, /when/);
  } finally {
    await r.cleanup();
  }
});

test('loadRules on a repo without the rules folder returns no rules and no errors', async () => {
  const r = await fakeRepo();
  try {
    assert.deepEqual(loadRules(r.dir), { rules: [], errors: [] });
  } finally {
    await r.cleanup();
  }
});

test('loadRules treats a regular file at the rules path as a folder failure, not an absent folder', async () => {
  const r = await fakeRepo();
  try {
    await mkdir(join(r.dir, '.agents'), { recursive: true });
    await writeFile(join(r.dir, RULES_DIR), 'not a directory\n');
    const { rules, errors } = loadRules(r.dir);
    assert.deepEqual(rules, []);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].path, RULES_DIR);
    assert.equal(errors[0].directory, true);
    assert.match(errors[0].message, /not a directory/);
  } finally {
    await r.cleanup();
  }
});

test('loadRules reports a file over 65536 bytes and one that is not UTF-8', async () => {
  const r = await fakeRepo({
    files: {
      [`${RULES_DIR}/big.md`]: `${rule('pointer: "p"\nskills: ["a"]')}${'x'.repeat(RULE_FILE_LIMIT)}`,
      [`${RULES_DIR}/bad.md`]: Buffer.from([0x2d, 0x2d, 0x2d, 0x0a, 0xff, 0xfe, 0x0a]) as any,
    },
  });
  try {
    const { rules, errors } = loadRules(r.dir);
    assert.deepEqual(rules, []);
    assert.deepEqual(
      errors.map((e) => e.path),
      [`${RULES_DIR}/bad.md`, `${RULES_DIR}/big.md`],
    );
    assert.match(errors[0].message, /not valid UTF-8/);
    assert.match(errors[1].message, /larger than 65536 bytes/);
  } finally {
    await r.cleanup();
  }
});

test('ruleText removes only leading and trailing blank lines', () => {
  assert.equal(ruleText('\n \nBody\n  indented  \n\n'), 'Body\n  indented  ');
  assert.equal(ruleText('\n\n'), '');
});

// ---- shipped rules (design D4) -------------------------------------------------------------------

const TOOL = 'tool';
const INSTALLED = '.agents/harness/hooked-rules/rules';
const C_RULE = '---\npointer: "Read c"\ncommands: ["^echo c"]\n---\nRule c.\n';
// A tool folder in the fixture with shipped `a.md` and `b.md`, plus the given repository files.
async function shippedRepo(files: Record<string, string> = {}) {
  return fakeRepo({
    files: {
      [`${TOOL}/${SHIPPED_DIR}/a.md`]: rule('pointer: "Read a"\nskills: ["a"]', 'Shipped a.\n'),
      [`${TOOL}/${SHIPPED_DIR}/b.md`]: rule('pointer: "Read b"\nskills: ["b"]', 'Shipped b.\n'),
      [`${TOOL}/${SHIPPED_DIR}/notes.txt`]: 'not a rule\n',
      ...files,
    },
  });
}
const shippedOptions = (dir: string, enabled: string[], stops: string[] = []) => ({
  stops,
  shippedDir: join(dir, TOOL, SHIPPED_DIR),
  enabled,
});

test('shippedNames lists the .md files of the tool rules folder, sorted, without the extension', async () => {
  const r = await shippedRepo();
  try {
    assert.equal(SHIPPED_DIR, 'rules');
    assert.deepEqual(shippedNames(join(r.dir, TOOL)), ['a', 'b']);
    assert.deepEqual(shippedNames(join(r.dir, 'missing')), []);
  } finally {
    await r.cleanup();
  }
});

test('an enabled shipped rule is merged with the repository rules by file name', async () => {
  const r = await shippedRepo({ [`${RULES_DIR}/c.md`]: C_RULE });
  try {
    const { rules, errors } = loadRules(r.dir, shippedOptions(r.dir, ['b']));
    assert.deepEqual(errors, []);
    assert.deepEqual(
      rules.map((item) => [item.name, item.path]),
      [
        ['b.md', `${INSTALLED}/b.md`],
        ['c.md', `${RULES_DIR}/c.md`],
      ],
    );
    assert.equal(rules[0].body, 'Shipped b.\n');
  } finally {
    await r.cleanup();
  }
});

test('a repository file wins over the shipped rule of the same name', async () => {
  const local = rule('pointer: "Mine"\nskills: ["b"]', 'Repository b.\n');
  const r = await shippedRepo({ [`${RULES_DIR}/b.md`]: local });
  try {
    const { rules, errors } = loadRules(r.dir, shippedOptions(r.dir, ['b']));
    assert.deepEqual(errors, []);
    assert.equal(rules.length, 1);
    assert.equal(rules[0].name, 'b.md');
    assert.equal(rules[0].path, `${RULES_DIR}/b.md`);
    assert.equal(rules[0].sha256, createHash('sha256').update(local).digest('hex'));
    assert.equal(rules[0].body, 'Repository b.\n');
  } finally {
    await r.cleanup();
  }
});

test('with nothing enabled the result is the repository folder alone', async () => {
  const r = await shippedRepo({ [`${RULES_DIR}/c.md`]: C_RULE, [`${RULES_DIR}/d.md`]: rule('when: "x"') });
  try {
    assert.deepEqual(loadRules(r.dir, shippedOptions(r.dir, [])), loadRules(r.dir));
  } finally {
    await r.cleanup();
  }
});

test('an enabled shipped rule loads without a repository rules folder', async () => {
  const r = await shippedRepo();
  try {
    const { rules, errors } = loadRules(r.dir, shippedOptions(r.dir, ['b']));
    assert.deepEqual(errors, []);
    assert.deepEqual(
      rules.map((item) => item.name),
      ['b.md'],
    );
  } finally {
    await r.cleanup();
  }
});

test('a repository rule keeps the name and hash it had before shipped rules', async () => {
  const r = await shippedRepo({ [`${RULES_DIR}/c.md`]: C_RULE });
  try {
    const [loaded] = loadRules(r.dir, shippedOptions(r.dir, ['a'])).rules.filter((item) => item.name === 'c.md');
    assert.ok(loaded);
    assert.equal(loaded.name, 'c.md');
    assert.equal(loaded.sha256, 'a077072b6de62b1ededdf1eaa48b75da7222ef6abb4b918f082340cf2060f790');
    assert.equal(loaded.pointer, 'Read c');
    assert.deepEqual(loaded.skills, []);
    assert.deepEqual(
      loaded.commands.map((pattern) => pattern.source),
      ['^echo c'],
    );
    assert.deepEqual(loaded.gates, []);
    assert.deepEqual(loaded.stops, []);
    assert.deepEqual(loaded.requires, []);
    assert.deepEqual(loaded.exempt, []);
    assert.equal(loaded.body, 'Rule c.\n');
    assert.equal(loaded.path, `${RULES_DIR}/c.md`);
  } finally {
    await r.cleanup();
  }
});

test('a shipped rule naming a predicate that is not switched on is an error at its installed path', async () => {
  const stopRule = rule('pointer: "Run"\nstops: ["conductor-phase-open"]', 'Hand off.\n');
  const r = await shippedRepo({ [`${TOOL}/${SHIPPED_DIR}/run.md`]: stopRule });
  try {
    const off = loadRules(r.dir, shippedOptions(r.dir, ['run']));
    assert.deepEqual(off.rules, []);
    assert.equal(off.errors.length, 1);
    assert.equal(off.errors[0].path, `${INSTALLED}/run.md`);
    assert.ok(
      off.errors[0].message.includes('"hooked-rules": {"stops": ["conductor-phase-open"]}'),
      off.errors[0].message,
    );
    const on = loadRules(r.dir, shippedOptions(r.dir, ['run'], ['conductor-phase-open']));
    assert.deepEqual(on.errors, []);
    assert.deepEqual(
      on.rules.map((item) => item.name),
      ['run.md'],
    );
  } finally {
    await r.cleanup();
  }
});

test("ruleOptions reads the tool folder's rules for the enabled names and keeps the switched-on stops", () => {
  assert.deepEqual(ruleOptions({ stops: ['conductor-phase-open'], rules: ['a'] }, join('x', 'tool')), {
    stops: ['conductor-phase-open'],
    shippedDir: join('x', 'tool', 'rules'),
    enabled: ['a'],
  });
});

test('an issue of an enabled shipped rule is marked shipped, one of a repository rule is not', async () => {
  const r = await shippedRepo({
    [`${TOOL}/${SHIPPED_DIR}/bad.md`]: rule('pointer: "p"\nskills: ["a"]\nwhen: "x"'),
    [`${RULES_DIR}/broken.md`]: rule('when: "x"'),
  });
  try {
    const { errors } = loadRules(r.dir, shippedOptions(r.dir, ['bad']));
    assert.deepEqual(
      errors.map((issue) => [issue.path, issue.shipped]),
      [
        [`${INSTALLED}/bad.md`, true],
        [`${RULES_DIR}/broken.md`, undefined],
      ],
    );
  } finally {
    await r.cleanup();
  }
});

test('protects alone is a valid rule', () => {
  const parsed = parseRule('a.md', rule('pointer: "p"\nprotects: ["dist/", ".agents/harness", "a b/c.md"]'));
  assert.deepEqual(parsed.protects, ['dist', '.agents/harness', 'a b/c.md']);
  assert.deepEqual(parseRule('b.md', rule('pointer: "p"\nskills: ["a"]')).protects, []);
});

test('a protects entry must be a plain repository path', () => {
  const paths = ['', '/', '/etc', '../other', 'a/../b', './a', 'a//b', 'dist/**', 'a\\\\b'];
  for (const path of paths) assert.match(errorFor(`pointer: "p"\nprotects: ["${path}"]`), /protects/, path);
});
