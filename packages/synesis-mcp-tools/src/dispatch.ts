import type { SynesisMcpAuth } from "./auth-types.js";
import type { SynesisMcpDeps } from "./deps.js";
import { runContextBundle, runKnowledgeSearch, runResolvePack } from "./knowledge.js";
import { runWebSearch } from "./web-search.js";
import { runClassify, runPlan, runCritique } from "./planner-tools.js";
import {
  runCveCheck,
  runLicenseCheck,
  runDocsLookup,
  runPatchIntegrity,
} from "./cve-license-docs-patch.js";
import { runTerraformPlanAnalyze } from "./terraform-plan.js";
import { runEcmaEnvironmentCheck, runEcmaPackageRiskAnalyze } from "./ecma-tools.js";
import {
  codeSearchInputSchema,
  configSearchInputSchema,
  contextBundleInputSchema,
  devDocsSearchInputSchema,
  docsSearchInputSchema,
  knowledgeSearchInputSchema,
  resolvePackInputSchema,
  terraformPlanAnalyzeInputSchema,
  ecmaEnvironmentCheckInputSchema,
  ecmaPackageRiskInputSchema,
} from "./knowledge-schemas.js";
import { webSearchInputSchema } from "./web-search-schemas.js";
import { classifyInputSchema, critiqueInputSchema, planInputSchema } from "./planner-tools.js";
import {
  cvePackagesSchema,
  docsLookupSchema,
  licensePackagesSchema,
  patchIntegritySchema,
} from "./cve-license-docs-patch.js";
import type { z } from "zod/v4";
import type { SearchAttributionInput } from "./search-contract.js";

export const SYNESIS_MCP_TOOL_NAMES = [
  "synesis_search",
  "synesis_resolve_pack",
  "synesis_context_bundle",
  "synesis_code_search",
  "synesis_docs_search",
  "synesis_config_search",
  "search_developer_docs",
  "synesis_classify",
  "synesis_plan",
  "synesis_critique",
  "synesis_cve_check",
  "synesis_license_check",
  "synesis_docs_lookup",
  "synesis_patch_integrity",
  "synesis_terraform_plan_analyze",
  "synesis_ecma_environment_check",
  "synesis_ecma_package_risk_analyze",
  /** Relay UI name — same behavior as synesis_search */
  "synesis_knowledge_search",
  "synesis_web_search",
  /** Alias for compatibility; canonical is synesis_web_search. */
  "web_search",
] as const;

export type SynesisMcpToolName = (typeof SYNESIS_MCP_TOOL_NAMES)[number];

export interface DispatchSynesisToolOptions {
  searchAttribution?: SearchAttributionInput;
}

const TOOL_INPUT_SCHEMAS: Record<SynesisMcpToolName, z.ZodType> = {
  synesis_search: knowledgeSearchInputSchema,
  synesis_knowledge_search: knowledgeSearchInputSchema,
  synesis_resolve_pack: resolvePackInputSchema,
  synesis_context_bundle: contextBundleInputSchema,
  synesis_code_search: codeSearchInputSchema,
  synesis_docs_search: docsSearchInputSchema,
  search_developer_docs: devDocsSearchInputSchema,
  synesis_config_search: configSearchInputSchema,
  synesis_classify: classifyInputSchema,
  synesis_plan: planInputSchema,
  synesis_critique: critiqueInputSchema,
  synesis_cve_check: cvePackagesSchema,
  synesis_license_check: licensePackagesSchema,
  synesis_docs_lookup: docsLookupSchema,
  synesis_patch_integrity: patchIntegritySchema,
  synesis_terraform_plan_analyze: terraformPlanAnalyzeInputSchema,
  synesis_ecma_environment_check: ecmaEnvironmentCheckInputSchema,
  synesis_ecma_package_risk_analyze: ecmaPackageRiskInputSchema,
  synesis_web_search: webSearchInputSchema,
  web_search: webSearchInputSchema,
};

function validationErrorFromItems(issues: Array<{ path: string; message: string }>): Record<string, unknown> {
  return {
    error: "validation_error",
    message: "Invalid tool arguments",
    issues,
  };
}

