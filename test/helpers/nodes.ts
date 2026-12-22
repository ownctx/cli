import { readFileSync } from "node:fs";
import { join } from "node:path";
import { minVersion, satisfies } from "semver";
import * as v from "valibot";
import pkg from "../../package.json" with { type: "json" };

/** The oldest Node the package supports, from `engines.node`. */
export const NODE_FLOOR = floorOf(pkg.engines.node);

function floorOf(range: string): string {
  const floor = minVersion(range);
  if (floor === null) throw new Error(`engines.node ${range} admits no version`);
  return floor.version;
}

const Engines = v.object({ engines: v.optional(v.object({ node: v.optional(v.string()) })) });

/** Each package folder under `root` whose `engines.node` refuses Node `version`, as `<folder>: <range>`. */
export function refusingNode(root: string, folders: readonly string[], version: string): string[] {
  return folders.flatMap((folder) => {
    const { engines } = v.parse(
      Engines,
      JSON.parse(readFileSync(join(root, folder, "package.json"), "utf8")),
    );
    const range = engines?.node;
    return range === undefined || satisfies(version, range) ? [] : [`${folder}: ${range}`];
  });
}
