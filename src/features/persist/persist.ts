// `ownctx persist <committed|gitignored> [template...]` capability: promotes personal gitignored
// templates into `.ownctx/record.json` (stripping exclude entries) or demotes committed templates
// into `.ownctx/record.local.json` (fencing paths in `$GIT_COMMON_DIR/info/exclude`).
import pkg from "../../../package.json" with { type: "json" };
import { checkNoConflicts } from "../../core/conflicts.ts";
import { checkNotSplitMode } from "../../core/ignored.ts";
import type { Channel, Generated } from "../../core/modes.ts";
import {
  canAsk,
  checkCanConfirm,
  CliError,
  okDocument,
  type Output,
  previewOnly,
  type WriteFlags,
} from "../../core/output.ts";
import { multiselect } from "../../core/prompts.ts";
import { listInstalled, readAllRecords, writeDirectoryRecord } from "../../core/record.ts";
import { effectiveScope } from "../../core/scope.ts";
import type { TargetScope } from "../../core/schemas/manifest-schema.ts";
import {
  type AllRecords,
  type DirectoryRecord,
  type InstalledTemplate,
  type InstalledTemplateRecord,
  type Persistence,
  RECORD_FILE,
  RECORD_LOCAL_FILE,
} from "../../core/schemas/record-schema.ts";
import { openTree, type Tree } from "../../core/tree.ts";
import { requireGitRepoRoot } from "../init/init-gitignored.ts";
import { applyPlanDetailed } from "../plan/plan.ts";
import { resolveExplicitTemplates } from "../reconcile/reconcile-select.ts";
import { readProjectConfig } from "../rulesync/rulesync-init-targets.ts";
import { type UserSettings, userSettings } from "../templates/templates-config.ts";
import {
  checkPolicyPersistence,
  checkPolicyScope,
  checkSourceAllowed,
  pinToSource,
} from "../templates/templates-policy.ts";
import { buildPersistNextSteps, planPersistExclude } from "./persist-exclude.ts";

/** Flags accepted by `ownctx persist <committed|gitignored> [template...]`. */
export interface PersistFlags extends WriteFlags {
  /** Select all templates currently in the opposite persistence mode. */
  readonly all?: boolean | undefined;
  readonly scope?: TargetScope | undefined;
  readonly user?: boolean | undefined;
}

/** Structured result returned by `persistTemplates`. */
export interface PersistResult {
  readonly target: Persistence;
  readonly applied: boolean;
  readonly moved: readonly string[];
  readonly skipped: readonly string[];
  readonly nextSteps: readonly string[];
}

function resolveExplicitPersist(
  records: AllRecords,
  target: Persistence,
  explicit: readonly string[],
): { readonly selected: readonly InstalledTemplate[]; readonly skipped: readonly string[] } {
  const found = resolveExplicitTemplates(records, explicit);
  return {
    selected: found.filter((entry) => entry.persistence !== target),
    skipped: found.filter((entry) => entry.persistence === target).map((entry) => entry.id),
  };
}

async function resolvePersistTargets(
  records: AllRecords,
  target: Persistence,
  templates: readonly string[] | undefined,
  flags: PersistFlags,
): Promise<{
  readonly selected: readonly InstalledTemplate[];
  readonly skipped: readonly string[];
}> {
  const opposite: Persistence = target === "committed" ? "gitignored" : "committed";
  const candidates = listInstalled(records, opposite);
  const explicit = templates?.filter((id) => id.trim() !== "") ?? [];

  if (flags.all === true && explicit.length > 0) {
    throw new CliError(
      "CONFLICTING_FLAGS",
      "pass either <template...> or --all, not both; nothing was written",
      "usage",
    );
  }
  if (flags.all === true) {
    return { selected: candidates, skipped: listInstalled(records, target).map((e) => e.id) };
  }
  if (explicit.length > 0) return resolveExplicitPersist(records, target, explicit);
  if (candidates.length === 0) {
    return { selected: [], skipped: listInstalled(records, target).map((e) => e.id) };
  }
  if (candidates.length === 1) return { selected: candidates, skipped: [] };
  if (canAsk(flags)) {
    const picked = await multiselect(
      `Templates — which ${opposite} templates to move to ${target}`,
      candidates.map((entry) => ({
        value: entry.id,
        label: entry.id,
        hint: `${entry.record.mode} · ${entry.persistence}`,
      })),
      candidates.map((entry) => entry.id),
      true,
    );
    const pickedSet = new Set(picked);
    return { selected: candidates.filter((entry) => pickedSet.has(entry.id)), skipped: [] };
  }
  const names = candidates.map((entry) => entry.id).join(", ");
  throw new CliError(
    "AMBIGUOUS_TEMPLATE",
    `multiple ${opposite} templates are installed (${names}): pass <template...> or --all; nothing was written`,
    "usage",
  );
}

