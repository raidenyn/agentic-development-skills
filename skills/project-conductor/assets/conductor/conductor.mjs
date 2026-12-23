// Generated from modules/execution/src/conductor/conductor.mts by scripts/build.mts. Do not edit.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { ctx, drive, host } from './engine.mjs';
import { ghCaller, gitCaller, t3Caller } from './lib/github.mjs';
import { workflowsDir } from './lib/install.mjs';
import { payloadSchema } from './lib/result.mjs';
import { SMOKE_WORKFLOW, SWITCH_WORKFLOW, t3Home } from './lib/server.mjs';
import { payloadDeliveryKey, tick, tickInput } from './tick.mjs';
import { openSecretFile } from './lib/webhook.mjs';
import { smoke } from './smoke.mjs';
import { startItem } from './start-run.mjs';
import { switchRun } from './switch-run.mjs';

function realDeps() {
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

/** The start run's workflow; the installed entry registers it as `T3.workflow(definition.name, definition.options(), definition.body())`. */
export const taskDefinition = {
  name: 'project-conductor-task',
  options: () => ({ version: 4, payload: payloadSchema(host().Schema) }),
  body: () =>
    host().Effect.fn(function* (payload, run) {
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
  body: () => host().Effect.fn((payload, run) => drive(switchRun(payload, run.id, realDeps()), ctx(run.id))),
};

/** The tick's workflow: a timer, one GitHub webhook, and the command line's own start, all with one payload shape. */
export const tickDefinition = {
  name: 'project-conductor-tick',
  options: () => {
    const { T3, Schema } = host();
    return {
      version: 3,
      payload: Schema.Unknown,
      // The literals stay in the file the trigger check reads: the timer's 10 minutes and the `github` webhook.
      triggers: [T3.every('10 minutes'), T3.webhook('github', { key: payloadDeliveryKey })],
    };
  },
  body: () => host().Effect.fn((payload, run) => drive(tick(tickInput(payload), run.id, realDeps()), ctx(run.id))),
};

/** The smoke run's workflow: a board URL in, the four checks out; it has no trigger. */
export const smokeDefinition = {
  name: SMOKE_WORKFLOW,
  options: () => ({ version: 2, payload: host().Schema.Struct({ board: host().Schema.String }) }),
  body: () => host().Effect.fn((payload, run) => drive(smoke(payload, run.id, realDeps()), ctx(run.id))),
};

/** Every workflow the installed entry file registers, in one list. */
export const definitions = [taskDefinition, switchDefinition, tickDefinition, smokeDefinition];
