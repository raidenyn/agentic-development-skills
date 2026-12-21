// The git runner the base resolver and the shrink-only rule take, so unit tests can hand a fake.

export type GitRun = (args: string[]) => { code: number; stdout: string; stderr: string };
