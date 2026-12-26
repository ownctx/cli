// Prompt branching of `answersFor`: a harness-format template skips the Harnesses, Mode, and
// Rulesync prompts unless a Rulesync opt-in flag (`--mode rulesync`, `--rulesync`, `--generated`, or
// another `--harness`) is passed, and any template with no modules skips the Modules prompt.
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { confirm, multiselect, select, text } from "../../core/prompts.ts";
import { type Manifest, manifestSchema } from "../../core/schemas/manifest-schema.ts";
import { parseData } from "../../core/schemas/schema-validate.ts";
import type { AnswerContext } from "./install-answers.ts";
import { askLocalHarnesses, askNativeHarnessChoice } from "./install-setup-prompts.ts";
import { answersFor, askReconfigure, type InstallFlags } from "./install-questions.ts";

vi.mock(import("../../core/prompts.ts"));

function manifestOf(input: Record<string, unknown>): Manifest {
  return parseData(
    manifestSchema,
    {
      id: "kit",
      version: "0.1.0",
      ownctx: ">=0.1.0",
      variables: {},
      files: [{ source: "root.md", path: "AGENTS.md" }],
      ...input,
    },
    "manifest.json",
  );
}

const CONTEXT_BASE: Omit<AnswerContext, "manifest"> = {
  recorded: undefined,
  report: { harnesses: [], manifests: ["package.json"] },
  detected: {},
  folderName: "demo",
  inGit: true,
};

const HARNESS_WITH_MODULES = manifestOf({
  format: "codexcli",
  modules: { notes: { description: "notes rule" } },
  variables: {
    team: { type: "string", default: "core", question: "Team name" },
    notesFolder: {
      type: "folder",
      default: "notes",
      question: "Notes folder",
      module: "notes",
    },
  },
});

const HARNESS_NO_MODULES = manifestOf({
  format: "antigravity-cli",
  variables: {
    team: { type: "string", default: "core", question: "Team name" },
  },
});

const HARNESS_NO_PROMPTS = manifestOf({
  format: "claudecode",
});

const UNLISTED_HARNESS = manifestOf({
  format: "orca",
});

const HARNESS_WITH_UNPROMPTED_VAR = manifestOf({
  format: "antigravity-cli",
  variables: {
    team: { type: "string", default: "core", question: "Team name" },
    limit: { type: "string", default: "150" },
  },
});

function stubTerminal(): void {
  for (const stream of [process.stdin, process.stdout, process.stderr]) {
    const before = Object.getOwnPropertyDescriptor(stream, "isTTY");
    Object.defineProperty(stream, "isTTY", { value: true, configurable: true, writable: true });
    onTestFinished(() => {
      if (before === undefined) Reflect.deleteProperty(stream, "isTTY");
      else Object.defineProperty(stream, "isTTY", before);
    });
  }
}

const title = (message: string): string => message.split(" — ")[0] ?? message;

function recordPrompts(options?: {
  readonly harnesses?: readonly string[];
  readonly mode?: string;
  readonly modules?: readonly string[];
  readonly texts?: Readonly<Record<string, string>>;
}): string[] {
  const asked: string[] = [];
  vi.mocked(multiselect).mockImplementation((message, _choices, initial) => {
    asked.push(title(message));
    if (message.startsWith("Harnesses") && options?.harnesses !== undefined)
      return Promise.resolve([...options.harnesses]);
    if (message.startsWith("Modules") && options?.modules !== undefined)
      return Promise.resolve([...options.modules]);
    return Promise.resolve([...initial]);
  });
  vi.mocked(select).mockImplementation((message, _choices, initial) => {
    asked.push(title(message));
    if (message.startsWith("Mode") && options?.mode !== undefined)
      return Promise.resolve(options.mode);
    return Promise.resolve(initial);
  });
  vi.mocked(confirm).mockImplementation((message, initial) => {
    asked.push(title(message));
    return Promise.resolve(initial ?? true);
  });
  vi.mocked(text).mockImplementation((message, initial) => {
    asked.push(title(message));
    return Promise.resolve(options?.texts?.[message] ?? initial);
  });
  return asked;
}