function validationError(issues: z.core.$ZodIssue[]): Record<string, unknown> {
  return validationErrorFromItems(issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  })));
}

export function normalizeSynesisToolArgs(args: unknown): { ok: true; args: Record<string, unknown> } | { ok: false; error: Record<string, unknown> } {
  if (args === undefined) return { ok: true, args: {} };
  if (args && typeof args === "object" && !Array.isArray(args)) {
    return { ok: true, args: args as Record<string, unknown> };
  }
  return {
    ok: false,
    error: validationErrorFromItems([{ path: "", message: "Tool arguments must be an object" }]),
  };
}

export function validateSynesisToolArgs(
  name: string,
  args: unknown,
): { ok: true; args: Record<string, unknown> } | { ok: false; error: Record<string, unknown> } {
  if (!Object.prototype.hasOwnProperty.call(TOOL_INPUT_SCHEMAS, name)) {
    return {
      ok: false,
      error: { error: "unknown_tool", message: `Unknown tool: ${name}` },
    };
  }
  const normalizedArgs = normalizeSynesisToolArgs(args);
  if (!normalizedArgs.ok) return normalizedArgs;

  const parsedArgs = TOOL_INPUT_SCHEMAS[name as SynesisMcpToolName].safeParse(normalizedArgs.args);
  if (!parsedArgs.success) {
    return { ok: false, error: validationError(parsedArgs.error.issues) };
  }
  return { ok: true, args: parsedArgs.data as Record<string, unknown> };
}

export async function dispatchSynesisTool(
  name: string,
  args: unknown,
  auth: SynesisMcpAuth,
  deps: SynesisMcpDeps,
  options?: DispatchSynesisToolOptions,
): Promise<unknown> {
  const parsedArgs = validateSynesisToolArgs(name, args);
  if (!parsedArgs.ok) return parsedArgs.error;

  switch (name) {
    case "synesis_search":
    case "synesis_knowledge_search":
      return runKnowledgeSearch(parsedArgs.args, auth, deps, undefined);
    case "synesis_resolve_pack":
      return runResolvePack(parsedArgs.args, auth, deps);
    case "synesis_context_bundle":
      return runContextBundle(parsedArgs.args, auth, deps);
    case "synesis_web_search":
      return runWebSearch(parsedArgs.args, auth, deps, "synesis_web_search", options?.searchAttribution);
    case "web_search":
      return runWebSearch(parsedArgs.args, auth, deps, "synesis_web_search", options?.searchAttribution);
    case "synesis_code_search":
      return runKnowledgeSearch(parsedArgs.args, auth, deps, "code");
    case "synesis_docs_search":
      return runKnowledgeSearch(parsedArgs.args, auth, deps, "docs");
    case "search_developer_docs":
      return runKnowledgeSearch(parsedArgs.args, auth, deps, "docs");
    case "synesis_config_search":
      return runKnowledgeSearch(parsedArgs.args, auth, deps, "config");
    case "synesis_classify":
      return runClassify(parsedArgs.args, auth, deps);
    case "synesis_plan":
      return runPlan(parsedArgs.args, auth, deps);
    case "synesis_critique":
      return runCritique(parsedArgs.args, auth, deps);
    case "synesis_cve_check":
      return runCveCheck(parsedArgs.args);
    case "synesis_license_check":
      return runLicenseCheck(parsedArgs.args);
    case "synesis_docs_lookup":
      return runDocsLookup(parsedArgs.args);
    case "synesis_patch_integrity":
      return runPatchIntegrity(parsedArgs.args);
    case "synesis_terraform_plan_analyze":
      return runTerraformPlanAnalyze(parsedArgs.args, auth, deps);
    case "synesis_ecma_environment_check":
      return runEcmaEnvironmentCheck(parsedArgs.args, auth, deps);
    case "synesis_ecma_package_risk_analyze":
      return runEcmaPackageRiskAnalyze(parsedArgs.args, auth, deps);
    default:
      return { error: "unknown_tool", message: `Unknown tool: ${name}` };
  }
}
