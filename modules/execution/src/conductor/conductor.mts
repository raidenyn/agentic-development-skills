import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { ctx, drive, endRun, host } from './engine.mts';
import type { Deps, EngineEnd, OrdinaryInput, SwitchInput } from './lib/conductor.types.mts';
import { ghCaller, gitCaller, t3Caller } from './lib/github.mts';
import { workflowsDir } from './lib/install.mts';
import { payloadSchema } from './lib/result.mts';
import { SMOKE_WORKFLOW, SWITCH_WORKFLOW, t3Home } from './lib/server.mts';
import { payloadDeliveryKey, tick, tickInput } from './tick.mts';
import { openSecretFile } from './lib/webhook.mts';
import { smoke } from './smoke.mts';
import { startItem } from './start-run.mts';
import { switchRun } from './switch-run.mts';

function realDeps(): Deps {
  return {
    gh: ghCaller(),
    git: gitCaller(),
    t3: t3Caller(),
    readFile: (path) => readFile(path, 'utf8'),
    open: openSecretFile,
    // A server without a uid (Windows) matches no secret file, so every delivery is refused there.
    uid: process.getuid?.() ?? -1,
    now: () => new Date(),
    nonce: () => randomUUID(),
    t3Home: t3Home(process.env, homedir()),
    templatesDir: fileURLToPath(new URL('./templates/', import.meta.url)),
    // The trigger check reads the installed definition file, whose folder this module lives in.
    installed: { dir: workflowsDir(process.env, homedir()) },
  };
}

function onEnd(_payload: unknown, end: EngineEnd): unknown {
  return endRun(end, realDeps(), host());
}

/** The start run's workflow; it holds nothing at its end, so it has no `onEnd`: `T3.workflow(definition.name, definition.options(), definition.body())`. */
export const taskDefinition = {
  name: 'project-conductor-task',
  options: () => ({ version: 4, payload: payloadSchema(host().Schema) }),
  body: () =>
    host().Effect.fn(function* (payload: OrdinaryInput, run: { id: string }) {
      return yield* drive(startItem(payload, run.id, realDeps()), ctx(run.id));
    }),
};

/** The switch run's workflow: a task's thread starts it when its plan is pushed, or the tick does. */
export const switchDefinition = {
  name: SWITCH_WORKFLOW,
  options: () => {
    const { String: text, Number: number, Struct } = host().Schema;
    return {
      version: 1,
      payload: Struct({ board: text, repo: text, issue: number, attempt: number, head: text }),
    };
  },
  body: () =>
    host().Effect.fn((payload: SwitchInput, run: { id: string }) =>
      drive(switchRun(payload, run.id, realDeps()), ctx(run.id)),
    ),
};

/** The tick's workflow: a timer, one GitHub webhook, and the command line's own start, all with one payload shape. */
export const tickDefinition = {
  name: 'project-conductor-tick',
  options: () => {
    const { T3, Schema } = host();
    return {
      version: 2,
      payload: Schema.Unknown,
      // The literals stay in the file the trigger check reads: the timer's 10 minutes and the `github` webhook.
      triggers: [T3.every('10 minutes'), T3.webhook('github', { key: payloadDeliveryKey })],
      onEnd,
    };
  },
  body: () =>
    host().Effect.fn((payload: unknown, run: { id: string }) =>
      drive(tick(tickInput(payload), run.id, realDeps()), ctx(run.id)),
    ),
};

/** The smoke run's workflow: a board URL in, the four checks out; it has no trigger and no `onEnd`, and holds no ledger. */
export const smokeDefinition = {
  name: SMOKE_WORKFLOW,
  options: () => ({ version: 2, payload: host().Schema.Struct({ board: host().Schema.String }) }),
  body: () =>
    host().Effect.fn((payload: { board: string }, run: { id: string }) =>
      drive(smoke(payload, run.id, realDeps()), ctx(run.id)),
    ),
};

/** Every workflow the installed entry file registers, in one list. */
export const definitions = [taskDefinition, switchDefinition, tickDefinition, smokeDefinition];