describe("answersFor on harness-format templates", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    stubTerminal();
  });

  it("skips Harnesses, Mode, and Rulesync prompts and asks only Modules and Variables", async () => {
    const asked = recordPrompts({
      modules: ["notes"],
      texts: { "Team name": "platform", "Notes folder": "docs/notes" },
    });
    const answers = await answersFor({}, { ...CONTEXT_BASE, manifest: HARNESS_WITH_MODULES });
    expect(asked).toEqual(["Modules", "Team name", "Notes folder"]);
    expect(answers).toEqual({
      mode: "native",
      harnesses: ["codexcli"],
      modules: ["notes"],
      variables: { team: "platform", notesFolder: "docs/notes" },
    });
  });

  it("still skips Rulesync prompts when --harness names the template's own harness", async () => {
    const asked = recordPrompts({ texts: { "Team name": "core" } });
    const flags: InstallFlags = { harness: ["antigravity-cli"] };
    const answers = await answersFor(flags, { ...CONTEXT_BASE, manifest: HARNESS_NO_MODULES });
    expect(asked).toEqual(["Team name"]);
    expect(answers).toEqual({
      mode: "native",
      harnesses: ["antigravity-cli"],
      modules: [],
      variables: { team: "core" },
    });
  });

  it.each([
    [HARNESS_NO_PROMPTS, "claudecode"],
    [UNLISTED_HARNESS, "orca"],
  ] as const)(
    "skips the Modules prompt when the %s template declares no modules",
    async (manifest, format) => {
      const asked = recordPrompts();
      const answers = await answersFor({}, { ...CONTEXT_BASE, manifest });
      expect(asked).toEqual([]);
      expect(answers).toEqual({
        mode: "native",
        harnesses: [format],
        modules: [],
        variables: {},
      });
    },
  );

  it("keeps Rulesync prompts when --mode rulesync is passed explicitly", async () => {
    const asked = recordPrompts({ harnesses: ["codexcli"], modules: [] });
    const answers = await answersFor(
      { mode: "rulesync" },
      { ...CONTEXT_BASE, manifest: HARNESS_WITH_MODULES },
    );
    expect(asked).toEqual(["Harnesses", "rulesync", "Generated files", "Modules", "Team name"]);
    expect(answers).toMatchObject({
      mode: "rulesync",
      harnesses: ["codexcli"],
      channel: "repo",
      generated: "ignore",
    });
  });

  it("keeps Mode and Rulesync prompts when --harness names a different harness", async () => {
    const asked = recordPrompts({ mode: "rulesync", modules: [] });
    const answers = await answersFor(
      { harness: ["claudecode"] },
      { ...CONTEXT_BASE, manifest: HARNESS_WITH_MODULES },
    );
    expect(asked).toEqual(["Mode", "rulesync", "Generated files", "Modules", "Team name"]);
    expect(answers).toMatchObject({
      mode: "rulesync",
      harnesses: ["claudecode"],
    });
  });

  it("skips variables without a question and carries their default through", async () => {
    const asked = recordPrompts({ texts: { "Team name": "platform" } });
    const answers = await answersFor(
      {},
      { ...CONTEXT_BASE, manifest: HARNESS_WITH_UNPROMPTED_VAR },
    );
    expect(asked).toEqual(["Team name"]);
    expect(answers.variables).toEqual({ team: "platform", limit: "150" });
  });
});

describe("streamlined interactive prompts in user scope and non-Git / non-Node directories", () => {
  const RULESYNC_MANIFEST = manifestOf({ format: "rulesync", scope: "both" });

  beforeEach(() => {
    vi.resetAllMocks();
    stubTerminal();
  });

  it("skips channel prompt (defaulting to global) when package.json is absent", async () => {
    const asked = recordPrompts({ harnesses: ["claudecode"], mode: "rulesync" });
    const answers = await answersFor(
      {},
      {
        ...CONTEXT_BASE,
        report: { harnesses: [], manifests: [] },
        inGit: true,
        manifest: RULESYNC_MANIFEST,
      },
    );
    expect(asked).toEqual(["Harnesses", "Mode", "Generated files"]);
    expect(answers).toMatchObject({ mode: "rulesync", channel: "global", generated: "ignore" });
  });

  it("skips generated prompt outside a Git repository while keeping channel when package.json exists", async () => {
    const asked = recordPrompts({ harnesses: ["claudecode"], mode: "rulesync" });
    const answers = await answersFor(
      {},
      {
        ...CONTEXT_BASE,
        report: { harnesses: [], manifests: ["package.json"] },
        inGit: false,
        manifest: RULESYNC_MANIFEST,
      },
    );
    expect(asked).toEqual(["Harnesses", "Mode", "rulesync"]);
    expect(answers).toMatchObject({ mode: "rulesync", channel: "repo" });
  });

  it("skips both channel and generated prompts in a non-Git parent directory without package.json", async () => {
    const asked = recordPrompts({ harnesses: ["claudecode"], mode: "rulesync" });
    const answers = await answersFor(
      {},
      {
        ...CONTEXT_BASE,
        report: { harnesses: [], manifests: [] },
        inGit: false,
        manifest: RULESYNC_MANIFEST,
      },
    );
    expect(asked).toEqual(["Harnesses", "Mode"]);
    expect(answers).toMatchObject({ mode: "rulesync", channel: "global" });
  });

  it("skips both channel and generated prompts in user scope and defaults channel to global even if package.json exists", async () => {
    const asked = recordPrompts({ harnesses: ["claudecode"], mode: "rulesync" });
    const answers = await answersFor(
      {},
      {
        ...CONTEXT_BASE,
        report: { harnesses: [], manifests: ["package.json"] },
        inGit: true,
        scope: "user",
        manifest: RULESYNC_MANIFEST,
      },
    );
    expect(asked).toEqual(["Harnesses", "Mode"]);
    expect(answers).toMatchObject({ mode: "rulesync", channel: "global" });
  });
});

