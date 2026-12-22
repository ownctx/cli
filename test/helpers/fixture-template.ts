// The fixture template under test/fixtures/templates/rulesync/ used across core, commands,
// and e2e tests.
import { fileURLToPath } from "node:url";

/** The fixture template's folder. */
export const FIXTURE_TEMPLATE = fileURLToPath(
  new URL("../fixtures/templates/rulesync", import.meta.url),
);
