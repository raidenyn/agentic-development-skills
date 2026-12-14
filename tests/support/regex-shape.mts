// Static shape check for separator-crossing prefixes (design D2). A gate or command that starts
// with a command-position anchor `(?:^|[<separators>])` is tried at every separator of the input,
// so any `*`, `+` or `{n,}` repeat after the anchor whose atom can match a separator scans on
// through the following separators and the whole match grows with the square of the input.
//
// The check parses the source far enough for that (groups, alternatives, classes with negation and
// ranges, escapes and quantifiers) and reports every such repeat. The one branch whose characters
// do not count is the exact substitution branch: a literal `$(`, a class excluding every separator
// and `)`, and the closing `)`. It cannot run past the next `(` or `)`, so it cannot reach another
// start; nothing looser is accepted, and a backtick branch is not a substitution (a backtick is an
// anchor separator itself).
//
// What the parser cannot read is reported as it stands, never passed: the escapes `\x`, `\u`, `\c`,
// `\p`, `\P`, `\k` and backreferences, the classes `[]` and `[^]`, and an unbounded group that holds the anchor.
const SUB_BRANCH = '\\$\\([^;&|\\n()`]*\\)';
// One escape or one empty class; matching escapes whole keeps `\\x` and `\[\]` out of it.
const TOKEN = /\\.|\[\^?\]/g;
const UNREADABLE = /^(\\[xucpPk1-9]|\[)/;
const BRACED_QUANTIFIER = /^\{(\d+)(?:,(\d*))?\}/;

export interface ShapeReport {
  repeat: string;
  index: number;
}

interface Quantifier {
  end: number;
  unbounded: boolean;
}

interface Node {
  kind: 'group' | 'class' | 'escape' | 'literal' | 'dot';
  start: number;
  end: number;
  text: string;
  branches: Node[][];
  quantifier?: Quantifier;
}

interface Anchor {
  end: number;
  separators: ReadonlySet<string>;
}

interface Parser {
  source: string;
  at: number;
}

interface ClassPiece {
  char?: string;
  next: number;
  test: (char: string) => boolean;
}

const ESCAPE_TESTS: Readonly<Record<string, (char: string) => boolean>> = {
  s: (char) => /\s/.test(char),
  S: (char) => !/\s/.test(char),
  w: (char) => /\w/.test(char),
  W: (char) => !/\w/.test(char),
  d: (char) => /[0-9]/.test(char),
  D: (char) => !/[0-9]/.test(char),
  n: (char) => char === '\n',
  r: (char) => char === '\r',
  t: (char) => char === '\t',
};

const ESCAPE_CHARS: Readonly<Record<string, string>> = { n: '\n', r: '\r', t: '\t', f: '\f', v: '\v' };

/**
 * Reports every `*`, `+` or `{n,}` repeat after the pattern's command-position anchor whose atom
 * can match one of the anchor's separators or `\n`, in source order. A pattern with no anchor, or
 * no such repeat, reports nothing.
 */
export function shapeReports(source: string): ShapeReport[] {
  const branches = parseAlternation({ source, at: 0 });
  const anchor = findAnchor(branches);
  if (!anchor) return [];
  const separators = new Set([...anchor.separators, '\n']);
  const reports: ShapeReport[] = unreadable(source);
  collectReports(branches, { end: anchor.end, separators }, source, reports);
  return reports.sort((a, b) => a.index - b.index);
}

function unreadable(source: string): ShapeReport[] {
  return [...source.matchAll(TOKEN)]
    .filter((token) => UNREADABLE.test(token[0]))
    .map((token) => ({ index: token.index, repeat: token[0] }));
}

/**
 * Whether the source has the command-position anchor `shapeReports` recognises, so a caller that
 * expects one can fail closed: a gate written as `(?:^|[;&|]|\n)` starts like the anchor but finds
 * no anchor at all, and `shapeReports` then reports nothing.
 */
export function hasAnchor(source: string): boolean {
  return findAnchor(parseAlternation({ source, at: 0 })) !== undefined;
}

function createNode(kind: Node['kind'], start: number, end: number, text: string, branches: Node[][] = []): Node {
  return { kind, start, end, text, branches };
}

function parseAlternation(parser: Parser): Node[][] {
  const branches = [parseSequence(parser)];
  while (parser.source[parser.at] === '|') {
    parser.at += 1;
    branches.push(parseSequence(parser));
  }
  return branches;
}

function parseSequence(parser: Parser): Node[] {
  const nodes: Node[] = [];
  for (let term = parseTerm(parser); term !== undefined; term = parseTerm(parser)) nodes.push(term);
  return nodes;
}

function parseTerm(parser: Parser): Node | undefined {
  const atom = parseAtom(parser);
  if (!atom) return undefined;
  const quantifier = parseQuantifier(parser);
  if (quantifier) atom.quantifier = quantifier;
  return atom;
}

function parseAtom(parser: Parser): Node | undefined {
  const { source } = parser;
  const at = parser.at;
  const char = source[at];
  if (char === undefined || char === ')' || char === '|') return undefined;
  if (char === '(') return parseGroup(parser);
  if (char === '[') return parseClass(parser);
  if (char === '\\') return parseEscape(parser);
  parser.at = at + 1;
  return createNode(char === '.' ? 'dot' : 'literal', at, at + 1, char);
}

function parseEscape(parser: Parser): Node {
  const start = parser.at;
  parser.at = Math.min(start + 2, parser.source.length);
  return createNode('escape', start, parser.at, parser.source.slice(start, parser.at));
}

function parseGroup(parser: Parser): Node {
  const start = parser.at;
  parser.at = groupBodyStart(parser.source, start);
  const branches = parseAlternation(parser);
  if (parser.source[parser.at] === ')') parser.at += 1;
  return createNode('group', start, parser.at, '', branches);
}

/** Skips the prefix of `(?:`, `(?=`, `(?!`, `(?<=`, `(?<!` and `(?<name>`. */
function groupBodyStart(source: string, start: number): number {
  if (source[start + 1] !== '?') return start + 1;
  const flag = source[start + 2];
  if (flag === '=' || flag === '!') return start + 3;
  if (flag !== '<') return start + 3;
  if (source[start + 3] === '=' || source[start + 3] === '!') return start + 4;
  const close = source.indexOf('>', start + 3);
  return close === -1 ? start + 3 : close + 1;
}

function parseClass(parser: Parser): Node {
  const start = parser.at;
  const { source } = parser;
  let at = source[start + 1] === '^' ? start + 2 : start + 1;
  if (source[at] === ']') at += 1;
  while (at < source.length && source[at] !== ']') at = source[at] === '\\' ? at + 2 : at + 1;
  parser.at = Math.min(at + 1, source.length);
  return createNode('class', start, parser.at, source.slice(start, parser.at));
}

function parseQuantifier(parser: Parser): Quantifier | undefined {
  const { source } = parser;
  const at = parser.at;
  const char = source[at];
  if (char === '*' || char === '+') return consume(parser, at + 1, true);
  if (char === '?') return consume(parser, at + 1, false);
  if (char !== '{') return undefined;
  const match = BRACED_QUANTIFIER.exec(source.slice(at));
  if (!match) return undefined;
  return consume(parser, at + match[0].length, match[2] === '');
}

function consume(parser: Parser, end: number, unbounded: boolean): Quantifier {
  parser.at = end;
  return { end, unbounded };
}

function findAnchor(branches: Node[][]): Anchor | undefined {
  for (const branch of branches) {
    for (const node of branch) {
      const anchor = anchorOf(node) ?? findAnchor(node.branches);
      if (anchor) return anchor;
    }
  }
  return undefined;
}

function anchorOf(node: Node): Anchor | undefined {
  if (node.kind !== 'group' || node.branches.length !== 2) return undefined;
  const [caret, separator] = node.branches;
  if (!isCaret(caret) || separator.length !== 1 || separator[0].kind !== 'class') return undefined;
  if (separator[0].text[1] === '^') return undefined;
  return { end: node.end, separators: classSeparators(separator[0].text) };
}

function isCaret(branch: Node[]): boolean {
  return branch.length === 1 && branch[0].kind === 'literal' && branch[0].text === '^';
}

function classSeparators(source: string): Set<string> {
  const separators = new Set<string>();
  const body = source.slice(1, -1);
  for (let at = 0; at < body.length; ) {
    const piece = classPiece(body, at);
    if (piece.char !== undefined) separators.add(piece.char);
    at = piece.next;
  }
  return separators;
}

function collectReports(branches: Node[][], anchor: Anchor, source: string, reports: ShapeReport[]): void {
  for (const branch of branches) {
    for (const node of branch) {
      const quantifier = node.quantifier;
      if (quantifier?.unbounded && crosses(node, anchor, source)) {
        reports.push({ index: node.start, repeat: source.slice(node.start, quantifier.end) });
      }
      collectReports(node.branches, anchor, source, reports);
    }
  }
}

/** An atom after the anchor that can take a separator, or a group that holds the anchor itself. */
function crosses(node: Node, anchor: Anchor, source: string): boolean {
  if (node.start >= anchor.end) return matchesAny(node, anchor.separators, source);
  return node.end > anchor.end;
}

function matchesAny(node: Node, targets: ReadonlySet<string>, source: string): boolean {
  for (const char of targets) {
    if (matchesChar(node, char, source)) return true;
  }
  return false;
}

function matchesChar(node: Node, char: string, source: string): boolean {
  switch (node.kind) {
    case 'group':
      return branchMatches(node.branches, char, source);
    case 'class':
      return classMatches(node.text, char);
    case 'escape':
      return escapeMatches(node.text, char);
    case 'dot':
      return char !== '\n' && char !== '\r';
    case 'literal':
      return node.text === char;
  }
}

function branchMatches(branches: Node[][], char: string, source: string): boolean {
  return branches.some(
    (branch) => !isSubBranch(branch, source) && branch.some((node) => matchesChar(node, char, source)),
  );
}

/** True only for the exact allowed branch: `\$\(` then a class excluding separators and `)` then `\)`. */
function isSubBranch(branch: Node[], source: string): boolean {
  if (branch.length === 0) return false;
  return source.slice(branch[0].start, branch[branch.length - 1].end) === SUB_BRANCH;
}

function escapeMatches(text: string, char: string): boolean {
  const kind = text[1] ?? '';
  const test = ESCAPE_TESTS[kind];
  if (test) return test(char);
  if (kind === '' || 'bB0123456789'.includes(kind)) return false;
  return char === kind;
}

function classMatches(source: string, char: string): boolean {
  const body = source.slice(1, -1);
  const negated = body.startsWith('^');
  const hit = bodyMatches(negated ? body.slice(1) : body, char);
  return negated ? !hit : hit;
}

function bodyMatches(body: string, char: string): boolean {
  let at = 0;
  while (at < body.length) {
    const low = classPiece(body, at);
    if (isRangeStart(body, low)) {
      const high = classPiece(body, low.next + 1);
      if (inRange(char, low.char, high.char)) return true;
      at = high.next;
      continue;
    }
    if (low.test(char)) return true;
    at = low.next;
  }
  return false;
}

function isRangeStart(body: string, low: ClassPiece): boolean {
  return low.char !== undefined && body[low.next] === '-' && low.next + 1 < body.length;
}

function inRange(char: string, low?: string, high?: string): boolean {
  return low !== undefined && high !== undefined && char >= low && char <= high;
}

function classPiece(body: string, at: number): ClassPiece {
  const char = body[at];
  if (char !== '\\') return { char, next: at + 1, test: (candidate) => candidate === char };
  const escapeText = body.slice(at, at + 2);
  return { char: escapeChar(escapeText), next: at + 2, test: (candidate) => escapeMatches(escapeText, candidate) };
}

function escapeChar(text: string): string | undefined {
  const kind = text[1] ?? '';
  if (kind === '') return undefined;
  if (ESCAPE_CHARS[kind] !== undefined) return ESCAPE_CHARS[kind];
  return ESCAPE_TESTS[kind] || 'bB0123456789'.includes(kind) ? undefined : kind;
}
