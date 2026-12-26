// `ownctx mode rulesync` from mode native, on init's re-run (init-mode.ts): refuses a project with
// its own rulesync source or rulesync's hooks lock, retracts ownctx's harness hooks from the
// tool's hooks file once the plan wrote the sources, and prints its last line.
import { filesUnder } from "../../core/files.ts";
import { CliError, type Output } from "../../core/output.ts";
import { type Answers, ignoresGenerated, RECORD_FILE } from "../../core/schemas/record-schema.ts";
import type { Tree } from "../../core/tree.ts";
import { CONFIG_FILE, LOCAL_CONFIG_FILE } from "../../engines/rulesync/rulesync-config.ts";
import { hooksLock } from "./rulesync-install-native.ts";
import { mergeShared } from "../../engines/rulesync/rulesync-shared.ts";

interface CheckNoSourcesOptions {
  readonly root: string;
  readonly tree: Pick<Tree, "read">;
  readonly to: string;
  readonly hooks: string | null;
  readonly force?: boolean | undefined;
  readonly onWarn?: ((message: string) => void) | undefined;
  /** True when another installed `rulesync` template already manages `.rulesync/` and `rulesync.jsonc`. */
  readonly hasOtherRulesync?: boolean | undefined;
}

/**
 * Refuses a switch from mode native in a project that has unmanaged `.rulesync/`, rulesync.jsonc,
 * or rulesync.local.jsonc (when no other installed `rulesync` template manages them) unless
 * `--force` is passed. Refuses rulesync's hooks lock beside the tool's hooks file `hooks` unless
 * `--force` is passed or another `rulesync` template already owns it.
 */
export function checkNoSources(options: CheckNoSourcesOptions): void {
  const { root, tree, to, hooks, force, onWarn, hasOtherRulesync } = options;
  if (hasOtherRulesync === true) return;
  const own = [".rulesync", CONFIG_FILE, LOCAL_CONFIG_FILE].filter((path) =>
    path === ".rulesync" ? filesUnder(root, path).length > 0 : tree.read(path) !== null,
  );
  if (own.length > 0) {
    if (force === true) {
      onWarn?.(
        `Warning: this project in mode native has its own ${own.join(" and ")}; continuing switch to mode ${to} because --force was passed.`,
      );
    } else {
      throw new CliError(
        "UNMANAGED_RULESYNC",
        `this project in mode native has its own ${own.join(" and ")}, which the switch would mix with the harness's files; move ${own.length > 1 ? "them" : "it"} aside, then run ownctx mode ${to} again, or pass --force; nothing was written`,
      );
    }
  }
  const lock = hooksLock(hooks);
  if (lock !== null && tree.read(lock) !== null) {
    if (force === true) {
      onWarn?.(
        `Warning: ${lock} lists hooks rulesync may retract from ${String(hooks)} on its first generate; continuing switch to mode ${to} because --force was passed.`,
      );
    } else {
      throw new CliError(
        "HOOKS_LOCK",
        `${lock} lists hooks rulesync would retract from ${String(hooks)} on its first generate, the project's own among them; mode native has no use for it: delete it, then run ownctx mode ${to} again, or pass --force; nothing was written`,
      );
    }
  }
}

/**
 * ownctx's entries leave the tool's hooks file `hooks`, those `stored` (the last write's tool files)
 * holds: rulesync keeps a hook it does not own, and ownctx's come back from hooks.jsonc.
 */
export function retractHooks(
  tree: Tree,
  hooks: string | null,
  stored: ReadonlyMap<string, string>,
): void {
  const generated = hooks === null ? undefined : stored.get(hooks);
  const now = hooks === null ? null : tree.read(hooks);
  if (hooks === null || generated === undefined || now === null) return;
  const left = mergeShared({ path: hooks, now, base: generated, next: null, feature: "hooks" });
  if (left !== now) tree.write(hooks, left ?? "{}\n");
}

/** The switch's last line, once written. */
export function sayRulesync(answers: Answers, out: Output): void {
  if (answers.mode !== "rulesync") return;
  const untrack = ignoresGenerated(answers)
    ? "; the harness's files are now ignored but still tracked: untrack them with git rm --cached"
    : "";
  out.say(
    `Mode rulesync with --rulesync-install ${answers.channel}. Commit .rulesync/, ${CONFIG_FILE}, and ${RECORD_FILE}${untrack}.`,
  );
}