describe("askReconfigure (ownctx reconfigure)", () => {
  const RULESYNC_WITH_MODULES = manifestOf({
    format: "rulesync",
    scope: "both",
    modules: { notes: { description: "notes rule" } },
    variables: {
      team: { type: "string", default: "core", question: "Team name" },
    },
  });

  beforeEach(() => {
    vi.resetAllMocks();
    stubTerminal();
  });

  it("re-prompts Modules and Variables (skipping Harnesses/Mode/Rulesync) in rulesync + ignore project scope", async () => {
    const asked = recordPrompts({ modules: ["notes"], texts: { "Team name": "platform" } });
    const answers = await askReconfigure(
      {},
      {
        ...CONTEXT_BASE,
        manifest: RULESYNC_WITH_MODULES,
        recorded: {
          mode: "rulesync",
          channel: "repo",
          generated: "ignore",
          harnesses: [],
          modules: [],
          variables: { team: "core" },
        },
      },
    );
    expect(asked).toEqual(["Modules", "Team name"]);
    expect(answers).toEqual({
      mode: "rulesync",
      channel: "repo",
      generated: "ignore",
      harnesses: [],
      modules: ["notes"],
      variables: { team: "platform" },
    });
  });

  it("re-prompts Harnesses via multiselect in generated: commit and in --user rulesync scope", async () => {
    const askedCommit = recordPrompts({
      harnesses: ["cursor", "codexcli"],
      modules: ["notes"],
      texts: { "Team name": "core" },
    });
    const commitAnswers = await askReconfigure(
      {},
      {
        ...CONTEXT_BASE,
        manifest: RULESYNC_WITH_MODULES,
        recorded: {
          mode: "rulesync",
          channel: "repo",
          generated: "commit",
          harnesses: ["claudecode"],
          modules: [],
          variables: { team: "core" },
        },
      },
    );
    expect(askedCommit).toEqual(["Harnesses", "Modules", "Team name"]);
    expect(commitAnswers.harnesses).toEqual(["cursor", "codexcli"]);

    vi.resetAllMocks();
    const askedUser = recordPrompts({
      harnesses: ["claudecode"],
      modules: [],
      texts: { "Team name": "personal" },
    });
    const userAnswers = await askReconfigure(
      { user: true },
      {
        ...CONTEXT_BASE,
        scope: "user",
        manifest: RULESYNC_WITH_MODULES,
        recorded: {
          mode: "rulesync",
          channel: "global",
          generated: "ignore",
          harnesses: ["cursor"],
          modules: [],
          variables: { team: "core" },
        },
      },
    );
    expect(askedUser).toEqual(["Harnesses", "Modules", "Team name"]);
    expect(userAnswers).toMatchObject({
      harnesses: ["claudecode"],
      variables: { team: "personal" },
    });
  });

  it("uses single-choice select for Harness in mode: native on a rulesync-format template, and skips Harness on direct native templates", async () => {
    const askedNativeRulesync = recordPrompts({ modules: [], texts: { "Team name": "core" } });
    vi.mocked(select).mockImplementation((message, _choices, _initial) => {
      askedNativeRulesync.push(title(message));
      return Promise.resolve("cursor");
    });
    const nativeFromRulesync = await askReconfigure(
      {},
      {
        ...CONTEXT_BASE,
        manifest: RULESYNC_WITH_MODULES,
        recorded: {
          mode: "native",
          harnesses: ["claudecode"],
          modules: [],
          variables: { team: "core" },
        },
      },
    );
    expect(askedNativeRulesync).toEqual(["Harness", "Modules", "Team name"]);
    expect(nativeFromRulesync).toMatchObject({ mode: "native", harnesses: ["cursor"] });

    vi.resetAllMocks();
    const askedDirectNative = recordPrompts({
      modules: ["notes"],
      texts: { "Team name": "platform", "Notes folder": "docs/notes" },
    });
    const directNative = await askReconfigure(
      {},
      {
        ...CONTEXT_BASE,
        manifest: HARNESS_WITH_MODULES,
        recorded: {
          mode: "native",
          harnesses: ["codexcli"],
          modules: [],
          variables: { team: "core" },
        },
      },
    );
    expect(askedDirectNative).toEqual(["Modules", "Team name", "Notes folder"]);
    expect(directNative).toMatchObject({
      mode: "native",
      harnesses: ["codexcli"],
      modules: ["notes"],
      variables: { team: "platform", notesFolder: "docs/notes" },
    });
  });
});

