import { createHash } from 'node:crypto';
import * as nodeFs from 'node:fs/promises';
import { dirname, join, relative, isAbsolute, resolve } from 'node:path';
import type { Caller, InstallFiles, InstallFs, InstallSource } from './conductor.types.mts';
import { decodeJson, fail } from './github.mts';
import { folderIsProject } from './keeper.mts';
import { WORKFLOWS, claimEntries, t3Home, unfinishedRuns } from './server.mts';
import { commandStore } from './store.mts';

const FOLDER = 'project-conductor';
const ENTRY_FILE = `${FOLDER}.mjs`;
const ENTRY_TMP = `.${ENTRY_FILE}.tmp`;
const RECORD = 'install.json';
const NOT_SHIPPED = 'cli.mjs';
const DEFINITION_FILE = /\.(ts|mts|js|mjs)$/;
// The quotes sit inside the value, so no quote follows `from` in this source (the build's specifier scan).
const ENTRY_SPECIFIER = "'./project-conductor/conductor.mjs'";
const KEEPER_KEY = 'project-conductor/keeper';
const CANCEL_PREFIX = 'project-conductor/cancel/';
/** The store entries `remove` deletes: this server's caches; `run/` and `restart/` hold the owner's records. */
const CACHE_PREFIXES = [
  KEEPER_KEY,
  'project-conductor/notice/',
  'project-conductor/pass/',
  'project-conductor/project/',
  'project-conductor/smoke/',
  'project-conductor/webhook/',
  'project-conductor/triggers/',
];
export const ENTRY = `// Installed by project-conductor. Do not edit.\nimport { definitions } from ${ENTRY_SPECIFIER};\nexport default definitions.map((definition) => T3.workflow(definition.name, definition.options(), definition.body()));\n`;

