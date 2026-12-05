import type { AssessmentInput, DimensionResult } from "./types";

/** Export fields can repeat the same passage. Count each contained fragment once. */
export function sourceText(input: AssessmentInput): string {
  const fields = input.originalFields;
  const fragments = [fields["Opening Text"], fields["Hit Sentence"], fields.Title || fields.Headline].filter(value => typeof value === "string" && value.trim());
  if (!fragments.length) return input.originalContent;
  return fragments.filter((fragment, index) => !fragments.some((other, otherIndex) => otherIndex !== index && other.includes(fragment) && (other.length > fragment.length || otherIndex < index))).join("\n");
}
export function tokens(input: AssessmentInput, maximum: number): string[] {
  return (sourceText(input).normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).slice(0, maximum);
}
export function similarity(a: string[], b: string[]) {
  const first = new Set(a), second = new Set(b);
  const intersection = [...first].filter(token => second.has(token)).length;
  return intersection / Math.max(1, new Set([...first, ...second]).size);
}
export function declaredRepost(input: AssessmentInput): boolean {
  return /^(rt\s+@|repost(?:ed)?\b|sharing\s+(?:this|a)\s+(?:post|thread)|quoted?\s+(?:post|from)\b)/i.test(sourceText(input).trim()) || /^(true|yes|1)$/i.test(input.originalFields.isRepost || input.originalFields["Is Repost"] || "");
}
export function threadId(input: AssessmentInput) { return input.originalFields.threadId || input.originalFields["Thread ID"] || null; }
export function replyTo(input: AssessmentInput) { return input.originalFields.replyToSourceIdentifier || input.originalFields["In Reply To"] || null; }
export function dimension(explanation: string, missingEvidence: string[] = []): DimensionResult {
  return { status: "unknown", score: null, scoreMeaning: null, indicators: [], missingEvidence, explanation };
}

/** Exact availability-wrapper matches are a source limitation, not a bot cue. */
export function unavailableSource(input: AssessmentInput): boolean {
  return /^(?:this account (?:doesn['’]t|does not) exist|this post is unavailable because the account owner limits who can view their posts|this (?:post|content) (?:is |was )?(?:unavailable|removed|deleted))[.!]?$/i.test(sourceText(input).trim());
}
