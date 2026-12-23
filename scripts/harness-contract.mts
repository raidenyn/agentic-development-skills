// Guards the checked-in harness event contract. Any change to the contract set must be
// acknowledged with a note that says what the user was told; a non-additive change to
// contract.json also needs a raised eventVersion, because stored harness events and the
// agent-stats parser in raidenyn/server-config compare against it.
//
// The fingerprint makes an edit loud. The base diff compares contract.json with the version on
// origin/main (or --base) and names every removed event, attribute or value. Git is injectable so
// the unit test can run without starting a process.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const REPO = join(import.meta.dirname, '..');
const CONTRACT_DIR = 'contracts/harness-events';
const CONTRACT_JSON = `${CONTRACT_DIR}/contract.json`;
const ACKNOWLEDGED = `${CONTRACT_DIR}/acknowledged.json`;
const EXAMPLES = `${CONTRACT_DIR}/examples`;

const FIXTURES = [
  'PreToolUse-Write-agent',
  'PostToolUse-Write-agent',
  'PreToolUse-Bash',
  'PostToolUse-Bash',
  'SessionStart-compact',
  'SessionStart-startup',
  'Stop',
];

/** Every checked-in path the fingerprint covers, except the examples, which are listed from disk. */
export const CONTRACT_FILES: string[] = [
  CONTRACT_JSON,
  'tests/unit/harness-contract.test.mts',
  'modules/verify-gate/tests/integration/contract.test.mts',
  'modules/hook-runtime/tests/integration/contract.test.mts',
  'modules/rule-engine/tests/integration/contract.test.mts',
  'scripts/harness-contract.mts',
  ...FIXTURES.map((name) => `tests/support/fixtures/claude/${name}.json`),
];

export interface Entry {
  path: string;
  content: Buffer;
}

export interface AttributeSpec {
  type: 'string' | 'int';
  presence: 'always' | 'optional';
  values: string[] | null;
  rule: string;
}

export interface NotSentSpec {
  rule: string;
  values?: Record<string, string[]>;
}

export interface EventSpec {
  attributes: Record<string, AttributeSpec>;
  notSent: NotSentSpec[];
}

export interface PhaseReport {
  line: Record<string, unknown>;
  names: string[];
  entry: string;
  entryRule?: string;
  maxEntries: number;
  maxMs: number;
  maxBytes: number;
  readRule?: string;
}

export interface Contract {
  eventVersion: number;
  envelope: Record<string, unknown>;
  events: Record<string, EventSpec>;
  phaseReport: PhaseReport;
}

export interface Acknowledged {
  fingerprint: string;
  files: Record<string, string>;
  note: string;
}

export interface Args {
  command: 'check' | 'acknowledge';
  base?: string;
  note?: string;
}

export interface MainDeps {
  root?: string;
  git?: (args: string[]) => string;
}

const sha256 = (content: Buffer): string => createHash('sha256').update(content).digest('hex');

