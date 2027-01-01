// The record of started calls in the OpenCode server process (design D5). One process serves many
// events, so a call is told apart from one an earlier process left by the owner token on its file.
// Nothing here throws into a hook.
import { randomUUID } from 'node:crypto';
import type { EventPayload } from '../../../api/lib/handler.types.mts';
import { HOST } from './opencode-event.mts';
import { sendReports } from './opencode-send.mts';
import { noteResult, noteStart, openCalls, startedCall, takeCalls } from './started-calls.mts';
import { unknownNotice, unknownReports } from './unknown-calls.mts';
import type { Host, State, Who } from './opencode.types.mts';

const OWNER = Symbol.for('agent-harness.calls-owner');

// The same for every plugin instance of one server process, so a reload keeps running calls.
export function callsOwner(): string {
  const held = (globalThis as any)[OWNER];
  if (typeof held === 'string') return held;
  const owner = randomUUID();
  (globalThis as any)[OWNER] = owner;
  return owner;
}

const sessionOf = (session: string) => ({ host: HOST, session });
const callKey = (sid: string, callId: unknown): string => `${sid}\0${String(callId)}`;

export function noteCall(host: Host, state: State, sid: string, event: EventPayload, who: Who, at: number): void {
  const call = startedCall(event, { agent: who.agentId, at, owner: callsOwner() });
  if (!call) return;
  state.calls.set(callKey(sid, call.id), { session: who.sessionId, agent: who.agentId });
  noteStart(host.repoRoot, sessionOf(who.sessionId), call);
}

/** Removes the call of a finished tool; `who` is the fallback when this plugin did not record it. */
export function settleCall(host: Host, state: State, sid: string, callId: unknown, who?: Who): void {
  const key = callKey(sid, callId);
  const known = state.calls.get(key);
  const owner = known ?? (who && { session: who.sessionId, agent: who.agentId });
  if (!owner) return;
  state.calls.delete(key);
  noteResult(host.repoRoot, sessionOf(owner.session), { agent: owner.agent, id: callId });
}

/** The notice for calls of an earlier process, or null; remembers them for `finishRecovery`. */
export function recoverCalls(host: Host, state: State, sid: string, who: Who): string | null {
  const own = callsOwner();
  const calls = openCalls(host.repoRoot, sessionOf(who.sessionId)).filter((call) => call.owner !== own);
  if (calls.length) state.recovered.set(sid, calls);
  return unknownNotice(calls);
}

// The notice was handed to the host, so the calls are removed and counted.
export function finishRecovery(host: Host, state: State, sid: string): void {
  const calls = state.recovered.get(sid);
  if (!calls) return;
  state.recovered.delete(sid);
  const session = sessionOf(sid);
  const taken = takeCalls(host.repoRoot, session, calls);
  const reports = unknownReports(taken, session, () => false, { now: host.now(), env: process.env });
  // One send per report: each already holds no more than one send takes.
  for (const report of reports) void sendReports([report]);
}
