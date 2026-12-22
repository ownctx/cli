// Template lifecycle command definitions: `install`, `upgrade`, `uninstall`, `detach`, `status`,
// and `templates`.
import { Argument, type Command, Option } from "@commander-js/extra-typings";
import { CHANNELS, GENERATED as GENERATED_CHOICES, MODES } from "../core/modes.ts";
import type { Output } from "../core/output.ts";
import { fromTarget, harnessList, moduleList, rulesyncVersion, variable } from "./program-flags.ts";
import {
  FROM_DESC,
  GENERATED_DESC,
  HARNESS_DESC,
  helpAfter,
  JSON_DESC,
  MODE_DESC,
  MODULES_DESC,
  RULESYNC_INSTALL_DESC,
  RULESYNC_VERSION_DESC,
  scoped,
  VAR_DESC,
  withNoInput,
  writing,
  writingTrusted,
} from "./program-shared.ts";

export function defineInstall(root: Command, out: Output): void {
  const cmd = scoped(
    root
      .command("install")
      .alias("init")
      .description("Install one or more templates into project or user scope")
      .addArgument(new Argument("[templates...]", "Template ids, packages, git refs, or paths")),
  )
    .optionsGroup("Persistence:")
    .option("--gitignored", "Store personal state in record.local.json and git exclude")
    .option("--no-gitignored", "Store shared state in committed record.json (overrides managed)")
    .option("--no-metadata", "Render files directly without creating .ownctx/ metadata")
    .optionsGroup("Template & Mode:")
    .addOption(new Option("--mode <mode>", MODE_DESC).choices(MODES))
    .option("--harness <ids>", HARNESS_DESC, harnessList)
    .addOption(new Option("--rulesync-install <channel>", RULESYNC_INSTALL_DESC).choices(CHANNELS))
    .addOption(new Option("--generated <choice>", GENERATED_DESC).choices(GENERATED_CHOICES))
    .option("--rulesync-version <spec>", RULESYNC_VERSION_DESC, rulesyncVersion)
    .option("--from <target>", FROM_DESC, fromTarget)
    .option("--modules <list>", MODULES_DESC, moduleList)
    .option("--var <name>=<value>", VAR_DESC, variable)
    .option("--root-rule <choice>", "Root file to keep when root files differ (both or filename)");

  writingTrusted(cmd)
    .addHelpText(
      "after",
      helpAfter(
        [
          "ownctx install spec-driven --yes",
          "ownctx install template-author --gitignored --yes",
          "ownctx install my-pack --scope user --yes",
        ],
        "getting-started.md",
      ),
    )
    .action(async (templates, options) => {
      const { install } = await import("./install.ts");
      const { metadata, rulesyncInstall, ...rest } = withNoInput(options);
      await install(
        process.cwd(),
        templates,
        { ...rest, rulesync: rulesyncInstall, noMetadata: !metadata },
        out,
      );
    });
}

export function defineUpgrade(root: Command, out: Output): void {
  const cmd = scoped(
    root
      .command("upgrade")
      .description("Upgrade installed templates with 3-way merge reconciliation")
      .addArgument(new Argument("[templates...]", "Installed template ids (default: all)")),
  )
    .optionsGroup("Upgrade:")
    .option("--to <version>", "Target template version or latest (single template only)")
    .option("--var <name>=<value>", VAR_DESC, variable)
    .option("--rulesync-version <spec>", RULESYNC_VERSION_DESC, rulesyncVersion);

  writingTrusted(cmd)
    .addHelpText(
      "after",
      helpAfter(
        ["ownctx upgrade --yes", "ownctx upgrade spec-driven --to latest --diff"],
        "upgrade.md#upgrade-to-a-newer-template-version",
      ),
    )
    .action(async (templates, options) => {
      const { upgrade } = await import("./upgrade.ts");
      await upgrade(process.cwd(), templates, withNoInput(options), out);
    });
}

export function defineUninstall(root: Command, out: Output): void {
  const cmd = scoped(
    root
      .command("uninstall")
      .description("Remove installed templates and reverse-merge shared files")
      .addArgument(new Argument("[templates...]", "Installed template ids to uninstall")),
  )
    .optionsGroup("Uninstall:")
    .option("--all", "Uninstall all installed templates")
    .option("--discard-edits", "Delete locally modified files instead of staging them");

  writing(cmd)
    .addHelpText(
      "after",
      helpAfter(
        ["ownctx uninstall template-author --yes", "ownctx uninstall --all --discard-edits --yes"],
        "upgrade.md#uninstall-templates",
      ),
    )
    .action(async (templates, options) => {
      const { uninstall } = await import("./uninstall.ts");
      await uninstall(process.cwd(), templates, withNoInput(options), out);
    });
}

export function defineDetach(root: Command, out: Output): void {
  const cmd = scoped(
    root
      .command("detach")
      .description("Drop ownctx tracking metadata while keeping rendered files")
      .addArgument(new Argument("[templates...]", "Installed template ids to detach")),
  )
    .optionsGroup("Detach:")
    .option("--all", "Detach all installed templates");

  writing(cmd)
    .addHelpText(
      "after",
      helpAfter(
        ["ownctx detach spec-driven --yes", "ownctx detach --all --dry-run"],
        "upgrade.md#detach-templates",
      ),
    )
    .action(async (templates, options) => {
      const { detach } = await import("./detach.ts");
      await detach(process.cwd(), templates, withNoInput(options), out);
    });
}

export function defineStatus(root: Command, out: Output): void {
  scoped(
    root.command("status").description("Inspect installed templates, state, and integrity checks"),
  )
    .optionsGroup("Output:")
    .option("--json", JSON_DESC)
    .addHelpText(
      "after",
      helpAfter(
        ["ownctx status", "ownctx status --scope user --json"],
        "upgrade.md#inspect-state-and-integrity-with-ownctx-status",
      ),
    )
    .action(async (options) => {
      const { status } = await import("./status.ts");
      await status(process.cwd(), options, out);
    });
}

export function defineTemplates(root: Command, out: Output): void {
  scoped(
    root
      .command("templates")
      .description("List official, catalog, and local templates")
      .addArgument(new Argument("[word]", "Filter by name or description substring")),
  )
    .optionsGroup("Filters:")
    .option("--format <format>", "Filter by template format (rulesync or harness id)")
    .option("--category <category>", "Filter by catalog category")
    .option("--author <namespace>", "Filter by catalog author namespace")
    .option("--refresh", "Refresh cached catalogs before listing")
    .optionsGroup("Output:")
    .option("--json", JSON_DESC)
    .addHelpText(
      "after",
      helpAfter(
        [
          "ownctx templates",
          "ownctx templates --scope user",
          "ownctx templates --format claudecode --json",
        ],
        "getting-started.md#choose-and-install-multiple-templates",
      ),
    )
    .action(async (word, options) => {
      const { templates } = await import("./templates.ts");
      const { json: _json, ...flags } = options;
      await templates(process.cwd(), word, flags, out);
    });
}
