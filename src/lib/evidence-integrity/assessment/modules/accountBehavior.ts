import { declaredRepost, dimension } from "../text";
import type { AssessmentContext, ModuleResult } from "../types";

export function assessAccountBehavior(context: AssessmentContext): ModuleResult {
  const target = context.target;
  const result = dimension("Only observed, distinct posts linked to the same protected account can inform behavior. Limited history is unknown, not adverse evidence.", ["account_age", "complete_account_history"]);
  if (!target.accountId) { result.missingEvidence.push("account_link"); return { dimension: result }; }
  const neighbors = context.candidates.filter(candidate => candidate.accountId === target.accountId && candidate.sourceRecordId !== target.sourceRecordId);
  if (!neighbors.length) { result.missingEvidence.push("additional_observed_account_posts"); return { dimension: result }; }
  result.status = "observed";
  if (!target.publishedAt) { result.missingEvidence.push("timezone_explicit_posting_times"); return { dimension: result }; }
  const stamp = Date.parse(target.publishedAt);
  const timed = [target, ...neighbors].filter(candidate => candidate.publishedAt && Number.isFinite(Date.parse(candidate.publishedAt)) && !declaredRepost(candidate)).sort((a, b) => Date.parse(a.publishedAt!) - Date.parse(b.publishedAt!));
  let peak = [target];
  // Bounded candidates; only windows containing the target are relevant.
  for (let start = 0; start < timed.length; start++) {
    const group = timed.slice(start).filter(candidate => Date.parse(candidate.publishedAt!) - Date.parse(timed[start].publishedAt!) <= context.policy.burstWindowSeconds * 1000);
    if (group.some(candidate => candidate.revisionId === target.revisionId) && group.length > peak.length) peak = group;
  }
  if (peak.length >= context.policy.burstMinimumPosts) {
    result.status = "indicator";
    result.indicators.push({ code: "observed_posting_burst", severity: "review", explanation: "Several distinct posts from this account occur within the configured observation window. Live events, advocacy, support groups and scheduling can explain this; account automation is unproven.", relatedRevisionIds: peak.filter(candidate => candidate.revisionId !== target.revisionId).map(candidate => candidate.revisionId), measurements: { observedPosts: peak.length, windowSeconds: context.policy.burstWindowSeconds, targetPublishedAt: target.publishedAt, measuredAtEpoch: stamp } });
  }
  return { dimension: result };
}
