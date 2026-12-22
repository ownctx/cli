// Isolated offline fixture setup for VHS terminal demos (`hero` and `upgrade`).
// Run from the repository root: node assets/tapes/setup.mjs <hero|upgrade> <demo-dir>
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, resolve } from "node:path";

const [scenario, demoArg] = process.argv.slice(2);
if (scenario !== "hero" && scenario !== "upgrade") {
  throw new Error(`Expected scenario "hero" or "upgrade", got ${JSON.stringify(scenario)}`);
}

const repo = process.cwd();
const catalogSrc = resolve(process.env.OWNCTX_CATALOG_DIR ?? resolve(repo, "../ownctx-catalog"));
const demo = resolve(demoArg ?? resolve(repo, ".tmp/demo-fixtures", scenario));
const app = resolve(demo, "my-app");
const bin = resolve(demo, "bin");
const catalogWork = resolve(demo, "catalog-work");
const catalogBare = resolve(demo, "catalog.git");

function git(cwd, ...args) {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

function initRepo(cwd) {
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.name", "Developer");
  git(cwd, "config", "user.email", "dev@example.com");
}

function setSpecDrivenVersion(catalogDir, version) {
  const manifestPath = resolve(catalogDir, "official/rulesync/spec-driven/manifest.json");
  const data = JSON.parse(readFileSync(manifestPath, "utf8"));
  data.version = version;
  writeFileSync(manifestPath, `${JSON.stringify(data, null, 2)}\n`);
}

function setupCatalog() {
  cpSync(catalogSrc, catalogWork, {
    recursive: true,
    filter: (src) => basename(src) !== ".git",
  });
  setSpecDrivenVersion(catalogWork, "1.0.0");
  initRepo(catalogWork);
  git(catalogWork, "add", ".");
  git(catalogWork, "commit", "-qm", "feat: initial catalog v1.0.0");
  execFileSync("git", ["clone", "--bare", "-q", catalogWork, catalogBare], { stdio: "ignore" });
  git(catalogWork, "remote", "add", "origin", catalogBare);
}

function pushCatalogV2() {
  const tplDir = resolve(catalogWork, "official/rulesync/spec-driven");
  setSpecDrivenVersion(catalogWork, "1.1.0");

  const core = resolve(tplDir, "files/rules/{{prefix}}-core.md");
  writeFileSync(
    core,
    readFileSync(core, "utf8").replace(
      "## Lanes\n",
      "## Lanes\n\nPick the smallest lane that fits the change.\n",
    ),
  );

  const check = resolve(tplDir, "files/skills/{{prefix}}-check/SKILL.md");
  writeFileSync(
    check,
    `${readFileSync(check, "utf8")}\n- Prefer the narrowest failing test before rerunning the full gate.\n`,
  );

  const releaseDir = resolve(tplDir, "files/skills/{{prefix}}-release");
  mkdirSync(releaseDir, { recursive: true });
  writeFileSync(
    resolve(releaseDir, "SKILL.md"),
    '---\nname: "{{prefix}}-release"\ndescription: Prepare a versioned release checklist and verify changelog notes.\ntargets: ["*"]\n---\n# Release checklist\n\nVerify tests, tag, and changelog before publishing.\n',
  );

  git(catalogWork, "add", ".");
  git(catalogWork, "commit", "-qm", "feat(spec-driven): release 1.1.0");
  git(catalogWork, "push", "-q", "origin", "main");
}

function setupApp() {
  const rulesyncPin = JSON.parse(readFileSync(resolve(repo, "package.json"), "utf8"))
    .devDependencies.rulesync;
  writeFileSync(
    resolve(app, "package.json"),
    `${JSON.stringify({ name: "my-app", version: "1.0.0", devDependencies: { rulesync: rulesyncPin } }, null, 2)}\n`,
  );
  writeFileSync(resolve(app, ".gitignore"), "node_modules/\n");
  symlinkSync(resolve(repo, "node_modules/rulesync"), resolve(app, "node_modules/rulesync"));
  symlinkSync(
    resolve(repo, "node_modules/.bin/rulesync"),
    resolve(app, "node_modules/.bin/rulesync"),
  );
  initRepo(app);
  git(app, "add", "package.json", ".gitignore");
  git(app, "commit", "-qm", "init");
}

function writeNpxShim() {
  const realNpx = execFileSync("which", ["npx"], { encoding: "utf8" }).trim();
  writeFileSync(
    resolve(bin, "npx"),
    [
      "#!/usr/bin/env bash",
      `if [ "$1" = "ownctx" ]; then shift; exec node "${resolve(repo, "dist/cli.mjs")}" "$@"; fi`,
      `exec "${realNpx}" "$@"`,
      "",
    ].join("\n"),
  );
  chmodSync(resolve(bin, "npx"), 0o755);
}

function seedUpgrade() {
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    XDG_CONFIG_HOME: resolve(demo, "config"),
    XDG_CACHE_HOME: resolve(demo, "cache"),
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `url.file://${catalogBare}.insteadOf`,
    GIT_CONFIG_VALUE_0: "https://github.com/ownctx/catalog.git",
  };
  execFileSync(
    "node",
    [
      resolve(repo, "dist/cli.mjs"),
      "install",
      "spec-driven",
      "--yes",
      "--harness",
      "claudecode",
      "--mode",
      "native",
    ],
    { cwd: app, env, stdio: "ignore" },
  );
  rmSync(resolve(app, ".ownctx/setup/spec-driven/setup.md"), { force: true });
  git(app, "add", ".");
  git(app, "commit", "-qm", "chore: initialize agent context");
  writeFileSync(
    resolve(app, "CLAUDE.md"),
    `${readFileSync(resolve(app, "CLAUDE.md"), "utf8")}\n## Team conventions\n\n- Run npm test before opening a pull request.\n`,
  );
  git(app, "add", "CLAUDE.md");
  git(app, "commit", "-qm", "docs: add team conventions to CLAUDE.md");
  pushCatalogV2();
}

rmSync(demo, { recursive: true, force: true });
for (const dir of [
  resolve(app, "node_modules/.bin"),
  bin,
  resolve(demo, "config"),
  resolve(demo, "cache"),
]) {
  mkdirSync(dir, { recursive: true });
}

setupCatalog();
setupApp();
writeNpxShim();
if (scenario === "upgrade") seedUpgrade();
