// A project's stack (in-process unit tests using `DetectOptions.stop` and real `git rev-parse`
// walk-up boundary); agent files live in detect-agents.test.ts, and template variable folders in
// detect-folders.test.ts.
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { scratch } from "../../../test/helpers/scratch.ts";
import { type UnitFiles, unitFixture } from "../../../test/helpers/unit-fixture.ts";
import { detect } from "./detect.ts";

async function detectIn(files: UnitFiles, folder = "") {
  await using fixture = await unitFixture({ files });
  return await detect(join(fixture.project, folder), { stop: fixture.project });
}

describe("a JS project", () => {
  it("names the package manager from a lockfile with its run, install, and exec commands", async () => {
    const report = await detectIn({
      "package.json": '{ "name": "app" }',
      "pnpm-lock.yaml": "lockfileVersion: 9\n",
    });
    expect(report.packageManager).toEqual({
      name: "pnpm",
      agent: "pnpm",
      run: "pnpm run <script>",
      install: "pnpm i",
      exec: "pnpm dlx <package>",
    });
    expect(report.lockfiles).toEqual(["pnpm-lock.yaml"]);
  });

  it("names it from devEngines.packageManager", async () => {
    const report = await detectIn({
      "package.json":
        '{ "devEngines": { "packageManager": { "name": "bun", "version": "1.2.0" } } }',
    });
    expect(report.packageManager).toMatchObject({ name: "bun", install: "bun install" });
  });

  it("lists every lockfile found when there are several", async () => {
    const report = await detectIn({
      "package.json": "{}",
      "package-lock.json": "{}",
      "pnpm-lock.yaml": "",
      "uv.lock": "",
    });
    expect(report.lockfiles).toEqual(["package-lock.json", "pnpm-lock.yaml", "uv.lock"]);
    expect(report.packageManager).not.toBeNull();
  });

  it("lists the package.json scripts as a runner", async () => {
    const report = await detectIn({
      "package.json": '{ "scripts": { "test": "x", "lint": "y" } }',
    });
    expect(report.runners).toEqual(["package.json scripts (test, lint)"]);
  });

  it("bounds lockfile walk-up to options.stop without spawning git", async () => {
    await using fixture = await unitFixture({
      files: {
        "pnpm-lock.yaml": "",
        "packages/app/package.json": "{}",
      },
    });
    await fixture.fs.writeFile("yarn.lock", "");
    const report = await detect(join(fixture.project, "packages/app"), {
      stop: fixture.project,
    });
    expect(report.packageManager?.name).toBe("pnpm");
    expect(report.lockfiles).toEqual(["../../pnpm-lock.yaml"]);
  });
});

describe("other stacks, JS and Cargo workspaces", () => {
  it("lists the JS monorepo's workspaces: pnpm-workspace, package.json, nx, turbo", async () => {
    const report = await detectIn({
      "package.json": '{ "workspaces": ["apps/*", "libs/*"] }',
      "pnpm-workspace.yaml": "packages:\n  - 'packages/*'\n  - '!packages/legacy'\n",
      "nx.json": "{}",
      "turbo.json": "{}",
    });
    expect(report.workspaces).toEqual([
      { kind: "pnpm", file: "pnpm-workspace.yaml", members: ["packages/*", "!packages/legacy"] },
      { kind: "npm", file: "package.json", members: ["apps/*", "libs/*"] },
      { kind: "nx", file: "nx.json", members: [] },
      { kind: "turbo", file: "turbo.json", members: [] },
    ]);
    expect(report.runners).toEqual(["turbo.json", "nx.json"]);
  });

  it("reads a package.json workspaces object", async () => {
    const report = await detectIn({
      "package.json": '{ "workspaces": { "packages": ["packages/*"] } }',
    });
    expect(report.workspaces).toEqual([
      { kind: "npm", file: "package.json", members: ["packages/*"] },
    ]);
  });

  it("lists a Cargo workspace from the parsed manifest", async () => {
    const report = await detectIn({
      "Cargo.toml": '[workspace]\nmembers = ["crates/a", "crates/*"]\n',
      "Cargo.lock": "",
    });
    expect(report.workspaces).toEqual([
      { kind: "cargo", file: "Cargo.toml", members: ["crates/a", "crates/*"] },
    ]);
    expect(report.manifests).toEqual(["Cargo.toml"]);
    expect(report.lockfiles).toEqual(["Cargo.lock"]);
  });

  it("lists no Cargo workspace for a plain crate", async () => {
    const plain = await detectIn({ "Cargo.toml": '[package]\nname = "x"\n' });
    expect(plain.workspaces).toEqual([]);
  });
});

