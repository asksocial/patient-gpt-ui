import { authorizeIntegrity, type IntegrityDependencies } from "./access";
import { clientSummaryProjection, deploymentScope } from "./clientProjection";
import { uuid, EvidenceFoundationError } from "../model";
export function createIntegrityClientService(dependencies: IntegrityDependencies & { topicAccess: (userId: string, area: string, admin: boolean) => Promise<boolean>; moduleAccess: (identity: any, moduleKey: string) => boolean }) {
  return {
    async summary(workspace: unknown, receipt: unknown) {
      const context = await authorizeIntegrity(dependencies, workspace, "reporting", false, false);
      const data = await context.rpc("read_evidence_client_summary", { p_receipt: uuid(receipt), p_deployment_scope: deploymentScope(dependencies.environment()) });
      if (!await dependencies.topicAccess(context.identity.userId, data.scopeTherapeuticArea, context.identity.isAdmin) || !dependencies.moduleAccess(context.identity, data.scopeModule)) throw new EvidenceFoundationError("Analytical scope access required.", 403);
      return clientSummaryProjection(data);
    },
  };
}
