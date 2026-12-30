// Which tests name an OpenSpec scenario, and which of those tests changed (spec "A test names its
// scenario", "Changed tests of a scenario"). Pure text work: no file, no git, no language parser.
import { createHash } from 'node:crypto';
import type { Scenario, TestChange, Unmatched } from './scenario-links.types.mts';

const MIN_WORDS = 2;
const KEY_LENGTH = 12;
// A longer line, as in a minified file, names no test: some expressions take quadratic time on it.
const MAX_LINE = 1000;

// The folders and file names test runners use by default.
const TEST_DIR = /(?:^|\/)(?:tests?|__tests__|specs?|e2e)\//;
const TEST_FILE = /(?:[._-](?:test|spec)s?\.[^./]+|(?:^|\/)test_[^/]*\.[^./]+|(?:Tests?|Spec|IT)\.[^./]+)$/;

/** Whether a repository path is a test by its folder or file name; nothing under `openspec/` is one. */
export const isTestPath = (path: string): boolean =>
  !path.startsWith('openspec/') && (TEST_DIR.test(path) || TEST_FILE.test(path));

/** A scenario name, a test title or an identifier as lower-case words. */
export const words = (text: string): string =>
  text
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .toLowerCase()
    .replace(/\\?['’`"]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const digest = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, KEY_LENGTH);

/** The scenarios of one spec text, each with the lines up to the next heading of its level or above. */
export function scenariosOf(capability: string, text: string): Scenario[] {
  const found: Scenario[] = [];
  let requirement = '';
  let open: { name: string; lines: string[] } | null = null;
  const close = () => {
    if (open !== null) found.push({ capability, requirement, name: open.name, text: open.lines.join('\n').trim() });
    open = null;
  };
  for (const line of text.split(/\r?\n/)) {
    const heading = /^(#{1,4})\s+(.*?)\s*$/.exec(line);
    if (heading === null) {
      (open as { lines: string[] } | null)?.lines.push(line.trimEnd());
      continue;
    }
    close();
    const scenario = /^Scenario:\s*(.+)$/.exec(heading[2]!);
    if (heading[1] === '####' && scenario !== null) open = { name: scenario[1]!, lines: [] };
    else if (heading[1] === '###') requirement = words(heading[2]!);
  }
  close();
  return found;
}

// A call by its name, with type arguments and a table before the title: `it.each<Row>(rows)('title'`.
const CALL =
  /(?:^|[^\w$])(?:test|it|describe|context|specify|scenario|run|DisplayName)(?:\.\w+)*(?:<[^()]*>)?(?:\((?:[^()]|\([^()]*\))*\))?\(\s*(['"`])((?:\\.|(?!\1)[^\\])+)\1/i;
const OPEN_CALL =
  /(?:^|[^\w$])(?:test|it|describe|context|specify|scenario|run)(?:\.\w+)*(?:<[^()]*>)?(?:\((?:[^()]|\([^()]*\))*\))?\(\s*$/i;
// A call without parentheses, as in RSpec or ExUnit: `it 'title' do`.
const BARE_CALL =
  /^\s*(?:test|it|describe|context|specify|scenario)\s+(['"])((?:\\.|(?!\1)[^\\])+)\1(?=\s*(?:,|do\b|\{))/;
// The title after a table over several lines: `])('title', ...`, or on the line below `])(`.
const EACH_END = /^\s*[\])`]+\(\s*(['"`])((?:\\.|(?!\1)[^\\])+)\1/;
const EACH_OPEN = /^\s*[\])`]+\(\s*$/;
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
  const open = OPEN_CALL.test(line) || EACH_OPEN.test(line);
  const call = CALL.exec(line) ?? BARE_CALL.exec(line) ?? (open ? FIRST_STRING.exec(lines[at + 1] ?? '') : null);
  if (call !== null) return titleKeys(call[2]!);
  const row = EACH_END.exec(line);
  if (row !== null) return titleKeys(row[2]!);
  const named = FUNCTION.exec(line) ?? METHOD.exec(line);
  return named === null ? [] : titleKeys(named[1]!);
}

const indentOf = (line: string): number => line.length - line.trimStart().length;
const isBlank = (line: string): boolean => line.trim() === '';

// The last line of the block that starts at `at`: every blank or deeper line, over a line of the same
// indent that only opens the body (`{`, `) {`, `):`, `])(`), and the line that closes it.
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
    if (!/[{:(]\s*$/.test(line)) break;
  }
  return end;
}

// Where the block of a named line starts: at the line, or for the end of a table at the line that opens it.
function blockStart(lines: string[], at: number): number {
  if (!EACH_END.test(lines[at]!) && !EACH_OPEN.test(lines[at]!)) return at;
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

/** The tests of a file by the scenario words they name, only for `known` words. */
export function testBlocks(text: string, known: ReadonlySet<string>): Map<string, string[]> {
  const lines = text.split(/\r?\n/);
  const blocks = new Map<string, string[]>();
  const add = (key: string, at: number) => {
    if (known.has(key)) blocks.set(key, [...(blocks.get(key) ?? []), blockText(lines, at)]);
  };
  for (let at = 0; at < lines.length; at++) {
    if (lines[at]!.length > MAX_LINE) continue;
    const marker = MARKER.exec(lines[at]!);
    if (marker === null) {
      for (const key of titlesAt(lines, at)) add(key, at);
      continue;
    }
    const next = lines.findIndex((line, i) => i > at && !COMMENT.test(line));
    if (next !== -1) add(words(marker[1]!), next);
  }
  return blocks;
}

/** The scenarios by the words a test names them with; a name of one word links nothing. */
export function byWords(scenarios: Scenario[]): Map<string, Scenario[]> {
  const found = new Map<string, Scenario[]>();
  for (const scenario of scenarios) {
    const key = words(scenario.name);
    if (key.split(' ').length >= MIN_WORDS) found.set(key, [...(found.get(key) ?? []), scenario]);
  }
  return found;
}

// The blocks of `from` that `other` does not have.
const missing = (from: string[], other: string[]): string[] => from.filter((block) => !other.includes(block));

type Side = Map<string, { blocks: string[]; paths: Set<string> }>;

function collect(changes: TestChange[], side: 'before' | 'after', known: ReadonlySet<string>): Side {
  const all: Side = new Map();
  for (const change of changes) {
    for (const [key, blocks] of testBlocks(change[side] ?? '', known)) {
      const entry = all.get(key) ?? { blocks: [], paths: new Set<string>() };
      entry.blocks.push(...blocks);
      entry.paths.add(change.path);
      all.set(key, entry);
    }
  }
  return all;
}

/** The scenarios some test of which was changed or removed, whatever happened to the scenario. */
export function changedLinks(changes: TestChange[], scenarios: Map<string, Scenario[]>): Unmatched[] {
  const known = new Set(scenarios.keys());
  const before = collect(changes, 'before', known);
  const after = collect(changes, 'after', known);
  const found: Unmatched[] = [];
  for (const [key, was] of before) {
    const now = after.get(key)?.blocks ?? [];
    const gone = missing(was.blocks, now);
    if (gone.length === 0) continue;
    const added = missing(now, was.blocks);
    found.push({
      key: digest(key),
      content: digest([...gone.sort(), '', ...added.sort()].join('\0')),
      scenarios: scenarios.get(key)!.map(({ capability, name }) => ({ capability, name })),
      paths: [...was.paths].sort(),
    });
  }
  return found.sort((a, b) => (a.key < b.key ? -1 : 1));
}

// A delta spec's text by its `## <KIND> Requirements` section.
function deltaSection(text: string, kind: string): string {
  const parts = text.split(/^## /m);
  return parts.filter((part) => part.startsWith(`${kind} Requirements`)).join('\n## ');
}

const same = (a: string, b: string): boolean => a.replace(/\s+/g, ' ') === b.replace(/\s+/g, ' ');
const holds = (list: Scenario[], scenario: Scenario): boolean =>
  list.some((other) => words(other.name) === words(scenario.name) && same(other.text, scenario.text));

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
