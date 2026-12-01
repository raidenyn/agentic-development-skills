# Send Harness Versions at Session Start Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Tick the matching entry in `tasks.md` when a task completes.

**Goal:** A root session on Claude Code or OpenCode posts one `harness.versions` OTLP log record to the receiver named in the user's settings file.

**Architecture:** A shared library owns the settings file, the record and the post. The hook runtime builds the version fields and calls one never-rejecting `reportSessionStart` from each host entry. The shared installer creates the settings file.

**Tech Stack:** TypeScript (erasable syntax) built to `.mjs`, Node built-ins only, `node:test`.

**Spec:** `openspec/changes/send-versions-at-session-start/specs/{agent-hook-runtime,harness-tool-install}/spec.md` and `design.md` in the same folder.

## Global Constraints

- Shipped tools run on Node 24.0.0 and use Node built-ins only. No new dependencies.
- Settings file (frozen): `~/.config/agent-harness/telemetry.json`, `{"endpoint": <base URL, or absent>}`. Missing file, missing address or unreadable file means no sending.
- The post waits at most 1 second (`SEND_TIMEOUT_MS = 900`) and ignores every failure. No retry, queue or local event file.
- Names: `service.name` `agent-harness`, `event.name` `harness.versions`, `event.version` 1, `session.id`, `agent.id`, `agent.host` (`claude-code` | `opencode`), `harness.tools`, `harness.skills`, `harness.config`, `build.config`.
- Never edit `skills/*/assets/` or `.agents/harness/` by hand; `pnpm run harness:update` writes them.
- Type-only declarations go in `*.types.mts` or inside a type. Functions stay under Biome's cognitive complexity 15 / 80 lines (`src/hook-runtime/cli.mts` has a legacy override of 16, which only goes down); never raise or suppress a limit.
- Unit tests start no outside program. Never change or delete an existing test to make it pass. Two edits are expected: the integration command literals in Task 1 (three test files) and the version literals in Task 2.
- Conventional Commits.

## Review Focus

