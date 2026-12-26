// Renders a template for trust classification (`templates-trust.ts`), using the target harness's
// native layout for rulesync templates in mode native so hooks module paths resolve accurately.
import type { Answers } from "../../core/schemas/record-schema.ts";
import type { Layout } from "../../engines/engine.ts";
import { engineFor } from "../../engines/engines.ts";
import type { Rulesync } from "../rulesync/rulesync-install.ts";
import { render, templateManifest } from "../template-render/template-render.ts";
import { rulesyncTrustLayout } from "../rulesync/rulesync-trust.ts";
import { trustItems } from "./templates-trust.ts";

/**
 * Mode native's layout of its one harness for a `rulesync`-format template; null in mode rulesync or
 * for native-format templates.
 */
export const trustLayout = (
  answers: Answers,
  format: string,
  rulesync: Rulesync | null,
): Promise<Layout | null> =>
  engineFor(format).runsRulesync ? rulesyncTrustLayout(answers, rulesync) : Promise.resolve(null);

/**
 * What the trust step lists of the render of the template in `dir` for `answers`, with mode native's
 * `layout` (for `rulesync`-format templates only), classified by the engine of its format.
 */
export const trustRender = (
  answers: Answers,
  dir: string,
  layout: Layout | null,
): ReturnType<typeof trustItems> => {
  const engine = engineFor(templateManifest(dir).format);
  return trustItems(
    render({
      answers,
      templateDir: dir,
      ...(engine.runsRulesync && layout !== null ? { layout } : {}),
    }),
    engine,
  );
};
