// Rulesync post-write and reporting orchestration for `applyPlan`: retirement, generate, and
// gitignore commands after a mode-rulesync write, conversion warnings, and the `ran` report for any
// command that invoked rulesync (in either mode rulesync or mode native).
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pkg from "../../../package.json" with { type: "json" };
import { gitPrefix } from "../../core/git.ts";
import type { Output } from "../../core/output.ts";
import { readAllRecords, readVerifiedBase } from "../../core/record.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import {
  type Answers,
  GENERATED_FILE,
  ignoresGenerated,
  type Persistence,
  RECORD_LOCAL_FILE,
} from "../../core/schemas/record-schema.ts";
import type { Tree } from "../../core/tree.ts";
import type { Conversion } from "../../engines/engines.ts";
import { CONFIG_FILE, LOCAL_CONFIG_FILE } from "../../engines/rulesync/rulesync-config.ts";
import { findRulesync, type Rulesync, runRulesync } from "../../engines/rulesync/rulesync-run.ts";
import { isShared, preserveNativeSharedJson } from "../../engines/rulesync/rulesync-shared.ts";
import { conversionWarnings, rulesyncRuns } from "../../engines/rulesync/rulesync-start.ts";
import type { PostWrite } from "../plan/plan.ts";
import { dryRunGeneratedPaths } from "./rulesync-reconcile-copies.ts";
import { syncGlobalGenerated } from "./rulesync-reconcile-global.ts";

/** Shared Rulesync config filenames re-exported for features outside the Rulesync engine boundary. */
export const RULESYNC_CONFIG_FILE = CONFIG_FILE;
export const RULESYNC_LOCAL_CONFIG_FILE = LOCAL_CONFIG_FILE;

/**
 * A dropped harness's rulesync targets, and the features the base ships, whose generated outputs
 * rulesync deletes.
 */
export interface RetiredTargets {
  readonly targets: readonly string[];
  readonly features: readonly string[];
}

export interface RulesyncPostWriteOptions {
  readonly root: string;
  readonly tree: Readonly<Tree>;
  readonly answers: Answers;
  /**
   * The rulesync that runs post-write commands, found (or installed on the offer's yes) before the
   * plan is shown (`rulesync-install.ts`); null where none runs.
   */
  readonly rulesync: Rulesync | null;
  /** Owning template ID for per-template `.ownctx/generated.json` tracking in user scope. */
  readonly templateId?: string | undefined;
  /** Post-render base files of `templateId` (used for per-template user-scope ownership tracking). */
  readonly templateBase?: ReadonlyMap<string, string> | undefined;
  /** The dropped harnesses' targets rulesync retires before it generates. */
  readonly retired?: RetiredTargets;
  /** The conversion between formats the render took through rulesync, null or absent for none. */
  readonly conversion?: Conversion | null;
  /** Effective target scope (`"user"` skips retirement/gitignore and tracks `.ownctx/generated.json`). */
  readonly scope?: TargetScope | undefined;
  /** Target persistence mode (`"gitignored"` always preserves tracked `.gitignore` byte-for-byte). */
  readonly persistence?: Persistence | undefined;
  /** Skip writing `.ownctx/generated.json` when `--no-metadata` is active. */
  readonly noMetadata?: boolean | undefined;
  /** Previous merge base map (before write) for reverse-merging dropped user-scope shared configs. */
  readonly previousBase?: ReadonlyMap<string, string> | undefined;
  /** Targets active before this write (used with `previousBase` in user scope). */
  readonly previousTargets?: readonly string[] | undefined;
}

// rulesync's own retirement of `retired`, run by its own call: it deletes each path it manages for
// them, a hand-edited one included.
const retirement = (retired: RetiredTargets | undefined): string[][] =>
  retired === undefined || retired.targets.length === 0
    ? []
    : [
        [
          "generate",
          "--retire-targets",
          retired.targets.join(","),
          "--features",
          retired.features.join(","),
        ],
      ];

// The rulesync commands run once the files are written, each as its arguments, in order: a dropped
// harness's retirement, then generate, then gitignore, which reads what generate wrote. None in mode
// native, where rulesync never runs in the project.
const afterWrite = (
  answers: Answers,
  retired?: RetiredTargets,
  skipGitignore?: boolean,
  scope?: TargetScope,
): string[][] => {
  if (answers.mode === "native") return [];
  if (scope === "user") return [["generate", "--json"]];
  return [
    ...retirement(retired),
    ["generate"],
    ...(ignoresGenerated(answers) && skipGitignore !== true ? [["gitignore"]] : []),
  ];
};

