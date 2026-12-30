// The skills CLI, a port of Python's skills.main with argparse replaced by a small layer over
// util.parseArgs. Help, usage and error text are hardcoded from the argparse golden files under
// tests/support/fixtures/skills-cli/, which are the authority for this wording. The repo root is
// derived from this file, so the CLI works from any directory; unit tests call main() in process.
// validate, scan, new and build-pages are imported only when one of them runs, so check-commit-msg and
// install-hooks work in a copy that holds scripts/ and the installed commits tool alone.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { BuildError, DIST, writeBuild } from './build.mts';
import { checkCommitMsgCli } from './skills/commit-msg.mts';
import { installHooksCli } from './skills/hooks.mts';

const ROOT = resolve(import.meta.dirname, '..');

export const DEFAULT_SLUG = 'raidenyn/agentic-development-skills';

const COMMAND_NAMES = ['validate', 'scan', 'new', 'check-commit-msg', 'install-hooks', 'build-pages'] as const;

const TOP_USAGE = [
  'usage: skills.mts [-h]',
  '                  {validate,scan,new,check-commit-msg,install-hooks,build-pages} ...',
].join('\n');

const TOP_HELP = [
  'usage: skills.mts [-h]',
  '                  {validate,scan,new,check-commit-msg,install-hooks,build-pages} ...',
  '',
  'Validate and scaffold skills in this repository.',
  '',
  'Usage:',
  '    node scripts/skills.mts validate',
  '    node scripts/skills.mts scan [--sarif FILE]',
  '    node scripts/skills.mts new <skill-name> "<description>" --module <module> [--category CATEGORY]',
  '    node scripts/skills.mts check-commit-msg [PATH] [--text TITLE]',
  '    node scripts/skills.mts install-hooks [--force]',
  '    node scripts/skills.mts build-pages --version X.Y.Z --out DIR',
  '',
  '`validate` checks every modules/<module>/skills/<name>/SKILL.md against the',
  'Agent Skills spec (https://agentskills.io/specification) and checks that',
  '.claude-plugin/marketplace.json lists exactly one plugin entry per skill, with',
  'the source ./modules/<module>/skills/<name>, plus one entry per skill group,',
  "with the source ./groups/<name> and a manifest that lists the group's skills.",
  '',
  '`scan` builds the skills and scans the built result for security risks with the',
  'skill-authoring tool, so that it reads what a release publishes; `--sarif`',
  'also writes the findings as a SARIF file.',
  '',
  '`new` creates a skill from the skill-authoring template in',
  'modules/<module>/skills/<name>/, where <module> must be an existing folder',
  "under modules/, adds the matching marketplace entry and, when the skill's",
  "category names a group, adds it to that group's manifest.",
  '',
  '`build-pages` validates the repository, then writes the static catalogs for a',
  'release into DIR: opencode/index.json plus a copy of every skill file, byte for',
  'byte except the release stamp in SKILL.md, under DIR/opencode/<name>/, a',
  'URL-based Claude marketplace at DIR/claude/marketplace.json, one catalog per',
  'skill group under DIR/opencode/groups/<group>/, and DIR/index.html with the',
  'skills by group and the install snippets. It builds into a temporary',
  'directory and renames it into place at the end, so a failed build leaves no',
  'partial catalog.',
  '',
  '`check-commit-msg` checks a git commit message file (file mode, used by the',
  'commit-msg hook) or a PR title (title mode) against the Conventional Commits',
  'header rule.',
  '',
  "`install-hooks` points this checkout's `core.hooksPath` at the committed",
  '`.githooks` directory, so the commit-msg hook runs. It is safe to run again',
  'and refuses to replace a different value unless `--force` is given.',
  '',
  'Requires Node 26. Only `build-pages` needs the `yaml` package',
  '(`pnpm install --frozen-lockfile`); the import is lazy, so every other',
  'subcommand runs without it.',
  '',
  'positional arguments:',
  '  {validate,scan,new,check-commit-msg,install-hooks,build-pages}',
  '    validate            validate all skills and the marketplace manifest',
  '    scan                build the skills and scan them for security risks',
  '    new                 scaffold a new skill',
  '    check-commit-msg    check a commit message or PR title',
  '    install-hooks       point core.hooksPath at .githooks',
  '    build-pages         build the static release catalogs',
  '',
  'options:',
  '  -h, --help            show this help message and exit',
].join('\n');

