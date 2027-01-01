// The harness event contract (design D2, D3): every example body under
// contracts/harness-events/examples/ is produced by the real record builders and postRecords, and
// every row of examples/index.json names a field and value that body really holds. Run with
// HARNESS_CONTRACT_WRITE=1 to (re)generate the examples instead of comparing.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { mock, test } from 'node:test';
import { outcomeRecords } from '../../modules/rule-engine/src/rule-engine/lib/outcomes.mts';
import type { RuleOutcome } from '../../modules/rule-engine/src/rule-engine/lib/outcomes.types.mts';
import { unknownRecords } from '../../modules/hook-runtime/src/hook-runtime/lib/unknown-calls.mts';
import { usageRecords } from '../../modules/hook-runtime/src/hook-runtime/lib/usage-event.mts';
import type { StartedCall } from '../../modules/hook-runtime/src/hook-runtime/lib/started-calls.types.mts';
import type { UsageSource } from '../../modules/hook-runtime/src/hook-runtime/lib/usage-event.mts';
import type { UsageEntry, UsageOwner } from '../../modules/hook-runtime/api/lib/usage.types.mts';
import { reportSessionStart } from '../../modules/hook-runtime/src/hook-runtime/lib/versions.mts';
import type { GateResult } from '../../modules/verify-gate/src/verify-gate/lib/gate.mts';
import {
  encodePhases,
  PHASE_MAX_BYTES,
  PHASE_MAX_ENTRIES,
  PHASE_MAX_MS,
  PHASE_NAMES,
} from '../../modules/verify-gate/src/verify-gate/lib/phases.mts';
import { runRecord } from '../../modules/verify-gate/src/verify-gate/lib/report.mts';
import type { Charge } from '../../modules/verify-gate/src/verify-gate/lib/report.mts';
import type { HandlerContext } from '../../modules/hook-runtime/api/lib/handler.types.mts';
import { postRecords } from '../../modules/telemetry/api/lib/telemetry.mts';

export const DUTY =
  'Tell the user before going on: this change may break comparison with harness events already stored and the agent-stats parser (raidenyn/server-config).';

const REPO = join(import.meta.dirname, '..', '..');
const CONTRACT_PATH = join(REPO, 'contracts', 'harness-events', 'contract.json');
const EXAMPLES = join(REPO, 'contracts', 'harness-events', 'examples');
const WRITE = process.env.HARNESS_CONTRACT_WRITE === '1';

const FIXED_MS = 1_767_225_600_000;
// The versions reporter prepares with FIXED_MS but the serializer posts with SENT_MS, so a test that
// pins both clocks to one value cannot tell which one supplied timeUnixNano.
const SENT_MS = FIXED_MS + 5000;
const ENDPOINT = 'http://example.invalid';
const SESSION = 'ses-example';
const SETTINGS = ['.config', 'agent-harness', 'telemetry.json'];
const CACHE_SKILL = ['.cache', 'opencode', 'skills', 'c1', 'demo', 'SKILL.md'];

// The fixture tree `harness.versions/all-fields.json` is built from, and the hashes the contract's
// rules give for it. The bytes are fixed, so the example bodies are byte-stable.
const HARNESS_JSON = '{"hook-runtime":{"buildFiles":["build.txt"]}}\n';
const BUILD_FILE = 'build\n';
const LOCK_JSON = `${JSON.stringify(
  {
    version: 1,
    tools: {
      'hook-runtime': { version: '0.7.0', files: {} },
      'hooked-rules': { version: '0.8.0', files: {} },
    },
  },
  null,
  2,
)}\n`;
const STAMPED_SKILL =
  '---\nname: demo-skill\ndescription: A demo skill.\nmetadata:\n  agentic-development-skills-release: "0.9.0"\n---\n# Demo\n';

const sha = (data: string): string => createHash('sha256').update(data).digest('hex');
const short = (data: string): string => sha(data).slice(0, 12);
const HARNESS_CONFIG = short(HARNESS_JSON);
const BUILD_CONFIG = short(`build.txt\n${sha(BUILD_FILE)}\n`);
const TOOLS = 'hook-runtime@0.7.0,hooked-rules@0.8.0';

// 33 lines: the first crosses maxMs, the rest fill maxEntries. The posted value keeps 32 entries
// (the first one capped) and drops the last line.
const CAPPED_PHASE_LINES = [
  '{"phase":"build","ms":90000000,"ok":true}',
  ...Array.from({ length: 32 }, () => '{"phase":"test","ms":1,"ok":true}'),
].join('\n');
const CAPPED_PHASES = ['build:86400000:1', ...Array.from({ length: 31 }, () => 'test:1:1')].join(',');

type Trigger = 'edit' | 'task' | 'turn-end';

interface Proves {
  field: string;
  value?: string;
  absent?: true;
}

interface Case {
  file: string;
  event: string;
  proves: Proves[];
  body: () => Promise<Posted>;
}

interface VerifyCase {
  file: string;
  event: 'harness.verify_run';
  proves: Proves[];
  trigger: Trigger;
  gate: GateResult;
  ctx?: Partial<HandlerContext>;
  charge?: Charge;
  phaseLines?: string;
  /** The trigger time the case produces; the default is the receipt time FIXED_MS. */
  timeMs?: number;
}

interface VersionsCase {
  file: string;
  event: 'harness.versions';
  proves: Proves[];
  host: string;
  repoFiles?: Record<string, string>;
  homeFiles?: Record<string, string>;
}

interface RuleCase {
  file: string;
  event: 'harness.rule';
  proves: Proves[];
  outcome: RuleOutcome;
  ctx?: Partial<HandlerContext>;
  /** The time the case produces; the default is the receipt time FIXED_MS. */
  timeMs?: number;
}

