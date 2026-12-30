// The security scan of a skills folder: reads every file of every skill, runs the rules and applies what
// depends on the skill's declaration. It starts no program and follows no link inside a skill.
import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

import { FRONTMATTER_PROBLEMS, readFrontmatter } from '../../../api/lib/frontmatter.mts';
import { scanFrontmatter } from './scan-frontmatter.mts';
import { isManifest, scanManifest } from './scan-manifests.mts';
import { codeLines, credentialReads, languageOf, scanCommands, shownCapabilities } from './scan-scripts.mts';
import { hiddenCharacters, hiddenComments, shellBlocks } from './scan-text.mts';
import type { Capability, Language, RuleFinding, ScanFinding, Shown } from './scan.types.mts';

export const RULES: Readonly<Record<string, string>> = {
  'frontmatter-unreadable': 'SKILL.md is missing or its frontmatter cannot be read',
  'hidden-character': 'A character that shows nothing or reorders text',
  'hidden-comment': 'An HTML comment that a reader of the rendered file does not see',
  'wildcard-permission': 'allowed-tools pre-approves a tool without limits',
  'invalid-capability': 'metadata.capabilities names an unknown word',
  'undeclared-capability': 'A bundled script does something metadata.capabilities does not declare',
  'unused-capability': 'A declared capability that no bundled script shows',
  'pipe-to-shell': 'Downloaded text is run by an interpreter',
  'credential-read': 'A bundled script reads stored credentials',
  'unpinned-run': 'A package is run or installed without an exact version',
  'install-hook': 'A script runs when the package is installed',
  'unlocked-dependencies': 'Dependencies that no lock file or exact version fixes',
  'program-not-inspected': 'A program or manifest the rules cannot read',
  'symbolic-link': 'A link inside a skill, which the scan does not follow',
  'text-not-inspected': 'An instruction file the rules cannot read',
  'file-not-inspected': 'A file the rules cannot read as text',
  'not-a-directory': 'The skills folder is not a directory',
};

const MAX_BYTES = 5 * 1024 * 1024;
/** The first bytes of ELF, Mach-O (both orders, universal), PE and WebAssembly files. */
const MAGIC = ['7f454c46', 'feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe', 'bebafeca', '4d5a', '0061736d'];

type Entry = { rel: string; path: string; kind: 'file' | 'link' | 'other'; siblings: ReadonlySet<string> };
type Seen = { rel: string; line: number };
/** What the scan of one skill collects before its declaration is applied. */
type Skill = {
  findings: ScanFinding[];
  declared: Set<Capability>;
  shown: Map<Shown['capability'], Seen>;
  credentials: Seen[];
};

const finding = (level: ScanFinding['level'], rule: string, path: string, message: string): ScanFinding => ({
  level,
  rule,
  path,
  line: 1,
  message,
});

function entriesOf(dir: string, prefix = ''): Entry[] {
  const list = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  const siblings = new Set(list.map((entry) => entry.name));
  return list.flatMap((entry) => {
    const path = join(dir, entry.name);
    const rel = prefix + entry.name;
    if (entry.isDirectory()) return entriesOf(path, `${rel}/`);
    const kind = entry.isSymbolicLink() ? 'link' : entry.isFile() ? 'file' : 'other';
    return [{ rel, path, kind, siblings }];
  });
}

function headOf(path: string): Buffer {
  const head = Buffer.alloc(256);
  const descriptor = openSync(path, 'r');
  try {
    return head.subarray(0, readSync(descriptor, head, 0, head.length, 0));
  } finally {
    closeSync(descriptor);
  }
}

function decode(bytes: Buffer): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

type Kind = 'manifest' | 'text' | 'script' | 'other';

function kindOf(name: string, language: Language | 'other' | null): Kind {
  if (isManifest(name)) return 'manifest';
  if (['.md', '.txt'].includes(extname(name).toLowerCase())) return 'text';
  return language === null ? 'other' : 'script';
}

const UNREADABLE: Record<Kind, readonly [ScanFinding['level'], string]> = {
  manifest: ['error', 'program-not-inspected'],
  script: ['error', 'program-not-inspected'],
  text: ['error', 'text-not-inspected'],
  other: ['warning', 'file-not-inspected'],
};

const unreadable = (kind: Kind, path: string, why: string): ScanFinding => {
  const [level, rule] = UNREADABLE[kind];
  return finding(level, rule, path, `the file ${why}`);
};

const at = (path: string, findings: RuleFinding[]): ScanFinding[] => findings.map((f) => ({ ...f, path }));

function scanScript(skill: Skill, rel: string, path: string, text: string, language: Language): void {
  const code = codeLines(text, language);
  skill.findings.push(...at(path, scanCommands(code, 'error')));
  skill.credentials.push(...credentialReads(code).map(({ line }) => ({ rel, line })));
  for (const { capability, line } of shownCapabilities(code, language)) {
    if (!skill.shown.has(capability)) skill.shown.set(capability, { rel, line });
  }
}

function scanMarkdown(skill: Skill, path: string, text: string): void {
  skill.findings.push(...at(path, hiddenComments(text)), ...at(path, scanCommands(shellBlocks(text), 'warning')));
}

/** Why a file cannot be read as text, or its text. A NUL byte is text only where the rules report it. */
function textOf(path: string, kind: Kind): { text: string } | { why: string } {
  if (statSync(path).size > MAX_BYTES) return { why: 'is larger than 5 MiB' };
  const text = decode(readFileSync(path));
  if (text === null) return { why: 'is not UTF-8 text' };
  return kind !== 'text' && text.includes('\u0000') ? { why: 'holds a NUL byte' } : { text };
}

