// The pure function both the questions and `--yes` go through.
import { describe, expect, it } from "vite-plus/test";
import { FIXTURE_TEMPLATE } from "../../../test/helpers/fixture-template.ts";
import { manifestSchema } from "../../core/schemas/manifest-schema.ts";
import { parseData } from "../../core/schemas/schema-validate.ts";
import { readManifest } from "../template-render/template-render-manifest.ts";
import { type AnswerContext, resolveAnswers, shortList } from "./install-answers.ts";

const MANIFEST = readManifest(FIXTURE_TEMPLATE);
const NOTHING: AnswerContext = {
  recorded: undefined,
  report: { harnesses: [] },
  manifest: MANIFEST,
  detected: {},
  folderName: "",
};

const RECORDED = {
  mode: "rulesync",
  channel: "repo",
  harnesses: ["codexcli"],
  modules: ["decisions"],
  generated: "commit",
  variables: { prefix: "kit", changesFolder: "work/changes", decisionsFolder: "adr" },
} as const;

describe("resolveAnswers with no answer given", () => {
  it("takes every default with no input: neutral agentsmd without vendor bias, mode rulesync with global rulesync (no package.json), no module, the change folder", () => {
    expect(resolveAnswers({}, NOTHING)).toEqual({
      mode: "rulesync",
      channel: "global",
      harnesses: ["agentsmd"],
      modules: [],
      generated: "ignore",
      variables: { prefix: "project", changesFolder: "changes" },
    });
  });

  it("exposes canonical harness ids directly in shortList without rulesync: prefix", () => {
    expect(shortList().map(({ id }) => id)).toEqual([
      "claudecode",
      "codexcli",
      "antigravity-cli",
      "copilot",
      "cursor",
      "opencode",
      "cline",
      "kilo",
      "junie",
      "agentsmd",
    ]);
  });

  it("defaults any non-rulesync native format (including unlisted harnesses) to mode native on its own format", () => {
    for (const format of ["claudecode", "orca"]) {
      const nativeManifest = parseData(
        manifestSchema,
        {
          id: "kit",
          version: "1.0.0",
          format,
          ownctx: ">=0.0.0",
          variables: {},
          files: [{ source: "" }],
        },
        "manifest.json",
      );
      expect(resolveAnswers({}, { ...NOTHING, manifest: nativeManifest })).toEqual({
        mode: "native",
        harnesses: [format],
        modules: [],
        variables: {},
      });
    }
  });

  it("proposes the channel repo when the project has a package.json, global otherwise", () => {
    const withPackage = {
      ...NOTHING,
      report: { harnesses: [], manifests: ["go.mod", "package.json"] },
    };
    const without = { ...NOTHING, report: { harnesses: [], manifests: ["go.mod"] } };
    expect(resolveAnswers({}, withPackage)).toMatchObject({ channel: "repo" });
    expect(resolveAnswers({}, without)).toMatchObject({ channel: "global" });
    expect(resolveAnswers({ channel: "global" }, withPackage)).toMatchObject({ channel: "global" });
  });

  it("proposes strictly the detected targets in the short list's order (never injecting claudecode), and the detected folders", () => {
    const context = {
      ...NOTHING,
      report: { harnesses: ["cursor", "codexcli"] },
      detected: { decisionsFolder: "docs/adr", specsFolder: "docs/specs" },
    };
    expect(resolveAnswers({ modules: ["specs", "decisions"] }, context)).toMatchObject({
      harnesses: ["codexcli", "cursor"],
      modules: ["specs", "decisions"],
      variables: {
        changesFolder: "changes",
        decisionsFolder: "docs/adr",
        specsFolder: "docs/specs",
      },
    });
  });
});

