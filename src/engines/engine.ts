// What renders a template written in one format into a project's files:
// each engine names its own layout and kinds, so no
// feature names them; `engines.ts` picks the engine of a template's format.
import type { Shape } from "../core/entries.ts";
import type { TrustKind } from "../core/trust-kinds.ts";

/**
 * Where the files the skills tell the agent to edit live: `<name>` stands for a rule's name. `rule`
 * is null where every rule folds into the root file; `hooks` is null where the target takes none.
 */
export interface Layout {
  readonly root: string;
  readonly rule: string | null;
  readonly skills: string;
  readonly hooks: string | null;
  readonly entries: readonly string[];
}

/** A template format's engine, by the members the render reads. */
export interface Engine {
  /** The format a template is written in: `rulesync`, or any lowercase native harness id. */
  readonly format: string;
  /** The folder of the project every template file renders under, ending with `/`, or "" at the root. */
  readonly sources: string;
  /**
   * Where the files the skills tell the agent to edit live when they are the engine's sources;
   * null for native harness engines, which render directly at project-root paths without `ownctx.layout`.
   */
  readonly layout: Layout | null;
  /** Whether the format's files reach a harness through rulesync; a harness's own files need none. */
  readonly runsRulesync: boolean;
  /**
   * Where the entries of the JSON file at `path`, under `sources`, sit when they merge one by one into
   * the project's; undefined for a file that is not one (native templates declare `merge` in `manifest.json`).
   */
  shapeOf(path: string): Shape | undefined;
  /**
   * What the trust step lists the file at `path`, under `sources`, as (`at` empty), or the entry at
   * key path `at` for a file of entries (`shapeOf`); undefined for what it leaves unlisted.
   */
  trustOf(path: string, at: readonly string[]): TrustKind | undefined;
}