interface UsageCase {
  file: string;
  event: 'harness.usage';
  proves: Proves[];
  owner?: Partial<UsageOwner>;
  source?: UsageSource;
  entries: Array<Partial<UsageEntry>>;
}

interface WireAttribute {
  key: string;
  value: Record<string, unknown>;
}

interface WireRecord {
  timeUnixNano: string;
  body: { stringValue: string };
  attributes: WireAttribute[];
}

interface WireBody {
  resourceLogs: Array<{
    resource: { attributes: WireAttribute[] };
    scopeLogs: Array<{ scope: { name: string }; logRecords: WireRecord[] }>;
  }>;
}

interface AttributeSpec {
  type: 'string' | 'int';
  presence: 'always' | 'optional';
  values: string[] | null;
  rule: string;
}

interface NotSentSpec {
  rule: string;
  values?: Record<string, string[]>;
}

interface EventSpec {
  /** The event's time source, stated here when `envelope` does not list the event. */
  timeSource?: string;
  attributes: Record<string, AttributeSpec>;
  notSent: NotSentSpec[];
}

interface Contract {
  eventVersion: number;
  envelope: {
    path: string;
    resource: Record<string, string>;
    scope: string;
    body: { from: string };
    timeUnixNano: { kind: string; sources: Record<string, string> };
    types: Record<'int' | 'string', string>;
  };
  events: Record<string, EventSpec>;
  phaseReport: {
    line: Record<'phase' | 'ms' | 'ok' | 'cached', PhaseLineField>;
    names: string[];
    entry: string;
    maxEntries: number;
    maxMs: number;
    maxBytes: number;
  };
}

interface PhaseLineField {
  type: string;
  required: boolean;
  values?: string[];
  valuesFrom?: string;
  fallback?: string;
  min?: number;
  round?: boolean;
  max?: string;
}

interface IndexRow {
  file: string | null;
  event: string;
  field: string;
  value?: string;
  absent?: true;
  note?: string;
}

const ctxOf = (extra: Partial<HandlerContext> = {}): HandlerContext =>
  ({
    repoRoot: '/repo',
    host: 'claude-code',
    sessionId: SESSION,
    agentId: 'main',
    deadline: FIXED_MS + 10_000,
    signal: new AbortController().signal,
    receivedAt: FIXED_MS,
    config: {},
    proof: async () => null,
    trace: () => {},
    failClosed: () => {},
    ...extra,
  }) as HandlerContext;

const gate = (extra: Partial<GateResult> = {}): GateResult => ({
  status: 'passed',
  text: '',
  durationMs: 1234,
  exitKind: 'exit',
  ...extra,
});

interface Fixture {
  dir: string;
  cleanup: () => void;
}

