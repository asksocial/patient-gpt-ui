import { integrityClient as client } from "../../../../lib/evidence-integrity/automation/clientServer";
import { requireFeature } from "../../../../lib/evidence-integrity/automation/model";
import { EvidenceFoundationError } from "../../../../lib/evidence-integrity/model";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try { requireFeature("reporting", process.env); const query = new URL(request.url).searchParams; return Response.json({ ok: true, summary: await client.summary(query.get("workspaceId"), query.get("receiptId")) }, { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return Response.json({ ok: false, error: error instanceof EvidenceFoundationError ? error.message : "Evidence summary unavailable." }, { status: error instanceof EvidenceFoundationError ? error.status : 503, headers: { "Cache-Control": "no-store" } }); }
}
