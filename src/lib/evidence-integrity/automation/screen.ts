import { declaredRepost, unavailableSource } from "../assessment/text";
import type { AssessmentContext, AssessmentInput, AssessmentResult } from "../assessment/types";
import { parseScreeningPolicy, SCREENING_VERSION, type FlagCode, type ScreeningPolicy } from "./model";

export type ScreeningFlag = { code: FlagCode; category: "account" | "coordination" | "content" | "relationship" | "limitation"; evidenceRevisionIds: string[]; supportingIndicators: string[]; methodologyVersion: string; assessedAt: string; evidenceSufficiency: "observed_pattern" | "limited"; explanation: string; limitations: string[] };
export type ScreeningResult = { methodologyVersion: string; baseMethodologyVersion: string; sourceRevisionId: string; assessedAt: string; flags: ScreeningFlag[]; missingEvidence: string[]; candidateTruncated: boolean; humanAuthorshipVerified: false };
function withinWindow(target: AssessmentInput, records: AssessmentInput[], seconds: number) {
  if (!target.publishedAt) return [];
  const timed = [target, ...records].filter(record => record.publishedAt && !declaredRepost(record)).sort((a, b) => Date.parse(a.publishedAt!) - Date.parse(b.publishedAt!));
  let best: AssessmentInput[] = [];
  for (let start = 0; start < timed.length; start++) {
    const group = timed.slice(start).filter(record => Date.parse(record.publishedAt!) - Date.parse(timed[start].publishedAt!) <= seconds * 1000);
    if (group.some(record => record.revisionId === target.revisionId) && new Set(group.map(record => record.accountId).filter(Boolean)).size > new Set(best.map(record => record.accountId).filter(Boolean)).size) best = group;
  }
  return best;
}
export function screenEvidence(context: AssessmentContext, assessment: AssessmentResult, policyInput: ScreeningPolicy, assessedAt: string): ScreeningResult {
  const policy = parseScreeningPolicy(policyInput);
  if (assessment.contextHash !== context.contextHash || assessment.sourceRevisionId !== context.target.revisionId || !Number.isFinite(Date.parse(assessedAt))) throw new Error("Screening input does not match its frozen assessment.");
  const target = context.target;
  const indicators = Object.values(assessment.dimensions).flatMap(dimension => dimension.indicators);
  const has = (code: string) => indicators.some(indicator => indicator.code === code);
  const refs = (codes: string[]) => [...new Set(indicators.filter(indicator => codes.includes(indicator.code)).flatMap(indicator => indicator.relatedRevisionIds))];
  const flags: ScreeningFlag[] = [];
  const add = (code: FlagCode, category: ScreeningFlag["category"], explanation: string, supportingIndicators: string[], related: string[] = [], limited = false) => {
    if (policy.flags[code]) flags.push({ code, category, explanation, supportingIndicators, evidenceRevisionIds: [...new Set([target.revisionId, ...related])], methodologyVersion: SCREENING_VERSION, assessedAt, evidenceSufficiency: limited ? "limited" : "observed_pattern", limitations: ["This is a source-pattern observation, not proof of non-human authorship or fabricated experience.", "Human advocacy, support-group activity, scheduling and ordinary reuse can produce similar patterns.", ...(context.candidateTruncated ? ["Candidate coverage is bounded and incomplete."] : [])] });
  };
  if (context.exactOtherSourceCount > 0) add("exact_duplicate", "relationship", "Other distinct sources have matching retained text; repeated collection of this one source is counted separately.", ["exact_text_hash"], context.candidates.filter(row => row.contentHash === target.contentHash).map(row => row.revisionId));
  if (has("near_duplicate")) add("near_duplicate", "relationship", "Substantial lexical overlap was observed. Distinct people describing similar experiences remain distinct sources and are retained.", ["near_duplicate"], refs(["near_duplicate"]));
  if (declaredRepost(target) || target.originalFields.repostOfSourceIdentifier || target.originalFields["Original Post ID"] || target.originalFields.repostOfUrl) add("repost", "relationship", "This source declares sharing or a repost. It is not assumed to be automated; analytical grouping requires an established original-source reference.", ["explicit_repost_metadata_or_marker"], refs(["ordinary_repost"]));
  if (assessment.dimensions.provenance.missingEvidence.length) add("provenance_incomplete", "limitation", "Some source metadata is unknown or original content is unavailable. Missing information is not suspicious activity and does not exclude the record.", ["missing_provenance"], [], true);
  if (assessment.classification === "insufficient_evidence") add("insufficient_evidence", "limitation", "Available evidence cannot support a meaningful overall authenticity classification. Brief or unusual patient language and missing history are not adverse evidence.", ["insufficient_evidence"], [], true);
  const template = !unavailableSource(target) && !declaredRepost(target) && context.templateOtherSourceCount + 1 >= policy.minimumTemplatePosts && has("shared_template");
  if (template) add("repetitive_template", "content", "Multiple distinct source posts share a number/URL-masked template; standard clinical narratives and advocacy scripts are possible explanations.", ["shared_template"], refs(["shared_template"]));
  if (template && has("observed_posting_burst")) add("suspected_automation", "account", "Repeated structure and a reliably timestamped burst of distinct observed posts warrant a potential-automation flag. No normal account rate or age is inferred.", ["shared_template", "observed_posting_burst"], refs(["shared_template", "observed_posting_burst"]));
  const synchronized = template && target.accountId ? withinWindow(target, context.candidates.filter(row => row.templateKey === target.templateKey && row.sourceRecordId !== target.sourceRecordId && row.accountId), policy.synchronizationSeconds) : [];
  const accounts = new Set(synchronized.map(row => row.accountId).filter(Boolean));
  const engagementVectors = synchronized.filter(row => row.accountId).map(row => {
    const values = ["Likes", "Shares", "Comments"].map(key => String(row.originalFields[key] ?? "").replaceAll(",", ""));
    return values.every(value => /^\d+$/.test(value)) && values.reduce((sum, value) => sum + Number(value), 0) >= 10 ? values.join(":") : null;
  });
  const uniformEngagement = accounts.size >= 4 && engagementVectors.length >= 4 && engagementVectors.every(value => value !== null && value === engagementVectors[0]);
  if (template && accounts.size >= policy.minimumAccounts) add("suspected_coordination", "coordination", "Similar templates appear across multiple protected account links within the configured publication window. Coordinated human campaigning remains a plausible explanation.", ["shared_template", "cross_account_synchronized_publication", ...(uniformEngagement ? ["uniform_observed_engagement"] : [])], synchronized.map(row => row.revisionId));
  if (template && flags.some(flag => flag.code === "suspected_automation" || flag.code === "suspected_coordination")) add("potential_synthetic_content", "content", "Templated distribution co-occurs with independently enabled timing/account indicators. This is not an AI-text detector or a determination of how the text was authored.", ["shared_template", "distribution_pattern"], flags.filter(flag => ["suspected_automation", "suspected_coordination"].includes(flag.code)).flatMap(flag => flag.evidenceRevisionIds));
  return { methodologyVersion: SCREENING_VERSION, baseMethodologyVersion: assessment.methodologyVersion, sourceRevisionId: target.revisionId, assessedAt, flags, missingEvidence: [...assessment.missingEvidence, ...(!target.accountId ? ["cross_account_linkage"] : []), ...(!target.publishedAt ? ["reliable_synchronization_timestamps"] : []), ...(engagementVectors.some(value => value !== null) ? ["engagement_sampling_history", "validated_engagement_distribution_baseline"] : ["engagement_counts", "validated_engagement_distribution_baseline"])], candidateTruncated: context.candidateTruncated, humanAuthorshipVerified: false };
}
