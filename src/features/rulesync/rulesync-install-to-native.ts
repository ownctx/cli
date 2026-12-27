// Guards and finishes `ownctx mode native` from mode rulesync: checks root-rule deletion and
// `--prune`/`--force` retention, strips rulesync ignore lines, and removes stale hooks locks.
import { CliError, type Output } from "../../core/output.ts";
import { filesUnder, textOf } from "../../core/files.ts";
import { lf } from "../../core/text.ts";
import type { Tree } from "../../core/tree.ts";
import { CONFIG_FILE, LOCAL_CONFIG_FILE } from "../../engines/rulesync/rulesync-config.ts";
import { RECORD_FILE } from "../../core/schemas/record-schema.ts";
import { isRootRule } from "../../engines/rulesync/rulesync-rules.ts";
import { hooksLock } from "./rulesync-install-native.ts";
import { stripRulesyncIgnoreBlocks } from "../../engines/rulesync/rulesync-ignore-block.ts";
import type { Renders } from "../reconcile/reconcile-renders.ts";
import type { InstallFlags } from "../install/install-questions.ts";
import type { InstallPlan } from "../install/install-types.ts";

/** What the switch reads: the project, its tree, the flags, and the recorded template render. */
export interface ToNative {
  readonly root: string;
  readonly tree: Tree;
  readonly flags: InstallFlags;
  /**
   * The template rendered for the recorded answers in mode rulesync: with the stored base, ownctx's
   * sources, so a missing or altered base takes none of them for the project's own.
   */
  readonly rendered: ReadonlyMap<string, string>;
  /** True when 1+ other installed templates still use `mode: "rulesync"`. */
  readonly otherRulesyncRemain?: boolean | undefined;
}

// A source the switch deletes once the harness's files hold its content.
const isSource = (path: string): boolean =>
  path.startsWith(".rulesync/") || path === CONFIG_FILE || path === LOCAL_CONFIG_FILE;

const wantsPrune = (flags: InstallFlags): boolean => flags.prune === true || flags.force === true;

/**
 * Whether a retired Rulesync source stays: always keeps shared configs/sources when another
 * `rulesync` template remains installed, and keeps `.rulesync/` / `rulesync.jsonc` /
 * `rulesync.local.jsonc` on `--yes` unless `--prune` or `--force` is passed.
 */
export const keepSources =
  (flags: InstallFlags, otherRulesyncRemain = false) =>
  (path: string): boolean => {
    if (!isSource(path)) return false;
    if (otherRulesyncRemain) return true;
    return !wantsPrune(flags) && flags.yes === true;
  };

// Refuses ownctx's root rule deleted unless `--force` is passed.
function checkRootRule(
  root: string,
  stored: ReadonlyMap<string, string>,
  force: boolean,
  out: Output,
): void {
  const rule = [...stored].find(
    ([path, content]) => path.startsWith(".rulesync/rules/") && isRootRule(content),
  );
  if (rule === undefined || textOf(root, rule[0]) !== null) return;
  if (force) {
    out.warn([
      `Warning: the project deleted ${rule[0]}, ownctx's root rule; continuing switch to mode native because --force was passed.`,
    ]);
    return;
  }
  throw new CliError(
    "ROOT_RULE_DELETED",
    `the project deleted ${rule[0]}, ownctx's root rule, and the switch would leave the harness's root file without it; run ownctx install again to restore it, then run ownctx mode native again, or pass --force; nothing was written`,
  );
}

// Lists the project's own sources that will be pruned (or notes when retired Rulesync files are kept).
function reportSourceRetention(
  c: ToNative,
  deletes: number,
  theirs: readonly string[],
  out: Output,
): void {
  const { flags, otherRulesyncRemain = false } = c;
  if (otherRulesyncRemain) {
    if (wantsPrune(flags)) {
      out.warn([
        "Warning: keeping .rulesync/, rulesync.jsonc, and rulesync.local.jsonc because another installed template still uses mode rulesync.",
      ]);
    }
    return;
  }
  if (!wantsPrune(flags) && flags.yes === true) {
    out.say(
      `Keeping .rulesync/, ${CONFIG_FILE}, and ${LOCAL_CONFIG_FILE} by default under --yes (pass --prune to remove retired Rulesync sources).`,
    );
    return;
  }
  if (theirs.length > 0)
    out.say(
      [
        "The project's own sources, deleted once rulesync generates them into the harness's files:",
        ...theirs.map((path) => `  ${path}`),
      ].join("\n"),
    );
  if (flags.yes === true && flags.force === true && flags.prune !== true) {
    out.warn([
      `Warning: mode native deletes ${String(deletes)} files (.rulesync/ and ${CONFIG_FILE}) because --force was passed.`,
    ]);
  }
}

/**
 * The switch's refusals on its plan's sides, before the plan is said: ownctx's root rule deleted,
 * and pruning notices for `.rulesync/` / `rulesync.jsonc`.
 */
