// A test-only crash for the Claude Code entry: a preload a spawned `node` gets through `NODE_OPTIONS`
// (its child `node` processes, such as a delegated checkout's entry, inherit it). It subscribes to
// the runtime's arm channel and, when a handler's armed phase is the one `AGENT_HARNESS_TEST_REJECT_AFTER_ARM`
// names (`arm` or `result`), leaves an unhandled rejection, as a crash after the arm would. The
// shipped code only publishes the observation; it never reads this variable.
import { subscribe } from 'node:diagnostics_channel';

const PHASE = 'AGENT_HARNESS_TEST_REJECT_AFTER_ARM';
// The name `claude.mts` publishes on (ARM_CHANNEL_NAME); kept literal so the preload loads no shipped code.
export const ARM_CHANNEL_NAME = 'agent-harness:hook-runtime:arm';

/** The env that makes a spawned entry crash at `phase`, on top of `base` (for example a clock env). */
export function rejectAfterArmEnv(phase: 'arm' | 'result', base: Record<string, string> = {}): Record<string, string> {
  const options = [
    base.NODE_OPTIONS ?? process.env.NODE_OPTIONS,
    '--disable-warning=ExperimentalWarning',
    `--import=${import.meta.url}`,
  ];
  return { ...base, NODE_OPTIONS: options.filter(Boolean).join(' '), [PHASE]: phase };
}

const phase = process.env[PHASE];
if (phase) {
  subscribe(ARM_CHANNEL_NAME, (message) => {
    if ((message as { phase?: unknown })?.phase === phase) Promise.reject(new Error('test'));
  });
}
