import { createHash } from "node:crypto";
import { EvidenceFoundationError, object, requireFoundationEnabled, type FoundationEnvironment } from "../model";

export const SCREENING_VERSION = "screening-3.0.0";
export const FLAG_CODES = ["suspected_automation", "suspected_coordination", "repetitive_template", "potential_synthetic_content", "provenance_incomplete", "exact_duplicate", "near_duplicate", "repost", "insufficient_evidence"] as const;
export type FlagCode = typeof FLAG_CODES[number];
export type ScreeningPolicy = { flags: Record<FlagCode, boolean>; minimumAccounts: number; minimumTemplatePosts: number; synchronizationSeconds: number };
export const DEFAULT_SCREENING_POLICY: ScreeningPolicy = { flags: Object.fromEntries(FLAG_CODES.map(code => [code, true])) as Record<FlagCode, boolean>, minimumAccounts: 3, minimumTemplatePosts: 3, synchronizationSeconds: 60 };
export const STAGE3_FLAGS = { screening: "ASKSOCIAL_EVIDENCE_SCREENING_ENABLED", counting: "ASKSOCIAL_EVIDENCE_COUNTING_ENABLED", monitoring: "ASKSOCIAL_EVIDENCE_MONITORING_ENABLED", reporting: "ASKSOCIAL_EVIDENCE_CLIENT_REPORTING_ENABLED", robustness: "ASKSOCIAL_EVIDENCE_ROBUSTNESS_ENABLED" } as const;
export function featureEnabled(feature: keyof typeof STAGE3_FLAGS, env: FoundationEnvironment) { return env.ASKSOCIAL_EVIDENCE_FOUNDATION_ENABLED === "true" && env[STAGE3_FLAGS[feature]] === "true"; }
export function requireFeature(feature: keyof typeof STAGE3_FLAGS, env: FoundationEnvironment) {
  requireFoundationEnabled(env);
  if (!featureEnabled(feature, env)) throw new EvidenceFoundationError(`Evidence ${feature} is disabled.`, 404);
}
export function parseScreeningPolicy(value: unknown): ScreeningPolicy {
  const input = object(value), flags = input.flags === undefined ? {} : object(input.flags);
  if (Object.keys(input).some(key => !["flags", "minimumAccounts", "minimumTemplatePosts", "synchronizationSeconds"].includes(key)) || Object.keys(flags).some(key => !FLAG_CODES.includes(key as FlagCode))) throw new EvidenceFoundationError("Unsupported screening policy field.");
  const result = { ...DEFAULT_SCREENING_POLICY, ...input, flags: { ...DEFAULT_SCREENING_POLICY.flags, ...flags } } as ScreeningPolicy;
  if (Object.values(result.flags).some(flag => typeof flag !== "boolean")) throw new EvidenceFoundationError("Flags must be booleans.");
  for (const [key, minimum, maximum] of [["minimumAccounts", 3, 20], ["minimumTemplatePosts", 3, 50], ["synchronizationSeconds", 10, 3600]] as const) {
    if (!Number.isInteger(result[key]) || result[key] < minimum || result[key] > maximum) throw new EvidenceFoundationError("Invalid screening threshold.");
  }
  return result;
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  return JSON.stringify(value);
}
export const digest = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");
