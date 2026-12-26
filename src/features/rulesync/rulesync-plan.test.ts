// Unit tests for rulesync-plan: post-write command planning, conversion warnings, and `ran`
// reporting for both mode rulesync and mode native runs that invoke rulesync.
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { openTree } from "../../core/tree.ts";
import type { Rulesync } from "../../engines/rulesync/rulesync-run.ts";
import {
  noteConversionWarnings,
  noteRun,
  withRulesync,
} from "../../engines/rulesync/rulesync-start.ts";
import { applyPlan } from "../plan/plan.ts";
import { rulesyncPostWrite, rulesyncFilesToCommit } from "./rulesync-plan.ts";

const FAKE_RULESYNC: Rulesync = {
  origin: "seam",
  version: "48.1.0",
  file: "rulesync",
  prefix: [],
  env: {},
  said: "rulesync 48.1.0 (project)",
};

describe("rulesyncPostWrite", () => {
  it("plans retirement, generate, and gitignore commands in mode rulesync at a git repository root", async () => {
    await using project = await sandbox({});
    const tree = await openTree(project.project);
    const out = recording();
    const postWrite = rulesyncPostWrite({
      root: project.project,
      tree,
      answers: {
        mode: "rulesync",
        channel: "repo",
        generated: "ignore",
        harnesses: ["claudecode"],
        modules: [],
        variables: {},
      },
      rulesync: FAKE_RULESYNC,
      retired: { targets: ["cursor"], features: ["rules", "skills"] },
    });

    const commands = await postWrite.commands(out);
    expect(commands).toEqual([
      "rulesync generate --retire-targets cursor --features rules,skills",
      "rulesync generate",
      "rulesync gitignore",
    ]);
  });

  it("skips rulesync gitignore outside a git repository silently, and warns when inside a git subfolder", async () => {
    await using nonGit = await createFixture({});
    const nonGitTree = await openTree(nonGit.path);
    const nonGitOut = recording(true);
    const nonGitPostWrite = rulesyncPostWrite({
      root: nonGit.path,
      tree: nonGitTree,
      answers: {
        mode: "rulesync",
        channel: "repo",
        generated: "ignore",
        harnesses: ["claudecode"],
        modules: [],
        variables: {},
      },
      rulesync: FAKE_RULESYNC,
    });
    expect(await nonGitPostWrite.commands(nonGitOut)).toEqual(["rulesync generate"]);
    expect(nonGitOut.warnings()).toEqual([]);

    await using repo = await sandbox({});
    const sub = join(repo.project, "packages", "app");
    mkdirSync(sub, { recursive: true });
    const subTree = await openTree(sub);
    const subOut = recording(true);
    const subPostWrite = rulesyncPostWrite({
      root: sub,
      tree: subTree,
      answers: {
        mode: "rulesync",
        channel: "repo",
        generated: "ignore",
        harnesses: ["antigravity-cli"],
        modules: [],
        variables: {},
      },
      rulesync: FAKE_RULESYNC,
    });
    expect(await subPostWrite.commands(subOut)).toEqual(["rulesync generate"]);
    expect(await subPostWrite.commands(subOut)).toEqual(["rulesync generate"]);
    const rebuiltPostWrite = rulesyncPostWrite({
      root: sub,
      tree: subTree,
      answers: {
        mode: "rulesync",
        channel: "repo",
        generated: "ignore",
        harnesses: ["antigravity-cli"],
        modules: [],
        variables: {},
      },
      rulesync: FAKE_RULESYNC,
    });
    expect(await rebuiltPostWrite.commands(subOut)).toEqual(["rulesync generate"]);
    expect(subOut.warnings()).toEqual([
      expect.stringMatching(/not at its root; skipping rulesync gitignore/u),
    ]);
  });

  it("plans only `rulesync generate --json` in user scope, skipping --retire-targets and gitignore without warnings", async () => {
    await using project = await createFixture({});
    const tree = await openTree(project.path);
    const out = recording(true);
    const postWrite = rulesyncPostWrite({
      root: project.path,
      tree,
      answers: {
        mode: "rulesync",
        channel: "global",
        generated: "ignore",
        harnesses: ["antigravity-cli"],
        modules: [],
        variables: {},
      },
      rulesync: FAKE_RULESYNC,
      retired: { targets: ["cursor"], features: ["rules", "skills"] },
      scope: "user",
    });

    const commands = await postWrite.commands(out);
    expect(commands).toEqual(["rulesync generate --json"]);
    expect(out.warnings()).toEqual([]);
  });

  it("preserves ran and conversion warnings on native-mode runs without post-write commands", async () => {
    await using project = await createFixture({});
    const tree = await openTree(project.path);
    tree.write("AGENTS.md", "# Converted\n");
    const out = recording(true);

    const applied = await withRulesync({}, async () => {
      noteRun({
        version: "48.1.0",
        said: "rulesync 48.1.0 (project)",
        args: ["--version"],
      });
      noteRun({
        version: "48.1.0",
        said: "rulesync 48.1.0 (project)",
        args: ["import", "--targets", "claudecode"],
      });
      noteConversionWarnings(["skipped unsupported key"]);
      return applyPlan(out, {
        root: project.path,
        tree,
        flags: { yes: true, json: true },
        postWrite: rulesyncPostWrite({
          root: project.path,
          tree,
          answers: {
            mode: "native",
            harnesses: ["codexcli"],
            modules: [],
            variables: {},
          },
          rulesync: FAKE_RULESYNC,
          conversion: { from: "claudecode", to: "codexcli" },
        }),
      });
    });

    expect(applied).toBe(true);
    expect(out.document()).toEqual({
      ok: true,
      command: "ownctx",
      applied: true,
      changes: [{ kind: "create", path: "AGENTS.md" }],
      postWriteCommands: [],
      warnings: [
        "Warning: rulesync converts this claudecode template into codexcli's own files; a conversion between formats may lose features.\nrulesync import warned: skipped unsupported key",
      ],
      ran: [{ name: "rulesync", version: "48.1.0" }],
      written: ["AGENTS.md"],
    });
  });

  it("notes ran rulesync versions on stderr in human mode", async () => {
    await using project = await createFixture({});
    const tree = await openTree(project.path);
    const out = recording(false);
    withRulesync({}, () => {
      noteRun({
        version: "48.1.0",
        said: "rulesync 48.1.0 (project)",
        args: ["generate"],
      });
      const postWrite = rulesyncPostWrite({
        root: project.path,
        tree,
        answers: {
          mode: "native",
          harnesses: ["claudecode"],
          modules: [],
          variables: {},
        },
        rulesync: FAKE_RULESYNC,
      });
      expect(postWrite.ran(out)).toEqual([{ name: "rulesync", version: "48.1.0" }]);
    });
    expect(out.stderr()).toBe("Ran rulesync 48.1.0 (project)\n");
  });
});

describe("rulesyncFilesToCommit", () => {
  it("lists .rulesync/ and rulesync.jsonc without .gitignore in ignore mode, or with generated harness files in commit mode", () => {
    expect(rulesyncFilesToCommit(".ownctx/record.json, .ownctx/base.json", true)).toBe(
      ".rulesync/, rulesync.jsonc, and .ownctx/record.json, .ownctx/base.json",
    );
    expect(rulesyncFilesToCommit(".ownctx/record.json, .ownctx/base.json", false)).toBe(
      ".rulesync/, rulesync.jsonc, .ownctx/record.json, .ownctx/base.json, and the generated harness files",
    );
  });
});
