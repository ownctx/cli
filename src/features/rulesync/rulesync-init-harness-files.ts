// Generates and reconciles a single harness's files on first native-mode install: entry-merges
// shared JSON/JSONC files, stages pre-existing collisions as conflicts, and returns `next` as base.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CliError, type Output } from "../../core/output.ts";
import type { TemplatePin } from "../../core/schemas/record-schema.ts";
import { CONFIG_FILE } from "../../engines/rulesync/rulesync-config.ts";
import { resolveHooksFile, nativeLayout } from "../../engines/rulesync/rulesync-layout.ts";
import type { Rulesync } from "../../engines/rulesync/rulesync-run.ts";
import { isShared, mergeShared } from "../../engines/rulesync/rulesync-shared.ts";
import type { InitFlags } from "../init/init-questions.ts";
import type { InitRun } from "../init/init-types.ts";
import { type Plan, reconcile } from "../reconcile/reconcile-plan.ts";
import { harnessGeneration, sayKinds } from "./rulesync-init-native.ts";
import { featureByPath } from "./rulesync-reconcile-copies.ts";

export interface HarnessInit extends Pick<
  InitRun,
  | "root"
  | "tree"
  | "state"
  | "templateId"
  | "persistence"
  | "records"
  | "installed"
  | "otherBases"
  | "externalEdits"
  | "batch"
  | "answers"
  | "rulesync"
  | "templateDir"
  | "importTarget"
  | "scope"
> {
  readonly version: string;
  /** init's flags, mode's `--prune` among them. */
  readonly flags: InitFlags;
  readonly detected: readonly string[];
  /** The pin the state records of the template. */
  readonly template: TemplatePin;
}

/**
 * Refuses a host with unmanaged `.rulesync/` or `rulesync.jsonc` unless `--force` is passed or an
 * installed `rulesync` template already manages them (mixed `rulesync` + `native` composition).
 */
export function checkOwnRulesync(
  root: string,
  force: boolean,
  out: Output,
  hasInstalledRulesync = false,
): void {
  if (hasInstalledRulesync) return;
  const own = [".rulesync", CONFIG_FILE].filter((path) => existsSync(join(root, path)));
  if (own.length === 0) return;
  if (force) {
    out.warn([
      `Warning: mode native keeps no rulesync source, and this project has its own ${own.join(" and ")}; continuing because --force was passed.`,
    ]);
    return;
  }
  throw new CliError(
    "OWN_RULESYNC",
    `mode native keeps no rulesync source, and this project has its own ${own.join(" and ")}: use mode rulesync, move ${own.length > 1 ? "them" : "it"} aside, or pass --force; nothing was written`,
  );
}

/**
 * Generates the tool's files from the template, reconciles them into `tree` against an empty base
 * (entry-merging shared JSON/JSONC files and staging any pre-existing file collisions as conflicts
 * with `PROCEDURE.md`), and returns the reconcile plan, the template's generated files as `next`,
 * and the tool's hooks file path.
 */
export async function writeHarness(
  init: HarnessInit,
  rulesync: Rulesync,
  out: Output,
): Promise<{
  readonly plan: Plan;
  readonly next: ReadonlyMap<string, string>;
  readonly hooks: string | null;
}> {
  const { root, version, tree, answers, templateDir, importTarget, scope } = init;
  const [tool = ""] = answers.harnesses;
  const layout = await nativeLayout(tool, rulesync);
  const sharedOptions = {
    templateDir,
    ...(importTarget === undefined ? {} : { importTarget }),
    ...(scope === undefined ? {} : { scope }),
  };
  const {
    files: generated,
    warnings,
    written,
  } = await harnessGeneration(answers, rulesync, layout, sharedOptions);
  sayKinds(out, warnings);
  const features = featureByPath(written);
  const plan = await reconcile(
    {
      root,
      base: new Map(),
      next: generated,
      versions: { from: version, to: version },
      entries: (path) => {
        const feature = features.get(path);
        if (!isShared(path, feature)) return null;
        return (now, base, next) => mergeShared({ path, now, base, next, feature });
      },
    },
    tree,
  );
  const hooks = await resolveHooksFile({ written }, tool, rulesync);
  return { plan, next: generated, hooks };
}
