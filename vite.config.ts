// vite-plus reads every tool's settings from this file; the largest blocks live in `config/`, one
// module per block, named after it.
import type { Dependency } from "rollup-plugin-license";
import { defineConfig, lazyPlugins } from "vite-plus";
import { lint } from "./config/lint.ts";
import { run } from "./config/run.ts";

// Only these runtime packages may be bundled into `dist/` (keeping npm `dependencies` empty);
// the build fails on any other.
const bundled = [
  "commander",
  "@commander-js/extra-typings",
  "@clack/prompts",
  "@clack/core",
  "fast-string-truncated-width",
  "fast-string-width",
  "fast-wrap-ansi",
  "sisteransi",
  "@angular-devkit/core",
  "@angular-devkit/schematics",
  "ajv",
  "ajv-formats",
  "fast-deep-equal",
  "fast-uri",
  "json-schema-traverse",
  "chokidar",
  "readdirp",
  "picomatch",
  "rxjs",
  "jsonc-parser",
  "magic-string",
  "@jridgewell/sourcemap-codec",
  "source-map",
  "jsonc-morph",
  "nano-spawn",
  "tree-kill",
  "which",
  "isexe",
  "semver",
  "valibot",
  "yaml",
  "smol-toml",
  "package-manager-detector",
  "diff",
  "liquidjs",
];

// One `## name@version` heading per bundled package, its license and its license text.
function notice(
  dependencies: readonly Pick<Dependency, "name" | "version" | "license" | "licenseText">[],
): string {
  const sections = dependencies.map(({ name, version, license: spdx, licenseText }) =>
    `## ${name ?? ""}@${version ?? ""}\n\n${spdx ?? "UNKNOWN"}\n\n${licenseText ?? ""}`.trimEnd(),
  );
  return (
    ["# Third-party licenses\n\nThe packages bundled into `dist/`.", ...sections].join("\n\n") +
    "\n"
  );
}

// Shared settings for the CLI projects (`core` and `commands`).
const cliProject = {
  setupFiles: ["test/helpers/worker-setup.ts"],
  // Provides the repository's own rulesync, its bin started with this Node, to every command run
  // in process.
  globalSetup: ["test/helpers/rulesync-global-setup.ts"],
  // A command run in process runs rulesync once per short-list target, then generates: an
  // init, or two in a re-run test, under the e2e suite's load.
  testTimeout: 120_000,
};

export default defineConfig({
  lint,
  run,
  fmt: {
    // The installer writes `.ownctx/record.json`, `.ownctx/bases/**`, `rulesync.jsonc`, and
    // `.rulesync/`, so reformatting them would make re-runs rewrite them. release-please writes
    // CHANGELOG.md, scripts/docs.ts the two docs it checks byte for byte; `changes/` holds each
    // change's working records.
    ignorePatterns: [
      "CHANGELOG.md",
      "docs/reference.md",
      "docs/templates/manifest.md",
      "changes/**",
      ".rulesync/**",
      ".ownctx/record.json",
      ".ownctx/bases/**",
      "rulesync.jsonc",
      // Generated schemas and recorded fixtures are pinned byte for byte.
      "schemas/**",
      "test/fixtures/**",
    ],
  },
  pack: {
    entry: ["src/cli.ts"],
    minify: false,
    // The default resolution picks jsonc-parser's UMD build, which crashes bundled standalone.
    inputOptions: { resolve: { mainFields: ["module", "main"] } },
    deps: { onlyBundle: bundled, onlyImport: [] },
    // liquidjs imports Node's built-ins without the `node:` prefix (`fs`, `path`); the bundle names
    // every built-in with it.
    nodeProtocol: true,
    plugins: lazyPlugins(async () => {
      const { default: license } = await import("rollup-plugin-license");
      return [
        license({
          thirdParty: {
            output: {
              file: "dist/THIRD-PARTY-LICENSES.md",
              template: notice,
            },
          },
        }),
      ];
    }),
  },
  test: {
    // Every `vi.stubEnv` of a test is undone before the next one starts, and every mock is reset:
    // each test sets its mock values itself.
    unstubEnvs: true,
    mockReset: true,
    // Folder-based Vitest projects ensure each `*.test.ts` runs in exactly one project:
    // `core` (core/engines/features, src/cli.test.ts, and root test/), `commands` (src/commands/),
    // and `e2e` (packed tarball under test/e2e/). `core` and `commands` default official catalog
    // access off via `test/helpers/worker-setup.ts`.
    projects: [
      {
        test: {
          name: "core",
          include: [
            "src/{core,engines,features}/**/*.test.ts",
            "src/cli.test.ts",
            "test/*.test.ts",
          ],
          ...cliProject,
        },
      },
      {
        test: {
          name: "commands",
          include: ["src/commands/**/*.test.ts"],
          ...cliProject,
        },
      },
      {
        test: {
          name: "e2e",
          include: ["test/e2e/**/*.test.ts"],
          globalSetup: ["test/e2e/helpers/global-setup.ts"],
          // An init resolves rulesync and runs it once per short-list target, then generates.
          testTimeout: 180_000,
        },
      },
    ],
  },
});
