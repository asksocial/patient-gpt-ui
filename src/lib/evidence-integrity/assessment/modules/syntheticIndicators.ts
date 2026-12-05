import { declaredRepost, dimension, tokens, unavailableSource } from "../text";
import type { AssessmentContext, ModuleResult } from "../types";

export function assessSyntheticIndicators(context: AssessmentContext): ModuleResult {
  const words = tokens(context.target, context.policy.maxTokens);
  const result = dimension("Language style, grammar, translation, AI assistance and unusual patient phrasing cannot establish synthetic authorship.", ["validated_synthetic_authorship_method"]);
  if (unavailableSource(context.target)) { result.missingEvidence.push("original_source_content"); return { dimension: result }; }
  if (words.length < context.policy.minimumComparableTokens) return { dimension: result };
  result.status = "observed";
  const templates = context.candidates.filter(candidate => candidate.templateKey === context.target.templateKey && candidate.sourceRecordId !== context.target.sourceRecordId);
  if (context.templateOtherSourceCount + 1 >= context.policy.templateMinimumPosts && !declaredRepost(context.target)) {
    result.status = "indicator";
    result.indicators.push({ code: "shared_template", severity: "information", explanation: "Several distinct source posts share text after numbers and URLs are masked. Standard symptom descriptions, advocacy scripts, prescribed dosing and accessibility templates can explain this. It is not an AI-text verdict.", relatedRevisionIds: templates.map(candidate => candidate.revisionId), measurements: { distinctObservedPosts: context.templateOtherSourceCount + 1 } });
  }
  let longest = 1, run = 1;
  for (let index = 1; index < words.length; index++) { run = words[index] === words[index - 1] ? run + 1 : 1; longest = Math.max(longest, run); }
  if (longest >= 5) result.indicators.push({ code: "repetitive_text", severity: "information", explanation: "A word repeats at least five times consecutively. Emphasis, distress, dictation or accessibility needs may explain this; it is not evidence that a patient account is fabricated.", relatedRevisionIds: [], measurements: { longestConsecutiveRepeat: longest } });
  return { dimension: result, relationships: templates.slice(0, context.policy.maxCandidates).map(candidate => ({ relatedRevisionId: candidate.revisionId, kind: "shared_template", similarity: null })) };
}
