// Runs a real `codex exec` against a local mock Responses API, so hook behaviour is checked without an
// account. Everything it writes is under <work dir>; CODEX_HOME and HOME point there too.
//   npm install --prefix <dir> --ignore-scripts @openai/codex@0.180.0
//   node codex-probe.mjs <codex binary> <work dir> <scenario> [--repo <dir with .codex/hooks.json>]
// Without --repo it makes a repository whose hooks only record their payloads. With --repo it runs the
// hooks installed there. It prints one line per recorded hook, then the texts sent to the model that
// contain HOOK_TEXT (environment, default "PROBE"), then the exit code.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';

const [bin, workArg, scenario, flag, repoArg] = process.argv.slice(2);
const PATCH = '*** Begin Patch\n*** Add File: a.txt\n+hi\n*** Add File: d/b.txt\n+x\n*** End Patch';
let calls = 0;
const shell = (cmd, extra = {}) => ({ type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd, ...extra }), call_id: `call${++calls}` });
const patch = (input) => ({ type: 'custom_tool_call', name: 'apply_patch', input, call_id: `call${++calls}` });
const spawnAgent = () => ({ type: 'function_call', namespace: 'collaboration', name: 'spawn_agent', arguments: JSON.stringify({ message: 'child task', task_name: 't1' }), call_id: `call${++calls}` });
const SCENARIOS = {
  shell: { root: [shell('echo hi'), shell('echo no; exit 3')] },
  edit: { root: [patch(PATCH)] },
  subagent: { root: [spawnAgent(), shell('sleep 3')], child: [shell('echo child; exit 6')] },
  compact: { root: [shell('echo hi'), shell('echo two')], firstTokens: 500 },
};
const plan = SCENARIOS[scenario];
if (!bin || !workArg || !plan) throw new Error(`usage: codex-probe.mjs <codex> <work dir> ${Object.keys(SCENARIOS).join('|')} [--repo <dir>]`);

const work = resolve(workArg);
const repo = flag === '--repo' ? resolve(repoArg) : join(work, 'repo');
const home = join(work, 'home');
const log = join(work, 'hooks.jsonl');
mkdirSync(home, { recursive: true });
if (flag !== '--repo') {
  mkdirSync(join(repo, '.codex'), { recursive: true });
  execFileSync('git', ['init', '-q', repo]);
  const hook = join(work, 'record.mjs');
  writeFileSync(hook, `import fs from 'node:fs';
const p = JSON.parse(fs.readFileSync(0, 'utf8'));
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(p) + '\\n');
const e = p.hook_event_name;
if (['PostToolUse', 'UserPromptSubmit', 'SessionStart'].includes(e)) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: e, additionalContext: 'PROBE-' + e } }));
`);
  const events = ['PreToolUse', 'PostToolUse', 'UserPromptSubmit', 'Stop', 'SubagentStop', 'PreCompact', 'SessionStart'];
  const entry = [{ hooks: [{ type: 'command', command: `node ${hook}`, timeout: 5 }] }];
  writeFileSync(join(repo, '.codex', 'hooks.json'), JSON.stringify({ hooks: Object.fromEntries(events.map((e) => [e, entry])) }));
}

const next = { root: 0, child: 0 };
const requests = [];
const server = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  if (!req.url.includes('responses')) return res.end('{}');
  requests.push(JSON.parse(body));
  const who = body.includes('NEW_TASK') ? 'child' : 'root';
  const item = plan[who]?.[next[who]++] ?? { type: 'message', role: 'assistant', id: `m${requests.length}`, content: [{ type: 'output_text', text: 'done' }] };
  const total = requests.length === 1 ? (plan.firstTokens ?? 1) : 1;
  const id = `r${requests.length}`;
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  send('response.created', { response: { id } });
  send('response.output_item.done', { item });
  send('response.completed', { response: { id, usage: { input_tokens: total, output_tokens: 1, total_tokens: total + 1 } } });
  res.end();
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
writeFileSync(join(home, 'config.toml'), `model = "gpt-5.5"
model_provider = "mock"
${plan.firstTokens ? 'model_auto_compact_token_limit = 50' : ''}
[model_providers.mock]
name = "mock"
base_url = "http://127.0.0.1:${server.address().port}/v1"
wire_api = "responses"
[projects.${JSON.stringify(repo)}]
trust_level = "trusted"
[features]
multi_agent_v2 = ${scenario === 'subagent'}
`);

// The trust bypass is safe here: this process wrote or was handed the one hook file that runs.
const args = ['exec', '--dangerously-bypass-hook-trust', '--dangerously-bypass-approvals-and-sandbox', 'ROOT-PROMPT'];
const child = spawn(bin, args, { cwd: repo, env: { PATH: process.env.PATH, HOME: work, CODEX_HOME: home, ...(process.env.AGENT_HARNESS_TRACE ? { AGENT_HARNESS_TRACE: '1' } : {}) }, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
child.stdout.on('data', (d) => (output += d));
child.stderr.on('data', (d) => (output += d));
const guard = setTimeout(() => child.kill('SIGKILL'), 50_000);
const code = await new Promise((done) => child.on('close', done));
clearTimeout(guard);
server.close();
writeFileSync(join(work, 'codex.log'), output);
writeFileSync(join(work, 'requests.json'), JSON.stringify(requests, null, 1));
if (existsSync(log)) console.log(readFileSync(log, 'utf8').trim());
const marker = process.env.HOOK_TEXT ?? 'PROBE';
const texts = requests.flatMap((r) => r.input).flatMap((i) => i.content ?? []).map((c) => c.text ?? '').filter((t) => t.includes(marker));
console.log(`to the model: ${JSON.stringify([...new Set(texts)])}`);
console.log(`codex exit ${code}, ${requests.length} model requests, log ${join(work, 'codex.log')}`);
process.exit(0);