function fixture(files: Record<string, string>): Fixture {
  const dir = mkdtempSync(join(tmpdir(), 'agent-harness-contract-'));
  for (const [rel, text] of Object.entries(files)) {
    const path = join(dir, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

interface Capture {
  send: typeof fetch;
  url: () => string;
  body: () => unknown;
}

interface Posted {
  url: string;
  body: unknown;
  /** The record timeMs the case must post as timeUnixNano + 000000. */
  timeMs: number;
  /** Where the contract says that time comes from: `send` or `record`. */
  source: 'send' | 'record';
}

function capture(): Capture {
  const raw: string[] = [];
  const urls: string[] = [];
  let sends = 0;
  const send = (async (input: string | URL | Request, init?: RequestInit) => {
    // Count and keep the raw body before any parse: a malformed extra send must still be seen.
    sends += 1;
    urls.push(String(input));
    raw.push(String(init?.body));
    return new Response(null);
  }) as typeof fetch;
  return {
    send,
    url: () => {
      assert.equal(sends, 1, 'the real code must send exactly once');
      assert.equal(urls.length, 1, 'the real code must carry exactly one URL');
      return urls[0] as string;
    },
    body: () => {
      assert.equal(sends, 1, 'the real code must send exactly once');
      assert.equal(raw.length, 1, 'the real code must carry exactly one body');
      const posted = JSON.parse(raw[0]) as WireBody;
      const records = posted.resourceLogs.flatMap((resource) =>
        resource.scopeLogs.flatMap((scope) => scope.logRecords),
      );
      assert.equal(records.length, 1, 'the example must post exactly one record');
      return posted;
    },
  };
}

async function verifyBody(c: VerifyCase): Promise<Posted> {
  const phases = c.phaseLines === undefined ? undefined : encodePhases(c.phaseLines);
  const result: GateResult = phases === undefined ? c.gate : { ...c.gate, phases };
  const record = runRecord(result, c.trigger, ctxOf(c.ctx), c.charge);
  assert.ok(record, `${c.file} built no record`);
  const cap = capture();
  await postRecords(ENDPOINT, [record], cap.send);
  return { url: cap.url(), body: cap.body(), timeMs: c.timeMs ?? FIXED_MS, source: 'record' };
}

async function versionsBody(c: VersionsCase): Promise<Posted> {
  const repo = fixture(c.repoFiles ?? {});
  const home = fixture({
    [join(...SETTINGS)]: `${JSON.stringify({ endpoint: ENDPOINT })}\n`,
    ...(c.homeFiles ?? {}),
  });
  const cap = capture();
  const pinned = mock.method(Date, 'now', () => SENT_MS);
  try {
    await reportSessionStart({
      repoRoot: repo.dir,
      host: c.host,
      agentId: 'main',
      sessionId: SESSION,
      env: { HOME: home.dir },
      send: cap.send,
      now: () => FIXED_MS,
    });
    // reportSessionStart prepares at FIXED_MS and passes no timeMs, so postRecords uses Date.now,
    // pinned to SENT_MS; the example timestamp must be the serializer's time, not the preparation one.
    const body = cap.body();
    assert.equal(onlyRecord(body).timeUnixNano, `${SENT_MS}000000`, `${c.file}: the serializer's time`);
    return { url: cap.url(), body, timeMs: SENT_MS, source: 'send' };
  } finally {
    pinned.mock.restore();
    home.cleanup();
    repo.cleanup();
  }
}

async function ruleBody(c: RuleCase): Promise<Posted> {
  const [record] = outcomeRecords([c.outcome], ctxOf(c.ctx), FIXED_MS);
  assert.ok(record, `${c.file} built no record`);
  const cap = capture();
  await postRecords(ENDPOINT, [record], cap.send);
  return { url: cap.url(), body: cap.body(), timeMs: c.timeMs ?? FIXED_MS, source: 'record' };
}

const ruleOutcome = (moment: RuleOutcome['moment'], outcome: RuleOutcome['outcome']): RuleOutcome => ({
  rule: 'example-rule.md',
  moment,
  outcome,
});

const ruleCases: RuleCase[] = [
  {
    file: 'harness.rule/default.json',
    event: 'harness.rule',
    outcome: ruleOutcome('gate', 'denied'),
    proves: [
      { field: 'event.name', value: 'harness.rule' },
      { field: 'event.version', value: '1' },
      { field: 'session.id', value: SESSION },
      { field: 'agent.id', value: 'main' },
      { field: 'agent.host', value: 'claude-code' },
      { field: 'rule', value: 'example-rule' },
      { field: 'moment', value: 'gate' },
      { field: 'outcome', value: 'denied' },
    ],
  },
  {
    file: 'harness.rule/moment-skill.json',
    event: 'harness.rule',
    outcome: ruleOutcome('skill', 'delivered'),
    proves: [
      { field: 'moment', value: 'skill' },
      { field: 'outcome', value: 'delivered' },
    ],
  },
  {
    file: 'harness.rule/moment-command.json',
    event: 'harness.rule',
    outcome: ruleOutcome('command', 'delivered'),
    proves: [{ field: 'moment', value: 'command' }],
  },
  {
    file: 'harness.rule/moment-proof.json',
    event: 'harness.rule',
    outcome: ruleOutcome('proof', 'passed'),
    proves: [
      { field: 'moment', value: 'proof' },
      { field: 'outcome', value: 'passed' },
    ],
  },
  {
    file: 'harness.rule/moment-protect.json',
    event: 'harness.rule',
    outcome: ruleOutcome('protect', 'denied'),
    proves: [{ field: 'moment', value: 'protect' }],
  },
  {
    file: 'harness.rule/moment-stop.json',
    event: 'harness.rule',
    outcome: ruleOutcome('stop', 'blocked'),
    proves: [
      { field: 'moment', value: 'stop' },
      { field: 'outcome', value: 'blocked' },
    ],
  },
  {
    file: 'harness.rule/agent.host-codex.json',
    event: 'harness.rule',
    outcome: ruleOutcome('gate', 'denied'),
    ctx: { host: 'codex', hostCreatedAt: FIXED_MS + 37 },
    timeMs: FIXED_MS + 37,
    proves: [{ field: 'agent.host', value: 'codex' }],
  },
  {
    file: 'harness.rule/agent.host-opencode.json',
    event: 'harness.rule',
    outcome: ruleOutcome('gate', 'denied'),
    ctx: { host: 'opencode', hostCreatedAt: FIXED_MS + 37 },
    timeMs: FIXED_MS + 37,
    proves: [{ field: 'agent.host', value: 'opencode' }],
  },
  {
    file: 'harness.rule/agent.id-agent-example.json',
    event: 'harness.rule',
    outcome: ruleOutcome('gate', 'denied'),
    ctx: { agentId: 'agent-example' },
    proves: [{ field: 'agent.id', value: 'agent-example' }],
  },
];

const usageEntryOf = (owner: UsageOwner, i: number, over: Partial<UsageEntry>): UsageEntry => ({
  v: 1,
  id: `m${i}`,
  at: FIXED_MS,
  ...owner,
  model: 'example-model',
  input: 1,
  cacheRead: 0,
  cacheWrite: 0,
  output: 1,
  ...over,
});

function usageCaseRecords(c: UsageCase) {
  const owner = { host: 'claude-code', session: SESSION, agent: 'main', ...c.owner };
  const entries = c.entries.map((over, i) => usageEntryOf(owner, i, over));
  return usageRecords(entries, owner, c.source ?? 'transcript');
}

async function usageBody(c: UsageCase): Promise<Posted> {
  const [record] = usageCaseRecords(c);
  assert.ok(record, `${c.file} built no record`);
  const cap = capture();
  await postRecords(ENDPOINT, [record], cap.send);
  return { url: cap.url(), body: cap.body(), timeMs: FIXED_MS, source: 'record' };
}

const usageCases: UsageCase[] = [
  {
    file: 'harness.usage/default.json',
    event: 'harness.usage',
    entries: [
      { at: FIXED_MS - 5, input: 2, cacheRead: 100, cacheWrite: 30, output: 8 },
      { at: FIXED_MS, input: 1, cacheRead: 200, cacheWrite: 0, output: 4 },
    ],
    proves: [
      { field: 'event.name', value: 'harness.usage' },
      { field: 'event.version', value: '1' },
      { field: 'session.id', value: SESSION },
      { field: 'agent.id', value: 'main' },
      { field: 'agent.host', value: 'claude-code' },
      { field: 'model', value: 'example-model' },
      { field: 'source', value: 'transcript' },
      { field: 'responses', value: '2' },
      { field: 'input_tokens', value: '3' },
      { field: 'cache_read_tokens', value: '300' },
      { field: 'cache_write_tokens', value: '30' },
      { field: 'output_tokens', value: '12' },
      { field: 'cost_microusd', absent: true },
    ],
  },
  {
    file: 'harness.usage/agent.host-opencode.json',
    event: 'harness.usage',
    owner: { host: 'opencode' },
    source: 'events',
    entries: [{ costMicroUsd: 2302 }],
    proves: [
      { field: 'agent.host', value: 'opencode' },
      { field: 'source', value: 'events' },
      { field: 'cost_microusd', value: '2302' },
    ],
  },
  {
    file: 'harness.usage/agent.id-agent-example.json',
    event: 'harness.usage',
    owner: { agent: 'agent-example' },
    entries: [{}],
    proves: [{ field: 'agent.id', value: 'agent-example' }],
  },
];

const versionsCases: VersionsCase[] = [
  {
    file: 'harness.versions/all-fields.json',
    event: 'harness.versions',
    host: 'opencode',
    repoFiles: {
      '.agents/harness.json': HARNESS_JSON,
      'build.txt': BUILD_FILE,
      '.agents/harness/lock.json': LOCK_JSON,
    },
    homeFiles: { [join(...CACHE_SKILL)]: STAMPED_SKILL },
    proves: [
      { field: 'event.name', value: 'harness.versions' },
      { field: 'event.version', value: '1' },
      { field: 'session.id', value: SESSION },
      { field: 'agent.id', value: 'main' },
      { field: 'agent.host', value: 'opencode' },
      { field: 'harness.tools', value: TOOLS },
      { field: 'harness.config', value: HARNESS_CONFIG },
      { field: 'harness.skills', value: '0.9.0' },
      { field: 'build.config', value: BUILD_CONFIG },
    ],
  },
  {
    file: 'harness.versions/agent.host-codex.json',
    event: 'harness.versions',
    host: 'codex',
    proves: [{ field: 'agent.host', value: 'codex' }],
  },
  {
    file: 'harness.versions/no-optional-fields.json',
    event: 'harness.versions',
    host: 'claude-code',
    proves: [
      { field: 'event.name', value: 'harness.versions' },
      { field: 'event.version', value: '1' },
      { field: 'session.id', value: SESSION },
      { field: 'agent.id', value: 'main' },
      { field: 'agent.host', value: 'claude-code' },
      { field: 'harness.tools', absent: true },
      { field: 'harness.config', absent: true },
      { field: 'harness.skills', absent: true },
      { field: 'build.config', absent: true },
    ],
  },
];

const verifyCases: VerifyCase[] = [
  {
    file: 'harness.verify_run/default.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate(),
    proves: [
      { field: 'event.name', value: 'harness.verify_run' },
      { field: 'event.version', value: '1' },
      { field: 'session.id', value: SESSION },
      { field: 'agent.id', value: 'main' },
      { field: 'agent.host', value: 'claude-code' },
      { field: 'trigger', value: 'edit' },
      { field: 'status', value: 'passed' },
      { field: 'exit_kind', value: 'exit' },
      { field: 'duration_ms', value: '1234' },
      { field: 'time_source', value: 'receipt' },
      { field: 'block_n', absent: true },
      { field: 'block_limit', absent: true },
      { field: 'flagged_files', absent: true },
      { field: 'phases', absent: true },
    ],
  },
  {
    file: 'harness.verify_run/trigger-task.json',
    event: 'harness.verify_run',
    trigger: 'task',
    gate: gate(),
    proves: [{ field: 'trigger', value: 'task' }],
  },
  {
    file: 'harness.verify_run/trigger-turn-end.json',
    event: 'harness.verify_run',
    trigger: 'turn-end',
    gate: gate(),
    proves: [{ field: 'trigger', value: 'turn-end' }],
  },
  {
    file: 'harness.verify_run/status-failed.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate({ status: 'failed' }),
    proves: [{ field: 'status', value: 'failed' }],
  },
  {
    file: 'harness.verify_run/exit_kind-timeout.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate({ status: 'failed', exitKind: 'timeout' }),
    proves: [{ field: 'exit_kind', value: 'timeout' }],
  },
  {
    file: 'harness.verify_run/exit_kind-signal.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate({ status: 'failed', exitKind: 'signal' }),
    proves: [{ field: 'exit_kind', value: 'signal' }],
  },
  {
    file: 'harness.verify_run/exit_kind-spawn-error.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate({ status: 'failed', exitKind: 'spawn-error' }),
    proves: [{ field: 'exit_kind', value: 'spawn-error' }],
  },
  {
    file: 'harness.verify_run/agent.host-codex.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate(),
    ctx: { host: 'codex' },
    proves: [{ field: 'agent.host', value: 'codex' }],
  },
  {
    file: 'harness.verify_run/agent.host-opencode.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate(),
    ctx: { host: 'opencode' },
    proves: [{ field: 'agent.host', value: 'opencode' }],
  },
  {
    file: 'harness.verify_run/agent.id-agent-example.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate(),
    ctx: { agentId: 'agent-example' },
    proves: [{ field: 'agent.id', value: 'agent-example' }],
  },
  {
    file: 'harness.verify_run/time_source-host.json',
    event: 'harness.verify_run',
    trigger: 'turn-end',
    gate: gate(),
    ctx: { host: 'opencode', hostCreatedAt: FIXED_MS + 37 },
    timeMs: FIXED_MS + 37,
    proves: [{ field: 'time_source', value: 'host' }],
  },
  {
    file: 'harness.verify_run/time_source-receipt-late.json',
    event: 'harness.verify_run',
    trigger: 'turn-end',
    gate: gate(),
    ctx: { host: 'opencode' },
    proves: [{ field: 'time_source', value: 'receipt-late' }],
  },
  {
    file: 'harness.verify_run/block_n-present.json',
    event: 'harness.verify_run',
    trigger: 'turn-end',
    gate: gate({ status: 'failed' }),
    charge: { charged: true, n: 2 },
    proves: [{ field: 'block_n', value: '2' }],
  },
  {
    file: 'harness.verify_run/block_limit-present.json',
    event: 'harness.verify_run',
    trigger: 'turn-end',
    gate: gate({ status: 'failed' }),
    charge: { charged: false, limit: 10 },
    proves: [{ field: 'block_limit', value: '10' }],
  },
  {
    file: 'harness.verify_run/flagged_files-present.json',
    event: 'harness.verify_run',
    trigger: 'turn-end',
    gate: gate({ status: 'flagged', flagged: { labels: ['a', 'b'], values: {}, key: 'k' } }),
    proves: [{ field: 'flagged_files', value: '2' }],
  },
  {
    file: 'harness.verify_run/phases-absent.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate(),
    phaseLines: 'not a phase line\n',
    proves: [{ field: 'phases', absent: true }],
  },
  {
    file: 'harness.verify_run/phases-build.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate(),
    phaseLines: '{"phase":"build","ms":5,"ok":true,"cached":false}',
    proves: [{ field: 'phases', value: 'build:5:1:0' }],
  },
  {
    file: 'harness.verify_run/phases-test.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate(),
    phaseLines: '{"phase":"test","ms":6,"ok":true,"cached":true}',
    proves: [{ field: 'phases', value: 'test:6:1:1' }],
  },
  {
    file: 'harness.verify_run/phases-lint.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate(),
    phaseLines: '{"phase":"lint","ms":7,"ok":false}',
    proves: [{ field: 'phases', value: 'lint:7:0' }],
  },
  {
    file: 'harness.verify_run/phases-typecheck.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate(),
    phaseLines: '{"phase":"typecheck","ms":8,"ok":true,"cached":false}',
    proves: [{ field: 'phases', value: 'typecheck:8:1:0' }],
  },
  {
    file: 'harness.verify_run/phases-other.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate(),
    phaseLines: '{"phase":"unknown","ms":9,"ok":true}',
    proves: [{ field: 'phases', value: 'other:9:1' }],
  },
  {
    file: 'harness.verify_run/phases-capped.json',
    event: 'harness.verify_run',
    trigger: 'edit',
    gate: gate(),
    phaseLines: CAPPED_PHASE_LINES,
    proves: [{ field: 'phases', value: CAPPED_PHASES }],
  },
];

interface UnknownCase {
  file: string;
  event: 'harness.unknown_call';
  proves: Proves[];
  host: string;
  call?: Partial<StartedCall>;
  reportedByHost?: boolean;
}

function unknownRecordsOf(c: UnknownCase) {
  const call: StartedCall = {
    v: 1,
    id: 't1',
    agent: 'main',
    tool: 'Bash',
    kind: 'shell',
    input: 'make',
    at: FIXED_MS - 1234,
    ...c.call,
  };
  return unknownRecords([call], { host: c.host, session: SESSION }, () => c.reportedByHost === true, FIXED_MS);
}

async function unknownBody(c: UnknownCase): Promise<Posted> {
  const [record] = unknownRecordsOf(c);
  assert.ok(record, `${c.file} built no record`);
  const cap = capture();
  await postRecords(ENDPOINT, [record], cap.send);
  return { url: cap.url(), body: cap.body(), timeMs: FIXED_MS, source: 'record' };
}

const unknownCases: UnknownCase[] = [
  {
    file: 'harness.unknown_call/default.json',
    event: 'harness.unknown_call',
    host: 'claude-code',
    reportedByHost: true,
    proves: [
      { field: 'event.name', value: 'harness.unknown_call' },
      { field: 'event.version', value: '1' },
      { field: 'session.id', value: SESSION },
      { field: 'agent.id', value: 'main' },
      { field: 'agent.host', value: 'claude-code' },
      { field: 'tool', value: 'Bash' },
      { field: 'kind', value: 'shell' },
      { field: 'age_ms', value: '1234' },
      { field: 'reported_by', value: 'host' },
    ],
  },
  {
    file: 'harness.unknown_call/agent.host-opencode.json',
    event: 'harness.unknown_call',
    host: 'opencode',
    call: { tool: 'edit', kind: 'edit' },
    proves: [
      { field: 'agent.host', value: 'opencode' },
      { field: 'kind', value: 'edit' },
      { field: 'reported_by', value: 'runtime' },
    ],
  },
  {
    file: 'harness.unknown_call/agent.host-codex.json',
    event: 'harness.unknown_call',
    host: 'codex',
    call: { tool: 'mcp__mail__send', kind: 'other' },
    proves: [
      { field: 'agent.host', value: 'codex' },
      { field: 'kind', value: 'other' },
    ],
  },
  {
    file: 'harness.unknown_call/agent.id-agent-example.json',
    event: 'harness.unknown_call',
    host: 'claude-code',
    call: { agent: 'agent-example' },
    proves: [{ field: 'agent.id', value: 'agent-example' }],
  },
];

const CASES: Case[] = [
  ...versionsCases.map((c) => ({ file: c.file, event: c.event, proves: c.proves, body: () => versionsBody(c) })),
  ...verifyCases.map((c) => ({ file: c.file, event: c.event, proves: c.proves, body: () => verifyBody(c) })),
  ...ruleCases.map((c) => ({ file: c.file, event: c.event, proves: c.proves, body: () => ruleBody(c) })),
  ...usageCases.map((c) => ({ file: c.file, event: c.event, proves: c.proves, body: () => usageBody(c) })),
  ...unknownCases.map((c) => ({ file: c.file, event: c.event, proves: c.proves, body: () => unknownBody(c) })),
];

async function buildAll(): Promise<Map<string, Posted>> {
  const posted = new Map<string, Posted>();
  for (const c of CASES) posted.set(c.file, await c.body());
  return posted;
}

function readContract(): Contract {
  return JSON.parse(readFileSync(CONTRACT_PATH, 'utf8')) as Contract;
}

function indexRows(): IndexRow[] {
  return CASES.flatMap((c) => c.proves.map((p) => ({ file: c.file, event: c.event, ...p })));
}

function neverRows(contract: Contract): IndexRow[] {
  const rows: IndexRow[] = [];
  for (const [event, spec] of Object.entries(contract.events)) {
    for (const entry of spec.notSent ?? []) {
      for (const [field, values] of Object.entries(entry.values ?? {})) {
        for (const value of values) rows.push({ file: null, event, field, value, note: 'never sent' });
      }
    }
  }
  return rows;
}

function readIndex(): IndexRow[] {
  return JSON.parse(readFileSync(join(EXAMPLES, 'index.json'), 'utf8')) as IndexRow[];
}

function writeExamples(posted: Map<string, Posted>): void {
  for (const [file, { body }] of posted) {
    const path = join(EXAMPLES, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(body, null, 2)}\n`);
  }
}

function writeIndex(): void {
  const rows = [...indexRows(), ...neverRows(readContract())];
  mkdirSync(EXAMPLES, { recursive: true });
  writeFileSync(join(EXAMPLES, 'index.json'), `${JSON.stringify(rows, null, 2)}\n`);
}

function onlyRecord(body: unknown): WireRecord {
  return (body as WireBody).resourceLogs[0].scopeLogs[0].logRecords[0];
}

function attributesOf(body: unknown): Map<string, WireAttribute['value']> {
  return new Map(onlyRecord(body).attributes.map((a) => [a.key, a.value]));
}

const rowKey = (row: IndexRow): string =>
  JSON.stringify([row.file, row.event, row.field, row.value ?? null, row.absent === true, row.note ?? null]);

function assertExamples(posted: Map<string, Posted>): void {
  for (const [file, { body }] of posted) {
    const expected: unknown = JSON.parse(readFileSync(join(EXAMPLES, file), 'utf8'));
    assert.deepEqual(body, expected, DUTY);
  }
}

const EVENT_DIRS = ['harness.versions', 'harness.verify_run', 'harness.rule', 'harness.usage', 'harness.unknown_call'];

/** Every file under examples/, as a POSIX path relative to examples/. */
function exampleFiles(): string[] {
  return readdirSync(EXAMPLES, { recursive: true, encoding: 'utf8' })
    .map((name) => name.replaceAll('\\', '/'))
    .filter((name) => {
      try {
        return statSync(join(EXAMPLES, name)).isFile();
      } catch {
        return false;
      }
    })
    .sort();
}

/**
 * The whole examples tree holds exactly the bodies the case table builds, all directly under an
 * event directory: no missing file, no extra file, and no other folder.
 */
function assertExampleInventory(posted: Map<string, Posted>): void {
  const bodies = exampleFiles().filter((name) => name !== 'index.json');
  assert.deepEqual(bodies, [...posted.keys()].sort(), 'example files must be exactly the ones the case table builds');
  const misplaced = bodies.filter((name) => {
    const parts = name.split('/');
    return parts.length !== 2 || !EVENT_DIRS.includes(parts[0] as string);
  });
  assert.deepEqual(misplaced, [], 'example bodies must sit directly under an event directory');
}

function assertIndexMatchesCases(rows: IndexRow[], contract: Contract): void {
  const actualFile = rows
    .filter((r) => r.file !== null)
    .map(rowKey)
    .sort();
  const expectedFile = indexRows().map(rowKey).sort();
  assert.deepEqual(actualFile, expectedFile, DUTY);

  const actualNever = rows
    .filter((r) => r.file === null)
    .map(rowKey)
    .sort();
  const expectedNever = neverRows(contract).map(rowKey).sort();
  assert.deepEqual(actualNever, expectedNever, DUTY);
}

function assertAttributesHaveRows(rows: IndexRow[], event: string, spec: EventSpec): void {
  for (const [field, attribute] of Object.entries(spec.attributes)) {
    assert.ok(
      rows.some((r) => r.event === event && r.field === field),
      `${event}.${field} has no index row`,
    );
    for (const value of attribute.values ?? []) {
      assert.ok(
        rows.some((r) => r.event === event && r.field === field && r.value === value),
        `${event}.${field}=${value} has no index row`,
      );
    }
  }
}

function assertEveryContractValueHasRow(rows: IndexRow[], contract: Contract): void {
  for (const [event, spec] of Object.entries(contract.events)) assertAttributesHaveRows(rows, event, spec);
}

function assertPhaseCoverage(rows: IndexRow[], contract: Contract): void {
  const names = new Set<string>();
  const cached = new Set<string>();
  const values = rows.filter((r) => r.field === 'phases' && typeof r.value === 'string').map((r) => r.value as string);
  for (const value of values) {
    for (const entry of value.split(',')) {
      const parts = entry.split(':');
      if (parts.length < 3) continue;
      names.add(parts[0]);
      if (parts.length === 4) cached.add(parts[3]);
    }
  }
  for (const name of contract.phaseReport.names) assert.ok(names.has(name), `phase name ${name} has no row`);
  assert.ok(cached.has('0'), 'no phases row shows cached false');
  assert.ok(cached.has('1'), 'no phases row shows cached true');
}

const PHASE_ENTRY = /^[a-z-]+:\d+:[01](:[01])?$/;

/** The entry format is the documented one, and every posted phases row follows it exactly. */
function assertPhaseEntry(rows: IndexRow[], contract: Contract): void {
  assert.equal(contract.phaseReport.entry, 'phase:ms:ok[:cached]', DUTY);
  for (const row of rows) {
    if (row.field !== 'phases' || typeof row.value !== 'string') continue;
    for (const entry of row.value.split(',')) {
      assert.match(entry, PHASE_ENTRY, `${row.file}: phases entry ${entry}`);
    }
  }
}

function assertWireValue(
  file: string,
  key: string,
  value: Record<string, unknown>,
  declared: AttributeSpec,
  types: Contract['envelope']['types'],
): string {
  const keys = Object.keys(value);
  assert.equal(keys.length, 1, `${file}: ${key} must have exactly one OTLP value key, got ${keys.join(', ')}`);
  const kind = keys[0] as string;
  const expected = types[declared.type];
  assert.equal(kind, expected, `${file}: ${key} is ${kind}, contract says ${declared.type} -> ${expected}`);
  const payload = value[kind];
  if (declared.type === 'int') {
    if (typeof payload !== 'string' || !/^(0|[1-9][0-9]*)$/.test(payload)) {
      assert.fail(`${file}: ${key} intValue must be a decimal string, got ${JSON.stringify(payload)}`);
    }
    // OTLP intValue is a signed 64-bit integer; the harness only sends non-negative ones.
    const integer = BigInt(payload);
    assert.ok(
      integer >= 0n && integer <= 9223372036854775807n,
      `${file}: ${key} intValue must fit a signed 64-bit integer, got ${payload}`,
    );
    return payload;
  }
  assert.equal(typeof payload, 'string', `${file}: ${key} stringValue must be a string`);
  return payload as string;
}

function assertAttributesInContract(posted: Map<string, Posted>, contract: Contract): void {
  for (const [file, { body }] of posted) {
    const record = onlyRecord(body);
    const event = record.body.stringValue;
    const spec = contract.events[event];
    assert.ok(spec, `${file}: event ${event} is not in the contract`);
    for (const attribute of record.attributes) {
      const declared = spec.attributes[attribute.key];
      assert.ok(declared, `${file}: ${attribute.key} is not in the contract`);
      const payload = assertWireValue(file, attribute.key, attribute.value, declared, contract.envelope.types);
      if (declared.values !== null) {
        assert.ok(
          declared.values.includes(payload),
          `${file}: ${attribute.key}=${payload} is not one of the contract's values ${declared.values.join(', ')}`,
        );
      }
    }
  }
}

