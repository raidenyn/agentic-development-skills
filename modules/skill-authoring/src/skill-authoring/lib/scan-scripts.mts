// What the rules read in a bundled script: its language, its code without whole-line comments, commands
// that fetch and run, credential reads and the capabilities it shows. Every pattern holds a RegExp
// construct inside the text it looks for, so that this file does not match its own rules.
import { extname } from 'node:path';

import { joinContinuations } from './scan-text.mts';
import type { Language, Level, RuleFinding, Shown, SourceLine } from './scan.types.mts';

const EXTENSIONS: Record<string, Language | 'other'> = {
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'javascript',
  '.ts': 'javascript',
  '.mts': 'javascript',
  '.cts': 'javascript',
  '.tsx': 'javascript',
  '.sh': 'shell',
  '.bash': 'shell',
  '.zsh': 'shell',
  '.ksh': 'shell',
  '.py': 'python',
};
const OTHER_PROGRAMS = new Set(
  '.rb .pl .php .lua .ps1 .bat .cmd .exe .dll .so .dylib .node .wasm .jar .pyc'.split(' '),
);
const INTERPRETERS: Record<string, Language> = {
  node: 'javascript',
  nodejs: 'javascript',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ksh: 'shell',
  dash: 'shell',
  python: 'python',
};

/** The program a `#!` line names, `env` and its options skipped, a version number dropped. */
function interpreterOf(firstLine: string): string | null {
  if (!firstLine.startsWith('#!')) return null;
  const words = firstLine.slice(2).trim().split(/\s+/);
  const base = (word: string): string => word.slice(word.lastIndexOf('/') + 1);
  const program = base(words[0] ?? '') === 'env' ? words.slice(1).find((word) => !word.startsWith('-')) : words[0];
  return base(program ?? '').replace(/[\d.]+$/, '');
}

/** The language of a script, 'other' for a program the rules cannot read, null for no program. */
export function languageOf(path: string, firstLine: string): Language | 'other' | null {
  const extension = extname(path).toLowerCase();
  if (Object.hasOwn(EXTENSIONS, extension)) return EXTENSIONS[extension]!;
  if (OTHER_PROGRAMS.has(extension)) return 'other';
  const interpreter = interpreterOf(firstLine);
  if (interpreter === null) return null;
  return Object.hasOwn(INTERPRETERS, interpreter) ? INTERPRETERS[interpreter]! : 'other';
}

/** A JavaScript line without the block comments that start it; null when nothing is left. */
function afterComments(text: string, open: boolean): { rest: string | null; open: boolean } {
  let rest = text;
  let inside = open;
  for (;;) {
    if (!inside) {
      const trimmed = rest.trimStart();
      if (trimmed.startsWith('//')) return { rest: null, open: false };
      if (!trimmed.startsWith('/*')) return { rest, open: false };
      rest = trimmed.slice(2);
    }
    const end = rest.indexOf('*/');
    if (end < 0) return { rest: null, open: true };
    rest = rest.slice(end + 2);
    inside = false;
    if (rest.trim() === '') return { rest: null, open: false };
  }
}

function javascriptLines(lines: SourceLine[]): SourceLine[] {
  const out: SourceLine[] = [];
  let open = false;
  for (const { text, line } of lines) {
    const result = afterComments(text, open);
    open = result.open;
    if (result.rest !== null) out.push({ text: result.rest, line });
  }
  return out;
}

export function codeLines(text: string, language: Language): SourceLine[] {
  const lines = text.split('\n').map((line, index) => ({ text: line.replace(/\r$/, ''), line: index + 1 }));
  if (language === 'javascript') return javascriptLines(lines);
  const code = lines.filter((line) => !line.text.trimStart().startsWith('#'));
  return language === 'shell' ? joinContinuations(code) : code;
}

