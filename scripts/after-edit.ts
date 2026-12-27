// node scripts/after-edit.ts
// PostToolUse hook for `edit_file|write_file`: runs `vp check --fix --continue-on-error`
// (never `--fix-dangerously`) on non-skipped repo files, exiting 0 silently.
import { existsSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import spawn from "nano-spawn";
import { forwardSlashes } from "../src/core/text.ts";

const SKIP_PREFIXES = [
  ".git/",
  "node_modules/",
  "dist/",
  ".tmp/",
  ".agents/",
  "test/fixtures/",
  "changes/",
];
const SKIP_FILES = new Set(["AGENTS.md"]);

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function extractPath(raw: string): string | null {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || !("toolCall" in parsed)) return null;
  const { toolCall } = parsed;
  if (typeof toolCall !== "object" || toolCall === null || !("args" in toolCall)) return null;
  const { args } = toolCall;
  if (typeof args !== "object" || args === null || !("Path" in args)) return null;
  return typeof args.Path === "string" && args.Path !== "" ? args.Path : null;
}

function isRepoRoot(dir: string): boolean {
  return existsSync(join(dir, ".git")) || existsSync(join(dir, "package.json"));
}

function repoRoot(): string | null {
  const cwd = process.cwd();
  const candidates = basename(cwd) === ".agents" ? [resolve(cwd, ".."), cwd] : [cwd];
  const found = candidates.find((dir) => isRepoRoot(dir));
  return found === undefined ? null : realpathSync(found);
}

function relativeInside(root: string, rawPath: string): string | null {
  const candidate = isAbsolute(rawPath) ? resolve(rawPath) : resolve(root, rawPath);
  if (!existsSync(candidate) || !statSync(candidate).isFile()) return null;
  const rel = forwardSlashes(relative(root, realpathSync(candidate)));
  if (rel === "" || rel.startsWith("../") || rel === ".." || isAbsolute(rel)) return null;
  return rel;
}

function isSkippedPath(rel: string): boolean {
  return SKIP_FILES.has(rel) || SKIP_PREFIXES.some((prefix) => rel.startsWith(prefix));
}

async function main(): Promise<void> {
  const raw = await readStdin();
  const rawPath = extractPath(raw);
  if (rawPath === null) return;
  const root = repoRoot();
  if (root === null) return;
  const rel = relativeInside(root, rawPath);
  if (rel === null || isSkippedPath(rel)) return;
  try {
    await spawn(
      "vp",
      ["check", "--fix", "--continue-on-error", "--no-error-on-unmatched-pattern", rel],
      { cwd: root, preferLocal: true, stdio: "ignore" },
    );
  } catch {
    // Hooks fail open with no output so intermediate states never disrupt edits.
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch {
    // Always exit 0 silently even on malformed stdin or missing files.
  }
}