describe("resolveAnswers with recorded or given answers", () => {
  it("keeps the recorded answers over the defaults, and the given ones over both", () => {
    const context = { ...NOTHING, recorded: RECORDED };
    expect(resolveAnswers({}, context)).toEqual(RECORDED);
    expect(resolveAnswers({ modules: [], variables: { prefix: "other" } }, context)).toEqual({
      ...RECORDED,
      modules: [],
      variables: { prefix: "other", changesFolder: "work/changes" },
    });
  });

  it("takes one detected harness (or neutral agentsmd), no channel, and commits generated files in mode native", () => {
    const context = { ...NOTHING, report: { harnesses: ["codexcli"] } };
    const answers = resolveAnswers({ mode: "native" }, context);
    expect(answers).toEqual({
      mode: "native",
      harnesses: ["codexcli"],
      modules: [],
      variables: { prefix: "project", changesFolder: "changes" },
    });
    expect(resolveAnswers({ mode: "native" }, NOTHING).harnesses).toEqual(["agentsmd"]);
  });

  it("treats empty recorded harnesses (harness-neutral ignore mode) as unset for commit, native, and user scope, falling back to localTargets", () => {
    const ignoreModeRecorded = {
      mode: "rulesync" as const,
      channel: "repo" as const,
      generated: "ignore" as const,
      harnesses: [] as readonly string[],
      modules: [] as readonly string[],
      variables: { prefix: "project", changesFolder: "changes" },
    };
    expect(resolveAnswers({}, { ...NOTHING, recorded: ignoreModeRecorded }).harnesses).toEqual([]);
    expect(
      resolveAnswers(
        { generated: "commit" },
        { ...NOTHING, recorded: ignoreModeRecorded, localTargets: ["cursor"] },
      ).harnesses,
    ).toEqual(["cursor"]);
    expect(
      resolveAnswers(
        { mode: "native" },
        { ...NOTHING, recorded: ignoreModeRecorded, localTargets: ["cursor"] },
      ).harnesses,
    ).toEqual(["cursor"]);
    expect(
      resolveAnswers(
        {},
        { ...NOTHING, recorded: ignoreModeRecorded, localTargets: ["cursor"], scope: "user" },
      ).harnesses,
    ).toEqual(["cursor"]);
    expect(
      resolveAnswers({ generated: "commit" }, { ...NOTHING, recorded: ignoreModeRecorded })
        .harnesses,
    ).toEqual(["agentsmd"]);
  });

  it("refuses an answer the schema refuses, naming the answers and the key", () => {
    expect(() => resolveAnswers({ harnesses: [] }, NOTHING)).toThrow(
      "the answers: harnesses: expected at least one harness",
    );
  });
});

// Native needs one harness; the channel and the
// generated files only with rulesync.
describe("resolveAnswers, what mode native refuses", () => {
  it("refuses several harnesses with exit 2", () => {
    const given = { mode: "native", harnesses: ["claudecode", "codexcli"] } as const;
    expect(() => resolveAnswers(given, NOTHING)).toThrow(
      expect.objectContaining({
        code: "NATIVE_HARNESSES",
        exitCode: 2,
        message:
          "mode native keeps one harness's own files, and the answers name claudecode, codexcli: choose one harness, or mode rulesync for several; nothing was written",
      }),
    );
  });

  it("refuses several recorded harnesses with exit 2 too", () => {
    const recorded = { ...RECORDED, harnesses: ["claudecode", "codexcli"] };
    expect(() => resolveAnswers({ mode: "native" }, { ...NOTHING, recorded })).toThrow(
      expect.objectContaining({ code: "NATIVE_HARNESSES", exitCode: 2 }),
    );
  });

  it("refuses a channel or a generated-files choice with exit 2", () => {
    expect(() => resolveAnswers({ mode: "native", channel: "repo" }, NOTHING)).toThrow(
      expect.objectContaining({
        code: "NATIVE_FLAG",
        exitCode: 2,
        message:
          "--rulesync-install goes with mode rulesync only: in mode native the project runs no rulesync; nothing was written",
      }),
    );
    for (const generated of ["ignore", "commit"] as const)
      expect(() => resolveAnswers({ mode: "native", generated }, NOTHING)).toThrow(
        expect.objectContaining({
          code: "NATIVE_FLAG",
          exitCode: 2,
          message:
            "--generated goes with mode rulesync only: mode native commits the harness's files; nothing was written",
        }),
      );
  });

  it("refuses a channel when the recorded mode is native", () => {
    const recorded = resolveAnswers({ mode: "native" }, NOTHING);
    expect(() => resolveAnswers({ channel: "global" }, { ...NOTHING, recorded })).toThrow(
      expect.objectContaining({ code: "NATIVE_FLAG", exitCode: 2 }),
    );
  });
});

