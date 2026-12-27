// The answers an upgrade renders with: `--var` overrides, else the recorded ones still declared by the
// target template, else each own variable the record lacks filled as init proposes it without a terminal
// (render-variables.ts `resolveVariables`). Missing required variables are refused naming `--var`.
import { CliError } from "../../core/output.ts";
import type { Manifest } from "../../core/schemas/manifest-schema.ts";
import { type Answers, answersSchema } from "../../core/schemas/record-schema.ts";
import { parseData } from "../../core/schemas/schema-validate.ts";
import { foldersOf } from "../detect/detect-folders.ts";
import { projectName } from "../template-render/template-render-provided.ts";
import {
  checkVariables,
  ownVariables,
  resolveVariables,
} from "../template-render/template-render-variables.ts";

/**
 * `answers`, resolved against `manifest` for the project in `root`: applies `given` (`--var`), drops
 * recorded variables `manifest` no longer declares, fills missing ones from detection or defaults, and
 * refuses any required variable that still lacks a value.
 */
export async function upgradeAnswers(
  root: string,
  answers: Answers,
  manifest: Manifest,
  given: Readonly<Record<string, string>> = {},
): Promise<Answers> {
  const own = ownVariables(manifest, answers.modules);
  const needDetect = own.filter(
    ([name]) => !Object.hasOwn(given, name) && !Object.hasOwn(answers.variables, name),
  );
  const detected = needDetect.length === 0 ? {} : await foldersOf(root, needDetect);
  const resolved = resolveVariables({
    manifest,
    modules: answers.modules,
    given,
    recorded: answers.variables,
    detected,
    project: projectName(root),
  });
  const missing = own.map(([name]) => name).filter((name) => !Object.hasOwn(resolved, name));
  if (missing.length > 0) {
    const flags = missing.map((name) => `--var ${name}=<value>`).join(" ");
    throw new CliError(
      "MISSING_VARIABLE",
      `the template requires ${missing.join(", ")}, which the record lacks and has no default: pass ${flags}; nothing was written`,
    );
  }
  return parseData(
    answersSchema,
    { ...answers, variables: checkVariables(manifest, answers.modules, resolved) },
    "the answers",
  );
}
