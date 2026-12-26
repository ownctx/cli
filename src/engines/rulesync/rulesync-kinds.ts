// Built-in `.rulesync/` file kinds (excluding deprecated `ignore`) for feature detection, root
// JSONC merge shapes, and trust classification; unknown paths pass through at render time so
// newer Rulesync features reach the installed binary directly.
import type { Shape } from "../../core/entries.ts";
import type { TrustKind } from "../../core/trust-kinds.ts";

/** The folder of the project a template's files render under: rulesync's sources. */
export const SOURCES = ".rulesync/";

interface Row {
  readonly at: string;
  readonly trust?: TrustKind;
  readonly prose?: boolean;
  readonly shape?: Shape;
}

// Each root file's shared block and the same block under a target's key (`claudecode.mcpServers`).
const MCP: Shape = {
  mcpServers: { "*": "keyed" },
  "*": { mcpServers: { "*": "keyed" }, "*": "keyed" },
};
const PERMISSIONS: Shape = {
  permission: { "*": { "*": "keyed" } },
  "*": { permission: { "*": { "*": "keyed" } }, "*": "keyed" },
};
const HOOKS: Shape = {
  hooks: { "*": "items" },
  "*": { hooks: { "*": "items" }, "*": "keyed" },
};
const MODELS: Shape = {
  providers: { "*": "keyed" },
  default: "keyed",
  "*": { providers: { "*": "keyed" }, default: "keyed", "*": "keyed" },
};

// The folders, then the root files, in the order the features are listed.
const KINDS = {
  rules: { at: "rules/" },
  skills: {
    at: "skills/",
    trust: "script",
    prose: true,
  },
  subagents: { at: "subagents/" },
  commands: {
    at: "commands/",
    trust: "command",
  },
  checks: { at: "checks/", trust: "check" },
  workflows: { at: "workflows/", trust: "workflow" },
  mcp: { at: "mcp.jsonc", trust: "server", shape: MCP },
  permissions: { at: "permissions.jsonc", trust: "grant", shape: PERMISSIONS },
  hooks: { at: "hooks.jsonc", trust: "hook", shape: HOOKS },
  models: { at: "models.jsonc", trust: "model", shape: MODELS },
} as const satisfies Record<string, Row>;

const ROWS: readonly (readonly [string, Row])[] = Object.entries(KINDS);
const isFolder = (row: Row): boolean => row.at.endsWith("/");

/** The rulesync features a template may ship, one per known kind. */
export const KIND_FEATURES: readonly string[] = ROWS.map(([feature]) => feature);

// The row of a file at `path` under `.rulesync/`: a file of its folder, or the root file itself.
const rowOf = (path: string): readonly [string, Row] | undefined =>
  ROWS.find(([, row]) => (isFolder(row) ? path.startsWith(row.at) : path === row.at));

/** The rulesync feature of a file at `path` under `.rulesync/`, or undefined outside the known kinds. */
export const featureOf = (path: string): string | undefined => rowOf(path)?.[0];

/** The shape of the root file at `path` under `.rulesync/`, undefined for any other file. */
export const shapeOf = (path: string): Shape | undefined =>
  ROWS.find(([, row]) => !isFolder(row) && path === row.at)?.[1].shape;

/**
 * What the trust step lists a file at `path` under `.rulesync/` as, or each entry of a root file as;
 * unknown paths outside the built-in kinds fall back to `"file"` for any non-Markdown file so future
 * Rulesync features are surfaced without blocking them.
 */
export function trustOf(path: string): TrustKind | undefined {
  const row = rowOf(path)?.[1];
  const isMarkdown = path.toLowerCase().endsWith(".md");
  if (row === undefined) return isMarkdown ? undefined : "file";
  return row.prose === true && isMarkdown ? undefined : row.trust;
}

/** The features of rendered files at `paths` (relative to the project), each once, in the kinds' order. */
export const shippedFeatures = (paths: readonly string[]): string[] =>
  KIND_FEATURES.filter((feature) =>
    paths.some(
      (path) => featureOf(path.startsWith(SOURCES) ? path.slice(SOURCES.length) : path) === feature,
    ),
  );
