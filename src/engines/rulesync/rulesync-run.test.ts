// Which rulesync the CLI runs: the project's own copy,
// as Node resolves it under the root's or a workspace root's node_modules, the version authority; else
// a global one on PATH; and rulesync's own error, read from its JSON on stderr.
import { mkdir, symlink } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { fakeBin } from "../../../test/helpers/bin.ts";
import { recordedOutput } from "../../../test/helpers/project.ts";
import { findRulesync, type NoRulesync, type Rulesync, runRulesync } from "./rulesync-run.ts";
import { startRulesync, withRulesync } from "./rulesync-start.ts";

// Isolate PATH to `dirs` so no host rulesync copy is found.
function only(...dirs: readonly string[]): Readonly<Record<string, string>> {
  const key = Object.keys(process.env).find((name) => name.toUpperCase() === "PATH") ?? "PATH";
  return { [key]: dirs.join(delimiter) };
}

function copy(found: Rulesync | NoRulesync): Rulesync {
  if (found.origin === null) throw new Error(`no rulesync found: ${found.rejected.join("; ")}`);
  return found;
}

const prints = (version: string): string => `console.log(${JSON.stringify(version)});`;

const installed = (folder: string, version: string): Record<string, string> => ({
  [`${folder}/package.json`]: JSON.stringify({
    name: "rulesync",
    version,
    bin: { rulesync: "dist/cli/index.js" },
  }),
  [`${folder}/dist/cli/index.js`]: prints(version),
});

const VERSION = "48.1.0";
const PACKAGE = JSON.stringify({ name: "app", private: true });

describe("findRulesync, the project's copy", () => {
  it("runs the copy under the root's node_modules by path with Node, from any working folder", async () => {
    await using project = await createFixture({
      "package.json": PACKAGE,
      ...installed("node_modules/rulesync", VERSION),
    });
    await using elsewhere = await createFixture();
    const rulesync = await findRulesync(project.path, { env: only(project.getPath("no-bin")) });
    const entry = join(project.path, "node_modules", "rulesync", "dist", "cli", "index.js");
    expect(rulesync).toMatchObject({
      origin: "repo",
      version: VERSION,
      file: process.execPath,
      prefix: [entry],
    });
    const result = await startRulesync(copy(rulesync), ["--version"], { cwd: elsewhere.path });
    expect(result).toMatchObject({ ok: true, stdout: VERSION });
  });

  it("runs the seam's copy when the project holds none, and the project's own when it does", async () => {
    await using bare = await createFixture({ "package.json": PACKAGE });
    await using project = await createFixture({
      "package.json": PACKAGE,
      ...installed("node_modules/rulesync", VERSION),
    });
    const seamCopy = {
      version: "50.2.0",
      file: process.execPath,
      prefix: [],
    };
    const env = only(bare.getPath("no-bin"));
    const [seam, own] = await withRulesync({ copy: seamCopy }, () =>
      Promise.all([findRulesync(bare.path, { env }), findRulesync(project.path, { env })]),
    );
    expect(seam).toMatchObject({ origin: "seam", version: seamCopy.version });
    expect(own).toMatchObject({ origin: "repo", version: VERSION });
  });
});

describe("findRulesync, the bounds of the project's copy", () => {
  it("accepts the copy under its workspace root's node_modules", async () => {
    await using workspace = await createFixture({
      "package.json": JSON.stringify({ name: "mono", private: true, workspaces: ["packages/*"] }),
      "packages/app/package.json": PACKAGE,
      ...installed("node_modules/rulesync", VERSION),
    });
    const root = workspace.getPath("packages/app");
    const rulesync = await findRulesync(root, { env: only(workspace.getPath("no-bin")) });
    expect(rulesync).toMatchObject({ origin: "repo", version: VERSION });
  });

  // POSIX only: a symbolic link to a folder needs a privilege on Windows.
  it.skipIf(process.platform === "win32")(
    "accepts a copy linked into the root's node_modules, as pnpm and npm link do, naming the link",
    async () => {
      await using store = await createFixture(installed("rulesync", VERSION));
      await using project = await createFixture({ "package.json": PACKAGE });
      await mkdir(project.getPath("node_modules"));
      await symlink(store.getPath("rulesync"), project.getPath("node_modules/rulesync"));
      const rulesync = await findRulesync(project.path, { env: only(project.getPath("no-bin")) });
      expect(rulesync).toMatchObject({
        origin: "repo",
        said: `rulesync ${VERSION}: node_modules/rulesync`,
      });
    },
  );

  it("refuses a copy Node resolves from a parent folder that is no workspace root", async () => {
    await using parent = await createFixture({
      "app/package.json": PACKAGE,
      ...installed("node_modules/rulesync", VERSION),
    });
    const root = parent.getPath("app");
    const found = await findRulesync(root, { env: only(parent.getPath("no-bin")) });
    // The origin a fallback would hide: none, not the parent's copy.
    expect(found).toMatchObject({ origin: null, declared: false });
  });
});

