// `trustBase`: when the record names another ownctx version, returns an empty base so every item is
// listed; when it names this ownctx version, renders the recorded pin from `dir` as the base.
import { describe, expect, it } from "vite-plus/test";
import pkg from "../../../package.json" with { type: "json" };
import { FIXTURE_TEMPLATE } from "../../../test/helpers/fixture-template.ts";
import type { TemplateRecordView } from "../../core/schemas/record-schema.ts";
import { changedItems } from "./templates-trust.ts";
import { trustBase } from "./templates-trust-base.ts";

const BASE_RECORD: TemplateRecordView = {
  ownctx: pkg.version,
  template: { id: "fixture", version: "0.0.0", source: "npm", package: "@acme/fixture" },
  format: "rulesync",
  answers: {
    mode: "rulesync",
    channel: "global",
    harnesses: ["claudecode"],
    modules: ["hooks"],
    generated: "ignore",
    variables: { prefix: "demo", changesFolder: "changes" },
  },
  base: "0".repeat(64),
};

describe("trustBase", () => {
  it("returns an empty base when the record names another ownctx version so existing code is listed as added", async () => {
    const same = await trustBase("", BASE_RECORD, { layout: null, dir: FIXTURE_TEMPLATE });
    expect(same.length).toBeGreaterThan(0);

    const older = await trustBase(
      "",
      { ...BASE_RECORD, ownctx: "0.0.9" },
      { layout: null, dir: FIXTURE_TEMPLATE },
    );
    expect(older).toEqual([]);
    expect(changedItems(older, same)).toEqual(
      same.map(({ kind, item }) => ({ kind, item, change: "added" })),
    );
  });
});
