Planning: detailed

# Keep a scenario with its test: Implementation Plan

> **For agentic workers:** the executor is chosen by the apply command (Execution: direct). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An agent that changes a test which names an OpenSpec scenario is asked for the scenario too, and a branch can be listed for such tests.

**Architecture:** Pure text rules find which tests name a scenario and changed; a git-backed comparison applies them to the checkout; the plug-in's guard runs the comparison at root events and after edits and leaves the result in the session slot, from which a synchronous stop blocks. A CLI command prints the same for a branch.

**Tech Stack:** strict erasable TypeScript (`.mts`), Node built-ins only, `node:test`, git.

**Spec:** `design.md` and `specs/` in this folder.

## Global Constraints

- Source only in `modules/`; never edit `dist/` or `.agents/harness/`. `tool.json` of `superspec-guards` goes from `0.1.0` to `0.2.0`, once.
- Shipped code uses only Node built-ins and runs on Node 24.0.0; type-only declarations live in `*.types.mts`.
- A function has at most 80 lines and a complexity of 15; no limit is raised, nothing suppressed.
- Unit tests start no outside program; no test asserts on wall-clock time.
- `superspec-guards` imports only from `rule-engine/api` and `hook-runtime/api`. The rule engine and the event contract do not change.
- Do not add the rule or the stop to `.agents/harness.json`: the pinned engine's `check` refuses names it does not know.
- Commit after each task with a Conventional Commits message; `feat(superspec-guards): …` for tasks 1 and 2, `docs: …` or `feat(execution): …` for 3.
- Run `pnpm exec biome check --write <changed files>` and `pnpm run typecheck` before each commit.

## Order and intermediate states

1.1 → 1.2 → 2.1 → 3.x → 4.1. After 1.x the command works and no hook behaves differently. Task 2.1 adds the rule file together with the stop, because a shipped rule with an unknown stop fails the shipped-rules test. `modules/superspec-guards/module.json` names the new spec in 3.1; the check finds it in this change folder.

## Review Focus

- Parameterised tests, `it.each(rows)('title')` and a table over several lines → linked like any test (1.1, cases `each` and `table`).
- CRLF files → same blocks as LF (1.1, case `crlf`).
- A project in a subfolder of its git checkout, a non-ASCII test path, a user's `grep.lineNumber` or `grep.fullName` → same output (1.2).
- A session that starts on a branch with old unmatched tests and only reads → not blocked (2.1).
- An unclosed string with many escapes, as in a multi-line template literal → no exponential regex; the event's deadline cannot stop one (1.1).
- A slot written by another version → the child guard's data survives (2.1).

---

## Task 1.1: Text rules

**Files:** create `modules/superspec-guards/src/superspec-guards/lib/scenario-links.types.mts`, `scenario-links.mts`; test `scenario-links.test.mts` beside them.

**Interfaces, produces:**

```ts
// The shapes of the scenario check. Type-only: never emitted.

// One scenario of a spec: the capability folder, the name as written and the text under its heading.
export interface Scenario {
  capability: string;
  requirement: string;
  name: string;
  text: string;
}

// A test path with its text before and after; null when the file is not there.
export interface TestChange {
  path: string;
  before: string | null;
  after: string | null;
}

// A scenario whose tests changed: its key, a digest of what changed in its tests, the scenarios of that name and the files.
export interface Unmatched {
  key: string;
  content: string;
  scenarios: { capability: string; name: string }[];
  paths: string[];
}
```

```ts
isTestPath(path: string): boolean            // false for everything under openspec/
words(text: string): string                  // design decision 2; a backslash before a quote goes with it
scenariosOf(capability: string, text: string): Scenario[]   // `requirement` is words() of the `### ` heading
testBlocks(text: string, known: ReadonlySet<string>): Map<string, string[]>   // words -> texts, decision 4
byWords(scenarios: Scenario[]): Map<string, Scenario[]>     // leaves out names of one word
changedLinks(changes: TestChange[], scenarios: Map<string, Scenario[]>): Unmatched[]
isUpdated(scenario: Scenario, spec: string | null, deltas: string[]): boolean
```

`key` is the first 12 hex digits of sha256 of the scenario's words, `content` the same of `[...gone.sort(), '', ...added.sort()]` joined with NUL, `gone` being the `before` texts that are not in `after` and `added` the reverse. `changedLinks` collects the texts of each name over all changes, before and after, and reports a name when some `before` text is not in `after`. `paths` are the files that had it before, sorted.

- [ ] **Step 1: Write the failing test**, `scenario-links.test.mts`:

```ts
// The text side of the scenario reminder (spec "A test names its scenario", "Changed tests of a
// scenario", "An updated scenario"), without files or git.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byWords, changedLinks, isTestPath, isUpdated, scenariosOf, testBlocks, words } from './scenario-links.mts';

const SPEC = (then = 'the cart is empty') =>
  `# cart\n\n### Requirement: Clearing\nThe cart SHALL clear.\n\n#### Scenario: Cart is cleared\n- **WHEN** the user clears it\n- **THEN** ${then}\n\n#### Scenario: Subagent\n- **WHEN** x\n- **THEN** y\n`;
const SCENARIOS = byWords(scenariosOf('cart', SPEC()));
const KEY = new Set(['cart is cleared']);
const js = (title: string, body: string) => `test('${title}', () => {\n  ${body}\n});\n`;
const change = (before: string | null, after: string | null, path = 'a.test.js') => ({ path, before, after });
const changed = (...changes: ReturnType<typeof change>[]) => changedLinks(changes, SCENARIOS);

test('Title, title with a detail, and a longer sentence', () => {
  assert.equal(testBlocks(js('Cart is cleared', 'a()'), KEY).size, 1);
  assert.equal(testBlocks(js('cart is `cleared`: twice', 'a()'), KEY).size, 1);
  assert.equal(testBlocks(js('the old cart is cleared on logout', 'a()'), KEY).size, 0);
});

