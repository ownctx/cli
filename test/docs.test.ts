// Verifies generated reference docs come from command definitions and stale checks report drift.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { generate } from "../scripts/docs-generate.ts";
import { stale } from "../scripts/docs-stale.ts";
import { program } from "../src/commands/program.ts";
import { EXIT } from "../src/core/exit.ts";

describe("docs", () => {
  it("lists the commands, nested subcommands, flags, multi-template state, and exit codes", () => {
    const docs = generate(program());
    expect(Object.keys(docs)).toEqual(["docs/reference.md", "docs/templates/manifest.md"]);
    const text = String(docs["docs/reference.md"]);
    for (const name of [
      "install",
      "upgrade",
      "uninstall",
      "detach",
      "status",
      "templates",
      "module",
      "module add",
      "module remove",
      "module list",
      "mode",
      "local",
      "persist",
      "reconfigure",
      "render",
      "validate",
      "docs",
      "docs schema",
    ])
      expect(text).toContain(`### \`ownctx ${name}\``);
    for (const flag of [
      "--rulesync-install",
      "--rulesync-version",
      "--gitignored",
      "--no-metadata",
      "--discard-edits",
      "--prune",
      "--from",
      "--scope",
      "--user",
    ])
      expect(text).toContain(flag);
    expect(text).toContain("`templates.<name>.importTarget`");
    expect(text).not.toContain("`version` | `3`");
    expect(text).toContain("`.ownctx/record.local.json`");
    expect(text).toContain("`.ownctx/bases/<id>.json`");
    expect(text).toContain("`.ownctx/generated.json`");
    expect(text).not.toContain("ownctx import");
    expect(text).not.toContain("### `ownctx leave`");
    for (const code of ["0", "1", "2", "130"]) expect(text).toContain(`| \`${code}\` |`);
  });

  it("takes the exit-code table's rows from the CLI's EXIT map, in its order", () => {
    const text = String(generate(program())["docs/reference.md"]);
    const section = text.slice(text.indexOf("## Exit codes"), text.indexOf("## The `--json`"));
    const codes = [...section.matchAll(/^\| `(\d+)` \|/gmu)].map(([, code]) => Number(code));
    expect(codes).toEqual(Object.values(EXIT));
  });

  it("omits spec-driven template sections", () => {
    const text = String(generate(program())["docs/reference.md"]);
    for (const heading of ["## Rules", "## Skills", "## Agents", "## Modules"])
      expect(text).not.toContain(heading);
  });

  it("names the entry whose option description changed", () => {
    const cli = program();
    const options = cli.commands
      .filter((command) => command.name() === "install")
      .flatMap((command) => command.options)
      .filter((option) => option.long === "--dry-run");
    expect(options).toHaveLength(1);
    for (const option of options) option.description = "a changed description";
    expect(stale(generate(cli), (file) => readFileSync(file, "utf8"))).toEqual([
      "changed: docs/reference.md: ownctx install › -n, --dry-run",
    ]);
  });
});
