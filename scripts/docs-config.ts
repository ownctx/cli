// The reference's configuration section: each field of `config.json` (per-user strict, system
// forward-compatible) and `managed.json` (`defaults` + `policy`), from the schemas the CLI
// validates with (src/core/schemas/config-schema.ts), whose every field carries its description.
import { toJsonSchema } from "@valibot/to-json-schema";
import { managedConfigSchema, userConfigSchema } from "../src/core/schemas/config-schema.ts";
import { wrap } from "./docs-markdown.ts";
import { describedFields, fieldTable } from "./docs-schema.ts";

const SOURCE = "src/core/schemas/config-schema.ts";

export function configDoc(): string[] {
  const user = describedFields(toJsonSchema(userConfigSchema, { errorMode: "ignore" }), SOURCE);
  const managed = describedFields(
    toJsonSchema(managedConfigSchema, { errorMode: "ignore" }),
    SOURCE,
  );
  return [
    "## Configuration files",
    "",
    ...wrap(
      "ownctx reads optional JSON configuration from OS-standard per-user `config.json`, system `config.json`, and admin-enforced `managed.json` files. Per-user `config.json` rejects unknown keys strictly; system `config.json` and `managed.json` accept the known keys below and warn on unknown keys for forward-compatible rollouts. `schemas/config.json` and `schemas/managed.json` in the package describe the same fields (also printed by `ownctx docs schema config` and `ownctx docs schema managed`). [Teams and organizations](teams.md#configure-and-distribute-settings) gives OS paths, precedence order, and MDM examples.",
    ),
    "",
    "### `config.json`",
    "",
    ...fieldTable(user),
    "",
    "### `managed.json`",
    "",
    ...fieldTable(managed),
    "",
  ];
}
