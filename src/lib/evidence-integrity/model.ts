import { createHash, createHmac } from "node:crypto";

export type FoundationEnvironment = Record<string, string | undefined>;
export class EvidenceFoundationError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export function requireFoundationEnabled(env: FoundationEnvironment) {
  if (env.ASKSOCIAL_EVIDENCE_FOUNDATION_ENABLED !== "true") {
    throw new EvidenceFoundationError("Evidence foundation is disabled.", 404);
  }
}
export function requireRetentionEnabled(env: FoundationEnvironment) {
  requireFoundationEnabled(env);
  if (env.ASKSOCIAL_EVIDENCE_SOURCE_RETENTION_ENABLED !== "true") {
    throw new EvidenceFoundationError("Evidence source retention is disabled.", 404);
  }
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new EvidenceFoundationError("Expected an object.");
  return value as Record<string, unknown>;
}
export function text(value: unknown, name: string, maximum = 300): string {
  if (typeof value !== "string" || !value.trim() || value.length > maximum) throw new EvidenceFoundationError(`Invalid ${name}.`);
  return value.trim();
}
function nullableText(value: unknown, name: string, maximum = 1000) {
  return value === null || value === undefined || value === "" ? null : text(value, name, maximum);
}
export function uuid(value: unknown): string {
  const result = text(value, "identifier", 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(result)) throw new EvidenceFoundationError("Invalid identifier.");
  return result;
}
function timestamp(value: unknown, name: string) {
  const result = nullableText(value, name, 40);
  if (result && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(result) || !Number.isFinite(Date.parse(result)))) {
    throw new EvidenceFoundationError(`${name} must have an explicit timezone; unknown timestamps must be null.`);
  }
  return result;
}
export function corpusInput(value: unknown) {
  const input = object(value);
  return {
    corpusKey: text(input.corpusKey, "corpus key", 200), name: text(input.name, "corpus name"),
    therapeuticArea: nullableText(input.therapeuticArea, "therapeutic area", 200),
    programReference: nullableText(input.programReference, "program reference", 200),
  };
}

