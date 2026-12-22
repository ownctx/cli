// Isolated offline fixture setup for VHS terminal demos (`hero` and `upgrade`).
// Run from the repository root: node assets/tapes/setup.mjs <hero|upgrade> <demo-dir>
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, resolve } from "node:path";

const [scenario, demoArg] = process.argv.slice(2);
if (scenario !== "hero" && scenario !== "upgrade") {
  throw new Error(`Expected scenario "hero" or "upgrade", got ${JSON.stringify(scenario)}`);
}

const repo = process.cwd();
const catalogSrc = resolve(process.env.OWNCTX_CATALOG_DIR ?? resolve(repo, "../catalog"));
const templatesSrc = resolve(process.env.OWNCTX_TEMPLATES_DIR ?? resolve(repo, "../templates"));
const demo = resolve(demoArg ?? resolve(repo, ".tmp/demo-fixtures", scenario));
const app = resolve(demo, "my-app");
const bin = resolve(demo, "bin");
const home = resolve(demo, "home");
const catalogWork = resolve(demo, "catalog-work");
const catalogBare = resolve(demo, "catalog.git");
const templatesWork = resolve(demo, "templates-work");
const templatesBare = resolve(demo, "templates.git");

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith("OWNCTX_")) delete env[key];
  }
  return {
    ...env,
    HOME: home,
    XDG_CONFIG_HOME: resolve(demo, "config"),
    XDG_CACHE_HOME: resolve(demo, "cache"),
    OWNCTX_NO_SYSTEM_CONFIG: "1",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    ...extra,
  };
}

function git(cwd, ...args) {
  execFileSync("git", args, { cwd, env: cleanEnv(), stdio: "ignore" });
}

function initRepo(cwd) {
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "config", "user.name", "Developer");
  git(cwd, "config", "user.email", "dev@example.com");
}

function setSpecDrivenVersion(templatesDir, version) {
  const manifestPath = resolve(templatesDir, "rulesync/spec-driven/manifest.json");
  const data = JSON.parse(readFileSync(manifestPath, "utf8"));
  data.version = version;
  writeFileSync(manifestPath, `${JSON.stringify(data, null, 2)}\n`);
}

function setupCatalog() {
  cpSync(catalogSrc, catalogWork, {
    recursive: true,
    filter: (src) => basename(src) !== ".git",
  });
  initRepo(catalogWork);
  git(catalogWork, "add", ".");
  git(catalogWork, "commit", "-qm", "feat: initial catalog");
  execFileSync("git", ["clone", "--bare", "-q", catalogWork, catalogBare], {
    env: cleanEnv(),
    stdio: "ignore",
  });
  git(catalogWork, "remote", "add", "origin", catalogBare);
}

function setupTemplates() {
  cpSync(templatesSrc, templatesWork, {
    recursive: true,
    filter: (src) => basename(src) !== ".git",
  });
  setSpecDrivenVersion(templatesWork, "1.0.0");
  initRepo(templatesWork);
  git(templatesWork, "add", ".");
  git(templatesWork, "commit", "-qm", "feat: initial templates v1.0.0");
  execFileSync("git", ["clone", "--bare", "-q", templatesWork, templatesBare], {
    env: cleanEnv(),
    stdio: "ignore",
  });
  git(templatesWork, "remote", "add", "origin", templatesBare);
}

function pushTemplatesV2() {
  const tplDir = resolve(templatesWork, "rulesync/spec-driven");
  setSpecDrivenVersion(templatesWork, "1.1.0");

  const core = resolve(tplDir, "files/rules/{{prefix}}-core.md");
  writeFileSync(
    core,
    readFileSync(core, "utf8").replace(
      "## Lanes\n",
      "## Lanes\n\nPick the smallest lane that fits the change.\n",
    ),
  );

  const gate = resolve(tplDir, "files/skills/{{prefix}}-gate/SKILL.md");
  writeFileSync(
    gate,
    `${readFileSync(gate, "utf8")}\n- Prefer the narrowest failing test before rerunning the full gate.\n`,
  );

  const releaseDir = resolve(tplDir, "files/skills/{{prefix}}-release");
  mkdirSync(releaseDir, { recursive: true });
  writeFileSync(
    resolve(releaseDir, "SKILL.md"),
    '---\nname: "{{prefix}}-release"\ndescription: Prepare a versioned release checklist and verify changelog notes.\ntargets: ["*"]\n---\n# Release checklist\n\nVerify tests, tag, and changelog before publishing.\n',
  );

  git(templatesWork, "add", ".");
  git(templatesWork, "commit", "-qm", "feat(spec-driven): release 1.1.0");
  git(templatesWork, "push", "-q", "origin", "main");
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
  const siblingNpx = resolve(dirname(process.execPath), "npx");
  const realNpx = existsSync(siblingNpx)
    ? siblingNpx
    : execFileSync("which", ["npx"], { encoding: "utf8" }).trim();
  // Pin node directly so `#!/usr/bin/env node` in rulesync bypasses mise shims after HOME changes.
  symlinkSync(process.execPath, resolve(bin, "node"));
  writeFileSync(
    resolve(bin, "npx"),
    [
      "#!/usr/bin/env bash",
      `if [ "$1" = "ownctx" ]; then shift; exec "${process.execPath}" "${resolve(repo, "dist/cli.mjs")}" "$@"; fi`,
      `exec "${realNpx}" "$@"`,
      "",
    ].join("\n"),
  );
  chmodSync(resolve(bin, "npx"), 0o755);
}

function seedUpgrade() {
  const env = cleanEnv({
    PATH: `${bin}:${process.env.PATH}`,
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: `url.file://${catalogBare}.insteadOf`,
    GIT_CONFIG_VALUE_0: "https://github.com/ownctx/catalog.git",
    GIT_CONFIG_KEY_1: `url.file://${templatesBare}.insteadOf`,
    GIT_CONFIG_VALUE_1: "https://github.com/ownctx/templates.git",
  });
  execFileSync(
    process.execPath,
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
  pushTemplatesV2();
}

rmSync(demo, { recursive: true, force: true });
for (const dir of [
  resolve(app, "node_modules/.bin"),
  bin,
  home,
  resolve(demo, "config"),
  resolve(demo, "cache"),
]) {
  mkdirSync(dir, { recursive: true });
}

setupCatalog();
setupTemplates();
setupApp();
writeNpxShim();
if (scenario === "upgrade") seedUpgrade();
