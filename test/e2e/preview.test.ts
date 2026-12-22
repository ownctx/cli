// The confirmation on a real terminal, through the installed CLI: the confirmation every writing
// command asks, its no and its cancel, and the typed questions, which end on its yes; the dry run,
// the re-run, the no-terminal refusal, and what a yes writes run in process under `src/commands/`.
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import spawn from "nano-spawn";
import { describe, expect, it } from "vite-plus/test";
import { FIXTURE_TEMPLATE } from "../helpers/fixture-template.ts";
import { withExclude as contents } from "../helpers/project.ts";
import { v3RecordedIn } from "../helpers/record.ts";
import { scratch } from "./helpers/scratch.ts";
import { FIRST_PROMPT, ownctxTty } from "./helpers/tty.ts";

// Every answer as a flag, so a terminal run asks only the confirmation.
const ANSWERS = [
  "--var",
  "prefix=demo",
  "--mode",
  "rulesync",
  "--rulesync-install",
  "repo",
  "--harness",
  "claudecode",
  "--modules",
  "none",
  "--generated",
  "ignore",
  "--var",
  "changesFolder=changes",
];

const PROJECT = { "package.json": '{ "name": "app" }\n' };

async function createOfficialCatalogFixture(
  root: string,
  env: Readonly<Record<string, string | undefined>>,
): Promise<{ readonly catalogUrl: string; readonly templatesUrl: string }> {
  const catalogRepo = join(root, "official-catalog");
  const templatesRepo = join(root, "official-templates");
  await mkdir(join(catalogRepo, "templates", "ownctx", "rulesync"), { recursive: true });
  await mkdir(join(templatesRepo, "rulesync"), { recursive: true });
  await cp(FIXTURE_TEMPLATE, join(templatesRepo, "rulesync", "fixture"), { recursive: true });
  await writeFile(
    join(catalogRepo, "catalog.json"),
    JSON.stringify({
      name: "ownctx",
      description: "Official test catalog",
      categories: ["workflow"],
    }),
  );
  await writeFile(
    join(catalogRepo, "templates", "ownctx", "rulesync", "fixture.json"),
    JSON.stringify({
      description: "Fixture template",
      source: "gh:ownctx/templates/rulesync/fixture",
      categories: ["workflow"],
      license: "MIT",
      scope: "project",
    }),
  );
  await writeFile(
    join(catalogRepo, "templates", "ownctx", "rulesync", "second.json"),
    JSON.stringify({
      description: "Second official template",
      source: "gh:ownctx/templates/rulesync/fixture",
      categories: ["workflow"],
      license: "MIT",
      scope: "project",
    }),
  );
  const gitEnv = { ...env, GIT_CONFIG_COUNT: undefined };
  await Promise.all(
    [catalogRepo, templatesRepo].map(async (repo) => {
      await spawn("git", ["init", "-b", "main"], { cwd: repo, env: gitEnv });
      await spawn("git", ["add", "."], { cwd: repo, env: gitEnv });
      await spawn("git", ["commit", "-m", "init"], { cwd: repo, env: gitEnv });
    }),
  );
  return {
    catalogUrl: pathToFileURL(catalogRepo).href,
    templatesUrl: pathToFileURL(templatesRepo).href,
  };
}

describe("confirmation", () => {
  it.each([
    ["a no", "n"],
    ["a cancel", "\u0003"],
  ])("writes nothing and exits 130 on %s", async (_, key) => {
    await using project = await scratch({ files: PROJECT });
    const before = contents(project.project);
    using terminal = ownctxTty(["install", FIXTURE_TEMPLATE, "--trust", ...ANSWERS], {
      cwd: project.project,
      env: project.env,
    });
    await terminal.waitFor("Write these files?", FIRST_PROMPT);
    terminal.write(key);
    expect(await terminal.exit).toBe(130);
    expect(contents(project.project)).toEqual(before);
  });
});

describe("the questions on a terminal, then the confirmation", () => {
  it("records the channel picked with the arrow keys and the typed name, asked from template through mode and variables", async () => {
    await using project = await scratch({ files: PROJECT });
    const { catalogUrl, templatesUrl } = await createOfficialCatalogFixture(
      project.home,
      project.env,
    );
    const env = {
      ...project.env,
      OWNCTX_OFFICIAL_CATALOG: "true",
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: `url.${catalogUrl}.insteadOf`,
      GIT_CONFIG_VALUE_0: "https://github.com/ownctx/catalog.git",
      GIT_CONFIG_KEY_1: `url.${templatesUrl}.insteadOf`,
      GIT_CONFIG_VALUE_1: "https://github.com/ownctx/templates.git",
    };
    using terminal = ownctxTty(["install"], { cwd: project.project, env });
    const answer = async (question: string, keys: string): Promise<void> => {
      await terminal.waitFor(question, FIRST_PROMPT);
      terminal.write(keys);
    };
    // Question order (two official catalog templates exist, so template is asked first).
    await answer("Template —", "\r");
    await answer("Harnesses —", "\r");
    await answer("Mode —", "\r");
    await answer("where the project installs rulesync", "\u001B[B\r");
    await answer("Generated files —", "\r");
    await answer("Modules —", "\r");
    // The name's field holds the proposed "project": erased, then typed.
    await answer("Context name", `${"\u007F".repeat("project".length)}demo\r`);
    await answer("Change folder", "\r");
    await answer("Write these files?", "y");
    expect(await terminal.exit).toBe(0);
    const record = v3RecordedIn(project.project);
    expect(record).toMatchObject({
      channel: "global",
      generated: "ignore",
      templates: {
        fixture: {
          mode: "rulesync",
          modules: [],
          variables: { prefix: "demo" },
        },
      },
    });
    expect(record.templates["fixture"]?.harnesses).toBeUndefined();
    expect(
      JSON.parse(await readFile(join(project.project, "rulesync.local.jsonc"), "utf8")),
    ).toMatchObject({
      targets: ["agentsmd"],
    });
  });
});
