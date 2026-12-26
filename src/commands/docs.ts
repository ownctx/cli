// `ownctx docs [topic]` and `ownctx docs schema [name]`: prints built-in template authoring docs
// and JSON Schemas directly from the installed package without a pager.
import type { Output } from "../core/output.ts";
import {
  listDocTopics,
  listSchemaTopics,
  readDocTopic,
  readSchemaTopic,
} from "../features/docs/docs.ts";
import { printReport } from "./scoped-command.ts";

const stripTrailingNewline = (text: string): string => text.replace(/\n$/u, "");

/** Runs `ownctx docs [topic]`, listing all topics or printing raw Markdown for `topic`. */
export function docsCommand(topic: string | undefined, out: Output): void {
  if (topic === undefined) {
    const topics = listDocTopics();
    const schemas = listSchemaTopics();
    if (out.json) {
      printReport(out, { topics, schemas });
      return;
    }
    const lines = [
      "Template authoring docs (run `ownctx docs <topic>`):",
      ...topics.map((item) => `  ${item.id.padEnd(18)} ${item.summary}`),
      "",
      "JSON Schemas (run `ownctx docs schema [manifest|catalog|catalog-entry|config|managed]`):",
      ...schemas.map((item) => `  ${item.id.padEnd(18)} ${item.summary}`),
    ];
    out.say(lines.join("\n"));
    return;
  }
  const doc = readDocTopic(topic);
  if (out.json) {
    printReport(out, doc);
    return;
  }
  out.say(stripTrailingNewline(doc.content));
}

/** Runs `ownctx docs schema [name]` (default `"manifest"`), printing raw JSON Schema or JSON envelope. */
export function docsSchemaCommand(name: string | undefined, out: Output): void {
  const schema = readSchemaTopic(name);
  if (out.json) {
    printReport(out, schema);
    return;
  }
  out.say(stripTrailingNewline(schema.content));
}
