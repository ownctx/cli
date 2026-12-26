// A template's manifest at render time: read and validated, refused when its ownctx range excludes this
// version or its format is invalid. The answers checked against its variables: render-variables.ts; its
// files: render-template-files.ts.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { minVersion, satisfies } from "semver";
import * as v from "valibot";
import pkg from "../../../package.json" with { type: "json" };
import { formatSchema } from "../../core/schemas/format-schema.ts";
import {
  MANIFEST,
  type Manifest,
  manifestRangeSchema,
  manifestSchema,
} from "../../core/schemas/manifest-schema.ts";
import { DataError, parseData, readJsonData } from "../../core/schemas/schema-validate.ts";

/**
 * The code of the refusal of a template whose `ownctx` range excludes this version.
 */
export const CLI_RANGE = "CLI_RANGE";

/** The npx spec of an ownctx `range` takes: its lowest version, else the range, quoted, for npx. */
export function npxSpec(range: string): string {
  const least = minVersion(range);
  return least === null ? `"ownctx@${range}"` : `ownctx@${least.version}`;
}

/**
 * The manifest of the template in `templateDir`, validated against its schema and this version: the
 * range is read first, so a template for a newer ownctx is refused on it, whatever keys it holds; then
 * the format, so a missing or invalid one is refused cleanly before checking remaining keys.
 */
export function readManifest(templateDir: string): Manifest {
  const file = join(templateDir, MANIFEST);
  if (!existsSync(file)) throw new Error(`the template has no ${MANIFEST} at ${file}`);
  const data = readJsonData(file, v.unknown(), MANIFEST);
  const head = v.safeParse(manifestRangeSchema, data);
  if (head.success && !satisfies(pkg.version, head.output.ownctx, { includePrerelease: true })) {
    const { id, ownctx } = head.output;
    const message = `${MANIFEST}: ownctx: the template ${id} renders with ownctx ${ownctx}; this is ownctx ${pkg.version}: upgrade your global or local ownctx install, or run the command with npx ${npxSpec(ownctx)}`;
    throw Object.assign(new DataError(message), { code: CLI_RANGE, range: ownctx });
  }
  parseData(formatSchema, data, MANIFEST);
  return parseData(manifestSchema, data, MANIFEST);
}
