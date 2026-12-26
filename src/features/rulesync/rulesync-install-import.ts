// The import's part of init in mode rulesync: the project's own agent files planned into
// `.rulesync/` before the preview, and the originals a selected tool writes back untracked only
// after the yes.
import { type ImportPlan, importLines } from "../import/import-plan.ts";
import { untrack } from "../import/import-run.ts";
import { planImport } from "../import/import.ts";
import type { ImportInput } from "../import/import-collect.ts";
import type { Output } from "../../core/output.ts";
import type { PlanOptions } from "../plan/plan.ts";
import { chooseRoot, type InstallFlags } from "../install/install-questions.ts";
import { ignoresGenerated } from "../../core/schemas/record-schema.ts";
import type { SourceInstallInput } from "./rulesync-install-source.ts";
import { otherRulesyncBasePaths } from "./rulesync-reconcile-sources.ts";
import type { checkedRender } from "./rulesync-render-validate.ts";

/** The import planned into the tree (null when the project has nothing to import), and its step after the yes. */
export interface OwnImport {
  readonly plan: ImportPlan | null;
  /** Untracks the imported originals a selected tool writes back: after the yes, before any write. */
  readonly untrack: () => Promise<void>;
}

/** Plans the import into `tree` and tells it. */
export async function importOwn(
  tree: PlanOptions["tree"],
  input: Omit<ImportInput, "chooseRoot">,
  flags: InstallFlags,
  out: Output,
): Promise<OwnImport> {
  const plan = await planImport(tree, {
    ...input,
    chooseRoot: chooseRoot(flags),
    force: flags.force === true,
    onWarn: (message) => {
      out.warn([message]);
    },
  });
  if (plan !== null) for (const line of importLines(plan)) out.say(line);
  return {
    plan,
    untrack: () => untrack(input.root, plan?.untrack ?? [], { gitignored: input.gitignored }),
  };
}

/**
 * Plans the import of the project's own agent files; a switch from mode native (`hooks` defined)
 * imports the tool's files through the reconcile instead (`rulesync-reconcile-convert.ts`).
 */
export function importFor(
  init: SourceInstallInput,
  render: Awaited<ReturnType<typeof checkedRender>>,
  hooks: string | null | undefined,
  out: Output,
): Promise<{
  readonly plan: Awaited<ReturnType<typeof importOwn>>["plan"];
  readonly untrack?: () => Promise<void>;
}> {
  if (hooks !== undefined) return Promise.resolve({ plan: null });
  const { found } = init;
  const input = {
    root: init.root,
    known: found.known,
    report: found.report,
    targets: init.targets,
    rulesync: init.rulesync,
    ignoreGenerated: ignoresGenerated(init.answers),
    gitignored: init.persistence === "gitignored",
  };
  // On a re-run or when other `rulesync` templates are already installed, ownctx's own `.rulesync/`
  // sources and their generated copies are not unmanaged project files to import.
  const ownPaths = new Set<string>(
    init.state === null ? [] : render.files.map((file) => file.path),
  );
  if (init.records !== undefined) {
    for (const path of otherRulesyncBasePaths(init.root, init.records, init.templateId)) {
      ownPaths.add(path);
    }
  }
  const ours = ownPaths.size === 0 ? {} : { ours: ownPaths };
  return importOwn(init.tree, { ...input, ...ours }, init.flags, out);
}
