// Authoring and diagnostic command definitions: `render`, `validate`, and `docs`.
import { Argument, type Command } from "@commander-js/extra-typings";
import type { Output } from "../core/output.ts";
import { harnessList, moduleList, variable } from "./program-flags.ts";
import {
  bindSubcommandTracking,
  HARNESS_DESC,
  helpAfter,
  JSON_DESC,
  MODULES_DESC,
  scoped,
  VAR_DESC,
} from "./program-shared.ts";

export function defineRender(root: Command, out: Output): void {
  scoped(
    root
      .command("render")
      .description("Render a template into an empty folder without metadata")
      .addArgument(new Argument("<template>", "Template id, package, git ref, or path")),
  )
    .optionsGroup("Render:")
    .requiredOption("--out <dir>", "Empty or missing output directory")
    .option("--harness <ids>", HARNESS_DESC, harnessList)
    .option("--modules <list>", MODULES_DESC, moduleList)
    .option("--var <name>=<value>", VAR_DESC, variable)
    .optionsGroup("Output:")
    .option("--json", JSON_DESC)
    .addHelpText(
      "after",
      helpAfter(
        [
          "ownctx render ./my-template --out ./preview",
          "ownctx render spec-driven --out ./preview --json",
        ],
        "templates/test-and-publish.md#preview-rendered-output-with-ownctx-render",
      ),
    )
    .action(async (template, options) => {
      const { renderCommand } = await import("./render.ts");
      const { json: _json, ...rest } = options;
      await renderCommand(process.cwd(), template, rest, out);
    });
}

export function defineValidate(root: Command, out: Output): void {
  root
    .command("validate")
    .description("Validate a template directory without writing files")
    .addArgument(new Argument("[path]", "Template directory path").default("."))
    .optionsGroup("Validation:")
    .option("--strict", "Treat warnings as validation failures")
    .option("--json", JSON_DESC)
    .addHelpText(
      "after",
      helpAfter(
        ["ownctx validate ./my-template", "ownctx validate . --strict --json"],
        "templates/test-and-publish.md#validate-a-template-with-ownctx-validate",
      ),
    )
    .action(async (path, options) => {
      const { validateCommand } = await import("./validate.ts");
      validateCommand(process.cwd(), path, { strict: options.strict }, out);
    });
}

export function defineDocs(root: Command, out: Output): void {
  const docs = bindSubcommandTracking(
    root
      .command("docs")
      .description("Read built-in template authoring docs and JSON Schemas")
      .addArgument(new Argument("[topic]", "Documentation topic id"))
      .option("--json", JSON_DESC)
      .addHelpText(
        "after",
        helpAfter(
          ["ownctx docs", "ownctx docs authoring", "ownctx docs schema manifest"],
          "templates/README.md",
        ),
      )
      .action(async (topic) => {
        const { docsCommand } = await import("./docs.ts");
        docsCommand(topic, out);
      }),
    out,
  );

  docs
    .command("schema")
    .description(
      "Print a built-in JSON Schema (manifest, catalog, catalog-entry, config, or managed)",
    )
    .addArgument(
      new Argument("[name]", "Schema name (manifest, catalog, catalog-entry, config, or managed)"),
    )
    .option("--json", JSON_DESC)
    .action(async (name) => {
      const { docsSchemaCommand } = await import("./docs.ts");
      docsSchemaCommand(name, out);
    });
}