test('Languages: the same scenario is found in each form', () => {
  const forms = {
    python: 'def test_cart_is_cleared():\n    a()\n\ndef test_other():\n    b()\n',
    java: '  @Test\n  void cartIsCleared() {\n    a();\n  }\n\n  void other() {\n    b();\n  }\n',
    csharp: '  public void CartIsCleared()\n  {\n    a();\n  }\n  public void Other()\n  {\n    b();\n  }\n',
    go: 'func TestCartIsCleared(t *testing.T) {\n\ta()\n}\n\nfunc TestOther(t *testing.T) {\n\tb()\n}\n',
    kotlin: 'fun `cart is cleared`() {\n  a()\n}\nfun other() {\n  b()\n}\n',
    multiline: 'test(\n  "Cart is cleared",\n  async () => {\n    a();\n  },\n);\ntest("other", () => {\n  b();\n});\n',
    displayName:
      '  @Test\n  @DisplayName("Cart is cleared")\n  void clears() {\n    a();\n  }\n\n  void other() {\n    b();\n  }\n',
    annotationsOnOneLine:
      '  @Test @DisplayName("Cart is cleared") // slow\n  void clears() {\n    a();\n  }\n  void other() {\n    b();\n  }\n',
    markedAnnotation:
      '  // Scenario: Cart is cleared\n  @Test\n  void clears() {\n    a();\n  }\n  void other() {\n    b();\n  }\n',
    markedDecorator:
      '# Scenario: Cart is cleared\n@pytest.mark.slow  # reason\ndef test_x():\n    a()\n\ndef test_other():\n    b()\n',
    task: '  [Fact]\n  public async Task CartIsCleared()\n  {\n    a();\n  }\n  public async Task Other()\n  {\n    b();\n  }\n',
    typedEach: "it.each<Row>([[f(1)]])('Cart is cleared', () => {\n  a();\n});\nit('other', () => {\n  b();\n});\n",
    each: "it.each(rows)('Cart is cleared', () => {\n  a();\n});\nit('other', () => {\n  b();\n});\n",
    table: "it.each([\n  [1],\n])('Cart is cleared', () => {\n  a();\n});\nit('other', () => {\n  b();\n});\n",
    crlf: "it('Cart is cleared', () => {\r\n  a();\r\n});\r\nit('other', () => {\r\n  b();\r\n});\r\n",
    marker:
      '// Scenario: Cart is cleared\n// more words\ntest("clear", () => {\n  a();\n});\ntest("other", () => {\n  b();\n});\n',
    ruby: "it 'x' do\nend\n# Scenario: Cart is cleared\nit 'clears' do\n  a()\nend\nit 'other' do\n  b()\nend\n",
  };
  for (const [name, text] of Object.entries(forms)) {
    const blocks = testBlocks(text, KEY).get('cart is cleared');
    assert.equal(blocks?.length, 1, name);
    assert.match(blocks[0]!, /a\(\)/, name);
    assert.doesNotMatch(blocks[0]!, /b\(\)/, name);
  }
});

test('A signature over several lines keeps its body', () => {
  const text = 'def test_cart_is_cleared(\n    cart,\n):\n    a()\n\ndef test_other():\n    b()\n';
  assert.match(testBlocks(text, KEY).get('cart is cleared')![0]!, /a\(\)$/);
});

test('A changed row of a table over several lines is a change', () => {
  const table = (row: string) => `it.each([\n  [${row}],\n])('Cart is cleared', () => {\n  a();\n});\n`;
  assert.equal(changed(change(table('1'), table('2'))).length, 1);
});

test('A named group counts as one test', () => {
  const group = (inner: string) => `describe('Cart is cleared', () => {\n  ${inner}\n});\n`;
  assert.equal(changed(change(group('one();'), group('one();\n  two();'))).length, 1);
});

test('A title that is not closed on its line is passed over, however many escapes it has', () => {
  for (const open of ['test(`', "test('", '])("', 'test(\n  `'])
    assert.equal(testBlocks(`${open}${'a\\n'.repeat(200)}\n`, KEY).size, 0);
});

test('A line over 1000 characters names no test', () => {
  assert.equal(testBlocks(js('Cart is cleared', 'a()').replace('() =>', `(${'x'.repeat(1000)}) =>`), KEY).size, 0);
});

test('One of two equal tests removed is no change', () => {
  const was = js('Cart is cleared', 'a()');
  assert.deepEqual(changed(change(was + was, was)), []);
});

test('The digest leaves out an unchanged test of the same name in another changed file', () => {
  const edit = change(js('Cart is cleared', 'a()'), js('Cart is cleared', 'b()'));
  const same = js('Cart is cleared', 'c()');
  const other = change(same + js('other', 'x()'), same + js('other', 'y()'), 'b.test.js');
  assert.equal(changed(edit)[0]!.content, changed(edit, other)[0]!.content);
});

test('A comment that closes on its line names the scenario', () => {
  assert.equal(testBlocks('/* Scenario: Cart is cleared */\ntest("x", () => {\n  a();\n});\n', KEY).size, 1);
});

test('A one-word scenario links nothing', () => {
  assert.deepEqual([...SCENARIOS.keys()], ['cart is cleared']);
});

test('Changed, removed, renamed: the scenario is found once, with its files', () => {
  const was = js('Cart is cleared', 'a()');
  for (const now of [js('Cart is cleared', 'b()'), '', js('Cart is kept', 'a()'), null]) {
    const found = changed(change(was, now));
    assert.equal(found.length, 1);
    assert.deepEqual(found[0]!.scenarios, [{ capability: 'cart', name: 'Cart is cleared' }]);
    assert.deepEqual(found[0]!.paths, ['a.test.js']);
  }
});

