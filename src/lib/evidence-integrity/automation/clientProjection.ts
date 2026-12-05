export const CLIENT_SUMMARY_FIELDS = ["schemaVersion", "receiptId", "workspaceId", "snapshotId", "methodologyVersion", "sourceRecordsCollected", "uniqueAnalyticalCorpusRecords", "analyticalInputRecords", "duplicateImportOccurrences", "repostAmplificationRecords", "assessmentCoveragePercent", "suspectedActivityPercent", "insufficientEvidencePercent", "countingMode", "scopeTherapeuticArea", "scopeModule", "scopeNote", "narrative", "limitations"] as const;
export function clientSummaryProjection(input: Record<string, unknown>) {
  const result: Record<string, unknown> = {};
  for (const key of CLIENT_SUMMARY_FIELDS) {
    const value = input[key];
    if (key === "limitations") { if (!Array.isArray(value) || value.some(item => typeof item !== "string")) throw new Error("Invalid public limitation text."); result[key] = value; }
    else if (typeof value === "string" || typeof value === "number" && Number.isFinite(value) || value === null) result[key] = value;
    else throw new Error("Invalid public summary field.");
  }
  // Historical receipts can contain exact rates. Complementary-cell minima
  // alone do not prevent inference from two successive source populations.
  result.assessmentCoveragePercent = null;
  result.suspectedActivityPercent = null;
  result.insufficientEvidencePercent = null;
  const privacyNote = "Client assessment and suspected-activity percentages are withheld to limit individual inference across source revisions. Analytical denominators are unchanged.";
  if (!String(result.scopeNote).includes(privacyNote)) result.scopeNote = `${result.scopeNote} ${privacyNote}`;
  return result;
}
export function deploymentScope(env: Record<string, string | undefined>) { return env.NODE_ENV === "production" ? env.VERCEL_ENV === "preview" ? "staging" : "production" : "local"; }
