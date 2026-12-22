// Builds the static release catalogs: the OpenCode index plus a copy of every file of each built skill
// under dist/skills/<name>/ (byte for byte except the release stamp in SKILL.md), a URL-based Claude
// marketplace and the Pages index. It reads the build's output and does not build: the caller runs
// scripts/build.mts first. A port of Python's skills.build_pages, which builds into a temporary
// directory and renames it into place so a failure leaves no catalog.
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

import { readFrontmatter } from '../../modules/skill-authoring/api/lib/frontmatter.mts';
import { DIST } from '../build.mts';
import { GROUPS_REL, isGroupEntry, marketGroups } from './groups.mts';
import type { Group } from './groups.types.mts';
import { asciiJson, isMapping, pyRepr } from './pyformat.mts';
import { skillDirs, validate } from './validate.mts';
import type { SkillDir } from './validate.types.mts';
import { loadYaml } from './yaml.mts';

const MARKET_REL = '.claude-plugin/marketplace.json';
const VERSION_RE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
// The runtime ignores a release past its own limit (MAX_RELEASE_LENGTH in
// modules/hook-runtime/src/hook-runtime/lib/release.mts), and scripts/ must not import tool source, so
// the value is repeated here and a test pins the two together.
export const MAX_VERSION_LENGTH = 64;
// OpenCode silently drops a whole skill when a file name contains one of these.
const UNSAFE_PATH_CHARS = '?#\\\0';

/** The metadata key the OpenCode catalog stamps with the release. */
export const STAMP_KEY = 'agentic-development-skills-release';

type SkillFiles = SkillDir & { files: string[] };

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

/** The tag of the parentless commit that holds a release's built skills. */
export const builtTag = (version: string): string => `dist-v${version}`;

/**
 * Returns the URL-based Claude marketplace to publish for a release; each plugin points at
 * skills/<name> on the built tag.
 */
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
      path: `${isGroupEntry(entry) ? GROUPS_REL : 'skills'}/${entry.name}`,
      ref: builtTag(version),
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
function tableRows(entries: any[], version: string): string {
  return entries
    .map(
      (entry: any) =>
        `      <tr><td>${htmlEscape(entry.name)}</td><td>${htmlEscape(
          entry.description,
        )}</td><td>${htmlEscape(version)}</td></tr>`,
    )
    .join('\n');
}

function skillTable(entries: any[], version: string): string {
  return `  <table>
    <thead>
      <tr><th>Name</th><th>Description</th><th>Version</th></tr>
    </thead>
    <tbody>
${tableRows(entries, version)}
    </tbody>
  </table>`;
}

/** The marketplace's skill entries; a group entry holds no skill. */
const skillEntries = (market: any): any[] => (market.plugins ?? []).filter((entry: any) => !isGroupEntry(entry));

/** One section per group, then the skills in no group; without groups, the one table of all skills. */
function skillSections(market: any, version: string, base: string): string {
  const skills = skillEntries(market);
  const groups = marketGroups(market);
  if (groups.length === 0) return skillTable(skills, version);
  const sections = groups.map((group) => groupSection(market, group, version, base));
  const grouped = new Set(groups.flatMap((group) => group.skills));
  const others = skills.filter((entry) => !grouped.has(entry.name));
  if (others.length > 0) sections.push(`  <h2>Other skills</h2>\n${skillTable(others, version)}`);
  return sections.join('\n');
}

function groupSection(market: any, group: Group, version: string, base: string): string {
  const members = skillEntries(market).filter((entry) => group.skills.includes(entry.name));
  return `  <h2>${htmlEscape(group.name)}</h2>
  <p>${htmlEscape(group.description)}</p>
  <p>Claude Code: <code>${htmlEscape(`claude plugin install ${group.name}@${market.name}`)}</code></p>
  <p>OpenCode catalog: <code>${htmlEscape(`${base}opencode/${GROUPS_REL}/${group.name}/`)}</code></p>
${skillTable(members, version)}`;
}

