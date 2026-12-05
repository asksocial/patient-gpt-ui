import { runAssessmentWorker, type ClaimedJob } from "../processing/worker";
import type { AssessmentContext, AssessmentResult } from "../assessment/types";
import { featureEnabled } from "./model";
import { screenEvidence } from "./screen";
import type { FoundationEnvironment } from "../model";

export type Monitor = { id: string; principal_id: string; workspace_id: string; created_by: string; claim_token: string; corpus_id: string; file_area: string | null; file_module?: string | null; retention_basis: string | null; retention_policy_reference: string | null };
export type ScopedCall = (name: string, args: Record<string, unknown>) => Promise<any>;
export type PipelineDependencies = {
  environment: () => FoundationEnvironment;
  global: ScopedCall;
  scoped: (monitor: Monitor) => ScopedCall;
  authorizedAdministrator: (actorId: string, principalId: string) => Promise<boolean>;
  importSources?: (monitor: Monitor, call: ScopedCall) => Promise<void>;
  afterCycle?: (monitor: Monitor, cycle: any, call: ScopedCall) => Promise<void>;
};
export async function runEvidenceAutomation(dependencies: PipelineDependencies, maximumMonitors = 3) {
  if (!featureEnabled("screening", dependencies.environment())) return { enabled: false, processed: 0 };
  if (!Number.isInteger(maximumMonitors) || maximumMonitors < 1 || maximumMonitors > 5) throw new Error("Invalid pipeline bound.");
  const monitors = await dependencies.global("claim_evidence_monitors", { p_limit: maximumMonitors }) as Monitor[];
  const outcomes: Array<{ monitorId: string; status: string; baseSucceeded?: number; screened?: number; releaseError?: string }> = [];
  for (const monitor of monitors) {
    let code: string | null = null;
    try {
      if (!await dependencies.authorizedAdministrator(monitor.created_by, monitor.principal_id)) { code = "authorization_unavailable"; throw new Error("Governing administrator unavailable"); }
      const call = dependencies.scoped(monitor);
      if (dependencies.importSources) {
        try { await dependencies.importSources(monitor, call); } catch { code = "source_import_failed"; throw new Error("Source import failed"); }
      }
      const cycle = await call("prepare_evidence_cycle", { p_monitor: monitor.id, p_token: monitor.claim_token });
      if (!cycle) { outcomes.push({ monitorId: monitor.id, status: "awaiting_source" }); continue; }
      let current = cycle;
      let stats = { succeeded: 0 };
      let screened = 0;
      if (cycle.status === "processing") {
        const queued = await call("enqueue_evidence_assessments", { p_run: cycle.assessment_run_id, p_revision: null, p_after: cycle.enqueue_cursor, p_limit: 100 });
        stats = await runAssessmentWorker({
          claim: (limit, seconds) => call("claim_evidence_assessments", { p_run: cycle.assessment_run_id, p_limit: limit, p_lease_seconds: seconds }) as Promise<ClaimedJob[]>,
          load: job => call("load_evidence_assessment_job", { p_job: job.id, p_token: job.claim_token }) as Promise<AssessmentContext>,
          finish: (job, result: AssessmentResult, elapsedMs) => call("finish_evidence_assessment", { p_job: job.id, p_token: job.claim_token, p_result: result, p_processing_ms: elapsedMs }),
          fail: (job, error, elapsedMs, retry) => call("fail_evidence_assessment", { p_job: job.id, p_token: job.claim_token, p_code: error, p_processing_ms: elapsedMs, p_retry: retry }),
        }, { limit: 25, budgetMs: 10000 });
        const pending = await call("pending_evidence_screenings", { p_cycle: cycle.id, p_limit: 25 }) as string[];
        for (const assessmentId of pending) {
          try {
            const input = await call("load_evidence_screening", { p_cycle: cycle.id, p_assessment: assessmentId });
            const result = screenEvidence(input.context, input.assessment.result, input.screeningPolicy.config, new Date().toISOString());
            await call("save_evidence_screening", { p_monitor: monitor.id, p_token: monitor.claim_token, p_cycle: cycle.id, p_assessment: assessmentId, p_result: result }); screened++;
          } catch {
            await call("fail_evidence_screening", { p_monitor: monitor.id, p_token: monitor.claim_token, p_cycle: cycle.id, p_assessment: assessmentId, p_code: "screening_failed" });
          }
        }
        current = await call("checkpoint_evidence_cycle", { p_monitor: monitor.id, p_token: monitor.claim_token, p_cycle: cycle.id, p_cursor: queued.afterOrdinal });
      }
      if (dependencies.afterCycle) await dependencies.afterCycle(monitor, current, call);
      outcomes.push({ monitorId: monitor.id, status: current.status, baseSucceeded: stats.succeeded, screened });
    } catch { code = code || "processing_failed"; outcomes.push({ monitorId: monitor.id, status: code }); }
    finally {
      try { await dependencies.global("release_evidence_monitor", { p_monitor: monitor.id, p_token: monitor.claim_token, p_error: code }); }
      catch { const outcome = outcomes.findLast(item => item.monitorId === monitor.id); if (outcome) outcome.releaseError = "lease_release_failed"; } // Expiring leases recover independently; keep other monitors processing.
    }
  }
  return { enabled: true, processed: outcomes.length, outcomes };
}