/** Every posted body's wire envelope matches contract.envelope, and the POST targets its path. */
function assertEnvelope(posted: Map<string, Posted>, contract: Contract): void {
  const serviceName = contract.envelope.resource['service.name'];
  const stringValue = contract.envelope.types.string;
  const time = contract.envelope.timeUnixNano;
  assert.equal(contract.envelope.body.from, 'event.name', 'envelope.body must name event.name');
  assert.equal(time.kind, 'milliseconds-plus-000000', DUTY);
  assert.equal(time.sources['harness.versions'], 'send', DUTY);
  assert.equal(time.sources['harness.verify_run'], 'record', DUTY);
  assert.deepEqual(Object.keys(time.sources).sort(), ['harness.verify_run', 'harness.versions'], DUTY);
  assert.equal(contract.events['harness.rule']?.timeSource, 'record', DUTY);
  assert.equal(contract.events['harness.usage']?.timeSource, 'record', DUTY);
  assert.equal(contract.events['harness.unknown_call']?.timeSource, 'record', DUTY);
  for (const [file, { url, body, timeMs, source }] of posted) {
    assert.equal(
      new URL(url).pathname,
      contract.envelope.path,
      `${file}: POST path must be exactly envelope.path ${contract.envelope.path}`,
    );
    for (const resourceLog of (body as WireBody).resourceLogs) {
      const service = resourceLog.resource.attributes.find((attribute) => attribute.key === 'service.name');
      assert.deepEqual(service?.value, { [stringValue]: serviceName }, `${file}: resource service.name`);
      for (const scopeLog of resourceLog.scopeLogs) {
        assert.equal(scopeLog.scope.name, contract.envelope.scope, `${file}: scope name`);
        for (const record of scopeLog.logRecords) {
          const eventName = record.attributes.find((attribute) => attribute.key === 'event.name');
          assert.deepEqual(
            eventName?.value,
            { [stringValue]: record.body.stringValue },
            `${file}: body must equal the event.name attribute`,
          );
          const declared = contract.events[record.body.stringValue]?.timeSource;
          assert.equal(declared ?? time.sources[record.body.stringValue], source, `${file}: time source declaration`);
          assert.equal(record.timeUnixNano, `${timeMs}000000`, `${file}: timeUnixNano`);
        }
      }
    }
  }
}

