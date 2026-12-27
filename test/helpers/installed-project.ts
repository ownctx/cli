// Projects for in-process module and mode tests: a Go project after `ownctx install --yes`
// (fresh or copied from a per-file `beforeAll` fixture), file edits, and refusal assertions.
import { cp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createFixture, type FsFixture } from "fs-fixture";
import { afterAll, beforeAll } from "vite-plus/test";
import { CliError } from "../../src/core/output.ts";
import { FIXTURE_TEMPLATE } from "./fixture-template.ts";
import { cli } from "./in-process.ts";
import { contents, PROJECT, read } from "./project.ts";
import { sandbox } from "./sandbox.ts";
import type { Files, Scratch } from "./scratch.ts";

/** The setup skill's mode overlay, the one source file a switch between the channels changes. */
export const SETUP_RULESYNC_FILE = ".rulesync/skills/project-setup/rulesync.md";

/** `path` under `root` with `change` applied to its text. */
export async function edit(
  root: string,
  path: string,
  change: (text: string) => string,
): Promise<void> {
  await writeFile(join(root, path), change(read(root, path)));
}

const hasTemplateArg = (args: readonly string[]): boolean =>
  args.some(
    (arg) =>
      arg.startsWith("./") ||
      arg.startsWith("../") ||
      arg.startsWith("/") ||
      arg.startsWith("npm:") ||
      arg.startsWith("gh:") ||
      arg.startsWith("@"),
  );

/** A sandbox (see `sandbox`) holding `files` after `ownctx install [fixture] --yes --trust <args>` run in process. */
export async function installed(args: readonly string[], files: Files = PROJECT): Promise<Scratch> {
  const project = await sandbox({ files });
  try {
    const template = hasTemplateArg(args) ? [] : [FIXTURE_TEMPLATE];
    await cli(project.project, ["install", ...template, "--yes", "--trust", ...args]);
    return project;
  } catch (error) {
    await project[Symbol.asyncDispose]();
    throw error;
  }
}

/**
 * A project from `once` (see `installedOnce`) with every file committed, as a team commits after
 * install: module commands refuse to write a core file with uncommitted changes.
 */
export async function committed(once: () => Promise<Scratch>): Promise<Scratch> {
  const project = await once();
  try {
    await project.commit("ownctx init");
    return project;
  } catch (error) {
    await project[Symbol.asyncDispose]();
    throw error;
  }
}

/**
 * How `ownctx <args>` refused in `root`: the `CliError`'s exit code and message, the `parts` its
 * message misses, and whether the tree is byte for byte what it was; `{ error }` when the command
 * threw anything else or nothing.
 */
export async function refusal(root: string, args: readonly string[], ...parts: readonly string[]) {
  const before = contents(root);
  const error = await cli(root, args).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof CliError)) return { error };
  const { exitCode, message } = error;
  const missing = parts.filter((part) => !message.includes(part));
  return { exitCode, message, missing, unchanged: isDeepStrictEqual(contents(root), before) };
}

/**
 * What `refusal` returns, beside the message, for an exit 1 whose message holds every part asked, the
 * tree unchanged: `toMatchObject` it; a failure lists the parts missing from the message.
 */
export const REFUSED = { exitCode: 1, missing: [], unchanged: true } as const;

// A hook's own timeout: the project sets the integration timeout for tests only, and an install
// resolves rulesync, runs it once per short-list target, and generates.
const INSTALL_TIMEOUT = 120_000;

/**
 * The project of `installed(args, files)`, made once in `beforeAll`: each call returns a new sandbox
 * holding a copy of it, git repository included, so a file's tests pay for one install.
 */
export function installedOnce(
  args: readonly string[],
  files: Files = PROJECT,
): () => Promise<Scratch> {
  let saved: FsFixture | undefined;
  beforeAll(async () => {
    await using project = await installed(args, files);
    saved = await createFixture({});
    await cp(project.project, saved.path, { recursive: true });
  }, INSTALL_TIMEOUT);
  afterAll(async () => {
    await saved?.rm();
  });
  return async () => {
    if (saved === undefined) throw new Error("installedOnce: its beforeAll did not run");
    const project = await sandbox({ git: false });
    await cp(saved.path, project.project, { recursive: true });
    return project;
  };
}
