import { declaredRepost, dimension, similarity, tokens, unavailableSource } from "../text";
import type { AssessmentContext, ModuleResult, Relationship } from "../types";

export function assessOriginality(context: AssessmentContext): ModuleResult {
  const ownTokens = tokens(context.target, context.policy.maxTokens);
  const result = dimension("Originality can only be compared within the frozen corpus and bounded candidate set.", []);
  const relationships: Relationship[] = [];
  if (!ownTokens.length) { result.missingEvidence.push("comparable_source_text"); return { dimension: result, relationships }; }
  result.status = "observed";
  for (const candidate of context.candidates) {
    if (candidate.sourceRecordId === context.target.sourceRecordId) continue;
    const exact = context.target.contentHash === candidate.contentHash;
    const candidateTokens = tokens(candidate, context.policy.maxTokens);
    const overlap = similarity(ownTokens, candidateTokens);
    const near = ownTokens.length >= context.policy.minNearDuplicateTokens && candidateTokens.length >= context.policy.minNearDuplicateTokens && overlap >= context.policy.nearDuplicateJaccard;
    if (!exact && !near) continue;
    const ordinary = declaredRepost(context.target) || declaredRepost(candidate);
    const kind = ordinary ? "ordinary_repost" : exact ? "exact_duplicate" : "near_duplicate";
    relationships.push({ relatedRevisionId: candidate.revisionId, kind, similarity: exact ? 1 : Math.round(overlap * 10000) / 10000 });
    result.indicators.push({ code: kind, severity: "information", explanation: unavailableSource(context.target) || unavailableSource(candidate) ? "Matching retained text is a source-availability wrapper, not evidence of duplicate patient authorship." : ordinary ? "An explicit repost/quotation marker explains reuse; this alone is not suspicious activity." : exact ? "A different retained source contains exactly the same original text. Syndication, quotation and ordinary reuse remain possible." : "A different source has high token-set overlap. Similar treatment descriptions and standard patient language can also overlap; manual context is needed.", relatedRevisionIds: [candidate.revisionId], measurements: { tokenJaccard: overlap, exactOriginalContent: exact } });
  }
  if (context.candidateTruncated) result.missingEvidence.push("complete_near_duplicate_candidate_coverage");
  if (context.exactOtherSourceCount > 0 && !relationships.some(link => link.kind === "exact_duplicate" || link.kind === "ordinary_repost")) result.indicators.push({ code: "exact_duplicate_group", severity: "information", explanation: "The frozen source index contains exact text matches beyond the returned candidate subset; repeated collection of one source is not counted.", relatedRevisionIds: [], measurements: { otherSources: context.exactOtherSourceCount } });
  return { dimension: result, relationships };
}
