// Template source specifiers: concrete npm, `gh:`/git, and local path sources plus dynamic
// official shorthand helpers (`ownctx/<id>` and bare template IDs).
import { isAbsolute } from "node:path";
import { NPM_RANGE, OFFICIAL_GH_ORG } from "../../core/official.ts";
import { CliError } from "../../core/output.ts";
import { LOWER_NAME } from "../../core/schemas/record-schema.ts";

/** A concrete template source read from its specifier: what its resolver fetches. */
export type TemplateSource =
  | { readonly kind: "npm"; readonly package: string; readonly range: string }
  | {
      readonly kind: "git";
      /** The source as recorded, its ref apart. */
      readonly location: string;
      readonly url: string;
      /** The template's folder in the repository, `/`-separated, empty for its root. */
      readonly path: string;
      readonly ref?: string;
    }
  | { readonly kind: "local"; readonly path: string };

const FORMS =
  "pass <id>, ownctx/<id>, [npm:]<package>[@<range>], gh:<org>/<repo>/<path>#<ref>, a git URL#<ref>, or ./<folder>";

/** The refusal of a source that cannot be used: the source, then why. */
export const unusable = (source: string, reason: string): CliError =>
  new CliError("UNUSABLE_SOURCE", `the template source ${source} ${reason}; nothing was written`);

const PACKAGE = /^(?<name>(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*)(?:@(?<range>.+))?$/u;
const GH = /^gh:(?<org>[\w.-]+)\/(?<repo>[\w.-]+)(?:\/(?<path>[^#]+?))?\/?$/u;
const GIT_URL = /^(?:(?:https?|ssh|git|file):\/\/|[\w.-]+@[\w.-]+:)/u;
const UNSCOPED = /^(?<name>[a-z0-9][a-z0-9._-]*)(?:@(?<range>.+))?$/u;
const FOLDER = /^\.\.?(?:[/\\]|$)/u;
const OFFICIAL_SHORTHAND_PREFIX = `${OFFICIAL_GH_ORG}/`;

/** Returns the official template id when `given` uses explicit `ownctx/<id>` shorthand, else null. */
export function parseOfficialShorthand(given: string): string | null {
  if (!given.startsWith(OFFICIAL_SHORTHAND_PREFIX)) return null;
  const id = given.slice(OFFICIAL_SHORTHAND_PREFIX.length);
  return LOWER_NAME.test(id) ? id : null;
}

/** Whether `given` is a bare lowercase template id (eligible for official-catalog-first lookup). */
export const isBareTemplateId = (given: string): boolean => LOWER_NAME.test(given);

function splitRef(given: string): { readonly base: string; readonly ref?: string } {
  const hash = given.lastIndexOf("#");
  if (hash < 0) return { base: given };
  const ref = given.slice(hash + 1);
  return ref === "" ? { base: given.slice(0, hash) } : { base: given.slice(0, hash), ref };
}

function gitSource(given: string): TemplateSource | null {
  const { base, ref } = splitRef(given);
  const withRef = ref === undefined ? {} : { ref };
  const gh = GH.exec(base)?.groups;
  if (gh !== undefined) {
    const { org = "", repo = "", path = "" } = gh;
    if (path !== "" && path.split("/").some((part) => part === "" || part === "." || part === ".."))
      throw unusable(given, "has a path segment ., .., or empty");
    const url = `https://github.com/${org}/${repo.replace(/\.git$/u, "")}.git`;
    return { kind: "git", location: base, url, path, ...withRef };
  }
  return GIT_URL.test(base)
    ? { kind: "git", location: base, url: base, path: "", ...withRef }
    : null;
}

function npmSource(given: string, spec: string): TemplateSource {
  const groups = PACKAGE.exec(spec)?.groups;
  if (groups?.["name"] === undefined) throw unusable(given, `names no npm package: ${FORMS}`);
  const range = groups["range"] ?? "latest";
  if (groups["range"] !== undefined && !NPM_RANGE.test(range))
    throw unusable(given, `carries an invalid npm version range or tag: ${range}`);
  return { kind: "npm", package: groups["name"], range };
}

/** Parses concrete source `given` without any catalog or network lookup; refuses invalid forms. */
export function parseSource(given: string): TemplateSource {
  if (given.startsWith("npm:")) return npmSource(given, given.slice(4));
  const git = gitSource(given);
  if (git !== null) return git;
  if (FOLDER.test(given) || isAbsolute(given)) return { kind: "local", path: given };
  if (given.startsWith("@")) return npmSource(given, given);
  if (UNSCOPED.test(given)) return npmSource(given, given);
  throw unusable(given, `is no source ownctx reads: ${FORMS}`);
}

/**
 * Parses a catalog entry's source: an unversioned npm package or a git repository (with optional
 * branch/ref). Rejects local folders, versioned npm specifiers, and `ownctx/<id>` shorthands.
 */
export function catalogEntrySource(given: string): TemplateSource {
  const source = parseSource(given);
  const spec = given.startsWith("npm:") ? given.slice(4) : given;
  // A scoped name's own `@` comes first; any later one opens a range or a dist-tag.
  if (source.kind === "npm" && spec.includes("@", 1))
    throw unusable(given, "carries a version: a catalog entry names its npm package alone");
  if (source.kind !== "npm" && source.kind !== "git")
    throw unusable(given, "is no catalog entry's source: an npm package or a git repository");
  return source;
}
