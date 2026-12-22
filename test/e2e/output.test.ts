// The CLI's output is a contract agents read: the installed bin's streams and exit codes, no
// decoration off a terminal, stream isolation when one stream is piped, and clean `--json` on a PTY.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, inject, it } from "vite-plus/test";
import { FIXTURE_TEMPLATE } from "../helpers/fixture-template.ts";
import { ownctx } from "./helpers/run.ts";
import { scratch } from "./helpers/scratch.ts";
import { ownctxTty, tty } from "./helpers/tty.ts";

const { packageDir } = inject("ownctx");

const NEWER = { ".ownctx/record.json": '{ "ownctx": "99.0.0" }\n' };
const RAW_ESC = "\u001B";
const ESC = `${RAW_ESC}[`;

describe("exit codes", () => {
  it("prints the help on stderr for a bare ownctx", async () => {
    await using project = await scratch({ git: false });
    const result = await ownctx([], { cwd: project.project, env: project.env });
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toMatch(/^Usage: ownctx \[options\] \[command\]$/mu);
    expect(result.stderr).toMatch(/^ {2}upgrade /mu);
  });
});

describe("exit codes of failures", () => {
  it("exits 1 with one message and no stack on an expected failure", async () => {
    await using project = await scratch({ files: NEWER });
    const result = await ownctx(["install", FIXTURE_TEMPLATE, "--trust", "--yes"], {
      cwd: project.project,
      env: project.env,
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr.trim().split("\n")).toHaveLength(1);
    expect(result.stderr).toContain("99.0.0");
  });
});

// Runs the CLI with one stream piped into a file and the others on the terminal: node-pty makes
// every stream a terminal, so a Node parent pipes the one stream.
const PIPED = `
const { spawnSync } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const [stream, file, ...args] = process.argv.slice(1);
const stdio = ["inherit", "inherit", "inherit"];
stdio[stream === "stdout" ? 1 : 2] = "pipe";
const result = spawnSync(process.execPath, args, { stdio });
writeFileSync(file, result[stream]);
process.exitCode = result.status ?? 1;
`;

async function pipedRun(stream: "stdout" | "stderr") {
  await using project = await scratch({
    files: { "package.json": "{}\n" },
    set: { FORCE_COLOR: "3" },
  });
  const file = join(project.home, `${stream}.txt`);
  const cli = join(packageDir, "dist", "cli.mjs");
  const args = [
    "-e",
    PIPED,
    stream,
    file,
    cli,
    "install",
    FIXTURE_TEMPLATE,
    "--trust",
    "--yes",
    "--dry-run",
  ];
  using terminal = tty(process.execPath, args, { cwd: project.project, env: project.env });
  expect(await terminal.exit).toBe(0);
  return { piped: readFileSync(file, "utf8"), terminal: terminal.output() };
}

describe("no terminal decoration", () => {
  it("prints no color off a terminal whatever FORCE_COLOR", async () => {
    await using project = await scratch({
      files: { "package.json": "{}\n" },
      set: { FORCE_COLOR: "3" },
    });
    const preview = await ownctx(["install", FIXTURE_TEMPLATE, "--trust", "--yes", "--dry-run"], {
      cwd: project.project,
      env: project.env,
    });
    const failure = await ownctx(["nope"], { cwd: project.project, env: project.env });
    for (const text of [preview.stdout, preview.stderr, failure.stdout, failure.stderr])
      expect(text).not.toContain(ESC);
  });

  it("prints no color on a piped stdout while stderr, a terminal, gets it", async () => {
    const { piped, terminal } = await pipedRun("stdout");
    expect(piped).toContain("Dry run: nothing was written.");
    expect(piped).not.toContain(ESC);
    // The rulesync note reaches the terminal decorated while piped stdout stays plain.
    expect(terminal).toContain("Ran rulesync ");
    expect(terminal).toContain(ESC);
  });

  it("prints no color on a piped stderr while stdout is a terminal", async () => {
    const { piped, terminal } = await pipedRun("stderr");
    expect(piped).toMatch(/^Ran rulesync \d+\.\d+\.\d+/mu);
    expect(piped).not.toContain(ESC);
    expect(terminal).toContain("Dry run: nothing was written.");
  });

  it("keeps --json output valid and free of ESC sequences or framing on a real PTY", async () => {
    await using project = await scratch({ files: { "package.json": "{}\n" } });
    using terminal = ownctxTty(
      ["install", FIXTURE_TEMPLATE, "--trust", "--yes", "--dry-run", "--json"],
      {
        cwd: project.project,
        env: project.env,
      },
    );
    expect(await terminal.exit).toBe(0);
    const raw = terminal.output();

    expect(raw).not.toContain(RAW_ESC);
    expect(JSON.parse(raw)).toMatchObject({
      ok: true,
      command: "install",
      applied: false,
    });
  });
});
