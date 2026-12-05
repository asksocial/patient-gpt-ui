import { dimension, unavailableSource } from "../text";
import type { AssessmentContext, ModuleResult } from "../types";

export function assessProvenance(context: AssessmentContext): ModuleResult {
  const source = context.target;
  const fields = { source_url: source.sourceUrl, source_identifier: source.sourceIdentifier, published_at: source.publishedAt, collected_at: source.collectedAt, collection_provider: source.provider, provider_job: source.providerJobId };
  const known = Object.values(fields).filter(Boolean).length;
  const result = dimension("Available provenance describes traceability, not whether an author or experience is genuine.", Object.entries(fields).filter(([, value]) => !value).map(([key]) => key));
  if (source.platform === "unknown") result.missingEvidence.push("source_platform");
  if (known) {
    result.status = "observed";
    result.score = known / Object.keys(fields).length;
    result.scoreMeaning = "Fraction of six provenance fields available; not an authenticity score or probability.";
  }
  if (source.publishedAt && source.collectedAt && Date.parse(source.publishedAt) > Date.parse(source.collectedAt)) {
    result.status = "indicator";
    result.indicators.push({ code: "provenance_timestamp_inconsistency", severity: "review", explanation: "The supplied publication time is later than collection time. Check provider timestamps/timezones; this does not establish fabrication.", relatedRevisionIds: [] });
  }
  if (unavailableSource(source)) {
    result.missingEvidence.push("original_source_content");
    result.indicators.push({ code: "source_unavailable", severity: "information", explanation: "Retained text matches a source-availability message. Original conversation content may be unavailable; this is a collection limitation, not suspicious authorship.", relatedRevisionIds: [] });
  }
  if (source.observationCount > 1) result.indicators.push({ code: "repeated_collection", severity: "information", explanation: "The same retained revision was collected more than once; this is not a separate social post or evidence of automation.", relatedRevisionIds: [], measurements: { observations: source.observationCount } });
  return { dimension: result };
}
