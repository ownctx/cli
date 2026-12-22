import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import spawn from "nano-spawn";
import * as v from "valibot";
import { describe, expect, inject, it } from "vite-plus/test";
import { FIXTURE_TEMPLATE } from "../helpers/fixture-template.ts";
import { NODE_FLOOR, refusingNode } from "../helpers/nodes.ts";
import { read, TESTED_MAJOR } from "../helpers/project.ts";
import { RECORD, RECORD_LOCAL, v3RecordedIn } from "../helpers/record.ts";
import { ownctx, run } from "./helpers/run.ts";
import { scratch } from "./helpers/scratch.ts";
import { outsideSpecifiers } from "./helpers/specifiers.ts";

const { files, packageDir, repository } = inject("ownctx");
const cli = join(packageDir, "dist", "cli.mjs");

const manifest = v.parse(
  v.object({
    version: v.string(),
    engines: v.object({ node: v.string() }),
  }),
  JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")),
);

const Version = v.object({ version: v.string() });

const built = new Map(
  readdirSync(join(packageDir, "dist"))
    .filter((name) => name.endsWith(".mjs"))
    .map((name) => [name, readFileSync(join(packageDir, "dist", name), "utf8")]),
);

function captures(text: string, pattern: Readonly<RegExp>): string[] {
  const found: string[] = [];
  for (const [, capture] of text.matchAll(pattern)) {
    if (capture !== undefined) found.push(capture);
  }
  return found;
}

function externalImports(): string[] {
  const external: string[] = [];
  for (const [name, text] of built) {
    for (const value of outsideSpecifiers(text, name)) external.push(`${name}: ${value}`);
  }
  return external;
}

function noticed(): string[] {
  const notice = readFileSync(join(packageDir, "dist", "THIRD-PARTY-LICENSES.md"), "utf8");
  return captures(notice, /^## (.+@[^@\s]+)$/gmu).toSorted();
}

// The bundler heads each inlined module with `// node_modules/<package>/<file>`; a nested
// `node_modules/` holds a pinned dependency whose last segment names the package.
function bundledFolders(): string[] {
  const folders = [...built.values()].flatMap((text) =>
    captures(text, /^\/\/ (node_modules\/(?:.*\/node_modules\/)?(?:@[^/]+\/)?[^/]+)\//gmu),
  );
  return [...new Set(folders)];
}

function bundled(): string[] {
  const packages = bundledFolders().map((folder) => {
    const name = folder.slice(folder.lastIndexOf("node_modules/") + "node_modules/".length);
    const { version } = v.parse(
      Version,
      JSON.parse(readFileSync(join(repository, folder, "package.json"), "utf8")),
    );
    return `${name}@${version}`;
  });
  return [...new Set(packages)].toSorted();
}

async function trackedProduct(): Promise<string[]> {
  const roots = ["schemas", "docs/templates", "CHANGELOG.md"];
  const { stdout } = await spawn("git", ["ls-files", "--", ...roots], { cwd: repository });
  return stdout.split("\n").filter((path) => path !== "");
}

describe("the tarball", () => {
  it("holds the built CLI, the notice, and every tracked product file while excluding repo docs, templates, and assets", async () => {
    expect(files).toEqual(
      expect.arrayContaining(["package.json", "dist/cli.mjs", "dist/THIRD-PARTY-LICENSES.md"]),
    );
    const tracked = await trackedProduct();
    expect(tracked).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^schemas\//u),
        expect.stringMatching(/^docs\/templates\//u),
        "CHANGELOG.md",
      ]),
    );
    expect(tracked.filter((path) => !files.includes(path))).toEqual([]);
    expect(files.some((path) => path.startsWith("templates/"))).toBe(false);
    expect(files.some((path) => /^docs\/[^/]+\.md$/u.test(path))).toBe(false);
    expect(files.some((path) => path.startsWith("assets/"))).toBe(false);
    expect(files.some((path) => path.startsWith("adapters/"))).toBe(false);
  });

  it("names every bundled package in the notice at its version, and only those", () => {
    const inlined = bundled();
    expect(inlined.length).toBeGreaterThan(0);
    expect(noticed()).toEqual(inlined);
  });

  it("imports only relative paths and node: built-ins", () => {
    expect(externalImports()).toEqual([]);
  });

  // A floor under a bundled package's or rulesync's own would let a host's Node break them unseen.
  it("sets a Node floor every bundled package and rulesync accept", () => {
    const folders = [...bundledFolders(), "node_modules/rulesync"];
    expect(refusingNode(repository, folders, NODE_FLOOR)).toEqual([]);
  });
});

