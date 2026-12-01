// Builds the static release catalogs: the OpenCode index plus a copy of every skill file (byte for
// byte except the release stamp in SKILL.md), a URL-based Claude marketplace and the Pages index. A
// port of Python's skills.build_pages, which builds into a temporary directory and renames it into
// place so a failure leaves no catalog.
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';

import { asciiJson, pyRepr } from './pyformat.mts';
import { validate } from './validate.mts';

const MARKET_REL = '.claude-plugin/marketplace.json';
const VERSION_RE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
// OpenCode silently drops a whole skill when a file name contains one of these.
const UNSAFE_PATH_CHARS = '?#\\\0';

/** The metadata key the OpenCode catalog stamps with the release. */
export const STAMP_KEY = 'agentic-development-skills-release';

type SkillFiles = { dir: string; files: string[] };

/** A skill that cannot be published to the static catalogs. */
export class BuildError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BuildError';
  }
}

/** Python's str(exc), as the error lines print it. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Raises BuildError unless rel is a relative path OpenCode accepts. */
export function checkPublishPath(rel: string): void {
  for (const part of rel.split('/')) {
    if (part === '' || part === '.' || part === '..') {
      throw new BuildError(`${rel}: path segment ${pyRepr(part)} is not allowed`);
    }
    for (const char of UNSAFE_PATH_CHARS) {
      if (part.includes(char)) {
        throw new BuildError(`${rel}: ${pyRepr(char)} is not allowed in a published path`);
      }
    }
  }
}

/** Rejects symlinks before filtering, then collects the publishable paths under dir. */
function walkSkill(dir: string, skillDir: string, prefix: string, files: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (lstatSync(full).isSymbolicLink()) {
      throw new BuildError(`${full}: symlinks are not allowed in a published skill`);
    }
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('.') && entry.name !== '__pycache__') {
        walkSkill(full, skillDir, prefix, files);
      }
      continue;
    }
    if (entry.name.startsWith('.')) continue;
    const rel = relative(skillDir, full).split(sep).join('/');
    checkPublishPath(`${prefix}/${rel}`);
    files.push(rel);
  }
}

/** Returns every publishable file under skillDir as sorted POSIX relative paths. */
export function skillFiles(skillDir: string): string[] {
  if (lstatSync(skillDir).isSymbolicLink()) {
    throw new BuildError(`${skillDir}: symlinks are not allowed in a published skill`);
  }
  const files: string[] = [];
  walkSkill(skillDir, skillDir, basename(skillDir), files);
  return files.sort();
}

/** Returns the URL-based Claude marketplace to publish for a release. */
export function claudeMarketplace(market: any, version: string, slug: string): any {
  const published: any = {};
  for (const key of ['name', 'owner', 'description']) {
    if (key in market) published[key] = market[key];
  }
  const plugins = (market.plugins ?? []).map((entry: any) => {
    const plugin: any = { name: entry.name };
    for (const key of ['description', 'category', 'tags']) {
      if (key in entry) plugin[key] = entry[key];
    }
    plugin.version = version;
    plugin.source = {
      source: 'git-subdir',
      url: `https://github.com/${slug}.git`,
      path: `skills/${entry.name}`,
      ref: `v${version}`,
    };
    return plugin;
  });
  published.plugins = plugins;
  return published;
}

/** Python's html.escape with quote=True. */
export function htmlEscape(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#x27;');
}

/** The table rows: raw names, descriptions and version, each HTML-escaped. */
function tableRows(market: any, version: string): string {
  return (market.plugins ?? [])
    .map(
      (entry: any) =>
        `      <tr><td>${htmlEscape(entry.name)}</td><td>${htmlEscape(
          entry.description,
        )}</td><td>${htmlEscape(version)}</td></tr>`,
    )
    .join('\n');
}

/** The settings.json block that adds the marketplace and enables every plugin. */
function claudeSettings(market: any, name: string, base: string): any {
  const enabledPlugins: Record<string, boolean> = {};
  for (const entry of market.plugins ?? []) enabledPlugins[`${entry.name}@${name}`] = true;
  return {
    extraKnownMarketplaces: {
      [name]: {
        source: { source: 'url', url: `${base}claude/marketplace.json` },
        autoUpdate: true,
      },
    },
    enabledPlugins,
  };
}

