// Feature tests for `ownctx mode <rulesync|native> [template]`: target disambiguation, keeping
// Rulesync config/sources on `--yes` by default, and pruning retired sources only with
// `--prune`/`--force` when no other `rulesync` template remains.
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import { readAllRecords } from "../../core/record.ts";
import { CONFIG_FILE, LOCAL_CONFIG_FILE } from "../../engines/rulesync/rulesync-config.ts";
import { switchMode } from "./install-mode.ts";
import { installTemplate } from "./install-template.ts";

const SETTINGS = { template: undefined, catalogs: [] as const, community: "" };
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

function rulesyncTpl(id: string, ruleFile: string): Record<string, string> {
  return {
    "manifest.json": json({
      id,
      version: "1.0.0",
      format: "rulesync",
      ownctx: ">=0.0.0",
      variables: {},
      files: [{ source: "" }],
    }),
    [`files/rules/${ruleFile}`]: `---\nroot: true\ntargets: ["*"]\ndescription: "${id}"\n---\n# ${id}\n`,
  };
}

function rulesyncSkillTpl(id: string): Record<string, string> {
  return {
    "manifest.json": json({
      id,
      version: "1.0.0",
      format: "rulesync",
      ownctx: ">=0.0.0",
      variables: {},
      files: [{ source: "" }],
    }),
    [`files/skills/${id}-skill/SKILL.md`]: `---\nname: ${id}-skill\ndescription: "${id} skill"\ntargets: ["*"]\n---\n# ${id}\n`,
  };
}

describe("switchMode (ownctx mode)", () => {
  it("keeps .rulesync/, rulesync.jsonc, and rulesync.local.jsonc on --yes by default, and prunes only on --prune when no other rulesync template remains", async () => {
    await using tplA = await createFixture(rulesyncSkillTpl("alpha"));
    await using tplB = await createFixture(rulesyncTpl("beta", "beta.md"));
    await using env = await sandbox({});

    await installTemplate(
      env.project,
      {
        template: tplA.path,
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
    await installTemplate(
      env.project,
      {
        template: tplB.path,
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

    // 2 installed templates without target refuses off-TTY naming <template>.
    await expect(
      switchMode({
        root: env.project,
        to: "native",
        flags: { yes: true },
        out: recording(),
        settings: SETTINGS,
      }),
    ).rejects.toMatchObject({
      code: "AMBIGUOUS_TEMPLATE",
      exitCode: 2,
      message: expect.stringMatching(/<template>/u),
    });

    // Switching `alpha` to native with --prune while `beta` is still rulesync MUST NOT delete shared rulesync configs.
    const outA = recording();
    expect(
      await switchMode({
        root: env.project,
        to: "native",
        flags: { template: "alpha", yes: true, prune: true },
        out: outA,
        settings: SETTINGS,
      }),
    ).toBe(true);
    expect(readAllRecords(env.project, "0.1.0").committed?.templates["alpha"]?.mode).toBe("native");
    expect(existsSync(join(env.project, CONFIG_FILE))).toBe(true);
    expect(existsSync(join(env.project, LOCAL_CONFIG_FILE))).toBe(true);
    expect(existsSync(join(env.project, ".rulesync/rules/beta.md"))).toBe(true);

    // Switching the last rulesync template (`beta`) to native on `--yes` WITHOUT `--prune` keeps `.rulesync/` & configs by default.
    const outB = recording();
    expect(
      await switchMode({
        root: env.project,
        to: "native",
        flags: { template: "beta", yes: true },
        out: outB,
        settings: SETTINGS,
      }),
    ).toBe(true);
    expect(readAllRecords(env.project, "0.1.0").committed?.templates["beta"]?.mode).toBe("native");
    expect(existsSync(join(env.project, CONFIG_FILE))).toBe(true);
    expect(existsSync(join(env.project, LOCAL_CONFIG_FILE))).toBe(true);
    expect(existsSync(join(env.project, ".rulesync/rules/beta.md"))).toBe(true);
  }, 60_000);

  it("prunes retired .rulesync/, rulesync.jsonc, and rulesync.local.jsonc when switching the last rulesync template with --prune", async () => {
    await using tpl = await createFixture(rulesyncTpl("solo", "solo.md"));
    await using env = await sandbox({});

    await installTemplate(
      env.project,
      {
        template: tpl.path,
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

    expect(
      await switchMode({
        root: env.project,
        to: "native",
        flags: { yes: true, prune: true },
        out: recording(),
        settings: SETTINGS,
      }),
    ).toBe(true);
    expect(readAllRecords(env.project, "0.1.0").committed?.templates["solo"]?.mode).toBe("native");
    expect(existsSync(join(env.project, CONFIG_FILE))).toBe(false);
    expect(existsSync(join(env.project, LOCAL_CONFIG_FILE))).toBe(false);
    expect(existsSync(join(env.project, ".rulesync/rules/solo.md"))).toBe(false);
  }, 60_000);

  it("refuses with NO_LOCAL_HARNESS off-TTY when rulesync.local.jsonc is absent and --harness is omitted", async () => {
    await using tpl = await createFixture(rulesyncTpl("solo", "solo.md"));
    await using env = await sandbox({});

    await installTemplate(
      env.project,
      {
        template: tpl.path,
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
    unlinkSync(join(env.project, LOCAL_CONFIG_FILE));

    await expect(
      switchMode({
        root: env.project,
        to: "native",
        flags: { yes: true },
        out: recording(),
        settings: SETTINGS,
      }),
    ).rejects.toMatchObject({
      code: "NO_LOCAL_HARNESS",
      exitCode: 1,
    });
    expect(readAllRecords(env.project, "0.1.0").committed?.templates["solo"]?.mode).toBe(
      "rulesync",
    );
  }, 60_000);
});
