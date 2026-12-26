// Fetches a concrete template source (npm, git, or local folder), validates its manifest, and
// produces the `TemplatePin` recorded in `.ownctx/record.json`.
import type { Output } from "../../core/output.ts";
import type { Manifest } from "../../core/schemas/manifest-schema.ts";
import type { TemplatePin } from "../../core/schemas/record-schema.ts";
import { CLI_RANGE, readManifest } from "../template-render/template-render-manifest.ts";
import { fetchGit } from "./templates-git.ts";
import { localTemplate } from "./templates-local.ts";
import { fetchPackage, NpmError } from "./templates-npm.ts";
import { parseSource, unusable } from "./templates-source.ts";

/** A fetched template: its folder, its manifest, and its pin. */
export interface FetchedTemplate {
  readonly dir: string;
  readonly manifest: Manifest;
  readonly pin: TemplatePin;
}

type Fetched = { readonly dir: string; readonly pin: (manifest: Manifest) => TemplatePin };

/** The `ownctx` range of a CLI_RANGE refusal (readManifest), else undefined. */
export const rangeOf = (error: unknown): string | undefined =>
  error instanceof Error &&
  "code" in error &&
  error.code === CLI_RANGE &&
  "range" in error &&
  typeof error.range === "string"
    ? error.range
    : undefined;

/** An error's message, for a refusal or a warning that names it. */
export const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

async function fetchSource(
  root: string,
  given: string,
  temp: string,
  out?: Pick<Output, "spin">,
): Promise<Fetched> {
  const source = parseSource(given);
  if (source.kind === "local") {
    const { dir, path, tree } = await localTemplate(root, source.path);
    return { dir, pin: ({ id, version }) => ({ id, version, source: "local", path, tree }) };
  }
  const spin = <Value>(message: string, work: () => Promise<Value>): Promise<Value> =>
    out === undefined ? work() : out.spin(message, work);
  if (source.kind === "git") {
    const { dir, ref, commit } = await spin(`Fetching ${given}`, () =>
      fetchGit(given, source, temp),
    );
    const { location } = source;
    return {
      dir,
      pin: ({ id, version }) => ({ id, version, source: "git", location, ref, commit }),
    };
  }
  try {
    const fetched = await spin(`Fetching ${source.package}`, () =>
      fetchPackage(root, source.package, source.range, temp),
    );
    const { version } = fetched;
    return {
      dir: fetched.dir,
      pin: ({ id }) => ({ id, version, source: "npm", package: source.package }),
    };
  } catch (error) {
    if (error instanceof NpmError) throw unusable(given, `could not be fetched: ${error.message}`);
    throw error;
  }
}

function checked(given: string, fetched: Fetched): FetchedTemplate {
  try {
    const manifest = readManifest(fetched.dir);
    return { dir: fetched.dir, manifest, pin: fetched.pin(manifest) };
  } catch (error) {
    // A template for another ownctx is usable with that one, which the refusal names.
    if (rangeOf(error) !== undefined) throw error;
    throw unusable(given, `holds no valid template: ${reasonOf(error)}`);
  }
}

/** Fetches concrete source `given` under `temp` for `root`; refuses unusable sources. */
export async function fetchExplicit(
  root: string,
  given: string,
  temp: string,
  out?: Pick<Output, "spin">,
): Promise<FetchedTemplate> {
  return checked(given, await fetchSource(root, given, temp, out));
}
