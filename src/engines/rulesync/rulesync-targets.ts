// Syntax check of a project record's recorded harnesses: canonical lowercase target IDs pass through
// without a static target-list refusal so targets shipped in newer Rulesync versions remain usable;
// the installed Rulesync binary validates unknown targets at runtime.
import * as v from "valibot";
import { lowerName, RECORD_FILE, type ProjectRecord } from "../../core/schemas/record-schema.ts";
import { DataError } from "../../core/schemas/validate.ts";

/**
 * Refuses a record whose harnesses are not valid lowercase identifiers; targets absent from the
 * bundled Rulesync list are not blocked so newer Rulesync versions remain usable.
 */
export function checkKnownTools(record: ProjectRecord): void {
  const invalid = record.answers.harnesses.filter((harness) => !v.is(lowerName, harness));
  if (invalid.length > 0)
    throw new DataError(
      `${RECORD_FILE} records invalid harnesses (${invalid.join(", ")}): expected lowercase target identifiers with no rulesync: prefix; fix it or restore it from git; nothing was written`,
    );
}
