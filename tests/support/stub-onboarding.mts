// A stub onboarding module for integration fixtures that copy real manifests. Those manifests name the
// harness-setup skill for their tools, and the build accepts that skill in a module that lists the tool's
// module in `uses`, so the fixture needs one.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Writes modules/onboarding/: a manifest with these uses and the harness-setup skill it holds. */
export function stubOnboarding(root: string, uses: string[]): void {
  const dir = join(root, 'modules', 'onboarding');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'module.json'),
    `${JSON.stringify({
      name: 'onboarding',
      description: 'Stub onboarding module.',
      layer: 'onboarding',
      uses,
      external: [],
      offers: { api: [], contracts: [], extensionPoints: [] },
      specs: [],
      tools: {},
      misplaced: [],
    })}\n`,
  );
  const skill = join(dir, 'skills', 'harness-setup');
  mkdirSync(skill, { recursive: true });
  writeFileSync(
    join(skill, 'SKILL.md'),
    '---\nname: harness-setup\ndescription: "Use when a fixture needs the setup skill."\n---\n',
  );
}
