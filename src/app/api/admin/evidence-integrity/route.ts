import { integrityGovernance } from "../../../../lib/evidence-integrity/automation/server";
import { requireFeature } from "../../../../lib/evidence-integrity/automation/model";
import { EvidenceFoundationError, object } from "../../../../lib/evidence-integrity/model";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const failure = (error: unknown) => reply({ ok: false, error: error instanceof EvidenceFoundationError ? error.message : "Evidence governance unavailable." }, error instanceof EvidenceFoundationError ? error.status : 503);
export async function GET(request: Request) {
  try {
    requireFeature("monitoring", process.env);
    const p = new URL(request.url).searchParams;
    const data = await integrityGovernance.read(p.get("workspaceId"), { corpusId: p.get("corpusId"), platform: p.get("platform"), flag: p.get("flag"), since: p.get("since"), until: p.get("until"), batchId: p.get("batchId"), after: p.has("after") ? Number(p.get("after")) : -1 });
    return reply({ ok: true, data });
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    requireFeature("monitoring", process.env);
    if (!request.headers.get("content-type")?.startsWith("application/json")) throw new EvidenceFoundationError("JSON required.", 415);
    const reader = request.body?.getReader(); if (!reader) throw new EvidenceFoundationError("Body required.");
    const chunks: Uint8Array[] = []; let size = 0;
    try { while (true) { const next = await reader.read(); if (next.done) break; size += next.value.byteLength; if (size > 65536) { await reader.cancel(); throw new EvidenceFoundationError("Control request exceeds 64 KB.", 413); } chunks.push(next.value); } } finally { reader.releaseLock(); }
    let input: Record<string, unknown>;
    try { input = object(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch { throw new EvidenceFoundationError("Invalid JSON."); }
    return reply({ ok: true, data: await integrityGovernance.mutate(input.workspaceId, input) });
  } catch (error) { return failure(error); }
}
