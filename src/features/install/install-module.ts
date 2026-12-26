// `ownctx module add`, `remove`, and `list` use cases: resolves target template across
// multi-template records, lists available/active modules read-only, and delegates `add`/`remove`
// to `runInstallTemplate` targeting that template.
import { checkNoConflicts } from "../../core/conflicts.ts";
import { canAsk, CliError, type Output, type WriteFlags } from "../../core/output.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import {
  type AllRecords,
  type InstalledTemplate,
  RECORD_FILE,
} from "../../core/schemas/record-schema.ts";
import { checkModules, ownVariables } from "../template-render/template-render-variables.ts";
import type { InstallTemplateChoice } from "../templates/templates-choice.ts";
import { checkSourceAllowed, pinToSource } from "../templates/templates-policy.ts";
import { resolveTemplate } from "../templates/templates-resolve.ts";
import { runInstallTemplate } from "./install-template.ts";
import { answersFor } from "./install-questions.ts";
import { checkRemoved } from "./install-module-remove-check.ts";
import type { InstallChange } from "./install-run.ts";
import {
  loadInstalledRecords,
  pickInstalledTemplate,
  requireInstalledTemplate,
} from "./install-select.ts";
import { askVariables } from "./install-variables.ts";

interface ModuleChange {
  readonly module: string;
  readonly on: boolean;
}

/** Flags accepted by `ownctx module add|remove|list`. */
export interface ModuleFlags extends WriteFlags {
  /** Target template ID when 2+ templates are installed. */
  readonly template?: string | undefined;
  /** `--var <name>=<value>`, template variables for module additions. */
  readonly var?: Readonly<Record<string, string>> | undefined;
  /** `--rulesync-version <spec>`, Rulesync version or range to install when none is installed. */
  readonly rulesyncVersion?: string | undefined;
  /** Target scope (`"project"` or `"user"`). */
  readonly scope?: TargetScope | undefined;
  /** Target user scope. */
  readonly user?: boolean | undefined;
}

/** Options for `changeModule`. */
export interface ChangeModuleOptions {
  readonly root: string;
  readonly change: ModuleChange;
  readonly flags: ModuleFlags;
  readonly out: Output;
  readonly settings: InstallTemplateChoice["settings"];
}

/** Outcome of `changeModule`: whether files were written, the target template ID, and written setup prompts. */
export interface ModuleChanged {
  readonly applied: boolean;
  readonly templateId?: string | undefined;
  readonly setupFiles: readonly string[];
}

interface ListedModule {
  readonly name: string;
  readonly active: boolean;
  readonly description: string;
}

/** Per-template module listing returned by `listModules`. */
export interface TemplateModules {
  readonly id: string;
  readonly persistence: InstalledTemplate["persistence"];
  readonly modules: readonly ListedModule[];
}

// Answers for `module add`: asks on a terminal for each variable of `module` not already recorded.
const askingFor =
  (module: string): NonNullable<InstallChange["answersOf"]> =>
  async (flags, context) => {
    const answers = await answersFor(flags, context);
    if (!canAsk(flags)) return answers;
    const recorded = context.recorded?.variables ?? {};
    const own = ownVariables(context.manifest, answers.modules).filter(
      ([name, variable]) => variable.module === module && !Object.hasOwn(recorded, name),
    );
    const asked = await askVariables(own, answers.variables, {});
    if (Object.keys(asked).length === 0) return answers;
    return answersFor({ ...flags, var: { ...flags.var, ...asked } }, context);
  };

