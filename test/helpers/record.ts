// The project's record as the tests of every level read it, e2e included: it imports nothing from
// `src/`, so a test checks what the CLI wrote, not what its own schema accepts.
import * as v from "valibot";
import pkg from "../../package.json" with { type: "json" };
import manifest from "../fixtures/templates/rulesync/manifest.json" with { type: "json" };
import { read } from "./project.ts";

export const RECORD = ".ownctx/record.json";
export const RECORD_LOCAL = ".ownctx/record.local.json";

/**
 * What `.ownctx/record.json` records of a render of the fixture template: its version and its
 * template's npm pin.
 */
export const RECORDED = {
  ownctx: pkg.version,
  format: manifest.format,
  template: {
    id: manifest.id,
    version: manifest.version,
    source: "npm",
    package: `@ownctx/template-${manifest.id}`,
  },
} as const;

/** The pin of a template this version renders only once it fetches npm sources. */
export const NPM_PIN = { ...RECORDED.template, source: "npm", package: "@acme/template" } as const;

const RecordTemplate = v.object({
  template: v.looseObject({ id: v.string(), version: v.string(), source: v.string() }),
  format: v.string(),
  mode: v.string(),
  harnesses: v.optional(v.array(v.string())),
  importTarget: v.optional(v.string()),
  modules: v.array(v.string()),
  variables: v.record(v.string(), v.unknown()),
  base: v.optional(v.string()),
});

const RecordedState = v.strictObject({
  ownctx: v.string(),
  scope: v.optional(v.string()),
  rulesync: v.optional(v.string()),
  channel: v.optional(v.string()),
  generated: v.optional(v.string()),
  templates: v.record(v.string(), RecordTemplate),
});

/** Reads a multi-template record (`RECORD` or `RECORD_LOCAL`) independently of `src/` schemas. */
export const recordedIn = (root: string, file: string = RECORD) =>
  v.parse(RecordedState, JSON.parse(read(root, file)));

interface RecordOptions {
  readonly id?: string;
  readonly template?: Readonly<Record<string, unknown>>;
  readonly format?: string;
  readonly mode?: "rulesync" | "native";
  readonly harnesses?: readonly string[];
  readonly channel?: "repo" | "global";
  readonly generated?: "ignore" | "commit";
  readonly modules?: readonly string[];
  readonly variables?: Readonly<Record<string, unknown>>;
  readonly scope?: "project" | "user";
}

const rulesyncFields = (mode: "rulesync" | "native", options: RecordOptions) =>
  mode === "rulesync"
    ? {
        rulesync: pkg.devDependencies.rulesync,
        channel: options.channel ?? "repo",
        generated: options.generated ?? "commit",
      }
    : {};

/** Builds a multi-template `.ownctx/record.json` string with one template entry for fixture tests. */
export const recordWith = (options: RecordOptions = {}): string => {
  const id = options.id ?? manifest.id;
  const mode = options.mode ?? "rulesync";
  return `${JSON.stringify(
    {
      ownctx: pkg.version,
      ...(options.scope === "user" ? { scope: "user" } : {}),
      ...rulesyncFields(mode, options),
      templates: {
        [id]: {
          template: options.template ?? RECORDED.template,
          format: options.format ?? manifest.format,
          mode,
          harnesses: options.harnesses ?? ["claudecode"],
          modules: options.modules ?? [],
          variables: { prefix: "demo", changesFolder: "changes", ...options.variables },
        },
      },
    },
    null,
    2,
  )}\n`;
};