/** The settings.json block that adds the marketplace and enables every skill plugin. */
function claudeSettings(market: any, name: string, base: string): any {
  const enabledPlugins: Record<string, boolean> = {};
  for (const entry of skillEntries(market)) enabledPlugins[`${entry.name}@${name}`] = true;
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

/** Returns the static Pages index: the skills by group and the install snippets. */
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
${skillSections(market, version, base)}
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

/** A skill's built folder, dist/skills/<name>; throws BuildError naming the build when it is missing. */
function builtSkill(root: string, skill: SkillDir): SkillFiles {
  const dir = join(root, DIST, skill.name);
  if (!isDirectory(dir)) throw new BuildError(`${DIST}/${skill.name} is missing: run pnpm run build`);
  return { ...skill, dir, files: skillFiles(dir) };
}

/** Python's sort by name: code-unit order, never locale order. */
function byName(left: SkillDir, right: SkillDir): number {
  if (left.name < right.name) return -1;
  return left.name > right.name ? 1 : 0;
}

/** Where the frontmatter's content starts and ends, and the EOL its opening line uses. */
type FrontmatterBounds = { start: number; close: number; eol: string };

/** The parsed frontmatter region and the UTF-8 text it was parsed from. */
type ParsedFrontmatter = {
  yaml: typeof import('yaml');
  doc: Document;
  bounds: FrontmatterBounds;
  where: string;
};

/** Everything placing the stamp inside an existing metadata pair needs. */
type MetadataStamp = ParsedFrontmatter & { pair: Pair<unknown, unknown>; stamp: string };

/** The message for a layout the byte insertion cannot stamp. */
const UNSUPPORTED_LAYOUT =
  'unsupported frontmatter layout: the mapping must start at column 0 and must not use a document end marker';
const UNSUPPORTED_STYLE = 'unsupported frontmatter layout: the mapping must be written in block style';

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
  const doc = yaml.parseDocument(region, {
    version: '1.1',
    uniqueKeys: false,
    logLevel: 'error',
    keepSourceTokens: true,
  });
  const invalid = doc.errors[0];
  if (invalid !== undefined) {
    throw new BuildError(`${where}: frontmatter is not valid YAML: ${invalid.message}`);
  }
  if (doc.contents !== null && !yaml.isMap(doc.contents)) {
    throw new BuildError(`${where}: frontmatter must be a YAML mapping`);
  }
  return doc;
}

