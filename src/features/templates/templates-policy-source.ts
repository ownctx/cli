// Canonical source matching for managed policies: `official` (`src/core/official.ts`) and `local`
// keywords, npm scopes, GitHub `gh:` <-> HTTPS/SSH normalization, POSIX local paths with `/`
// segment boundaries, and catalog blocking (exempting `policy.catalogs`).
import { isAbsolute, resolve } from "node:path";
import { isOfficialSource } from "../../core/official.ts";
import type { ManagedPolicy } from "../../core/schemas/config-schema.ts";
import { parseSource, type TemplateSource } from "./templates-source.ts";

const GITHUB_URL =
  /^(?:(?:https?|ssh|git):\/\/(?:[^@/\s]+@)?github\.com\/|git@github\.com:)(?<rest>.+)$/iu;
const GH_PREFIX = /^gh:(?<rest>.+)$/u;
const GIT_URL_LIKE = /^(?:(?:https?|ssh|git|file):\/\/|[\w.-]+@[\w.-]+:)/u;
const LOCAL_LIKE = /^\.\.?(?:[/\\]|$)/u;

const toPosixPath = (value: string): string => value.replaceAll("\\", "/");

function stripRef(value: string): string {
  const hash = value.lastIndexOf("#");
  return hash < 0 ? value : value.slice(0, hash);
}

function normalizeGitHubRest(rest: string, keepTrailingSlash: boolean): string {
  const withoutSlash = rest.replace(/\/+$/u, "");
  const parts = withoutSlash.split("/").filter((part) => part !== "");
  if (parts.length === 0) return "https://github.com/";
  const org = parts[0]!.toLowerCase();
  if (parts.length === 1)
    return keepTrailingSlash ? `https://github.com/${org}/` : `https://github.com/${org}`;
  const repo = parts[1]!.replace(/\.git$/iu, "").toLowerCase();
  const tail = parts.slice(2);
  const base =
    tail.length > 0
      ? `https://github.com/${org}/${repo}/${tail.join("/")}`
      : `https://github.com/${org}/${repo}`;
  return keepTrailingSlash ? `${base}/` : base;
}

/** Normalizes a git location or URL (canonicalizing `gh:` <-> GitHub HTTPS/SSH and stripping `#ref`). */
export function normalizeGitIdentity(raw: string, keepTrailingSlash: boolean): string {
  const base = stripRef(raw);
  const gh = GH_PREFIX.exec(base)?.groups?.["rest"];
  if (gh !== undefined) return normalizeGitHubRest(gh, keepTrailingSlash);
  const github = GITHUB_URL.exec(base)?.groups?.["rest"];
  if (github !== undefined) return normalizeGitHubRest(github, keepTrailingSlash);
  if (keepTrailingSlash) return base.endsWith("/") ? base : `${base}/`;
  return base.replace(/\/+$/u, "").replace(/\.git$/iu, "");
}

function normalizeLocalPath(raw: string, root: string, keepTrailingSlash: boolean): string {
  const resolved = toPosixPath(resolve(root, raw));
  if (keepTrailingSlash) return resolved.endsWith("/") ? resolved : `${resolved}/`;
  return resolved.length > 1 ? resolved.replace(/\/+$/u, "") : resolved;
}

interface CanonicalSource {
  readonly kind: TemplateSource["kind"];
  readonly identity: string;
  readonly isOfficial: boolean;
}

function canonicalizeSource(source: string, root: string): CanonicalSource | null {
  let parsed: TemplateSource;
  try {
    parsed = parseSource(source);
  } catch {
    return null;
  }
  if (parsed.kind === "npm") {
    return {
      kind: "npm",
      identity: parsed.package,
      isOfficial: isOfficialSource(parsed.package),
    };
  }
  if (parsed.kind === "git") {
    const combined =
      parsed.path !== "" && !parsed.location.startsWith("gh:")
        ? `${parsed.url.replace(/\.git$/iu, "")}/${parsed.path}`
        : parsed.location;
    const identity = normalizeGitIdentity(combined, false);
    return {
      kind: "git",
      identity,
      isOfficial: isOfficialSource(combined),
    };
  }
  return {
    kind: "local",
    identity: normalizeLocalPath(parsed.path, root, false),
    isOfficial: false,
  };
}

function matchExplicitPattern(canonical: CanonicalSource, pattern: string, root: string): boolean {
  const isPrefix = pattern.endsWith("/");

  if (GH_PREFIX.test(pattern) || GIT_URL_LIKE.test(pattern)) {
    if (canonical.kind !== "git") return false;
    const normalized = normalizeGitIdentity(pattern, isPrefix);
    return isPrefix ? canonical.identity.startsWith(normalized) : canonical.identity === normalized;
  }

  if (LOCAL_LIKE.test(pattern) || isAbsolute(pattern)) {
    if (canonical.kind !== "local") return false;
    const normalized = normalizeLocalPath(pattern, root, isPrefix);
    return isPrefix ? canonical.identity.startsWith(normalized) : canonical.identity === normalized;
  }

  const npmSpec = pattern.startsWith("npm:") ? pattern.slice(4) : pattern;
  if (isPrefix) return canonical.kind === "npm" && canonical.identity.startsWith(npmSpec);

  const target = canonicalizeSource(pattern, root);
  return (
    target !== null && canonical.kind === target.kind && canonical.identity === target.identity
  );
}

/**
 * Matches concrete template or catalog `source` against a managed policy `pattern`:
 * - Keywords `"official"` and `"local"`.
 * - Strips `@<range>` and `#<ref>`.
 * - Canonicalizes `gh:<org>/<repo>[/<path>]` <-> GitHub HTTPS/SSH URLs.
 * - Resolves local paths relative to `root` with POSIX `/` separators.
 * - Patterns ending in `/` match on segment prefixes; others require exact canonical equality.
 */
export function matchSourcePattern(
  source: string,
  pattern: string,
  root: string = process.cwd(),
): boolean {
  const canonical = canonicalizeSource(source, root);
  if (canonical === null) return false;
  if (pattern === "official") return canonical.isOfficial;
  if (pattern === "local") return canonical.kind === "local";
  return matchExplicitPattern(canonical, pattern, root);
}

/** Whether concrete template `source` is permitted by `policy` (`blockedSources` wins over `allowedSources`). */
export function isSourceAllowed(
  source: string,
  policy: ManagedPolicy,
  root: string = process.cwd(),
): boolean {
  if (policy.blockedSources?.some((pattern) => matchSourcePattern(source, pattern, root)))
    return false;
  if (policy.allowedSources !== undefined)
    return policy.allowedSources.some((pattern) => matchSourcePattern(source, pattern, root));
  return true;
}

/**
 * Whether catalog repository `location` is blocked by `policy.blockedSources`.
 * `policy.allowedSources` never filters catalog URLs, and `policyCatalogs` are always exempt.
 */
export function isCatalogBlocked(
  location: string,
  policy: ManagedPolicy,
  policyCatalogs: readonly string[] = policy.catalogs ?? [],
): boolean {
  if (policyCatalogs.includes(location)) return false;
  return policy.blockedSources?.some((pattern) => matchSourcePattern(location, pattern)) ?? false;
}
