// Exit codes, nested subcommand tracking, non-interactive missing-flag guidance, and unified
// `--diff --json` / stderr-warning stream hygiene through `main`.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { terminal } from "../../test/helpers/in-process.ts";
import { has } from "../../test/helpers/project.ts";
import { sandbox } from "../../test/helpers/sandbox.ts";
import { main } from "./program.ts";

async function ownctx(args: readonly string[], cwd?: string) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });
  onTestFinished(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });
  const back = process.cwd();
  if (cwd !== undefined) process.chdir(cwd);
  try {
    await main(["node", "ownctx", ...args]);
  } finally {
    if (cwd !== undefined) process.chdir(back);
  }
  return { exitCode: process.exitCode, stdout: stdout.join(""), stderr: stderr.join("") };
}

const NATIVE_PACK = {
  "pack/manifest.json": JSON.stringify({
    id: "pack",
    version: "1.0.0",
    format: "claudecode",
    files: [{ source: "CLAUDE.md" }],
  }),
  "pack/files/CLAUDE.md": "# Pack rule\n",
};

describe("exit codes and help grouping", () => {
  it.each([
    [["--help"], 0],
    [["--version"], 0],
    [["install", "--help"], 0],
    [["init", "--help"], 0],
    [["module", "--help"], 0],
    [["docs", "--help"], 0],
    // One row per kind of invalid usage: unknown command, unknown option, missing arg, conflicting flags.
    [["nope"], 2],
    [["install", "--nope"], 2],
    [["module", "add"], 2],
    [["module", "add", "specs", "--nope"], 2],
    [["docs", "schema", "--nope"], 2],
    [["install", "--var", "x"], 2],
    [["install", "-u", "--scope", "project"], 2],
  ] as const)("ownctx %j exits %i", async (args, code) => {
    const result = await ownctx(args);
    expect(result.exitCode).toBe(code);
    expect(result.stderr).not.toContain("    at ");
  });

  it("prints grouped help sections on stdout with stderr empty", async () => {
    const result = await ownctx(["--help"]);
    expect(result.stdout).toContain("Template Lifecycle:");
    expect(result.stdout).toContain("Configuration & Modules:");
    expect(result.stdout).toContain("Authoring & Diagnostics:");
    expect(result.stdout).toContain("Examples:");
    expect(result.stderr).toBe("");
  });
});