describe("managed policy narrowing and auto-selection in interactive prompts", () => {
  const RULESYNC_MANIFEST = manifestOf({ format: "rulesync", scope: "both" });

  beforeEach(() => {
    vi.resetAllMocks();
    stubTerminal();
  });

  it("narrows harness choices to policy.allowedHarnesses and auto-selects when a single option remains", async () => {
    let offeredHarnesses: readonly string[] = [];
    vi.mocked(multiselect).mockImplementation((_message, choices, _initial) => {
      offeredHarnesses = choices.map((choice) => choice.value);
      return Promise.resolve(["copilot"]);
    });

    const multi = await askLocalHarnesses(["claudecode"], {
      allowedHarnesses: ["copilot", "cursor"],
    });
    expect(offeredHarnesses).toEqual(["copilot", "cursor"]);
    expect(multi).toEqual(["copilot"]);

    vi.resetAllMocks();
    const single = await askLocalHarnesses(["claudecode"], {
      allowedHarnesses: ["copilot"],
    });
    expect(single).toEqual(["copilot"]);
    expect(vi.mocked(multiselect).mock.calls).toHaveLength(0);
  });

  it("switches harness prompt to single-select when policy locks mode to native and skips mode/rulesync prompts", async () => {
    let offeredNative: readonly string[] = [];
    const asked: string[] = [];
    vi.mocked(select).mockImplementation((message, choices) => {
      asked.push(title(message));
      offeredNative = choices.map((choice) => choice.value);
      return Promise.resolve("copilot");
    });

    const answers = await answersFor(
      {},
      {
        ...CONTEXT_BASE,
        manifest: RULESYNC_MANIFEST,
        policy: {
          allowedModes: ["native"],
          allowedHarnesses: ["copilot", "cursor"],
        },
      },
    );
    expect(asked).toEqual(["Harness"]);
    expect(offeredNative).toEqual(["copilot", "cursor"]);
    expect(answers).toEqual({
      mode: "native",
      harnesses: ["copilot"],
      modules: [],
      variables: {},
    });
  });

  it("auto-selects locked mode, channel, generated, and harness without prompting", async () => {
    const asked = recordPrompts();
    const answers = await answersFor(
      {},
      {
        ...CONTEXT_BASE,
        manifest: RULESYNC_MANIFEST,
        policy: {
          allowedHarnesses: ["copilot"],
          allowedModes: ["rulesync"],
          allowedRulesyncInstall: ["global"],
          allowedGenerated: ["commit"],
        },
      },
    );
    expect(asked).toEqual([]);
    expect(answers).toEqual({
      mode: "rulesync",
      harnesses: ["copilot"],
      channel: "global",
      generated: "commit",
      modules: [],
      variables: {},
    });
  });

  it("throws POLICY_VIOLATION when managed policy leaves zero eligible choices", async () => {
    expect(() => askLocalHarnesses(["claudecode"], { allowedHarnesses: [] })).toThrow(
      expect.objectContaining({ code: "POLICY_VIOLATION", exitCode: 1 }),
    );
    expect(() =>
      askNativeHarnessChoice("claudecode", ["claudecode", "cursor"], {
        allowedHarnesses: ["copilot"],
      }),
    ).toThrow(expect.objectContaining({ code: "POLICY_VIOLATION", exitCode: 1 }));
    await expect(
      answersFor(
        {},
        {
          ...CONTEXT_BASE,
          manifest: RULESYNC_MANIFEST,
          policy: { allowedModes: [] },
        },
      ),
    ).rejects.toMatchObject({ code: "POLICY_VIOLATION", exitCode: 1 });
  });
});