export type SourceRecordInput = {
  platform: string; sourceNamespace: string; sourceIdentifier?: string | null;
  originalContent: string; originalFields?: Record<string, string>;
  sourceUrl?: string | null; publishedAt?: string | null; collectedAt?: string | null;
  accountIdentifier?: string | null;
};
export type BatchInput = {
  requestKey: string; provider: string; providerJobId?: string | null; providerActor?: string | null;
  collectedAt?: string | null; originalFileHash?: string | null;
  retentionPermitted: boolean; retentionBasis: string; retentionPolicyReference: string;
  records: SourceRecordInput[];
};
export function pseudonymizeAccount(identifier: string, scope: { principalId: string; workspaceId: string; platform: string }, env: FoundationEnvironment) {
  const key = env.ASKSOCIAL_EVIDENCE_ACCOUNT_HMAC_KEY;
  const version = env.ASKSOCIAL_EVIDENCE_ACCOUNT_KEY_VERSION;
  if (!key || Buffer.byteLength(key) < 32 || !version?.trim()) throw new EvidenceFoundationError("Evidence account pseudonymization is not configured.", 503);
  return {
    accountPseudonym: createHmac("sha256", key).update(JSON.stringify([scope.principalId, scope.workspaceId, scope.platform, identifier])).digest("hex"),
    accountKeyVersion: text(version, "account key version", 100),
  };
}
export function prepareBatch(value: unknown, scope: { principalId: string; workspaceId: string }, env: FoundationEnvironment) {
  const input = object(value);
  if (input.retentionPermitted !== true) throw new EvidenceFoundationError("Explicit source-retention permission is required.");
  const retentionBasis = text(input.retentionBasis, "retention basis", 2000);
  if (retentionBasis.length < 10) throw new EvidenceFoundationError("Explain the source-retention permission.");
  if (!Array.isArray(input.records) || input.records.length > 1000) throw new EvidenceFoundationError("Supply at most 1000 source records.");
  const originalFileHash = nullableText(input.originalFileHash, "original file hash", 64);
  if (originalFileHash && !/^[a-f0-9]{64}$/.test(originalFileHash)) throw new EvidenceFoundationError("Expected SHA-256 file hash.");
  const records = input.records.map((value) => {
    const row = object(value);
    const platform = text(row.platform, "platform", 100).toLowerCase();
    if (typeof row.originalContent !== "string" || row.originalContent.length > 100_000) throw new EvidenceFoundationError("Invalid original content.");
    const fields = row.originalFields === undefined ? {} : object(row.originalFields);
    if (Object.keys(fields).length > 100 || Object.entries(fields).some(([key, value]) => key.length > 200 || typeof value !== "string" || value.length > 100_000)) throw new EvidenceFoundationError("Invalid original source fields.");
    const sourceUrl = nullableText(row.sourceUrl, "source URL", 4000);
    if (sourceUrl) {
      try { if (!["https:", "http:"].includes(new URL(sourceUrl).protocol)) throw new Error(); }
      catch { throw new EvidenceFoundationError("Invalid source URL."); }
    }
    const accountIdentifier = nullableText(row.accountIdentifier, "account identifier", 1000);
    return {
      platform, sourceNamespace: text(row.sourceNamespace, "source namespace", 200),
      sourceIdentifier: nullableText(row.sourceIdentifier, "source identifier", 1000),
      originalContent: row.originalContent,
      normalizedContent: row.originalContent.normalize("NFC").replace(/\s+/g, " ").trim(),
      originalFields: { ...fields }, sourceUrl,
      publishedAt: timestamp(row.publishedAt, "publication timestamp"),
      collectedAt: timestamp(row.collectedAt, "collection timestamp"),
      ...(accountIdentifier ? pseudonymizeAccount(accountIdentifier, { ...scope, platform }, env) : { accountPseudonym: null, accountKeyVersion: null }),
    };
  });
  const prepared = {
    requestKey: text(input.requestKey, "request key", 200), provider: text(input.provider, "provider", 200),
    providerJobId: nullableText(input.providerJobId, "provider job identifier", 300),
    providerActor: nullableText(input.providerActor, "provider actor", 300),
    collectedAt: timestamp(input.collectedAt, "batch collection timestamp"), originalFileHash,
    retentionPermitted: true, retentionBasis,
    retentionPolicyReference: text(input.retentionPolicyReference, "retention policy reference", 500), records,
  };
  if (Buffer.byteLength(JSON.stringify(prepared)) > 4 * 1024 * 1024) throw new EvidenceFoundationError("Evidence batch exceeds 4 MB.", 413);
  return prepared;
}

export type EvidenceAuditEvent = {
  principal_id: string; workspace_id: string; actor_id: string; action: string; resource_id: string;
  metadata: unknown; sequence: number; recorded_at: string; previous_hash: string; event_hash: string; canonical_payload: string;
};
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  return JSON.stringify(value);
}
/** Verify a complete workspace chain, not an arbitrary page of its history. */
export function verifyEvidenceAudit(events: EvidenceAuditEvent[]) {
  let previous = "GENESIS";
  let sequence = 0;
  let scope: string | undefined;
  for (const event of events) {
    try {
      const payload = JSON.parse(event.canonical_payload);
      const nextScope = `${event.principal_id}:${event.workspace_id}`;
      if (scope && scope !== nextScope) return false;
      scope = nextScope;
      if (event.sequence !== ++sequence || event.previous_hash !== previous || createHash("sha256").update(event.canonical_payload).digest("hex") !== event.event_hash) return false;
      const expected = { principalId: event.principal_id, workspaceId: event.workspace_id, actorId: event.actor_id, action: event.action, resourceId: event.resource_id, metadata: event.metadata, sequence: event.sequence, previousHash: event.previous_hash };
      const { recordedAt, ...actual } = payload;
      if (canonical(actual) !== canonical(expected) || Date.parse(recordedAt) !== Date.parse(event.recorded_at)) return false;
      previous = event.event_hash;
    } catch { return false; }
  }
  return true;
}