test('Another test of the file, an added test, a move and new indentation are no change', () => {
  const was = js('Cart is cleared', 'a()');
  assert.deepEqual(changed(change(was + js('other', 'x()'), was + js('other', 'y()'))), []);
  assert.deepEqual(changed(change(was, was + js('Cart is cleared: again', 'c()'))), []);
  assert.deepEqual(changed(change(was, null), change(null, was, 'b.test.js')), []);
  assert.deepEqual(changed(change(was, was.replace('  a()', '      a()\n'))), []);
});

test('The digest follows the test, the key does not', () => {
  const was = js('Cart is cleared', 'a()');
  const [one] = changed(change(was, js('Cart is cleared', 'b()')));
  const [two] = changed(change(was, js('Cart is cleared', 'c()')));
  assert.equal(one!.key, two!.key);
  assert.notEqual(one!.content, two!.content);
});

test('An updated scenario: in the spec, or in a delta that modifies or removes its requirement', () => {
  const [scenario] = scenariosOf('cart', SPEC());
  const delta = (kind: string, text: string) => `## ${kind} Requirements\n\n${text.slice(text.indexOf('### '))}`;
  assert.equal(isUpdated(scenario!, SPEC(), []), false);
  assert.equal(isUpdated(scenario!, SPEC('the cart is gone'), []), true);
  assert.equal(isUpdated(scenario!, null, []), true);
  assert.equal(isUpdated(scenario!, SPEC(), [delta('MODIFIED', SPEC())]), false);
  assert.equal(isUpdated(scenario!, SPEC(), [delta('MODIFIED', SPEC('the cart is gone'))]), true);
  assert.equal(isUpdated(scenario!, SPEC(), [delta('MODIFIED', '### Requirement: Clearing\nx\n')]), true);
  assert.equal(isUpdated(scenario!, SPEC(), [delta('REMOVED', '### Requirement: Clearing\n')]), true);
  assert.equal(isUpdated(scenario!, SPEC(), [delta('MODIFIED', '### Requirement: Other\nx\n')]), false);
});

test('Test paths', () => {
  for (const path of [
    'a.test.mts',
    'x_test.go',
    'test_a.py',
    'src/test/java/A.java',
    'ATest.kt',
    'tests/a.rs',
    'b_spec.rb',
  ])
    assert.ok(isTestPath(path), path);
  for (const path of ['src/latest.ts', 'contest/a.ts', 'README.md', 'openspec/specs/test/spec.md'])
    assert.ok(!isTestPath(path), path);
});

test('Words of a name', () => {
  assert.equal(words("Owner's `verify-gate` run"), 'owners verify gate run');
  assert.equal(words("Owner\\'s run"), 'owners run');
  assert.equal(words('HTTPServer2Starts'), 'httpserver2 starts');
});
```

- [ ] **Step 2: See it fail.** `node --disable-warning=ExperimentalWarning --import ./tests/support/unit-preload.mts --test modules/superspec-guards/src/superspec-guards/lib/scenario-links.test.mts` → fails, module not found.
- [ ] **Step 3: Implement.** These parts are not determined by the tests; the rest follows from the interface:

```ts
// The folders and file names test runners use by default.
const TEST_DIR = /(?:^|\/)(?:tests?|__tests__|specs?|e2e)\//;
const TEST_FILE = /(?:[._-](?:test|spec)s?\.[^./]+|(?:^|\/)test_[^/]*\.[^./]+|(?:Tests?|Spec|IT)\.[^./]+)$/;

