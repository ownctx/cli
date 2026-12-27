// The projects of the upgrade tests: the files of one a previous template version installed, its
// merge base stored (./upgrade-base.ts); its state; and the folder where upgrade stages its conflicts.
// The base this version's install would store: ./previous-version-projects.ts.
import { dirname, join } from "node:path";
import * as v from "valibot";
import pkg from "../../package.json" with { type: "json" };
import { findTemplate, readAllRecords } from "../../src/core/record.ts";
import { runRulesync } from "../../src/engines/rulesync/rulesync-run.ts";
import { toTemplateView } from "../../src/features/install/install-reconcile.ts";
import { FIXTURE_TEMPLATE } from "./fixture-template.ts";
import { cli } from "./in-process.ts";
import { contents, filesOf, PROJECT, read } from "./project.ts";
import { repositoryRulesync } from "./repository-rulesync.ts";
import { sandbox } from "./sandbox.ts";
import type { Files, Scratch } from "./scratch.ts";
import { basePathFor, storeBase } from "./upgrade-base.ts";
import { PREVIOUS_VERSION, rendered } from "./upgrade-renders.ts";

// A path of the project in its sandbox's fixture, whose project folder is `project/`.
const at = (path: string): string => `project/${path}`;
const Table = v.record(v.string(), v.unknown());

/** The merged per-template view for `id` (or the sole installed template) in `root`. */
export function recorded(root: string, id?: string) {
  const records = readAllRecords(root, pkg.version);
  if (id !== undefined) {
    const entry = findTemplate(records, id);
    if (entry === null) throw new Error(`no recorded template "${id}" in ${root}`);
    return toTemplateView(entry, records);
  }
  const sole = records.templates.length === 1 ? records.templates[0] : undefined;
  if (sole === undefined) {
    throw new Error(
      `expected 1 recorded template in ${root}, found ${String(records.templates.length)}`,
    );
  }
  return toTemplateView(sole, records);
}

/**
 * The files of a project the previous version installed with `install --yes --generated commit <args>`:
 * this version's install with the sources and version of the previous render from `template`, the harness
 * files generated from them, and that render stored as the merge base.
 */
export async function installedBy(template: string, args: readonly string[] = []): Promise<Files> {
  await using project = await sandbox({ files: PROJECT });
  const root = project.project;
  const before = new Set(filesOf(root));
  await cli(root, [
    "install",
    FIXTURE_TEMPLATE,
    "--yes",
    "--trust",
    "--generated",
    "commit",
    ...args,
  ]);
  const view = recorded(root);
  const { answers } = view;
  const templateId = view.template.id;
  const kept = new Set([
    ".ownctx/record.json",
    basePathFor(templateId),
    "rulesync.jsonc",
    ".gitignore",
  ]);
  const generatedFiles = filesOf(root).filter(
    (path) => !before.has(path) && !path.startsWith(".rulesync/") && !kept.has(path),
  );
  const base = rendered(answers, template);
  const sources = new Set(base.map((file) => file.path));
  const dropped = rendered(answers).filter((file) => !sources.has(file.path));
  const gone = [...generatedFiles, ...dropped.map((file) => file.path)];
  await Promise.all(gone.map((path) => project.fs.rm(at(path))));
  await Promise.all(
    base.map(async (file) => {
      await project.fs.mkdir(dirname(at(file.path)));
      await project.fs.writeFile(at(file.path), file.content);
    }),
  );
  const rawRecord = v.parse(Table, JSON.parse(read(root, ".ownctx/record.json")));
  await project.fs.writeFile(
    at(".ownctx/record.json"),
    `${JSON.stringify({ ...rawRecord, ownctx: PREVIOUS_VERSION }, null, 2)}\n`,
  );
  await storeBase(root, new Map(base.map((file) => [file.path, file.content])), templateId);
  await runRulesync(await repositoryRulesync(), ["generate"], {
    cwd: root,
  });
  return contents(root);
}

/** `.ownctx/conflicts/`, the self-ignoring folder where upgrade stages its conflicts. */
export const stageIn = (root: string): string => join(root, ".ownctx", "conflicts");

/** This version's render for the answers `root` records: the base a write or upgrade stores. */
export const nextOf = (root: string, id?: string): ReadonlyMap<string, string> =>
  new Map(rendered(recorded(root, id).answers).map((file) => [file.path, file.content]));

/** `git status --porcelain --untracked-files=all` stdout in `project`. */
export const gitStatus = async (project: Scratch): Promise<string> =>
  (await project.git("status", "--porcelain", "--untracked-files=all")).stdout;

/** The `template` report of `ownctx upgrade --dry-run --json <args>`. */
export async function checked(root: string, ...args: readonly string[]): Promise<unknown> {
  const document = (await cli(root, ["upgrade", "--dry-run", "--json", ...args])).document();
  const report =
    typeof document === "object" && document !== null && "report" in document
      ? document.report
      : undefined;
  return typeof report === "object" && report !== null && "template" in report
    ? report.template
    : undefined;
}