describe("findRulesync, version-decoupled resolution", () => {
  it.each(["45.0.0", "50.0.0"])(
    "accepts a project copy of any valid major (%s) over a different copy on PATH",
    async (other) => {
      await using project = await createFixture({
        "package.json": PACKAGE,
        ...installed("node_modules/rulesync", other),
      });
      const bin = project.getPath("bin");
      await fakeBin(bin, "rulesync", prints(VERSION));
      const found = await findRulesync(project.path, { env: only(bin) });
      expect(found).toMatchObject({
        origin: "repo",
        version: other,
        said: `rulesync ${other}: node_modules/rulesync`,
      });
    },
  );

  it("refuses a project copy whose package.json version is not valid semver", async () => {
    await using project = await createFixture({
      "package.json": PACKAGE,
      ...installed("node_modules/rulesync", "not-a-version"),
    });
    const finding = findRulesync(project.path, { env: only(project.getPath("no-bin")) });
    await expect(finding).rejects.toMatchObject({ code: "RULESYNC_UNAVAILABLE" });
    await expect(finding).rejects.toThrow(/invalid rulesync version \(not-a-version\)/u);
  });

  it("falls back to a PATH copy of any valid major when package.json declares rulesync without node_modules", async () => {
    await using project = await createFixture({
      "package.json": JSON.stringify({ name: "app", devDependencies: { rulesync: "^45.0.0" } }),
    });
    const bin = project.getPath("bin");
    await fakeBin(bin, "rulesync", prints("50.0.0"));
    const found = await findRulesync(project.path, { env: only(bin) });
    expect(found).toMatchObject({ origin: "global", version: "50.0.0", declaredFallback: true });
  });

  it("reports declared when package.json declares rulesync and no copy is installed or on PATH", async () => {
    await using project = await createFixture({
      "package.json": JSON.stringify({ name: "app", devDependencies: { rulesync: "^45.0.0" } }),
    });
    const found = await findRulesync(project.path, { env: only(project.getPath("no-bin")) });
    expect(found).toMatchObject({ origin: null, declared: true });
  });
});

describe("findRulesync, a global copy", () => {
  it("runs a rulesync on PATH of any valid major when the project holds none", async () => {
    await using project = await createFixture({ "package.json": PACKAGE });
    const bin = project.getPath("bin");
    const file = await fakeBin(bin, "rulesync", prints("50.0.0"));
    const rulesync = await findRulesync(project.path, { env: only(bin) });
    expect(rulesync).toMatchObject({ origin: "global", version: "50.0.0", prefix: [] });
    expect(copy(rulesync).file.startsWith(file)).toBe(true);
  });

  it("passes over a copy printing no valid version, a node_modules/.bin, and one that exits non-zero, saying why", async () => {
    await using project = await createFixture({ "package.json": PACKAGE });
    const bogus = project.getPath("bogus");
    const dev = project.getPath("elsewhere/node_modules/.bin");
    const shim = project.getPath("shim");
    await fakeBin(bogus, "rulesync", prints("not-a-version"));
    await fakeBin(dev, "rulesync", prints(VERSION));
    await fakeBin(
      shim,
      "rulesync",
      'console.error("mise ERROR No version is set for shim: rulesync"); process.exit(1);',
    );
    const found = await findRulesync(project.path, { env: only(bogus, dev, shim) });
    expect(found).toEqual({
      origin: null,
      declared: false,
      rejected: [
        expect.stringMatching(/printed no version/u),
        expect.stringMatching(/exited with 1: mise ERROR No version is set/u),
      ],
    });
  });
});

describe("the dry-run JSON", () => {
  it("shows rulesync's own output as it is, with the exit code", async () => {
    const error = recordedOutput("dry-run-error.json");
    const fake: Rulesync = {
      origin: "repo",
      version: VERSION,
      file: process.execPath,
      prefix: ["-e", `process.stderr.write(${JSON.stringify(error)}); process.exitCode = 1;`],
      env: {},
      said: "",
    };
    const running = runRulesync(fake, ["generate", "--json"], { cwd: process.cwd() });
    await expect(running).rejects.toThrow(`exited with 1:\n${error.trim()}`);
    await expect(running).rejects.not.toHaveProperty("reported");
  });
});