export const checkToNative =
  (c: ToNative, out: Output) =>
  (sides: Pick<Renders, "base" | "stored">): void => {
    const force = c.flags.force === true;
    const stored = new Map([...c.rendered, ...(sides.stored ?? sides.base)]);
    checkRootRule(c.root, stored, force, out);
    const all = filesUnder(c.root, ".rulesync").map((rel) => `.rulesync/${rel}`);
    const theirs = all.filter((path) => !stored.has(path));
    const localCount = textOf(c.root, LOCAL_CONFIG_FILE) === null ? 0 : 1;
    reportSourceRetention(c, all.length + 1 + localCount, theirs, out);
  };

function checkHookScriptsInSources(
  tree: Pick<Tree, "read">,
  hooks: string | null,
  flags: InstallFlags,
  out: Output,
): void {
  const text = hooks === null ? null : tree.read(hooks);
  const pruningSources = !keepSources(flags, false)(".rulesync/rules/x.md");
  if (!pruningSources || text === null || !lf(text).includes("/.rulesync/")) return;
  if (flags.force === true) {
    out.warn([
      `Warning: ${String(hooks)} runs a script under .rulesync/, which mode native deletes; continuing because --force was passed.`,
    ]);
    return;
  }
  throw new CliError(
    "HOOK_IN_SOURCES",
    `${String(hooks)} runs a script under .rulesync/, which mode native deletes; move it out of .rulesync/ and point the hook at it, then run ownctx mode native again, or pass --force; nothing was written`,
  );
}

// Mode native never generates in the project: a later generate would read the stale lock and
// retract the hooks it lists.
function removeStaleHooksLock(
  tree: Pick<Tree, "read" | "delete">,
  hooks: string | null,
  paths: readonly string[],
): readonly string[] {
  const lock = hooksLock(hooks);
  if (lock === null || paths.includes(lock) || tree.read(lock) === null) return [];
  tree.delete(lock);
  return [lock];
}

/**
 * After the plan: when no other `rulesync` template remains, removes rulesync's ignore lines for
 * the harness's files mode native commits (including external `$GIT_COMMON_DIR/info/exclude` in
 * linked worktrees), deletes the stale hooks lock beside `hooks`, checks hooks pointing into
 * `.rulesync/`, and deletes `rulesync.local.jsonc` when pruning is active.
 */
export async function finishToNative(
  c: Pick<ToNative, "root" | "tree" | "flags" | "otherRulesyncRemain">,
  planned: InstallPlan,
  hooks: string | null,
  out: Output,
): Promise<{ readonly planned: InstallPlan; readonly ignoreLines: readonly string[] }> {
  const { root, tree, otherRulesyncRemain = false } = c;
  if (otherRulesyncRemain) return { planned, ignoreLines: [] };
  const written = tree
    .listChanges()
    .filter((change) => change.kind !== "delete" && !isSource(change.path))
    .map((change) => change.path);
  const paths = [...new Set([...planned.next.keys(), ...written])];
  const { texts, external, removed } = await stripRulesyncIgnoreBlocks(root, tree);
  for (const [path, text] of texts) tree.write(path, text);
  if (removed.length > 0) {
    out.say(
      [
        "rulesync's ignore lines for the harness's files, which mode native commits:",
        ...removed.map((line) => `  ${line}`),
      ].join("\n"),
    );
  }
  const stale = removeStaleHooksLock(tree, hooks, paths);
  checkHookScriptsInSources(tree, hooks, c.flags, out);
  const deletedLocal =
    tree.read(LOCAL_CONFIG_FILE) !== null && !keepSources(c.flags, false)(LOCAL_CONFIG_FILE);
  if (deletedLocal) tree.delete(LOCAL_CONFIG_FILE);
  const moved: InstallPlan = {
    ...planned,
    pruned: [...planned.pruned, ...stale, ...(deletedLocal ? [LOCAL_CONFIG_FILE] : [])],
    unignored: [
      ...(removed.length === 0 ? [] : paths),
      ...(deletedLocal ? [LOCAL_CONFIG_FILE] : []),
    ],
    ...(external.length === 0
      ? {}
      : { externalEdits: [...(planned.externalEdits ?? []), ...external] }),
  };
  return { planned: moved, ignoreLines: removed };
}

/** The switch's last line, once written. */
export function sayNative(tree: Pick<Tree, "read">, out: Output): void {
  const local =
    tree.read(LOCAL_CONFIG_FILE) === null
      ? ""
      : ` ${LOCAL_CONFIG_FILE} is personal and stays; move it aside before a switch back to mode rulesync, which refuses it.`;
  out.say(
    `Mode native. Commit ${RECORD_FILE}, the harness's files, the ignore files, and any removed .rulesync/ or ${CONFIG_FILE} files.${local}`,
  );
}
