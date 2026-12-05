import { timingSafeEqual } from "node:crypto";
import { featureEnabled } from "../../../../lib/evidence-integrity/automation/model";
import { runConfiguredEvidenceAutomation } from "../../../../lib/evidence-integrity/automation/server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request: Request) {
  if (!featureEnabled("screening", process.env)) return Response.json({ ok: false, enabled: false }, { status: 503 });
  const secret = process.env.CRON_SECRET;
  const value = request.headers.get("authorization") || "";
  const expected = secret ? `Bearer ${secret}` : "";
  if (!secret || Buffer.byteLength(value) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(value), Buffer.from(expected))) return Response.json({ ok: false }, { status: 401 });
  try { return Response.json({ ok: true, ...await runConfiguredEvidenceAutomation() }, { headers: { "Cache-Control": "no-store" } }); }
  catch { return Response.json({ ok: false, error: "Evidence automation unavailable; durable leases permit recovery." }, { status: 503 }); }
}