describe("other stacks, python and go", () => {
  it("lists a uv workspace from pyproject.toml, with mise tasks, a Taskfile, and git hooks (python)", async () => {
    const report = await detectIn({
      "pyproject.toml":
        '[project]\nname = "x"\n[tool.uv.workspace]\nmembers = ["packages/*"]\nexclude = ["packages/old"]\n',
      "uv.lock": "",
      "mise.toml": '[tasks.test]\nrun = "pytest"\n[tasks.lint]\nrun = "ruff check"\n',
      "Taskfile.yml":
        "version: '3'\ntasks:\n  build:\n    cmds: [echo]\n  fmt:\n    cmds: [echo]\n",
      ".pre-commit-config.yaml": "repos: []\n",
      "noxfile.py": "",
    });
    expect(report.workspaces).toEqual([
      { kind: "uv", file: "pyproject.toml", members: ["packages/*"] },
    ]);
    expect(report.manifests).toEqual(["pyproject.toml"]);
    expect(report.lockfiles).toEqual(["uv.lock"]);
    expect(report.mise).toEqual({ file: "mise.toml", tasks: ["test", "lint"] });
    expect(report.taskfile).toEqual({ file: "Taskfile.yml", tasks: ["build", "fmt"] });
    expect(report.runners).toEqual(["Taskfile.yml", "mise.toml", "noxfile.py"]);
    expect(report.gitHooks).toEqual([".pre-commit-config.yaml"]);
  });

  it("lists Go, CI, and the Makefile (go)", async () => {
    const report = await detectIn({
      "go.mod": "module x\n",
      "go.sum": "",
      "go.work": "go 1.22\n",
      Makefile: "test:\n",
      ".github/workflows/ci.yml": "on: push\n",
      ".github/workflows/release.yaml": "on: push\n",
      ".github/workflows/notes.md": "",
      ".gitlab-ci.yml": "",
      "app.csproj": "",
    });
    expect(report.manifests).toEqual(["go.mod", "app.csproj"]);
    expect(report.lockfiles).toEqual(["go.sum"]);
    expect(report.workspaces).toEqual([{ kind: "go", file: "go.work", members: [] }]);
    expect(report.runners).toEqual(["Makefile"]);
    expect(report.ci).toEqual([
      ".github/workflows/ci.yml",
      ".github/workflows/release.yaml",
      ".gitlab-ci.yml",
    ]);
  });
});

describe("other stacks, git hooks", () => {
  it("lists git hook files: husky and lefthook", async () => {
    const report = await detectIn({
      ".husky/pre-commit": "npm test\n",
      ".husky/_/husky.sh": "",
      "lefthook.yml": "",
    });
    expect(report.gitHooks).toEqual([".husky/pre-commit", "lefthook.yml"]);
  });
});

describe("a JS project, how far it looks", () => {
  it("looks up to the git top level, from a subfolder", async () => {
    await using project = await scratch({
      files: {
        "pnpm-lock.yaml": "",
        "packages/app/package.json": "{}",
      },
    });
    const report = await detect(join(project.project, "packages/app"), { env: project.env });
    expect(report.packageManager?.name).toBe("pnpm");
    expect(report.lockfiles).toEqual(["../../pnpm-lock.yaml"]);
  });

  it("looks no higher than the git top level", async () => {
    await using project = await scratch({ files: { "package.json": "{}" } });
    await project.fs.writeFile("pnpm-lock.yaml", "");
    const report = await detect(project.project, { env: project.env });
    expect(report.packageManager).toBeNull();
    expect(report.lockfiles).toEqual([]);
  });

  it("looks no higher than the project outside a git repository", async () => {
    await using project = await scratch({ files: { "app/package.json": "{}" }, git: false });
    await project.fs.writeFile("pnpm-lock.yaml", "");
    const report = await detect(join(project.project, "app"), { env: project.env });
    expect(report.packageManager).toBeNull();
  });
});
