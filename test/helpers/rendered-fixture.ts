// What the tests of the scripts ownctx ships to hosts share: the template rendered for a host named
// `acme` by `render()`, since no rulesync run is needed to read a file.
import type { Answers } from "../../src/core/schemas/record-schema.ts";
import { render } from "../../src/features/template-render/template-render.ts";
import { FIXTURE_TEMPLATE } from "./fixture-template.ts";

const ACME_VARIABLES = {
  prefix: "acme",
  changesFolder: "changes",
  runFolder: ".acme",
  contextBudget: "150",
};

const ACME: Answers = {
  mode: "rulesync",
  channel: "repo",
  harnesses: ["claudecode"],
  modules: [],
  generated: "ignore",
  variables: ACME_VARIABLES,
};

/** The text of each file the template renders for `acme` with `answers` over the defaults, by path. */
export function renderedFixture(
  answers: Readonly<Pick<Answers, "modules"> & { variables?: Answers["variables"] }> = ACME,
): (path: string) => string {
  const rendered = render({
    templateDir: FIXTURE_TEMPLATE,
    answers: { ...ACME, ...answers },
  });
  return (path) => {
    const found = rendered.find((file) => file.path === path);
    if (found === undefined) throw new Error(`the template renders no ${path}`);
    return found.content;
  };
}