/** Rejects the layouts a top-level insertion would break. */
function requireSupportedLayout(text: string, options: ParsedFrontmatter): void {
  const { yaml, doc, bounds, where } = options;
  const contents = doc.contents;
  if (!yaml.isMap(contents)) return;
  if (contents.flow === true) throw new BuildError(`${where}: ${UNSUPPORTED_STYLE}`);
  const metadataKeys = contents.items.filter((item) => keyText(yaml, doc, item.key) === 'metadata').length;
  if (metadataKeys > 1) throw new BuildError(`${where}: frontmatter has more than one 'metadata' key`);
  const indented = contents.items.length > 0 && entryIndent(text, options, contents) !== '';
  const region = text.slice(bounds.start, bounds.close);
  if (indented || /^\.\.\.[ \t]*\r?$/m.test(region)) {
    throw new BuildError(`${where}: ${UNSUPPORTED_LAYOUT}`);
  }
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
function entryIndent(text: string, options: ParsedFrontmatter, map: YAMLMap<unknown, unknown>): string {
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

/** The offset just past the line that contains offset, or -1 when no newline follows. */
function lineEndAfter(text: string, offset: number): number {
  const newline = text.indexOf('\n', offset);
  return newline === -1 ? -1 : newline + 1;
}

/** The offset where the stamp goes: past the header line and any anchor or tag lines after it. */
function insertionOffset(text: string, options: MetadataStamp): number {
  const { yaml, pair, bounds, where } = options;
  const range = nodeRange(yaml, pair.key);
  let offset = range === undefined ? -1 : lineEndAfter(text, bounds.start + range[1]);
  if (offset === -1) throw new BuildError(`${where}: cannot locate the metadata header line`);
  for (const token of pair.srcToken?.sep ?? []) {
    if (token.type !== 'anchor' && token.type !== 'tag') continue;
    offset = Math.max(offset, lineEndAfter(text, bounds.start + token.offset));
  }
  return offset;
}

/** Inserts the stamp after the value's properties, at indent. */
function insertAfterHeader(source: Buffer, text: string, options: MetadataStamp, indent: string): Buffer {
  const offset = insertionOffset(text, options);
  return insertAt(source, text, offset, `${indent}${options.stamp}${options.bounds.eol}`, options.where);
}

/** Throws unless the metadata key is written literally, the only shape the runtime reader reads. */
function requirePlainMetadataKey(text: string, options: MetadataStamp): void {
  const { yaml, pair, bounds, where } = options;
  const range = nodeRange(yaml, pair.key);
  const offset = range === undefined ? -1 : bounds.start + range[0];
  const start = offset === -1 ? -1 : text.lastIndexOf('\n', offset - 1) + 1;
  const newline = start === -1 ? -1 : text.indexOf('\n', start);
  const line = start === -1 ? '' : text.slice(start, newline === -1 ? text.length : newline);
  // A byte order mark is stripped at the start of the parsed region, so YAML reads `metadata` there;
  // the runtime reader accepts the same prefix.
  if (!/^\uFEFF?(?:"metadata"|'metadata'|metadata)\s*:/.test(line)) {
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
  const resolved: unknown = value.toJS(doc);
  if (isMapping(resolved) && Object.hasOwn(resolved, STAMP_KEY)) {
    throw new BuildError(`${where}: the release stamp is already present`);
  }
  return insertAfterHeader(source, text, options, entryIndent(text, options, value));
}

/** A copy of source with insert placed at the character offset's byte position, keeping other bytes. */
function insertAt(source: Buffer, text: string, offset: number, insert: string, where: string): Buffer {
  const prefix = text.slice(0, offset);
  const bytes = Buffer.from(prefix, 'utf8');
  const at = Buffer.byteLength(prefix, 'utf8');
  if (!source.subarray(0, at).equals(bytes)) {
    throw new BuildError(`${where}: the frontmatter is not valid UTF-8, so the release stamp cannot be placed`);
  }
  return Buffer.concat([source.subarray(0, at), Buffer.from(insert, 'utf8'), source.subarray(at)]);
}

/**
 * Returns source with the release stamped into the frontmatter's metadata block, inserting bytes into
 * the original buffer rather than re-serializing the YAML. Throws BuildError, naming where, when the
 * source has no frontmatter, no valid YAML mapping, or metadata that cannot take the stamp.
 */
export function stampSkill(source: Buffer, version: string, where: string, yaml: typeof import('yaml')): Buffer {
  // The structure is read from the UTF-8 view, as validate() reads it, and only the chosen offset is
  // translated back to a byte position in the original buffer.
  const text = source.toString('utf8');
  const bounds = frontmatterBounds(text, where);
  const doc = parseFrontmatter(yaml, text.slice(bounds.start, bounds.close), where);
  const parsed = { yaml, doc, bounds, where };
  requireSupportedLayout(text, parsed);
  const stamp = `${STAMP_KEY}: "${version}"`;
  const pair = metadataPair(yaml, doc);
  if (pair === undefined) {
    return insertAt(source, text, bounds.close, `metadata:${bounds.eol}  ${stamp}${bounds.eol}`, where);
  }
  return stampMetadata(source, text, { ...parsed, pair, stamp });
}

/** Copies one skill into the flat opencode/<name>/: SKILL.md is stamped, other files keep their bytes. */
function copySkill(skill: SkillFiles, opencode: string, version: string, yaml: typeof import('yaml')): void {
  const { dir: skillDir, name, files } = skill;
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

/** Writes the copied skills and their index.json into one OpenCode catalog folder. */
function writeCatalog(
  opencode: string,
  filesBySkill: SkillFiles[],
  version: string,
  yaml: typeof import('yaml'),
): void {
  for (const skill of filesBySkill) copySkill(skill, opencode, version, yaml);
  const catalog = filesBySkill.map(({ name, files }) => ({ name, version, files }));
  mkdirSync(opencode, { recursive: true });
  writeJson(join(opencode, 'index.json'), { skills: catalog });
}

type Catalog = { dir: string; skills: SkillFiles[] };

/** The full catalog and one per group, which OpenCode needs below its own index URL. */
function catalogs(temp: string, market: any, filesBySkill: SkillFiles[]): Catalog[] {
  const opencode = join(temp, 'opencode');
  const perGroup = marketGroups(market).map((group) => ({
    dir: join(opencode, GROUPS_REL, group.name),
    skills: filesBySkill.filter((skill) => group.skills.includes(skill.name)),
  }));
  return [{ dir: opencode, skills: filesBySkill }, ...perGroup];
}

/** True when path parses with the release stamp; a read that fails counts as a failed stamp. */
function stampReadsBack(path: string, version: string): boolean {
  try {
    const frontmatter = readFrontmatter(readFileSync(path, 'utf8'));
    if (!frontmatter.ok) return false;
    const { metadata } = frontmatter.data;
    return isMapping(metadata) && metadata[STAMP_KEY] === version;
  } catch {
    return false;
  }
}

/** Fails the build unless every copied SKILL.md reads back with the release stamp. */
export function checkStamps(opencode: string, names: string[], version: string): void {
  for (const name of names) {
    if (!stampReadsBack(join(opencode, name, 'SKILL.md'), version)) {
      throw new BuildError(`${name}: the release stamp does not read back`);
    }
  }
}

/** Builds the static catalogs for a release into out, returning an exit code. */
export async function buildPages(version: string, out: string, slug: string, root: string): Promise<number> {
  // The runtime ignores a stamp past the shared release limit, so fail here rather than publish one.
  if (version.length > MAX_VERSION_LENGTH) {
    console.error(`error: invalid version '${version}' (longer than ${MAX_VERSION_LENGTH} characters)`);
    return 1;
  }
  if (!VERSION_RE.test(version)) {
    console.error(`error: invalid version '${version}' (expected X.Y.Z)`);
    return 1;
  }
  if (!outUsable(out)) {
    console.error(`error: output directory not empty: ${out}`);
    return 1;
  }
  if ((await validate(root)) !== 0) return 1;

  // The catalog is flat and keyed by name, so it keeps the name order whatever the module.
  const dirs = skillDirs(root).sort(byName);
  if (dirs.length === 0) {
    console.error('error: no skills found');
    return 1;
  }
  let filesBySkill: SkillFiles[];
  try {
    filesBySkill = dirs.map((skill) => builtSkill(root, skill));
  } catch (error) {
    if (!(error instanceof BuildError)) throw error;
    console.error(`error: ${error.message}`);
    return 1;
  }

  // validate() read and checked the committed marketplace, so this read cannot fail here.
  const market = JSON.parse(readFileSync(join(root, MARKET_REL), 'utf8'));
  const claudeMarket = claudeMarketplace(market, version, slug);
  const page = indexPage(market, version, slug);
  // The CLI loaded yaml before it built, so this gives the cached package.
  const yaml = await loadYaml();

  let temp: string;
  try {
    temp = mkdtempSync(join(dirname(out), '.build-'));
  } catch (error) {
    console.error(`error: cannot create a build directory in ${dirname(out)}: ${errorMessage(error)}`);
    return 1;
  }
  try {
    for (const { dir, skills } of catalogs(temp, market, filesBySkill)) {
      writeCatalog(dir, skills, version, yaml);
      checkStamps(
        dir,
        skills.map(({ name }) => name),
        version,
      );
    }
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