/** The phaseReport.line declaration, checked against both its names list and the real reader. */
function assertPhaseLine(contract: Contract): void {
  const line = contract.phaseReport.line;
  assert.equal(line.phase.type, 'string', DUTY);
  assert.equal(line.phase.required, false, DUTY);
  assert.equal(line.phase.valuesFrom, 'phaseReport.names', DUTY);
  assert.equal(line.phase.fallback, 'other', DUTY);
  assert.equal(line.ms.type, 'number', DUTY);
  assert.equal(line.ms.required, true, DUTY);
  assert.equal(line.ms.min, 0, DUTY);
  assert.equal(line.ms.round, true, DUTY);
  assert.equal(line.ms.max, 'maxMs', DUTY);
  assert.equal(line.ok.type, 'boolean', DUTY);
  assert.equal(line.ok.required, true, DUTY);
  assert.equal(line.cached.type, 'boolean', DUTY);
  assert.equal(line.cached.required, false, DUTY);

  // phase is optional on input: a missing or non-string phase falls back to `other` instead of
  // rejecting the line, so the declaration must not call it required.
  assert.equal(encodePhases('{"ms":5,"ok":true}'), 'other:5:1', DUTY);
  assert.equal(encodePhases('{"phase":5,"ms":5,"ok":true}'), 'other:5:1', DUTY);

  const encode = (phaseLine: Record<string, unknown>): string | undefined => encodePhases(JSON.stringify(phaseLine));
  const noCached = encode({ phase: 'build', ms: 5, ok: true });
  assert.equal(noCached, 'build:5:1', DUTY);
  assert.equal(noCached?.split(':').length, 3, 'a line without cached has no cached part');
  assert.equal(encode({ phase: 'build', ms: 5, ok: true, cached: true })?.split(':').length, 4, DUTY);
  assert.equal(encode({ phase: 'lint', ms: 5, ok: false }), 'lint:5:0', DUTY);
  assert.equal(encode({ phase: 'unknown', ms: 5, ok: true }), 'other:5:1', DUTY);
  assert.equal(encode({ phase: 'build', ms: 5.4, ok: true }), 'build:5:1', DUTY);
  assert.equal(encode({ phase: 'build', ms: 9e9, ok: true }), 'build:86400000:1', DUTY);
}

