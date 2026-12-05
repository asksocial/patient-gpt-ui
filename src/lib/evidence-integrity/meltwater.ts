import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseMeltwaterCsv, type MeltwaterRow } from "../../ingestion/adapters/meltwaterAdapter";
import type { BatchInput, SourceRecordInput } from "./model";

// This optional adapter operates on every parsed source row. No analytical or PV
// filter is called. Raw account columns are not copied into the source fields.
const retainedFields = ["Title", "Headline", "Opening Text", "Hit Sentence", "Document ID", "URL", "Date", "Time", "Source Type", "Source Name", "Language", "Country"];
export function meltwaterRowsForRetention(rows: MeltwaterRow[]): SourceRecordInput[] {
  return rows.map((row) => {
    const originalFields = Object.fromEntries(retainedFields.filter(key => typeof row[key] === "string").map(key => [key, row[key]]));
    let sourceUrl: string | null = null;
    let sourceHost: string | null = null;
    try {
      const url = new URL(row.URL || "");
      if (["http:", "https:"].includes(url.protocol)) { sourceUrl = row.URL.trim(); sourceHost = url.hostname.toLowerCase().replace(/^www\./, ""); }
    } catch { /* Preserve malformed URL in originalFields, with explicit unknown normalized URL. */ }
    const content = [row.Title || row.Headline, row["Opening Text"], row["Hit Sentence"]].filter(value => typeof value === "string");
    return {
      platform: sourceHost || row["Source Name"]?.trim() || "unknown",
      sourceNamespace: "meltwater.document",
      sourceIdentifier: row["Document ID"]?.trim() || null,
      originalContent: content.join("\n"), originalFields,
      sourceUrl,
      // Export timezone is not established here. Keep raw Date/Time fields and
      // explicitly unknown normalized timestamps instead of guessing UTC.
      publishedAt: null, collectedAt: null,
      accountIdentifier: sourceHost ? row["Author Handle"]?.trim() || null : null,
    };
  });
}
/** Offline/admin helper only. Existing analytical and PV loaders never call it. */
export function readMeltwaterRetentionBatch(filePath: string, permission: Omit<BatchInput, "records" | "provider" | "originalFileHash">): BatchInput {
  return {
    ...permission, provider: "meltwater", originalFileHash: createHash("sha256").update(readFileSync(filePath)).digest("hex"),
    records: meltwaterRowsForRetention(parseMeltwaterCsv(filePath)),
  };
}

/** Chunk large exports without changing the cumulative retained-source manifest. */
export function readMeltwaterRetentionBatches(filePath: string, permission: Omit<BatchInput, "records" | "provider" | "originalFileHash">, maximumRecords = 500): BatchInput[] {
  if (!Number.isInteger(maximumRecords) || maximumRecords < 1 || maximumRecords > 1000) throw new Error("Batch size must be 1–1000.");
  if (permission.requestKey.length > 180) throw new Error("Chunked import request key must be at most 180 characters.");
  const batch = readMeltwaterRetentionBatch(filePath, permission);
  const chunks: BatchInput[] = [];
  for (let offset = 0; offset < Math.max(1, batch.records.length); offset += maximumRecords) {
    chunks.push({ ...batch, requestKey: `${batch.requestKey}:${offset}`, records: batch.records.slice(offset, offset + maximumRecords) });
  }
  return chunks;
}
