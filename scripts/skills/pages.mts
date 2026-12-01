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

import type { Document, Pair, YAMLMap } from 'yaml';

import { loadYaml, readFrontmatter } from './frontmatter.mts';
import { asciiJson, isMapping, pyRepr } from './pyformat.mts';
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

/** Where the frontmatter's content starts and ends, and the EOL its opening line uses. */
type FrontmatterBounds = { start: number; close: number; eol: string };

/** Everything placing the stamp inside an existing metadata pair needs. */
type MetadataStamp = {
  yaml: typeof import('yaml');
  doc: Document;
  pair: Pair<unknown, unknown>;
  bounds: FrontmatterBounds;
  stamp: string;
  where: string;
};

/** Finds the `---` delimiters: the opening one starts the file, the closing one is a `---` line. */
function frontmatterBounds(text: string, where: string): FrontmatterBounds {
  const open = /^---(\r\n|\n)/.exec(text);
  if (open === null) {
    throw new BuildError(`${where}: SKILL.md must start with a '---' YAML frontmatter block`);
  }
  return { start: open[0].length, close: closingOffset(text, open[0].length, where), eol: open[1] };
}

/** The offset of the first line after from that is exactly `---`, trailing whitespace aside. */
function closingOffset(text: string, from: number, where: string): number {
  let lineStart = from;
  while (lineStart < text.length) {
    const newline = text.indexOf('\n', lineStart);
    const lineEnd = newline === -1 ? text.length : newline;
    const content = text.slice(lineStart, lineEnd).replace(/\r$/, '');
    if (/^---[ \t]*$/.test(content)) return lineStart;
    if (newline === -1) break;
    lineStart = newline + 1;
  }
  throw new BuildError(`${where}: frontmatter block is not closed with '---'`);
}

/** Parses the frontmatter region for node identity and offsets; it is never re-serialized. */
function parseFrontmatter(yaml: typeof import('yaml'), region: string, where: string): Document {
  const doc = yaml.parseDocument(region, { uniqueKeys: false, logLevel: 'error', keepSourceTokens: true });
  const invalid = doc.errors[0];
  if (invalid !== undefined) {
    throw new BuildError(`${where}: frontmatter is not valid YAML: ${invalid.message}`);
  }
  if (doc.contents !== null && !yaml.isMap(doc.contents)) {
    throw new BuildError(`${where}: frontmatter must be a YAML mapping`);
  }
  return doc;
}

/** The text of a mapping key node, resolving an alias, or null when it is not a scalar. */
function keyText(yaml: typeof import('yaml'), doc: Document, node: unknown): string | null {
  const key = yaml.isAlias(node) ? node.resolve(doc) : node;
  if (!yaml.isScalar(key)) return null;
  const value: unknown = key.value;
  if (value === null || value === undefined) return null;
  return typeof value === 'string' ? value : String(value);
}

/** The top-level metadata pair, matched by parsed key identity rather than by text. */
function metadataPair(yaml: typeof import('yaml'), doc: Document): Pair<unknown, unknown> | undefined {
  const contents = doc.contents;
  if (!yaml.isMap(contents)) return undefined;
  return contents.items.find((item) => keyText(yaml, doc, item.key) === 'metadata');
}

/** A node's source range in the parsed frontmatter region. */
function nodeRange(yaml: typeof import('yaml'), node: unknown): [number, number, number] | undefined {
  return (yaml.isNode(node) ? node.range : undefined) ?? undefined;
}

/** The column of an explicit `?` key marker, or undefined for an implicit key. */
function explicitKeyIndent(pair: Pair<unknown, unknown>): number | undefined {
  return pair.srcToken?.start.find((token) => token.type === 'explicit-key-ind')?.indent;
}

/** True for a parsed null scalar with no source text, as after `metadata:` or its comment. */
function isEmptyScalar(yaml: typeof import('yaml'), value: unknown): boolean {
  if (!yaml.isScalar(value) || value.value !== null) return false;
  const range = value.range;
  return range !== null && range !== undefined && range[0] === range[1];
}

/** The indentation of the metadata block's first entry, or two spaces when it has none. */
function entryIndent(text: string, options: MetadataStamp, map: YAMLMap<unknown, unknown>): string {
  const first = map.items[0];
  if (first === undefined) return '  ';
  const explicit = explicitKeyIndent(first);
  if (explicit !== undefined) return ' '.repeat(explicit);
  const { yaml, bounds, where } = options;
  const range = nodeRange(yaml, first.key);
  if (range === undefined) throw new BuildError(`${where}: cannot locate the metadata block`);
  const keyOffset = bounds.start + range[0];
  const lineStart = text.lastIndexOf('\n', keyOffset - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart, keyOffset))?.[0] ?? '  ';
}

