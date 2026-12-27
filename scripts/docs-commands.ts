// The reference's commands, exit codes, and `--json` document: commander's Help reads the definitions as
// `--help` does.
import type { CommandUnknownOpts as Command, Help } from "@commander-js/extra-typings";
import pkg from "../package.json" with { type: "json" };
import { EXIT } from "../src/core/exit.ts";
import { table, wrap } from "./docs-markdown.ts";

const EXIT_MEANINGS: Readonly<Record<keyof typeof EXIT, string>> = {
  success: "success; also `--help` and `--version`",
  failure: "an expected failure: a refusal, a conflict, invalid data, a rulesync failure",
  usage:
    "invalid usage: an unknown command or option, a missing or invalid argument or `--var` value, conflicting flags, a write that cannot ask (no terminal, or `--json`) without `--yes` or `--dry-run`, a bare `ownctx`",
  canceled: "canceled: the developer said no, or interrupted a question; nothing was written",
};

const isExitName = (name: string): name is keyof typeof EXIT => Object.hasOwn(EXIT_MEANINGS, name);

function commandName(command: Command): string {
  const parts: string[] = [];
  let current: Command | null = command;
  while (current !== null) {
    parts.unshift(current.name());
    current = current.parent;
  }
  return parts.join(" ");
}

function commandSection(help: Help, command: Command): string[] {
  const name = commandName(command);
  const args = help.visibleArguments(command);
  const options = help.visibleOptions(command);
  return [
    `### \`${name}\``,
    "",
    ...wrap(help.commandDescription(command)),
    "",
    `Usage: \`${help.commandUsage(command)}\``,
    ...(args.length === 0
      ? []
      : [
          "",
          ...table(
            ["Argument", "Description"],
            args.map((arg) => [`\`${help.argumentTerm(arg)}\``, help.argumentDescription(arg)]),
          ),
        ]),
    ...(options.length === 0
      ? []
      : [
          "",
          ...table(
            ["Option", "Description"],
            options.map((option) => [
              `\`${help.optionTerm(option)}\``,
              help.optionDescription(option),
            ]),
          ),
        ]),
    "",
  ];
}

function collectCommandSections(help: Help, command: Command): string[] {
  // `help [command]` is commander's own, the same text as `--help`.
  const subcommands = help
    .visibleCommands(command)
    .filter((subcommand) => subcommand.name() !== "help");
  return [
    ...commandSection(help, command),
    ...subcommands.flatMap((subcommand) => collectCommandSections(help, subcommand)),
  ];
}

export function commandsDoc(root: Command): string[] {
  const help = root.createHelp();
  return [
    "## Commands",
    "",
    `Node ${pkg.engines.node.replace(/^>=/u, "")} or later runs the CLI; an older Node gets a message and exit 1.`,
    "",
    ...collectCommandSections(help, root),
    "## Exit codes",
    "",
    "The same in every command:",
    "",
    ...table(
      ["Code", "Meaning"],
      Object.entries(EXIT).map(([name, code]) => [
        `\`${String(code)}\``,
        isExitName(name) ? EXIT_MEANINGS[name] : "",
      ]),
    ),
    "",
    "An unexpected error exits 1 with a message naming it a bug; `OWNCTX_DEBUG=1` adds its stack.",
    "",
    "## The `--json` document",
    "",
    "With `--json`, a command never asks, and stdout holds exactly one JSON document across every",
    "command (including `render`, `detach`, `uninstall`, `status`, `validate`, `docs`, no-ops, and",
    "errors); nothing else is written to stdout, human warnings go to `stderr`, and no stream carries",
    "color. Mutating commands require `--yes` (or `--dry-run` / `--diff` to preview) and refuse with",
    "exit 2 otherwise.",
    "",
    '- Success: `ok: true`, `command` (the active subcommand chain, such as `"install"` or',
    '  `"module add"`), `applied` (whether files were written), `changes` (each `kind` and `path`),',
    "  `postWriteCommands` (commands run after writing files), `diffs` (when `--diff` is passed: list of",
    "  `{ path, patch }`), `warnings` (any warnings emitted on `stderr`, such as conversion notices or",
    "  gitignored risks; absent when none), `ran` (each rulesync `name` and exact `version` that ran;",
    "  absent when none did), `written`, `report` (command-specific data when present, such as",
    "  `status`, `validate`, `docs`, `templates`, `module list`, or `upgrade` dry-run metadata), and",
    "  `results` (per-template result array on variadic `install` and `upgrade` batches).",
    "- Failure: `ok: false`, `command`, `error` (`code`, a stable name to branch on, and `message`),",
    "  `written` (paths written before the failure), `warnings` (when warnings were emitted before the",
    "  failure; absent otherwise), `diffs` (when `--diff` was active on a failing batch upgrade),",
    "  `results` (per-template results on a failing batch), and `report` (when the refusal carries",
    "  data, such as `UNTRUSTED_TEMPLATE`'s `trust`, or `status` / `validate` diagnostics on exit 1).",
    "",
  ];
}