// `rulesync gitignore` with `gitignoreDestination: "gitexclude"` writes `.git/info/exclude`, which
// requires the root of a git repository; skip `rulesync gitignore` whenever `root` is not a git
// repository root (warning when inside a subfolder of a git repo).
async function shouldSkipGitignore(
  root: string,
  answers: Answers,
  out: Pick<Output, "warn" | "warnings">,
  scope?: TargetScope,
): Promise<boolean> {
  if (scope === "user") return true;
  if (answers.mode !== "rulesync" || !ignoresGenerated(answers)) return false;
  const prefix = await gitPrefix(root);
  if (prefix === "") return false;
  if (prefix !== null) {
    const message =
      "Warning: this folder is inside a git repository but not at its root; skipping rulesync gitignore because writing .git/info/exclude needs the repository root.";
    if (!out.warnings().includes(message)) out.warn([message]);
  }
  return true;
}

// Runs `rulesync gitignore` while preserving `.gitignore` byte-for-byte whenever
// `rulesync.local.jsonc` or personal `--gitignored` mode is active: rulesync otherwise strips
// entries from tracked `.gitignore` when `gitignoreDestination: "gitexclude"` is active.
async function runGitignorePreservingTracked(
  root: string,
  rulesync: Rulesync,
  args: readonly string[],
  preserveGitignore: boolean,
) {
  if (
    !preserveGitignore &&
    !existsSync(join(root, LOCAL_CONFIG_FILE)) &&
    !existsSync(join(root, RECORD_LOCAL_FILE))
  )
    return runRulesync(rulesync, args, { cwd: root });
  const gitignorePath = join(root, ".gitignore");
  const hadGitignore = existsSync(gitignorePath);
  const before = hadGitignore ? readFileSync(gitignorePath) : null;
  try {
    return await runRulesync(rulesync, args, { cwd: root });
  } finally {
    if (hadGitignore && before !== null) {
      if (!existsSync(gitignorePath) || !readFileSync(gitignorePath).equals(before))
        writeFileSync(gitignorePath, before);
    } else if (!hadGitignore && existsSync(gitignorePath)) {
      unlinkSync(gitignorePath);
    }
  }
}

// The warning of a conversion between formats: one generic line, since what a conversion keeps is
// rulesync's to say, then the warnings rulesync's import wrote, as it wrote them.
const warningOf = ({ from, to }: Conversion, warned: readonly string[]): string =>
  `Warning: rulesync converts this ${from} template into ${to === "rulesync" ? "rulesync sources (.rulesync/)" : `${to}'s own files`}; a conversion between formats may lose features.${warned.map((line) => `\nrulesync import warned: ${line}`).join("")}`;

// Each rulesync that did work in this command (its version probes aside), named on stderr with the
// copy it was; returned as the entries of the JSON document's `ran` field.
function sayRan(out: Pick<Output, "note">): readonly unknown[] {
  const worked = rulesyncRuns().filter((entry) => !entry.args.includes("--version"));
  for (const said of new Set(worked.map((entry) => entry.said))) out.note(`Ran ${said}`);
  const versions = [...new Set(worked.map((entry) => entry.version))];
  return versions.map((version) => ({ name: "rulesync", version }));
}

// Snapshots shared JSON/JSONC files tracked by any installed native template so `rulesync generate`
// cannot clobber native template entries or user entries on disk.
function snapshotNativeShared(root: string): {
  readonly byPath: Map<string, string[]>;
  readonly beforeDisk: Map<string, string | null>;
} {
  const byPath = new Map<string, string[]>();
  const beforeDisk = new Map<string, string | null>();
  const records = readAllRecords(root, pkg.version);
  for (const entry of records.templates) {
    if (entry.record.mode !== "native") continue;
    const base = readVerifiedBase(root, entry.id, entry.record.base).files;
    for (const [path, content] of base) {
      if (!isShared(path)) continue;
      const list = byPath.get(path) ?? [];
      list.push(content);
      byPath.set(path, list);
      if (!beforeDisk.has(path)) {
        const abs = join(root, path);
        beforeDisk.set(path, existsSync(abs) ? readFileSync(abs, "utf8") : null);
      }
    }
  }
  return { byPath, beforeDisk };
}

