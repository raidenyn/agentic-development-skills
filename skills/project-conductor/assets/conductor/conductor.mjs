// Generated from src/conductor/conductor.mts by scripts/build.mts. Do not edit.
import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { ctx, drive, endRun, host } from './engine.mjs';
import { ghCaller, gitCaller, t3Caller } from './lib/github.mjs';
import { payloadSchema } from './lib/result.mjs';
import { t3Home } from './lib/server.mjs';
import { taskRun } from './task-run.mjs';

function realDeps() {
  return {
    gh: ghCaller(),
    git: gitCaller(),
    t3: t3Caller(),
    readFile: (path) => readFile(path, 'utf8'),
    stat: async (path) => {
      const file = await stat(path);
      return { isFile: file.isFile(), uid: file.uid, mode: file.mode };
    },
    // A server without a uid (Windows) matches no secret file, so every delivery is refused there.
    uid: process.getuid?.() ?? -1,
    now: () => new Date(),
    nonce: () => randomUUID(),
    t3Home: t3Home(process.env, homedir()),
    templatesDir: fileURLToPath(new URL('./templates/', import.meta.url)),
  };
}

function onEnd(_payload, end) {
  return endRun(end, realDeps(), host());
}

/** The task run's workflow: `T3.workflow(definition.name, definition.options(), definition.body())`. */
export const definition = {
  name: 'project-conductor-task',
  options: () => ({ version: 2, payload: payloadSchema(host().Schema), onEnd }),
  body: () =>
    host().Effect.fn(function* (payload, run) {
      return yield* drive(taskRun(payload, run.id, realDeps()), ctx(run.id));
    }),
};