/** Returns the static Pages index: the skill table and install snippets. */
export function indexPage(market: any, version: string, slug: string): string {
  const cut = slug.indexOf('/');
  // Pages is served from <owner>.github.io, which GitHub lowercases; the repo keeps its case.
  const owner = (cut === -1 ? slug : slug.slice(0, cut)).toLowerCase();
  const repo = cut === -1 ? '' : slug.slice(cut + 1);
  const base = `https://${owner}.github.io/${repo}/`;
  const name: string = market.name;
  const nameText = htmlEscape(name);
  const opencode = htmlEscape(asciiJson(JSON.stringify({ skills: [`${base}opencode/`] }, null, 2)));
  const claude = htmlEscape(asciiJson(JSON.stringify(claudeSettings(market, name, base), null, 2)));
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${nameText}</title>
</head>
<body>
  <h1>${nameText}</h1>
  <table>
    <thead>
      <tr><th>Name</th><th>Description</th><th>Version</th></tr>
    </thead>
    <tbody>
${tableRows(market, version)}
    </tbody>
  </table>
  <h2>OpenCode</h2>
  <p>Add this to <code>opencode.jsonc</code>:</p>
  <pre>${opencode}</pre>
  <h2>Claude Code</h2>
  <p>Add this to <code>settings.json</code>:</p>
  <pre>${claude}</pre>
</body>
</html>
`;
}

/** Python's Path.is_dir(), which follows symlinks. */
function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** True when out is missing, or an existing empty directory. */
function outUsable(out: string): boolean {
  if (!existsSync(out)) return true;
  return isDirectory(out) && readdirSync(out).length === 0;
}

/** The skills/ entries that are directories, sorted by name; a symlinked folder counts. */
function skillDirs(root: string): string[] {
  const dir = join(root, 'skills');
  if (!isDirectory(dir)) return [];
  return readdirSync(dir)
    .filter((name) => isDirectory(join(dir, name)))
    .sort()
    .map((name) => join(dir, name));
}

/** A frontmatter line: its text without the terminator, and the byte offset after the terminator. */
type FrontmatterLine = { content: string; next: number };

/** Where the frontmatter starts and ends, and the EOL its opening line uses. */
type FrontmatterBounds = { start: number; close: number; eol: string };

/** Locates the frontmatter by its own `---` lines, so their line endings need not match. */
function frontmatterBounds(text: string, where: string): FrontmatterBounds {
  const open = /^---(\r\n|\n)/.exec(text);
  if (open === null) {
    throw new BuildError(`${where}: SKILL.md must start with a '---' YAML frontmatter block`);
  }
  const close = text.indexOf('\n---', open[0].length);
  if (close === -1) throw new BuildError(`${where}: frontmatter block is not closed with '---'`);
  return { start: open[0].length, close: close + 1, eol: open[1] };
}

/** The end of a line's text when its terminator ends at next. */
function contentEndOf(text: string, next: number): number {
  if (text[next - 1] !== '\n') return next;
  return text[next - 2] === '\r' ? next - 2 : next - 1;
}

/** The frontmatter's lines, each keeping the byte offset after its own terminator. */
function frontmatterLines(text: string, start: number, close: number): FrontmatterLine[] {
  const lines: FrontmatterLine[] = [];
  let offset = start;
  while (offset < close) {
    const newline = text.indexOf('\n', offset);
    const next = newline === -1 ? close : Math.min(newline + 1, close);
    lines.push({ content: text.slice(offset, contentEndOf(text, next)), next });
    offset = next;
  }
  return lines;
}

/** The number of leading spaces and tabs on a frontmatter line. */
function indentLength(content: string): number {
  let index = 0;
  while (content[index] === ' ' || content[index] === '\t') index += 1;
  return index;
}

/** True for a frontmatter line that is neither blank nor a comment. */
function isRealLine(content: string): boolean {
  return !/^[ \t]*(#|$)/.test(content);
}

/** The index of the `:` that separates a plain key, or -1. */
function plainColon(body: string): number {
  for (let index = 0; index < body.length; index += 1) {
    if (body[index] !== ':') continue;
    const after = body[index + 1];
    if (after === undefined || after === ' ' || after === '\t') return index;
  }
  return -1;
}

/** The index just past the closing quote of the quoted scalar at column 0, or -1. */
function quotedEnd(body: string, quote: string): number {
  for (let index = 1; index < body.length; index += 1) {
    if (quote === '"' && body[index] === '\\') {
      index += 1;
      continue;
    }
    if (body[index] !== quote) continue;
    if (quote === "'" && body[index + 1] === "'") {
      index += 1;
      continue;
    }
    return index + 1;
  }
  return -1;
}

/** A quoted key's text: `''` in single quotes, `\\` and `\"` in double quotes. */
function quotedText(raw: string, quote: string): string {
  return quote === "'" ? raw.replaceAll("''", "'") : raw.replaceAll('\\\\', '\\').replaceAll('\\"', '"');
}

/** A YAML mapping key at column 0, with the text after its colon, or null when there is none. */
function keyOf(content: string): { key: string; rest: string } | null {
  if (content.startsWith(' ') || content.startsWith('\t')) return null;
  const quote = content[0];
  if (quote === "'" || quote === '"') {
    const end = quotedEnd(content, quote);
    if (end === -1) return null;
    const after = content.slice(end).trimStart();
    if (!after.startsWith(':')) return null;
    return { key: quotedText(content.slice(1, end - 1), quote), rest: after.slice(1) };
  }
  const colon = plainColon(content);
  if (colon === -1) return null;
  return { key: content.slice(0, colon).trimEnd(), rest: content.slice(colon + 1) };
}

/** The top-level metadata key line's index (-1 when absent) and its text after the colon. */
function metadataLine(lines: FrontmatterLine[]): { index: number; rest: string } {
  for (let index = 0; index < lines.length; index += 1) {
    const entry = keyOf(lines[index].content);
    if (entry !== null && entry.key === 'metadata') {
      return { index, rest: entry.rest.replace(/\s+#.*$/, '').trim() };
    }
  }
  return { index: -1, rest: '' };
}

/** The index just past the metadata block: its end is the next real top-level line. */
function metadataBlockEnd(lines: FrontmatterLine[], from: number): number {
  for (let index = from; index < lines.length; index += 1) {
    const content = lines[index].content;
    if (isRealLine(content) && indentLength(content) === 0) return index;
  }
  return lines.length;
}

/** The indentation of the metadata block's first real child, or two spaces when it has none. */
function childIndent(lines: FrontmatterLine[], from: number, end: number): string {
  for (let index = from; index < end; index += 1) {
    const content = lines[index].content;
    if (!isRealLine(content)) continue;
    const indent = content.slice(0, indentLength(content));
    return indent === '' ? '  ' : indent;
  }
  return '  ';
}

/** True when a direct child of the metadata block already carries the stamp key. */
function hasStampChild(lines: FrontmatterLine[], from: number, end: number, indent: string): boolean {
  for (let index = from; index < end; index += 1) {
    const content = lines[index].content;
    if (content.slice(0, indentLength(content)) !== indent) continue;
    const entry = keyOf(content.slice(indent.length));
    if (entry !== null && entry.key === STAMP_KEY) return true;
  }
  return false;
}

/** A copy of source with text inserted at byte offset, keeping every other byte. */
function insertAt(source: Buffer, offset: number, text: string): Buffer {
  return Buffer.concat([source.subarray(0, offset), Buffer.from(text, 'utf8'), source.subarray(offset)]);
}

/**
 * Returns source with the release stamped into the frontmatter's metadata block, inserting bytes into
 * the original buffer rather than re-serializing the YAML. Throws BuildError, naming where, when the
 * source has no frontmatter or its metadata cannot take the stamp.
 */
export function stampSkill(source: Buffer, version: string, where: string): Buffer {
  const text = source.toString('latin1');
  const { start, close, eol } = frontmatterBounds(text, where);
  const lines = frontmatterLines(text, start, close);
  const stamp = `${STAMP_KEY}: "${version}"`;
  const metadata = metadataLine(lines);
  if (metadata.index === -1) return insertAt(source, close, `metadata:${eol}  ${stamp}${eol}`);
  if (metadata.rest !== '') {
    throw new BuildError(`${where}: metadata must be a block mapping, not flow style`);
  }
  const from = metadata.index + 1;
  const end = metadataBlockEnd(lines, from);
  const indent = childIndent(lines, from, end);
  if (hasStampChild(lines, from, end, indent)) {
    throw new BuildError(`${where}: the release stamp is already present`);
  }
  return insertAt(source, lines[metadata.index].next, `${indent}${stamp}${eol}`);
}

/** Copies one skill into opencode/<name>/: SKILL.md is stamped, every other file keeps its bytes. */
function copySkill(skillDir: string, files: string[], opencode: string, version: string): void {
  const name = basename(skillDir);
  for (const rel of files) {
    const target = join(opencode, name, rel);
    mkdirSync(dirname(target), { recursive: true });
    if (rel === 'SKILL.md') {
      writeFileSync(target, stampSkill(readFileSync(join(skillDir, rel)), version, name));
    } else {
      writeFileSync(target, readFileSync(join(skillDir, rel)));
    }
  }
}

/** Writes a JSON file the way Python's json.dumps(indent=2, ensure_ascii=True) does. */
function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${asciiJson(JSON.stringify(value, null, 2))}\n`);
}

/** Writes the copied skills and opencode/index.json into the temporary build directory. */
function writeCatalog(temp: string, filesBySkill: SkillFiles[], version: string): void {
  const opencode = join(temp, 'opencode');
  for (const { dir, files } of filesBySkill) copySkill(dir, files, opencode, version);
  const catalog = filesBySkill.map(({ dir, files }) => ({ name: basename(dir), version, files }));
  mkdirSync(opencode, { recursive: true });
  writeJson(join(opencode, 'index.json'), { skills: catalog });
}

/** Builds the static catalogs for a release into out, returning an exit code. */
export async function buildPages(version: string, out: string, slug: string, root: string): Promise<number> {
  if (!VERSION_RE.test(version)) {
    console.error(`error: invalid version '${version}' (expected X.Y.Z)`);
    return 1;
  }
  if (!outUsable(out)) {
    console.error(`error: output directory not empty: ${out}`);
    return 1;
  }
  if ((await validate(root)) !== 0) return 1;

  const dirs = skillDirs(root);
  if (dirs.length === 0) {
    console.error('error: no skills found');
    return 1;
  }
  let filesBySkill: SkillFiles[];
  try {
    filesBySkill = dirs.map((dir) => ({ dir, files: skillFiles(dir) }));
  } catch (error) {
    if (!(error instanceof BuildError)) throw error;
    console.error(`error: ${error.message}`);
    return 1;
  }

  // validate() read and checked the committed marketplace, so this read cannot fail here.
  const market = JSON.parse(readFileSync(join(root, MARKET_REL), 'utf8'));
  const claudeMarket = claudeMarketplace(market, version, slug);
  const page = indexPage(market, version, slug);

  let temp: string;
  try {
    temp = mkdtempSync(join(dirname(out), '.build-'));
  } catch (error) {
    console.error(`error: cannot create a build directory in ${dirname(out)}: ${errorMessage(error)}`);
    return 1;
  }
  try {
    writeCatalog(temp, filesBySkill, version);
    mkdirSync(join(temp, 'claude'));
    writeJson(join(temp, 'claude', 'marketplace.json'), claudeMarket);
    writeFileSync(join(temp, 'index.html'), page);
    // mkdtemp creates 0700; the Pages artifact must be readable by others.
    chmodSync(temp, 0o755);
    renameSync(temp, out);
  } catch (error) {
    rmSync(temp, { recursive: true, force: true });
    console.error(`error: ${errorMessage(error)}`);
    return 1;
  }
  return 0;
}