function restoreNativeShared(
  root: string,
  snapshot: ReturnType<typeof snapshotNativeShared>,
  out: Pick<Output, "wrote">,
): void {
  const restored: string[] = [];
  for (const [path, nativeBases] of snapshot.byPath) {
    const abs = join(root, path);
    const afterDisk = existsSync(abs) ? readFileSync(abs, "utf8") : null;
    const beforeDisk = snapshot.beforeDisk.get(path) ?? null;
    const merged = preserveNativeSharedJson({ path, beforeDisk, afterDisk, nativeBases });
    if (merged !== null && merged !== afterDisk) {
      writeFileSync(abs, merged, "utf8");
      restored.push(path);
    }
  }
  if (restored.length > 0) out.wrote(restored);
}

/**
 * Builds the `PostWrite` descriptor for `applyPlan` when a command uses rulesync or converts
 * through rulesync (in either mode rulesync or mode native).
 */
export function rulesyncPostWrite(options: RulesyncPostWriteOptions): PostWrite {
  const {
    root,
    answers,
    rulesync,
    templateId,
    templateBase,
    retired,
    conversion = null,
    scope,
    persistence,
    previousBase,
    previousTargets,
  } = options;
  const preserveGitignore = persistence === "gitignored";
  let planned: string[][] | null = null;

  return {
    warnings: () => (conversion === null ? [] : [warningOf(conversion, conversionWarnings())]),
    commands: async (out) => {
      if (planned === null) {
        const skipGitignore = await shouldSkipGitignore(root, answers, out, scope);
        planned = afterWrite(answers, retired, skipGitignore, scope);
      }
      return planned.map((args) => `rulesync ${args.join(" ")}`);
    },
    run: async (out) => {
      const steps = planned ?? afterWrite(answers, retired, false, scope);
      for (const args of steps) {
        if (rulesync === null) throw new Error("a rulesync command to run, with no rulesync found");
        const isGenerate = args[0] === "generate" && !args.includes("--retire-targets");
        const nativeSnapshot = isGenerate && scope !== "user" ? snapshotNativeShared(root) : null;
        // oxlint-disable-next-line no-await-in-loop -- sequential by design: gitignore reads the files generate writes, so each rulesync command waits for the one before.
        const { stdout } = await out.spin(`Running rulesync ${args.join(" ")}`, () =>
          args[0] === "gitignore"
            ? runGitignorePreservingTracked(root, rulesync, args, preserveGitignore)
            : runRulesync(rulesync, args, { cwd: root }),
        );
        if (nativeSnapshot !== null && nativeSnapshot.byPath.size > 0) {
          restoreNativeShared(root, nativeSnapshot, out);
        }
        if (scope === "user" && args[0] === "generate" && options.noMetadata !== true) {
          // oxlint-disable-next-line no-await-in-loop -- post-generate tracking depends on the generate output just produced.
          const wrote = await syncGlobalGenerated({
            root,
            rulesync,
            generateStdout: stdout,
            templateId,
            templateBase,
            targets: answers.harnesses,
            previousBase,
            previousTargets,
            onWarn: (message) => {
              out.warn([message]);
            },
          });
          if (wrote) out.wrote([GENERATED_FILE]);
        }
      }
    },
    ran: (out) => sayRan(out),
  };
}

/** The files init tells the developer to commit in mode rulesync. */
export const rulesyncFilesToCommit = (own: string, ignored: boolean): string =>
  ignored
    ? `.rulesync/, ${CONFIG_FILE}, and ${own}`
    : `.rulesync/, ${CONFIG_FILE}, ${own}, and the generated harness files`;

/**
 * Derives runtime generated output paths for `.rulesync/` sources when a Rulesync binary is
 * already installed; returns an empty list when Rulesync is not installed (never prompts/installs).
 */
export async function rulesyncGeneratedPathsIfAvailable(
  root: string,
  sources: ReadonlyMap<string, string>,
  targets: readonly string[],
): Promise<readonly string[]> {
  if (sources.size === 0 || targets.length === 0) return [];
  const found = await findRulesync(root);
  if (found.origin === null) return [];
  const writes = await dryRunGeneratedPaths(sources, targets, found);
  return writes.map((entry) => entry.path);
}