type OptionSpec = { name: string; takesValue: boolean; required?: boolean };
type PositionalSpec = { name: string; required: boolean };
type CommandSpec = {
  options: OptionSpec[];
  positionals: PositionalSpec[];
  usage: string;
  help: string;
};

const SPECS: Record<string, CommandSpec> = {
  validate: {
    options: [],
    positionals: [],
    usage: 'usage: skills.mts validate [-h]',
    help: ['usage: skills.mts validate [-h]', '', 'options:', '  -h, --help  show this help message and exit'].join(
      '\n',
    ),
  },
  scan: {
    options: [{ name: '--sarif', takesValue: true }],
    positionals: [],
    usage: 'usage: skills.mts scan [-h] [--sarif FILE]',
    help: [
      'usage: skills.mts scan [-h] [--sarif FILE]',
      '',
      'options:',
      '  -h, --help    show this help message and exit',
      '  --sarif FILE  also write the findings as SARIF',
    ].join('\n'),
  },
  new: {
    // --module is not a parser-required option: newSkill reports a missing one with the module list.
    options: [
      { name: '--module', takesValue: true },
      { name: '--category', takesValue: true },
    ],
    positionals: [
      { name: 'name', required: true },
      { name: 'description', required: true },
    ],
    usage: 'usage: skills.mts new [-h] --module MODULE [--category CATEGORY] name description',
    help: [
      'usage: skills.mts new [-h] --module MODULE [--category CATEGORY] name description',
      '',
      'positional arguments:',
      '  name',
      '  description',
      '',
      'options:',
      '  -h, --help           show this help message and exit',
      '  --module MODULE      an existing folder under modules/',
      "  --category CATEGORY  default: the category the module's skills share",
    ].join('\n'),
  },
  'check-commit-msg': {
    options: [{ name: '--text', takesValue: true }],
    positionals: [{ name: 'path', required: false }],
    usage: 'usage: skills.mts check-commit-msg [-h] [--text TITLE] [path]',
    help: [
      'usage: skills.mts check-commit-msg [-h] [--text TITLE] [path]',
      '',
      'positional arguments:',
      '  path          commit message file (file mode)',
      '',
      'options:',
      '  -h, --help    show this help message and exit',
      '  --text TITLE  PR title to check (title mode)',
    ].join('\n'),
  },
  'install-hooks': {
    options: [{ name: '--force', takesValue: false }],
    positionals: [],
    usage: 'usage: skills.mts install-hooks [-h] [--force]',
    help: [
      'usage: skills.mts install-hooks [-h] [--force]',
      '',
      'options:',
      '  -h, --help  show this help message and exit',
      '  --force     replace a different core.hooksPath',
    ].join('\n'),
  },
  'build-pages': {
    options: [
      { name: '--version', takesValue: true, required: true },
      { name: '--out', takesValue: true, required: true },
    ],
    positionals: [],
    usage: 'usage: skills.mts build-pages [-h] --version X.Y.Z --out DIR',
    help: [
      'usage: skills.mts build-pages [-h] --version X.Y.Z --out DIR',
      '',
      'options:',
      '  -h, --help       show this help message and exit',
      '  --version X.Y.Z',
      '  --out DIR',
    ].join('\n'),
  },
};

type Token = {
  kind: 'option' | 'positional' | 'option-terminator';
  name?: string;
  rawName?: string;
  index: number;
  value?: string;
  inlineValue?: boolean;
};

