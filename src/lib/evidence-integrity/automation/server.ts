import { clerkClient } from "@clerk/nextjs/server";
import { featureEnabled } from "./model";
import { getCurrentEntitlements } from "../../entitlements/server";
import { resolveAdminStatus } from "../../auth/isAdmin";
import { getSupabaseServerClient } from "../../supabase/server";
import { createIntegrityGovernanceService } from "./service";
import { runEvidenceAutomation, type Monitor } from "./pipeline";
import { importConfiguredFiles } from "./files";
import { alertsEnabled, captureOperationalAlerts, dispatchOperationalAlerts } from "../operations/alerts";

let consecutiveDatabaseFailures = 0;

// A provider-issued token and a platform role do not preserve revoked tenant access.
async function authorizedEvidenceAdministrator(userId: string, principalId: string) {
  if (!await resolveAdminStatus({ userId })) return false;
  if (principalId === userId) return true;
  const client = await clerkClient();
  for (let offset = 0; ; offset += 100) {
    const page = await client.users.getOrganizationMembershipList({ userId, limit: 100, offset });
    if (page.data.some(item => item.organization.id === principalId)) return true;
    if (!page.data.length || offset + page.data.length >= page.totalCount) return false;
  }
}

export const integrityDependencies = { getIdentity: getCurrentEntitlements, getDatabase: getSupabaseServerClient, environment: () => process.env };
export const integrityGovernance = createIntegrityGovernanceService(integrityDependencies);
export async function runConfiguredEvidenceAutomation() {
  if (!featureEnabled("screening", process.env)) return Promise.resolve({ enabled: false, processed: 0 });
  const database = getSupabaseServerClient();
  const global = async (name: string, args: Record<string, unknown>) => {
    const { data, error } = await database.rpc(name, args);
    if (error) { consecutiveDatabaseFailures += 1; throw new Error("Evidence automation storage unavailable."); } return data;
  };
  const scoped = (monitor: Monitor) => (name: string, args: Record<string, unknown>) => global(name, { ...args, p_principal: monitor.principal_id, p_workspace: monitor.workspace_id, p_actor: monitor.created_by });
  const result = await runEvidenceAutomation({ environment: () => process.env, global, scoped, authorizedAdministrator: authorizedEvidenceAdministrator, importSources: (monitor, call) => importConfiguredFiles(monitor, call, process.env), afterCycle: async (_monitor, cycle, call) => { await call("build_evidence_qualification", { p_cycle: cycle.id, p_limit: 300 }); } });
  if (!alertsEnabled(process.env)) return result;
  try {
    const observed = await captureOperationalAlerts(global, process.env, consecutiveDatabaseFailures);
    consecutiveDatabaseFailures = 0;
    const delivery = await dispatchOperationalAlerts(global, process.env);
    return { ...result, operations: { ...observed, ...delivery } };
  } catch {
    // During database outages an independent monitor must poll the protected
    // health endpoint. This sanitized fallback is not external delivery proof.
    console.error(JSON.stringify({ category: "evidence_operational_observation_unavailable", timestamp: new Date().toISOString(), severity: "critical", consecutiveDatabaseFailures }));
    return { ...result, operations: { enabled: true, healthy: false } };
  }
}
