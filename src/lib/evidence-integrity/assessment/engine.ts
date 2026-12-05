import { assessProvenance } from "./modules/provenance";
import { assessOriginality } from "./modules/originality";
import { assessAccountBehavior } from "./modules/accountBehavior";
import { assessConversation } from "./modules/conversation";
import { assessSyntheticIndicators } from "./modules/syntheticIndicators";
import { tokens, unavailableSource } from "./text";
import { INPUT_VERSION, METHODOLOGY_VERSION, type AssessmentContext, type AssessmentResult } from "./types";
import { parsePolicy } from "./policy";

export function assessEvidence(input: AssessmentContext): AssessmentResult {
  if (input.methodologyVersion !== METHODOLOGY_VERSION || input.inputVersion !== INPUT_VERSION) throw new Error("Unsupported assessment methodology/input version.");
  const context = { ...input, policy: parsePolicy(input.policy) };
  const outputs = { provenance: assessProvenance(context), originality: assessOriginality(context), accountBehavior: assessAccountBehavior(context), conversationalContext: assessConversation(context), syntheticIndicators: assessSyntheticIndicators(context) };
  const dimensions = Object.fromEntries(Object.entries(outputs).map(([key, value]) => [key, value.dimension])) as AssessmentResult["dimensions"];
  const observed = Object.values(dimensions).filter(value => value.status !== "unknown").length;
  const sufficient = !unavailableSource(context.target) && observed >= context.policy.minimumObservedDimensions && tokens(context.target, context.policy.maxTokens).length >= context.policy.minimumComparableTokens;
  const indicators = Object.values(dimensions).flatMap(value => value.indicators);
  const burst = indicators.some(value => value.code === "observed_posting_burst"), template = indicators.some(value => value.code === "shared_template");
  const explanation = !sufficient
    ? "Available evidence is insufficient for a meaningful overall authenticity classification. Missing history and brief or unusual language are not suspicious by themselves. Review the individual observations without inferring authorship."
    : burst && template
      ? "Observed timing and repeated-template indicators warrant contextual review for possible scheduled or automated distribution. Support-group coordination, advocacy and ordinary human reuse remain plausible. The result is uncertain; no finding of fabricated authorship or experience is made."
      : "The available evidence supports descriptive findings but does not establish authentic or inauthentic authorship. Duplicates, reposts, polished language and AI-assisted communication are not sufficient grounds for an adverse classification. The result remains uncertain.";
  return {
    sourceRevisionId: context.target.revisionId, methodologyVersion: context.methodologyVersion, inputVersion: context.inputVersion,
    policyHash: context.policyHash, contextHash: context.contextHash,
    classification: sufficient ? "uncertain" : "insufficient_evidence", overallScore: null,
    scoreMeaning: "No calibrated authenticity score or probability of human authorship is available.",
    dimensions, relationships: Object.values(outputs).flatMap(value => value.relationships || []),
    missingEvidence: [...new Set(Object.entries(dimensions).flatMap(([key, value]) => value.missingEvidence.map(item => `${key}.${item}`)))],
    explanation,
    limitations: ["Observation only: no corpus membership, search, analytics or PV decisions are changed.", "High confidence and likely inauthentic labels are reserved in the schema but withheld by this unvalidated methodology.", "No verified author identity, experience truth, account age or absent history is inferred.", "Similarity and timing thresholds are provisional operational rules, not validated authenticity cutoffs.", "Candidates and source text comparisons are bounded; unmatched and truncated context must not be treated as complete coverage.", "Provider export fragments can overlap; contained text fields are compared only once."],
    observationOnly: true,
  };
}