type Values = Record<string, string | true>;
type OkState = { kind: 'ok'; values: Values; positionals: string[]; extras: string[] };
type ParseOutcome = OkState | { kind: 'help' } | { kind: 'error'; message: string };
type TopOutcome =
  | { kind: 'help' }
  | { kind: 'error'; message: string }
  | { kind: 'command'; cmd: string; rest: string[] };

// argparse treats a negative-number-like argument as a positional, even inside a short cluster.
const NEGATIVE_LIKE = /^-\.?\d/;

/** Args that argparse treats as the start of an option, not a value (`-1`, `-` and `-x y` are values). */
function isOptionLike(token: string): boolean {
  return token.startsWith('-') && token.length > 1 && !token.includes(' ') && !NEGATIVE_LIKE.test(token);
}

/** argparse's message for `-h=1` / `--help=1`; its action name is the combined short/long name. */
function helpValueError(value: string): string {
  return `argument -h/--help: ignored explicit argument '${value}'`;
}

/** Builds parseArgs options: help plus one entry per declared option. */
function parseOptions(spec: CommandSpec): Record<string, { type: 'string' | 'boolean'; short?: string }> {
  const options: Record<string, { type: 'string' | 'boolean'; short?: string }> = {
    help: { type: 'boolean', short: 'h' },
  };
  for (const option of spec.options) options[option.name.slice(2)] = { type: option.takesValue ? 'string' : 'boolean' };
  return options;
}

/** Assigns a positional value to its declared slot, or to the extras in argv order. */
function collectPositional(value: string, spec: CommandSpec, positionals: string[], extras: string[]): void {
  if (positionals.length < spec.positionals.length) positionals.push(value);
  else extras.push(value);
}

/** Applies a flag token, returning argparse's error when it got an inline value. */
function collectFlag(option: OptionSpec, token: Token, values: Values): ParseOutcome | null {
  if (token.inlineValue === true) {
    return { kind: 'error', message: `argument ${option.name}: ignored explicit argument '${token.value ?? ''}'` };
  }
  values[option.name] = true;
  return null;
}

/** Applies a whole short-option argument (`-hx`, `-xy`, `-h=1`), which parseArgs splits per letter. */
function collectShort(rawArg: string, extras: string[]): ParseOutcome | null {
  if (rawArg.startsWith('-h=')) return { kind: 'error', message: helpValueError(rawArg.slice(3)) };
  if (rawArg.startsWith('-h')) return { kind: 'help' };
  extras.push(rawArg);
  return null;
}

/** Returns help, or argparse's error when the help flag got an explicit value. */
function collectHelp(token: Token): ParseOutcome {
  if (token.inlineValue === true) return { kind: 'error', message: helpValueError(token.value ?? '') };
  return { kind: 'help' };
}

/** Applies an option token, returning help, argparse's first error, or null to continue. */
function collectOption(
  token: Token,
  spec: CommandSpec,
  values: Values,
  extras: string[],
  rawArg: string,
): ParseOutcome | null {
  const rawName = token.rawName ?? '';
  if (!rawArg.startsWith('--') && rawArg !== rawName) return collectShort(rawArg, extras);
  if (rawName === '-h' || rawName === '--help') return collectHelp(token);
  const option = spec.options.find((candidate) => candidate.name === rawName);
  if (option === undefined) {
    extras.push(token.inlineValue === true ? `${rawName}=${token.value ?? ''}` : rawName);
    return null;
  }
  if (!option.takesValue) return collectFlag(option, token, values);
  if (token.value === undefined || (token.inlineValue !== true && isOptionLike(token.value))) {
    return { kind: 'error', message: `argument ${rawName}: expected one argument` };
  }
  values[rawName] = token.value;
  return null;
}

