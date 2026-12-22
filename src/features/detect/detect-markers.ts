// Generic target marker and facts types and pure lookups used by project agent detection.
// Rulesync-specific marker derivation lives in `src/features/rulesync/rulesync-detect.ts`.

/** A place a target writes: a root file or a folder ending in `/`. */
export interface Marker {
  readonly path: string;
  readonly dir: boolean;
  /** The features written there, `root` for a root file. */
  readonly features: readonly string[];
}

export interface Facts {
  readonly target: string;
  readonly markers: readonly Marker[];
  readonly roots: readonly string[];
  readonly nested: readonly string[];
}

export type FactsList = readonly Facts[];

export const allMarkers = (facts: FactsList): Marker[] => [
  ...new Map(
    facts.flatMap((fact) => fact.markers).map((marker) => [marker.path, marker] as const),
  ).values(),
];

export const rootNamesOf = (facts: FactsList): string[] => [
  ...new Set(facts.flatMap((fact) => fact.roots.filter((r) => !r.includes("/")))),
];

interface Writers {
  readonly marker: Marker;
  readonly targets: readonly string[];
}

export function writersOf(facts: FactsList): Writers[] {
  const writers = new Map<string, { marker: Marker; targets: string[] }>();
  for (const { target, markers } of facts) {
    for (const marker of markers) {
      const known = writers.get(marker.path) ?? { marker, targets: [] };
      known.targets.push(target);
      writers.set(marker.path, known);
    }
  }
  return [...writers.values()];
}
