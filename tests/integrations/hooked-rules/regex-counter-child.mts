// The backtrack counter's child process (design D2, task 5.5): a spawned node running V8 with the
// excessive-backtracks fallback and its trace on. The parent leaves out the one pinned pattern
// (`PINNED` in the delivery test), so every pattern here compiles under the linear engine.
//
// Compiling every pattern with `l` comes first, before any marker: the trace prints compile and
// execution lines of its own, and the parent counts only a line starting exactly with
// `Experimental execution (oneshot) of regexp` as a fallback. That is why the marker must precede
// the run: a reordered trace would name the wrong pattern.
//
// Matching runs without `u`, because the linear engine rejects `l` with `u`. On these ASCII patterns
// and ASCII inputs `u` changes neither the result nor the backtracking.
//
// The parent also runs the control through this same child, as one pattern and one input:
// `^(a+)+$` on `'a'.repeat(30) + 'b'`. V8 then prints the oneshot fallback line between that
// pattern's `MARK 0 0` line and its `RESULT 0 0 false` line; a reordered trace fails the control
// test instead of naming the wrong pattern in the counter test.
import { readFileSync } from 'node:fs';

interface Request {
  patterns: string[];
  inputs: string[];
}

const { patterns, inputs } = JSON.parse(readFileSync(0, 'utf8')) as Request;

/** Compiles the source for the linear-engine check and returns the backtracking matcher. */
function compile(source: string, index: number): RegExp {
  try {
    new RegExp(source, 'l');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log(`REJECT ${index} ${message}`);
  }
  return new RegExp(source);
}

const matchers = patterns.map(compile);

patterns.forEach((_source, index) => {
  const regex = matchers[index] as RegExp;
  inputs.forEach((input, inputIndex) => {
    console.log(`MARK ${index} ${inputIndex}`);
    console.log(`RESULT ${index} ${inputIndex} ${regex.test(input)}`);
  });
});
