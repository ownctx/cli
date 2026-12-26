// Rulesync-specific detection helpers: deriving target markers and facts from live probed target
// paths or the pre-install short-list marker table, and detecting whether `.rulesync/rules/`
// already holds a root rule.
import { join } from "node:path";
import {
  SAMPLE_SUBPROJECT_DIR,
  type Feature,
  SAMPLE_NAMES,
  type TargetPaths,
} from "../../engines/rulesync/rulesync-paths.ts";
import { isRootRule } from "../../engines/rulesync/rulesync-rules.ts";
import { SHORT_TARGET_FACTS } from "../detect/detect-lists.ts";
import type { Facts, Marker } from "../detect/detect-markers.ts";
import { list, readText } from "../detect/detect-read.ts";

// A generated path's marker: a root file, a file one folder down (`.github/copilot-instructions.md`), or a
// folder prefix up to depth 2 (`.claude/skills/`, `.clinerules/`); null for a path derived from a scope.
function markerOf(path: string): Pick<Marker, "dir" | "path"> | null {
  if (path.startsWith(SAMPLE_SUBPROJECT_DIR)) return null;
  const segments = path.split("/");
  const k = segments.findIndex((segment) => SAMPLE_NAMES.has(segment.split(".")[0] ?? ""));
  if (k === 0) return null;
  if (k > 0) return { path: `${segments.slice(0, Math.min(k, 2)).join("/")}/`, dir: true };
  if (segments.length <= 2) return { path, dir: false };
  return { path: `${segments.slice(0, 2).join("/")}/`, dir: true };
}

/**
 * The places a target writes, from its paths for the sample, each with the features written there.
 */
export function markersOf(found: TargetPaths): Marker[] {
  const markers = new Map<string, { path: string; dir: boolean; features: string[] }>();
  const features = Object.keys(found.features).filter(
    (key): key is Feature => key in found.features,
  );
  for (const feature of features)
    for (const path of found.features[feature]) {
      const place = markerOf(path);
      if (place === null) continue;
      const known = markers.get(place.path) ?? { ...place, features: [] };
      const name = !place.dir && found.roots.includes(path) ? "root" : feature;
      if (!known.features.includes(name)) known.features.push(name);
      markers.set(place.path, known);
    }
  return [...markers.values()];
}

function factsOf(target: string, found: TargetPaths): Facts {
  return { target, markers: markersOf(found), roots: found.roots, nested: found.nested };
}

/** Converts a map of rulesync target paths into generic detection `Facts`, skipping null entries. */
export function factsFromTargets(targets: ReadonlyMap<string, TargetPaths | null>): Facts[] {
  const facts: Facts[] = [];
  for (const [target, found] of targets) {
    if (found !== null) facts.push(factsOf(target, found));
  }
  return facts;
}

/** Pre-install detection `Facts` for the given targets from the minimal short-list marker table. */
export function shortTargetFacts(targets: readonly string[]): Facts[] {
  const facts: Facts[] = [];
  for (const target of targets) {
    if (Object.hasOwn(SHORT_TARGET_FACTS, target)) {
      const entry = SHORT_TARGET_FACTS[target];
      if (entry !== undefined) facts.push(entry);
    }
  }
  return facts;
}

/** Whether `.rulesync/rules/` already holds a rulesync root rule. */
export async function hasRootRule(root: string): Promise<boolean> {
  const names = (await list(root, ".rulesync/rules")).filter(
    (entry) => entry.file && entry.name.endsWith(".md"),
  );
  const texts = await Promise.all(names.map((entry) => readText(join(root, entry.path))));
  return texts.some((text) => text !== null && isRootRule(text));
}