/** sha256 over the path-sorted `path\nsha256(content)\n` lines, so order never matters. */
export function fingerprint(entries: Entry[]): string {
  const sorted = [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const hash = createHash('sha256');
  for (const entry of sorted) hash.update(`${entry.path}\n${sha256(entry.content)}\n`);
  return hash.digest('hex');
}

/** Structural equality, so reordering object keys never looks like a change. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => sameValue(item, b[index]));
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => key in b && sameValue(a[key], b[key]));
  }
  return false;
}

function valueBreaks(event: string, name: string, base: string[] | null, head: string[] | null): string[] {
  if (base === null) {
    return head === null ? [] : [`restricted ${name} (${event}) from free-form to a fixed set`];
  }
  if (head === null) return [];
  const kept = new Set(head);
  return base.filter((value) => !kept.has(value)).map((value) => `removed value ${value} (${event}.${name})`);
}

function attributeBreaks(event: string, base: EventSpec, head: EventSpec): string[] {
  const breaks: string[] = [];
  for (const [name, spec] of Object.entries(base.attributes)) {
    const next = head.attributes[name];
    if (next === undefined) {
      breaks.push(`removed ${name} (${event} attribute)`);
      continue;
    }
    if (next.type !== spec.type) breaks.push(`changed type ${name} (${event}): ${spec.type} -> ${next.type}`);
    if (spec.presence === 'always' && next.presence !== 'always') {
      breaks.push(`${event}.${name}: presence changed from always to ${next.presence}`);
    }
    breaks.push(...valueBreaks(event, name, spec.values, next.values));
  }
  return breaks;
}

function phaseBreaks(base: PhaseReport, head: PhaseReport): string[] {
  const breaks: string[] = [];
  const kept = new Set(head.names);
  for (const name of base.names) if (!kept.has(name)) breaks.push(`removed phaseReport.names entry ${name}`);
  if (base.entry !== head.entry) breaks.push('changed phaseReport.entry');
  if (!sameValue(base.line, head.line)) breaks.push('changed phaseReport.line');
  if (head.maxEntries < base.maxEntries) {
    breaks.push(`lowered phaseReport.maxEntries: ${base.maxEntries} -> ${head.maxEntries}`);
  }
  if (head.maxMs < base.maxMs) breaks.push(`lowered phaseReport.maxMs: ${base.maxMs} -> ${head.maxMs}`);
  if (head.maxBytes < base.maxBytes) {
    breaks.push(`lowered phaseReport.maxBytes: ${base.maxBytes} -> ${head.maxBytes}`);
  }
  return breaks;
}

function envelopeBreaks(base: Record<string, unknown>, head: Record<string, unknown>): string[] {
  return Object.keys(base)
    .filter((key) => !(key in head) || !sameValue(base[key], head[key]))
    .map((key) => `changed envelope.${key}`);
}

/** Every removal or narrowing that would break a reader, unless the event version rose. */
export function contractBreaks(base: Contract, head: Contract): string[] {
  if (head.eventVersion > base.eventVersion) return [];
  const breaks: string[] = [];
  for (const [event, spec] of Object.entries(base.events)) {
    const next = head.events[event];
    if (next === undefined) breaks.push(`removed event ${event}`);
    else breaks.push(...attributeBreaks(event, spec, next));
  }
  return [
    ...breaks,
    ...phaseBreaks(base.phaseReport, head.phaseReport),
    ...envelopeBreaks(base.envelope, head.envelope),
  ];
}

/** The warning a changed fingerprint prints: what changed, the duty and the acknowledge command. */
export function checkMessage(changed: string[]): string {
  return [
    `harness event contract changed: ${changed.join(', ')}.`,
    'Tell the user before going on: this change may break comparison with harness events already stored and the agent-stats parser (raidenyn/server-config).',
    'A removed or renamed field or value, or a changed type, needs a raised eventVersion.',
    'After the user agreed, run `node scripts/harness-contract.mts acknowledge --note "<what you told the user>"`.',
  ].join(' ');
}

function flagValue(argv: string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  if (index < 0) return undefined;
  const value = argv[index + 1];
  return value === undefined || value.startsWith('--') ? undefined : value;
}

export function parseArgs(argv: string[]): Args {
  if (argv[0] === 'acknowledge') {
    const note = flagValue(argv, '--note');
    return note === undefined ? { command: 'acknowledge' } : { command: 'acknowledge', note };
  }
  const base = flagValue(argv, '--base');
  return base === undefined ? { command: 'check' } : { command: 'check', base };
}

function listExamples(root: string): string[] {
  const dir = join(root, EXAMPLES);
  let names: string[];
  try {
    names = readdirSync(dir, { recursive: true, encoding: 'utf8' });
  } catch {
    return [];
  }
  return names
    .filter((name) => {
      try {
        return statSync(join(dir, name)).isFile();
      } catch {
        return false;
      }
    })
    .map((name) => `${EXAMPLES}/${name.replaceAll('\\', '/')}`)
    .sort();
}

function readEntries(root: string, paths: string[]): Entry[] {
  const entries: Entry[] = [];
  for (const path of paths) {
    try {
      entries.push({ path, content: readFileSync(join(root, path)) });
    } catch {
      // A missing fingerprinted file stays absent here and shows up as a removed path.
    }
  }
  return entries;
}

const contractEntries = (root: string): Entry[] => readEntries(root, [...CONTRACT_FILES, ...listExamples(root)]);

const fileHashes = (entries: Entry[]): Record<string, string> =>
  Object.fromEntries(entries.map((entry) => [entry.path, sha256(entry.content)]));

function changedFiles(previous: Record<string, string>, entries: Entry[]): string[] {
  const current = fileHashes(entries);
  const changed = new Set<string>();
  for (const [path, hash] of Object.entries(current)) if (previous[path] !== hash) changed.add(path);
  for (const path of Object.keys(previous)) if (!(path in current)) changed.add(path);
  return [...changed].sort();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringMap(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((item) => typeof item === 'string');
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isValueMap(value: unknown): value is Record<string, string[]> {
  return isRecord(value) && Object.values(value).every(isStringArray);
}

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

function isAcknowledged(value: unknown): value is Acknowledged {
  return (
    isRecord(value) &&
    typeof value.fingerprint === 'string' &&
    isStringMap(value.files) &&
    typeof value.note === 'string'
  );
}

function isNotSentSpec(value: unknown): value is NotSentSpec {
  return isRecord(value) && typeof value.rule === 'string' && (value.values === undefined || isValueMap(value.values));
}

function isAttributeSpec(value: unknown): value is AttributeSpec {
  return (
    isRecord(value) &&
    (value.type === 'string' || value.type === 'int') &&
    (value.presence === 'always' || value.presence === 'optional') &&
    typeof value.rule === 'string' &&
    (value.values === null || isStringArray(value.values))
  );
}

function isEventSpec(value: unknown): value is EventSpec {
  return (
    isRecord(value) &&
    isRecord(value.attributes) &&
    Object.values(value.attributes).every(isAttributeSpec) &&
    Array.isArray(value.notSent) &&
    value.notSent.every(isNotSentSpec)
  );
}

/** One documented phase-line field: a type in the reader's set and a required flag. */
const PHASE_LINE_TYPES = ['string', 'number', 'boolean'];

function isPhaseLineField(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && PHASE_LINE_TYPES.includes(value.type as string) && typeof value.required === 'boolean';
}

/**
 * The documented phase-line shape: four typed fields, with the phase name list named by
 * `valuesFrom` (so `phaseReport.names` is its one home) and the fallback on phase.
 */
function isPhaseLine(value: unknown): boolean {
  if (!isRecord(value) || !isPhaseLineField(value.phase)) return false;
  const phase = value.phase;
  return (
    phase.valuesFrom === 'phaseReport.names' &&
    typeof phase.fallback === 'string' &&
    isPhaseLineField(value.ms) &&
    isPhaseLineField(value.ok) &&
    isPhaseLineField(value.cached)
  );
}

function isPhaseReport(value: unknown): value is PhaseReport {
  return (
    isRecord(value) &&
    isPhaseLine(value.line) &&
    isStringArray(value.names) &&
    value.names.length > 0 &&
    typeof value.entry === 'string' &&
    isPositiveInteger(value.maxEntries) &&
    isPositiveInteger(value.maxMs) &&
    isPositiveInteger(value.maxBytes) &&
    (value.entryRule === undefined || typeof value.entryRule === 'string') &&
    (value.readRule === undefined || typeof value.readRule === 'string')
  );
}

/** The documented envelope shape: path, resource, scope, body, time source and wrapper names. */
function isEnvelope(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.path === 'string' &&
    isRecord(value.resource) &&
    typeof value.resource['service.name'] === 'string' &&
    typeof value.scope === 'string' &&
    isRecord(value.body) &&
    value.body.from === 'event.name' &&
    isRecord(value.timeUnixNano) &&
    value.timeUnixNano.kind === 'milliseconds-plus-000000' &&
    isRecord(value.timeUnixNano.sources) &&
    typeof value.timeUnixNano.sources['harness.versions'] === 'string' &&
    typeof value.timeUnixNano.sources['harness.verify_run'] === 'string' &&
    isRecord(value.types) &&
    typeof value.types.int === 'string' &&
    typeof value.types.string === 'string'
  );
}

function isContract(value: unknown): value is Contract {
  return (
    isRecord(value) &&
    isPositiveInteger(value.eventVersion) &&
    isEnvelope(value.envelope) &&
    isRecord(value.events) &&
    Object.values(value.events).every(isEventSpec) &&
    isPhaseReport(value.phaseReport)
  );
}

function readAcknowledged(root: string): Acknowledged | null {
  try {
    const value: unknown = JSON.parse(readFileSync(join(root, ACKNOWLEDGED), 'utf8'));
    return isAcknowledged(value) ? value : null;
  } catch {
    return null;
  }
}

function readContract(root: string): Contract | null {
  try {
    const value: unknown = JSON.parse(readFileSync(join(root, CONTRACT_JSON), 'utf8'));
    return isContract(value) ? value : null;
  } catch {
    return null;
  }
}

const gitRunner =
  (root: string) =>
  (args: string[]): string =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: Infinity });

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

