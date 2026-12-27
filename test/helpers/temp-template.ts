// Temporary template fixture builder for render tests.
import { createFixture, type FsFixture } from "fs-fixture";

/** Writes `files` under `files/`, a rulesync manifest with `manifest` overrides, and extra `parts`. */
export const createTempTemplate = (
  files: Readonly<Record<string, string>>,
  manifest: Readonly<Record<string, unknown>> = {},
  parts: Readonly<Record<string, string>> = {},
): Promise<FsFixture> =>
  createFixture({
    "manifest.json": JSON.stringify({
      id: "fixture",
      version: "1.0.0",
      format: "rulesync",
      ownctx: ">=0.0.0",
      variables: { prefix: { type: "string" } },
      files: [{ source: "" }],
      ...manifest,
    }),
    files: { ...files },
    ...parts,
  });
