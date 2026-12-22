// What a project keeps, and how a project that keeps rulesync sources runs rulesync:
// facts of the CLI, not of the template it renders.
import { CliError } from "./output.ts";

/** What the project keeps: rulesync sources it regenerates its harness files from, or one harness's own files. */
export const MODES = ["rulesync", "native"] as const;
export type Mode = (typeof MODES)[number];

/** Where a project in mode rulesync installs rulesync: a devDependency, or the machine's global one. */
export const CHANNELS = ["repo", "global"] as const;
export type Channel = (typeof CHANNELS)[number];

/** Whether git ignores or commits a project in mode rulesync's generated harness files. */
export const GENERATED = ["ignore", "commit"] as const;
export type Generated = (typeof GENERATED)[number];

/**
 * The channel of `answers`, else the default of a project with (`packageJson`) or without a
 * package.json: a devDependency its lockfile pins, else a global copy.
 */
export const rulesyncChannel = (
  answers: { readonly channel?: Channel | undefined },
  packageJson: boolean,
): Channel => answers.channel ?? (packageJson ? "repo" : "global");

/** The answers mode native refuses, as given or recorded. */
export interface NativeCheck {
  readonly harnesses?: readonly string[] | undefined;
  readonly channel?: Channel | undefined;
  readonly generated?: Generated | undefined;
}

/**
 * Refuses, as invalid usage (exit 2), what mode `mode` cannot take: in mode native, several harnesses,
 * a channel, or a choice of the generated files, which it commits.
 */
export function checkNative(mode: Mode | undefined, given: NativeCheck): void {
  if (mode !== "native") return;
  const { harnesses = [] } = given;
  if (harnesses.length > 1)
    throw new CliError(
      "NATIVE_HARNESSES",
      `mode native keeps one harness's own files, and the answers name ${harnesses.join(", ")}: choose one harness, or mode rulesync for several; nothing was written`,
      "usage",
    );
  if (given.channel !== undefined)
    throw new CliError(
      "NATIVE_FLAG",
      "--rulesync-install goes with mode rulesync only: in mode native the project runs no rulesync; nothing was written",
      "usage",
    );
  if (given.generated !== undefined)
    throw new CliError(
      "NATIVE_FLAG",
      "--generated goes with mode rulesync only: mode native commits the harness's files; nothing was written",
      "usage",
    );
}
