#!/usr/bin/env node
import { satisfies } from "semver";
import pkg from "../package.json" with { type: "json" };
import { EXIT } from "./core/exit.ts";

// The check runs before the commands load, so an older Node fails with this message rather than on
// syntax or an API it lacks; npx only warns on `engines`.
// A release candidate or a nightly of a supported Node runs too: semver skips prereleases by default.
if (satisfies(process.versions.node, pkg.engines.node, { includePrerelease: true })) {
  // Loaded here, past the check: it reaches `node:module` APIs an older Node lacks. The commands take the
  // working folder as the project root.
  const args = process.argv.slice(2);
  const sep = args.indexOf("--");
  const flagArgs = sep === -1 ? args : args.slice(0, sep);
  const wantsUserScope = flagArgs.some(
    (arg, index) =>
      arg === "--user" ||
      arg === "-u" ||
      arg === "--scope=user" ||
      (arg === "--scope" && flagArgs[index + 1] === "user"),
  );
  const { deferToProject } = await import("./core/self.ts");
  // User-scope runs manage the machine's global context, so never defer to a repo's local copy.
  const deferred = wantsUserScope ? null : await deferToProject(process.cwd(), args);
  if (deferred === null) {
    const { main } = await import("./commands/program.ts");
    await main(process.argv);
  } else {
    process.exitCode = deferred;
  }
} else {
  process.stderr.write(
    `ownctx needs Node ${pkg.engines.node}; this is Node ${process.versions.node}.\n`,
  );
  process.exitCode = EXIT.failure;
}