1. A developer with a real address runs the tests, by `pnpm` or through the verify gate: no test reaches that receiver or writes their home (Task 1).
2. `endpoint` is `""`, a number, `localhost:4318` (no scheme) or `file:///x`: no request, no throw (Task 2).
3. A broken `lock.json` or `installed_plugins.json`: the event is still sent without that field, and telemetry adds no notice or output of its own to the hook (the runtime's existing handler-loading notice still appears) (Task 4).
4. `buildFiles` names a symlink that leaves the repository: `build.config` is absent, so no outside content is hashed (Task 4).
5. A `SessionStart` whose handler returns context while the receiver is silent: the context is still delivered unchanged (Task 5).

---

## Task 1: Test isolation (tasks.md 1.1)

**Files:**
- Create: `tests/support/isolate-home.mts`, `tests/support/isolate-home.test.mts`
- Modify: `tests/support/unit-preload.mts` (import `./isolate-home.mts`), `package.json` (`test:integration`, the integration half of `test:tools`), `scripts/affected.mts` (`testChecks`, `selectTests`)
- Test: `scripts/affected.test.mts` and `scripts/verify.test.mts` (their `INTEGRATION` command literals gain the `--import`), `tests/integrations/scripts/verify.test.mts` (the integration line of its expected command log)

**Interfaces:**
- Produces: every test process and its children have a temporary `HOME` and no `CLAUDE_CONFIG_DIR`. Marker variable `AGENT_HARNESS_TEST_HOME` holds the folder.

- [ ] **Step 1: Write the failing tests.** `isolate-home.test.mts`:

```ts
test('tests run with an isolated home', () => {
  assert.equal(process.env.HOME, process.env.AGENT_HARNESS_TEST_HOME);
  assert.ok(process.env.HOME?.startsWith(realpathSync(tmpdir())));
  assert.equal(process.env.CLAUDE_CONFIG_DIR, undefined);
  assert.ok(process.env.XDG_CACHE_HOME && !process.env.XDG_CACHE_HOME.startsWith(process.env.HOME as string));
});
```

In `affected.test.mts` and `verify.test.mts`, `INTEGRATION` becomes `['node', '--disable-warning=ExperimentalWarning', '--import', './tests/support/isolate-home.mts', '--test', ...files]`. Add to `affected.test.mts` a test that a changed `tests/support/isolate-home.mts` selects every unit and every integration test of the fixture (add the file to the fixture, imported by its `unit-preload.mts`). In `tests/integrations/scripts/verify.test.mts` the expected log line becomes `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/tool/a.test.mts`.

- [ ] **Step 2:** Run `pnpm run test:unit`. Expected: the new and updated unit tests FAIL (the updated integration log line fails under `pnpm run test:integration`).
- [ ] **Step 3:** Implement the preload. When `AGENT_HARNESS_TEST_HOME` is unset: read the original home; set `XDG_CACHE_HOME` and `XDG_DATA_HOME` to `<original>/.cache` and `<original>/.local/share` if unset; `mkdtempSync` under the real temp folder; set the marker and `HOME`; delete `CLAUDE_CONFIG_DIR`; remove the folder on `exit` in the process that made it. A worker or child that inherits the marker does nothing. Import it from `unit-preload.mts`. Add `--import ./tests/support/isolate-home.mts` to the integration `node --test` commands in `package.json`. In `affected.mts` add `ISOLATE_HOME = './tests/support/isolate-home.mts'` for the `--import` argument and `ISOLATE_HOME_FILE = 'tests/support/isolate-home.mts'` for matching changed paths (like `UNIT_PRELOAD` and `PRELOAD_FILE`), and select every integration test when that file changed (a small helper beside `addScriptTests`, so no function passes complexity 15).
- [ ] **Step 4:** Run `pnpm run check`. Expected: all pass. A test that relied on the real home (for example a missing git identity) gets its setting inside the test's own temp repo, not a weaker preload.
- [ ] **Step 5:** `git commit -m "test: run the suites with an isolated home"`

## Task 2: Shared telemetry library and version bump (tasks.md 2.1, 6.2)

**Files:**
- Create: `src/shared/lib/telemetry.mts`, `src/shared/lib/telemetry.types.mts`, `src/shared/lib/telemetry.test.mts`
- Modify: `src/build.json` (add `lib/telemetry.mts` to all three tools), `src/hook-runtime/tool.json` (0.5.0), `src/verify-gate/tool.json` (0.4.0), `src/hooked-rules/tool.json` (0.5.0), `tests/integrations/hooked-rules/cli.test.mts` (the hooked-rules version at lines 69, 119, 122 (test title), 129 (escaped in a regex) and 134: `0.4.1` → `0.5.0`; leave `hook-runtime` minimum-version literals)

**Interfaces:**
- Produces:

```ts
// telemetry.types.mts
export interface HarnessEventRecord {
  name: string;
  sessionId: string;
  agentId: string;
  host: string;
  fields: Record<string, string | undefined>;
}
// telemetry.mts
export const SEND_TIMEOUT_MS = 900;
export function homeFolder(env?: NodeJS.ProcessEnv): string; // env.HOME outside win32 when non-empty, else os.homedir()
export function settingsPath(home: string): string;
export function ensureTelemetrySettings(home?: string): string | null; // message to print, null if present
export function readEndpoint(home: string): string | null; // http(s) base URL without trailing slashes
export function logRecord(event: HarnessEventRecord, nowMs: number): object; // shape: design.md D3
export function postEvent(endpoint: string, event: HarnessEventRecord, send?: typeof fetch): Promise<void>;
```

Messages: `created <path>; set "endpoint" there to send harness events.` and `could not create <path>: <reason>`.

- [ ] **Step 1: Write the failing tests** (temp folders as `home`):

```ts
test('ensure creates {} once and never rewrites', ...)   // first call: message names the path, bytes '{}\n'; second: null; a file '{"endpoint":"http://x"}' keeps its bytes
test('ensure reports an unwritable folder', ...)         // `<home>/.config` is a regular file: message starts 'could not create', no throw
test('homeFolder falls back', ...)                      // {} and {HOME: ''} -> os.homedir(); {HOME: '/x'} -> '/x' outside win32
test('readEndpoint returns null', ...)                   // absent, a directory, 'nonsense', '[]', '{}', {"endpoint": ""}, 5, "localhost:4318", "file:///x"
test('readEndpoint trims slashes', ...)                  // "http://127.0.0.1:4318/" -> "http://127.0.0.1:4318"
test('logRecord has the OTLP shape', ...)                // deepEqual of the whole payload for nowMs 5: timeUnixNano '5000000', service.name, body, event.name,
                                                         // event.version {intValue:'1'}, session.id, agent.id, agent.host, a set field; an undefined field is absent
test('postEvent posts once to /v1/logs', ...)            // fake send records (url, init): POST, content-type application/json, redirect 'error', init.signal set
test('postEvent never rejects', ...)                     // send throws synchronously; send rejects; send resolves {status: 500}; one call each
```

- [ ] **Step 2:** Run `pnpm run test:unit`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the module (design D3, D4). `ensureTelemetrySettings` uses `mkdirSync` recursive then `writeFileSync(..., { flag: 'wx' })`; `EEXIST` on the file returns `null`; every other error, from any step including the home lookup, returns the `could not create` message.
- [ ] **Step 4:** Edit `build.json`, the three `tool.json` files and the test literals. Run `pnpm run harness:update && pnpm run check`. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat: add the shared harness telemetry library"` (sources, assets, `.agents/harness/`, lock).

## Task 3: Settings file at install (tasks.md 3.1)

**Files:**
- Modify: `src/shared/lib/install.mts` (`installTool`, `installHookRuntime`)
- Test: `src/shared/lib/install.test.mts`

**Interfaces:**
- Consumes: `ensureTelemetrySettings()`.
- Produces: both installers append its message to `messages` when `code` is 0. `changed` and `code` are unaffected.

- [ ] **Step 1: Write the failing tests**, one per spec scenario, each setting `process.env.HOME` to its own temp folder and restoring it, run for `installTool` and `installHookRuntime`:

```ts
// created: code 0, file bytes '{}\n', a message contains the path
// existing '{"endpoint":"http://x"}\n': bytes equal after install and after update
// removed, then same version installed again: file back, changed === false
// refused (edit a copied file first, delete the settings file): code 1, no file
// `<home>/.config` is a regular file: code 0, a message starts 'could not create'
```

- [ ] **Step 2:** Run `pnpm run test:unit`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. Call after the plan applied successfully.
- [ ] **Step 4:** `pnpm run harness:update && pnpm run check`. Expected: PASS.
- [ ] **Step 5:** `git commit -m "feat: create the telemetry settings file at tool install"`

## Task 4: Version fields (tasks.md 4.1–4.3)

**Files:**
- Create: `src/hook-runtime/lib/claude-release.mts`, `claude-release.test.mts`, `versions.mts`, `versions.types.mts`, `versions.test.mts`, `src/hook-runtime/cli.test.mts`
- Modify: `src/hook-runtime/cli.mts` (`OWN_KEYS`, `sectionErrors`)

**Interfaces:**
- Consumes: Task 2's exports, `readLock`, `readHarnessConfig`.
- Produces:

```ts
// claude-release.mts
export const SKILL_MARKETPLACE = 'agentic-development-skills';
export function claudeSkillRelease(repoRoot: string, env: NodeJS.ProcessEnv): string | undefined;
// versions.types.mts
export interface SessionStartReport {
  repoRoot: string;
  host: string;
  sessionId: string;
  agentId: string;
  afterCompact?: boolean;
  env?: NodeJS.ProcessEnv; // default process.env
  send?: typeof fetch;
}
// versions.mts
export function buildFilesProblem(value: unknown): string | null;
export function versionFields(repoRoot: string, host: string, env: NodeJS.ProcessEnv): Record<string, string | undefined>;
export function reportSessionStart(report: SessionStartReport): Promise<void>; // never rejects
```

Rules: design.md D5 and D6. `reportSessionStart` returns without reading anything else when `agentId !== 'main'`, `afterCompact` is true or `readEndpoint` is null. `harness.skills` is asked only for host `claude-code`.

- [ ] **Step 1: Write the failing tests** for `claudeSkillRelease` (`CLAUDE_CONFIG_DIR` pointing at a temp folder):

```ts
// user records all 0.8.0 -> '0.8.0'
// 0.8.0 and 0.7.0 -> undefined
// project record for repoRoot 0.9.0 replaces the same plugin's user 0.8.0 (single plugin -> '0.9.0')
// project record for another folder is ignored
// other marketplace ignored; none left -> undefined
// missing file, 'nonsense', {plugins: []}, version 'a b', 'unknown', '1a2b3c4d5e6f', version 5 -> undefined
// '0.8.0-rc.1' -> '0.8.0-rc.1'
// without CLAUDE_CONFIG_DIR the file is read from <env.HOME>/.claude/plugins/
// SKILL_MARKETPLACE === JSON.parse('.claude-plugin/marketplace.json').name
```

- [ ] **Step 2: Write the failing tests** for `versions.mts`:

```ts
// harness.tools: lock {verify-gate 0.4.0, hook-runtime 0.5.0} -> 'hook-runtime@0.5.0,verify-gate@0.4.0'
// harness.config === sha256(bytes of .agents/harness.json).slice(0, 12)
// broken lock.json: harness.tools undefined, other fields set; no harness.json: harness.config undefined
// opencode: harness.skills undefined even with plugin records
// build.config === sha256(`a\n${sha(a)}\nb\n${sha(b)}\n`).slice(0, 12) for ['b','a','a']; changes with one byte of a
// build.config undefined: no list, [], ['missing'], ['../x'], ['/etc/hostname'], 'a', a symlink pointing outside the repo
// reportSessionStart: one send for main; none for agentId 'ses_child', afterCompact true, or no endpoint
// resolves when send rejects and when the lock is broken
```

- [ ] **Step 3:** Write the failing `check` test: `sectionErrors` on `{"hook-runtime":{"buildFiles":["../outside"]}}` returns one error containing `"hook-runtime.buildFiles"`; `["package.json"]` returns none.
- [ ] **Step 4:** Run `pnpm run test:unit`. Expected: FAIL.
- [ ] **Step 5:** Implement. Error text: `"hook-runtime.buildFiles" must be a non-empty array of relative paths inside the repository`. `OWN_KEYS` becomes `['deadlines', 'buildFiles']`. Containment is checked on `realpathSync` of both the repo and the file. Split `sectionErrors` into one helper per key, and lower or remove the `cli.mts` complexity override in `biome.json` if the split allows it.
- [ ] **Step 6:** `pnpm run harness:update && pnpm run check`. Expected: PASS.
- [ ] **Step 7:** `git commit -m "feat(hook-runtime): build the harness.versions fields"`

## Task 5: Host wiring (tasks.md 5.1–5.3)

**Files:**
- Modify: `src/hook-runtime/claude.mts` (`dispatchEvent`), `src/hook-runtime/lib/opencode-dispatch.mts` (`sessionStart`)
- Create: `src/hook-runtime/claude.test.mts`, `tests/integrations/hook-runtime/telemetry.test.mts`

**Interfaces:**
- Consumes: `reportSessionStart(report)`.
- Produces: no signature changes.

- [ ] **Step 1: Write the failing unit test** in `claude.test.mts`: `main()` with the `SessionStart-startup` fixture (replace `/REPO`), `env: { HOME, CLAUDE_PROJECT_DIR }`, a fake repo whose settings file is in turn absent, `{}`, `nonsense`, with `globalThis.fetch` mocked: zero calls and the same `text`. With an address: one call and still the same `text`. With `source: 'compact'`: zero calls.
- [ ] **Step 2: Write the failing integration tests.** Install the built runtime into a `tempRepo` with `installHookRuntime({ sourceDir: ASSETS.hookRuntime, ... })`; a local `node:http` server records requests; write its URL into `<temp home>/.config/agent-harness/telemetry.json`.

```ts
// 'claude: one record': run the installed claude.mjs with SessionStart-startup on stdin and env {HOME, CLAUDE_PROJECT_DIR};
//   exit 0; requests.length 1; path '/v1/logs'; service.name 'agent-harness'; event.name 'harness.versions';
//   session.id = fixture session_id; agent.id 'main'; agent.host 'claude-code';
//   harness.tools === lock entries as 'name@version' joined
// 'opencode: one record': built createOpencodePlugin + fakeOpencodeServer({sessions:{[ROOT]:{id:ROOT}}}), process.env.HOME set and restored;
//   hooks['session.prompt'] twice with the session.prompt fixture; until(requests.length === 1); wait 100 ms; still 1;
//   same attributes with agent.host 'opencode', no harness.skills
// 'opencode: a child session sends nothing'
// 'claude: a worktree delegation sends one record built from the worktree' (linkedWorktree, payload cwd in it)
// 'silent receiver': no handler installed; asset main() resolves < 1000 ms after the server sees the connection (not after the
//   call starts), with the same text as without an address and no notice
// 'silent receiver with a handler' returning {context: 'rule'} at session.start (capability-handler pattern): the text still
//   carries 'rule' and no notice; no time bound, since handler worker startup is not the send's time
// 'silent receiver, opencode': the prompt hook resolves in < 500 ms
// 'refused connection' and '500': same text, no notice, at most one request
```

- [ ] **Step 3:** `pnpm run build && pnpm run test`. Expected: the new tests FAIL (no request).
- [ ] **Step 4:** Claude: in `dispatchEvent`, start `reportSessionStart` before `loadHandlers` for `opts.event.type === 'session.start'` (passing `opts.env`), and await it in a `finally` around the load and dispatch. Move it into a helper if the function exceeds a limit.
- [ ] **Step 5:** OpenCode: in `sessionStart`, after the `merged` and `foreignNow` checks, `void reportSessionStart({ repoRoot: host.repoRoot, host: HOST, sessionId: who.sessionId, agentId: who.agentId, afterCompact })`.
- [ ] **Step 6:** `pnpm run harness:update && pnpm run check`. Expected: PASS.
- [ ] **Step 7:** `git commit -m "feat(hook-runtime): send harness versions at session start"`

## Task 6: Documentation and final verification (tasks.md 6.1, 6.3)

**Files:**
- Modify: `skills/agent-harness-hook-runtime/SKILL.md`, `skills/agent-harness-verify-gate/SKILL.md`, `skills/agent-harness-hooked-rules/SKILL.md`

- [ ] **Step 1:** Add a "Telemetry" section: the settings file and its shape; install creates it without an address; adding `endpoint` turns sending on and removing it turns it off; the `harness.versions` field table (design D3, D5); one record per root-session start, none after compaction; the 1 s drop; list the receiver in `NO_PROXY` when OpenCode runs with a proxy set; no content, commands or paths are sent; `hook-runtime.buildFiles` with an example. Add the settings file to "What it installs" and `buildFiles` beside the `deadlines` text. Add to the untrusted-checkout facts nothing new: the address is user-level only. Keep the file under 500 lines and the frontmatter unchanged.
  In the install steps of the verify gate and hooked rules skills add one sentence: install creates `~/.config/agent-harness/telemetry.json`, without an address, when it is missing; see the Telemetry section of the hook runtime skill.
- [ ] **Step 2:** Run `node scripts/skills.mts validate && claude plugin validate . && pnpm run check`. Expected: all pass.
- [ ] **Step 3:** Live check: point `~/.config/agent-harness/telemetry.json` at a throwaway local server only if the file has no address, start one session per host in this repository, confirm one record each, then restore the file byte for byte. If a host is unavailable, say so in the pull request.
- [ ] **Step 4:** `git commit -m "docs(hook-runtime): describe the versions event and the settings file"`

## Pull request report

State each acceptance criterion of #104 with its evidence; the contracts and code areas changed; differences from the task (the `buildFiles` key name, mixed releases reported as absent, the test preload, the integration command literals and the version literals); effects on #105 (`claude-release.mts` is where the OpenCode release goes) and on the Verify runs milestone (`postEvent` and `readEndpoint` are ready); any discovered work as a proposed task.
