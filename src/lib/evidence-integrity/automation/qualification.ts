import { EvidenceFoundationError, object } from "../model";
import type { FlagCode } from "./model";
export const COUNTING_MODES = ["all_eligible_posts", "unique_original_content", "original_plus_amplification"] as const;
export type CountingMode = typeof COUNTING_MODES[number];
export type QualificationPolicy = { countingMode: CountingMode; comparisonFlags: FlagCode[] };
export const DEFAULT_QUALIFICATION_POLICY: QualificationPolicy = { countingMode: "all_eligible_posts", comparisonFlags: ["suspected_automation", "suspected_coordination"] };
export function parseQualificationPolicy(value: unknown): QualificationPolicy {
  const input = object(value);
  if (Object.keys(input).some(key => !["countingMode", "comparisonFlags"].includes(key))) throw new EvidenceFoundationError("Only technical counting and separate-cohort rules are supported.");
  const mode = input.countingMode ?? DEFAULT_QUALIFICATION_POLICY.countingMode;
  const flags = input.comparisonFlags ?? DEFAULT_QUALIFICATION_POLICY.comparisonFlags;
  if (!COUNTING_MODES.includes(mode as CountingMode) || !Array.isArray(flags) || flags.some(flag => !["suspected_automation", "suspected_coordination", "potential_synthetic_content"].includes(flag)) || new Set(flags).size !== flags.length) throw new EvidenceFoundationError("Invalid conservative qualification policy.");
  return { countingMode: mode as CountingMode, comparisonFlags: flags as FlagCode[] };
}
export type QualifiedEntry = {
  ordinal: number; sourceRevisionId: string; sourceRecordId: string; sourceKey: string; sourceIdentifier: string | null;
  sourceUrl: string | null; publishedAt?: string | null; platform: string; sourceNamespace: string; originalFields: Record<string, string>; contentHash: string;
  countUnitId: string; counted: boolean; amplification: boolean; establishedRepost: boolean;
  category: "eligible" | "flagged_retained" | "separately_analyzed"; flags: FlagCode[];
  observations: number; technicalRepeats: number; assessed: boolean; rootLimitation: string | null;
};
/** Sensitivity never changes the baseline; missing classifications stay retained. */
export function cohortEntries(entries: QualifiedEntry[], cohort: "baseline" | "flagged_sensitivity" | "unique_original"): QualifiedEntry[] {
  if (cohort === "baseline") return entries;
  if (cohort === "flagged_sensitivity") return entries.filter(entry => !entry.flags.some(flag => flag === "suspected_automation" || flag === "suspected_coordination"));
  return entries.filter(entry => !entry.establishedRepost);
}
