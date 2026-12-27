// Collects the project files each target's import reads: own folders, root and nested root
// files, and shared folders imported once.
import { join } from "node:path";
import { FEATURES } from "../../engines/rulesync/rulesync-config.ts";
import { detect, type DetectReport } from "../detect/detect.ts";
import type { Marker } from "../detect/detect-markers.ts";
import { factsFromTargets, markersOf } from "../rulesync/rulesync-detect.ts";
import { filesUnder } from "../../core/files.ts";
import { isFile } from "./import-run.ts";
import { probeTargetPaths, type TargetPaths } from "../../engines/rulesync/rulesync-paths.ts";
import type { Rulesync } from "../../engines/rulesync/rulesync-run.ts";

// Detection's places a target writes that an import reads: a folder of an imported feature, or a
// root file (not a config file or a hooks file).
const importedMarkers = (paths: TargetPaths): Marker[] =>
  markersOf(paths).filter((m) =>
    m.dir ? m.features.some((f) => FEATURES.includes(f)) : m.features.includes("root"),
  );

/** The files one import reads, for its target, and the places they come from. */
export interface ImportSources {
  readonly target: string;
  readonly paths: readonly string[];
  readonly roots: readonly string[];
  readonly markers: readonly Marker[];
}

export interface ImportSourceInput {
  readonly root: string;
  readonly known: ReadonlyMap<string, TargetPaths | null>;
  readonly report: DetectReport;
  readonly targets: readonly string[];
}

async function filesAt(root: string, markers: readonly Marker[]): Promise<string[]> {
  const lists = await Promise.all(
    markers.map(async (m) => {
      // A place of the target that is a file or cannot be read gives the import nothing.
      if (m.dir)
        try {
          return filesUnder(root, m.path).map((rel) => `${m.path}${rel}`);
        } catch {
          return [];
        }
      return (await isFile(join(root, m.path))) ? [m.path] : [];
    }),
  );
  return lists.flat();
}

/** Each detected or selected target's files, the shared folders aside, with its nested root files. */
export async function targetSources(input: ImportSourceInput): Promise<ImportSources[]> {
  const { root, known, report, targets: selectedTargets } = input;
  const shared = new Set(report.shared.map((s) => s.path));
  const targets = [...new Set([...report.harnesses, ...selectedTargets])];
  const all = await Promise.all(
    targets.map(async (target): Promise<ImportSources | null> => {
      const paths = known.get(target) ?? null;
      if (paths === null) return null;
      const markers = importedMarkers(paths).filter((m) => !shared.has(m.path));
      const nested = report.nested.filter((p) => paths.nested.includes(p.split("/").at(-1) ?? ""));
      const files = [...new Set([...(await filesAt(root, markers)), ...nested])];
      const roots = paths.roots.filter((r) => files.includes(r));
      return files.length === 0 ? null : { target, paths: files, roots, markers };
    }),
  );
  return all.filter((sources) => sources !== null);
}

/**
 * Each folder several targets write (`.agents/skills/`), imported once through the first selected
 * target that writes it, else the first detected one; a folder no such target writes goes to `notes`.
 */
export async function sharedSources(
  input: ImportSourceInput,
  notes: string[],
): Promise<ImportSources[]> {
  const { root, known, report, targets } = input;
  const all = await Promise.all(
    report.shared.map(async (folder): Promise<ImportSources | null> => {
      const target =
        targets.find((t) => folder.targets.includes(t)) ??
        report.harnesses.find((t) => folder.targets.includes(t));
      const paths = target === undefined ? null : (known.get(target) ?? null);
      if (target === undefined || paths === null) {
        notes.push(
          `${folder.path} is shared by ${folder.targets.join(", ")}; select one of them to import it. Left as is.`,
        );
        return null;
      }
      const markers = importedMarkers(paths).filter((m) => m.path === folder.path);
      const files = await filesAt(root, markers);
      return files.length === 0 ? null : { target, paths: files, roots: [], markers };
    }),
  );
  return all.filter((sources) => sources !== null);
}

async function singleTargetSources(
  input: Omit<ImportSourceInput, "targets">,
  target: string,
): Promise<ImportSources> {
  const found = { ...input, targets: [target] };
  const all = [...(await targetSources(found)), ...(await sharedSources(found, []))].filter(
    (s) => s.target === target,
  );
  return {
    target,
    paths: all.flatMap((s) => s.paths),
    roots: all.flatMap((s) => s.roots),
    markers: all.flatMap((s) => s.markers),
  };
}

/** `target`'s sources in the project at `root`, from detection over the paths rulesync writes for it. */
export async function detectedSources(
  root: string,
  target: string,
  rulesync: Rulesync,
): Promise<ImportSources> {
  const known = await probeTargetPaths([target], rulesync);
  return singleTargetSources(
    { root, known, report: await detect(root, { facts: factsFromTargets(known) }) },
    target,
  );
}
