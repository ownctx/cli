// `--harness`, `--from`, `--rulesync-version`, `--mode native`, and multi-template single-target
// flag validation before any command runs or asks.
import { stripVTControlCharacters } from "node:util";
import * as v from "valibot";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { terminal } from "../../test/helpers/in-process.ts";
import { confirm, multiselect, select, text } from "../core/prompts.ts";
import {
  checkMultiTemplateFlags,
  fromTarget,
  harnessList,
  rulesyncVersion,
} from "./program-flags.ts";
import { main } from "./program.ts";

vi.mock(import("../core/prompts.ts"));

const Failure = v.object({
  ok: v.boolean(),
  error: v.object({ code: v.string(), message: v.string() }),
});

async function ownctx(args: readonly string[]) {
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
  await main(["node", "ownctx", ...args]);
  return { exitCode: process.exitCode, stdout: stdout.join(""), stderr: stderr.join("") };
}

describe("--harness", () => {
  it("accepts canonical target ids directly and passes future lowercase targets through", () => {
    expect(harnessList("claudecode")).toEqual(["claudecode"]);
    expect(harnessList("claudecode, cursor, future-tool")).toEqual([
      "claudecode",
      "cursor",
      "future-tool",
    ]);
  });

  it("refuses the legacy rulesync: prefix with INVALID_HARNESS and exit 2", async () => {
    const result = await ownctx(["install", "--yes", "--json", "--harness", "rulesync:cursor"]);
    expect(result.exitCode).toBe(2);
    const { ok, error } = v.parse(Failure, JSON.parse(result.stdout));
    expect(ok).toBe(false);
    expect(error.code).toBe("INVALID_HARNESS");
    expect(error.message).toContain("invalid harness: rulesync:cursor");
  });

  it("refuses invalid syntax on a terminal before any question", async () => {
    terminal(true);
    const result = await ownctx(["install", "--harness", "Bad_Name"]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("invalid harness: Bad_Name");
    for (const question of [confirm, text, select, multiselect])
      expect(question).not.toHaveBeenCalled();
  });
});

describe("--rulesync-version and --from", () => {
  it("accepts latest and valid semver versions/ranges", () => {
    expect(rulesyncVersion("latest")).toBe("latest");
    expect(rulesyncVersion("50.0.0")).toBe("50.0.0");
    expect(rulesyncVersion("^48.0.0")).toBe("^48.0.0");
  });

  it.each(["not a version", "48.0.0 49.0.0", "nope"])(
    "refuses invalid --rulesync-version %s with exit 2",
    async (bad) => {
      const result = await ownctx(["install", "--yes", "--json", "--rulesync-version", bad]);
      expect(result.exitCode).toBe(2);
      const { error } = v.parse(Failure, JSON.parse(result.stdout));
      expect(error.message).toContain(`--rulesync-version ${bad}`);
    },
  );

  it("accepts canonical lowercase ids for --from", () => {
    expect(fromTarget("claudecode")).toBe("claudecode");
    expect(fromTarget("windsurf")).toBe("windsurf");
  });

  it.each(["rulesync:cursor", "BadName"])(
    "refuses invalid --from %s with INVALID_HARNESS and exit 2",
    async (bad) => {
      const result = await ownctx(["mode", "rulesync", "--yes", "--json", "--from", bad]);
      expect(result.exitCode).toBe(2);
      const { error } = v.parse(Failure, JSON.parse(result.stdout));
      expect(error.code).toBe("INVALID_HARNESS");
      expect(error.message).toContain(`invalid harness: ${bad}`);
    },
  );

  it("rejects removed legacy flags and --from on commands that do not convert", async () => {
    const oldRulesync = await ownctx(["install", "--yes", "--json", "--rulesync", "repo"]);
    expect(oldRulesync.exitCode).toBe(2);
    expect(v.parse(Failure, JSON.parse(oldRulesync.stdout)).error.code).toBe(
      "commander.unknownOption",
    );

    const moduleAddFrom = await ownctx([
      "module",
      "add",
      "specs",
      "--yes",
      "--json",
      "--from",
      "claudecode",
    ]);
    expect(moduleAddFrom.exitCode).toBe(2);
    expect(v.parse(Failure, JSON.parse(moduleAddFrom.stdout)).error.code).toBe(
      "commander.unknownOption",
    );
  });
});

describe("single-template flags with variadic multi-template arguments", () => {
  it("allows single-template flags for 0 or 1 template and refuses 2+ templates with exit 2", () => {
    expect(() =>
      checkMultiTemplateFlags(["a"], { var: { prefix: "oc" }, modules: ["specs"], from: "cursor" }),
    ).not.toThrow();
    expect(() => checkMultiTemplateFlags(["a", "b"], { var: { prefix: "oc" } })).toThrow(
      /--var.*single template/u,
    );
    expect(() => checkMultiTemplateFlags(["a", "b"], { to: "latest" })).toThrow(
      /--to.*single template/u,
    );
  });

  it.each([
    [["install", "a", "b", "--var", "prefix=oc", "--yes", "--json"], "--var"],
    [["install", "a", "b", "--modules", "specs", "--yes", "--json"], "--modules"],
    [["install", "a", "b", "--from", "claudecode", "--yes", "--json"], "--from"],
    [["upgrade", "a", "b", "--to", "latest", "--yes", "--json"], "--to"],
    [["upgrade", "a", "b", "--var", "prefix=oc", "--yes", "--json"], "--var"],
  ] as const)("refuses %j with MULTI_TEMPLATE_FLAG and exit 2", async (args, flag) => {
    const result = await ownctx(args);
    expect(result.exitCode).toBe(2);
    const { error } = v.parse(Failure, JSON.parse(result.stdout));
    expect(error.code).toBe("MULTI_TEMPLATE_FLAG");
    expect(error.message).toContain(flag);
  });
});

const CHANNEL = "--rulesync-install goes with mode rulesync only";
const GENERATED = "--generated goes with mode rulesync only";
const SEVERAL =
  "mode native keeps one harness's own files, and the answers name claudecode, codexcli";

describe("--mode native", () => {
  it.each([
    [["install", "--mode", "native", "--rulesync-install", "repo"], "NATIVE_FLAG", CHANNEL],
    [["install", "--mode", "native", "--generated", "ignore"], "NATIVE_FLAG", GENERATED],
    [["install", "--mode", "native", "--generated", "commit"], "NATIVE_FLAG", GENERATED],
    [
      ["install", "--mode", "native", "--harness", "claudecode,codexcli"],
      "NATIVE_HARNESSES",
      SEVERAL,
    ],
    [["mode", "native", "--rulesync-install", "global"], "NATIVE_FLAG", CHANNEL],
    [["mode", "native", "--generated", "ignore"], "NATIVE_FLAG", GENERATED],
  ])("refuses %j with exit 2, before any question", async (args, code, message) => {
    terminal(true);
    const result = await ownctx([...args, "--dry-run"]);
    expect(result.exitCode).toBe(2);
    expect(stripVTControlCharacters(result.stderr)).toContain(`✖ ownctx: ${message}`);
    for (const question of [confirm, text, select, multiselect])
      expect(question).not.toHaveBeenCalled();
    const json = await ownctx([...args, "--dry-run", "--json"]);
    expect(v.parse(Failure, JSON.parse(json.stdout)).error.code).toBe(code);
  });
});
