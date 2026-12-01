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

/** The file's own line ending, taken from its first line. */
function eolOf(text: string): string {
  const index = text.indexOf('\n');
  return index > 0 && text[index - 1] === '\r' ? '\r\n' : '\n';
}

/** The closing `---` line index; throws when the frontmatter is absent or unclosed. */
function frontmatterBounds(lines: string[], where: string): number {
  if (lines[0] !== '---') {
    throw new BuildError(`${where}: SKILL.md must start with a '---' YAML frontmatter block`);
  }
  const close = lines.indexOf('---', 1);
  if (close === -1) throw new BuildError(`${where}: frontmatter block is not closed with '---'`);
  return close;
}

/** The top-level `metadata:` line index (-1 when absent) and what follows its colon, comment stripped. */
function metadataLine(lines: string[], end: number): { index: number; rest: string } {
  for (let index = 1; index < end; index += 1) {
    const match = /^metadata:(.*)$/.exec(lines[index]);
    if (match !== null) return { index, rest: match[1].replace(/\s+#.*$/, '').trim() };
  }
  return { index: -1, rest: '' };
}

/** True when an indented child of the `metadata:` block already carries the stamp key. */
function hasStampChild(lines: string[], from: number, end: number): boolean {
  for (let index = from; index < end; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    if (!/^\s/.test(line)) break; // the metadata block ends at the next top-level key
    if (line.trimStart().startsWith(`${STAMP_KEY}:`)) return true;
  }
  return false;
}

/** The indent of the `metadata:` block's first real child, or two spaces when it has none. */
function childIndent(lines: string[], from: number, end: number): string {
  for (let index = from; index < end; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const indent = /^\s+/.exec(line);
    return indent === null ? '  ' : indent[0];
  }
  return '  ';
}

/** A copy of lines with newLines inserted at index. */
function insertAt(lines: string[], index: number, newLines: string[]): string[] {
  return [...lines.slice(0, index), ...newLines, ...lines.slice(index)];
}

/**
 * Returns text with the release stamped into the frontmatter's metadata block, editing the text
 * rather than re-serializing the YAML. Throws BuildError, naming where, when the text has no
 * frontmatter or its metadata cannot take the stamp.
 */
export function stampSkill(text: string, version: string, where: string): string {
  const eol = eolOf(text);
  const lines = text.split(eol);
  const close = frontmatterBounds(lines, where);
  const stamp = `${STAMP_KEY}: "${version}"`;
  const metadata = metadataLine(lines, close);
  if (metadata.index === -1) return insertAt(lines, close, ['metadata:', `  ${stamp}`]).join(eol);
  if (metadata.rest !== '') {
    throw new BuildError(`${where}: metadata must be a block mapping, not flow style`);
  }
  if (hasStampChild(lines, metadata.index + 1, close)) {
    throw new BuildError(`${where}: the release stamp is already present`);
  }
  const indent = childIndent(lines, metadata.index + 1, close);
  return insertAt(lines, metadata.index + 1, [`${indent}${stamp}`]).join(eol);
}

/** Copies one skill into opencode/<name>/: SKILL.md is stamped, every other file keeps its bytes. */
function copySkill(skillDir: string, files: string[], opencode: string, version: string): void {
  const name = basename(skillDir);
  for (const rel of files) {
    const target = join(opencode, name, rel);
    mkdirSync(dirname(target), { recursive: true });
    if (rel === 'SKILL.md') {
      writeFileSync(target, stampSkill(readFileSync(join(skillDir, rel), 'utf8'), version, name));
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
