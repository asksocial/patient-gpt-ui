import type { SupabaseClient } from "@supabase/supabase-js";
import { EvidenceFoundationError, uuid, type FoundationEnvironment } from "../model";
import { requireFeature, type STAGE3_FLAGS } from "./model";
export type IntegrityIdentity = { userId: string; organizationId?: string; isAdmin: boolean };
export type IntegrityDependencies = { getIdentity: () => Promise<IntegrityIdentity | null>; getDatabase: () => SupabaseClient; environment: () => FoundationEnvironment };
export async function authorizeIntegrity(dependencies: IntegrityDependencies, workspace: unknown, feature: keyof typeof STAGE3_FLAGS, write = false, adminOnly = true) {
  requireFeature(feature, dependencies.environment());
  const identity = await dependencies.getIdentity();
  if (!identity) throw new EvidenceFoundationError("Authentication required.", 401);
  if (adminOnly && !identity.isAdmin) throw new EvidenceFoundationError("Administrator access required.", 403);
  const workspaceId = uuid(workspace), principalId = identity.organizationId || identity.userId, db = dependencies.getDatabase();
  const { data: owner, error } = await db.from("intelligence_workspaces").select("id,created_by").eq("id", workspaceId).eq("principal_id", principalId).is("archived_at", null).maybeSingle();
  if (error || !owner) throw new EvidenceFoundationError("Workspace unavailable.", error ? 503 : 403);
  const { data: member, error: memberError } = await db.from("intelligence_workspace_members").select("role").eq("workspace_id", workspaceId).eq("principal_id", principalId).eq("user_id", identity.userId).maybeSingle();
  const role = member?.role || (owner.created_by === identity.userId ? "owner" : null);
  if (memberError || !role || write && !["owner", "editor"].includes(role)) throw new EvidenceFoundationError("Workspace access denied.", 403);
  const scope = { p_principal: principalId, p_workspace: workspaceId, p_actor: identity.userId };
  const rpc = async (name: string, args: Record<string, unknown> = {}) => {
    const { data, error: rpcError } = await db.rpc(name, { ...args, ...scope });
    if (rpcError) throw new EvidenceFoundationError("Evidence operation rejected; check scope, revision and configuration.", 409);
    return data;
  };
  return { identity, workspaceId, principalId, db, rpc };
}
