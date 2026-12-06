import { appendFileSync, existsSync, writeFileSync, readFileSync, openSync, closeSync, unlinkSync } from "node:fs"
const root = process.env.CLAUDE_PROJECT_DIR || process.cwd()
let raw = ""
for await (const chunk of process.stdin) raw += chunk
const p = JSON.parse(raw)
const ev = p.hook_event_name
const log = (extra) => appendFileSync(root + "/spike.log", JSON.stringify({ t: Date.now(), pid: process.pid, ...extra, p }) + "\n")
let out = null
const flag = (n) => root + "/.git/spike-" + n
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let lockInfo
if (ev === "PreToolUse" && (p.tool_name === "Agent" || p.tool_name === "Task")) {
  const lock = root + "/.git/spike-lock"
  const start = Date.now(); let fd
  for (;;) { try { fd = openSync(lock, "wx"); break } catch { await sleep(25) } }
  const acquired = Date.now()
  const f = root + "/.git/spike-entries.json"
  const seen = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : []
  await sleep(1500)
  writeFileSync(f, JSON.stringify([...seen, p.tool_use_id]))
  closeSync(fd); unlinkSync(lock)
  lockInfo = { start, acquired, released: Date.now(), seen }
}
log({ ev, lockInfo })
if (ev === "PreToolUse" && JSON.stringify(p.tool_input || {}).includes("HARNESS_DENY")) out = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "HARNESS_DENIED by spike hook" } }
if (ev === "SubagentStop" && process.env.SPIKE_BLOCK_SUB && JSON.stringify(p).includes(process.env.SPIKE_BLOCK_SUB) && !existsSync(flag("sblock-" + p.agent_id))) { writeFileSync(flag("sblock-" + p.agent_id), "1"); out = { decision: "block", reason: "HARNESS_BLOCK: the spike hook blocked this subagent turn end. Run Bash `sleep 8; echo BLOCKFIX` then reply BLOCKSEEN." } }
if (out) process.stdout.write(JSON.stringify(out))
process.exit(0)
