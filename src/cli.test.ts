// A global ownctx runs the project's own copy. Each case
// starts the real `src/cli.ts` in a scratch project whose `node_modules/ownctx` is a fake copy.
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import pkg from "../package.json" with { type: "json" };
import { run } from "../test/helpers/run.ts";
import { scratch } from "../test/helpers/scratch.ts";

const REPOSITORY = fileURLToPath(new URL("../", import.meta.url));
const CLI = fileURLToPath(new URL("cli.ts", import.meta.url));
const FAKE_VERSION = "9.9.9";
// nano-spawn trims the last line break of each stream.
const LINE = `ownctx ${FAKE_VERSION}: the project's copy, node_modules/ownctx`;

// Prints its arguments and exits 3, or, chained, runs the real CLI after saying it ran: the real CLI
// would defer to this copy again but for the variable the deferred copy receives.
// The chained copy exits 4 when it starts inside a run of itself, so a missing guard fails fast.
const fakeCopy = (chain: boolean): Record<string, string> => ({
  "node_modules/ownctx/package.json": JSON.stringify({
    name: "ownctx",
    version: FAKE_VERSION,
    bin: { ownctx: "bin.mjs" },
  }),
  "node_modules/ownctx/bin.mjs": chain
    ? `if (process.env.FAKE_RAN) process.exit(4);\nprocess.env.FAKE_RAN = "1";\nconsole.log("fake ran");\nawait import(${JSON.stringify(CLI)});\n`
    : `console.log(JSON.stringify(process.argv.slice(2)));\nprocess.exit(3);\n`,
});

// Node strips no types under node_modules, where npx puts a copy: the sources as `.mjs` files, their
// `.ts` specifiers renamed, stand for the packed copy.
function asJavaScript(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    if (entry.isDirectory()) asJavaScript(source, join(to, entry.name));
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
      const code = stripTypeScriptTypes(readFileSync(source, "utf8")).replaceAll(
        /\.ts(["'])/gu,
        ".mjs$1",
      );
      writeFileSync(join(to, entry.name.replace(/\.ts$/u, ".mjs")), code);
    }
  }
}

// A self-contained running copy at `to`: its sources as JavaScript, a package.json whose bin is its cli, and
// the repository's dependencies and data linked in. Returns its cli.
function runningCopy(to: string): string {
  mkdirSync(to, { recursive: true });
  asJavaScript(join(REPOSITORY, "src"), join(to, "src"));
  writeFileSync(
    join(to, "package.json"),
    JSON.stringify({ ...pkg, bin: { ownctx: "src/cli.mjs" } }),
  );
  for (const folder of ["node_modules", "templates"])
    symlinkSync(join(REPOSITORY, folder), join(to, folder), "junction");
  return join(to, "src", "cli.mjs");
}

const manifest = (field: "dependencies" | "devDependencies" | null): string =>
  JSON.stringify({
    name: "app",
    private: true,
    ...(field === null ? {} : { [field]: { ownctx: "^0" } }),
  });

const runs = (s: Awaited<ReturnType<typeof scratch>>, cli = CLI): ReturnType<typeof run> =>
  run(process.execPath, [cli, "--version"], { cwd: s.project, env: s.env });

describe("a global ownctx in a project that declares ownctx", () => {
  it.each(["dependencies", "devDependencies"] as const)(
    "runs the project's copy in %s with the same arguments, prints one line, and exits with its code",
    async (field) => {
      await using s = await scratch({
        git: false,
        files: { "package.json": manifest(field), ...fakeCopy(false) },
      });
      const result = await run(process.execPath, [CLI, "upgrade", "--json", "-x"], {
        cwd: s.project,
        env: s.env,
      });
      expect(result).toMatchObject({
        exitCode: 3,
        stdout: `["upgrade","--json","-x"]`,
        stderr: LINE,
      });
    },
  );

  it("never defers again from the copy it ran", async () => {
    await using s = await scratch({
      git: false,
      files: { "package.json": manifest("devDependencies"), ...fakeCopy(true) },
    });
    const result = await run(process.execPath, [CLI, "--version"], { cwd: s.project, env: s.env });
    expect(result).toEqual({ exitCode: 0, stdout: `fake ran\n${pkg.version}`, stderr: LINE });
  });
});