const DOCS_URL_RE =
  /^Docs:\n  (https:\/\/github\.com\/ownctx\/cli\/blob\/main\/docs\/([^\s#]+)(?:#([^\s]+))?)$/mu;

const headingSlugsOf = (markdown: string): Set<string> => {
  const slugs = new Set<string>();
  for (const line of markdown.split("\n")) {
    const match = /^#+\s+(.+)$/u.exec(line);
    if (match?.[1] === undefined) continue;
    const slug = match[1]
      .trim()
      .toLowerCase()
      .replace(/[^\w\s-]/gu, "")
      .replace(/\s+/gu, "-");
    slugs.add(slug);
  }
  return slugs;
};

describe("help Docs: URLs resolve to existing docs files and anchors", () => {
  it.each([
    ["root", ["--help"]],
    ["install", ["install", "--help"]],
    ["upgrade", ["upgrade", "--help"]],
    ["uninstall", ["uninstall", "--help"]],
    ["detach", ["detach", "--help"]],
    ["status", ["status", "--help"]],
    ["templates", ["templates", "--help"]],
    ["module", ["module", "--help"]],
    ["mode", ["mode", "--help"]],
    ["local", ["local", "--help"]],
    ["persist", ["persist", "--help"]],
    ["reconfigure", ["reconfigure", "--help"]],
    ["render", ["render", "--help"]],
    ["validate", ["validate", "--help"]],
    ["docs", ["docs", "--help"]],
  ] as const)("%s --help emits a verified GitHub docs URL", async (_label, args) => {
    const result = await ownctx(args);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain("Examples:");
    const match = DOCS_URL_RE.exec(result.stdout);
    expect(match, `expected Docs: URL in:\n${result.stdout}`).not.toBeNull();
    const docPath = match?.[2] ?? "";
    const anchor = match?.[3];
    const filePath = resolve("docs", docPath);
    expect(existsSync(filePath), `missing doc file: ${filePath}`).toBe(true);
    const hasAnchor =
      anchor === undefined || headingSlugsOf(readFileSync(filePath, "utf8")).has(anchor);
    expect(hasAnchor, `missing anchor #${anchor ?? ""} in ${docPath}`).toBe(true);
  });
});

describe("the command a usage error names", () => {
  it.each([
    [["install", "--json", "--nope"], "install"],
    [["module", "add", "--json", "--nope"], "module add"],
    [["docs", "schema", "--json", "--nope"], "docs schema"],
    [["nope", "--json"], "ownctx"],
  ] as const)("ownctx %j names %s", async (args, command) => {
    const result = await ownctx(args);
    expect(result.exitCode).toBe(2);
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: false, command });
  });
});

describe("non-interactive call with missing-flag guidance", () => {
  it.each([
    { label: "off-TTY", tty: false, ci: undefined, args: ["install", "./pack"] },
    {
      label: "--no-input on TTY",
      tty: true,
      ci: undefined,
      args: ["install", "./pack", "--no-input"],
    },
    { label: "CI=true on TTY", tty: true, ci: "true", args: ["install", "./pack"] },
    {
      label: "--json without --yes/--dry-run",
      tty: true,
      ci: undefined,
      args: ["install", "./pack", "--json"],
    },
  ])("refuses writing ($label) naming missing flags and exiting 2", async ({ tty, ci, args }) => {
    await using project = await sandbox({ files: NATIVE_PACK });
    terminal(tty);
    vi.stubEnv("CI", ci);
    const result = await ownctx(args, project.project);
    expect(result.exitCode).toBe(2);
    const output = args.includes("--json")
      ? JSON.parse(result.stdout).error.message
      : result.stderr;
    expect(output).toContain("--yes");
    expect(output).toContain("--dry-run");
    expect(output).toContain("--diff");
    expect(has(project.project, "CLAUDE.md")).toBe(false);
    expect(has(project.project, ".ownctx/record.json")).toBe(false);
  });
});

describe("unified dry-run, --diff JSON patches, and stderr warnings", () => {
  it("--diff implies --dry-run, writes nothing, and includes structured diffs in --json", async () => {
    await using project = await sandbox({ files: NATIVE_PACK });
    terminal(false);
    const result = await ownctx(["install", "./pack", "--diff", "--json"], project.project);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    const doc = JSON.parse(result.stdout);
    expect(doc).toMatchObject({
      ok: true,
      command: "install",
      applied: false,
      written: [],
    });
    expect(doc.changes).toEqual(expect.arrayContaining([{ kind: "create", path: "CLAUDE.md" }]));
    expect(doc.diffs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "CLAUDE.md",
          patch: expect.stringContaining("+# Pack rule"),
        }),
      ]),
    );
    expect(has(project.project, "CLAUDE.md")).toBe(false);
    expect(has(project.project, ".ownctx/record.json")).toBe(false);
  });

  it("does not enable JSON mode when --json appears only after --", async () => {
    const result = await ownctx(["docs", "--", "--json"]);
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("--json");
  });

  it("emits human warnings on stderr while keeping stdout clean", async () => {
    await using project = await sandbox({ files: NATIVE_PACK });
    terminal(false);
    const result = await ownctx(["install", "./pack", "--no-metadata", "--yes"], project.project);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("--no-metadata");
    expect(result.stdout).not.toContain("--no-metadata");
    expect(has(project.project, "CLAUDE.md")).toBe(true);
    expect(has(project.project, ".ownctx")).toBe(false);
  });
});
