// The `lint` block of `vite.config.ts`: oxlint's settings and `src/` architectural boundaries.
import type { DummyRuleMap, OxlintConfig } from "vite-plus/lint";

interface Pattern {
  group: string[];
  message: string;
}

// Each folder's imports go down only: src/cli.ts → commands/ → features/<capability>/ → engines/ →
// core/. The globs match the specifier's text, `../` included, and oxlint checks `import()` too.
const noCli: Pattern = {
  group: ["**/cli.ts"],
  message:
    "src/cli.ts is the bin's entry and nothing imports it: import the module it loads from src/commands/, or move the shared code down to src/features/<capability>/ or src/core/",
};
const noCommands: Pattern = {
  group: ["**/commands/**"],
  message:
    "src/commands/ sits on top and only src/cli.ts imports it: move what this needs down to src/features/<capability>/ or src/core/, or let the command pass it in",
};
const noFeatures: Pattern = {
  group: ["**/features/**"],
  message:
    "src/core/ knows no feature: move what this needs down to src/core/, or let the caller in src/features/ or src/commands/ pass it in",
};
const noEngines: Pattern = {
  group: ["**/engines/**"],
  message:
    "src/core/ knows no engine: move what this needs down to src/core/, or let the caller in src/features/ or src/engines/ pass it in",
};
const noFeaturesInEngines: Pattern = {
  group: ["**/features/**"],
  message:
    "src/engines/ knows no feature: move what this needs into the engine or down to src/core/, or let the caller in src/features/ pass it in",
};
const noRulesyncEngine: Pattern = {
  group: ["**/engines/rulesync/**"],
  message:
    "only src/engines/rulesync/, src/features/rulesync/, and src/features/import/ may import src/engines/rulesync/: route Rulesync work through src/features/rulesync/",
};
const noPeerRulesyncEngine: Pattern = {
  group: ["**/engines/rulesync/**", "../rulesync/**"],
  message:
    "src/engines/harness/ knows no peer engine: share common engine types through src/engines/engine.ts or src/core/",
};
const noHarnessEngine: Pattern = {
  group: ["**/engines/harness/**", "../harness/**"],
  message:
    "src/engines/rulesync/ knows no peer engine: share common engine types through src/engines/engine.ts or src/core/",
};
const noE2e: Pattern = {
  group: ["**/e2e/**"],
  message:
    "test/e2e/ helpers serve the packed tarball: move this test to test/e2e/, or use test/helpers/",
};

const terminalOnly =
  "the terminal's libraries belong to src/cli.ts and src/commands/: return the data for the command to print, or ask through src/core/prompts.ts";
const commander = [{ name: "commander", message: terminalOnly }];
const commanderJs: Pattern = { group: ["commander/*", "@commander-js/*"], message: terminalOnly };
const clack: Pattern = { group: ["@clack/*"], message: terminalOnly };
// Tests follow the same arrows.
const noInProcess: Pattern = {
  group: ["**/helpers/in-process.ts"],
  message:
    "test/helpers/in-process.ts drives the CLI: move this test beside the command it drives in src/commands/, or take an Output from test/helpers/recording.ts",
};
// The CLI reaches the network through the npm and git CLIs only, which take the project's and the
// user's configuration, and starts each of them in src/core/process.ts (no HTTP client).
const noNetwork: Pattern = {
  group: ["http", "https", "http2", "net", "tls", "dgram"].flatMap((name) => [
    `node:${name}`,
    name,
  ]),
  message:
    "ownctx reaches the network through the npm and git CLIs only (no HTTP client): run them through src/core/process.ts",
};
const noSpawn: Pattern = {
  group: ["nano-spawn", "node:child_process", "child_process"],
  message:
    "every child process starts in src/core/process.ts, which bounds and kills it: call its run or runAttached",
};
const networkGlobals: DummyRuleMap = {
  "no-restricted-globals": [
    "error",
    {
      checkGlobalObject: true,
      globals: ["fetch", "WebSocket"].map((name) => ({
        name,
        message:
          "ownctx reaches the network through the npm and git CLIs only (no HTTP client): run them through src/core/process.ts",
      })),
    },
  ],
};

const anywhere = [noCli, noE2e];
const belowCommands = [noCli, noCommands, noInProcess, commanderJs, noE2e];
const featuresPatterns = [...belowCommands, clack];
const enginesPatterns = [...belowCommands, noFeaturesInEngines, clack];
const corePatterns = [...belowCommands, noFeatures, noEngines, clack];
// src/core/prompts.ts, the prompt adapter, is the one core file that loads @clack/prompts.
const promptsPatterns = [...belowCommands, noFeatures, noEngines];
// The CLI's own modules, its tests apart; src/core/process.ts alone may start a process.
const cliCode = [noNetwork, noSpawn];

const restrictImports = (
  patterns: Pattern[],
  paths: { name: string; message: string }[] = [],
): DummyRuleMap => ({
  "no-restricted-imports": ["error", { paths, patterns }],
});

// oxlint keeps the last override that sets a rule for a file, never a merge: narrower folders come later.
const tests = ["src/**/*.test.ts"];

