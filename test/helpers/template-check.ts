// A template's check, render-check.ts, run on a scratch manifest and files (render-check.test.ts).
import { manifestSchema } from "../../src/core/schemas/manifest-schema.ts";
import { parseData } from "../../src/core/schemas/schema-validate.ts";
import { checkTemplate } from "../../src/features/template-render/template-render-check.ts";

const manifestOf = (over: Readonly<Record<string, unknown>> = {}) =>
  parseData(
    manifestSchema,
    {
      id: "fixture",
      version: "1.0.0",
      format: "rulesync",
      ownctx: ">=0.0.0",
      variables: { prefix: { type: "string" } },
      files: [{ source: "" }],
      ...over,
    },
    "manifest.json",
  );

export interface CheckOptions {
  readonly over?: Readonly<Record<string, unknown>>;
  readonly parts?: Readonly<Record<string, string>>;
  readonly entries?: Readonly<Record<string, number>>;
  readonly setup?: string | undefined;
  readonly moduleSetups?: Readonly<Record<string, string | undefined>>;
}

/**
 * The check of `files`, each by its id under `files/` and held by the manifest's entry `entries[id]`,
 * the last one by default, beside `parts`.
 */
export const checkTemplateFixture =
  (files: Readonly<Record<string, string>>, options: CheckOptions = {}) =>
  () => {
    const { over = {}, parts = {}, entries = {}, setup, moduleSetups } = options;
    const manifest = manifestOf(over);
    checkTemplate({
      manifest,
      files: Object.entries(files).map(([id, text]) => {
        const entry = manifest.files.at(entries[id] ?? -1);
        if (entry === undefined) throw new Error(`no entry for ${id}`);
        return { id, path: entry.path ?? id, entry, text };
      }),
      parts,
      ...(setup === undefined ? {} : { setup }),
      ...(moduleSetups === undefined ? {} : { moduleSetups }),
    });
  };