/** The rules of one readable text, by what kind of file it is. */
function scanContent(skill: Skill, entry: Entry, path: string, text: string, language: Language | null): void {
  const name = entry.rel.slice(entry.rel.lastIndexOf('/') + 1);
  skill.findings.push(...at(path, hiddenCharacters(text, { allowBom: entry.rel !== 'SKILL.md' })));
  if (extname(name).toLowerCase() === '.md') scanMarkdown(skill, path, text);
  if (language !== null) scanScript(skill, entry.rel, path, text, language);
  skill.findings.push(...at(path, scanManifest(name, text, entry.siblings)));
}

function scanFile(skill: Skill, entry: Entry, path: string): void {
  const name = entry.rel.slice(entry.rel.lastIndexOf('/') + 1);
  const head = headOf(entry.path);
  const firstLine = head.toString('utf8').split('\n')[0]!.replace(/\r$/, '');
  const language = languageOf(name, firstLine);
  const kind = kindOf(name, language);
  const native = MAGIC.some((magic) => head.toString('hex').startsWith(magic));
  if (native || (kind === 'script' && language === 'other')) {
    skill.findings.push(finding('error', 'program-not-inspected', path, 'the rules cannot read this program'));
    return;
  }
  const read = textOf(entry.path, kind);
  if ('why' in read) skill.findings.push(unreadable(kind, path, read.why));
  else scanContent(skill, entry, path, read.text, kind === 'script' ? (language as Language) : null);
}

function scanEntry(skill: Skill, entry: Entry, path: string): void {
  if (entry.kind === 'link') {
    skill.findings.push(finding('error', 'symbolic-link', path, 'a link inside a skill is not followed'));
  } else if (entry.kind === 'other') {
    skill.findings.push(finding('warning', 'file-not-inspected', path, 'not a regular file'));
  } else scanFile(skill, entry, path);
}

/** Frontmatter and declaration of the skill's SKILL.md; a link or an undecodable file is reported elsewhere. */
function declaration(skill: Skill, entries: Entry[], shown: string): void {
  const entry = entries.find((candidate) => candidate.rel === 'SKILL.md');
  if (entry === undefined) {
    skill.findings.push(finding('error', 'frontmatter-unreadable', shown, 'missing SKILL.md'));
    return;
  }
  if (entry.kind !== 'file') return;
  const read = textOf(entry.path, 'text');
  if ('why' in read) return;
  const path = join(shown, 'SKILL.md');
  const frontmatter = readFrontmatter(read.text);
  if (!frontmatter.ok) {
    skill.findings.push(finding('error', 'frontmatter-unreadable', path, FRONTMATTER_PROBLEMS[frontmatter.reason]));
    return;
  }
  const result = scanFrontmatter(frontmatter.data);
  skill.findings.push(...at(path, result.findings));
  skill.declared = result.declared;
}

const reported = (skill: Skill, shown: string, seen: Seen, value: Omit<ScanFinding, 'path' | 'line'>): void => {
  skill.findings.push({ ...value, path: join(shown, seen.rel), line: seen.line });
};

/** The findings that compare what the scripts show with what the skill declares. */
function compare(skill: Skill, shown: string): void {
  const level = skill.declared.has('credentials') ? 'warning' : 'error';
  for (const seen of skill.credentials) {
    reported(skill, shown, seen, { level, rule: 'credential-read', message: 'the script reads stored credentials' });
  }
  for (const [capability, seen] of skill.shown) {
    if (skill.declared.has(capability)) continue;
    const message = `the script uses '${capability}', which metadata.capabilities does not declare`;
    reported(skill, shown, seen, { level: 'error', rule: 'undeclared-capability', message });
  }
  for (const capability of skill.declared) {
    const used = capability === 'credentials' ? skill.credentials.length > 0 : skill.shown.has(capability);
    if (used) continue;
    const message = `capability '${capability}' is declared and no script shows it`;
    skill.findings.push(finding('warning', 'unused-capability', join(shown, 'SKILL.md'), message));
  }
}

const byPlace = (a: ScanFinding, b: ScanFinding): number => {
  if (a.path !== b.path) return a.path < b.path ? -1 : 1;
  return a.line - b.line;
};

function scanSkill(dir: string, shown: string): ScanFinding[] {
  const skill: Skill = { findings: [], declared: new Set(), shown: new Map(), credentials: [] };
  const entries = entriesOf(dir);
  declaration(skill, entries, shown);
  for (const entry of entries) scanEntry(skill, entry, join(shown, entry.rel));
  compare(skill, shown);
  return skill.findings.sort(byPlace);
}

const isDirectory = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

/** Every skill under skillsDir, in name order; `shown` is how a finding's path names skillsDir. */
export function scanSkills(skillsDir: string, shown: string): { findings: ScanFinding[]; skills: number } {
  if (!isDirectory(skillsDir)) {
    return { findings: [finding('error', 'not-a-directory', shown, 'not a directory')], skills: 0 };
  }
  const names = readdirSync(skillsDir)
    .filter((name) => isDirectory(join(skillsDir, name)))
    .sort();
  const findings = names.flatMap((name) => scanSkill(join(skillsDir, name), join(shown, name)));
  return { findings, skills: names.length };
}