/** The byte offset where the first entry starts: its `?` marker for an explicit key, else its key. */
function entryStartOffset(
  yaml: typeof import('yaml'),
  bounds: FrontmatterBounds,
  item: Pair<unknown, unknown>,
): number | undefined {
  const marker = item.srcToken?.start.find((token) => token.type === 'explicit-key-ind');
  if (marker !== undefined) return bounds.start + marker.offset;
  const range = nodeRange(yaml, item.key);
  return range === undefined ? undefined : bounds.start + range[0];
}

/** True when a parsed mapping entry's key carries an anchor or a tag. */
function hasKeyProperty(item: Pair<unknown, unknown>): boolean {
  return (item.srcToken?.start ?? []).some((token) => token.type === 'anchor' || token.type === 'tag');
}

/**
 * The first entry's byte offset and indent when it shares the `:` line, as in `: owner: team`.
 * Throws when that key carries an anchor or tag: its own column is then not a safe block indent.
 */
function compactEntry(
  text: string,
  options: MetadataStamp,
  map: YAMLMap<unknown, unknown>,
): { offset: number; indent: string } | undefined {
  const { yaml, pair, bounds, where } = options;
  const first = map.items[0];
  const colon = valueIndicatorOffset(pair);
  if (first === undefined || colon === undefined) return undefined;
  const colonOffset = bounds.start + colon;
  const offset = entryStartOffset(yaml, bounds, first);
  const newline = text.indexOf('\n', colonOffset);
  if (offset === undefined || offset <= colonOffset) return undefined;
  if (newline !== -1 && offset > newline) return undefined;
  if (hasKeyProperty(first)) {
    throw new BuildError(`${where}: cannot stamp a compact metadata value whose first key has an anchor or tag`);
  }
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  return { offset, indent: ' '.repeat(offset - lineStart) };
}

/** The offset just past the line that contains offset, or -1 when no newline follows. */
function lineEndAfter(text: string, offset: number): number {
  const newline = text.indexOf('\n', offset);
  return newline === -1 ? -1 : newline + 1;
}

/** The offset of the `:` that opens an explicit key's value, if the pair has one. */
function valueIndicatorOffset(pair: Pair<unknown, unknown>): number | undefined {
  return pair.srcToken?.sep?.find((token) => token.type === 'map-value-ind')?.offset;
}

/** The offset just past the header line: the key's line, or the `:` line of an explicit key. */
function headerLineEnd(text: string, options: MetadataStamp): number {
  const { yaml, pair, bounds, where } = options;
  const range = nodeRange(yaml, pair.key);
  const offset = explicitKeyIndent(pair) === undefined ? range?.[1] : valueIndicatorOffset(pair);
  const end = offset === undefined ? -1 : lineEndAfter(text, bounds.start + offset);
  if (end === -1) throw new BuildError(`${where}: cannot locate the metadata header line`);
  return end;
}

/** The offset where the stamp goes: past the header line and any anchor or tag lines after it. */
function insertionOffset(text: string, options: MetadataStamp): number {
  const { pair, bounds } = options;
  let offset = headerLineEnd(text, options);
  for (const token of pair.srcToken?.sep ?? []) {
    if (token.type !== 'anchor' && token.type !== 'tag') continue;
    const end = lineEndAfter(text, bounds.start + token.offset);
    if (end > offset) offset = end;
  }
  return offset;
}

/** Inserts the stamp after the value's properties, at indent. */
function insertAfterHeader(source: Buffer, text: string, options: MetadataStamp, indent: string): Buffer {
  return insertAt(source, insertionOffset(text, options), `${indent}${options.stamp}${options.bounds.eol}`);
}

/** Inserts the stamp as the first block-mapping entry, compact values included. */
function insertFirstEntry(
  source: Buffer,
  text: string,
  options: MetadataStamp,
  map: YAMLMap<unknown, unknown>,
): Buffer {
  const compact = compactEntry(text, options, map);
  if (compact === undefined) return insertAfterHeader(source, text, options, entryIndent(text, options, map));
  const { eol } = options.bounds;
  return insertAt(source, compact.offset, `${eol}${compact.indent}${options.stamp}${eol}${compact.indent}`);
}

/** Throws unless the metadata key is written literally, the only shape the runtime reader reads. */
function requirePlainMetadataKey(text: string, options: MetadataStamp): void {
  const { yaml, pair, bounds, where } = options;
  const range = nodeRange(yaml, pair.key);
  const offset = range === undefined ? -1 : bounds.start + range[0];
  const start = offset === -1 ? -1 : text.lastIndexOf('\n', offset - 1) + 1;
  const newline = start === -1 ? -1 : text.indexOf('\n', start);
  const line = start === -1 ? '' : text.slice(start, newline === -1 ? text.length : newline);
  if (!/^(?:"metadata"|'metadata'|metadata)\s*:/.test(line)) {
    throw new BuildError(`${where}: the metadata key must be written as 'metadata'`);
  }
}