function assertAlwaysPresent(posted: Map<string, Posted>, contract: Contract): void {
  for (const [file, { body }] of posted) {
    const record = onlyRecord(body);
    const event = record.body.stringValue;
    const spec = contract.events[event];
    const present = new Set(record.attributes.map((attribute) => attribute.key));
    for (const [key, declared] of Object.entries(spec.attributes)) {
      if (declared.presence !== 'always') continue;
      assert.ok(present.has(key), `${file}: ${event}.${key} is always present in the contract but missing`);
    }
  }
}

// The reader's own allowlist, so a name added to the reader and not to the contract (or the
// reverse) fails here instead of shipping a value no example or index row declares.
const READER_NAMES = [...PHASE_NAMES];

function assertReaderLimits(contract: Contract): void {
  assert.equal(contract.phaseReport.maxEntries, PHASE_MAX_ENTRIES, DUTY);
  assert.equal(contract.phaseReport.maxMs, PHASE_MAX_MS, DUTY);
  assert.equal(contract.phaseReport.maxBytes, PHASE_MAX_BYTES, DUTY);
  assert.deepEqual(contract.phaseReport.names, READER_NAMES, DUTY);
  for (const name of READER_NAMES) {
    assert.equal(encodePhases(JSON.stringify({ phase: name, ms: 1, ok: true })), `${name}:1:1`, DUTY);
  }
}

