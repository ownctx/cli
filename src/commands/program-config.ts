// Configuration and module command definitions: `module`, `mode`, `local`, `persist`, and
// `reconfigure`.
import { Argument, type Command, Option } from "@commander-js/extra-typings";
import { CHANNELS, GENERATED as GENERATED_CHOICES, MODES } from "../core/modes.ts";
import type { Output } from "../core/output.ts";
import { PERSISTENCE_MODES } from "../core/schemas/record-schema.ts";
import { fromTarget, harnessArg, harnessList, rulesyncVersion, variable } from "./program-flags.ts";
import {
  bindSubcommandTracking,
  FROM_DESC,
  GENERATED_DESC,
  HARNESS_DESC,
  helpAfter,
  JSON_DESC,
  RULESYNC_INSTALL_DESC,
  RULESYNC_VERSION_DESC,
  scoped,
  VAR_DESC,
  withNoInput,
  writing,
  writingInteractive,
  writingTrusted,
} from "./program-shared.ts";

export function defineModule(root: Command, out: Output): void {
  const group = bindSubcommandTracking(
    root
      .command("module")
      .description("Add, remove, or list optional template modules")
      .addHelpText(
        "after",
        helpAfter(
          [
            "ownctx module list",
            "ownctx module add hooks --yes",
            "ownctx module remove hooks --yes",
          ],
          "modules.md",
        ),
      ),
    out,
  );

  const addCmd = scoped(
    group
      .command("add")
      .description("Enable an optional module on an installed template")
      .addArgument(new Argument("<module>", "Module name declared by the template")),
  )
    .optionsGroup("Module:")
    .option("--template <id>", "Target template id when multiple templates declare it")
    .option("--var <name>=<value>", VAR_DESC, variable)
    .option("--rulesync-version <spec>", RULESYNC_VERSION_DESC, rulesyncVersion);

  writingTrusted(addCmd).action(async (module, options) => {
    const { moduleAdd } = await import("./module.ts");
    await moduleAdd(process.cwd(), module, withNoInput(options), out);
  });

  const removeCmd = scoped(
    group
      .command("remove")
      .description("Disable an optional module and remove unmodified files")
      .addArgument(new Argument("<module>", "Module name declared by the template")),
  )
    .optionsGroup("Module:")
    .option("--template <id>", "Target template id when multiple templates declare it")
    .option("--rulesync-version <spec>", RULESYNC_VERSION_DESC, rulesyncVersion);

  writing(removeCmd).action(async (module, options) => {
    const { moduleRemove } = await import("./module.ts");
    await moduleRemove(process.cwd(), module, withNoInput(options), out);
  });

  scoped(
    group.command("list").description("List available and active modules per installed template"),
  )
    .optionsGroup("Module:")
    .option("--template <id>", "Limit output to one installed template id")
    .optionsGroup("Output:")
    .option("--json", JSON_DESC)
    .action(async (options) => {
      const { moduleListCommand } = await import("./module.ts");
      const { json: _json, ...rest } = options;
      await moduleListCommand(process.cwd(), rest, out);
    });
}

export function defineMode(root: Command, out: Output): void {
  const cmd = scoped(
    root
      .command("mode")
      .description("Switch a template between rulesync and native modes")
      .addArgument(new Argument("<mode>", "Target mode").choices(MODES))
      .addArgument(new Argument("[template]", "Installed template id (required if 2+ installed)")),
  )
    .optionsGroup("Mode:")
    .option("--harness <ids>", HARNESS_DESC, harnessList)
    .addOption(new Option("--rulesync-install <channel>", RULESYNC_INSTALL_DESC).choices(CHANNELS))
    .addOption(new Option("--generated <choice>", GENERATED_DESC).choices(GENERATED_CHOICES))
    .option("--rulesync-version <spec>", RULESYNC_VERSION_DESC, rulesyncVersion)
    .option("--from <target>", FROM_DESC, fromTarget)
    .option("--prune", "Remove retired .rulesync/ sources when switching last template");

  writingTrusted(cmd)
    .addHelpText(
      "after",
      helpAfter(
        [
          "ownctx mode native --harness cursor --yes",
          "ownctx mode native --prune --yes",
          "ownctx mode rulesync --rulesync-install repo --yes",
        ],
        "modes.md#switch-modes-or-channels-with-ownctx-mode",
      ),
    )
    .action(async (to, template, options) => {
      const { mode } = await import("./mode.ts");
      const { rulesyncInstall, ...rest } = withNoInput(options);
      await mode(
        process.cwd(),
        to,
        {
          ...rest,
          rulesync: rulesyncInstall,
          ...(template === undefined ? {} : { template }),
        },
        out,
      );
    });
}

export function defineLocal(root: Command, out: Output): void {
  const cmd = scoped(
    root
      .command("local")
      .description("Configure local harnesses in gitignored rulesync.local.jsonc")
      .addArgument(new Argument("[harnesses...]", "Canonical harness ids").argParser(harnessArg)),
  )
    .optionsGroup("Rulesync:")
    .option("--rulesync-version <spec>", RULESYNC_VERSION_DESC, rulesyncVersion);

  writing(cmd)
    .addHelpText(
      "after",
      helpAfter(
        ["ownctx local cursor --yes", "ownctx local claudecode codexcli --yes"],
        "modes.md#configure-or-drop-local-harnesses",
      ),
    )
    .action(async (harnesses, options) => {
      const { local } = await import("./local.ts");
      await local(process.cwd(), harnesses, withNoInput(options), out);
    });
}

export function definePersist(root: Command, out: Output): void {
  const cmd = scoped(
    root
      .command("persist")
      .description("Promote or demote templates between committed and gitignored")
      .addArgument(new Argument("<target>", "Target persistence mode").choices(PERSISTENCE_MODES))
      .addArgument(new Argument("[templates...]", "Installed template ids to move")),
  )
    .optionsGroup("Selection:")
    .option("--all", "Move all templates currently in the opposite persistence mode");

  writing(cmd)
    .addHelpText(
      "after",
      helpAfter(
        ["ownctx persist committed template-author --yes", "ownctx persist gitignored --all --yes"],
        "upgrade.md#promote-or-demote-persistence-with-ownctx-persist",
      ),
    )
    .action(async (targetPersistence, templates, options) => {
      const { persist } = await import("./persist.ts");
      await persist(
        process.cwd(),
        targetPersistence,
        {
          ...withNoInput(options),
          ...(templates.length === 0 ? {} : { templates }),
        },
        out,
      );
    });
}

export function defineReconfigure(root: Command, out: Output): void {
  const cmd = scoped(
    root
      .command("reconfigure")
      .description("Interactively re-prompt answers for an installed template")
      .addArgument(new Argument("[template]", "Installed template id (picked on TTY if 2+)")),
  )
    .optionsGroup("Rulesync:")
    .option("--rulesync-version <spec>", RULESYNC_VERSION_DESC, rulesyncVersion);

  writingInteractive(cmd)
    .addHelpText(
      "after",
      helpAfter(
        ["ownctx reconfigure", "ownctx reconfigure spec-driven"],
        "getting-started.md#configure-local-harnesses-or-reconfigure-answers",
      ),
    )
    .action(async (template, options) => {
      const { reconfigure } = await import("./reconfigure.ts");
      await reconfigure(process.cwd(), template, withNoInput(options), out);
    });
}
