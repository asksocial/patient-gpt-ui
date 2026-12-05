import { dimension, replyTo, threadId } from "../text";
import type { AssessmentContext, ModuleResult } from "../types";

export function assessConversation(context: AssessmentContext): ModuleResult {
  const parentId = replyTo(context.target), thread = threadId(context.target);
  const result = dimension("An isolated post is not evidence of inauthenticity. A recorded reply/thread relationship describes context, not the truth of an experience.", []);
  if (!parentId && !thread) { result.missingEvidence.push("reply_relationships", "discussion_history"); return { dimension: result }; }
  const neighbors = context.candidates.filter(candidate => (parentId && candidate.sourceIdentifier === parentId && candidate.sourceNamespace === context.target.sourceNamespace && candidate.platform === context.target.platform) || (thread && threadId(candidate) === thread && candidate.platform === context.target.platform && candidate.sourceNamespace === context.target.sourceNamespace));
  result.status = "observed";
  if (!neighbors.length) result.missingEvidence.push("referenced_conversation_records");
  if (neighbors.length) result.indicators.push({ code: "observed_conversation_link", severity: "information", explanation: "Available source metadata links this post to retained discussion records. No external account history was fetched and experience accuracy is not verified.", relatedRevisionIds: neighbors.map(candidate => candidate.revisionId) });
  return { dimension: result, relationships: neighbors.map(candidate => ({ relatedRevisionId: candidate.revisionId, kind: "reply_context", similarity: null })) };
}