// A call by its name, with type arguments and a table before the title: `it.each<Row>(rows)('title'`.
const CALL =
  /(?:^|[^\w$])(?:test|it|describe|context|specify|scenario|run|DisplayName)(?:\.\w+)*(?:<[^()]*>)?(?:\((?:[^()]|\([^()]*\))*\))?\(\s*(['"`])((?:\\.|(?!\1)[^\\])+)\1/i;
const OPEN_CALL = /(?:^|[^\w$])(?:test|it|describe|context|specify|scenario|run)(?:\.\w+)*\(\s*$/i;
// The title after a table over several lines: `])('title', ...`.
const EACH_END = /^\s*[\])`]+\(\s*(['"`])((?:\\.|(?!\1)[^\\])+)\1/;
const FIRST_STRING = /^\s*(['"`])((?:\\.|(?!\1)[^\\])+)\1/;
const FUNCTION = /(?:^|\s)(?:def|func|fun|fn|function|void|class)\s+(?:\([^)]*\)\s*)?(`[^`]+`|[\p{L}_][\p{L}\p{N}_]*)/u;
// A method with another return type: `public async Task CartIsCleared(`.
const METHOD =
  /^\s*(?:(?:public|protected|internal|private|static|final|async|override)\s+)+(?:[\w<>[\],.?]+\s+)?([\p{L}_][\p{L}\p{N}_]*)\s*\(/u;
const MARKER = /^\s*(?:\/\/|#|\/?\*+|--)\s*Scenario:(.+)$/;
const COMMENT = /^\s*(?:\/\/|#(?!\[)|\/?\*|--|$)/;
// A line that only annotates the declaration below it: `@Test`, `@DisplayName("x")`, `[Fact]`, `#[test]`.
const ANNOTATION = /^\s*(?:(?:@[\w.:]+(?:\((?:[^()]|\([^()]*\))*\))?|#?\[[^\]]*\])\s*)+(?:(?:\/\/|#|\/\*).*)?$/;

// The words a title links by: all of it, and its part before the first `: `. An identifier's leading
// `test` is no word of the name.
function titleKeys(title: string): string[] {
  const whole = words(title);
  return [...new Set([whole, words(title.split(/:\s/)[0]!), whole.replace(/^test /, '')])];
}

// The names a line gives to the test that starts on it.
function titlesAt(lines: string[], at: number): string[] {
  const line = lines[at]!;
  const call = CALL.exec(line) ?? (OPEN_CALL.test(line) ? FIRST_STRING.exec(lines[at + 1] ?? '') : null);
  if (call !== null) return titleKeys(call[2]!);
  const row = EACH_END.exec(line);
  if (row !== null) return titleKeys(row[2]!);
  const named = FUNCTION.exec(line) ?? METHOD.exec(line);
  return named === null ? [] : titleKeys(named[1]!);
}

// The last line of the block that starts at `at`: every blank or deeper line, over a line of the same
// indent that only opens the body (`{`, `) {`, `):`), and the line that closes it.
function blockEnd(lines: string[], at: number): number {
  const indent = indentOf(lines[at]!);
  let end = at;
  for (let i = at + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (isBlank(line) || indentOf(line) > indent) {
      end = i;
      continue;
    }
    if (indentOf(line) < indent || !/^\s*(?:[)}\]{`]|end\b)/.test(line)) break;
    end = i;
    if (!/[{:]\s*$/.test(line)) break;
  }
  return end;
}

// Where the block of a named line starts: at the line, or for the end of a table at the line that opens it.
function blockStart(lines: string[], at: number): number {
  if (!EACH_END.test(lines[at]!)) return at;
  const indent = indentOf(lines[at]!);
  for (let i = at - 1; i >= 0; i--) if (!isBlank(lines[i]!) && indentOf(lines[i]!) <= indent) return i;
  return at;
}

// The last line of the test named at `at`: annotations and comments lead on to the declaration below them.
function testEnd(lines: string[], at: number): number {
  let declared = at;
  while (declared < lines.length - 1 && (ANNOTATION.test(lines[declared]!) || COMMENT.test(lines[declared]!)))
    declared++;
  return blockEnd(lines, declared);
}

// The test without indentation and blank lines, so a reformatted one is the same.
const blockText = (lines: string[], at: number): string =>
  lines
    .slice(blockStart(lines, at), testEnd(lines, blockStart(lines, at)) + 1)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join('\n');

// A delta spec's text by its `## <KIND> Requirements` section.
function deltaSection(text: string, kind: string): string {
  const parts = text.split(/^## /m);
  return parts.filter((part) => part.startsWith(`${kind} Requirements`)).join('\n## ');
}

/** Whether the spec now, or a change's delta for the capability, says something else than `scenario`. */
export function isUpdated(scenario: Scenario, spec: string | null, deltas: string[]): boolean {
  if (spec === null || !holds(scenariosOf(scenario.capability, spec), scenario)) return true;
  return deltas.some((delta) => {
    const removed = deltaSection(delta, 'REMOVED').split(/\r?\n/);
    if (removed.some((line) => line.startsWith('### ') && words(line) === scenario.requirement)) return true;
    const modified = scenariosOf(scenario.capability, deltaSection(delta, 'MODIFIED'));
    const listed = deltaSection(delta, 'MODIFIED')
      .split(/\r?\n/)
      .some((line) => line.startsWith('### ') && words(line) === scenario.requirement);
    return listed && !holds(modified, scenario);
  });
}
```

`holds(list, scenario)` is true when a scenario of the list has the same words and, white space aside, the same text. A line of more than 1000 characters names no test (`MAX_LINE`); some of the expressions take quadratic time. A comment `Scenario: <name>` adds the block of the next line that `COMMENT` does not match.

- [ ] **Step 4: See it pass**, same command. **Step 5: Commit.**

## Task 1.2: Comparison and command

**Files:** create `lib/scenario-check.types.mts`, `lib/scenario-check.mts`, `lib/scenario-cli.mts`; modify `modules/superspec-guards/src/superspec-guards/cli.mts` (`commands: { scenarios: scenariosCommand }` in the options, a usage line in the header); test `modules/superspec-guards/tests/integration/scenarios.test.mts`.

**Interfaces.** Consumes 1.1. Produces:

```ts
// Type-only: never emitted.
export type GitResult = { code: number | null; stdout: string; truncated: boolean };
export type GitRun = (args: string[]) => Promise<GitResult>;
export interface CheckInput {
  /** The repository root that holds `openspec/`. */
  root: string;
  git: GitRun;
  /** The ref to compare with; the default branch when absent. */
  base?: string;
}
```

```ts
baseCommit(git: GitRun, base?: string): Promise<string>      // throws `no merge base with <base>` for a named base
unmatchedScenarios(input: CheckInput): Promise<Unmatched[]>  // rejects when a git call fails or is truncated
scenariosCommand(rest: string[], repoRoot: string, io: Io): Promise<number>
```

- [ ] **Step 1: Write the failing test:**

```ts
// `cli.mjs scenarios` of the built tool in a real repository (spec "List command", "Changed tests of a scenario").
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { tempRepo } from '../../../../tests/support/temp.mts';

const cleanups: (() => Promise<unknown>)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

const SPEC = (then: string) =>
  `# cart Specification\n\n## Requirements\n\n### Requirement: Clearing\nThe cart SHALL clear.\n\n#### Scenario: Cart is cleared\n- **WHEN** cleared\n- **THEN** ${then}\n`;
const TEST = (body: string) => `test('Cart is cleared', () => {\n  ${body}\n});\n`;
const LINE = 'cart: Cart is cleared (tests/cart.test.js)\n';
const NONE = 'superspec-guards: every changed test that names a scenario has a changed scenario\n';

async function setup() {
  const r = await tempRepo({
    files: { 'openspec/specs/cart/spec.md': SPEC('empty'), 'tests/cart.test.js': TEST('a()') },
  });
  cleanups.push(r.cleanup);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: r.dir, encoding: 'utf8' }).trim();
  const base = git('rev-parse', 'HEAD');
  const run = (...args: string[]) =>
    spawnSync(
      process.execPath,
      [
        join(ASSETS.superspecGuards, 'cli.mjs'),
        'scenarios',
        ...(args.includes('--repo') ? [] : ['--repo', r.dir]),
        ...args,
      ],
      {
        encoding: 'utf8',
      },
    );
  const commit = () => {
    git('add', '-A');
    git('commit', '-q', '-m', 'x');
  };
  return { r, run, commit, base };
}

test('uncommitted, committed and moved tests', async () => {
  const { r, run, commit, base } = await setup();
  assert.equal(run('--base', base).stdout, NONE);
  await r.write('tests/cart.test.js', TEST('b()'));
  const listed = run('--base', base);
  assert.equal(listed.stdout, LINE);
  assert.equal(listed.status, 0);
  commit();
  assert.equal(run('--base', base).stdout, LINE);
  await r.write('tests/moved.test.js', TEST('a()'));
  await rm(join(r.dir, 'tests/cart.test.js'));
  assert.equal(run('--base', base).stdout, NONE);
});

test('a delta of an open change, then its sync and archive', async () => {
  const { r, run, base } = await setup();
  await r.write('tests/cart.test.js', TEST('b()'));
  const delta = `## MODIFIED Requirements\n\n${SPEC('gone').slice(SPEC('').indexOf('### Req'))}`;
  await r.write('openspec/changes/clear/specs/cart/spec.md', delta);
  assert.equal(run('--base', base).stdout, NONE);
  await r.write('openspec/changes/archive/2026-01-01-clear/specs/cart/spec.md', delta);
  await rm(join(r.dir, 'openspec/changes/clear'), { recursive: true });
  assert.equal(run('--base', base).stdout, LINE);
  await r.write('openspec/specs/cart/spec.md', SPEC('gone'));
  assert.equal(run('--base', base).stdout, NONE);
});

test('an unknown base and a wrong argument fail', async () => {
  const { run } = await setup();
  assert.equal(run('--base', 'nope').status, 1);
  assert.match(run('--base', 'nope').stderr, /no merge base with nope/);
  assert.equal(run('--all').status, 1);
});

test('a project in a subfolder of the checkout, with grep settings of the user', async () => {
  const { r, run, commit } = await setup();
  await r.write('app/openspec/specs/cart/spec.md', SPEC('empty'));
  await r.write('app/tests/päth.test.js', TEST('a()'));
  commit();
  r.git('config', 'grep.lineNumber', 'true');
  r.git('config', 'grep.fullName', 'true');
  await r.write('app/tests/päth.test.js', TEST('b()'));
  assert.equal(
    run('--repo', join(r.dir, 'app'), '--base', 'HEAD').stdout,
    'cart: Cart is cleared (tests/päth.test.js)\n',
  );
});
```

- [ ] **Step 2: See it fail.** `node scripts/build.mts && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test modules/superspec-guards/tests/integration/scenarios.test.mts` → the command is unknown, exit 2.
- [ ] **Step 3: Implement `unmatchedScenarios`** by design decision 5, in this order, stopping as early as it says:
  1. No `openspec/specs` folder below `root` → `[]`, no git call.
  2. `baseCommit`: `git merge-base HEAD <ref>`.
  3. In parallel `git diff --name-only --no-renames --relative -z --diff-filter=a <base> --` (changed and deleted), the same with `A` (added), and `git ls-files --others --exclude-standard -z`; keep `isTestPath`. No changed or deleted test → `[]`.
  4. `git -c grep.lineNumber=false -c grep.column=false -c grep.fullName=false -c grep.patternType=basic grep -z --no-color -e '^#### Scenario:' <base> -- openspec/specs`; exit 1 means none. A line is `<base>:<path>\0<heading>`; the capability is the path between `openspec/specs/` and `/spec.md`.
  5. `git show <base>:./<path>` for each changed or deleted test; the current side from disk, `null` when unreadable. Then `changedLinks`.
  6. For the capabilities of the found links `git show <base>:./openspec/specs/<capability>/spec.md`, the current spec and every `openspec/changes/<name>/specs/<capability>/spec.md` except `archive` from disk. Drop a link when `isUpdated` holds for one of its scenarios.
- [ ] **Step 4: Implement `scenariosCommand`** over `execFile('git', …)` with a 64 MiB buffer. No finding prints `superspec-guards: every changed test that names a scenario has a changed scenario`; a finding prints `<capability>: <name> (<paths joined with ", ">)`, scenarios of a shared name joined with ` | `. Exit 0 in both cases; a wrong argument goes to `io.fail` with the usage line; `runPluginCli` already turns a throw into exit 1.
- [ ] **Step 5: See it pass**, same command as step 2. **Step 6: Commit.**

## Task 2.1: Reminder in the session

**Files:** create `lib/scenario-state.mts`, `lib/scenario-guard.mts`, `lib/scenario-guard.test.mts`, `modules/superspec-guards/rules/superspec-scenario.md`, `modules/superspec-guards/tests/integration/scenario-stop.test.mts`; modify `lib/session.types.mts`, `lib/session.mts`, `plugin.mts`, `tool.json`, `tests/unit/shipped-rules.test.mts`, `modules/onboarding/tests/integration/migrate-hooked-rules.test.mts`.

**Interfaces.** Consumes `unmatchedScenarios`, `isTestPath`, `Unmatched`. Produces:

```ts
// session.types.mts
export interface ScenarioState { base: string[]; pending: Unmatched[]; told: string[] }
// GuardState gains `scenarios?: ScenarioState`
readScenarios(value: unknown): ScenarioState | undefined     // scenario-state.mts; undefined: absent or broken
export const SCENARIO_STOP = 'superspec-scenario-unchanged';
scenarioClose(ctx: PluginContext<GuardState>, event: EventPayload): Promise<void>
scenarioAfter(ctx: PluginContext<GuardState>, event: EventPayload): Promise<{ context: string } | null>
export const scenarioStop: Stop<GuardState, true>
```

- [ ] **Step 1: Write the failing unit test** `scenario-guard.test.mts`:

```ts
// The session side of the scenario reminder (spec "Starting point of a session", "Notice after an
// edit", "Block at a turn end"), over a temporary folder and a git that answers from a table.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { EventPayload } from '../../../../hook-runtime/api/lib/handler.types.mts';
import { SCENARIO_STOP, scenarioAfter, scenarioClose, scenarioStop } from './scenario-guard.mts';
import { emptyGuardState, parseGuardState } from './session.mts';
import type { GuardState } from './session.types.mts';

const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const SPEC = '#### Scenario: Cart is cleared\n- **WHEN** x\n- **THEN** y\n';
const TEST = (body: string) => `test('Cart is cleared', () => {\n  ${body}\n});\n`;
const PATH = 'a.test.js';

// A checkout whose base has SPEC and TEST('old()').
function setup({ on = true, fails = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'scenario-guard-'));
  roots.push(root);
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write('openspec/specs/cart/spec.md', SPEC);
  write(PATH, TEST('old()'));
  const calls: string[] = [];
  const answer = (args: string[]): string => {
    if (args[0] === 'merge-base') return 'base\n';
    if (args[0] === 'diff') return args.includes('--diff-filter=a') ? `${PATH}\0` : '';
    if (args.includes('grep')) return `base:openspec/specs/cart/spec.md\0#### Scenario: Cart is cleared\n`;
    if (args[0] === 'show') return args[1]!.endsWith(PATH) ? TEST('old()') : SPEC;
    return '';
  };
  let state: GuardState = emptyGuardState();
  const ctx: any = {
    repoRoot: root,
    agentId: 'main',
    deadline: 10_000,
    signal: new AbortController().signal,
    clock: { now: () => 0 },
    live: () => true,
    stopListed: (name: string) => on && name === SCENARIO_STOP,
    spawn: async (argv: string[]) => {
      calls.push(argv[1]!);
      return { code: fails ? 128 : 0, stdout: answer(argv.slice(1)), truncated: false, timedOut: false };
    },
    session: {
      read: () => state,
      update: async (fn: any) => {
        const result = fn(state, true);
        if (result !== null) state = result.state;
        return result?.value ?? null;
      },
    },
  };
  const close = (type: string) => scenarioClose(ctx, { type, host: 'claude-code', background: 0 } as EventPayload);
  const edited = () =>
    scenarioAfter(ctx, {
      type: 'tool.after',
      host: 'claude-code',
      ok: true,
      tool: { name: 'Edit', kind: 'edit', input: {} },
      files: [PATH],
    });
  const stop = (seen: string[] = []) =>
    scenarioStop.peek(ctx) === null ? null : scenarioStop.next(ctx, true, state, new Set(seen));
  return { write, calls, ctx, close, edited, stop, state: () => state };
}

test('A changed test blocks once and names the scenario and the file', async () => {
  const s = setup();
  await s.close('prompt');
  s.write(PATH, TEST('changed()'));
  await s.close('turn.end');
  const block = s.stop();
  assert.match(block!.line, /`cart` "Cart is cleared", tested in a\.test\.js/);
  assert.match(block!.line, /ask the owner/);
  assert.equal(s.stop([block!.key]), null);
});

test('Resolved before the turn ends', async () => {
  const s = setup();
  await s.close('prompt');
  s.write(PATH, TEST('changed()'));
  s.write('openspec/specs/cart/spec.md', SPEC.replace('y', 'z'));
  await s.close('turn.end');
  assert.equal(s.stop(), null);
});

test('Unmatched before the session began, then changed again', async () => {
  const s = setup();
  s.write(PATH, TEST('earlier()'));
  await s.close('prompt');
  await s.close('turn.end');
  assert.equal(s.stop(), null);
  s.write(PATH, TEST('now()'));
  await s.close('turn.end');
  assert.notEqual(s.stop(), null);
});

test('An edit notice comes once per scenario and does not use up the block', async () => {
  const s = setup();
  await s.close('prompt');
  s.write(PATH, TEST('changed()'));
  assert.match((await s.edited())!.context, /Cart is cleared/);
  s.write(PATH, TEST('changed(2)'));
  assert.equal(await s.edited(), null);
  await s.close('turn.end');
  assert.notEqual(s.stop(), null);
});

test('Stop not switched on: no git call and no state', async () => {
  const s = setup({ on: false });
  await s.close('prompt');
  assert.equal(await s.edited(), null);
  await s.close('turn.end');
  assert.deepEqual(s.calls, []);
  assert.deepEqual(s.state(), emptyGuardState());
});

test('A subagent sets no starting point; git that fails says nothing', async () => {
  const sub = setup();
  sub.ctx.agentId = 'sub';
  await sub.close('prompt');
  assert.deepEqual(sub.calls, []);
  const failing = setup({ fails: true });
  await failing.close('prompt');
  await failing.close('turn.end');
  assert.equal(failing.stop(), null);
});

test('More than five scenarios: five are listed, the rest counted, and all are settled', () => {
  const s = setup();
  const pending = Array.from({ length: 7 }, (_, i) => ({
    key: `k${i}`,
    content: 'c',
    scenarios: [{ capability: 'cart', name: `Case number ${i}` }],
    paths: [PATH],
  }));
  s.ctx.session.read = () => ({ ...emptyGuardState(), scenarios: { base: [], pending, told: [] } });
  const next = (seen: string[]) => scenarioStop.next(s.ctx, true, s.ctx.session.read(), new Set(seen));
  const block = next([]);
  assert.match(block!.line, /Case number 4/);
  assert.doesNotMatch(block!.line, /Case number 5/);
  assert.match(block!.line, /and 2 more: node \.agents\/harness\/superspec-guards\/cli\.mjs scenarios/);
  assert.equal(next([block!.key]), null);
});

test('A broken part of the slot is dropped alone', () => {
  const slot = { changes: ['add-x'], applied: true };
  assert.deepEqual(parseGuardState({ ...slot, scenarios: { base: 1 } }), slot);
  const scenarios = { base: ['a:b'], pending: [], told: [] };
  assert.deepEqual(parseGuardState({ ...slot, scenarios }), { ...slot, scenarios });
});
```

- [ ] **Step 2: Write the failing integration test** `scenario-stop.test.mts`:

```ts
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
```

- [ ] **Step 3: See both fail** (module not found; no block).
- [ ] **Step 4: Implement `scenario-guard.mts`** by design decisions 7 to 10.
  - The runner calls `ctx.spawn(['git', ...args])` in `ctx.repoRoot` with `GIT_OPTIONAL_LOCKS=0`, `timeoutMs` the smaller of 2000 and `deadline - 1000 - now`, `maxBytes` 8 MiB and `ctx.signal`; it throws when no time is left or `ctx.live()` is false. No `spawn` or any throw means "not checked".
  - `scenarioClose` returns unless `agentId` is `main` and the stop is listed. No `scenarios` part: check and store `{ base, pending: [], told: [] }`, with every finding in `base`, not at all when not checked. Else, only at `turn.end` with `background === 0`, store `pending`: the findings whose `<key>:<content>` is not in `base`, none when not checked.
  - `scenarioAfter` needs an edit call with `ok: true`, a test path in `files`, the stop listed and a `scenarios` part. It names the findings that are not in `base` or `told` and touch an edited file, and adds their keys to `told`.
  - Writes go through `ctx.session.update`; it returns `null` when the part is unchanged or the lock is not owned.
  - `scenarioStop.next` takes the findings of `pending` whose key is in no earlier record; the record's key is all their keys joined with a space, those the text only counts included.

  The texts, exactly:

```ts
const ASK =
  "If the behaviour changed, update the scenario in the same commit: in the open change's delta spec, else in `openspec/specs/`. If the test may be the wrong one, ask the owner which of the two holds.";

export const EDIT_NOTICE = (items: Unmatched[]): string =>
  `superspec-guards: this edit changed a test that names an OpenSpec scenario, and the scenario is as before:\n${listed(items)}\n${ASK} If the scenario still holds, go on.`;

export const SCENARIO_LINE = (items: Unmatched[]): string =>
  `Tests changed in this session, and the OpenSpec scenarios they name did not:\n${listed(items)}\n${ASK} If a scenario still holds as written, say so and why, then end your turn; the next stop is not blocked for it.`;
```

  `nameOf` gives `` `<capability>` "<name>" ``, several joined with ` or `; `SHOWN` is 5; `LIST_COMMAND` is `node .agents/harness/superspec-guards/cli.mjs scenarios`.
- [ ] **Step 5: Wire it.** `parseGuardState` adds `scenarios` when `readScenarios` returns one. In `plugin.mts` add the stop next to the finalize stop; `after` joins the child guard's notice and the scenario notice with a blank line; `close` awaits `childClose`, then `scenarioClose`. Set `tool.json` to `0.2.0`. Write the rule file:

```markdown
---
pointer: "A test that names an OpenSpec scenario changes together with that scenario, or the owner rules which one holds"
skills: ["openspec-apply-change"]
stops: ["superspec-scenario-unchanged"]
---

A test names an OpenSpec scenario when its title is the scenario's name, alone or followed by `: ` and a
detail, when its function name has the same words, or when a comment `Scenario: <name>` stands above it.
Name a new test after the scenario it proves.

When you change such a test and the behaviour it checks changes with it, update the scenario in the same
commit. When the scenario is right and the test may be wrong, ask the owner which one holds. When only
the form of the test changed, the scenario stays: say so where the change is described.
```

- [ ] **Step 6: Follow the new rule in the other tests.**
  - `tests/unit/shipped-rules.test.mts`: add the stop to `STOPS`, the rule to the exact list and to the stop-gated names. Rename the test `this repository enables shipped rules …` to `this repository enables the rules its installed tools ship and keeps no copy of a shipped rule`, and compare the enabled names with the `rules/*.md` files under `.agents/harness/*/`.
  - `migrate-hooked-rules.test.mts`: leave `superspec-scenario.md` out of the seven rules 0.17 shipped.
- [ ] **Step 7: See all pass:** `pnpm run test:unit`, then `node scripts/build.mts` and the two integration files of this module plus the migration test with the command of 1.2 step 2. **Step 8: Commit.**

## Task 3.1: Skill, setup and module docs

**Files:** create `modules/superspec-guards/skills/agent-harness-superspec-guards/references/scenario-reminder.md`; modify that skill's `SKILL.md`, `modules/superspec-guards/tests/unit/agent-harness-superspec-guards.test.mts`, `modules/superspec-guards/module.json`, `modules/superspec-guards/AGENTS.md`, `modules/onboarding/skills/harness-setup/references/superspec-guards.md`, `modules/onboarding/skills/harness-audit/references/setup-modules.md`, `README.md`.

- [ ] **Step 1: Extend the skill's test:** the text list also holds `node .agents/harness/superspec-guards/cli.mjs scenarios`, `superspec-scenario-unchanged` and `references/scenario-reminder.md`. See it fail.
- [ ] **Step 2: `SKILL.md`.** Description: `… a missing finalize receipt or for a test that changed without its OpenSpec scenario, when a second writable …`. Name the reminder in the introduction. The settings example lists both rules and both stops. The table gains `superspec-scenario` ("Asks for the scenario a changed test names, in the same commit"; needs "OpenSpec; stop `superspec-scenario-unchanged`"). After the switch-on paragraph's first sentence say that this stop needs only `openspec/specs/`, whatever schema the repository uses. Before "Writable-child guard" add:

```markdown
## Scenario reminder

With `superspec-scenario-unchanged` switched on, the plug-in compares the checkout with the merge base of the
default branch: a test that names an OpenSpec scenario changed, and the scenario did not. A notice after the edit
names both, and one turn end is blocked for each such scenario. Update the scenario in the same commit, ask the
owner when the test may be the wrong one, or say why the scenario still holds. How a test names a scenario, what
counts as an update and what the reminder does not see are in
[references/scenario-reminder.md](references/scenario-reminder.md).

`node .agents/harness/superspec-guards/cli.mjs scenarios [--base REF]` lists them for the whole branch, also with
the stop off.
```

- [ ] **Step 3: The reference:**

```markdown
# Scenario reminder

## How a test names a scenario

The words of the test's name equal the words of a `#### Scenario:` heading under `openspec/specs/`; letter case,
quotes and punctuation do not count. The name is one of:

- the title of a call such as `test`, `it`, `describe`, `t.Run` or `@DisplayName`, all of it or the part before the first `: `;
- the name of a function or method, in snake case or camel case, a leading `test` left out;
- a comment `Scenario: <name>` directly above the test, over its annotations or decorators.

A file is a test by its path: a folder such as `test`, `tests`, `__tests__`, `spec` or `e2e`, or a file name such as
`*.test.*`, `*_test.*`, `test_*` or `*Test.java`. A scenario name of one word links nothing. A name that several
capabilities share stands for all of them, and an update of one is enough.

## What counts

- **Changed test:** its text differs from the merge base with the default branch, or it is gone. Indentation, a move
  to another file and an added test do not count. A group such as `describe` that carries the name counts as one
  test, so a test added inside it is a change.
- **Updated scenario:** its text in `openspec/specs/` differs from the merge base, or an open change's delta
  modifies its requirement with another text for it, or removes the requirement.
- **When it speaks:** what was already so when the session began is left out until the test changes again. Each
  scenario is named by one edit notice and blocks one turn end in a session, also when a long list only counts it.
  Only the main agent is blocked.

## What it does not see

- whether the test and the scenario really disagree: it asks, and the answer is a judgement;
- a test that names no scenario, a scenario that is new on the branch, and a change in a helper or fixture the test calls;
- a change below a line inside the test that is indented less than the test, such as text in a template literal;
- a test named on a line of more than 1000 characters;
- an annotation over several lines, or with parentheses nested more than two deep: put the name in a comment there;
- a scenario of an OpenSpec store outside the checkout, and a subagent's edits in another worktree;
- anything when git fails or takes too long; the `scenarios` command reports such an error.

## Counting

A blocked turn end is a `harness.rule` record with `rule` `superspec-scenario`, `moment` `stop` and `outcome`
`blocked`. It counts turn ends, not scenarios: one block can name several. The edit notice sends nothing.
```

- [ ] **Step 4: The other files.** `module.json`: description "… the OpenSpec stop reminder, the scenario reminder and the writable-child guard.", `specs` gains `scenario-update-reminder`. `AGENTS.md` of the module names the reminder and both rules above the generated block; then `node scripts/modules.mts map`. The setup reference names the reminder and both rules, shows both in the settings, says that `superspec-scenario-unchanged` needs `openspec/specs/` and tests that name their scenarios, and removes both stops under "Remove". The audit table's row adds "or a test changed without its OpenSpec scenario"; the `README.md` row adds "a test from drifting off its scenario".
- [ ] **Step 5: See it pass:** `pnpm run test:unit`, `pnpm run check:modules`, `node scripts/skills.mts validate`, `node scripts/skills.mts scan`. **Step 6: Commit.**

## Task 3.2: `task-run`

**Files:** modify `modules/execution/skills/task-run/SKILL.md`; test `modules/execution/tests/integration/task-run.test.mts`.

- [ ] **Step 1: Write the failing test** before `Step results are gone`:

```ts
test('Changed test before the pull request: the implement phase checks its scenario first', async () => {
  const implement = await section('Implement');
  assertOrder(implement, 'superspec-guards/cli.mjs scenarios', '**One branch, one pull request.**');
  for (const text of ['where it is installed', 'in the same commit', 'Decided without you', 'ask the owner'])
    assert.ok(implement.includes(text), text);
});
```

- [ ] **Step 2: See it fail.** `node --import ./tests/support/isolate-home.mts --test modules/execution/tests/integration/task-run.test.mts`
- [ ] **Step 3: Add the paragraph** before "**One branch, one pull request.**":

```markdown
**Scenarios of changed tests.** Before the pull request, and before each push that changes a test, run `node .agents/harness/superspec-guards/cli.mjs scenarios` where it is installed; without it, or when it fails, look up the scenario each changed test names yourself. For every scenario listed, update it in the same commit, or list under "Decided without you" why it still holds, which puts it in the pull request; when the test may be the wrong one, ask the owner.
```

- [ ] **Step 4: See it pass**, the 85-line test included. **Step 5: Commit.**

## Task 4.1: Whole change

- [ ] `pnpm run check` passes; it runs the build, the scan, the module check, typecheck, lint, all tests and the contract check. The contract fingerprint must not change.
- [ ] `claude plugin validate .` and `openspec validate keep-scenario-with-test` pass.
- [ ] `node dist/skills/harness-setup/assets/superspec-guards/cli.mjs scenarios --repo .` runs on this branch; update each scenario it lists, or note under "Decided without you" why it holds.
