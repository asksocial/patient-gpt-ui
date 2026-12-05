import { corpusInput, object, text, uuid, EvidenceFoundationError } from "../model";
import { DEFAULT_POLICY } from "../assessment/policy";
import { authorizeIntegrity, type IntegrityDependencies } from "./access";
import { DEFAULT_SCREENING_POLICY, parseScreeningPolicy, featureEnabled } from "./model";
import { DEFAULT_QUALIFICATION_POLICY, parseQualificationPolicy } from "./qualification";
import { fileFingerprint } from "./files";
import { isGeneratableModuleId } from "../../module-intelligence/buildModuleIntelligence";
import { normalizeTherapeuticAreaId } from "../../analytics/coverage";
export function createIntegrityGovernanceService(dependencies: IntegrityDependencies) {
  return {
    async read(workspace: unknown, input: unknown = {}) {
      const access = await authorizeIntegrity(dependencies, workspace, "monitoring"), filters = object(input);
      const data = await access.rpc("read_evidence_monitoring", { p_corpus: filters.corpusId ? uuid(filters.corpusId) : null, p_filters: { platform: typeof filters.platform === "string" ? filters.platform.slice(0, 200) : "", flag: typeof filters.flag === "string" ? filters.flag.slice(0, 100) : "", since: filters.since || null, until: filters.until || null, batchId: filters.batchId ? uuid(filters.batchId) : null }, p_after: Number.isInteger(filters.after) ? filters.after : -1, p_limit: 30 });
      return { ...data, features: Object.fromEntries((["screening", "counting", "monitoring", "reporting", "robustness"] as const).map(key => [key, featureEnabled(key, dependencies.environment())])), defaults: { screening: DEFAULT_SCREENING_POLICY, qualification: DEFAULT_QUALIFICATION_POLICY } };
    },
    async mutate(workspace: unknown, value: unknown) {
      const access = await authorizeIntegrity(dependencies, workspace, "monitoring", true), input = object(value);
      switch (input.action) {
        case "create_corpus": return access.rpc("create_evidence_corpus", { p_input: corpusInput(input.corpus) });
        case "create_assessment_policy": return access.rpc("register_evidence_assessment_policy", { p_version: text(input.version, "version", 100), p_config: DEFAULT_POLICY, p_rationale: "Conservative deterministic evidence observations only. Thresholds are operational and unvalidated; missing data, translation and AI-assisted writing do not establish inauthenticity." });
        case "create_screening_policy": return access.rpc("register_evidence_screening_policy", { p_version: text(input.version, "version", 100), p_config: parseScreeningPolicy(input.config), p_rationale: text(input.rationale, "rationale", 6000) });
        case "create_qualification_policy": return access.rpc("register_evidence_qualification_policy", { p_version: text(input.version, "version", 100), p_config: parseQualificationPolicy(input.config), p_rationale: text(input.rationale, "rationale", 6000) });
        case "configure_monitor": {
          const config = object(input.config);
          const area = typeof config.fileArea === "string" && config.fileArea.trim() ? normalizeTherapeuticAreaId(config.fileArea) : null;
          const moduleKey = typeof config.fileModule === "string" ? config.fileModule.trim() : "";
          if (moduleKey && (!area || !isGeneratableModuleId(moduleKey))) throw new EvidenceFoundationError("Unsupported file module.");
          return access.rpc("configure_evidence_monitor", { p_corpus: uuid(input.corpusId), p_input: { expectedRevision: config.expectedRevision ?? 0, assessmentPolicyId: uuid(config.assessmentPolicyId), screeningPolicyId: uuid(config.screeningPolicyId), enabled: config.enabled, intervalSeconds: config.intervalSeconds ?? 60, fileArea: area, fileModule: moduleKey, fileFingerprint: area ? fileFingerprint(area, moduleKey) : null, retentionBasis: config.retentionBasis || null, retentionPolicyReference: config.retentionPolicyReference || null, reason: text(config.reason, "reason", 2000) } });
        }
        case "bind_analytics": {
          const config = object(input.config), area = normalizeTherapeuticAreaId(text(config.areaKey, "topic", 200));
          const moduleKey = typeof config.moduleKey === "string" ? config.moduleKey.trim() : "";
          if (moduleKey && !/^[a-z_]+$/.test(moduleKey)) throw new EvidenceFoundationError("Invalid module binding.");
          return access.rpc("bind_evidence_analytics", { p_monitor: uuid(input.monitorId), p_input: { expectedRevision: config.expectedRevision ?? 0, areaKey: area, moduleKey, qualificationPolicyId: uuid(config.qualificationPolicyId), datasetFingerprint: fileFingerprint(area, moduleKey), reason: text(config.reason, "reason", 2000) } });
        }
        default: throw new EvidenceFoundationError("Unsupported governance action.");
      }
    },
  };
}