async function resolveModuleTemplate(options: {
  readonly root: string;
  readonly records: AllRecords;
  readonly module: string;
  readonly flags: ModuleFlags;
  readonly out: Pick<Output, "say" | "note" | "warn" | "spin">;
}): Promise<InstalledTemplate> {
  const { root, records, module, flags, out } = options;
  if (flags.template !== undefined) return requireInstalledTemplate(records, flags.template);
  if (records.templates.length === 1 && records.templates[0] !== undefined) {
    return records.templates[0];
  }
  // 2+ templates installed: inspect manifests to auto-resolve when `<module>` is unique.
  const matching: InstalledTemplate[] = [];
  const available: string[] = [];
  for (const entry of records.templates) {
    // oxlint-disable-next-line no-await-in-loop -- sequential manifest lookup for deterministic error lists.
    await using resolved = await resolveTemplate(root, { pinned: entry.record.template }, out);
    const names = Object.keys(resolved.manifest.modules);
    if (names.includes(module)) matching.push(entry);
    if (names.length > 0) available.push(`${entry.id} (${names.join(", ")})`);
  }
  if (matching.length === 0) {
    const known =
      available.length === 0
        ? "none of the installed templates declare optional modules"
        : `available modules: ${available.join("; ")}`;
    throw new CliError(
      "UNKNOWN_MODULE",
      `unknown module "${module}" (${known}); nothing was written`,
      "usage",
    );
  }
  const owners = matching.map((entry) => entry.id).join(", ");
  return pickInstalledTemplate({
    records,
    candidates: matching,
    flags,
    prompt: `Template — module "${module}" exists in multiple installed templates; pick one`,
    ambiguousMessage: `module "${module}" is declared by multiple installed templates (${owners}): pass --template <id>; nothing was written`,
  });
}

/** Lists available and active modules per installed template without modifying disk. */
export async function listModules(
  root: string,
  flags: Pick<ModuleFlags, "template">,
  out: Pick<Output, "say" | "note" | "warn" | "spin">,
): Promise<readonly TemplateModules[]> {
  const { records } = loadInstalledRecords({
    root,
    out,
    emptyMessage: `no ${RECORD_FILE} here: run ownctx install first`,
  });
  const selected =
    flags.template !== undefined
      ? [requireInstalledTemplate(records, flags.template)]
      : records.templates;
  const result: TemplateModules[] = [];
  for (const entry of selected) {
    // oxlint-disable-next-line no-await-in-loop -- sequential manifest resolution keeps template order deterministic.
    await using resolved = await resolveTemplate(root, { pinned: entry.record.template }, out);
    const activeSet = new Set(entry.record.modules);
    const modules: ListedModule[] = Object.entries(resolved.manifest.modules).map(
      ([name, info]) => ({
        name,
        active: activeSet.has(name),
        description: info.description ?? "",
      }),
    );
    result.push({ id: entry.id, persistence: entry.persistence, modules });
  }
  return result;
}

/**
 * Turns `change.module` on or off on the resolved installed template in `root` through
 * `runInstallTemplate`; returns whether it wrote and any written setup prompt paths, or null for a
 * remove of a declared module that is not currently enabled.
 */
export async function changeModule(options: ChangeModuleOptions): Promise<ModuleChanged | null> {
  const { root, change, flags, out, settings } = options;
  const { module, on } = change;
  const command = on ? "add" : "remove";
  const policy = settings.policy ?? {};
  const { records } = loadInstalledRecords({
    root,
    out,
    scopeFlags: { scope: flags.scope, user: flags.user },
    policy,
    emptyMessage: `no ${RECORD_FILE} here: run ownctx install first, then ${command} a module; nothing was written`,
  });
  const target = await resolveModuleTemplate({ root, records, module, flags, out });
  checkSourceAllowed(pinToSource(target.record.template, root), policy, root);
  const currentModules = target.record.modules;
  const others = currentModules.filter((name) => name !== module);
  if (!on && others.length === currentModules.length) {
    await using template = await resolveTemplate(root, { pinned: target.record.template }, out);
    checkModules(template.manifest, [module]);
    return null;
  }
  // Before any process: a staged conflict refuses ahead of every other check unless --force.
  checkNoConflicts(root, {
    force: flags.force === true,
    onWarn: (message) => {
      out.warn([message]);
    },
  });
  const modules = on ? [...others, module] : others;
  const init: InstallChange = on
    ? { targetTemplate: target, answersOf: askingFor(module) }
    : {
        targetTemplate: target,
        checkPlan: checkRemoved(root, module, flags.force === true, (message) => {
          out.warn([message]);
        }),
      };
  const done = await runInstallTemplate({
    root,
    flags: { ...flags, template: undefined, modules },
    out,
    settings,
    change: init,
  });
  return done === null
    ? { applied: false, templateId: target.id, setupFiles: [] }
    : { applied: true, templateId: target.id, setupFiles: done.setupFiles };
}
