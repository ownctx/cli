// The engine of a template written in rulesync's own format: its files render as `.rulesync/` sources
// in pure Liquid, which rulesync then validates and generates every harness's files from.
import type { Engine, Layout } from "../engine.ts";
import { CONFIG_FILE } from "./rulesync-config.ts";
import { shapeOf, SOURCES, trustOf } from "./rulesync-kinds.ts";

// In mode rulesync the agent edits the `.rulesync/` sources.
const SOURCE_LAYOUT: Layout = {
  root: `${SOURCES}rules/<name>.md`,
  rule: `${SOURCES}rules/<name>.md`,
  skills: `${SOURCES}skills`,
  hooks: `${SOURCES}hooks.jsonc`,
  entries: [SOURCES.slice(0, -1), CONFIG_FILE],
};

export const rulesyncEngine: Engine = {
  format: "rulesync",
  sources: SOURCES,
  layout: SOURCE_LAYOUT,
  runsRulesync: true,
  shapeOf,
  // A root file lists every entry as its feature's kind; non-entry files list only at file level.
  trustOf: (path, at) => (at.length > 0 && shapeOf(path) === undefined ? undefined : trustOf(path)),
};
