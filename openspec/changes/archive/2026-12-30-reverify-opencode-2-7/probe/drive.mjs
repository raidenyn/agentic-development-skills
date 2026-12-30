// Runs lifecycle scenarios against the 2.7.0 server over its HTTP API and prints merged timelines.
import { readFileSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
const P = process.env.P;
const auth = 'Basic ' + Buffer.from('opencode:' + process.env.OCPW).toString('base64');
const dir = P + '/repo';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (method, path, body) => {
  const res = await fetch('http://127.0.0.1:8792' + path, {
    method,
    headers: { authorization: auth, 'content-type': 'application/json', 'x-opencode-directory': dir },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  const text = await res.text();
  try { return { status: res.status, body: JSON.parse(text) }; } catch { return { status: res.status, body: text }; }
};
const lines = (f) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const handler = (t0) => lines(dir + '/handler.log').filter((l) => l.t >= t0);
const raw = (t0) => lines(P + '/raw.log').filter((l) => l.t >= t0);
const sub = (name) => ({ tool: 'subagent', args: { agent: 'general', description: name, prompt: 'SCRIPT:@' + name } });
const script = (name, steps) => writeFileSync(`${P}/scripts/${name}.json`, JSON.stringify(steps));
script('childnest', [sub('childslow'), { text: 'mid interim' }]);
script('rootnest', [sub('childnest'), { text: 'launched' }]);
script('p2', [{ text: 'ok2' }]);
script('two', [sub('childbg'), { text: 'x' }]);

// The scenario's root session and its descendants, so scenarios can run in parallel.
function family(t0, root) {
  const ids = new Set([root]);
  for (const l of raw(t0)) if (l.v?.type === 'session.created' && ids.has(l.v.data.parentID)) ids.add(l.v.data.sessionID);
  return ids;
}

function timeline(name, t0, root) {
  const ids = family(t0, root);
  const names = new Map();
  const short = (id) => {
    if (!id) return '-';
    if (!names.has(id)) names.set(id, 'S' + names.size);
    return names.get(id);
  };
  const rows = [];
  for (const l of raw(t0)) {
    if (l.kind !== 'event') continue;
    const d = l.v.data ?? {};
    if (!/session\.(created|execution|compaction|inbox\.enqueued)|experimental\.job/.test(l.v.type)) continue;
    if (!ids.has(d.sessionID ?? d.info?.sessionID)) continue;
    const extra = l.v.type === 'session.inbox.enqueued' ? d.item?.payload?.metadata ?? d.item?.type : l.v.type.includes('job') || l.v.type.includes('interrupted') || l.v.type.includes('failed') || l.v.type.includes('compaction') ? d : d.parentID ? { parent: short(d.parentID) } : '';
    rows.push([l.t, 'E ' + l.v.type + ' ' + short(d.sessionID) + ' ' + JSON.stringify(extra).slice(0, 700)]);
  }
  for (const l of handler(t0)) {
    if (l.event.type === 'prompt' || !ids.has(l.sessionId)) continue;
    const { launch, background, backgroundIds, finishedIds, afterCompact, tool } = l.event;
    rows.push([l.t, 'H ' + l.event.type + ' ' + short(l.agentId === 'main' ? l.sessionId : l.agentId) + ' ' + JSON.stringify({ tool: tool?.name, launch, background, backgroundIds: backgroundIds?.map(short), finishedIds: finishedIds?.map(short), afterCompact })]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  console.log('=== ' + name);
  for (const [t, s] of rows) console.log(t - t0 + '\t' + s.replace(/ses_\w+/g, short));
}

let rootId;
const start = async (name) => {
  const c = await api('POST', '/api/session', { location: { directory: dir }, model: { providerID: 'fake', id: 'm' } });
  const id = c.body.data?.id;
  if (!id) throw new Error('create: ' + JSON.stringify(c).slice(0, 500));
  rootId = id;
  const p = await prompt(id, 'SCRIPT:@' + name);
  if (p.status >= 300) throw new Error('prompt: ' + JSON.stringify(p).slice(0, 500));
  return id;
};
const prompt = (id, text) => api('POST', `/api/session/${id}/prompt`, { text });
const kids = (t0, parent) => raw(t0).filter((l) => l.v?.type === 'session.created' && l.v.data.parentID === parent).map((l) => l.v.data.sessionID);

script('contbg', []);
// Resolves shortly after the root's first child went idle, while its background work still runs.
const childIdle = async (t0, id) => {
  for (let i = 0; i < 200; i++) {
    const [kid] = kids(t0, id);
    if (kid && raw(t0).some((l) => l.v?.type === 'session.execution.succeeded' && l.v.data.sessionID === kid)) return wait(400);
    await wait(50);
  }
  throw new Error('the child never went idle');
};
const scenarios = {
  async warmUp() { await start('p2'); await wait(8000); },
  async interruptRunningChild(t0) {
    const id = await start('rootslow'); await wait(1300); const [kid] = kids(t0, id);
    console.log('interrupt', (await api('POST', '/api/session/' + kid + '/interrupt')).status);
    await wait(1500); await prompt(id, 'SCRIPT:@p2'); await wait(1500);
  },
  async cancelWaitingJob(t0) {
    const id = await start('rootbg'); await childIdle(t0, id); const [kid] = kids(t0, id);
    console.log('cancel', JSON.stringify(await api('POST', '/api/experimental/job/' + kid + '/cancel')).slice(0, 200));
    await wait(1000); await prompt(id, 'SCRIPT:@p2'); await wait(3500);
  },
  async blockedChildThenBackground(t0) {
    writeFileSync(dir + '/BLOCK_CHILD', 'SCRIPT:@childbg');
    const id = await start('rootq'); await wait(2500); await prompt(id, 'SCRIPT:@p2'); await wait(5000);
  },
  async directPromptToFinishedChild(t0) {
    const id = await start('rootq'); await wait(2000); const [kid] = kids(t0, id);
    await prompt(kid, 'SCRIPT:@childbg'); await wait(1200); await prompt(id, 'SCRIPT:@p2'); await wait(4500);
  },
  async continueFinishedChildWithBackground(t0) {
    const id = await start('rootq'); await wait(2000); const [kid] = kids(t0, id);
    script('contbg', [{ tool: 'subagent', args: { agent: 'general', description: 'again', prompt: 'SCRIPT:@childbg', sessionID: kid } }, { text: 'continued' }]);
    await prompt(id, 'SCRIPT:@contbg'); await wait(1500); await prompt(id, 'SCRIPT:@p2'); await wait(4500);
  },
  async persistentChild() { const id = await start('rootper'); await wait(3500); await prompt(id, 'SCRIPT:@p2'); await wait(1000); },
  async secondTurnWhileWaiting(t0) {
    const id = await start('rootbg');
    await childIdle(t0, id);
    await prompt(id, 'SCRIPT:@p2');
    await wait(4500);
  },
  async interruptWaitingChild(t0) {
    const id = await start('rootbg');
    await childIdle(t0, id);
    const [kid] = kids(t0, id);
    console.log('child record while waiting', JSON.stringify((await api('GET', '/api/session/' + kid)).body.data).slice(0, 600));
    console.log('interrupt', (await api('POST', `/api/session/${kid}/interrupt`)).status);
    await wait(1000);
    await prompt(id, 'SCRIPT:@p2');
    await wait(3500);
  },
  async nested() { await start('rootnest'); await wait(9500); },
  async compactWhileChildWaits(t0) {
    const id = await start('rootbg');
    await childIdle(t0, id);
    console.log('compact', (await api('POST', `/api/session/${id}/compact`)).status);
    await wait(900);
    await prompt(id, 'SCRIPT:@p2');
    await wait(4000);
    const ctx = await api('GET', `/api/session/${id}/context`);
    console.log('checkpoint', JSON.stringify(ctx.body).slice(0, 2500));
  },
  async compactWhileChildRuns() {
    const id = await start('rootslow');
    await wait(1500);
    console.log('compact', (await api('POST', `/api/session/${id}/compact`)).status);
    await wait(900);
    await prompt(id, 'SCRIPT:@p2');
    await wait(5500);
  },
};
for (const name of process.argv.slice(2)) {
  const t0 = Date.now();
  await scenarios[name](t0);
  timeline(name, t0, rootId);
}
