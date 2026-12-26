// Root CLI command tree and entrypoint (`main`); command definitions live in `program-*.ts` and
// each action imports its module lazily so `--help` loads no writing library.
import { Command } from "@commander-js/extra-typings";
import pkg from "../../package.json" with { type: "json" };
import { EXIT } from "../core/exit.ts";
import type { Output } from "../core/output.ts";
import { defineDocs, defineRender, defineValidate } from "./program-authoring.ts";
import {
  defineLocal,
  defineMode,
  defineModule,
  definePersist,
  defineReconfigure,
} from "./program-config.ts";
import { fail } from "./program-fail.ts";
import {
  defineDetach,
  defineInstall,
  defineStatus,
  defineTemplates,
  defineUninstall,
  defineUpgrade,
} from "./program-lifecycle.ts";
import { bindSubcommandTracking, commandChain, helpAfter } from "./program-shared.ts";
import { createOutput } from "./terminal-output.ts";

const EXAMPLES_ROOT = [
  "ownctx install spec-driven",
  "ownctx install template-author --gitignored --yes",
  "ownctx status --json",
  "ownctx module add hooks --yes",
  "ownctx docs authoring",
] as const;

/**
 * The command tree, every action bound to `out`. Exported for the reference doc, which walks
 * `.commands`, `.options`, and `.registeredArguments`.
 */
export function program(out: Output = createOutput(false)) {
  const root = new Command("ownctx")
    .description(pkg.description)
    .version(pkg.version, "-v, --version")
    // Before any subcommand, which copies these settings when it is created.
    .exitOverride()
    .configureOutput({
      writeOut: (text) => {
        process.stdout.write(text);
      },
      writeErr: (text) => {
        process.stderr.write(text);
      },
      outputError: (text, write) => {
        if (!out.json) write(text);
      },
    })
    .showSuggestionAfterError()
    .addHelpText("after", helpAfter(EXAMPLES_ROOT, "README.md"))
    .hook("preAction", (_, actionCommand) => {
      out.setCommand(commandChain(actionCommand));
    });

  bindSubcommandTracking(root, out);

  root.commandsGroup("Template Lifecycle:");
  defineInstall(root, out);
  defineUpgrade(root, out);
  defineUninstall(root, out);
  defineDetach(root, out);
  defineStatus(root, out);
  defineTemplates(root, out);

  root.commandsGroup("Configuration & Modules:");
  defineModule(root, out);
  defineMode(root, out);
  defineLocal(root, out);
  definePersist(root, out);
  defineReconfigure(root, out);

  root.commandsGroup("Authoring & Diagnostics:");
  defineRender(root, out);
  defineValidate(root, out);
  defineDocs(root, out);

  return root;
}

/** Runs the CLI on `argv` (node, script, arguments) and sets `process.exitCode`. */
export async function main(argv: readonly string[]): Promise<void> {
  const args = argv.slice(2);
  const sep = args.indexOf("--");
  const flagArgs = sep === -1 ? args : args.slice(0, sep);
  const out = createOutput(flagArgs.includes("--json"));
  process.exitCode = EXIT.success;
  try {
    await program(out).parseAsync([...argv]);
  } catch (error) {
    process.exitCode = fail(error, out);
  }
}
