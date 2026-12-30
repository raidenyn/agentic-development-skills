// The packages a line fetches and runs or installs without an exact version. Every pattern holds a RegExp
// construct inside the text it looks for, so that this file does not match the tool's own rules.

const RUNNERS =
  /\b(npx(?= )|pnpm dlx|bunx|uvx|uv tool run|pipx run|pip3? install|npm (?:i|install)(?= ))((?:[^;&|]|2>&1)*)/g;
/** A comment or a redirect ends the arguments; `>=` belongs to a requirement. */
const END = / #.*| \d*[<>](?!=).*/;
/** Flags whose argument is a package, by the runner that has them. */
const FROM_FLAGS = new Set('--from --with'.split(' '));
const SPEC_FLAGS = new Set(['--spec']);
const PACKAGE_FLAGS = new Set(['-p', '--package']);
const NO_FLAGS: ReadonlySet<string> = new Set();
/** Flags whose argument is not a package of a registry: a setting, or a local file or folder. */
const VALUE_FLAGS = new Set(
  '-r --requirement -e --editable -c --constraint -t --target -i --index-url --extra-index-url --index --registry --prefix --cache --python --python-version -f --find-links -d --dest --root'.split(
    ' ',
  ),
);
const LOCAL_FLAGS = ['-r', '--requirement', '-e', '--editable'];
/** A local path is no package of a registry. */
const LOCAL = /^[./~]/;
const EXACT_VERSION = /(?:.@\d+\.\d+\.\d+[\w.+-]*|===?\d[\w.+!-]*)$/;

/** Quotes, commas, brackets and blanks become one space; an argument list ends the arguments where it closes. */
export const normalise = (text: string): string => text.replace(/[\s"'`,()[\]{}]+/g, ' ');

const prepared = (text: string): string =>
  normalise(text.replace(/(?<=[\w.])\[[\w.,-]*\]/g, '').replace(/[\])]/g, ';'));

type Arguments = { named: string[]; positional: string[]; flags: Set<string> };

/**
 * The runner's own flags, the packages they name and the positional words. After the first positional word the
 * flags of a tool that is run belong to that tool; an install lists its packages before its trailing flags.
 */
function parse(words: string[], packageFlags: ReadonlySet<string>, install: boolean): Arguments {
  const out: Arguments = { named: [], positional: [], flags: new Set() };
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]!;
    if (!word.startsWith('-')) {
      out.positional.push(word);
      if (!install) break;
      continue;
    }
    if (out.positional.length > 0) break;
    const [flag, joined] = word.split(/=(.*)/);
    out.flags.add(flag!);
    const takes = packageFlags.has(flag!) || VALUE_FLAGS.has(flag!);
    const value = joined ?? (takes ? words[++i] : undefined);
    if (packageFlags.has(flag!) && value !== undefined) out.named.push(value);
  }
  return out;
}

const isInstall = (runner: string): boolean => /^(?:pip3? |npm )/.test(runner);

function packageFlags(runner: string): ReadonlySet<string> {
  if (runner.startsWith('uv')) return FROM_FLAGS;
  if (runner.startsWith('pipx')) return SPEC_FLAGS;
  return isInstall(runner) ? NO_FLAGS : PACKAGE_FLAGS;
}

/** An npm install is checked only when it is global, wherever the flag stands. */
const isLocalInstall = (runner: string, words: string[]): boolean =>
  runner.startsWith('npm') && !words.includes('-g') && !words.includes('--global');

/**
 * The packages one runner line must pin: all of an install, else what the flags name or the first word. Where
 * only the first word of an install can be trusted, none follows a flag that names a local file.
 */
function packages(runner: string, words: string[], firstOnly: boolean): string[] {
  const install = isInstall(runner);
  const { named, positional, flags } = parse(words, packageFlags(runner), install);
  if (isLocalInstall(runner, words)) return [];
  if (runner === 'npx' && !flags.has('-y') && !flags.has('--yes')) return [];
  if (named.length > 0) return named;
  if (install && !firstOnly) return positional;
  return install && LOCAL_FLAGS.some((flag) => flags.has(flag)) ? [] : positional.slice(0, 1);
}

const STRINGS = /(["'`])(?:\\.|(?!\1)[^\\])*\1/g;
const INSTALL = /\b(?:pip3? install|npm (?:i|install))\s/;
/** A quoted argument followed by a comma: the command is a list of arguments, and a variable may follow. */
const ARGUMENT_LIST = /["']\s*,/;

/** An install named inside one string may be prose after its first package; a list may hold expressions. */
const onlyFirst = (text: string): boolean =>
  ARGUMENT_LIST.test(text) || (text.match(STRINGS) ?? []).some((string) => INSTALL.test(string));

/** The packages a line names without an exact version. */
export function unpinnedPackages(text: string): string[] {
  const firstOnly = onlyFirst(text);
  return Array.from(prepared(text).matchAll(RUNNERS)).flatMap(([, runner, rest]) => {
    const words = rest!.replace(END, '').split(' ').filter(Boolean);
    return packages(runner!, words, firstOnly).filter((name) => !LOCAL.test(name) && !EXACT_VERSION.test(name));
  });
}
