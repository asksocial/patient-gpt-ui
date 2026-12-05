import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { getCanonicalCorpusSourceFiles, getCanonicalCorpusFileCandidates } from "../../answers/loadCanonicalFindingsForAsk";
import { normalizeTherapeuticAreaId } from "../../analytics/coverage";
import { parseMeltwaterCsv } from "../../../ingestion/adapters/meltwaterAdapter";
import { meltwaterRowsForRetention } from "../meltwater";
import { prepareBatch, type FoundationEnvironment } from "../model";
import { digest } from "./model";
import type { Monitor, ScopedCall } from "./pipeline";
export function analyticalFiles(area: string, moduleKey = "") {
  const candidates = moduleKey ? getCanonicalCorpusFileCandidates(normalizeTherapeuticAreaId(area), moduleKey).map(file => path.resolve(process.cwd(), file)).filter(existsSync) : [];
  const files = candidates.length ? candidates.slice(0, 1) : getCanonicalCorpusSourceFiles(area);
  if (!files.length || files.some(file => !file.endsWith(".csv"))) throw new Error("A file-backed social corpus is required for analytical binding.");
  return files;
}
export function fileFingerprint(area: string, moduleKey = "") {
  return digest(analyticalFiles(area, moduleKey).map(file => [path.relative(process.cwd(), file), createHash("sha256").update(readFileSync(file)).digest("hex")]));
}
export async function importConfiguredFiles(monitor: Monitor, call: ScopedCall, env: FoundationEnvironment) {
  if (!monitor.file_area || env.ASKSOCIAL_EVIDENCE_SOURCE_RETENTION_ENABLED !== "true") return;
  for (const file of analyticalFiles(monitor.file_area, monitor.file_module || "")) {
    const bytesHash = createHash("sha256").update(readFileSync(file)).digest("hex");
    const rows = parseMeltwaterCsv(file);
    for (let start = 0; start < rows.length; start += 200) {
      const records = meltwaterRowsForRetention(rows.slice(start, start + 200)).map((record, index) => {
        const original = rows[start + index];
        const fields = { ...record.originalFields };
        for (const key of ["Source", "Source Type", "Sentiment", "Engagement", "Likes", "Shares", "Comments", "repostOfSourceIdentifier", "Original Post ID", "repostOfUrl", "Original Post URL", "isRepost", "Is Repost", "threadId", "Thread ID", "replyToSourceIdentifier", "In Reply To"]) if (typeof original[key] === "string") fields[key] = original[key];
        const stamp = String(original.Date || "");
        return { ...record, originalFields: fields, publishedAt: /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(stamp) && Number.isFinite(Date.parse(stamp)) ? stamp : null, accountIdentifier: env.ASKSOCIAL_EVIDENCE_ACCOUNT_HMAC_KEY && env.ASKSOCIAL_EVIDENCE_ACCOUNT_KEY_VERSION ? record.accountIdentifier : null };
      });
      await call("import_evidence_monitored_batch", { p_monitor: monitor.id, p_token: monitor.claim_token, p_input: prepareBatch({ requestKey: `auto:${digest(["retention-3.0.0", env.ASKSOCIAL_EVIDENCE_ACCOUNT_KEY_VERSION || "unlinked"]).slice(0, 12)}:${bytesHash}:${start}`, provider: "meltwater", originalFileHash: bytesHash, retentionPermitted: true, retentionBasis: monitor.retention_basis, retentionPolicyReference: monitor.retention_policy_reference, records }, { principalId: monitor.principal_id, workspaceId: monitor.workspace_id }, env) });
    }
  }
  await call("record_evidence_file_revision", { p_monitor: monitor.id, p_token: monitor.claim_token, p_fingerprint: fileFingerprint(monitor.file_area, monitor.file_module || "") });
}