function assertRowsTrue(rows: IndexRow[], contract: Contract): void {
  for (const row of rows) {
    if (row.file === null) continue;
    const body: unknown = JSON.parse(readFileSync(join(EXAMPLES, row.file), 'utf8'));
    const attribute = attributesOf(body).get(row.field);
    if (row.absent) {
      assert.equal(attribute, undefined, `${row.file}: ${row.field} should be absent`);
      continue;
    }
    assert.ok(row.value !== undefined, `${row.file}: ${row.field} row needs a value`);
    const declared = contract.events[row.event].attributes[row.field];
    const expected = { [contract.envelope.types[declared.type]]: row.value };
    assert.deepEqual(attribute, expected, `${row.file}: ${row.field}`);
  }
}

function assertEventVersion(posted: Map<string, Posted>, contract: Contract): void {
  const version = String(contract.eventVersion);
  const intValue = contract.envelope.types.int;
  for (const [event, spec] of Object.entries(contract.events)) {
    assert.deepEqual(spec.attributes['event.version'].values, [version], `${event} event.version values`);
  }
  for (const [file, { body }] of posted) {
    assert.deepEqual(attributesOf(body).get('event.version'), { [intValue]: version }, `${file} event.version`);
  }
}

test('every example is the body the real code posts, and every index row is true', async () => {
  const posted = await buildAll();
  if (WRITE) {
    writeExamples(posted);
    writeIndex();
  } else {
    assertExamples(posted);
  }
  const contract = readContract();
  const rows = readIndex();
  assertExampleInventory(posted);
  assertIndexMatchesCases(rows, contract);
  assertEveryContractValueHasRow(rows, contract);
  assertPhaseCoverage(rows, contract);
  assertPhaseEntry(rows, contract);
  assertEnvelope(posted, contract);
  assertAttributesInContract(posted, contract);
  assertAlwaysPresent(posted, contract);
  assertReaderLimits(contract);
  assertPhaseLine(contract);
  assertRowsTrue(rows, contract);
  assertEventVersion(posted, contract);
});

test('usage records: one per model, sorted, with a cost only when every entry has one', () => {
  const owner = { host: 'opencode', session: SESSION, agent: 'main' };
  const entries = [
    usageEntryOf(owner, 0, { model: 'b', costMicroUsd: 5 }),
    usageEntryOf(owner, 1, { model: 'a', costMicroUsd: 5 }),
    usageEntryOf(owner, 2, { model: 'b' }),
  ];
  const records = usageRecords(entries, owner, 'events');
  assert.deepEqual(
    records.map((r) => [r.fields.model, r.fields.responses, r.fields.cost_microusd]),
    [
      ['a', 1, 5],
      ['b', 2, undefined],
    ],
  );
  assert.deepEqual(usageRecords([], owner, 'events'), []);
});

test('an unattempted, contended or untimed run builds no record', () => {
  assert.equal(runRecord({ status: 'skipped', text: '', durationMs: 10 }, 'edit', ctxOf()), null);
  assert.equal(runRecord({ status: 'contended', text: '', durationMs: 10 }, 'edit', ctxOf()), null);
  assert.equal(
    runRecord({ status: 'passed', text: '', durationMs: Number.NaN, exitKind: 'exit' }, 'edit', ctxOf()),
    null,
  );
});