describe("the installed tarball runs alone", () => {
  it("runs install, status, gitignored coexistence, uninstall, and detach on the packed binary", async () => {
    await using project = await scratch({ files: { "go.mod": "module x\n" } });
    const installed = await ownctx(["install", FIXTURE_TEMPLATE, "--trust", "--yes"], {
      cwd: project.project,
      env: project.env,
    });
    expect(installed.exitCode).toBe(0);
    // The project holds no copy: the installed bin runs the global one on PATH, the repository's
    // (test/helpers/env.ts), by its path, which Windows spells with PATHEXT's extension: `.CMD` there.
    const exact = `${String(TESTED_MAJOR)}\\.\\d+\\.\\d+`;
    expect(installed.stderr).toMatch(
      new RegExp(
        `^Ran rulesync ${exact}: .+[/\\\\]rulesync-bin[/\\\\]rulesync(?:\\.cmd|\\.CMD)?$`,
        "mu",
      ),
    );
    expect(readdirSync(project.project)).toEqual(
      expect.arrayContaining([
        ".ownctx",
        "rulesync.jsonc",
        "rulesync.local.jsonc",
        ".rulesync",
        "AGENTS.md",
      ]),
    );
    expect(v3RecordedIn(project.project)).toMatchObject({
      templates: { fixture: { mode: "rulesync" } },
    });

    const beforeStatus = await ownctx(["status", "--json"], {
      cwd: project.project,
      env: project.env,
    });
    expect(beforeStatus.exitCode).toBe(0);
    expect(JSON.parse(beforeStatus.stdout)).toMatchObject({
      ok: true,
      command: "status",
      report: {
        ok: true,
        initialized: true,
        templates: [expect.objectContaining({ id: "fixture", persistence: "committed" })],
        issues: [],
      },
    });

    // Coexist a personal gitignored native template beside committed `fixture`.
    const personalDir = join(project.home, "personal-kit");
    mkdirSync(join(personalDir, "files", ".claude", "rules"), { recursive: true });
    writeFileSync(
      join(personalDir, "manifest.json"),
      JSON.stringify({
        id: "personal-kit",
        version: "1.0.0",
        format: "claudecode",
        files: [{ source: ".claude/rules/personal-kit.md" }],
      }),
    );
    writeFileSync(
      join(personalDir, "files", ".claude", "rules", "personal-kit.md"),
      "# Personal kit\n",
    );
    await spawn("git", ["init", "-b", "main"], { cwd: personalDir, env: project.env });
    await spawn("git", ["add", "."], { cwd: personalDir, env: project.env });
    await spawn("git", ["commit", "-m", "init"], { cwd: personalDir, env: project.env });

    const personalInstall = await ownctx(
      ["install", pathToFileURL(personalDir).href, "--gitignored", "--trust", "--yes"],
      {
        cwd: project.project,
        env: project.env,
      },
    );
    expect(personalInstall.exitCode).toBe(0);
    expect(v3RecordedIn(project.project, RECORD_LOCAL)).toMatchObject({
      templates: {
        "personal-kit": {
          mode: "native",
          harnesses: ["claudecode"],
        },
      },
    });
    expect(Object.keys(v3RecordedIn(project.project, RECORD).templates)).toEqual(["fixture"]);
    expect(existsSync(join(project.project, ".ownctx/bases/personal-kit.json"))).toBe(true);
    expect(read(project.project, ".git/info/exclude")).toContain("# Generated by ownctx");

    const uninstalled = await ownctx(["uninstall", "personal-kit", "--yes"], {
      cwd: project.project,
      env: project.env,
    });
    expect(uninstalled.exitCode).toBe(0);
    expect(existsSync(join(project.project, RECORD_LOCAL))).toBe(false);
    expect(existsSync(join(project.project, ".ownctx/bases/personal-kit.json"))).toBe(false);
    expect(Object.keys(v3RecordedIn(project.project, RECORD).templates)).toEqual(["fixture"]);

    const detached = await ownctx(["detach", "fixture", "--yes"], {
      cwd: project.project,
      env: project.env,
    });
    expect(detached.exitCode).toBe(0);
    expect(existsSync(join(project.project, RECORD))).toBe(false);
    expect(existsSync(join(project.project, ".rulesync"))).toBe(true);
    expect(existsSync(join(project.project, "AGENTS.md"))).toBe(true);
  });

  it("validates a template and reads authoring docs and schemas from the packed tarball", async () => {
    await using project = await scratch({ git: false });
    const cleanTemplate = join(project.home, "clean-kit");
    mkdirSync(join(cleanTemplate, "files"), { recursive: true });
    writeFileSync(
      join(cleanTemplate, "manifest.json"),
      JSON.stringify({
        id: "clean-kit",
        version: "1.0.0",
        format: "claudecode",
        files: [{ source: "CLAUDE.md" }],
      }),
    );
    writeFileSync(join(cleanTemplate, "files", "CLAUDE.md"), "# Clean kit\n");
    const validated = await ownctx(["validate", cleanTemplate, "--strict", "--json"], {
      cwd: project.project,
      env: project.env,
    });
    expect(validated.exitCode).toBe(0);
    expect(JSON.parse(validated.stdout)).toMatchObject({
      ok: true,
      command: "validate",
      report: { valid: true, strict: true, diagnostics: [] },
    });

    const doc = await ownctx(["docs", "authoring"], { cwd: project.project, env: project.env });
    expect(doc.exitCode).toBe(0);
    expect(doc.stdout).toMatch(/^# /mu);

    const schemas = await Promise.all(
      (
        [
          ["manifest", "format"],
          ["config", "officialCatalog"],
          ["managed", "policy"],
        ] as const
      ).map(async ([name, key]) => ({
        key,
        result: await ownctx(["docs", "schema", name], { cwd: project.project, env: project.env }),
      })),
    );
    for (const { key, result } of schemas) {
      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({
        type: "object",
        properties: { [key]: expect.any(Object) },
      });
    }
  });
});

const BELOW_FLOOR = "24.14.9";
// Simulates running below NODE_FLOOR without downloading external Node binaries.
const BELOW_FLOOR_PRELOAD = `Object.defineProperty(process.versions, "node", { value: ${JSON.stringify(BELOW_FLOOR)}, configurable: true });\n`;

describe("the Node floor", () => {
  it("exits 1 below engines.node, naming the floor, before loading commands", async () => {
    await using project = await scratch({ git: false });
    const preload = join(project.fs.path, "below-floor.mjs");
    writeFileSync(preload, BELOW_FLOOR_PRELOAD);
    const result = await run(
      process.execPath,
      ["--import", pathToFileURL(preload).href, cli, "--version"],
      {
        cwd: project.project,
        env: project.env,
      },
    );
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe(
      `ownctx needs Node ${manifest.engines.node}; this is Node ${BELOW_FLOOR}.`,
    );
    expect(result.stdout).toBe("");
  });

  it("exits 0 printing package.json version on the current Node", async () => {
    await using project = await scratch({ git: false });
    const result = await run(process.execPath, [cli, "--version"], {
      cwd: project.project,
      env: project.env,
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toBe(manifest.version);
    expect(result.stderr).toBe("");
  });
});
