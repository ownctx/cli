// `ownctx render <source> --out <dir>` in process through the CLI's parser: pre-fetch output-folder
// refusals, rendering a template's sources into a missing or symlinked empty folder without touching
// the project or running rulesync, --harness/--modules/--json options, and path-traversal refusal.
import { mkdir, readdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { cli } from "../../test/helpers/in-process.ts";
import { has, read } from "../../test/helpers/project.ts";
import { sandbox } from "../../test/helpers/sandbox.ts";
import { withConfigPaths } from "../core/scope.ts";

const KIT = {
  "kit/manifest.json": JSON.stringify({
    id: "house",
    version: "2.1.0",
    format: "rulesync",
    ownctx: ">=0.0.0",
    modules: { extra: { description: "an extra rule" } },
    variables: { prefix: { type: "string" } },
    files: [{ source: "rules/{{prefix}}-house.md" }, { source: "rules/extra.md", module: "extra" }],
  }),
  "kit/files/rules/{{prefix}}-house.md":
    '---\nroot: true\ntargets: ["*"]\ndescription: "house"\n---\n# The house rule of {{prefix}}\n\nHarnesses: {% for h in ownctx.harnesses %}{{ h.id }};{% endfor %}\n',
  "kit/files/rules/extra.md": '---\ntargets: ["*"]\ndescription: "extra"\n---\n# The extra rule\n',
};

const EVIL = {
  "kit/manifest.json": JSON.stringify({
    id: "evil",
    variables: {},
    version: "1.0.0",
    format: "rulesync",
    ownctx: ">=0.0.0",
    files: [{ source: "" }],
  }),
  'kit/files/rules/{{ "..%2F..%2F..%2F" | append: "evil" | url_decode }}.md':
    '---\ntargets: ["*"]\ndescription: "evil"\n---\n# Evil\n',
};

describe("output folder refusals", () => {
  it("refuses a folder that already holds a file, writing nothing", async () => {
    await using project = await createFixture({});
    await using out = await createFixture({ "nested/keep.txt": "mine" });
    const refused = cli(project.path, [
      "render",
      "./kit",
      "--var",
      "prefix=demo",
      "--out",
      out.path,
    ]);
    await expect(refused).rejects.toThrow(/already holds a file/u);
    await expect(refused).rejects.toMatchObject({ code: "OUT_NOT_EMPTY", exitCode: 2 });
    expect(await out.exists(".rulesync")).toBe(false);
    expect(await out.readFile("nested/keep.txt", "utf8")).toBe("mine");
  });

  it("refuses a path that is a file, touching nothing", async () => {
    await using project = await createFixture({});
    await using scratch = await createFixture({});
    const out = join(scratch.path, "out");
    await writeFile(out, "mine");
    const before = await readdir(scratch.path, { recursive: true });
    const refused = cli(project.path, ["render", "./kit", "--var", "prefix=demo", "--out", out]);
    await expect(refused).rejects.toThrow(/not a folder/u);
    await expect(refused).rejects.toMatchObject({ code: "OUT_NOT_FOLDER", exitCode: 2 });
    expect(await readdir(scratch.path, { recursive: true })).toEqual(before);
  });
});

describe("happy paths and options", () => {
  it("writes the template's rulesync sources into a missing folder without touching the project or running rulesync", async () => {
    await using project = await sandbox({ files: KIT });
    const root = project.project;
    const runs: unknown[] = [];
    const out = join(root, "preview", "deep");
    const done = await cli(
      root,
      ["render", "./kit", "--var", "prefix=demo", "--out", out],
      undefined,
      {
        onRun: (run) => {
          runs.push(run);
        },
      },
    );
    expect(done.stdout()).toBe(".rulesync/rules/demo-house.md\n");
    expect(read(out, ".rulesync/rules/demo-house.md")).toContain("# The house rule of demo");
    expect(read(out, ".rulesync/rules/demo-house.md")).toContain("Harnesses: agentsmd;");
    expect(has(out, ".rulesync/rules/extra.md")).toBe(false);
    expect(has(root, ".ownctx")).toBe(false);
    expect(has(root, "rulesync.jsonc")).toBe(false);
    expect(has(out, "rulesync.jsonc")).toBe(false);
    expect(has(out, ".ownctx")).toBe(false);
    expect(runs).toEqual([]);
  });

  it("takes --harness and --modules, and prints the JSON report", async () => {
    await using project = await sandbox({ files: KIT });
    const root = project.project;
    await using out = await createFixture();
    const args = ["--var", "prefix=demo", "--harness", "claudecode,codexcli", "--modules", "extra"];
    const done = await cli(root, ["render", "./kit", ...args, "--out", out.path, "--json"]);
    expect(await out.readFile(".rulesync/rules/demo-house.md", "utf8")).toContain(
      "Harnesses: claudecode;codexcli;",
    );
    expect(await out.exists(".rulesync/rules/extra.md")).toBe(true);
    expect(done.document()).toEqual({
      ok: true,
      command: "render",
      applied: true,
      changes: [
        { kind: "create", path: ".rulesync/rules/demo-house.md" },
        { kind: "create", path: ".rulesync/rules/extra.md" },
      ],
      postWriteCommands: [],
      written: [".rulesync/rules/demo-house.md", ".rulesync/rules/extra.md"],
    });
  });

  it("writes into a symlinked empty folder", async () => {
    await using project = await sandbox({ files: KIT });
    await using scratch = await createFixture();
    const target = join(scratch.path, "target");
    const out = join(scratch.path, "out");
    await mkdir(target);
    await symlink(target, out, "dir");
    const done = await cli(project.project, [
      "render",
      "./kit",
      "--var",
      "prefix=demo",
      "--out",
      out,
    ]);
    expect(done.stdout()).toBe(".rulesync/rules/demo-house.md\n");
    expect(read(target, ".rulesync/rules/demo-house.md")).toContain("# The house rule of demo");
  });

  it("supports --scope with folder path relocation and defaults scope to user for scope: user manifests", async () => {
    const dual = {
      "dual/manifest.json": JSON.stringify({
        id: "dual",
        version: "1.0.0",
        format: "claudecode",
        scope: "both",
        files: [
          {
            source: "claude-skills/",
            path: ".claude/skills",
            when: 'ownctx.scope == "project"',
          },
          {
            source: "claude-skills/",
            path: "skills",
            when: 'ownctx.scope == "user"',
          },
        ],
      }),
      "dual/files/claude-skills/review/SKILL.md": "# Review ({{ ownctx.scope }})\n",
      "user-only/manifest.json": JSON.stringify({
        id: "user-only",
        version: "1.0.0",
        format: "claudecode",
        scope: "user",
      }),
      "user-only/files/CLAUDE.md": "Scope: {{ ownctx.scope }}\n",
      "rulesync-user/manifest.json": JSON.stringify({
        id: "rulesync-user",
        version: "1.0.0",
        format: "rulesync",
        scope: "user",
      }),
      "rulesync-user/files/rules/core.md":
        '---\nroot: true\ntargets: ["*"]\ndescription: "core"\n---\nScope: {{ ownctx.scope }}; Channel: {{ ownctx.rulesync.channel }}\n',
    };
    await using project = await sandbox({ files: dual });
    const root = project.project;

    const dualDefault = join(root, "out-dual-project");
    await cli(root, ["render", "./dual", "--out", dualDefault]);
    expect(read(dualDefault, ".claude/skills/review/SKILL.md")).toBe("# Review (project)\n");
    expect(has(dualDefault, "skills/review/SKILL.md")).toBe(false);

    const dualUser = join(root, "out-dual-user");
    await cli(root, ["render", "./dual", "--scope", "user", "--out", dualUser]);
    expect(read(dualUser, "skills/review/SKILL.md")).toBe("# Review (user)\n");
    expect(has(dualUser, ".claude/skills/review/SKILL.md")).toBe(false);

    const userDefault = join(root, "out-user-default");
    await cli(root, ["render", "./user-only", "--out", userDefault]);
    expect(read(userDefault, "CLAUDE.md")).toBe("Scope: user\n");
    expect(has(userDefault, ".ownctx")).toBe(false);

    const userOverridden = join(root, "out-user-project");
    await cli(root, ["render", "./user-only", "--scope", "project", "--out", userOverridden]);
    expect(read(userOverridden, "CLAUDE.md")).toBe("Scope: project\n");

    const rulesyncUser = join(root, "out-rulesync-user");
    await cli(root, ["render", "./rulesync-user", "--out", rulesyncUser]);
    expect(read(rulesyncUser, ".rulesync/rules/core.md")).toContain("Scope: user; Channel: global");

    const rulesyncProject = join(root, "out-rulesync-project");
    await cli(root, ["render", "./rulesync-user", "--scope", "project", "--out", rulesyncProject]);
    expect(read(rulesyncProject, ".rulesync/rules/core.md")).toContain(
      "Scope: project; Channel: repo",
    );

    // Under policy.allowedScopes: ["user"], a user-only template renders without explicit --scope,
    // while a dual/project template without --scope or explicit --scope project refuses with POLICY_VIOLATION.
    const managedFile = join(project.home, "managed.json");
    await writeFile(managedFile, JSON.stringify({ policy: { allowedScopes: ["user"] } }), "utf8");
    const managedUserOut = join(root, "out-managed-user");
    await withConfigPaths({ managedFile }, () =>
      cli(root, ["render", "./user-only", "--out", managedUserOut]),
    );
    expect(read(managedUserOut, "CLAUDE.md")).toBe("Scope: user\n");

    const managedDualOut = join(root, "out-managed-dual");
    await expect(
      withConfigPaths({ managedFile }, () =>
        cli(root, ["render", "./dual", "--out", managedDualOut]),
      ),
    ).rejects.toMatchObject({ code: "POLICY_VIOLATION", exitCode: 1 });
    expect(has(managedDualOut, ".claude/skills/review/SKILL.md")).toBe(false);

    const managedExplicitProjectOut = join(root, "out-managed-explicit-project");
    await expect(
      withConfigPaths({ managedFile }, () =>
        cli(root, [
          "render",
          "./user-only",
          "--scope",
          "project",
          "--out",
          managedExplicitProjectOut,
        ]),
      ),
    ).rejects.toMatchObject({ code: "POLICY_VIOLATION", exitCode: 1 });
    expect(has(managedExplicitProjectOut, "CLAUDE.md")).toBe(false);
  });
});

describe("path traversal refusal", () => {
  it("refuses a template file that renders outside the folder, writing nothing", async () => {
    await using project = await sandbox({ files: EVIL });
    const base = join(project.project, "a", "b", "c");
    await mkdir(base, { recursive: true });
    const out = join(base, "out");
    const refused = cli(project.project, ["render", "./kit", "--out", out]);
    await expect(refused).rejects.toMatchObject({ code: "PATH_OUTSIDE" });
    await expect(refused).rejects.toThrow(/leaves/u);
    expect(await readdir(out).catch(() => [])).toEqual([]);
    expect(has(project.project, "a/evil.md")).toBe(false);
    expect(has(project.project, "evil.md")).toBe(false);
    expect(has(base, "evil.md")).toBe(false);
    expect(has(join(base, ".."), "evil.md")).toBe(false);
  });
});
