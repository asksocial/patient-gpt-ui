export const METHODOLOGY_VERSION = "deterministic-1.0.0";
export const INPUT_VERSION = "retained-context-1";
export type Classification = "high_confidence" | "uncertain" | "likely_inauthentic" | "insufficient_evidence";
export type DimensionName = "provenance" | "originality" | "accountBehavior" | "conversationalContext" | "syntheticIndicators";
export type Indicator = { code: string; severity: "information" | "review"; explanation: string; relatedRevisionIds: string[]; measurements?: Record<string, number | string | boolean | null> };
export type DimensionResult = { status: "observed" | "unknown" | "indicator"; score: number | null; scoreMeaning: string | null; indicators: Indicator[]; missingEvidence: string[]; explanation: string };
export type AssessmentInput = {
  revisionId: string; sourceRecordId: string; sourceKey: string; platform: string; sourceNamespace: string;
  sourceIdentifier: string | null; identityBasis: string; originalContent: string; originalFields: Record<string, string>;
  contentHash: string; templateKey: string; accountId: string | null; publishedAt: string | null; sourceUrl: string | null;
  collectedAt: string | null; provider: string | null; providerJobId: string | null; observationCount: number;
};
export type Policy = {
  maxCandidates: number; nearDuplicateJaccard: number; minNearDuplicateTokens: number; maxTokens: number;
  templateMinimumPosts: number; burstMinimumPosts: number; burstWindowSeconds: number;
  minimumObservedDimensions: number; minimumComparableTokens: number; maxAttempts: number; retryDelaySeconds: number;
};
export type AssessmentContext = {
  contextHash: string; policyHash: string; methodologyVersion: string; target: AssessmentInput; candidates: AssessmentInput[];
  candidateTruncated: boolean; exactOtherSourceCount: number; templateOtherSourceCount: number; accountOtherSourceCount: number;
  inputVersion: string; policy: Policy;
};
export type Relationship = { relatedRevisionId: string; kind: "exact_duplicate" | "near_duplicate" | "ordinary_repost" | "shared_template" | "reply_context"; similarity: number | null };
export type AssessmentResult = {
  sourceRevisionId: string; methodologyVersion: string; policyHash: string; contextHash: string; inputVersion: string;
  classification: Classification; overallScore: null; scoreMeaning: string;
  dimensions: Record<DimensionName, DimensionResult>; relationships: Relationship[]; missingEvidence: string[];
  explanation: string; limitations: string[]; observationOnly: true;
};
export type ModuleResult = { dimension: DimensionResult; relationships?: Relationship[] };
