// Mode native generation: renders template sources into a temporary folder using runtime layout
// paths (`nativeLayout`) and runs rulesync there so it never rewrites project files directly.
import { FEATURES } from "../../engines/rulesync/rulesync-config.ts";
import { shippedFeatures } from "../../engines/rulesync/rulesync-kinds.ts";
import { type Generation, generation } from "../../engines/rulesync/rulesync-native.ts";
import { hooksFile, hooksOf, nativeLayout } from "../../engines/rulesync/rulesync-layout.ts";
import { probeTargetPaths } from "../../engines/rulesync/rulesync-paths.ts";
import type { Layout } from "../../engines/engine.ts";
import { templateSources } from "./rulesync-render-sources.ts";
import type { Rulesync } from "../../engines/rulesync/rulesync-run.ts";
import type { TargetScope } from "../../core/schemas/manifest-schema.ts";
import type { Answers } from "../../core/schemas/record-schema.ts";

/**
 * rulesync's record of the hooks it generated, beside the tool's hooks file `hooks`: a generate with
 * preserveUnownedHooks on retracts every hook it lists that the sources no longer define.
 */
export const hooksLock = (hooks: string | null): string | null => {
  if (hooks === null) return null;
  const slash = hooks.lastIndexOf("/");
  return `${slash < 0 ? "" : hooks.slice(0, slash + 1)}.rulesync-hooks-lock.json`;
};

/** Template folder, conversion import target, and scope for mode native rendering. */
export interface HarnessOptions {
  readonly templateDir: string;
  readonly importTarget?: string | undefined;
  readonly scope?: TargetScope | undefined;
}

/** The rulesync features to generate in mode native from the source files at `paths`. */
export const harnessFeatures = (paths: readonly string[]): string[] => [
  ...new Set([...FEATURES, "hooks", ...shippedFeatures(paths)]),
];

// Kinds shipped by the template that rulesync writes nothing for `tool` in project scope.
async function unsupportedWarnings(
  paths: readonly string[],
  tool: string,
  rulesync: Rulesync,
): Promise<string[]> {
  const info = (await probeTargetPaths([tool], rulesync)).get(tool);
  if (info === null || info === undefined) return [];
  const skipped = shippedFeatures(paths).filter((feature) => !info.writes.includes(feature));
  return skipped.length === 0
    ? []
    : [
        `${tool}: the template's ${skipped.join(", ")} are not written: rulesync writes none for ${tool} in project scope`,
      ];
}

/**
 * The harness's files for `answers`, and what the preview warns of: each kind the template ships
 * that rulesync writes nothing for `tool` in project scope.
 */
export async function harnessGeneration(
  answers: Answers,
  rulesync: Rulesync,
  layout: Layout,
  options: HarnessOptions,
): Promise<Generation & { readonly warnings: readonly string[] }> {
  const { templateDir, importTarget, scope } = options;
  // A template in a harness's own format reaches another harness through rulesync's import.
  const rendered = await templateSources(answers, rulesync, {
    layout,
    templateDir,
    importTarget,
    scope,
  });
  const sources: Record<string, string> = Object.fromEntries(
    rendered.map((file) => [file.path, file.content]),
  );
  const targets = answers.harnesses;
  const [tool = ""] = targets;
  const paths = rendered.map((file) => file.path);
  const generated = await generation(sources, targets, rulesync, harnessFeatures(paths));
  return { ...generated, warnings: await unsupportedWarnings(paths, tool, rulesync) };
}

/** Mode native's one rulesync target, the one harness's canonical id. */
export const harnessTarget = (answers: Answers): string => answers.harnesses[0] ?? "";

/** Mode native's layout for its one harness (`nativeLayout`), derived at runtime from `rulesync`. */
export const harnessLayout = (answers: Answers, rulesync: Rulesync): Promise<Layout> =>
  nativeLayout(harnessTarget(answers), rulesync);

/** Mode native's hooks file, its one harness's (`hooksFile`). */
export const harnessHooks = (answers: Answers, rulesync: Rulesync): Promise<string | null> =>
  hooksFile(harnessTarget(answers), rulesync);

/** Generates mode native's next files, warnings, and hooks path through rulesync (`reconcile-next.ts`). */
export async function generateNativeNext(
  answers: Answers,
  rulesync: Rulesync,
  options: HarnessOptions,
): Promise<{
  readonly files: readonly { readonly path: string; readonly content: string }[];
  readonly warnings: readonly string[];
  readonly hooks: string | null;
}> {
  const target = harnessTarget(answers);
  const layout = await nativeLayout(target, rulesync);
  const generated = await harnessGeneration(answers, rulesync, layout, options);
  const list = [...generated.files].map(([path, content]) => ({ path, content }));
  return {
    files: list,
    warnings: generated.warnings,
    hooks: await hooksOf(generated, target, rulesync),
  };
}

const KINDS = "Kinds of the template the harness does not get (nothing is written for them):";

/**
 * Tells the preview of each kind the harness does not get, `harnessGeneration`'s warnings, as a part of it:
 * the title, then each warning indented under it.
 */
export function sayKinds(
  out: { readonly say: (text: string) => void },
  warnings: readonly string[],
): void {
  if (warnings.length > 0)
    out.say(["", `  ${KINDS}`, ...warnings.map((warning) => `    ${warning}`)].join("\n"));
}
