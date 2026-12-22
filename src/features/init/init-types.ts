// Shared pure types for init's reconcile run and plan, kept in a leaf module so `init-reconcile.ts`
// and `features/rulesync/` modules can share them without circular imports.
import type { ExternalFileEdit } from "../../core/ignore-block.ts";
import type { Mode } from "../../core/modes.ts";
import type { WriteFlags } from "../../core/output.ts";
import type { TargetScope } from "../../core/schemas/manifest-schema.ts";
import type {
  AllRecords,
  Answers,
  InstalledTemplate,
  Persistence,
  ProjectRecord,
} from "../../core/schemas/record-schema.ts";
import type { Tree } from "../../core/tree.ts";
import type { BatchPlanOptions } from "../plan/plan.ts";
import type { Plan } from "../reconcile/reconcile-plan.ts";
import type { Renders } from "../reconcile/reconcile-renders.ts";
import type { Rulesync } from "../rulesync/rulesync-install.ts";

interface Switching {
  readonly from: Mode;
}

export interface InitRun {
  readonly root: string;
  readonly tree: Tree;
  readonly flags: WriteFlags;
  readonly answers: Answers;
  /** The installed rulesync; null where none runs (rulesync-init-harness-files.ts `HarnessInit`). */
  readonly rulesync: Rulesync | null;
  /** Legacy / synthetic single-template record view (null on a first install of this template). */
  readonly state: ProjectRecord | null;
  /** Format-3 owning template ID (`manifest.id`). */
  readonly templateId: string;
  /** Target persistence mode (`"committed"` or `"gitignored"`, default `"committed"`). */
  readonly persistence?: Persistence | undefined;
  /** All installed templates across `.ownctx/record.json` and `.ownctx/record.local.json`. */
  readonly records?: AllRecords | undefined;
  /** Existing format-3 entry for `templateId` (null on first install of this template). */
  readonly installed?: InstalledTemplate | null | undefined;
  /** Verified bases of all other installed templates (protecting shared JSON entries). */
  readonly otherBases?: readonly ReadonlyMap<string, string>[] | undefined;
  /** Planned external-to-`Tree` edits (such as `$GIT_COMMON_DIR/info/exclude`). */
  readonly externalEdits?: readonly ExternalFileEdit[] | undefined;
  /** Multi-template batch mode options. */
  readonly batch?: BatchPlanOptions | undefined;
  /** The template's resolved folder on disk. */
  readonly templateDir: string;
  /**
   * The command's own check of the plan, before it is said: remove's refusal of a module file the
   * project edited (init-module.ts).
   */
  readonly checkPlan?:
    | ((plan: Plan, tree: Tree, sides: Renders) => void | Promise<void>)
    | undefined;
  /** Whether a file next drops, unedited, stays: a switch to mode native's guard (rulesync-init-to-native.ts). */
  readonly keep?: ((path: string) => boolean) | undefined;
  /** A mode switch's (init-mode.ts): the mode the project leaves. */
  readonly switching?: Switching | undefined;
  /** The rulesync version the record keeps, the one that runs by default. */
  readonly recordRulesync?: string | undefined;
  /** Resolved Rulesync import target when converting a native template with a non-Rulesync format. */
  readonly importTarget?: string | undefined;
  /** Deleted non-reconciled paths (such as removed module setup prompts) whose empty folders are pruned post-flush. */
  readonly pruned?: readonly string[] | undefined;
  /** Setup prompt paths written for this template in the current run (used for gitignored exclude fencing). */
  readonly setupFiles?: readonly string[] | undefined;
  /** Effective target scope (`"user"` or `"project"`). */
  readonly scope?: TargetScope | undefined;
}

/** What init plans: each file's fate, the two sides, and the deleted paths whose folders go. */
export interface InitPlan {
  readonly plan: Plan;
  readonly base: Renders["base"];
  /** The template's side of the write, stored as the next merge base. */
  readonly next: Renders["next"];
  readonly pruned: readonly string[];
  /** The base as stored, in the mode of the last write; `base` when absent. */
  readonly stored?: Renders["base"];
  /** The tool's hooks file in mode native. */
  readonly hooks?: string | null;
  /** The tool's files whose ignore lines a switch to mode native removes (rulesync-init-to-native.ts). */
  readonly unignored?: readonly string[];
  /** The features base ships that next drops, no source of them left (rulesync-reconcile-sources.ts). */
  readonly dropped?: readonly string[];
  /** External-to-`Tree` edits generated during planning (such as linked-worktree exclude updates). */
  readonly externalEdits?: readonly ExternalFileEdit[];
}
