// Mode rulesync's render checked by the project's rulesync before anything is written, a harness
// template's imported into sources first (rulesync-render-sources.ts): a dry-run
// generate in a temporary folder with the shipped features on (rulesync-validate.ts `checkGenerate`).
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import type { Answers } from "../../core/schemas/record-schema.ts";
import { FEATURES } from "../../engines/rulesync/rulesync-config.ts";
import { shippedFeatures } from "../../engines/rulesync/rulesync-kinds.ts";
import type { Rulesync } from "../../engines/rulesync/rulesync-run.ts";
import { checkGenerate } from "../../engines/rulesync/rulesync-validate.ts";
import type { RenderedFile } from "../template-render/template-render.ts";
import { fileLabel } from "../template-render/template-render-files.ts";
import { templateSources } from "./rulesync-render-sources.ts";

/**
 * Mode rulesync's render, and the rulesync features its files ship.
 */
export interface CheckedRender {
  readonly files: readonly RenderedFile[];
  readonly features: readonly string[];
}

/**
 * The template's sources for `answers` in mode rulesync, once rulesync generates them for `targets`;
 * refused, naming the template file and rulesync's message, where rulesync refuses one.
 */
export async function checkedRender(
  answers: Answers,
  targets: readonly string[],
  rulesync: Rulesync,
  options: {
    readonly templateDir: string;
    readonly importTarget?: string | undefined;
    readonly scope?: TargetScope | undefined;
  },
): Promise<CheckedRender> {
  // A harness template's sources are rulesync's import of its render.
  const files = await templateSources(answers, rulesync, options);
  const checked = { files, features: shippedFeatures(files.map((file) => file.path)) };
  const sources = checked.files.map((file) => ({
    path: file.path,
    content: file.content,
    label: fileLabel(file.id),
  }));
  const features = [...new Set([...FEATURES, ...checked.features])];
  await checkGenerate(sources, targets, features, rulesync);
  return checked;
}