type BaseRead =
  | { kind: 'contract'; contract: Contract }
  | { kind: 'skip'; reason: string }
  | { kind: 'invalid'; ref: string; reason: string };

function readBase(base: string | undefined, git: (args: string[]) => string): BaseRead {
  let ref: string;
  try {
    ref = base ?? git(['merge-base', 'HEAD', 'origin/main']).trim();
  } catch (error) {
    return { kind: 'skip', reason: errorText(error) };
  }
  if (ref === '') return { kind: 'skip', reason: 'git merge-base returned no commit' };

  let text: string;
  try {
    text = git(['show', `${ref}:${CONTRACT_JSON}`]);
  } catch (error) {
    // A Git failure, including the base not having the contract file at all, is not content we can diff.
    return { kind: 'skip', reason: errorText(error) };
  }

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { kind: 'invalid', ref, reason: errorText(error) };
  }
  return isContract(value)
    ? { kind: 'contract', contract: value }
    : { kind: 'invalid', ref, reason: 'is not a contract' };
}

function withContractJson(changed: string[]): string[] {
  return changed.includes(CONTRACT_JSON) ? changed : [CONTRACT_JSON, ...changed];
}

function checkAgainstBase(read: BaseRead, head: Contract, stale: boolean, changed: string[]): number {
  if (read.kind === 'skip') {
    if (stale) console.log(checkMessage(changed));
    console.error(`harness-contract: base comparison skipped (${read.reason})`);
    return stale ? 1 : 0;
  }
  if (read.kind === 'invalid') {
    console.log(checkMessage(withContractJson(changed)));
    console.error(`harness-contract: base ${read.ref}:${CONTRACT_JSON} is invalid (${read.reason})`);
    return 1;
  }

  const breaks = contractBreaks(read.contract, head);
  if (breaks.length === 0) {
    if (stale) console.log(checkMessage(changed));
    return stale ? 1 : 0;
  }

  console.log(checkMessage(withContractJson(changed)));
  console.log('harness event contract breaks the base without a raised eventVersion:');
  for (const line of breaks) console.log(`- ${line}`);
  return 1;
}

function runCheck(root: string, base: string | undefined, injected: ((args: string[]) => string) | undefined): number {
  const entries = contractEntries(root);
  const acknowledged = readAcknowledged(root);
  const changed = changedFiles(acknowledged?.files ?? {}, entries);
  const stale = acknowledged === null || acknowledged.fingerprint !== fingerprint(entries) || changed.length > 0;

  const head = readContract(root);
  if (head === null) {
    console.log(checkMessage(withContractJson(changed)));
    return 1;
  }

  return checkAgainstBase(readBase(base, injected ?? gitRunner(root)), head, stale, changed);
}

function runAcknowledge(root: string, note: string | undefined): number {
  if (note === undefined || note.trim() === '') {
    console.error('harness-contract: acknowledge needs a non-empty --note');
    return 1;
  }
  const entries = contractEntries(root);
  const record: Acknowledged = { fingerprint: fingerprint(entries), files: fileHashes(entries), note };
  const path = join(root, ACKNOWLEDGED);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
  return 0;
}

export function main(argv: string[], deps: MainDeps = {}): number {
  const root = deps.root ?? REPO;
  const args = parseArgs(argv);
  return args.command === 'acknowledge' ? runAcknowledge(root, args.note) : runCheck(root, args.base, deps.git);
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
