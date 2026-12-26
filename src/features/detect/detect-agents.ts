// The AI coding agent harnesses a project shows and their files: the targets whose markers exist,
// the folders several targets share, the root, nested, and personal files, and every file in the
// targets' top folders.
import { glob } from "node:fs/promises";
import { join } from "node:path";
import { filesUnder } from "../../core/files.ts";
import { sepToSlash } from "../../core/text.ts";
import { CI_FOLDERS, SKIPPED_FOLDERS } from "./detect-lists.ts";
import {
  allMarkers,
  type FactsList,
  type Marker,
  rootNamesOf,
  writersOf,
} from "./detect-markers.ts";
import { have, kindOf } from "./detect-read.ts";

// The catch-all target: root and nested AGENTS.md alone detect it, since every other writer of AGENTS.md
// has paths of its own.
const CATCH_ALL = "agentsmd";

interface SharedFolder {
  readonly path: string;
  readonly dir: boolean;
  readonly targets: readonly string[];
}

export interface AgentsReport {
  /** The harnesses (Rulesync target ids) the project's files show. */
  readonly harnesses: readonly string[];
  /** A folder several targets write (`.agents/skills/`): detected for none, for the developer to pick. */
  readonly shared: readonly SharedFolder[];
  /** The root files, every nested AGENTS.md and CLAUDE.md, and the targets' markers the project has. */
  readonly agentFiles: readonly string[];
  /** A developer's own root file beside the team one (`CLAUDE.local.md`). */
  readonly personal: readonly string[];
  /** Every nested AGENTS.md and CLAUDE.md. */
  readonly nested: readonly string[];
  /** Every file in the targets' top folders, read by an import or not. */
  readonly folderFiles: readonly string[];
}

async function filesIn(root: string, rel: string): Promise<string[]> {
  // A target's top folder may be a file in the project (`.clinerules`).
  if ((await kindOf(join(root, rel))) !== "dir") return [];
  try {
    return filesUnder(root, rel).map((path) => `${rel}/${path}`);
  } catch (error) {
    // Detection reads a host it does not own: a folder it may not read lists nothing.
    if (
      error instanceof Error &&
      "code" in error &&
      ["EACCES", "EPERM"].includes(String(error.code))
    )
      return [];
    throw error;
  }
}

async function nestedAgents(real: string): Promise<string[]> {
  const found: string[] = [];
  for await (const path of glob("**/{AGENTS,CLAUDE}.md", {
    cwd: real,
    exclude: ["**/.*", ...SKIPPED_FOLDERS.map((name) => `**/${name}`)],
  })) {
    const name = sepToSlash(path);
    if (name.includes("/")) found.push(name);
  }
  return found.toSorted();
}

const markerExists = async (root: string, marker: Marker): Promise<boolean> =>
  (await kindOf(join(root, marker.path))) === (marker.dir ? "dir" : "file");

// The targets the project's files show: a marker only that target writes exists; root or nested AGENTS.md
// with no other writer detected shows the catch-all. A marker several targets write is listed as shared.
async function detectTargets(
  root: string,
  facts: FactsList,
  nested: readonly string[],
): Promise<Pick<AgentsReport, "shared" | "harnesses">> {
  const all = writersOf(facts);
  const exists = await Promise.all(all.map(({ marker }) => markerExists(root, marker)));
  const found = all.filter((_, index) => exists[index] === true);
  const harnesses = facts
    .map(({ target }) => target)
    .filter((target) => found.some(({ targets }) => targets.length === 1 && targets[0] === target));
  const catchAll = facts.find(({ target }) => target === CATCH_ALL);
  if (catchAll !== undefined && !harnesses.includes(CATCH_ALL)) {
    const own = catchAll.roots.filter((r) => !r.includes("/"));
    const nestedOwn = nested.filter((path) =>
      catchAll.nested.includes(path.split("/").pop() ?? ""),
    );
    const claimed = facts.some(
      ({ target, roots }) => harnesses.includes(target) && roots.some((r) => own.includes(r)),
    );
    const rootFiles = await Promise.all(own.map((r) => kindOf(join(root, r))));
    if (!claimed && (rootFiles.includes("file") || nestedOwn.length > 0)) harnesses.push(CATCH_ALL);
  }
  const rootNames = rootNamesOf(facts);
  const rootsOf = (target: string): readonly string[] =>
    facts.find((fact) => fact.target === target)?.roots ?? [];
  const shared = found
    .filter(
      ({ marker, targets }) =>
        targets.length > 1 &&
        !rootNames.includes(marker.path) &&
        !targets.every((target) => rootsOf(target).includes(marker.path)),
    )
    .map(({ marker, targets }) => ({ path: marker.path, dir: marker.dir, targets }));
  const order = facts.map(({ target }) => target);
  return { harnesses: harnesses.toSorted((a, b) => order.indexOf(a) - order.indexOf(b)), shared };
}

// Every file in the targets' top folders (`.claude/`, `.codex/`…), whether or not a target's import reads
// it; a folder that also holds CI files (`.github/`) only under the targets' markers.
async function agentFolderFiles(root: string, facts: FactsList): Promise<string[]> {
  const markers = allMarkers(facts).filter((marker) => marker.path.includes("/"));
  const folders = [...new Set(markers.map((marker) => marker.path.split("/")[0] ?? ""))].filter(
    (folder) => folder.startsWith("."),
  );
  const lists = await Promise.all(
    folders.map(async (folder) => {
      if (!CI_FOLDERS.some((ci) => ci.startsWith(`${folder}/`))) return filesIn(root, folder);
      const own = await Promise.all(
        markers
          .filter((marker) => marker.path.startsWith(`${folder}/`))
          .map(async (marker) => {
            if (marker.dir) return filesIn(root, marker.path.slice(0, -1));
            return (await markerExists(root, marker)) ? [marker.path] : [];
          }),
      );
      return own.flat();
    }),
  );
  return lists.flat();
}

async function agentFiles(
  root: string,
  facts: FactsList,
  nested: readonly string[],
): Promise<string[]> {
  const all = allMarkers(facts);
  const exists = await Promise.all(all.map((marker) => markerExists(root, marker)));
  const found = all.filter((_, index) => exists[index] === true).map((marker) => marker.path);
  return [
    ...found.filter((path) => !path.includes("/")).toSorted(),
    ...nested,
    ...found.filter((path) => path.includes("/")).toSorted(),
  ];
}

async function personalFiles(root: string, facts: FactsList): Promise<string[]> {
  const names = rootNamesOf(facts).map((name) => name.replace(/(\.[^.]+)$/u, ".local$1"));
  return (await have(root, names)).toSorted();
}

export async function agentsReport(real: string, facts: FactsList): Promise<AgentsReport> {
  const nested = await nestedAgents(real);
  const [found, folderFiles, files, personal] = await Promise.all([
    detectTargets(real, facts, nested),
    agentFolderFiles(real, facts),
    agentFiles(real, facts, nested),
    personalFiles(real, facts),
  ]);
  return { ...found, agentFiles: files, folderFiles, nested, personal };
}
