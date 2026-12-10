// The phase lines scripts/verify.mts writes for the verify gate (design D7, spec "The verify
// command reports its phases"). When VERIFY_PHASES_FILE is set, every check invocation appends
// `{"phase","ms","ok"}` and each phase whose units the pass record skipped appends
// `{"phase","ms":0,"ok":true,"cached":true}`. Without the variable all calls are no-ops. Appending
// never throws and never changes the command's output or exit code: the first failed append
// disables the log.
import { appendFileSync } from 'node:fs';

import { BIOME, BUILD, BUILD_CHECK, TYPECHECK } from './affected.mts';
import { isTestArgv } from './verify-cache.mts';

export type Phase = 'build' | 'test' | 'lint' | 'typecheck' | 'other';

interface PhaseLine {
  phase: Phase;
  ms: number;
  ok: boolean;
  cached?: true;
}

const sameArgv = (argv: readonly string[], other: readonly string[]): boolean =>
  argv.length === other.length && argv.every((arg, index) => arg === other[index]);

/**
 * The phase of one check invocation. `VALIDATE`, the install checks, `POINTERS`, the
 * instruction-file check (`LINT`) and the `pnpm run check` fallback have no phase of their own and
 * fall through to `other`.
 */
export function phaseOf(argv: readonly string[]): Phase {
  if (argv[0] === BIOME) return 'lint';
  if (sameArgv(argv, TYPECHECK)) return 'typecheck';
  if (sameArgv(argv, BUILD) || sameArgv(argv, BUILD_CHECK)) return 'build';
  return isTestArgv(argv) ? 'test' : 'other';
}

/** Appends the run's phase lines to `path`; a phase skipped by the pass record is collected until `flushCached`. */
export class PhaseLog {
  private readonly path: string | undefined;
  private readonly cachedPhases = new Set<Phase>();
  private disabled = false;

  constructor(path: string | undefined) {
    this.path = path;
  }

  executed(argv: readonly string[], ms: number, ok: boolean): void {
    this.append({ phase: phaseOf(argv), ms, ok });
  }

  cached(phase: Phase): void {
    this.cachedPhases.add(phase);
  }

  flushCached(): void {
    for (const phase of this.cachedPhases) this.append({ phase, ms: 0, ok: true, cached: true });
    this.cachedPhases.clear();
  }

  private append(line: PhaseLine): void {
    if (this.path === undefined || this.disabled) return;
    try {
      appendFileSync(this.path, `${JSON.stringify(line)}\n`);
    } catch {
      this.disabled = true;
    }
  }
}