export const lint = {
  // `.rulesync/` holds rendered template copies; `.agents/` is generated from `.rulesync/`.
  ignorePatterns: [".rulesync/**", ".agents/**"],
  // Setting `plugins` overwrites Oxlint's defaults, so every enabled plugin is listed explicitly.
  plugins: ["typescript", "unicorn", "oxc", "import", "node", "promise", "vitest", "jsdoc"],
  categories: {
    correctness: "error",
    suspicious: "error",
    perf: "error",
  },
  // A disable directive the code no longer needs fails the step.
  // `typeCheck` reports tsconfig.json's type errors too: no separate `tsc` step.
  options: { typeAware: true, typeCheck: true, reportUnusedDisableDirectives: "error" },
  // The categories above enable the other typed rules (no-floating-promises, no-unsafe-*…).
  rules: {
    "typescript/no-explicit-any": "error",
    "unicorn/no-abusive-eslint-disable": "error",
    "import/no-cycle": "error",
    // Kebab-case file names (ARCHITECTURE.md § Invariants); a basename's uniqueness in src/ is the review's.
    "unicorn/filename-case": ["error", { case: "kebabCase" }],
    "vitest/no-identical-title": "error",
    "vitest/require-top-level-describe": "error",
    "max-lines": ["error", { max: 350, skipBlankLines: true, skipComments: true }],
    "max-lines-per-function": ["error", { max: 75, skipBlankLines: true, skipComments: true }],
    complexity: ["error", 15],
    "max-depth": ["error", 3],
    "max-params": ["error", 4],
    "max-nested-callbacks": ["error", 3],
    "unicorn/no-nested-ternary": "error",
    "typescript/switch-exhaustiveness-check": "error",
    "typescript/no-deprecated": "error",
    "typescript/no-unnecessary-condition": "error",
    "typescript/prefer-optional-chain": "error",
    "typescript/prefer-nullish-coalescing": "error",
    "typescript/return-await": "error",
    "typescript/consistent-type-imports": "error",
    "no-else-return": "error",
    "no-lonely-if": "error",
    "no-useless-return": "error",
    "jsdoc/no-bad-blocks": "error",
    "jsdoc/no-blank-blocks": "error",
    "jsdoc/require-asterisk-prefix": "error",
  },
  overrides: [
    { files: ["**"], rules: restrictImports(anywhere) },
    { files: ["src/features/**"], rules: restrictImports(featuresPatterns, commander) },
    { files: ["src/engines/**"], rules: restrictImports(enginesPatterns, commander) },
    { files: ["src/core/**"], rules: restrictImports(corePatterns, commander) },
    // The CLI's modules, each folder's restrictions joined with the network's.
    {
      files: ["src/**"],
      excludeFiles: tests,
      rules: { ...restrictImports([...anywhere, ...cliCode]), ...networkGlobals },
    },
    {
      files: ["src/commands/**"],
      excludeFiles: tests,
      rules: restrictImports([...anywhere, ...cliCode, noRulesyncEngine]),
    },
    {
      files: ["src/features/**"],
      excludeFiles: tests,
      rules: restrictImports([...featuresPatterns, ...cliCode], commander),
    },
    {
      files: ["src/features/**"],
      excludeFiles: [...tests, "src/features/rulesync/**", "src/features/import/**"],
      rules: restrictImports([...featuresPatterns, ...cliCode, noRulesyncEngine], commander),
    },
    {
      files: ["src/engines/**"],
      excludeFiles: tests,
      rules: restrictImports([...enginesPatterns, ...cliCode], commander),
    },
    {
      files: ["src/engines/harness/**"],
      excludeFiles: tests,
      rules: restrictImports([...enginesPatterns, ...cliCode, noPeerRulesyncEngine], commander),
    },
    {
      files: ["src/engines/rulesync/**"],
      excludeFiles: tests,
      rules: restrictImports([...enginesPatterns, ...cliCode, noHarnessEngine], commander),
    },
    {
      files: ["src/core/**"],
      excludeFiles: tests,
      rules: restrictImports([...corePatterns, ...cliCode], commander),
    },
    {
      files: ["src/core/process.ts"],
      rules: restrictImports([...corePatterns, noNetwork], commander),
    },
    {
      files: ["src/core/prompts.ts"],
      rules: restrictImports([...promptsPatterns, ...cliCode], commander),
    },
    // The CLI prints through its Output and exits through `process.exitCode` (src/core/exit.ts), so
    // stdout drains before the process ends; scripts/ prints and exits itself.
    {
      files: ["src/**"],
      rules: { "no-console": "error", "unicorn/no-process-exit": "error" },
    },
    {
      files: ["test/e2e/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                group: ["**/src/**"],
                allowTypeImports: true,
                message:
                  "an e2e test runs the CLI installed from the packed tarball: move a test of src/ to <name>.test.ts beside its module, or import only types",
              },
            ],
          },
        ],
      },
    },
    // Test suites stay colocated in a single `<module>.test.ts` file; disable size/complexity limits
    // here while keeping import, console, and process-exit restrictions intact.
    {
      files: ["**/*.test.ts"],
      rules: {
        "max-lines": "off",
        "max-lines-per-function": "off",
        "max-nested-callbacks": "off",
        complexity: "off",
        "max-depth": "off",
        "max-params": "off",
      },
    },
  ],
} satisfies OxlintConfig;
