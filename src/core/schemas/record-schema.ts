// Multi-template `.ownctx/record.json` (committed) and `.ownctx/record.local.json` (gitignored)
// schemas, paired with per-template bases in `.ownctx/bases/<id>.json`. Versions are validated on
// read because they reach a shell; variables are validated against the manifest at render time.
import * as v from "valibot";
import { type Channel, CHANNELS, GENERATED, MODES } from "../modes.ts";
import type { DeepReadonly } from "./schema-validate.ts";

/** ownctx's own folder in a project. */
export const OWNCTX_DIR = ".ownctx";
/** Committed multi-template record. */
export const RECORD_FILE = `${OWNCTX_DIR}/record.json`;
/** Personal gitignored multi-template record. */
export const RECORD_LOCAL_FILE = `${OWNCTX_DIR}/record.local.json`;

/** Folder holding per-template merge bases (`.ownctx/bases/<id>.json`). */
export const BASES_DIR = `${OWNCTX_DIR}/bases`;
/** The merge base path for template `id`: `.ownctx/bases/<id>.json`. */
export const baseFile = (id: string): string => `${BASES_DIR}/${id}.json`;

/** Machine-local record of `rulesync --global` generated output paths, hashes, and owning templates (src/core/user-outputs.ts). */
export const GENERATED_FILE = `${OWNCTX_DIR}/generated.json`;

/** Folder holding per-template and per-module setup prompts. */
export const SETUP_DIR = `${OWNCTX_DIR}/setup`;
/** Folder holding setup prompts for template `id`: `.ownctx/setup/<id>`. */
export const templateSetupDir = (id: string): string => `${SETUP_DIR}/${id}`;
/** Rendered setup prompt path for template `id`: `.ownctx/setup/<id>/setup.md`. */
export const templateSetupFile = (id: string): string => `${SETUP_DIR}/${id}/setup.md`;
/** Rendered module setup prompt path for template `id` and `module`: `.ownctx/setup/<id>/<module>.md`. */
export const templateModuleSetupFile = (id: string, module: string): string =>
  `${SETUP_DIR}/${id}/${module}.md`;

/** Where an installed template's metadata and rendered files are persisted. */
export const PERSISTENCES = ["committed", "gitignored"] as const;
export type Persistence = (typeof PERSISTENCES)[number];

/** The concrete target scopes a render or filter targets. */
export const TARGET_SCOPES = ["project", "user"] as const;
export type TargetScope = (typeof TARGET_SCOPES)[number];

/** The record file corresponding to `persistence` (`.ownctx/record.json` or `.ownctx/record.local.json`). */
export const recordFileFor = (persistence: Persistence): string =>
  persistence === "gitignored" ? RECORD_LOCAL_FILE : RECORD_FILE;

/** An exact version: an upgrade fetches the recorded one, and the value reaches a shell. */
export const exactVersion = v.pipe(
  v.string(),
  v.regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u, "expected an exact version such as 1.2.3"),
);

/** Lowercase identifier pattern shared by template IDs, formats, modules, and harnesses. */
export const LOWER_NAME = /^[a-z][a-z0-9-]*$/u;
/** A template's id or a module's name. */
export const lowerName = v.pipe(
  v.string(),
  v.regex(LOWER_NAME, "expected lowercase letters, digits, and hyphens"),
);
/** A template variable's name, as its files read it. */
export const variableName = v.pipe(
  v.string(),
  v.regex(/^[A-Za-z][A-Za-z0-9]*$/u, "expected a camelCase name"),
);

// The answers every mode records.
const sharedAnswers = {
  modules: v.pipe(
    v.array(lowerName),
    v.description("The modules installed, among those the template's manifest declares."),
  ),
  variables: v.pipe(
    v.record(variableName, v.union([v.string(), v.number(), v.boolean(), v.array(v.string())])),
    v.description(
      "The template's own variables by name, such as its prefix, checked against its manifest at render; a module's only while that module is installed.",
    ),
  ),
};

