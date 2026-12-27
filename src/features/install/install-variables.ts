// A template's own variables as init asks them on a terminal: each variable with a question is asked
// with its proposed value (render-variables.ts `proposedValue`). The render checks every value again
// (render-variables.ts `checkVariables`).
import * as v from "valibot";
import { valueSchema } from "../template-render/template-render-variables.ts";
import { text } from "../../core/prompts.ts";
import type { Variable } from "../../core/schemas/manifest-schema.ts";

function refusal(schema: v.GenericSchema): (value: string) => string | undefined {
  return (value) => {
    const result = v.safeParse(schema, value);
    return result.success ? undefined : result.issues[0].message;
  };
}

/**
 * Each of `own` with a question and no value in `given`, asked in turn with its value in `proposed`
 * as the initial one; returns the answers by name.
 */
export async function askVariables(
  own: readonly (readonly [string, Variable])[],
  proposed: Readonly<Record<string, unknown>>,
  given: Readonly<Record<string, unknown>>,
): Promise<Record<string, string>> {
  const asked: Record<string, string> = {};
  for (const [name, variable] of own) {
    if (
      (variable.type !== "string" && variable.type !== "folder") ||
      variable.question === undefined ||
      Object.hasOwn(given, name)
    )
      continue;
    const initial = proposed[name];
    // oxlint-disable-next-line no-await-in-loop -- sequential by design: one question at a time on the terminal, in the order the manifest declares the variables.
    asked[name] = await text(
      variable.question,
      typeof initial === "string" ? initial : "",
      refusal(valueSchema(variable)),
    );
  }
  return asked;
}
