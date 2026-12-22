// Shared setup file for the `core` and `commands` Vitest projects: isolates host system/managed
// config paths, clears Vitest/CI env overrides, and disables the built-in official catalog by
// default so no test reaches GitHub unless it explicitly stubs `OWNCTX_OFFICIAL_CATALOG`.
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setDefaultConfigPaths } from "../../src/core/scope.ts";

setDefaultConfigPaths({
  systemFile: join(tmpdir(), "ownctx-test-no-system", "config.json"),
  managedFile: join(tmpdir(), "ownctx-test-no-managed", "managed.json"),
});

delete process.env["NODE_ENV"];
delete process.env["CI"];
process.env["OWNCTX_OFFICIAL_CATALOG"] = "false";
