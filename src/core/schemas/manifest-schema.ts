// Template `manifest.json` schema: metadata, format, version ranges, modules, variables, and file
// entries (`schemas/manifest.json` is generated from this definition).
import { valid, validRange } from "semver";
import * as v from "valibot";
import { fileEntry, isInside } from "./file-entry-schema.ts";
import { formatField } from "./format-schema.ts";
import { exactVersion, lowerName, variableName } from "./record-schema.ts";
import type { DeepReadonly } from "./validate.ts";
import { variable } from "./variable-schema.ts";

/** The manifest's name in a template's folder. */
export const MANIFEST = "manifest.json";

/** The target scopes a template may declare in `manifest.json` and catalog entries. */
export const TEMPLATE_SCOPES = ["project", "user", "both"] as const;
export type TemplateScope = (typeof TEMPLATE_SCOPES)[number];

/** The concrete target scopes a render or filter targets. */
export const TARGET_SCOPES = ["project", "user"] as const;
export type TargetScope = (typeof TARGET_SCOPES)[number];

/** Whether a template declaring `declared` matches the concrete `target` scope. */
export const matchesScope = (declared: TemplateScope, target: TargetScope): boolean =>
  declared === "both" || declared === target;

const ownctxRange = v.pipe(
  v.string(),
  v.check(
    (range) => range.trim().length > 0 && validRange(range) !== null,
    "expected a semver range",
  ),
  v.description(
    "Optional semver range of ownctx versions this template renders with; skipped when omitted.",
  ),
);

const rulesyncRange = v.optional(
  v.pipe(
    v.string(),
    v.check(
      (range) => range.trim().length > 0 && validRange(range) !== null,
      "expected a semver range",
    ),
    v.description(
      "Optional semver range of Rulesync versions tested with this template; warns without blocking when an installed copy falls outside it, and selects the install spec when no Rulesync copy is installed.",
    ),
  ),
);

/**
 * The keys of a manifest this version reads before any other, so that a template written for a newer
 * ownctx, which may hold keys this one does not know, is refused on its range.
 */
export const manifestRangeSchema = v.looseObject({ id: v.string(), ownctx: ownctxRange });

const idField = v.pipe(
  lowerName,
  v.description(
    "The template's id, which .ownctx/record.json records and errors name the template by.",
  ),
);

const versionField = v.pipe(
  exactVersion,
  v.check((version) => valid(version) === version, "expected a semver version such as 1.2.3"),
  v.description(
    "The template's own version, bumped when its files change; .ownctx/record.json records it.",
  ),
);

const setupPath = (description: string) =>
  v.optional(
    v.pipe(
      v.string(),
      v.check(
        (path) => !path.endsWith("/") && isInside(path),
        'expected a relative file path inside the template folder, "/"-separated, with no "..", ".", or empty segment',
      ),
      v.description(description),
    ),
  );

const modulesField = v.optional(
  v.pipe(
    v.record(
      lowerName,
      v.strictObject({
        description: v.optional(
          v.pipe(v.string(), v.description("What the module adds, as install offers it.")),
        ),
        setup: setupPath(
          "Optional relative path to a Liquid-rendered setup prompt inside the template folder; written to .ownctx/setup/<id>/<name>.md when the module is first enabled on install or module add.",
        ),
      }),
    ),
    v.description(
      "The modules a project may install, in the order install offers them; a file entry's module names one.",
    ),
  ),
  {},
);

const variablesField = v.optional(
  v.pipe(
    v.record(variableName, variable),
    v.description(
      "The variables the template's files read, by name, beside the values ownctx provides under ownctx (defaults to {}); the template check refuses a file that reads one not declared here.",
    ),
  ),
  {},
);

const filesField = v.optional(
  v.pipe(
    v.array(fileEntry),
    v.description(
      'Which files under files/ render, where, and for which answers (defaults to [{ source: "" }], rendering every file 1:1): each file takes the first entry that holds it; a file no entry holds, and an entry that holds no file, are refused.',
    ),
  ),
  [{ source: "" }],
);

const scopeField = v.optional(
  v.pipe(
    v.picklist(TEMPLATE_SCOPES),
    v.description(
      'Where the template is meant to install: "project" (default, a repository or project folder), "user" (user-level agent configuration via --scope user / -u), or "both" (supports both project and user scopes).',
    ),
  ),
  "project",
);

const setupField = setupPath(
  "Optional relative path to a Liquid-rendered setup prompt inside the template folder; written to .ownctx/setup/<id>/setup.md on first install only.",
);

const strictManifest = v.strictObject({
  $schema: v.optional(v.pipe(v.string(), v.description("The JSON Schema of this file."))),
  id: idField,
  version: versionField,
  format: formatField,
  scope: scopeField,
  ownctx: v.optional(ownctxRange),
  rulesync: rulesyncRange,
  setup: setupField,
  modules: modulesField,
  variables: variablesField,
  files: filesField,
});

const at = (input: Readonly<Record<string, unknown>>, key: string): v.ObjectPathItem => ({
  type: "object",
  origin: "value",
  input,
  key,
  value: input[key],
});

// The one name a template may not declare: the object of the values ownctx provides.
const RESERVED: Readonly<Record<string, string>> = {
  ownctx: "ownctx provides its values under it",
};

/** The schema of a template's `manifest.json`. */
export const manifestSchema = v.pipe(
  strictManifest,
  v.rawCheck(({ dataset, addIssue }) => {
    if (!dataset.typed) return;
    const { modules, variables, files } = dataset.value;
    for (const [name, reason] of Object.entries(RESERVED))
      if (Object.hasOwn(variables, name))
        addIssue({
          message: `expected no variable named ${name}: ${reason}`,
          path: [at(dataset.value, "variables"), at(variables, name)],
        });
    const declared = Object.keys(modules);
    for (const [name, entry] of Object.entries(variables))
      if (entry.module !== undefined && !declared.includes(entry.module))
        addIssue({
          message: `expected a module the manifest declares (${declared.join(", ") || "none"})`,
          path: [at(dataset.value, "variables"), at(variables, name), at(entry, "module")],
        });
    for (const [i, entry] of files.entries())
      if (entry.module !== undefined && !declared.includes(entry.module))
        addIssue({
          message: `expected a module the manifest declares (${declared.join(", ") || "none"})`,
          path: [
            at(dataset.value, "files"),
            { type: "array", origin: "value", input: files, key: i, value: entry },
            at(entry, "module"),
          ],
        });
  }),
);

export type Manifest = DeepReadonly<v.InferOutput<typeof manifestSchema>>;
export type Variable = Manifest["variables"][string];
export type FileEntry = Manifest["files"][number];
