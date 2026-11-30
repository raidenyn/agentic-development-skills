/** Runs cmd with args in opts.cwd and returns its exit status, stdout and a spawn error. */
export type Run = (
  cmd: string,
  args: string[],
  opts: { cwd: string },
) => { status: number | null; stdout: string; error?: Error };
