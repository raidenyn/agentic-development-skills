// Type-only declarations of the scoped-rule group (design D7). Never emitted.
import type { Finding } from './finding.types.mts';
import type { Scope } from './scopes.types.mts';

/** The frontmatter's values by key; block and flow lists are arrays. */
export type Frontmatter = Record<string, string | string[]>;

/** A rule file's scope, or the first naming finding that stops it. */
export type Classified = { finding: Finding } | { scope: Scope };
