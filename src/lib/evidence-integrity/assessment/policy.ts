import { EvidenceFoundationError, object } from "../model";
import type { Policy } from "./types";

/** Operational candidate/review thresholds, NOT validated authorship cutoffs. */
export const DEFAULT_POLICY: Readonly<Policy> = Object.freeze({
  maxCandidates: 48, nearDuplicateJaccard: 0.85, minNearDuplicateTokens: 8, maxTokens: 256,
  templateMinimumPosts: 3, burstMinimumPosts: 5, burstWindowSeconds: 60,
  minimumObservedDimensions: 3, minimumComparableTokens: 8, maxAttempts: 3, retryDelaySeconds: 2,
});
const bounds: Record<keyof Policy, [number, number]> = {
  maxCandidates: [8, 100], nearDuplicateJaccard: [0.5, 0.99], minNearDuplicateTokens: [5, 100], maxTokens: [64, 512],
  templateMinimumPosts: [3, 20], burstMinimumPosts: [3, 50], burstWindowSeconds: [10, 3600],
  minimumObservedDimensions: [2, 5], minimumComparableTokens: [5, 100], maxAttempts: [1, 5], retryDelaySeconds: [1, 300],
};
export function parsePolicy(value: unknown): Policy {
  const config = object(value);
  if (Object.keys(config).some(key => !Object.prototype.hasOwnProperty.call(bounds, key))) throw new EvidenceFoundationError("Unsupported assessment policy field.");
  const merged = { ...DEFAULT_POLICY, ...config } as Policy;
  for (const [key, [minimum, maximum]] of Object.entries(bounds)) {
    const current = merged[key as keyof Policy];
    if (typeof current !== "number" || !Number.isFinite(current) || current < minimum || current > maximum || (key !== "nearDuplicateJaccard" && !Number.isInteger(current))) throw new EvidenceFoundationError(`Invalid assessment policy field: ${key}.`);
  }
  if (merged.maxTokens < merged.minNearDuplicateTokens || merged.maxTokens < merged.minimumComparableTokens) throw new EvidenceFoundationError("Token limits conflict with evidence requirements.");
  return merged;
}
