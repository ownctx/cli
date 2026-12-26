// Feature tests for dedicated `ownctx local`: harness-neutral rulesync.local.jsonc management,
// untouched committed files and tracked .gitignore, switched-away copy cleanup, native shared JSON
// preservation, and user-scope / non-ignore refusals.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import { readJsonc } from "../../core/jsonc.ts";
import { baseFile, RECORD_FILE } from "../../core/schemas/record-schema.ts";
import { CONFIG_FILE, LOCAL_CONFIG_FILE } from "../../engines/rulesync/rulesync-config.ts";
import { configureLocal } from "./install-local.ts";
import { installTemplate } from "./install-template.ts";

const SETTINGS = { template: undefined, catalogs: [] as const, community: "" };
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

describe("configureLocal (ownctx local)", () => {
  it("refuses in user scope, without records, or without a rulesync + ignore installation", async () => {
    await using empty = await createFixture({});
    await expect(
      configureLocal(empty.path, { scope: "user", harnesses: ["cursor"], yes: true }, recording()),
    ).rejects.toMatchObject({ code: "LOCAL_IN_USER_SCOPE", exitCode: 2 });

    await expect(
      configureLocal(empty.path, { harnesses: ["cursor"], yes: true }, recording()),
    ).rejects.toMatchObject({ code: "NO_RECORD", exitCode: 1 });

    await using natTpl = await createFixture({
      "manifest.json": json({
        id: "nat",
        version: "1.0.0",
        format: "claudecode",
        ownctx: ">=0.0.0",
        variables: {},
        files: [{ source: "" }],
      }),
      "files/CLAUDE.md": "# Native\n",
    });
    await installTemplate(
      empty.path,
      { template: natTpl.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );
    await expect(
      configureLocal(empty.path, { harnesses: ["cursor"], yes: true }, recording()),
    ).rejects.toMatchObject({ code: "LOCAL_NEEDS_IGNORE", exitCode: 1 });
  });

  it("writes rulesync.local.jsonc without modifying committed files or tracked .gitignore, and cleans switched-away local copies", async () => {
    await using rsTpl = await createFixture({
      "manifest.json": json({
        id: "rs-local",
        version: "1.0.0",
        format: "rulesync",
        ownctx: ">=0.0.0",
        variables: {},
        files: [{ source: "" }],
      }),
      "files/rules/core.md": '---\nroot: true\ntargets: ["*"]\ndescription: "core"\n---\n# Core\n',
    });
    await using env = await sandbox({
      files: { ".gitignore": "node_modules/\n" },
    });

    await installTemplate(
      env.project,
      {
        template: rsTpl.path,
        mode: "rulesync",
        rulesyncInstall: "global",
        generated: "ignore",
        harness: ["claudecode"],
        yes: true,
        trust: true,
      },
      recording(),
      SETTINGS,
    );

    const recordBefore = readFileSync(join(env.project, RECORD_FILE), "utf8");
    const baseBefore = readFileSync(join(env.project, baseFile("rs-local")), "utf8");
    const configBefore = readFileSync(join(env.project, CONFIG_FILE), "utf8");
    const gitignoreBefore = readFileSync(join(env.project, ".gitignore"), "utf8");
    expect(existsSync(join(env.project, "CLAUDE.md"))).toBe(true);

    const result = await configureLocal(
      env.project,
      { harnesses: ["cursor"], yes: true },
      recording(),
    );

    expect(result).toEqual({ applied: true, targets: ["cursor"] });
    expect(readFileSync(join(env.project, RECORD_FILE), "utf8")).toBe(recordBefore);
    expect(readFileSync(join(env.project, baseFile("rs-local")), "utf8")).toBe(baseBefore);
    expect(readFileSync(join(env.project, CONFIG_FILE), "utf8")).toBe(configBefore);
    expect(readFileSync(join(env.project, ".gitignore"), "utf8")).toBe(gitignoreBefore);
    expect(
      readJsonc(readFileSync(join(env.project, LOCAL_CONFIG_FILE), "utf8"), LOCAL_CONFIG_FILE),
    ).toEqual({
      targets: ["cursor"],
      gitignoreDestination: "gitexclude",
    });
    // Unmodified copy of switched-away claudecode harness was cleaned.
    expect(existsSync(join(env.project, "CLAUDE.md"))).toBe(false);
  }, 60_000);
});