const MODE =
  "What this directory keeps: rulesync, the rulesync sources it generates its harness files from; native, one harness's own files.";

const HARNESSES =
  "The harnesses the context is generated for, by canonical lowercase id; mode native takes one, and project rulesync with generated: ignore omits it (per-developer in rulesync.local.jsonc).";

// Mode native commits one harness's own files and runs no rulesync, so it records neither a channel
// nor a choice of the generated files, and holds one harness. In mode rulesync with generated:
// ignore (project scope), harnesses are stored per developer in gitignored rulesync.local.jsonc so
// answers.harnesses may be omitted (defaulting to []).
export const answersSchema = v.pipe(
  v.variant("mode", [
    v.strictObject({
      mode: v.pipe(v.literal("rulesync"), v.description(MODE)),
      channel: v.pipe(
        v.picklist(CHANNELS),
        v.description(
          "Where this directory installs rulesync: repo (its devDependency) or global; mode rulesync only.",
        ),
      ),
      generated: v.pipe(
        v.picklist(GENERATED),
        v.description(
          "Whether git ignores or commits the generated harness files; mode rulesync only.",
        ),
      ),
      harnesses: v.optional(v.pipe(v.array(lowerName), v.description(HARNESSES)), []),
      ...sharedAnswers,
    }),
    v.strictObject({
      mode: v.pipe(v.literal("native"), v.description(MODE)),
      harnesses: v.pipe(
        v.array(lowerName),
        v.minLength(1, "expected at least one harness"),
        v.description(HARNESSES),
      ),
      ...sharedAnswers,
    }),
  ]),
  v.forward(
    v.check(
      (a) => a.mode !== "rulesync" || a.generated === "ignore" || a.harnesses.length >= 1,
      "expected at least one harness",
    ),
    ["harnesses"],
  ),
  v.forward(
    v.check(
      (a) => a.mode !== "native" || a.harnesses.length === 1,
      "mode native takes one harness; use mode rulesync for several",
    ),
    ["harnesses"],
  ),
);

// The template the context was rendered from: its id and its own version, and where it came from with
// the pin that fetches the same content again: an npm package at that version; a git repository at
// a commit; or a local folder at its git tree hash.
const GIT_HASH = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u;
const gitHash = v.pipe(v.string(), v.regex(GIT_HASH, "expected a full git object hash"));
const pinIdentity = {
  id: v.pipe(lowerName, v.description("The template's id, from its manifest.")),
  version: v.pipe(
    exactVersion,
    v.description("The template's version: the npm package's for an npm pin, else its manifest's."),
  ),
};
const SOURCE_DESCRIPTION =
  "Where the template came from: npm, a package at the template's version; git, a repository at a commit; local, a folder at its git tree hash.";
