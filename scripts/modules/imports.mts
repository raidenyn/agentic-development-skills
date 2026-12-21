// The import rule: a module's files import other modules only through declared uses and offered api files.
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import type { Finding } from './finding.types.mts';
import type { ModuleSet } from './manifest.types.mts';
import { MODULES_DIR } from './manifest.mts';

interface Token {
  kind: 'word' | 'string' | 'punct';
  text: string;
}

const WORD = /[A-Za-z_$][\w$]*/y;
const NUMBER = /\d[\w.]*/y;

function skipComment(src: string, i: number): number {
  if (src.startsWith('//', i)) {
    const end = src.indexOf('\n', i);
    return end < 0 ? src.length : end;
  }
  const end = src.indexOf('*/', i + 2);
  return end < 0 ? src.length : end + 2;
}

// Returns the index just past the closing delimiter, honouring backslash escapes.
function skipQuoted(src: string, i: number, quote: string): number {
  let j = i + 1;
  while (j < src.length && src[j] !== quote) {
    j += src[j] === '\\' ? 2 : 1;
  }
  return j + 1;
}

function skipRegex(src: string, i: number): number {
  let j = i + 1;
  let inClass = false;
  while (j < src.length && src[j] !== '\n') {
    const c = src[j];
    if (c === '\\') {
      j += 2;
      continue;
    }
    if (c === '/' && !inClass) break;
    if (c === '[') inClass = true;
    if (c === ']') inClass = false;
    j += 1;
  }
  return j + 1;
}

// A slash starts a regular expression unless it follows a value: a word, a string, `)` or `]`.
function regexAllowed(prev: Token | undefined): boolean {
  if (!prev) return true;
  if (prev.kind === 'punct') return prev.text !== ')' && prev.text !== ']';
  return prev.kind === 'word' && ['return', 'typeof', 'case', 'in', 'of', 'void'].includes(prev.text);
}

function matchAt(re: RegExp, src: string, i: number): string | null {
  re.lastIndex = i;
  return re.exec(src)?.[0] ?? null;
}

// Reads one token at `i`, or skips non-tokens; returns the next index.
function step(src: string, i: number, tokens: Token[]): number {
  const c = src[i]!;
  if (/\s/.test(c)) return i + 1;
  if (src.startsWith('//', i) || src.startsWith('/*', i)) return skipComment(src, i);
  if (c === "'" || c === '"') {
    const end = skipQuoted(src, i, c);
    tokens.push({ kind: 'string', text: src.slice(i + 1, end - 1) });
    return end;
  }
  if (c === '`') return skipQuoted(src, i, '`');
  if (c === '/' && regexAllowed(tokens.at(-1))) return skipRegex(src, i);
  const word = matchAt(WORD, src, i) ?? matchAt(NUMBER, src, i);
  if (word) {
    tokens.push({ kind: 'word', text: word });
    return i + word.length;
  }
  tokens.push({ kind: 'punct', text: c });
  return i + 1;
}

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) i = step(src, i, tokens);
  return tokens;
}

function isWord(t: Token | undefined, text: string): boolean {
  return t?.kind === 'word' && t.text === text;
}

// The specifier a token starts, if any: `from '<s>'`, `import '<s>'` or `import('<s>')`.
function specifierAt(tokens: Token[], i: number): string | null {
  const next = tokens[i + 1];
  if ((isWord(tokens[i], 'from') || isWord(tokens[i], 'import')) && next?.kind === 'string') return next.text;
  const arg = tokens[i + 2];
  const isCall = isWord(tokens[i], 'import') && next?.text === '(' && arg?.kind === 'string';
  return isCall && tokens[i + 3]?.text === ')' ? arg.text : null;
}

export function specifiers(source: string): string[] {
  const tokens = tokenize(source);
  const found: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const spec = specifierAt(tokens, i);
    if (spec !== null) found.push(spec.replace(/[?#].*$/s, ''));
  }
  return found;
}

export function moduleOf(set: ModuleSet, rel: string): string | null {
  const [top, name] = rel.split('/');
  return top === MODULES_DIR && name !== undefined && set.modules.has(name) ? name : null;
}

function mtsFiles(root: string, rel: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
    const child = posix.join(rel, entry.name);
    if (entry.isDirectory()) out.push(...mtsFiles(root, child));
    else if (entry.name.endsWith('.mts')) out.push(child);
  }
  return out;
}

function resolve(file: string, spec: string): string | null {
  if (spec.includes('\\') || !(spec.startsWith('./') || spec.startsWith('../'))) return null;
  return posix.normalize(posix.join(posix.dirname(file), spec));
}

function checkSupportImport(own: string, file: string, target: string): Finding[] {
  const fromTests = file.endsWith('.test.mts') || file.startsWith(`${MODULES_DIR}/${own}/tests/`);
  return fromTests ? [] : [{ rule: 'import', file, target, module: 'tests/support' }];
}

function checkModuleImport(set: ModuleSet, own: string, file: string, target: string): Finding[] {
  const dest = target.split('/')[1]!;
  if (dest === own) return [];
  if (!set.modules.get(own)!.uses.includes(dest)) return [{ rule: 'import', file, target, module: dest }];
  const api = set.modules.get(dest)?.offers.api ?? [];
  const prefix = `${MODULES_DIR}/${dest}/api/`;
  const offered = target.startsWith(prefix) && api.includes(target.slice(prefix.length));
  return offered ? [] : [{ rule: 'api', file, target, module: dest }];
}

function checkTarget(set: ModuleSet, own: string, file: string, target: string): Finding[] {
  if (target.startsWith('scripts/')) return [{ rule: 'import', file, target, module: 'scripts' }];
  if (target.startsWith('tests/support/')) return checkSupportImport(own, file, target);
  if (target.startsWith(`${MODULES_DIR}/`)) return checkModuleImport(set, own, file, target);
  return [];
}

function checkFile(set: ModuleSet, own: string, file: string): Finding[] {
  const source = readFileSync(join(set.root, file), 'utf8');
  const findings: Finding[] = [];
  for (const spec of specifiers(source)) {
    const target = resolve(file, spec);
    if (target !== null) findings.push(...checkTarget(set, own, file, target));
  }
  return findings;
}

export function checkImports(set: ModuleSet): Finding[] {
  const findings: Finding[] = [];
  for (const own of [...set.modules.keys()].sort()) {
    for (const file of mtsFiles(set.root, `${MODULES_DIR}/${own}`).sort()) {
      findings.push(...checkFile(set, own, file));
    }
  }
  return findings;
}