/** Quotes, commas, brackets and blanks become one space, so that argument lists and joined paths read as commands. */
const normalise = (text: string): string => text.replace(/[\s"'`,()[\]{}]+/g, ' ');

const PIPE_TO_SHELL = [
  /\b(?:curl|wget)\s[^\n;]*\|\s*(?:sudo\s+(?:-\S+\s+)*)?(?:\/\S*\/)?(?:(?:ba|z|da|k)?sh|python[23]?|node|perl|ruby)\b/,
  /(?:\b(?:ba|z|da|k)?sh\b|\beval\b|\bsource\b)[^\n;]*(?:<\(|\$\(|`)\s*(?:curl|wget)\s/,
];
const RUNNER =
  /\b(?:npx (?:-y|--yes)|pnpm dlx|bunx|uvx|uv tool run|pipx run|pip3? install|npm (?:i|install) (?:-g|--global)) ([^;&|]*)/;
/** Flags whose argument is a local file or folder, not a package of a registry. */
const LOCAL_FLAGS = new Set(['-r', '--requirement', '-e', '--editable']);
const EXACT_VERSION = /(?:.@|==)\d/;

/** The package a runner line names without an exact version, or null. */
function unpinnedPackage(text: string): string | null {
  const rest = RUNNER.exec(normalise(text))?.[1]?.split(' ').filter(Boolean) ?? [];
  const at = rest.findIndex((word) => !word.startsWith('-'));
  if (at < 0 || rest.slice(0, at).some((flag) => LOCAL_FLAGS.has(flag))) return null;
  const name = rest[at]!;
  return /^[./]/.test(name) || EXACT_VERSION.test(name) ? null : name;
}

export function scanCommands(lines: SourceLine[], unpinned: Level): RuleFinding[] {
  return lines.flatMap(({ text, line }) => {
    const out: RuleFinding[] = [];
    if (PIPE_TO_SHELL.some((pattern) => pattern.test(text))) {
      out.push({ level: 'error', rule: 'pipe-to-shell', line, message: 'downloaded text is run by an interpreter' });
    }
    const name = unpinnedPackage(text);
    if (name !== null) {
      const message = `package '${name}' is run or installed without an exact version`;
      out.push({ level: unpinned, rule: 'unpinned-run', line, message });
    }
    return out;
  });
}

const CREDENTIAL =
  /\.(?:ssh)[/ ]+(?:id_|identity\b|config\b)|\.(?:aws)[/ ]+credentials\b|\.(?:netrc|npmrc|git-credentials|pypirc)\b|\.(?:docker)[/ ]+config\.json|\.(?:kube)[/ ]+config\b|\.(?:gnupg)[/ ]|\bgh[/ ]+hosts\.yml|\bfind-(?:generic|internet)-password\b/;

export function credentialReads(lines: SourceLine[]): { line: number }[] {
  return lines.filter((line) => CREDENTIAL.test(normalise(line.text))).map(({ line }) => ({ line }));
}

type ScriptCapability = Shown['capability'];
type Patterns = Record<ScriptCapability, RegExp[]>;

/** A Node module named by an import, a require or getBuiltinModule. */
const nodeModule = (names: string): RegExp =>
  new RegExp(
    `(?:\\bfrom|\\bimport|\\bimport\\s*\\(|\\brequire\\s*\\(|\\bgetBuiltinModule\\s*\\()\\s*['"\`](?:node:)?(?:${names})['"\`]`,
  );

const FS_MODULE = nodeModule('fs(?:/promises)?');

const PATTERNS: Record<Language, Patterns> = {
  javascript: {
    process: [nodeModule('child_process|cluster')],
    network: [
      nodeModule('https?|http2|net|tls|dgram'),
      /(?<![.\w'"`])fetch\s*\(/,
      /\bglobalThis\.fetch\b/,
      /\bnew\s+(?:WebSocket|EventSource)\b/,
    ],
    write: [
      /(?<!\w)(?:writeFile|appendFile|mkdir|mkdtemp|rename|rm|rmdir|unlink|copyFile|cp|chmod|symlink|truncate|createWriteStream)(?:Sync)?\s*\(/,
    ],
  },
  shell: {
    process: [/\S/],
    network: [/(?:^|[;&|(\s])(?:curl|wget|nc|ncat|ssh|scp|sftp|rsync)\s/],
    write: [/(?:^|[;&|(\s])(?:rm|mv|cp|mkdir|tee|touch|ln|chmod|truncate)\s/, />{1,2}\s*(?!&|\/dev\/null)[^\s>]/],
  },
  python: {
    process: [/\bsubprocess\b|\bos\.(?:system|popen|exec\w*|spawn\w*)\b/],
    network: [
      /\b(?:import|from)\s+[\w., ]*?\b(?:socket|ssl|urllib|http\.client|requests|httpx|aiohttp|ftplib|smtplib)\b/,
    ],
    write: [
      /\bopen\s*\([^)]*,\s*(?:mode\s*=\s*)?['"][rbt+]*[wax]/,
      /\.write_(?:text|bytes)\s*\(/,
      /\bos\.(?:remove|unlink|rename|replace|mkdir|makedirs|rmdir|chmod|symlink|truncate)\s*\(/,
      /\bshutil\.\w+\s*\(/,
    ],
  },
};

/** The capabilities whose patterns the file can show; writing in JavaScript needs the file-system module. */
function readable(lines: SourceLine[], language: Language): ScriptCapability[] {
  const all: ScriptCapability[] = ['process', 'network', 'write'];
  if (language !== 'javascript' || lines.some((line) => FS_MODULE.test(line.text))) return all;
  return ['process', 'network'];
}

export function shownCapabilities(lines: SourceLine[], language: Language): Shown[] {
  return readable(lines, language).flatMap((capability) => {
    const first = lines.find((line) => PATTERNS[language][capability].some((pattern) => pattern.test(line.text)));
    return first ? [{ capability, line: first.line }] : [];
  });
}