// A third-party template: its own module and variables, its own variable named as a universal answer, and
// no prefix, which a template that needs none does not declare.
const notes = parseData(
  manifestSchema,
  {
    id: "notes",
    version: "1.0.0",
    format: "rulesync",
    ownctx: ">=0.0.0",
    modules: { notes: { description: "notes kept per change" }, log: {} },
    variables: {
      mode: { type: "string", question: "Which mode?", default: "custom" },
      teamName: { type: "string", question: "Team", default: "core" },
      notesFolder: {
        type: "folder",
        question: "Notes folder",
        default: "notes",
        detect: { paths: ["notes"] },
        module: "notes",
      },
    },
    files: [{ source: "" }],
  },
  "manifest.json",
);
const THIRD: AnswerContext = { ...NOTHING, manifest: notes };

describe("resolveAnswers, a template's variables and modules", () => {
  it("proposes each variable the template declares, the detected value else its default, and records it (template variables asked)", () => {
    const detected = { notesFolder: "docs/notes" };
    expect(resolveAnswers({ modules: ["notes"] }, { ...THIRD, detected }).variables).toEqual({
      mode: "custom",
      teamName: "core",
      notesFolder: "docs/notes",
    });
    expect(
      resolveAnswers({ modules: ["notes"], variables: { teamName: "web" } }, THIRD).variables,
    ).toEqual({ mode: "custom", teamName: "web", notesFolder: "notes" });
  });

  it("proposes a detected value only when the variable's checks accept it", () => {
    const detected = { notesFolder: ".git/notes" };
    expect(resolveAnswers({ modules: ["notes"] }, { ...THIRD, detected }).variables).toMatchObject({
      notesFolder: "notes",
    });
  });

  it("records no variable of a module that is not installed, even given (module-scoped variable not recorded)", () => {
    const given = { variables: { notesFolder: "docs/notes" } };
    expect(resolveAnswers({ ...given, modules: [] }, THIRD).variables).toEqual({
      mode: "custom",
      teamName: "core",
    });
  });

  // ownctx's values live under ownctx, apart from the template's own
  it("asks the universal answers itself, apart from a template variable of the same name", () => {
    const answers = resolveAnswers({}, THIRD);
    expect(answers.mode).toBe("rulesync");
    expect(answers.variables).toHaveProperty("mode", "custom");
  });
});

describe("resolveAnswers, a default from the project folder and the template's modules", () => {
  it("proposes a default that reads the project folder's name with the name of the run's project", () => {
    const named = parseData(
      manifestSchema,
      {
        id: "named",
        version: "1.0.0",
        format: "rulesync",
        ownctx: ">=0.0.0",
        variables: { prefix: { type: "string", default: "{{ ownctx.project.name }}" } },
        files: [{ source: "" }],
      },
      "manifest.json",
    );
    expect(
      resolveAnswers({}, { ...NOTHING, manifest: named, folderName: "acme" }).variables,
    ).toEqual({
      prefix: "acme",
    });
  });

  it("accepts the template's own module and refuses one it does not declare, naming its modules (module names come from the template)", () => {
    expect(resolveAnswers({ modules: ["log", "notes"] }, THIRD).modules).toEqual(["notes", "log"]);
    expect(() => resolveAnswers({ modules: ["decisions"] }, THIRD)).toThrow(
      "the template notes has no module decisions: choose among notes, log; nothing was written",
    );
  });

  it("refuses a variable the template does not declare, and a value its checks refuse", () => {
    expect(() => resolveAnswers({ variables: { team: "web" } }, THIRD)).toThrow(
      "manifest.json (the answers): variables.team: unknown key",
    );
    expect(() =>
      resolveAnswers({ modules: ["notes"], variables: { notesFolder: "../x" } }, THIRD),
    ).toThrow("--var notesFolder: expected a relative folder inside the project");
  });

  it.each([
    ["a number that does not parse", "reviewers", "three", "--var reviewers: expected a number"],
    [
      "a boolean that does not parse",
      "strictMode",
      "yes",
      "--var strictMode: expected true or false",
    ],
  ])("refuses %s with INVALID_VAR and exit 2", (_, key, value, message) => {
    expect(() =>
      resolveAnswers({ modules: ["typed"], variables: { [key]: value } }, NOTHING),
    ).toThrow(
      expect.objectContaining({
        code: "INVALID_VAR",
        exitCode: 2,
        message: expect.stringContaining(message),
      }),
    );
  });
});

