// Single source of truth for official template origin checks (`@ownctx/*` npm packages and
// `gh:ownctx/*` / GitHub `ownctx/*` Git sources) and the built-in catalog repository.
import type { TemplatePin } from "./schemas/record-schema.ts";

/** Official npm scope whose packages are trusted as official ownctx templates. */
export const OFFICIAL_NPM_SCOPE = "@ownctx";

/** Official GitHub organization and built-in catalog namespace for ownctx templates. */
export const OFFICIAL_GH_ORG = "ownctx";

/** Built-in catalog hosting official `ownctx/` entries and community entries. */
export const BUILTIN_CATALOG = "gh:ownctx/catalog";

/** Valid npm version range or dist-tag after `@` (rejects protocol, alias, and path specs). */
export const NPM_RANGE =
  /^[0-9a-zA-Z.^~>=<*|+_-](?:[0-9a-zA-Z.^~>=<*|+_ -]*[0-9a-zA-Z.^~>=<*|+_-])?$/u;

const OFFICIAL_NPM = /^@ownctx\/[a-z0-9][a-z0-9._-]*(?:@(?<range>.+))?$/u;
const GH_PREFIX = /^gh:(?<rest>.+)$/u;
const GITHUB_URL =
  /^(?:(?:https?|ssh|git):\/\/(?:[^@/\s]+@)?github\.com\/|git@github\.com:)(?<rest>.+)$/iu;
const SEGMENT = /^[\w.-]+$/u;

function stripRef(value: string): string {
  const hash = value.lastIndexOf("#");
  return hash < 0 ? value : value.slice(0, hash);
}

function isOfficialGitHubRest(rest: string): boolean {
  const trimmed = rest.replace(/\/+$/u, "");
  const parts = trimmed.split("/");
  if (parts.length < 2) return false;
  const [rawOrg = "", rawRepo = "", ...tail] = parts;
  if (rawOrg.toLowerCase() !== OFFICIAL_GH_ORG) return false;
  const repo = rawRepo.replace(/\.git$/iu, "");
  if (repo === "" || repo === "." || repo === ".." || !SEGMENT.test(repo)) return false;
  return tail.every((part) => part !== "" && part !== "." && part !== "..");
}

/**
 * Whether concrete template `source` originates from the official `ownctx` npm scope
 * (`@ownctx/<pkg>` with optional `npm:` prefix or version range) or GitHub org
 * (`gh:ownctx/<repo>[/...]` or canonical `github.com/ownctx/<repo>[/...]` URLs) with strict
 * segment boundaries.
 */
export function isOfficialSource(source: string): boolean {
  const npmSpec = source.startsWith("npm:") ? source.slice(4) : source;
  const npmMatch = OFFICIAL_NPM.exec(npmSpec);
  if (npmMatch !== null) {
    const range = npmMatch.groups?.["range"];
    return range === undefined || NPM_RANGE.test(range);
  }

  const base = stripRef(source);
  const ghRest = GH_PREFIX.exec(base)?.groups?.["rest"];
  if (ghRest !== undefined) return isOfficialGitHubRest(ghRest);

  const githubRest = GITHUB_URL.exec(base)?.groups?.["rest"];
  if (githubRest !== undefined) return isOfficialGitHubRest(githubRest);

  return false;
}

/** Whether recorded `pin` originates from an official `@ownctx/*` npm or `ownctx/*` Git source. */
export function isOfficialPin(pin: TemplatePin): boolean {
  if (pin.source === "npm") return isOfficialSource(pin.package);
  if (pin.source === "git") return isOfficialSource(pin.location);
  return false;
}