/** Adds the stamp to an existing metadata pair, or throws when its value cannot take one. */
function stampMetadata(source: Buffer, text: string, options: MetadataStamp): Buffer {
  const { yaml, doc, pair, where } = options;
  // Escapes and explicit keys are valid YAML the runtime reader cannot reliably find: refuse them
  // rather than publish a stamp nothing reads.
  requirePlainMetadataKey(text, options);
  const value = pair.value;
  if (value === null || isEmptyScalar(yaml, value)) {
    return insertAfterHeader(source, text, options, '  ');
  }
  if (!yaml.isMap(value)) throw new BuildError(`${where}: metadata must be a block mapping`);
  if (value.flow === true) {
    throw new BuildError(`${where}: metadata must be a block mapping, not flow style`);
  }
  if (value.items.some((item) => keyText(yaml, doc, item.key) === STAMP_KEY)) {
    throw new BuildError(`${where}: the release stamp is already present`);
  }
  return insertFirstEntry(source, text, options, value);
}

/** A copy of source with text inserted at byte offset, keeping every other byte. */
function insertAt(source: Buffer, offset: number, text: string): Buffer {
  return Buffer.concat([source.subarray(0, offset), Buffer.from(text, 'utf8'), source.subarray(offset)]);
}

/**
 * Returns source with the release stamped into the frontmatter's metadata block, inserting bytes into
 * the original buffer rather than re-serializing the YAML. Throws BuildError, naming where, when the
 * source has no frontmatter, no valid YAML mapping, or metadata that cannot take the stamp.
 */
export function stampSkill(source: Buffer, version: string, where: string, yaml: typeof import('yaml')): Buffer {
  const text = source.toString('latin1');
  const bounds = frontmatterBounds(text, where);
  const doc = parseFrontmatter(yaml, text.slice(bounds.start, bounds.close), where);
  const stamp = `${STAMP_KEY}: "${version}"`;
  const pair = metadataPair(yaml, doc);
  if (pair === undefined) return insertAt(source, bounds.close, `metadata:${bounds.eol}  ${stamp}${bounds.eol}`);
  return stampMetadata(source, text, { yaml, doc, pair, bounds, stamp, where });
}

/** Copies one skill into opencode/<name>/: SKILL.md is stamped, every other file keeps its bytes. */
function copySkill(
  skillDir: string,
  files: string[],
  opencode: string,
  version: string,
  yaml: typeof import('yaml'),
): void {
  const name = basename(skillDir);
  for (const rel of files) {
    const target = join(opencode, name, rel);
    mkdirSync(dirname(target), { recursive: true });
    if (rel === 'SKILL.md') {
      writeFileSync(target, stampSkill(readFileSync(join(skillDir, rel)), version, name, yaml));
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
function writeCatalog(temp: string, filesBySkill: SkillFiles[], version: string, yaml: typeof import('yaml')): void {
  const opencode = join(temp, 'opencode');
  for (const { dir, files } of filesBySkill) copySkill(dir, files, opencode, version, yaml);
  const catalog = filesBySkill.map(({ dir, files }) => ({ name: basename(dir), version, files }));
  mkdirSync(opencode, { recursive: true });
  writeJson(join(opencode, 'index.json'), { skills: catalog });
}

/** True when path parses with the release stamp; a read that fails counts as a failed stamp. */
async function stampReadsBack(path: string, version: string): Promise<boolean> {
  try {
    const { data, error } = await readFrontmatter(path);
    return error === null && isMapping(data) && isMapping(data.metadata) && data.metadata[STAMP_KEY] === version;
  } catch {
    return false;
  }
}

/** Fails the build unless every copied SKILL.md reads back with the release stamp. */
export async function checkStamps(opencode: string, names: string[], version: string): Promise<void> {
  for (const name of names) {
    if (!(await stampReadsBack(join(opencode, name, 'SKILL.md'), version))) {
      throw new BuildError(`${name}: the release stamp does not read back`);
    }
  }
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
  // validate() parsed every SKILL.md, so the yaml package is loaded and cached here.
  const yaml = await loadYaml();

  let temp: string;
  try {
    temp = mkdtempSync(join(dirname(out), '.build-'));
  } catch (error) {
    console.error(`error: cannot create a build directory in ${dirname(out)}: ${errorMessage(error)}`);
    return 1;
  }
  try {
    writeCatalog(temp, filesBySkill, version, yaml);
    await checkStamps(
      join(temp, 'opencode'),
      filesBySkill.map(({ dir }) => basename(dir)),
      version,
    );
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