describe("resolveAnswers with managed defaults and policy", () => {
  it("applies managed defaults as fallbacks and lets recorded answers and CLI input override them", () => {
    const withPackage = {
      ...NOTHING,
      report: { harnesses: ["claudecode"], manifests: ["package.json"] },
      defaults: {
        harnesses: ["copilot"],
        mode: "rulesync" as const,
        generated: "commit" as const,
        rulesyncInstall: "global" as const,
      },
    };
    expect(resolveAnswers({}, withPackage)).toMatchObject({
      mode: "rulesync",
      harnesses: ["copilot"],
      generated: "commit",
      channel: "global",
    });

    // Managed default mode: "native" produces a native answer using defaults.harnesses[0].
    expect(
      resolveAnswers({}, { ...withPackage, defaults: { harnesses: ["copilot"], mode: "native" } }),
    ).toEqual({
      mode: "native",
      harnesses: ["copilot"],
      modules: [],
      variables: { prefix: "project", changesFolder: "changes" },
    });

    // Recorded answers win over managed defaults, and explicit CLI input wins over both.
    expect(resolveAnswers({}, { ...withPackage, recorded: RECORDED })).toEqual(RECORDED);
    expect(
      resolveAnswers(
        { harnesses: ["cursor"], generated: "ignore", channel: "repo" },
        { ...withPackage, recorded: RECORDED },
      ),
    ).toMatchObject({
      harnesses: ["cursor"],
      generated: "ignore",
      channel: "repo",
    });
  });

  it("narrows managed defaults and built-in fallbacks to policy-allowed choices", () => {
    const narrowed = resolveAnswers(
      {},
      {
        ...NOTHING,
        report: { harnesses: ["claudecode"], manifests: ["package.json"] },
        defaults: {
          harnesses: ["cursor", "copilot"],
          mode: "rulesync",
          generated: "ignore",
          rulesyncInstall: "repo",
        },
        policy: {
          allowedHarnesses: ["copilot"],
          allowedModes: ["rulesync"],
          allowedGenerated: ["commit"],
          allowedRulesyncInstall: ["global"],
        },
      },
    );
    expect(narrowed).toMatchObject({
      mode: "rulesync",
      harnesses: ["copilot"],
      generated: "commit",
      channel: "global",
    });

    // When neither defaults nor detected harnesses are permitted, falls back to first allowed harness.
    const fallback = resolveAnswers(
      {},
      {
        ...NOTHING,
        defaults: { harnesses: ["cursor"] },
        policy: { allowedHarnesses: ["codexcli"] },
      },
    );
    expect(fallback.harnesses).toEqual(["codexcli"]);
  });

  it.each([
    [
      "disallowed mode",
      { mode: "native" as const },
      { allowedModes: ["rulesync" as const] },
      "policy.allowedModes",
    ],
    [
      "disallowed harness",
      { harnesses: ["cursor"] },
      { allowedHarnesses: ["copilot"] },
      "policy.allowedHarnesses",
    ],
    [
      "disallowed generated setting",
      { generated: "commit" as const },
      { allowedGenerated: ["ignore" as const] },
      "policy.allowedGenerated",
    ],
    [
      "disallowed rulesync install channel",
      { channel: "repo" as const },
      { allowedRulesyncInstall: ["global" as const] },
      "policy.allowedRulesyncInstall",
    ],
  ])("refuses %s with POLICY_VIOLATION and exit 1", (_label, input, policy, expectedMessage) => {
    expect(() => resolveAnswers(input, { ...NOTHING, policy })).toThrow(
      expect.objectContaining({
        code: "POLICY_VIOLATION",
        exitCode: 1,
        message: expect.stringContaining(expectedMessage),
      }),
    );
  });
});