/** Classifies parseArgs tokens into help, argparse's first parse error, or the parsed values. */
function classifyTokens(tokens: readonly Token[], spec: CommandSpec, argv: string[]): ParseOutcome {
  const values: Values = {};
  const positionals: string[] = [];
  const extras: string[] = [];
  let lastIndex = -1;
  for (const token of tokens) {
    // parseArgs emits one token per letter of a short cluster; the raw argv holds the whole argument.
    if (token.index === lastIndex) continue;
    lastIndex = token.index;
    if (token.kind === 'option-terminator') continue;
    const rawArg = argv[token.index] ?? '';
    if (token.kind === 'positional' || NEGATIVE_LIKE.test(rawArg)) {
      collectPositional(rawArg, spec, positionals, extras);
      continue;
    }
    const outcome = collectOption(token, spec, values, extras, rawArg);
    if (outcome !== null) return outcome;
  }
  return { kind: 'ok', values, positionals, extras };
}

/** Names of missing required positionals and options, in argparse's action order. */
function missingNames(spec: CommandSpec, state: OkState): string[] {
  const missing: string[] = [];
  for (const [index, positional] of spec.positionals.entries()) {
    if (positional.required && state.positionals.length <= index) missing.push(positional.name);
  }
  for (const option of spec.options) {
    if (option.required && state.values[option.name] === undefined) missing.push(option.name);
  }
  return missing;
}

/** Splits the top-level argv into help, an argparse error, or a command plus its arguments. */
function parseTop(argv: string[]): TopOutcome {
  const first = argv[0];
  if (first === undefined) return { kind: 'error', message: 'the following arguments are required: cmd' };
  if (first === '-h' || first === '--help') return { kind: 'help' };
  if (first.startsWith('--help=')) return { kind: 'error', message: helpValueError(first.slice('--help='.length)) };
  if (first.startsWith('-h=')) return { kind: 'error', message: helpValueError(first.slice(3)) };
  if (first.startsWith('-h') && !first.startsWith('--')) return { kind: 'help' };
  if (Object.hasOwn(SPECS, first)) return { kind: 'command', cmd: first, rest: argv.slice(1) };
  if (isOptionLike(first)) return { kind: 'error', message: `unrecognized arguments: ${argv.join(' ')}` };
  return {
    kind: 'error',
    message: `argument cmd: invalid choice: '${first}' (choose from ${COMMAND_NAMES.join(', ')})`,
  };
}

/** Parses one subcommand, mirroring argparse's error precedence and usage selection. */
function parseSubcommand(cmd: string, argv: string[]): ParseOutcome {
  const spec = SPECS[cmd];
  const parsed = parseArgs({
    args: argv,
    options: parseOptions(spec),
    strict: false,
    allowPositionals: true,
    tokens: true,
  });
  const outcome = classifyTokens(parsed.tokens as Token[], spec, argv);
  if (outcome.kind !== 'ok') return outcome;
  const missing = missingNames(spec, outcome);
  if (missing.length > 0) {
    return { kind: 'error', message: `the following arguments are required: ${missing.join(', ')}` };
  }
  return outcome;
}

/** Prints usage and an argparse error to stderr and returns exit code 2. */
function report(usage: string, prog: string, message: string): number {
  console.error(`${usage}\n${prog}: error: ${message}`);
  return 2;
}

/** Runs the parsed command through the stubbable handler table. */
async function dispatch(cmd: string, state: OkState, env: NodeJS.ProcessEnv, root: string): Promise<number> {
  switch (cmd) {
    case 'validate':
      return commands.validate();
    case 'scan':
      return await commands.scan(state.values['--sarif'] as string | undefined);
    case 'new':
      return commands.new(
        state.positionals[0],
        state.positionals[1],
        state.values['--category'] as string | undefined,
        (state.values['--module'] as string | undefined) ?? '',
        root,
      );
    case 'check-commit-msg':
      return await commands.checkCommitMsg(state.positionals[0], state.values['--text'] as string | undefined);
    case 'install-hooks':
      return commands.installHooks(state.values['--force'] === true);
    default:
      return commands.buildPages(
        state.values['--version'] as string,
        state.values['--out'] as string,
        env.GITHUB_REPOSITORY || DEFAULT_SLUG,
      );
  }
}

