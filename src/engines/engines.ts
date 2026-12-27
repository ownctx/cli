// The engine of each template format: rulesync's for `rulesync`, and an adapterless native engine
// for any valid lowercase harness id, matching `formatSchema` (format-schema.ts).
import * as v from "valibot";
import { RULESYNC_FORMAT } from "../core/harnesses.ts";
import { formatField, formatSchema } from "../core/schemas/format-schema.ts";
import { MANIFEST } from "../core/schemas/manifest-schema.ts";
import { parseData } from "../core/schemas/schema-validate.ts";
import type { Engine } from "./engine.ts";
import { nativeEngine } from "./native/native-engine.ts";
import { rulesyncEngine } from "./rulesync/rulesync-engine.ts";

const nativeCache = new Map<string, Engine>();

/**
 * The engine that renders a template written in `format`: `rulesyncEngine` for `"rulesync"`, or
 * `nativeEngine(format)` for any valid lowercase harness id; any other format is refused as the
 * manifest check refuses it (a DataError, exit 1).
 */
export function engineFor(format: string): Engine {
  if (format === RULESYNC_FORMAT) return rulesyncEngine;
  if (!v.safeParse(formatField, format).success) {
    parseData(formatSchema, { format }, MANIFEST);
    // Unreachable: formatSchema refuses every format that fails formatField.
    throw new Error(`no engine renders the format ${format}`);
  }
  let engine = nativeCache.get(format);
  if (engine === undefined) {
    engine = nativeEngine(format);
    nativeCache.set(format, engine);
  }
  return engine;
}

/** A conversion between formats: the template's, and the destination, `rulesync` or a harness's id. */
export interface Conversion {
  readonly from: string;
  readonly to: string;
}

/**
 * The conversion through rulesync a template written in `format` takes for `answers`:
 * into rulesync sources in mode rulesync, into another
 * harness's files in mode native; null for a rulesync template, and for a harness template rendered as
 * its own harness's files.
 */
export function conversionOf(
  format: string,
  answers: { readonly mode: string; readonly harnesses: readonly string[] },
): Conversion | null {
  if (engineFor(format).runsRulesync) return null;
  if (answers.mode !== "native") return { from: format, to: RULESYNC_FORMAT };
  const to = answers.harnesses.join(",");
  return to === format ? null : { from: format, to };
}

/**
 * Whether a template written in `format` reaches the project of `answers` through rulesync: a rulesync
 * template always, a harness template only through a conversion.
 */
export const usesRulesync = (
  format: string,
  answers: Parameters<typeof conversionOf>[1],
): boolean => engineFor(format).runsRulesync || conversionOf(format, answers) !== null;
