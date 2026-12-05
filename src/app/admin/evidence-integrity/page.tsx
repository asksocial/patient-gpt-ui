import { notFound } from "next/navigation";
import { featureEnabled } from "../../../lib/evidence-integrity/automation/model";
import EvidenceIntegrityDashboard from "../../../components/EvidenceIntegrityDashboard";
export default function EvidenceIntegrityPage() {
  if (!featureEnabled("monitoring", process.env)) notFound();
  return <EvidenceIntegrityDashboard />;
}
