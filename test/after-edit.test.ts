// After-edit PostToolUse hook smoke checks: `scripts/after-edit.ts` delegates formatting and safe
// lint fixes to `vp check --fix --continue-on-error` from `.agents/`, leaves ignored/generated
// files untouched, and fails open on bad input.
import { mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { run } from "./helpers/run.ts";
import { type Files, scratch } from "./helpers/scratch.ts";

const repo = fileURLToPath(new URL("..", import.meta.url));
const AFTER_EDIT = join(repo, "scripts", "after-edit.ts");
const PACKAGE_JSON = `${JSON.stringify({ name: "after-edit-fixture", private: true, type: "module" })}\n`;
const VITE_CONFIG_URL = pathToFileURL(join(repo, "vite.config.ts")).href;
const VITE_CONFIG = `import { defineConfig } from "vite-plus";\nimport repoConfig from ${JSON.stringify(VITE_CONFIG_URL)};\nexport default defineConfig({ fmt: repoConfig.fmt, lint: repoConfig.lint });\n`;

async function workspace(files: Files) {
  const s = await scratch({
    files: { "package.json": PACKAGE_JSON, "vite.config.ts": VITE_CONFIG, ...files },
  });
  symlinkSync(join(repo, "node_modules"), join(s.project, "node_modules"), "junction");
  return s;
}

function invoke(project: string, env: Readonly<Record<string, string | undefined>>, input: string) {
  const cwd = join(project, ".agents");
  mkdirSync(cwd, { recursive: true });
  return run(process.execPath, [AFTER_EDIT], { cwd, env, input });
}

const payload = (path: string): string => JSON.stringify({ toolCall: { args: { Path: path } } });

describe("the after-edit PostToolUse hook", () => {
  it("formats and safe-fixes a project TS file silently from .agents/ even alongside an unfixable lint error", async () => {
    const messy = "export function f(s:string, x: any){return /^a/.test(s) && x !== null}\n";
    await using s = await workspace({ "src/sample.ts": messy });
    const target = join(s.project, "src", "sample.ts");
    const result = await invoke(s.project, s.env, payload(target));
    expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" });
    const fixed = readFileSync(target, "utf8");
    expect(fixed).toBe(
      'export function f(s: string, x: any) {\n  return s.startsWith("a") && x !== null;\n}\n',
    );
  });

  it("leaves skipped paths and config-ignored files untouched silently", async () => {
    const messyTs = "export function f(s:string){return /^a/.test(s)}\n";
    const messyMd = "# Title\n\n\n\nExtra blank lines\n";
    const messyJson = '{"a":1,"b":2}\n';
    const files: Record<string, string> = {
      ".agents/sample.ts": messyTs,
      "AGENTS.md": messyMd,
      "test/fixtures/sample.ts": messyTs,
      "changes/sample.ts": messyTs,
      ".ownctx/record.json": messyJson,
      "CHANGELOG.md": messyMd,
    };
    await using s = await workspace(files);
    await Promise.all(
      Object.entries(files).map(async ([rel, before]) => {
        const target = join(s.project, rel);
        const result = await invoke(s.project, s.env, payload(target));
        expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" });
        expect(readFileSync(target, "utf8")).toBe(before);
      }),
    );
  });

  it("exits 0 silently on invalid JSON", async () => {
    await using s = await scratch();
    const result = await invoke(s.project, s.env, "{not-json");
    expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  });
});