function resolveDirectoryModeSettings(
  baseRecord: DirectoryRecord | null,
  fallbackRecord: DirectoryRecord | null,
  persistence: Persistence,
): { readonly channel?: Channel | undefined; readonly generated?: Generated | undefined } {
  if (persistence === "gitignored") return { channel: "global", generated: "ignore" };
  return {
    channel: baseRecord?.channel ?? fallbackRecord?.channel,
    generated: baseRecord?.generated ?? fallbackRecord?.generated,
  };
}

function buildDirectoryRecord(options: {
  readonly baseRecord: DirectoryRecord | null;
  readonly fallbackRecord: DirectoryRecord | null;
  readonly templates: Record<string, InstalledTemplateRecord>;
  readonly persistence: Persistence;
}): DirectoryRecord {
  const { baseRecord, fallbackRecord, templates, persistence } = options;
  const hasRulesync = Object.values(templates).some((entry) => entry.mode === "rulesync");
  const { channel, generated } = hasRulesync
    ? resolveDirectoryModeSettings(baseRecord, fallbackRecord, persistence)
    : {};
  const rulesync = baseRecord?.rulesync ?? fallbackRecord?.rulesync;
  const isUser = baseRecord?.scope === "user" || fallbackRecord?.scope === "user";
  return {
    ownctx: pkg.version,
    ...(isUser ? { scope: "user" as const } : {}),
    ...(rulesync === undefined ? {} : { rulesync }),
    ...(channel === undefined ? {} : { channel }),
    ...(generated === undefined ? {} : { generated }),
    templates,
  };
}

function validateDemoteRulesync(records: AllRecords, selected: readonly InstalledTemplate[]): void {
  const demotingRulesync = selected.filter((entry) => entry.record.mode === "rulesync");
  if (demotingRulesync.length === 0) return;
  const selectedIds = new Set(selected.map((entry) => entry.id));
  const remainingCommittedRulesync = Object.entries(records.committed?.templates ?? []).filter(
    ([id, entry]) => !selectedIds.has(id) && entry.mode === "rulesync",
  );
  if (remainingCommittedRulesync.length > 0) {
    throw new CliError(
      "PARTIAL_RULESYNC_DEMOTE",
      `cannot demote rulesync template(s) (${demotingRulesync.map((e) => e.id).join(", ")}) to gitignored while committed rulesync template(s) remain (${remainingCommittedRulesync.map(([id]) => id).join(", ")}): demote all committed rulesync templates together (e.g. --all) or switch them to mode native first; nothing was written`,
    );
  }
  if (records.committed?.generated === "commit") {
    throw new CliError(
      "GITIGNORED_GENERATED_COMMIT",
      `cannot demote rulesync template(s) (${demotingRulesync.map((e) => e.id).join(", ")}) with generated: "commit" to gitignored: switch to --generated ignore or mode native first; nothing was written`,
    );
  }
}

function moveTemplateEntries(options: {
  readonly records: AllRecords;
  readonly selected: readonly InstalledTemplate[];
  readonly target: Persistence;
  readonly tree: Pick<Tree, "read">;
}): {
  readonly committedTemplates: Record<string, InstalledTemplateRecord>;
  readonly localTemplates: Record<string, InstalledTemplateRecord>;
} {
  const { records, selected, target, tree } = options;
  const committedTemplates: Record<string, InstalledTemplateRecord> = {
    ...records.committed?.templates,
  };
  const localTemplates: Record<string, InstalledTemplateRecord> = { ...records.local?.templates };

  if (target === "gitignored") {
    for (const entry of selected) {
      delete committedTemplates[entry.id];
      localTemplates[entry.id] = entry.record;
    }
    return { committedTemplates, localTemplates };
  }

  const { localTargets, own } = readProjectConfig(tree);
  const effectiveCommittedGenerated = records.committed?.generated ?? records.local?.generated;
  for (const entry of selected) {
    let movedEntry = entry.record;
    if (
      movedEntry.mode === "rulesync" &&
      effectiveCommittedGenerated === "commit" &&
      (movedEntry.harnesses === undefined || movedEntry.harnesses.length === 0)
    ) {
      const fallbackHarnesses = localTargets.length > 0 ? localTargets : own;
      if (fallbackHarnesses.length === 0) {
        throw new CliError(
          "MISSING_HARNESSES",
          `cannot promote rulesync template "${entry.id}" into a generated: "commit" record without target harnesses; nothing was written`,
        );
      }
      movedEntry = { ...movedEntry, harnesses: fallbackHarnesses };
    }
    delete localTemplates[entry.id];
    committedTemplates[entry.id] = movedEntry;
  }
  return { committedTemplates, localTemplates };
}