const templatePinSchema = v.variant("source", [
  v.strictObject({
    ...pinIdentity,
    source: v.pipe(v.literal("npm"), v.description(SOURCE_DESCRIPTION)),
    package: v.pipe(
      v.string(),
      v.regex(
        /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u,
        "expected an npm package name",
      ),
      v.description("The npm package the template came from."),
    ),
  }),
  v.strictObject({
    ...pinIdentity,
    source: v.pipe(v.literal("git"), v.description(SOURCE_DESCRIPTION)),
    location: v.pipe(
      v.string(),
      v.regex(
        /^[^\s#]+$/u,
        "expected a git source (gh:<org>/<repo>/<path> or a git URL), its ref apart",
      ),
      v.description("The git source, gh:<org>/<repo>/<path> or a git URL, without its ref."),
    ),
    ref: v.pipe(
      v.string(),
      v.minLength(1, "expected the git ref the source follows"),
      v.description(
        "The branch or tag the source follows, the remote's default branch when it named none.",
      ),
    ),
    commit: v.pipe(gitHash, v.description("The commit the ref named at the render.")),
  }),
  v.strictObject({
    ...pinIdentity,
    source: v.pipe(v.literal("local"), v.description(SOURCE_DESCRIPTION)),
    path: v.pipe(
      v.string(),
      v.regex(/^[^\\]+$/u, "expected the folder's path in forward slashes"),
      v.description("The template folder's path, relative to the target root, in forward slashes."),
    ),
    tree: v.pipe(gitHash, v.description("The folder's git tree hash at the render.")),
  }),
]);

export type Answers = DeepReadonly<v.InferOutput<typeof answersSchema>>;
/** A template's pinned source record (`npm`, `git`, or `local`). */
export type TemplatePin = DeepReadonly<v.InferOutput<typeof templatePinSchema>>;

/** Internal single-template view assembled from an `InstalledTemplate` + directory settings. */
export interface TemplateRecordView {
  readonly ownctx: string;
  readonly template: TemplatePin;
  readonly format: string;
  readonly scope?: TargetScope | undefined;
  readonly importTarget?: string | undefined;
  readonly rulesync?: string | undefined;
  readonly answers: Answers;
  readonly base?: string | undefined;
}

const at = (input: Readonly<Record<string, unknown>>, key: string): v.ObjectPathItem => ({
  type: "object",
  origin: "value",
  input,
  key,
  value: input[key],
});

/** Per-template entry stored under `templates.<id>` in directory records. */
export const installedTemplateRecordSchema = v.pipe(
  v.strictObject({
    template: v.pipe(
      templatePinSchema,
      v.description(
        "The template the context was rendered from, and where it came from with the pin that fetches the same content again.",
      ),
    ),
    format: v.pipe(
      v.string(),
      v.regex(LOWER_NAME, "expected a template format: rulesync, or a harness id"),
      v.description(
        "The format the template is written in, as its manifest declares it: rulesync, or a harness id.",
      ),
    ),
    mode: v.pipe(v.picklist(MODES), v.description(MODE)),
    harnesses: v.optional(v.pipe(v.array(lowerName), v.description(HARNESSES))),
    importTarget: v.optional(
      v.pipe(
        lowerName,
        v.description(
          "The Rulesync import target chosen when converting a native template whose format is not a Rulesync target; absent otherwise.",
        ),
      ),
    ),
    ...sharedAnswers,
    base: v.optional(
      v.pipe(
        v.string(),
        v.regex(/^[0-9a-f]{64}$/u, "expected a SHA-256 in hexadecimal"),
        v.description(
          "The SHA-256 of .ownctx/bases/<id>.json's canonical parsed content (keys sorted, no whitespace), the base the last write stored; a base whose hash differs is not used.",
        ),
      ),
    ),
  }),
  v.forward(
    v.check(
      (entry) => entry.mode !== "native" || (entry.harnesses?.length ?? 0) === 1,
      "mode native takes one harness; use mode rulesync for several",
    ),
    ["harnesses"],
  ),
);

/** Multi-template directory record stored in `.ownctx/record.json` or `.ownctx/record.local.json`. */
export const directoryRecordSchema = v.pipe(
  v.strictObject({
    ownctx: v.pipe(
      exactVersion,
      v.description("The ownctx version that last rendered or updated this record."),
    ),
    scope: v.optional(
      v.pipe(
        v.picklist(TARGET_SCOPES),
        v.description(
          'The scope this context targets: "user" in user scope; omitted (defaulting to "project") in project scope.',
        ),
      ),
    ),
    rulesync: v.optional(
      v.pipe(
        exactVersion,
        v.description(
          "The exact rulesync version the context was last generated with; absent where no template ran rulesync.",
        ),
      ),
    ),
    channel: v.optional(
      v.pipe(
        v.picklist(CHANNELS),
        v.description(
          "Where this directory installs rulesync: repo (its devDependency) or global; present when any template uses mode rulesync.",
        ),
      ),
    ),
    generated: v.optional(
      v.pipe(
        v.picklist(GENERATED),
        v.description(
          "Whether git ignores or commits the generated harness files; present when any template uses mode rulesync.",
        ),
      ),
    ),
    templates: v.pipe(
      v.record(lowerName, installedTemplateRecordSchema),
      v.description("Installed templates keyed by template id."),
    ),
  }),
  v.rawCheck(({ dataset, addIssue }) => {
    if (!dataset.typed) return;
    const record = dataset.value;
    const entries = Object.entries(record.templates);
    const hasRulesync = entries.some(([, entry]) => entry.mode === "rulesync");
    if (hasRulesync) {
      if (record.channel === undefined)
        addIssue({
          message: "expected channel when a template uses mode rulesync",
          path: [at(record, "channel")],
        });
      if (record.generated === undefined)
        addIssue({
          message: "expected generated when a template uses mode rulesync",
          path: [at(record, "generated")],
        });
    } else {
      if (record.channel !== undefined)
        addIssue({
          message: "channel is only valid when a template uses mode rulesync",
          path: [at(record, "channel")],
        });
      if (record.generated !== undefined)
        addIssue({
          message: "generated is only valid when a template uses mode rulesync",
          path: [at(record, "generated")],
        });
    }
    for (const [id, entry] of entries) {
      const entryPath = [at(record, "templates"), at(record.templates, id)] as const;
      if (id !== entry.template.id)
        addIssue({
          message: `expected key "${id}" to match template.id "${entry.template.id}"`,
          path: [...entryPath, at(entry, "template"), at(entry.template, "id")],
        });
      const needsHarnesses =
        record.scope === "user" || (entry.mode === "rulesync" && record.generated === "commit");
      if (needsHarnesses && (entry.harnesses?.length ?? 0) < 1)
        addIssue({
          message: "expected at least one harness",
          path: [...entryPath, at(entry, "harnesses")],
        });
    }
  }),
);

export type InstalledTemplateRecord = DeepReadonly<
  v.InferOutput<typeof installedTemplateRecordSchema>
>;
export type DirectoryRecord = DeepReadonly<v.InferOutput<typeof directoryRecordSchema>>;

/** One installed template loaded from `.ownctx/record.json` or `.ownctx/record.local.json`. */
export interface InstalledTemplate {
  readonly id: string;
  readonly persistence: Persistence;
  readonly record: InstalledTemplateRecord;
}

/** Merged view across committed `.ownctx/record.json` and personal gitignored `.ownctx/record.local.json`. */
export interface AllRecords {
  readonly committed: DirectoryRecord | null;
  readonly local: DirectoryRecord | null;
  /** Effective scope across both records (`"user"` when either records `"user"`, else `"project"`). */
  readonly scope: TargetScope;
  /** Effective directory-level Rulesync channel (committed `record.json` takes precedence). */
  readonly channel: Channel | undefined;
  /** Effective directory-level generated mode (committed `record.json` takes precedence). */
  readonly generated: (typeof GENERATED)[number] | undefined;
  /** Effective directory-level Rulesync version (committed `record.json` takes precedence). */
  readonly rulesync: string | undefined;
  /** Every installed template across both records, sorted by id. */
  readonly templates: readonly InstalledTemplate[];
}

/** The channel `answers` record: mode rulesync's; none in mode native. */
export const recordedChannel = (answers: Answers): Channel | undefined =>
  answers.mode === "rulesync" ? answers.channel : undefined;

/** Whether git ignores the generated harness files: mode rulesync's choice; mode native commits them. */
export const ignoresGenerated = (answers: Answers): boolean =>
  answers.mode === "rulesync" && answers.generated === "ignore";

/**
 * The template's `prefix` variable, which the hooks entry and the setup hint still read; empty when the
 * template declares none.
 */
export const prefixOf = (answers: Answers): string => {
  const prefix = answers.variables["prefix"];
  return typeof prefix === "string" ? prefix : "";
};