export const commands = {
  validate: async () => (await import('./skills/validate.mts')).validate(ROOT),
  scan: (sarif: string | undefined) => buildThenScan(sarif, ROOT),
  new: async (name: string, description: string, category: string | undefined, module: string, root: string) =>
    (await import('./skills/new.mts')).newSkill(name, description, category, root, module),
  checkCommitMsg: (path: string | undefined, text: string | undefined) => checkCommitMsgCli(path, text),
  installHooks: (force: boolean) => installHooksCli(force),
  buildPages: (version: string, out: string, slug: string) => buildThenPages(version, out, slug, ROOT),
};

/** Builds the skills into dist/skills/; false after printing why the build failed. */
function buildSkills(root: string): boolean {
  try {
    writeBuild(root);
    return true;
  } catch (error) {
    if (!(error instanceof BuildError)) throw error;
    console.error(`build: ${error.message}`);
    return false;
  }
}

/** The built tool of the skill-authoring skill, so that the scan reads what ships with what ships. */
const SCANNER = `${DIST}/skill-authoring/assets/skill-authoring/cli.mjs`;

/** Builds the skills, then runs the built scan over them. */
async function buildThenScan(sarif: string | undefined, root: string): Promise<number> {
  if (!buildSkills(root)) return 1;
  const { main: scanner } = await import(pathToFileURL(resolve(root, SCANNER)).href);
  const options = sarif === undefined ? [] : ['--sarif', resolve(sarif)];
  return scanner(['scan', resolve(root, DIST), ...options]);
}

/**
 * Builds the skills into dist/skills/, then writes the catalogs from that build. yaml is loaded first: the
 * build needs Biome from the same node_modules and would fail before it with a less helpful message.
 */
async function buildThenPages(version: string, out: string, slug: string, root: string): Promise<number> {
  const { loadYaml } = await import('./skills/yaml.mts');
  await loadYaml();
  if (!buildSkills(root)) return 1;
  const { buildPages } = await import('./skills/pages.mts');
  return buildPages(version, out, slug, root);
}

/** True for the yaml loader's missing-package error; the loader is imported only for an error of that name. */
async function isMissingYaml(error: unknown): Promise<boolean> {
  if (!(error instanceof Error) || error.name !== 'MissingYamlError') return false;
  const { MissingYamlError } = await import('./skills/yaml.mts');
  return error instanceof MissingYamlError;
}

/**
 * Runs the CLI, returning the process exit code; help goes to stdout, errors to stderr. `new` writes
 * into root, which tests point at a temporary repository.
 */
export async function main(argv: string[], env: NodeJS.ProcessEnv = process.env, root = ROOT): Promise<number> {
  const top = parseTop(argv);
  if (top.kind === 'help') {
    console.log(TOP_HELP);
    return 0;
  }
  if (top.kind === 'error') return report(TOP_USAGE, 'skills.mts', top.message);

  const parsed = parseSubcommand(top.cmd, top.rest);
  if (parsed.kind === 'help') {
    console.log(SPECS[top.cmd].help);
    return 0;
  }
  if (parsed.kind === 'error') return report(SPECS[top.cmd].usage, `skills.mts ${top.cmd}`, parsed.message);

  const { extras } = parsed;
  if (extras.length > 0) return report(TOP_USAGE, 'skills.mts', `unrecognized arguments: ${extras.join(' ')}`);

  try {
    return await dispatch(top.cmd, parsed, env, root);
  } catch (error) {
    if (await isMissingYaml(error)) {
      console.error((error as Error).message);
      return 1;
    }
    throw error;
  }
}

// import.meta.main is missing before Node 26: fail loudly so the commit hook cannot pass silently.
if (typeof import.meta.main !== 'boolean') {
  console.error('skills.mts requires Node 26 (import.meta.main is missing)');
  process.exitCode = 1;
} else if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
