// One snapshot file per catalog under the OS cache folder: what the last fetch read, its commit, when it was fetched,
// and when a fetch was last attempted, keyed by a hash of the location and the ref; written atomically, so a
// listing that runs beside another reads one whole file. A snapshot that does not parse counts as none.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import * as v from "valibot";
import { catalogEntrySchema, catalogSchema } from "../../core/schemas/catalog-schema.ts";
import type { CatalogEntry, SkippedFile } from "./catalogs-read.ts";

/** A catalog's last fetch: where from, what it read, and when. */
export interface CatalogSnapshot {
  readonly location: string;
  /** The ref the declaration pins, null for the default branch. */
  readonly ref: string | null;
  readonly commit: string;
  readonly fetchedAt: string;
  readonly attemptedAt: string;
  readonly name: string;
  readonly entries: readonly CatalogEntry[];
  readonly skipped: readonly SkippedFile[];
}

// The cached snapshot shape for a catalog listing.
const { $schema: _, ...entryFields } = catalogEntrySchema.entries;
const text = v.string();
const snapshotSchema = v.object({
  location: text,
  ref: v.nullable(text),
  commit: text,
  fetchedAt: text,
  attemptedAt: text,
  name: catalogSchema.entries.name,
  entries: v.array(
    v.object({
      ...entryFields,
      name: text,
      namespace: text,
      id: text,
      format: text,
    }),
  ),
  skipped: v.array(v.object({ file: text, reason: text })),
});

/** The folder of the catalogs' snapshots, by the OS's convention for an application's cache. */
export function catalogCacheFolder(platform: NodeJS.Platform = process.platform): string {
  const env = process.env;
  if (platform === "win32") {
    const base = env["LOCALAPPDATA"] ?? "";
    return join(base === "" ? join(homedir(), "AppData", "Local") : base, "ownctx", "catalogs");
  }
  if (platform === "darwin") return join(homedir(), "Library", "Caches", "ownctx", "catalogs");
  const base = env["XDG_CACHE_HOME"] ?? "";
  return join(base === "" ? join(homedir(), ".cache") : base, "ownctx", "catalogs");
}

const fileOf = (location: string, ref: string | null): string =>
  join(
    catalogCacheFolder(),
    `${createHash("sha256")
      .update(`${location}#${ref ?? ""}`)
      .digest("hex")
      .slice(0, 32)}.json`,
  );

/** The snapshot of `location` at `ref`, null when none parses. */
export function readSnapshot(location: string, ref: string | null): CatalogSnapshot | null {
  const file = fileOf(location, ref);
  if (!existsSync(file)) return null;
  try {
    const parsed = v.safeParse(snapshotSchema, JSON.parse(readFileSync(file, "utf8")));
    return parsed.success && parsed.output.location === location ? parsed.output : null;
  } catch (error) {
    // A file cut short or edited by hand: the next fetch rewrites it.
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

/** Writes `snapshot` whole: to a file of its own, then renamed over the last one. */
export function writeSnapshot(snapshot: CatalogSnapshot): void {
  const file = fileOf(snapshot.location, snapshot.ref);
  mkdirSync(catalogCacheFolder(), { recursive: true });
  const partial = `${file}.${String(process.pid)}.tmp`;
  writeFileSync(partial, `${JSON.stringify(snapshot, null, 2)}\n`);
  renameSync(partial, file);
}
