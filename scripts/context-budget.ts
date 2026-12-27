// node scripts/context-budget.ts
// Renders Antigravity CLI outputs into a scratch root, checks always-on lines against the
// 150-line budget, and runs `rulesync doctor --strict`.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import spawn, { SubprocessError } from "nano-spawn";
import { parse } from "yaml";
import { splitFrontMatter, YAML_READ } from "../src/core/front-matter.ts";
import { lf, sepToSlash } from "../src/core/text.ts";

const LIMIT = 150;
const RULES = ".agents/rules";

// Whether a rule file's front matter sets `trigger: always_on`, which Antigravity CLI loads in every session.
function alwaysOn(path: string): boolean {
  const split = splitFrontMatter(lf(readFileSync(path, "utf8")));
  const data: unknown = split === null ? null : parse(split.yaml, YAML_READ);
  return (
    typeof data === "object" && data !== null && "trigger" in data && data.trigger === "always_on"
  );
}

function countLines(files: readonly string[]): number {
  let total = 0;
  for (const file of files) total += readFileSync(file, "utf8").split("\n").length - 1;
  return total;
}

async function runCommand(file: string, args: readonly string[]): Promise<number> {
  try {
    await spawn(file, args, { preferLocal: true, stdio: "inherit" });
    return 0;
  } catch (error) {
    if (error instanceof SubprocessError && error.exitCode !== undefined) return error.exitCode;
    throw error;
  }
}

const scratch = mkdtempSync(join(tmpdir(), "ownctx-budget-"));
let code = 0;
try {
  code = await runCommand("rulesync", [
    "generate",
    "--strict",
    "--targets",
    "antigravity-cli",
    "--output-roots",
    scratch,
  ]);
  if (code === 0) {
    // Antigravity CLI loads AGENTS.md and every `.agents/rules/*.md` with `trigger: always_on` in every session.
    const rulesDir = join(scratch, RULES);
    const alwaysOnRules = readdirSync(rulesDir)
      .filter((file) => file.endsWith(".md"))
      .map((file) => sepToSlash(join(rulesDir, file)))
      .filter((path) => alwaysOn(path));
    const files = [join(scratch, "AGENTS.md"), ...alwaysOnRules];
    const lines = countLines(files);
    process.stdout.write(
      `budget: ${String(lines)} always-on lines (antigravity-cli), limit ${String(LIMIT)}\n`,
    );
    if (lines > LIMIT) {
      process.stdout.write(
        `budget: ${String(lines - LIMIT)} lines past the limit: prune a line or enforce it with a check (/oc-learn)\n`,
      );
      code = 1;
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
if (code === 0) code = await runCommand("rulesync", ["doctor", "--strict"]);
process.exitCode = code;