/** `T3CODE_WORKFLOWS`, else `<T3 home>/workflows`; the variable must name a folder, not one definition file. */
export function workflowsDir(env: NodeJS.ProcessEnv, home: string): string {
  const named = env.T3CODE_WORKFLOWS;
  if (named === undefined || named === '') return join(t3Home(env, home), 'workflows');
  if (DEFINITION_FILE.test(named)) throw new Error('T3CODE_WORKFLOWS must name a folder, not one definition file');
  return named;
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

const isMissing = (e: unknown): boolean => (e as NodeJS.ErrnoException)?.code === 'ENOENT';

/** The files under `root`; a missing folder throws unless `optional`, which only the installed folder may be. */
async function listFiles(root: string, optional = false, prefix = ''): Promise<string[]> {
  const found: string[] = [];
  const entries = await nodeFs.readdir(join(root, prefix), { withFileTypes: true }).catch((e) => {
    if (optional && prefix === '' && isMissing(e)) return [];
    throw e;
  });
  for (const e of entries) {
    const rel = prefix === '' ? e.name : `${prefix}/${e.name}`;
    if (e.isDirectory()) found.push(...(await listFiles(root, optional, rel)));
    else found.push(rel);
  }
  return found.sort();
}

async function readAll(root: string, names: string[], into: InstallFiles, prefix: string): Promise<void> {
  for (const name of names) into[`${prefix}${name}`] = await nodeFs.readFile(join(root, name), 'utf8');
}

/** The files of a source by path under `project-conductor/`; the installer's own `cli.mjs` stays out. */
async function sourceFiles(src: InstallSource): Promise<InstallFiles> {
  const files: InstallFiles = {};
  const modules = (await listFiles(src.modulesDir)).filter((n) => n !== NOT_SHIPPED);
  await readAll(src.modulesDir, modules, files, '');
  await readAll(src.templatesDir, await listFiles(src.templatesDir), files, 'templates/');
  if (!Object.hasOwn(files, 'conductor.mjs')) throw new Error(`the source holds no conductor.mjs: ${src.modulesDir}`);
  return files;
}

const stays = (base: string, rel: string): boolean => {
  const r = relative(resolve(base), resolve(base, rel));
  return r !== '' && !r.startsWith('..') && !isAbsolute(r);
};

async function oldRecord(base: string): Promise<string[]> {
  try {
    const record = JSON.parse(await nodeFs.readFile(join(base, RECORD), 'utf8'));
    return Object.keys(record.files ?? {});
  } catch {
    return [];
  }
}

/** The keys under one store prefix; a failed call throws, since a busy server must not read as idle. */
async function storeKeys(t3: Caller, prefix: string): Promise<string[]> {
  const entries = await commandStore(t3).entries(prefix);
  if (!Array.isArray(entries)) throw new Error(`the store cannot be read: ${entries.failed}`);
  return entries.map((entry) => entry.key);
}

/** Unfinished runs of either workflow, then claim and cancel entries, each named; null when there are none. */
export async function refusal(t3: Caller): Promise<string | null> {
  const parts: string[] = [];
  const runs = await unfinishedRuns(t3, WORKFLOWS);
  if (runs.length > 0) parts.push(`unfinished runs: ${runs.join(', ')}`);
  const claims = await claimEntries(t3);
  if (claims.length > 0) parts.push(`claim entries in the store: ${claims.join(', ')}`);
  const cancels = await storeKeys(t3, CANCEL_PREFIX);
  if (cancels.length > 0) parts.push(`cancel entries in the store: ${cancels.join(', ')}`);
  return parts.length === 0 ? null : parts.join('; ');
}

async function refuseIfBusy(t3: Caller): Promise<void> {
  const reason = await refusal(t3);
  if (reason !== null) throw new Error(`refused: ${reason}`);
}

async function writeModules(base: string, files: InstallFiles, fs: InstallFs): Promise<string[]> {
  const written: string[] = [];
  for (const [rel, text] of Object.entries(files)) {
    await fs.mkdir(dirname(join(base, rel)), { recursive: true });
    await fs.writeFile(join(base, rel), text);
    written.push(`${FOLDER}/${rel}`);
  }
  return written;
}

async function writeEntry(dir: string, fs: InstallFs): Promise<void> {
  await fs.writeFile(join(dir, ENTRY_TMP), ENTRY);
  await fs.rename(join(dir, ENTRY_TMP), join(dir, ENTRY_FILE));
}

/**
 * Copies the modules, the templates and the record, then the entry last (through a dot-file the loader
 * ignores). Refuses while a run is unfinished or a claim entry is in the store.
 */
export async function install(
  dir: string,
  src: InstallSource,
  t3: Caller,
  fs: InstallFs = nodeFs,
): Promise<{ written: string[]; removed: string[] }> {
  await refuseIfBusy(t3);
  const base = join(dir, FOLDER);
  const files = await sourceFiles(src);
  const old = await oldRecord(base);
  await fs.rm(join(dir, ENTRY_FILE), { force: true });
  await fs.mkdir(base, { recursive: true });
  const written = await writeModules(base, files, fs);
  const removed = old.filter((rel) => !Object.hasOwn(files, rel) && stays(base, rel));
  for (const rel of removed) await fs.rm(join(base, rel), { force: true });
  const hashes = Object.fromEntries(Object.entries(files).map(([rel, text]) => [rel, sha256(text)]));
  await fs.writeFile(join(base, RECORD), `${JSON.stringify({ files: hashes }, null, 2)}\n`);
  await writeEntry(dir, fs);
  return { written: [...written, `${FOLDER}/${RECORD}`, ENTRY_FILE], removed };
}

/** Compares the installed files with the source; paths are relative to `dir`. */
export async function check(
  dir: string,
  src: InstallSource,
): Promise<{ missing: string[]; differing: string[]; extra: string[] }> {
  const want = await sourceFiles(src);
  const base = join(dir, FOLDER);
  const missing: string[] = [];
  const differing: string[] = [];
  for (const [rel, text] of Object.entries(want)) {
    const have = await nodeFs.readFile(join(base, rel), 'utf8').catch(() => null);
    if (have === null) missing.push(`${FOLDER}/${rel}`);
    else if (have !== text) differing.push(`${FOLDER}/${rel}`);
  }
  const entry = await nodeFs.readFile(join(dir, ENTRY_FILE), 'utf8').catch(() => null);
  if (entry === null) missing.push(ENTRY_FILE);
  else if (entry !== ENTRY) differing.push(ENTRY_FILE);
  const extra = (await listFiles(base, true))
    .filter((rel) => !Object.hasOwn(want, rel) && rel !== RECORD)
    .map((r) => `${FOLDER}/${r}`);
  return { missing, differing, extra };
}

/** Deletes this server's cache entries under every prefix, in key order, and answers the keys it deleted. */
async function deleteCaches(t3: Caller): Promise<string[]> {
  const deleted: string[] = [];
  for (const prefix of CACHE_PREFIXES) {
    for (const key of await storeKeys(t3, prefix)) {
      const r = await t3(['workflow', 'store', 'delete', key]);
      if (r.code !== 0) fail('t3 workflow store delete', r);
      deleted.push(key);
    }
  }
  return deleted;
}

/**
 * Removes the entry, the folder and the record; refuses like `install`. It deletes this server's caches — the keeper
 * folder, the notices, the project entries, the webhook observations and the trigger bounds — and keeps the `run/` and
 * `restart/` records, which hold the owner's cancels, stops and takeovers. The GitHub hooks and the secret file stay.
 */
export async function remove(dir: string, t3: Caller): Promise<{ entries: string[] }> {
  await refuseIfBusy(t3);
  await nodeFs.rm(join(dir, ENTRY_FILE), { force: true });
  await nodeFs.rm(join(dir, FOLDER), { force: true, recursive: true });
  return { entries: await deleteCaches(t3) };
}

/** The keeper folder a plain install keeps as it is, or null when none is recorded; a failed read is null too. */
export async function keeperEntry(t3: Caller): Promise<string | null> {
  try {
    const rows = decodeJson('t3 workflow store list', await t3(['workflow', 'store', 'list', KEEPER_KEY, '--json']));
    const found = Array.isArray(rows) ? rows.find((row: any) => row?.key === KEEPER_KEY) : undefined;
    const folder = found?.value?.folder;
    return typeof folder === 'string' && folder !== '' ? folder : null;
  } catch {
    return null;
  }
}

/**
 * `install --project <folder>`: records this server's keeper folder, the T3 project a helper turn runs in, verified
 * first with `t3 thread list --project`; a folder that fails is refused and nothing is written.
 */
export async function recordKeeper(t3: Caller, folder: string): Promise<'written' | { refused: string }> {
  if (!(await folderIsProject(t3, folder))) {
    return {
      refused: `the keeper folder ${folder} is not a T3 project: open that folder in T3 Code, or name the right one`,
    };
  }
  const r = await t3(['workflow', 'store', 'set', KEEPER_KEY, JSON.stringify({ folder })]);
  if (r.code !== 0) fail('t3 workflow store set', r);
  return 'written';
}
