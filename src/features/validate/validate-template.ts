// Deterministic, zero-side-effect validation of a template directory: manifest schema and ownctx
// semver range, declared files/modules/setup consistency, Liquid syntax and variable checks,
// internal output path collisions, and in-memory dry renders across declared scopes and modules.
import { statSync } from "node:fs";
import { join, resolve } from "node:path";
import { CliError } from "../../core/output.ts";
import { MANIFEST, type Manifest } from "../../core/schemas/manifest-schema.ts";
import { DataError } from "../../core/schemas/schema-validate.ts";
import { lf } from "../../core/text.ts";
import { type CheckSeverity, collectTemplateIssues } from "../render/render-check.ts";
import { CLI_RANGE, readManifest } from "../render/render-manifest.ts";
import {
  readModuleSetups,
  readSetup,
  type TemplateFile,
  templateFiles,
  templateParts,
  templateText,
} from "../render/render-template-files.ts";
import { dryRenderChecks } from "./validate-dry-render.ts";

/** A structured diagnostic produced while validating a template directory. */
export interface ValidateDiagnostic {
  readonly severity: CheckSeverity;
  readonly code: string;
  readonly file?: string | undefined;
  readonly message: string;
  readonly remediation?: string | undefined;
}

/** Options controlling template validation strictness. */
export interface ValidateOptions {
  /** Promote warnings to validation failures when true. */
  readonly strict?: boolean | undefined;
}

/** Structured outcome of validating a template directory. */
export interface ValidateResult {
  readonly valid: boolean;
  readonly path: string;
  readonly strict: boolean;
  readonly diagnostics: readonly ValidateDiagnostic[];
}

function hasCliRangeCode(error: DataError): boolean {
  return "code" in error && error.code === CLI_RANGE;
}

function mentionsModule(text: string, moduleName: string): boolean {
  return (
    text.includes("ownctx.modules") &&
    (text.includes(`"${moduleName}"`) || text.includes(`'${moduleName}'`))
  );
}

function checkModuleConsistency(
  manifest: Manifest,
  texts: readonly string[],
): ValidateDiagnostic[] {
  const diagnostics: ValidateDiagnostic[] = [];
  for (const [name, entry] of Object.entries(manifest.modules)) {
    const hasFiles = manifest.files.some((fileEntry) => fileEntry.module === name);
    const hasWhenMention = manifest.files.some(
      (fileEntry) => fileEntry.when !== undefined && mentionsModule(fileEntry.when, name),
    );
    const hasSetup = entry.setup !== undefined;
    const hasTextMention = texts.some((text) => mentionsModule(text, name));
    if (!hasFiles && !hasWhenMention && !hasSetup && !hasTextMention) {
      diagnostics.push({
        severity: "warning",
        code: "EMPTY_MODULE",
        file: MANIFEST,
        message: `${MANIFEST}: modules.${name}: declared module "${name}" has no files or setup prompt`,
        remediation: `Attach files[] entries or a setup prompt to module "${name}", or remove it from ${MANIFEST}.`,
      });
    }
  }
  return diagnostics;
}

function manifestErrorInfo(error: unknown): {
  readonly code: string;
  readonly message: string;
  readonly remediation: string;
} {
  const schemaRemediation = `Fix ${MANIFEST} to match schemas/manifest.json (run ownctx docs schema manifest).`;
  if (!(error instanceof DataError)) {
    return {
      code: "INVALID_MANIFEST",
      message: error instanceof Error ? error.message : String(error),
      remediation: schemaRemediation,
    };
  }
  if (hasCliRangeCode(error)) {
    return {
      code: CLI_RANGE,
      message: error.message,
      remediation: `Update the ownctx semver range in ${MANIFEST} or run with a compatible ownctx version.`,
    };
  }
  if (error.message.includes("not valid JSON")) {
    return {
      code: "INVALID_MANIFEST_JSON",
      message: error.message,
      remediation: `Fix the JSON syntax error in ${MANIFEST}.`,
    };
  }
  return { code: "INVALID_MANIFEST", message: error.message, remediation: schemaRemediation };
}

