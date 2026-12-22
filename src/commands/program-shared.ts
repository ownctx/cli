// Shared option descriptions, flag builders, subcommand tracking, and help-footer formatting used
// across the split `program-*.ts` command definition modules.
import { type Command, Option, type OptionValues } from "@commander-js/extra-typings";
import type { Output } from "../core/output.ts";
import { TARGET_SCOPES } from "../core/schemas/manifest-schema.ts";

const SCOPE_DESC = "Target project or user scope";
const USER_DESC = "Target user scope (shorthand for --scope user)";
const YES_DESC = "Write without asking; unset answers take defaults";
const NO_INPUT_DESC = "Disable interactive prompts even on a TTY";
const DRY_RUN_DESC = "Preview planned changes without writing";
const DIFF_DESC = "Include unified diffs in the preview; implies --dry-run";
const TRUST_DESC = "With --yes, allow non-official scripts, hooks, and configs";
const FORCE_DESC = "Bypass conflict, collision, or state-safety refusals";
export const JSON_DESC = "Print one JSON document on stdout without prompting";
export const MODE_DESC = "Keep .rulesync/ sources (rulesync) or one harness (native)";
export const RULESYNC_INSTALL_DESC = "Install rulesync in repo devDependencies or globally";
export const RULESYNC_VERSION_DESC = "Rulesync version or semver range when none is installed";
export const GENERATED_DESC = "Ignore or commit generated harness files in git";
export const FROM_DESC = "Rulesync target id for importing a native template";
export const HARNESS_DESC = "Canonical harness ids, comma-separated";
export const MODULES_DESC = "Optional modules, comma-separated, or none";
export const VAR_DESC = "Template variable (<name>=<value>); repeatable";

const DOCS_BASE_URL = "https://github.com/ownctx/cli/blob/main/docs";

/** Formats `Examples:` and `Docs:` help footer lines without affecting generated `docs/reference.md`. */
export const helpAfter = (examples: readonly string[], docPath: string): string =>
  `\nExamples:\n${examples.map((line) => `  $ ${line}`).join("\n")}\n\nDocs:\n  ${DOCS_BASE_URL}/${docPath}`;

/** Converts Commander's `--no-input` (`input: boolean`) flag into `noInput: boolean`. */
export const withNoInput = <T extends { readonly input: boolean }>(
  options: T,
): Omit<T, "input"> & { readonly noInput: boolean } => {
  const { input, ...rest } = options;
  return { ...rest, noInput: !input };
};

interface NamedCommand {
  name(): string;
  readonly parent: NamedCommand | null;
}

/** Returns the active subcommand chain excluding the root `ownctx` name (e.g. `"module add"`). */
export const commandChain = (command: NamedCommand): string => {
  const parts: string[] = [];
  let current: NamedCommand = command;
  while (current.parent !== null) {
    parts.unshift(current.name());
    current = current.parent;
  }
  return parts.length === 0 ? command.name() : parts.join(" ");
};

/** Tracks the active subcommand chain on `out` so nested usage errors report the right command. */
export const bindSubcommandTracking = <
  Args extends unknown[],
  Opts extends OptionValues,
  Globals extends OptionValues,
>(
  command: Command<Args, Opts, Globals>,
  out: Output,
) =>
  command.hook("preSubcommand", (_, subcommand) => {
    out.setCommand(commandChain(subcommand));
  });

/** Adds `--scope <scope>` and `-u, --user` (mutually exclusive via `.conflicts("scope")`). */
export function scoped<
  Args extends unknown[],
  Opts extends OptionValues,
  Globals extends OptionValues,
>(command: Command<Args, Opts, Globals>) {
  return command
    .optionsGroup("Scope:")
    .addOption(new Option("--scope <scope>", SCOPE_DESC).choices(TARGET_SCOPES))
    .addOption(new Option("-u, --user", USER_DESC).conflicts("scope"));
}

function executionTail<
  Args extends unknown[],
  Opts extends OptionValues,
  Globals extends OptionValues,
>(command: Command<Args, Opts, Globals>) {
  return command
    .option("--no-input", NO_INPUT_DESC)
    .option("-n, --dry-run", DRY_RUN_DESC)
    .addOption(new Option("--diff", DIFF_DESC).implies({ dryRun: true }))
    .option("-f, --force", FORCE_DESC)
    .option("--json", JSON_DESC);
}

/** Adds uniform execution and output flags for mutating commands without `--trust`. */
export function writing<
  Args extends unknown[],
  Opts extends OptionValues,
  Globals extends OptionValues,
>(command: Command<Args, Opts, Globals>) {
  return executionTail(command.optionsGroup("Execution & Output:").option("-y, --yes", YES_DESC));
}

/** Adds uniform execution and output flags including `--trust` for template-rendering commands. */
export function writingTrusted<
  Args extends unknown[],
  Opts extends OptionValues,
  Globals extends OptionValues,
>(command: Command<Args, Opts, Globals>) {
  return executionTail(
    command
      .optionsGroup("Execution & Output:")
      .option("-y, --yes", YES_DESC)
      .option("--trust", TRUST_DESC),
  );
}

/** Adds interactive-only execution and output flags (`--trust` without `-y/--yes`) for `reconfigure`. */
export function writingInteractive<
  Args extends unknown[],
  Opts extends OptionValues,
  Globals extends OptionValues,
>(command: Command<Args, Opts, Globals>) {
  return executionTail(command.optionsGroup("Execution & Output:").option("--trust", TRUST_DESC));
}