async function validatePersistContext(options: {
  readonly root: string;
  readonly target: Persistence;
  readonly flags: PersistFlags;
  readonly out: Output;
  readonly settings: UserSettings | undefined;
}): Promise<{
  readonly records: AllRecords;
  readonly policy: NonNullable<UserSettings["policy"]>;
}> {
  const { root, target, flags, out, settings } = options;
  const records = readAllRecords(root, pkg.version, {
    onWarn: (message) => {
      out.warn([message]);
    },
  });
  const policy = (settings ?? userSettings()).policy ?? {};
  const scope = effectiveScope({ scope: flags.scope, user: flags.user }, records);
  if (flags.scope === "user" || flags.user === true || scope === "user") {
    throw new CliError(
      "USER_SCOPE_PERSIST",
      "ownctx persist applies only to project-scope repositories (user-scope templates have no Git persistence mode); nothing was written",
      "usage",
    );
  }
  checkPolicyScope(scope, policy);
  checkPolicyPersistence(target, policy);
  if (records.templates.length === 0) {
    throw new CliError(
      "NO_RECORD",
      `no ${RECORD_FILE} or ${RECORD_LOCAL_FILE} here: run ownctx install first; nothing was written`,
    );
  }
  checkNoConflicts(root, {
    force: flags.force === true,
    onWarn: (message) => {
      out.warn([message]);
    },
  });
  if (target === "gitignored") await requireGitRepoRoot(root);
  else await checkNotSplitMode(root);
  return { records, policy };
}

function reportNothingToPersist(
  target: Persistence,
  skipped: readonly string[],
  flags: PersistFlags,
  out: Output,
): PersistResult {
  const message =
    skipped.length === 0
      ? `Nothing to change: no templates to move to ${target}.`
      : `Nothing to change: ${skipped.join(", ")} already ${target}.`;
  out.say(message);
  out.print(
    okDocument(out, {
      applied: false,
      changes: [],
      ...(flags.diff === true ? { diffs: [] } : {}),
      report: { target, moved: [], skipped, nextSteps: [] },
    }),
  );
  return { target, applied: false, moved: [], skipped, nextSteps: [] };
}

/**
 * Promotes gitignored template(s) to committed `.ownctx/record.json` or demotes committed
 * template(s) to personal gitignored `.ownctx/record.local.json`, updating `$GIT_COMMON_DIR/info/exclude`
 * and printing explicit `git add` / `git rm --cached` next-step commands without mutating Git.
 */
export async function persistTemplates(options: {
  readonly root: string;
  readonly target: Persistence;
  readonly templates?: readonly string[] | undefined;
  readonly flags: PersistFlags;
  readonly out: Output;
  readonly settings?: UserSettings | undefined;
}): Promise<PersistResult> {
  const { root, target, templates, flags, out, settings } = options;
  const { records, policy } = await validatePersistContext({ root, target, flags, out, settings });

  const { selected, skipped } = await resolvePersistTargets(records, target, templates, flags);
  if (selected.length === 0) return reportNothingToPersist(target, skipped, flags, out);

  for (const entry of selected) {
    checkSourceAllowed(pinToSource(entry.record.template, root), policy, root);
  }
  checkCanConfirm(flags);

  const tree = await openTree(root);
  if (target === "gitignored") validateDemoteRulesync(records, selected);
  const { committedTemplates, localTemplates } = moveTemplateEntries({
    records,
    selected,
    target,
    tree,
  });
  for (const [persistence, templatesMap, baseRecord, fallbackRecord] of [
    ["committed", committedTemplates, records.committed, records.local],
    ["gitignored", localTemplates, records.local, records.committed],
  ] as const) {
    writeDirectoryRecord(
      tree,
      buildDirectoryRecord({ baseRecord, fallbackRecord, templates: templatesMap, persistence }),
      persistence,
    );
  }

  const { selectedOwned, externalEdits } = await planPersistExclude({
    root,
    target,
    selected,
    localTemplates,
    tree,
    out,
  });
  const nextSteps = await buildPersistNextSteps({
    root,
    target,
    selected,
    selectedOwned,
    committedTemplates,
  });
  const moved = selected.map((entry) => entry.id);
  const planResult = await applyPlanDetailed(out, {
    root,
    tree,
    flags,
    externalEdits,
    report: { target, moved, skipped, nextSteps },
  });

  if (planResult.applied && !previewOnly(flags)) {
    out.say(
      [
        "",
        "Next (run manually — ownctx never executes destructive Git commands):",
        ...nextSteps.map((step) => `  ${step}`),
      ].join("\n"),
    );
  }
  return { target, applied: planResult.applied, moved, skipped, nextSteps };
}