function loadManifest(
  targetPath: string,
): { readonly manifest: Manifest } | { readonly diagnostic: ValidateDiagnostic } {
  const manifestStat = statSync(join(targetPath, MANIFEST), { throwIfNoEntry: false });
  if (manifestStat?.isFile() !== true) {
    return {
      diagnostic: {
        severity: "error",
        code: "MISSING_MANIFEST",
        file: MANIFEST,
        message: `${MANIFEST}: file not found in ${targetPath}`,
        remediation: `Create ${MANIFEST} in the template directory (run ownctx docs manifest).`,
      },
    };
  }
  try {
    return { manifest: readManifest(targetPath) };
  } catch (error) {
    const info = manifestErrorInfo(error);
    return {
      diagnostic: {
        severity: "error",
        code: info.code,
        file: MANIFEST,
        message: info.message,
        remediation: info.remediation,
      },
    };
  }
}

function loadFiles(
  targetPath: string,
  manifest: Manifest,
):
  | { readonly loaded: true; readonly files: TemplateFile[] }
  | { readonly loaded: false; readonly diagnostic: ValidateDiagnostic } {
  const filesDirStat = statSync(join(targetPath, "files"), { throwIfNoEntry: false });
  if (filesDirStat?.isDirectory() !== true) {
    return {
      loaded: false,
      diagnostic: {
        severity: "error",
        code: "MISSING_FILES_DIR",
        file: "files",
        message: `files: directory not found in ${targetPath}`,
        remediation: "Create a files/ directory containing the template's Liquid files.",
      },
    };
  }
  try {
    return { loaded: true, files: templateFiles(targetPath, manifest) };
  } catch (error) {
    return {
      loaded: false,
      diagnostic: {
        severity: "error",
        code: "UNMATCHED_FILES",
        file: MANIFEST,
        message: error instanceof Error ? error.message : String(error),
        remediation: `Ensure every file under files/ is matched by ${MANIFEST} files[] and every entry matches at least one file.`,
      },
    };
  }
}

function buildResult(
  path: string,
  strict: boolean,
  diagnostics: readonly ValidateDiagnostic[],
): ValidateResult {
  const valid = strict
    ? diagnostics.length === 0
    : !diagnostics.some((diagnostic) => diagnostic.severity === "error");
  return { valid, path, strict, diagnostics };
}

/**
 * Validates a template directory deterministically with zero side effects: checks `manifest.json`
 * schema and `ownctx` range, files/modules/setup consistency, Liquid syntax and variables,
 * internal path collisions, and in-memory dry renders across declared scopes and modules.
 * Throws `CliError` (exit 2) when `dir` does not exist or is not a directory.
 */
export function validateTemplate(dir: string, options?: ValidateOptions): ValidateResult {
  const targetPath = resolve(dir);
  const strict = options?.strict === true;
  const stat = statSync(targetPath, { throwIfNoEntry: false });
  if (stat === undefined)
    throw new CliError("INVALID_PATH", `template directory not found: ${targetPath}`, "usage");
  if (!stat.isDirectory())
    throw new CliError(
      "INVALID_PATH",
      `expected a template directory, not a file: ${targetPath}`,
      "usage",
    );

  const loadedManifest = loadManifest(targetPath);
  if ("diagnostic" in loadedManifest) {
    return buildResult(targetPath, strict, [loadedManifest.diagnostic]);
  }
  const { manifest } = loadedManifest;

  const diagnostics: ValidateDiagnostic[] = [];
  const loadedFiles = loadFiles(targetPath, manifest);
  if (!loadedFiles.loaded) diagnostics.push(loadedFiles.diagnostic);
  const files = loadedFiles.loaded ? loadedFiles.files : [];

  const parts = templateParts(targetPath);
  const setup = readSetup(targetPath, manifest);
  const moduleSetups = readModuleSetups(targetPath, manifest);
  const checkedFiles = loadedFiles.loaded
    ? files.map((file) => ({ ...file, text: lf(templateText(targetPath, file.id)) }))
    : [];

  diagnostics.push(
    ...collectTemplateIssues({ manifest, files: checkedFiles, parts, setup, moduleSetups }),
  );
  const allTexts: string[] = [
    ...checkedFiles.map((file) => file.text),
    ...Object.values(parts),
    ...(setup === undefined ? [] : [setup]),
    ...Object.values(moduleSetups).filter((text): text is string => text !== undefined),
  ];
  diagnostics.push(...checkModuleConsistency(manifest, allTexts));

  const hasStaticError = diagnostics.some((diagnostic) => diagnostic.severity === "error");
  if (loadedFiles.loaded && !hasStaticError) {
    diagnostics.push(...dryRenderChecks(targetPath, manifest, files));
  }

  return buildResult(targetPath, strict, diagnostics);
}
