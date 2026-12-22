// Stored per-template merge base (`.ownctx/bases/<id>.json`): reads verified files when the
// SHA-256 of its parsed content matches the record's hash, and warns + returns an empty base
// when missing or altered.
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import { readTemplateBase } from "./reconcile-base.ts";
import { baseHash } from "../../core/schemas/base-schema.ts";
import { baseFile } from "../../core/schemas/record-schema.ts";

const FILES = { "a.md": "# A\n", ".rulesync/mcp.jsonc": '{\n  "mcpServers": {}\n}\n' };
const BASE = { files: FILES };
const HASH = baseHash(BASE);

describe("format-3 per-template base (readTemplateBase)", () => {
  it("reads .ownctx/bases/<id>.json when verified and warns on stderr on missing or mismatched hash", async () => {
    await using project = await createFixture({
      [baseFile("alpha")]: `${JSON.stringify(BASE, null, 2)}\n`,
    });
    const okOut = recording();
    expect(readTemplateBase(project.path, "alpha", HASH, okOut)).toEqual(
      new Map(Object.entries(FILES)),
    );
    expect(okOut.warnings()).toEqual([]);

    const mismatchOut = recording();
    expect(readTemplateBase(project.path, "alpha", "0".repeat(64), mismatchOut)).toEqual(new Map());
    expect(mismatchOut.warnings()).toHaveLength(1);
    expect(mismatchOut.warnings()[0]).toContain(".ownctx/bases/alpha.json");

    const missingOut = recording();
    expect(readTemplateBase(project.path, "missing", HASH, missingOut)).toEqual(new Map());
    expect(missingOut.warnings()[0]).toContain(".ownctx/bases/missing.json is missing");
  });
});
