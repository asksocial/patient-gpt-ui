import { getCurrentEntitlements } from "../../entitlements/server";
import { getSupabaseServerClient } from "../../supabase/server";
import { getCurrentUserTherapeuticAreas } from "../../therapeuticAccess/server";
import { normalizeTherapeuticAreaId } from "../../analytics/coverage";
import { MODULE_ENTITLEMENTS } from "../../intelligence-platform";
import { createIntegrityClientService } from "./clientService";
// Receipts store the same canonical area keys as analytical bindings, while
// existing topic assignments store display names (for example GLP-1).
export async function hasEvidenceTopicAccess(userId: string, area: string, admin: boolean) {
  if (admin) return true;
  const requested = normalizeTherapeuticAreaId(area);
  if (!requested) return false;
  const assigned = await getCurrentUserTherapeuticAreas(userId);
  return assigned.some(value => normalizeTherapeuticAreaId(value) === requested);
}
export const integrityClient = createIntegrityClientService({ getIdentity: getCurrentEntitlements, getDatabase: getSupabaseServerClient, environment: () => process.env, topicAccess: hasEvidenceTopicAccess, moduleAccess: (identity, moduleKey) => identity.isAdmin || Boolean(identity.capabilities?.[moduleKey ? MODULE_ENTITLEMENTS[moduleKey] : "platform_core"]?.granted) });

import { projectSavedEvidence } from './savedProjection';
import { featureEnabled } from './model';
export function revalidateSavedEvidence<T>(value:T,workspaceId:unknown,therapeuticArea?:unknown){
 return projectSavedEvidence(value,{enabled:featureEnabled('reporting',process.env),workspaceId,therapeuticArea,resolve:(workspace,receipt)=>integrityClient.summary(workspace,receipt)});
}
