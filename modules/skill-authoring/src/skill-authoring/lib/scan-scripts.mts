// What the rules read in a bundled script: its language, its code without whole-line comments, commands
// that fetch and run, credential reads and the capabilities it shows. Every pattern holds a RegExp
// construct inside the text it looks for, so that this file does not match its own rules.
import { extname } from 'node:path';

import { normalise, unpinnedPackages } from './scan-runners.mts';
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
  let opened = 0;
  for (const [index, { text, line }] of lines.entries()) {
    const result = afterComments(text, open);
    if (result.open && !open) opened = index;
    open = result.open;
    if (result.rest !== null) out.push({ text: result.rest, line });
  }
  // A comment that never closes was none, such as a `/*.log` line of a template: what follows is code.
  return open ? [...out, ...lines.slice(opened)] : out;
}

export function codeLines(text: string, language: Language): SourceLine[] {
  const lines = text.split('\n').map((line, index) => ({ text: line.replace(/\r$/, ''), line: index + 1 }));
  if (language === 'javascript') return javascriptLines(lines);
  const code = lines.filter((line) => !line.text.trimStart().startsWith('#'));
  return language === 'shell' ? joinContinuations(code) : code;
}

const PIPE_TO_SHELL = [
  /\b(?:curl|wget)\s[^\n;]*\|\s*(?:sudo\s+(?:-\S+\s+)*)?(?:\/\S*\/)?(?:ba|z|da|k)?sh\b/,
  // Another interpreter runs the download only when no program argument follows it.
  /\b(?:curl|wget)\s[^\n;]*\|\s*(?:sudo\s+(?:-\S+\s+)*)?(?:\/\S*\/)?(?:python[23]?(?:\.\d+)?|node|perl|ruby)(?=['"`]|\s*(?:$|[;&|)#<>]|\d>)|\s+-(?:$|[\s'"`;&|)]))/,
  // A shell that takes the download as its program: an argument, a redirect or a here-string.
  /(?:(?<![.\w-])(?:ba|z|da|k)?sh\s+(?:-[\w-]*\s+(?:(?:pipefail|errexit|nounset)\s+)?)*(?:<<<\s*|<\s+)?|\beval\s+|\bsource\s+(?:\/dev\/stdin\s+<<<\s*)?)["']?(?:<\(|\$\(|`)\s*(?:curl|wget)\s/,
];

export function scanCommands(lines: SourceLine[], unpinned: Level): RuleFinding[] {
  return lines.flatMap(({ text, line }) => {
    const out: RuleFinding[] = [];
    if (PIPE_TO_SHELL.some((pattern) => pattern.test(text))) {
      out.push({ level: 'error', rule: 'pipe-to-shell', line, message: 'downloaded text is run by an interpreter' });
    }
    const [name] = unpinnedPackages(text);
    if (name !== undefined) {
      const message = `package '${name}' is run or installed without an exact version`;
      out.push({ level: unpinned, rule: 'unpinned-run', line, message });
    }
    return out;
  });
}

const CREDENTIAL =
  /\.(?:ssh)[/ ]+(?:(?:id_|identity\b)(?![\w-]*\.pub\b)|config\b)|\.(?:aws)[/ ]+credentials\b|\.(?:netrc|npmrc|git-credentials|pypirc)\b|\.(?:docker)[/ ]+config\.json|\.(?:kube)[/ ]+config\b|\.(?:gnupg)[/ ]|\bgh[/ ]+hosts\.yml|\bfind-(?:generic|internet)-password\b/;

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
const REDIRECT = /(?<![-=])>{1,2}\s*(?!&|\/dev\/(?:null|stderr|stdout|fd\/))[^\s>=]/;
/** The arguments before a mode, calls nested in them included. */
const ARGUMENTS = `(?:[^()]|\\((?:[^()]|\\([^()]*\\))*\\))*?`;
/** A complete quoted mode that writes, such as "w" or 'ab'. */
const MODE = `(['"])[rbt+]*[wax][rbt+]*\\1`;
/** Shell text in which a `>` redirects nothing: a quoted string, a test, an arithmetic and a `<name>` placeholder. */
const NO_REDIRECT = /'[^']*'|"(?:\\.|[^"\\])*"|\(\(.*?\)\)|\[\[.*?\]\]|<[A-Za-z][\w-]*>/g;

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
      new RegExp(`(?<!\\w)open(?:Sync)?\\s*\\(${ARGUMENTS},\\s*(['"\`])(?:[wa][sx]?\\+?|r\\+)\\1`),
      /(?<!\w)(?:writeFile|appendFile|mkdir|mkdtemp|rename|rm|rmdir|unlink|copyFile|cp|chmod|symlink|truncate|createWriteStream)(?:Sync)?\s*\(/,
    ],
  },
  shell: {
    process: [/\S/],
    network: [/(?:^|[;&|(\s])(?:curl|wget|nc|ncat|ssh|scp|sftp|rsync)\s/],
    write: [/(?:^|[;&|(\s])(?:rm|mv|cp|mkdir|tee|touch|ln|chmod|truncate)\s/, REDIRECT],
  },
  python: {
    process: [/\bsubprocess\b|\bos\.(?:system|popen|exec\w*|spawn\w*)\b/],
    network: [
      // Only an import statement counts, and of urllib only what opens a connection.
      /(?:^|;)\s*(?:import|from)\s+[\w., ]*?\b(?:socket|ssl|urllib3|urllib\.request|http\.client|requests|httpx|aiohttp|ftplib|smtplib)\b/,
      /(?:^|;)\s*from\s+urllib\s+import\s+[\w, ()]*\brequest\b/,
      /\burllib\.request\.\w+\s*\(/,
    ],
    write: [
      new RegExp(`\\bopen\\s*\\(${ARGUMENTS},\\s*(?:mode\\s*=\\s*)?${MODE}`),
      new RegExp(`\\.open\\s*\\(\\s*(?:mode\\s*=\\s*)?${MODE}`),
      /\.(?:write_text|write_bytes|unlink|mkdir|rmdir|touch)\s*\(/,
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
    const redirects = language === 'shell' && capability === 'write';
    const read = ({ text }: SourceLine): string => (redirects ? text.replace(NO_REDIRECT, 'q') : text);
    const first = lines.find((line) => PATTERNS[language][capability].some((pattern) => pattern.test(read(line))));
    return first ? [{ capability, line: first.line }] : [];
  });
}