describe("a global ownctx in a workspace member", () => {
  it("runs the copy in the workspace root's node_modules", async () => {
    await using s = await scratch({
      git: false,
      files: {
        "package.json": JSON.stringify({ name: "root", private: true, workspaces: ["member"] }),
        "member/package.json": manifest("devDependencies"),
        ...fakeCopy(false),
      },
    });
    const result = await run(process.execPath, [CLI, "--version"], {
      cwd: join(s.project, "member"),
      env: s.env,
    });
    expect(result).toEqual({
      exitCode: 3,
      stdout: `["--version"]`,
      stderr: `ownctx ${FAKE_VERSION}: the project's copy, ../node_modules/ownctx`,
    });
  });
});

describe("a running ownctx that does not defer", () => {
  it("runs the command when the project's copy has an unreadable package.json", async () => {
    await using s = await scratch({
      git: false,
      files: { "package.json": manifest("devDependencies"), ...fakeCopy(false) },
    });
    writeFileSync(join(s.project, "node_modules", "ownctx", "package.json"), "{");
    expect(await runs(s)).toEqual({ exitCode: 0, stdout: pkg.version, stderr: "" });
  });

  it("runs the command when the project declares no ownctx", async () => {
    await using s = await scratch({
      git: false,
      files: { "package.json": manifest(null), ...fakeCopy(false) },
    });
    expect(await runs(s)).toEqual({ exitCode: 0, stdout: pkg.version, stderr: "" });
  });

  it.each([["--user"], ["-u"], ["--scope", "user"], ["--scope=user"]])(
    "runs the command without deferring when %j is passed inside a project declaring ownctx",
    async (...scopeArgs) => {
      await using s = await scratch({
        git: false,
        files: { "package.json": manifest("devDependencies"), ...fakeCopy(false) },
      });
      const result = await run(process.execPath, [CLI, ...scopeArgs, "--version"], {
        cwd: s.project,
        env: s.env,
      });
      expect(result).toEqual({ exitCode: 0, stdout: pkg.version, stderr: "" });
    },
  );

  it("still defers to the project's copy when --scope project is passed", async () => {
    await using s = await scratch({
      git: false,
      files: { "package.json": manifest("devDependencies"), ...fakeCopy(false) },
    });
    const result = await run(process.execPath, [CLI, "status", "--scope", "project"], {
      cwd: s.project,
      env: s.env,
    });
    expect(result).toMatchObject({
      exitCode: 3,
      stdout: `["status","--scope","project"]`,
      stderr: LINE,
    });
  });

  it("runs the command when the copy sits in a parent folder's node_modules", async () => {
    await using s = await scratch({ git: false, files: {} });
    const outer = s.fs.getPath("outer");
    mkdirSync(join(outer, "inner"), { recursive: true });
    await s.fs.writeFile("outer/package.json", manifest("devDependencies"));
    await s.fs.writeFile("outer/inner/package.json", manifest("devDependencies"));
    mkdirSync(join(outer, "node_modules", "ownctx"), { recursive: true });
    for (const [path, content] of Object.entries(fakeCopy(false)))
      writeFileSync(join(outer, path), content);
    const result = await run(process.execPath, [CLI, "--version"], {
      cwd: join(outer, "inner"),
      env: s.env,
    });
    expect(result).toEqual({ exitCode: 0, stdout: pkg.version, stderr: "" });
  });
});

describe("a running ownctx that is the project's copy, or came from npx", () => {
  it("runs the command when the project's copy is the running one, linked", async () => {
    await using s = await scratch({
      git: false,
      files: { "package.json": manifest("devDependencies") },
    });
    const cli = runningCopy(s.fs.getPath("elsewhere/ownctx"));
    mkdirSync(join(s.project, "node_modules"));
    symlinkSync(
      s.fs.getPath("elsewhere/ownctx"),
      join(s.project, "node_modules", "ownctx"),
      "junction",
    );
    expect(await runs(s, cli)).toEqual({ exitCode: 0, stdout: pkg.version, stderr: "" });
  });

  it("runs the command when started from npx's cache", async () => {
    await using s = await scratch({
      git: false,
      files: { "package.json": manifest("devDependencies"), ...fakeCopy(false) },
    });
    const copy = s.fs.getPath("cache/_npx/0123456789abcdef/node_modules/ownctx");
    expect(await runs(s, runningCopy(copy))).toEqual({
      exitCode: 0,
      stdout: pkg.version,
      stderr: "",
    });
  });
});
