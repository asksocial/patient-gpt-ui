import { performance } from "node:perf_hooks";
import { assessEvidence } from "../assessment/engine";
import { METHODOLOGY_VERSION, type AssessmentContext, type AssessmentResult } from "../assessment/types";

export type ClaimedJob = { id: string; claim_token: string; source_revision_id: string; attempts: number };
export type AssessmentRepository = {
  claim(limit: number, leaseSeconds: number): Promise<ClaimedJob[]>;
  load(job: ClaimedJob): Promise<AssessmentContext>;
  finish(job: ClaimedJob, result: AssessmentResult, elapsedMs: number): Promise<unknown>;
  fail(job: ClaimedJob, code: string, elapsedMs: number, retry: boolean): Promise<unknown>;
};
export async function runAssessmentWorker(repository: AssessmentRepository, options: { limit?: number; budgetMs?: number; leaseSeconds?: number } = {}, engine = assessEvidence) {
  const limit = options.limit ?? 10, budgetMs = options.budgetMs ?? 15_000, leaseSeconds = options.leaseSeconds ?? 120;
  if (!Number.isInteger(limit) || limit < 1 || limit > 25 || !Number.isInteger(budgetMs) || budgetMs < 100 || budgetMs > 30_000 || !Number.isInteger(leaseSeconds) || leaseSeconds < 30 || leaseSeconds > 300) throw new Error("Invalid assessment worker bounds.");
  const started = performance.now();
  async function withinBudget<T>(operation: () => Promise<T>): Promise<T> {
    const remaining = budgetMs - (performance.now() - started);
    if (remaining <= 0) throw new Error("Assessment worker deadline exceeded; leases remain recoverable.");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([operation(), new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("Assessment worker deadline exceeded; leases remain recoverable.")), remaining); })]);
    } finally { if (timer) clearTimeout(timer); }
  }
  const jobs = await withinBudget(() => repository.claim(limit, leaseSeconds));
  let succeeded = 0, failed = 0, attempted = 0;
  for (const job of jobs) {
    if (performance.now() - started >= budgetMs) break;
    const attemptStarted = performance.now();
    attempted++;
    let context: AssessmentContext;
    try { context = await withinBudget(() => repository.load(job)); }
    catch { throw new Error("Assessment input unavailable; leased jobs remain recoverable."); }
    if (context.methodologyVersion !== METHODOLOGY_VERSION) {
      await withinBudget(() => repository.fail(job, "method_unsupported", Math.ceil(performance.now() - attemptStarted), false));
      failed++; continue;
    }
    let result: AssessmentResult;
    try { result = engine(context); }
    catch {
      await withinBudget(() => repository.fail(job, "assessment_failed", Math.ceil(performance.now() - attemptStarted), true));
      failed++; continue;
    }
    // A failed commit may have an ambiguous outcome. Do not turn that into an
    // unsafe new assessment. Retry the same token or let its lease recover.
    try { await withinBudget(() => repository.finish(job, result, Math.ceil(performance.now() - attemptStarted))); succeeded++; }
    catch { throw new Error("Assessment persistence unavailable; inspect the durable job before retrying."); }
  }
  const elapsedMs = Math.ceil(performance.now() - started);
  return { claimed: jobs.length, attempted, succeeded, failed, remainingLeased: jobs.length - attempted, elapsedMs, completedPerSecond: elapsedMs ? Math.round(succeeded * 100000 / elapsedMs) / 100 : null, observationOnly: true };
}
