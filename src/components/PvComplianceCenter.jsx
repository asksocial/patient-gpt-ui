"use client";
import { Field as FormField } from "./ui/Surface";


import { SurfaceCard } from "./ui/Surface";
import { ModalSurface, Field, ContentSkeleton, ErrorState } from "./ui/Surface";
import { seriousnessReviewOptions } from "../lib/pv/seriousnessReview";

import ActionButton, { ActionForm } from "./ui/ActionButton";

import { downloadFile } from "../lib/client/downloadFile";
import DownloadLink from "./ui/DownloadLink";

import { activityFetch as fetch } from "../lib/client/requestActivity";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { patientCriterionStatus, reporterCriterionStatus } from "../lib/pv/identifiability";
import { resolvePvReviewCompletionNavigation } from "../lib/pv/reviewNavigation";
import { handleTabKeys, titleCaseLabel } from "./ui/presentation";
import { screeningDraftFingerprint } from "../lib/pv/icsr/screeningDraft";
import { validateObservationForward } from "../lib/pv/screeningWorkflow";
import Tooltip from "./ui/Tooltip";
import PvReviewHowTo from "./PvReviewHowTo";
import PvStructuredClinicalFields from "./PvStructuredClinicalFields";
import PvReviewedEmailQueue from "./PvReviewedEmailQueue";
import CorpusSourceRegistry from "./CorpusSourceRegistry";
import Glp1PvReference from "./Glp1PvReference";

const TABS = [
  ["overview", "Compliance Overview"],
  ["queue", "Review Queue"],
  ["health", "Health Experience Detection"],
  ["handoff", "Reviewed Cases & Email"],
  ["transfers", "Transfers"],
  ["reconciliation", "Reconciliation"],
  ["sources", "Source registry"],
  ["configuration", "PV configuration"],
];

const CLASSIFICATIONS = [
  "adverse_event", "product_quality_complaint", "pregnancy", "medication_error",
  "lack_of_efficacy", "overdose", "misuse_abuse", "other",
];
const HEALTH_EXPERIENCE_CLASSIFICATIONS = CLASSIFICATIONS.filter((classification) => classification !== "adverse_event");

const PATIENT_CHARACTERISTIC_TYPES = [
  "age_or_age_category", "gestational_age", "sex_or_gender", "initials",
  "date_of_birth", "name", "patient_identifier", "regional_or_local_identifier",
];

const AE_ONTOLOGY_OPTIONS = {
  seriousness: ["unclear", "serious", "non_serious"],
  outcome: ["unknown", "recovered", "ongoing", "hospitalization", "permanent_injury", "fatal"],
  timeToOnset: ["unknown", "immediate", "hours", "days", "weeks", "months"],
  severity: ["unclear", "mild", "moderate", "severe"],
  unexpectedness: ["unclear", "expected_label_event", "emerging_signal"],
  causalityLanguage: ["", "after", "following", "possibly due to", "think it was from", "caused by", "related to", "worsened after", "no relationship reported"],
};

const PV_LIFECYCLE_TOOLTIPS = {
  new: "Potential PV content detected by AskSocial and waiting for a qualified reviewer to begin assessment.",
  in_review: "A qualified reviewer has started assessing the evidence, classifications, and adverse-event ontology.",
  not_relevant: "The reviewer determined that the content is not reportable and does not require PV escalation. The record and rationale remain retained.",
  ready_for_transfer: "The reviewer confirmed that the record should be prepared for governed sponsor handoff.",
  transferred: "A versioned handoff package has been sent to the sponsor and is awaiting acknowledgment.",
  acknowledged: "The sponsor confirmed receipt and the acknowledgment reference is retained with the transfer.",
  reconciled: "The record has been accounted for in reconciliation with no unresolved workflow discrepancy.",
};

const PV_REVIEW_WINDOW_MS = 15 * 24 * 60 * 60 * 1000;
const PV_SCORE_TOOLTIP = "AskSocial’s 0–100 screening score combines product-reference and health-experience signals to prioritize qualified human review. It is not an adverse-event determination or a measure of clinical seriousness.";
const PV_QUEUE_HEADERS = [
  { key: "status", label: "Status", tooltip: "The record’s current governed PV lifecycle state, such as New or In Review." },
  { key: "product", label: "Product", tooltip: "The product or procedure proposed by automated screening. A qualified reviewer must confirm it during structured review." },
  { key: "event", label: "Potential event", tooltip: "The health experience or special situation proposed by automated screening. It is not a confirmed AE/ADR determination." },
  { key: "mention", label: "Full mention", tooltip: "The source verbatim retained for review. Select it to inspect the complete mention, provenance, and preliminary identifiability assessment." },
  { key: "source", label: "Source", tooltip: "The governed evidence origin. CSV-ingested social data is labeled Social." },
  { key: "publication", label: "Publication timestamp", tooltip: "When the author originally posted the mention online. This preserves source chronology and does not govern day zero for this external-platform workflow." },
  { key: "collection", label: "Collection timestamp", tooltip: "When the listening system accessed or ingested the mention, establishing when the ODCS acquired the content." },
  { key: "review", label: "Review timestamp", tooltip: "When an authorized reviewer first clicked Continue to structured review. It documents the start of human assessment but does not itself start Day Zero." },
  { key: "escalation", label: "Escalation timestamp", tooltip: "When the information was escalated into the designated PV workflow, documenting the vendor-to-PV handoff." },
  { key: "day-zero", label: "Day-zero clock", tooltip: "The 15-day reporting clock begins only when a qualified reviewer confirms all four minimum ICSR criteria. Opening structured review does not start this clock." },
  { key: "score", label: "Score", tooltip: PV_SCORE_TOOLTIP },
  { key: "reviewer", label: "Reviewer", tooltip: "The authorized reviewer who began structured review or the assignee responsible for the record. Unassigned means no reviewer is currently retained." },
];

const PV_REVIEW_FIELD_TOOLTIPS = {
  "Does the content mention or reasonably imply a sponsor product?": "Confirm whether the verbatim names or reasonably implies the implicated product or procedure. This is one of the four minimum ICSR criteria.",
  "Does it describe a health experience or potential special situation?": "Confirm whether the verbatim contains an AE/ADR, health experience, or another reportable special situation. This is one of the four minimum ICSR criteria.",
  "Product / procedure": "The reviewer-confirmed product or procedure associated with the reported experience.",
  "Adverse event": "The reviewer-confirmed adverse event, reaction, health experience, or special situation described by the source.",
  Seriousness: "Whether the event meets a regulatory seriousness criterion. Seriousness is distinct from clinical severity.",
  Outcome: "The latest reported patient outcome, such as recovered, ongoing, hospitalization, permanent injury, or fatal.",
  "Time to onset": "The reported interval between product exposure or procedure and onset of the event.",
  "Onset detail": "Verbatim or normalized detail supporting the selected time-to-onset category.",
  Severity: "The reported clinical intensity of the event: mild, moderate, or severe. This does not determine regulatory seriousness.",
  Unexpectedness: "Whether the event is consistent with the applicable reference safety information or may represent an emerging signal.",
  "Causality language": "The exact or closest available causal wording used by the source. Select N/A when the field does not apply.",
  "Patient association (required)": "Confirm whether the AE/ADR is associated with one specific patient. Aggregate or unclear references do not satisfy the minimum ICSR patient criterion.",
  "Identifiable patient criterion": "Derived from the specific-patient association, a controlled ICH qualifying characteristic, and its supporting evidence.",
  "ICH qualifying patient characteristic (select at least one)": "Select at least one ICH-recognized characteristic explicitly supported by the source: age or age category, gestational age, sex, initials, date of birth, name, patient identifier, or a permitted regional identifier.",
  "Patient supporting evidence (required)": "Quote or precisely document the retained source evidence that links the selected qualifying characteristic to the one specific patient.",
  "Reviewer patient-evidence confirmation": "Required attestation that the reviewer checked the specific-patient association, selected ICH characteristic, and supporting evidence against the retained source before escalation.",
  "Reporter knowledge of the event (required)": "Confirm that the reporter experienced the event or has first-hand knowledge about the specific patient. Second-hand or unclear reports do not satisfy the minimum reporter criterion.",
  "Reporter existence verification (required)": "Confirm whether a real reporter exists, including an anonymous-but-known reporter. A digital handle alone is insufficient.",
  "Identifiable reporter criterion": "Derived from verified reporter existence, self-experience or first-hand knowledge, and documented supporting evidence.",
  "Reporter qualifying characteristic or anonymous status": "Document the reporter’s qualifying characteristic, such as name, initials, address, qualification, organization, email, or phone number. For an anonymous-but-known reporter, document that status instead.",
  "Reporter verification evidence (required)": "Document evidence confirming that a real reporter exists and has first-hand knowledge. A digital handle alone is insufficient.",
  "Duplicate assessment": "The result of checking whether the mention duplicates or relates to an existing case.",
  "Duplicate / linked-case reference": "The identifier of any potential duplicate or linked case.",
  "Seriousness criteria (select every criterion supported by the source)": "Select every regulatory seriousness criterion explicitly supported by the source evidence.",
  "Targeted follow-up questions": "Specific questions needed to resolve missing or unclear case information where follow-up is permissible and feasible.",
  Classification: "Select every safety classification supported by the source. At least one is required for sponsor escalation.",
  "Reviewer rationale": "Document the evidence and reasoning supporting the reportability or non-reportability decision.",
  "Health Experience classification": "Select every non-AE safety category supported by the source. At least one category is required to reclassify the mention into Health Experience Detection.",
};

function formatDate(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function label(value) {
  if (value === "not_relevant") return "Not Reportable";
  if (value === "close_not_relevant") return "Close Not Reportable";
  return String(value || "").replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase());
}

function causalityTypeForLanguage(value) {
  if (["possibly due to", "think it was from"].includes(value)) return "possible_attribution";
  if (["caused by", "related to"].includes(value)) return "reported_attribution";
  if (value === "no relationship reported") return "denied";
  return "temporal_association";
}

function evidenceOriginLabel(record) {
  return record.import_batch_id ? "Social" : label(record.data_origin || "unknown");
}

function sourceLabel(record) {
  const sourceType = String(record.source_type || "").toLowerCase();
  return record.import_batch_id || sourceType === "csv" || sourceType.endsWith("_csv")
    ? "Social"
    : label(record.source_type || "unknown");
}

function detectionSegmentLabel(record) {
  return record.detection_segment === "health_experience" ? "Health Experience" : "AE/ADR";
}

function healthExperienceTags(record) {
  return record.health_experience_tags?.length ? record.health_experience_tags : ["other_observation"];
}

function reviewCountdown(record, nowMs) {
  if (typeof nowMs !== "number") return { label: "Calculating…", tone: "neutral" };
  const dayZeroTimestamp = new Date(record.reportability_identified_at || "").getTime();
  if (Number.isNaN(dayZeroTimestamp)) return { label: "Not started", tone: "neutral" };
  if (["not_relevant", "ready_for_transfer", "transferred", "acknowledged", "reconciled"].includes(record.status)) {
    return { label: "Triaged", tone: "complete" };
  }
  const millisecondsRemaining = dayZeroTimestamp + PV_REVIEW_WINDOW_MS - nowMs;
  const totalMinutes = Math.max(0, Math.ceil(Math.abs(millisecondsRemaining) / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (millisecondsRemaining <= 0) return { label: `Overdue · ${hours}h ${minutes}m`, tone: "breached" };
  return {
    label: `${hours}h ${minutes}m left`,
    tone: millisecondsRemaining <= 24 * 60 * 60 * 1000 ? "approaching" : "healthy",
  };
}

function ToneBadge({ children, tone = "neutral" }) {
  const tones = {
    neutral: "border-white/10 bg-white/5 text-white/55",
    healthy: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
    approaching: "border-amber-400/20 bg-amber-400/10 text-amber-300",
    breached: "border-rose-400/20 bg-rose-400/10 text-rose-300",
    complete: "border-cyan-400/20 bg-cyan-400/10 text-cyan-300",
  };
  return <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-medium ${tones[tone] || tones.neutral}`}>{children}</span>;
}

function FieldLabel({ labelText, tooltip }) {
  const content = tooltip || PV_REVIEW_FIELD_TOOLTIPS[labelText];
  return <span className="inline-flex items-center gap-1.5">{labelText}{content ? <Tooltip content={content} delay={200} side="bottom" align="start"><ActionButton type="button" aria-label={`About ${labelText}: ${content}`} className="inline-flex h-4 w-4 shrink-0 cursor-help items-center justify-center rounded-full border border-white/20 text-[10px] text-white/50 transition-colors hover:text-white focus:outline-none focus-visible:text-white focus-visible:ring-2 focus-visible:ring-cyan-400/60">?</ActionButton></Tooltip> : null}</span>;
}

function Card({ title, subtitle, children, actions, className = "" }) {
  return (
    <SurfaceCard className={`as-card rounded-2xl border border-white/10 bg-white/[0.03] p-5 ${className}`}>
      <div className="flex items-start justify-between gap-4">
        <div><h2 className="text-sm font-semibold text-white">{title}</h2>{subtitle ? <p className="mt-1 text-sm leading-6 text-white/40">{subtitle}</p> : null}</div>
        {actions}
      </div>
      <div className="mt-5">{children}</div>
    </SurfaceCard>
  );
}

function Metric({ label: metricLabel, value, detail, tooltip, tone = "neutral", actionLabel, onAction }) {
  const border = tone === "warning" ? "border-amber-400/20 bg-amber-400/[0.05]" : tone === "danger" ? "border-rose-400/20 bg-rose-400/[0.05]" : "border-white/10 bg-black/30";
  const category = metricLabel.includes("Detection")
    ? "Detection"
    : metricLabel.includes("SLA")
      ? "Timing"
      : metricLabel.includes("Reconciliation")
        ? "Reconciliation"
        : ["Transferred", "Unacknowledged", "Nil returns"].includes(metricLabel)
          ? "Transfer"
          : "Review";
  return <div className={`pv-intelligence-metric rounded-2xl border p-4 ${border}`}><span className={`pv-metric-category pv-metric-category-${category.toLowerCase()}`}>{category}</span><div className="mt-3 text-xs text-white/40">{tooltip ? <Tooltip content={tooltip} delay={200} side="bottom" align="start"><ActionButton type="button" aria-label={`${metricLabel}: ${tooltip}`} className="inline-flex cursor-help items-center gap-1.5 text-left transition-colors hover:text-white/65 focus:outline-none focus-visible:text-white focus-visible:ring-2 focus-visible:ring-cyan-400/60"><span>{metricLabel}</span><span aria-hidden="true" className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-white/20 text-[10px] text-white/50">?</span></ActionButton></Tooltip> : metricLabel}</div><p className="mt-2 text-2xl font-semibold text-white">{value}</p>{detail ? <p className="mt-1 text-xs text-white/30">{detail}</p> : null}{onAction ? <ActionButton type="button" onClick={onAction} className="mt-3 cursor-pointer text-xs font-semibold text-cyan-300 transition-colors hover:text-cyan-200">{actionLabel || "View records"} →</ActionButton> : null}</div>;
}

function IdentifiabilitySummary({ assessment }) {
  if (!assessment) return null;
  function assessmentTone(dimension, result) {
    if (dimension === "Patient") return result.criterionStatus === "yes" ? "healthy" : "approaching";
    return result.status === "verified" || result.status === "anonymous_verified" ? "healthy" : "approaching";
  }
  return <section className="as-card mt-5 rounded-2xl border border-cyan-400/15 bg-cyan-400/[0.04] p-4" aria-label="ICH E2D(R1) patient and reporter identifiability">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-xs font-semibold text-cyan-200/75">Patient and reporter identification</h3><p className="mt-1 text-xs leading-5 text-white/35">Preliminary assessment against ICH E2D(R1) Section 6.1. A qualifying patient characteristic must be associated with one specific patient; aggregate statements and digital handles alone are insufficient. Reporter existence is assessed separately.</p></div><ToneBadge>{assessment.standard}</ToneBadge></div>
    <div className="mt-4 grid gap-3 md:grid-cols-2">{[["Patient", assessment.patient], ["Reporter", assessment.reporter]].map(([dimension, result]) => <div key={dimension} className="as-inset rounded-xl border border-white/10 bg-black/30 p-4"><div className="flex items-center justify-between gap-3"><p className="text-xs font-medium text-white/65">{dimension}</p><ToneBadge tone={assessmentTone(dimension, result)}>{result.label}</ToneBadge></div>{dimension === "Patient" && result.associationLabel ? <p className="mt-2 text-[11px] font-medium text-cyan-100/55">Patient association: {result.associationLabel} · Criterion {label(result.criterionStatus)}</p> : null}{dimension === "Reporter" && result.relationshipLabel ? <p className="mt-2 text-[11px] font-medium text-cyan-100/55">Source relationship: {result.relationshipLabel}</p> : null}{result.evidence?.length ? <ul className="mt-3 space-y-1.5 text-xs leading-5 text-white/50">{result.evidence.map((item) => <li key={item}>• {item}</li>)}</ul> : <p className="mt-3 text-xs text-white/35">No qualifying characteristic was detected.</p>}{result.limitations?.map((item) => <p key={item} className="mt-2 text-xs leading-5 text-amber-200/60">Follow-up: {item}</p>)}</div>)}</div>
  </section>;
}

function Empty({ children }) {
  return <div className="as-inset rounded-xl border border-dashed border-white/10 bg-black/20 px-5 py-8 text-center text-sm text-white/35">{children}</div>;
}

export default function PvComplianceCenter({ initialTab = "overview", initialMessage = "", therapeuticArea = "", workspaceId = "", workspaces = [], onRefreshWorkspaces, onNavigate, onInitialMessageConsumed }) {
  const [tab, setTab] = useState(initialTab);
  const [overview, setOverview] = useState(null);
  const [records, setRecords] = useState([]);
  const [sources, setSources] = useState([]);
  const [corpusRegistry, setCorpusRegistry] = useState(null);
  const [screenings, setScreenings] = useState([]);
  const [reviewLists, setReviewLists] = useState([]);
  const [sponsorCases, setSponsorCases] = useState([]);
  const [qaNotRelevantCases, setQaNotRelevantCases] = useState([]);
  const [sponsorEmailDeliveryConfigured, setSponsorEmailDeliveryConfigured] = useState(false);
  const [transfers, setTransfers] = useState([]);
  const [reconciliations, setReconciliations] = useState([]);
  const [libraries, setLibraries] = useState([]);
  const [concepts, setConcepts] = useState([]);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [lifecycleStatus, setLifecycleStatus] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState(initialMessage);
  const [error, setError] = useState("");
  const automaticCorpusSync = useRef("");

  useEffect(() => { setTab(initialTab); }, [initialTab]);
  useEffect(() => {
    if (!initialMessage) return;
    setMessage(initialMessage);
    onInitialMessageConsumed?.();
  }, [initialMessage, onInitialMessageConsumed]);

  function navigateTab(nextTab) {
    setTab(nextTab);
    onNavigate?.(`pv_${nextTab}`);
  }

  function openLifecycle(status) {
    setLifecycleStatus(status);
    setSelectedRecord(null);
    setTab("lifecycle");
    window.setTimeout(() => document.getElementById("pv-lifecycle-ledger")?.focus({ preventScroll: false }), 0);
  }

  const [initialLoading, setInitialLoading] = useState(true);
  const loadAll = useCallback(async () => {
    setError("");
    try {
      const endpoints = ["overview", "records", "sources", "screenings", "transfers", "reconciliation", "library", "review-lists", "sponsor-reports"];
      const scopedEndpoints = new Set(["overview", "records", "sources", "review-lists", "sponsor-reports"]);
      const scope = therapeuticArea ? `?therapeuticArea=${encodeURIComponent(therapeuticArea)}` : "";
      const responses = await Promise.all(endpoints.map((endpoint) => fetch(`/api/pv/${endpoint}${scopedEndpoints.has(endpoint) ? scope : ""}`, { cache: "no-store" })));
      const payloads = await Promise.all(responses.map((response) => response.json()));
      const failed = payloads.find((payload) => !payload.ok);
      if (failed) throw new Error(failed.error || "PV Compliance could not be loaded.");
      setOverview(payloads[0].overview);
      setRecords(payloads[1].records || []);
      setSources(payloads[2].sources || []);
      setCorpusRegistry(payloads[2].corpusRegistry || null);
      setScreenings(payloads[3].runs || []);
      setTransfers(payloads[4].transfers || []);
      setReconciliations(payloads[5].runs || []);
      setLibraries(payloads[6].libraries || []);
      setConcepts(payloads[6].concepts || []);
      setReviewLists(payloads[7].lists || []);
      setSponsorCases(payloads[8].cases || []);
      setQaNotRelevantCases(payloads[8].qaCases || []);
      setSponsorEmailDeliveryConfigured(Boolean(payloads[8].emailDelivery?.configured));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "PV Compliance could not be loaded.");
    } finally { setInitialLoading(false); }
  }, [therapeuticArea]);

  useEffect(() => { const timer = window.setTimeout(loadAll, 0); return () => window.clearTimeout(timer); }, [loadAll]);

  useEffect(() => {
    const detectedRecords = Number(overview?.metrics?.aeAdrDetections || 0)
      + Number(overview?.metrics?.healthExperienceDetections || 0);
    if (therapeuticArea !== "Botulinum toxin" || !overview || detectedRecords > 0) return;
    if (automaticCorpusSync.current === therapeuticArea) return;
    automaticCorpusSync.current = therapeuticArea;
    let cancelled = false;

    async function initializeBotulinumPvCorpus() {
      setBusy("corpus-auto-sync");
      setMessage("Preparing governed Botulinum toxin safety records for this environment…");
      try {
        const response = await fetch("/api/pv/corpora/botulinum-toxin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        const data = await response.json();
        if (!response.ok || !data.ok) throw new Error(data.error || "The governed Botulinum toxin safety records could not be initialized.");
        if (cancelled) return;
        setMessage("Botulinum toxin safety records synchronized. Compliance counts have been refreshed.");
        await loadAll();
      } catch (syncError) {
        if (cancelled) return;
        automaticCorpusSync.current = "";
        setError(syncError instanceof Error ? syncError.message : "The governed Botulinum toxin safety records could not be initialized.");
      } finally {
        if (!cancelled) setBusy("");
      }
    }

    void initializeBotulinumPvCorpus();
    return () => { cancelled = true; };
  }, [loadAll, overview, therapeuticArea]);

  async function openRecord(recordId) {
    setBusy(`record:${recordId}`);
    const response = await fetch(`/api/pv/records/${recordId}`, { cache: "no-store" });
    const data = await response.json();
    setBusy("");
    if (!response.ok || !data.ok) { setMessage(data.error || "Unable to open the PV record."); return null; }
    setSelectedRecord(data);
    return data;
  }

  async function continueStructuredReview() {
    const recordId = selectedRecord?.record?.id;
    if (!recordId) return;
    const started = await mutate(`/api/pv/records/${recordId}`, { method: "PATCH", payload: { action: "start_review" } }, `review-start:${recordId}`, "");
    if (!started) return;
    await openRecord(recordId);
    setTab("review");
    window.setTimeout(() => document.getElementById("pv-structured-review")?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }

  async function updateStructuredReview() {
    const recordId = selectedRecord?.record?.id;
    if (!recordId) return;
    const reopened = await mutate(`/api/pv/records/${recordId}`, { method: "PATCH", payload: { action: "reopen_review" } }, `review-reopen:${recordId}`, "The completed review is open for a governed update; the original decision remains in record history.");
    if (!reopened) return;
    await openRecord(recordId);
    setTab("review");
    window.setTimeout(() => document.getElementById("pv-structured-review")?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }

  async function mutate(path, body, busyKey, success, options = {}) {
    setBusy(busyKey); setMessage("");
    const response = await fetch(path, { method: body.method || "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body.payload) });
    const data = await response.json();
    setBusy("");
    if (!response.ok || !data.ok) {
      const failureMessage = data.error || "PV operation failed.";
      setMessage(failureMessage);
      options.onError?.(failureMessage);
      return null;
    }
    setMessage(success);
    if (data.record?.id) {
      setRecords((current) => current.map((record) => record.id === data.record.id ? { ...record, ...data.record } : record));
      setSelectedRecord((current) => current?.record?.id === data.record.id
        ? { ...current, record: { ...current.record, ...data.record } }
        : current);
    }
    if (options.completionNavigation) {
      setSelectedRecord(null);
      setTab(options.completionNavigation.tab);
      onNavigate?.(options.completionNavigation.destination, { notice: success });
      return data;
    }
    if (options.refresh !== false) await loadAll();
    return data;
  }

  if (initialLoading) return <ContentSkeleton label="Loading compliance workspace…" rows={5} />;
  const metricData = overview?.metrics || {};

  return (
    <div className="pv-compliance-v2 space-y-5">
      <section className="as-layout-section pv-compliance-hero">
        <div>
          <div className="max-w-3xl">
            <div className="flex items-center gap-2"><ToneBadge tone="complete">Human review required</ToneBadge><ToneBadge>Potential records, not AE determinations</ToneBadge></div>

            <p className="mt-2 text-sm leading-6 text-white/55">A governed workflow for source screening, potential safety-content detection, structured review, sponsor transfer, provenance, clocks, and reconciliation. Conversational intelligence remains available separately for analysis.</p>
          </div>
        </div>
      </section>

      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" onKeyDown={handleTabKeys} aria-label="PV Compliance sections">
        {TABS.map(([id, text]) => <ActionButton key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => navigateTab(id)} className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-medium transition ${tab === id ? "border-white bg-white text-black" : "border-white/10 bg-white/[0.03] text-white/50 hover:text-white"}`}>{titleCaseLabel(text)}</ActionButton>)}
        {tab === "lifecycle" ? <ActionButton type="button" role="tab" aria-selected="true" className="shrink-0 rounded-xl border border-white bg-white px-3 py-2 text-xs font-medium text-black">Lifecycle · {label(lifecycleStatus)}</ActionButton> : null}
        {tab === "review" ? <ActionButton type="button" role="tab" aria-selected="true" className="shrink-0 rounded-xl border border-white bg-white px-3 py-2 text-xs font-medium text-black">Structured review</ActionButton> : null}
      </div>

      {message ? <div role="status" aria-live="polite" className="as-inset rounded-xl border border-cyan-400/15 bg-cyan-400/[0.06] px-4 py-3 text-sm text-cyan-100/75">{message}</div> : null}
      {error ? <ErrorState message={error} onRetry={loadAll} /> : null}

      {therapeuticArea === "GLP-1" && (["overview", "configuration", "queue", "health"].includes(tab)) ? <Glp1PvReference key={tab} libraries={libraries} busy={busy} onMutate={mutate} onConfiguration={() => navigateTab("configuration")} /> : null}
      {tab === "overview" ? <Overview metrics={metricData} statusCounts={overview?.statusCounts || {}} onSelectLifecycle={openLifecycle} onNavigate={navigateTab} /> : null}
      {tab === "lifecycle" ? <LifecycleRecords status={lifecycleStatus} expectedCount={overview?.statusCounts?.[lifecycleStatus] || 0} therapeuticArea={therapeuticArea} selected={selectedRecord} busy={busy} onOpen={openRecord} onContinueReview={continueStructuredReview} onUpdateReview={updateStructuredReview} onBack={() => setTab("overview")} /> : null}
      {tab === "queue" ? <ReviewQueue therapeuticArea={therapeuticArea} workspaceId={workspaceId} workspaces={workspaces} onRefreshWorkspaces={onRefreshWorkspaces} records={records} reviewLists={reviewLists} selected={selectedRecord} busy={busy} onOpen={openRecord} onContinueReview={continueStructuredReview} onMutate={mutate} /> : null}
      {tab === "health" ? <HealthExperienceDetection records={records} selected={selectedRecord} busy={busy} onOpen={openRecord} onContinueReview={continueStructuredReview} onUpdateReview={updateStructuredReview} /> : null}
      {tab === "review" ? <StructuredReview selected={selectedRecord} busy={busy} onMutate={mutate} onRefreshRecord={openRecord} onReturnToQueue={() => navigateTab("queue")} /> : null}
      {tab === "handoff" ? <SponsorHandoff therapeuticArea={therapeuticArea} sponsorCases={sponsorCases} qaNotRelevantCases={qaNotRelevantCases} emailDeliveryConfigured={sponsorEmailDeliveryConfigured} busy={busy} onMutate={mutate} onOpenRecord={async (recordId) => { await openRecord(recordId); setTab("review"); }} /> : null}
      {tab === "transfers" ? <Transfers transfers={transfers} busy={busy} onMutate={mutate} /> : null}
      {tab === "reconciliation" ? <Reconciliation runs={reconciliations} busy={busy} onMutate={mutate} /> : null}
      {tab === "sources" ? <SourceRegistry corpusRegistry={corpusRegistry} sources={sources} screenings={screenings} busy={busy} onMutate={mutate} /> : null}
      {tab === "configuration" ? <Configuration therapeuticArea={therapeuticArea} libraries={libraries.filter((library) => !library.therapeutic_area || library.therapeutic_area === therapeuticArea)} concepts={concepts.filter((concept) => libraries.some((library) => library.id === concept.library_id && (!library.therapeutic_area || library.therapeutic_area === therapeuticArea)))} busy={busy} onMutate={mutate} /> : null}
    </div>
  );
}

function Overview({ metrics, statusCounts, onSelectLifecycle, onNavigate }) {
  return <div className="space-y-5">
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Metric label="AE/ADR Detection" value={metrics.aeAdrDetections ?? 0} detail="Potential AE/ADR records routed to review" tooltip="Product-linked content containing an adverse-experience signal. These records enter the governed Review Queue for qualified human assessment; detection is not an AE/ADR determination." actionLabel="Open Review Queue" onAction={() => onNavigate("queue")} />
      <Metric label="Health experience detection" value={metrics.healthExperienceDetections ?? 0} detail="Broader safety observations kept separate" tooltip="Product-linked health experiences and special situations—including medication errors, overdose, misuse or abuse, pregnancy exposure, lack of efficacy, product-quality complaints, and other observations—that do not also contain an AE/ADR signal." actionLabel="View Health Experiences" onAction={() => onNavigate("health")} />
      <Metric label="Human review completed" value={metrics.reviewedRecords ?? 0} detail="Escalated or closed records" tooltip="Unique records with a retained human-review decision, including records escalated for sponsor transfer and records closed as not reportable." />
      <Metric label="Screening compliance" value={`${metrics.screeningCompliance ?? 100}%`} detail="Records assigned or reviewed" tooltip="The percentage of all flagged records that have either been assigned for qualified human review or already received a retained human-review decision." />
      <Metric label="Unassigned records with active clocks" value={metrics.unassignedActiveClock ?? 0} detail="Not reviewed or assigned" tooltip="Potential adverse-event records whose day-zero review clock is still active and that have neither received a human-review decision nor been assigned through a governed review list." tone={metrics.unassignedActiveClock ? "warning" : "neutral"} />
      <Metric label="Potential records awaiting human review" value={metrics.awaitingReview ?? 0} detail="New or in review" tooltip="All unreviewed potential PV records currently in New or In Review status, whether unassigned or already assigned to a reviewer. These are candidates for qualified human assessment, not confirmed adverse events." tone={metrics.awaitingReview ? "warning" : "neutral"} />
      <Metric label="Approaching SLA" value={metrics.approachingSla ?? 0} detail="At risk or breached" tooltip="Open records whose current review, transfer, or acknowledgment clock has consumed at least 80% of its configured allowance, including breached clocks." tone={metrics.approachingSla ? "danger" : "neutral"} />
      <Metric label="Transferred" value={metrics.transferred ?? 0} detail="Sponsor handoff completed" tooltip="Unique records with a delivered sponsor handoff. The count remains intact after sponsor acknowledgment or reconciliation instead of disappearing as the lifecycle advances." />
      <Metric label="Unacknowledged" value={metrics.unacknowledged ?? 0} detail="Sponsor response pending" tooltip="Transferred PV records for which AskSocial has not yet recorded the sponsor's receipt acknowledgment." tone={metrics.unacknowledged ? "warning" : "neutral"} />
      <Metric label="Nil returns" value={metrics.nilReturns ?? 0} detail="Screened with zero potential records" tooltip="Completed screening runs that found no content requiring PV review. Nil returns document that the scheduled screening still occurred." />
      <Metric label="Reconciliation" value={`${metrics.reconciliationCompletion ?? 100}%`} detail="Objective: zero unexplained records" tooltip="The percentage of PV records accounted for through reconciliation. The operational objective is no unexplained difference between detected, reviewed, transferred, and acknowledged records." />
    </div>
    <Card title="PV Record Lifecycle" subtitle="Content never disappears when it is closed as not reportable.">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">{["new", "in_review", "not_relevant", "ready_for_transfer", "transferred", "acknowledged", "reconciled"].map((status, index) => <div key={status} className="as-inset pv-lifecycle-card relative rounded-xl border border-white/10 bg-black/30 transition-colors hover:border-cyan-300/25 hover:bg-cyan-300/[0.04] focus-within:border-cyan-300/30"><ActionButton type="button" onClick={() => onSelectLifecycle(status)} aria-label={`View ${statusCounts[status] || 0} ${label(status)} PV mentions`} className="block w-full cursor-pointer rounded-xl p-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60"><span className="pr-6 text-xs text-white/65">{label(status)}</span><p className="mt-2 text-xl font-semibold text-white">{statusCounts[status] || 0}</p>{index < 6 ? <p className="mt-1 text-[10px] text-cyan-200/35">View mentions →</p> : <p className="mt-1 text-[10px] text-cyan-200/35">View mentions</p>}</ActionButton><div className="absolute right-3 top-3"><Tooltip content={PV_LIFECYCLE_TOOLTIPS[status]} delay={200} side="bottom" align="start"><ActionButton type="button" aria-label={`About ${label(status)}: ${PV_LIFECYCLE_TOOLTIPS[status]}`} className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-white/20 text-[10px] text-white/50 transition-colors hover:text-white focus:outline-none focus-visible:text-white focus-visible:ring-2 focus-visible:ring-cyan-400/60">?</ActionButton></Tooltip></div></div>)}</div>
    </Card>
  </div>;
}

function PvMentionDialog({ selected, busy, onClose, onContinueReview, onUpdateReview }) {
  if (!selected) return null;
  const canContinue = ["new", "in_review"].includes(selected.record.status) && typeof onContinueReview === "function";
  const canUpdate = ["not_relevant", "health_experience"].includes(selected.record.status) && typeof onUpdateReview === "function";
  const isHealthExperience = selected.record.detection_segment === "health_experience";
  return <ModalSurface className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="Full PV mention" onRequestClose={onClose}>
    <div className="as-inset max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-white/15 bg-[var(--as-field)] p-6 shadow-2xl">
      <div className="flex items-start justify-between gap-4"><div><div className="flex flex-wrap items-center gap-2"><p className="text-xs text-cyan-300/70">Full mention</p><ToneBadge tone={isHealthExperience ? "healthy" : "approaching"}>{detectionSegmentLabel(selected.record)} Detection</ToneBadge>{selected.record.reviewer_detection_segment ? <ToneBadge tone="complete">Reviewer reclassified</ToneBadge> : null}</div><h2 className="mt-2 text-xl font-semibold text-white">{selected.record.product_name || "Potential PV record"} · {selected.record.potential_event || "Review required"}</h2>{isHealthExperience ? <div className="mt-3 flex flex-wrap gap-2">{healthExperienceTags(selected.record).map((tag) => <ToneBadge key={tag}>{label(tag)}</ToneBadge>)}</div> : null}</div><ActionButton type="button" onClick={onClose} className="cursor-pointer rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60">Close</ActionButton></div>
      <blockquote className="mt-5 whitespace-pre-wrap border-l-2 border-cyan-300/40 pl-4 text-sm leading-7 text-white/75">{selected.record.original_verbatim}</blockquote>
      <div className="mt-3">{String(selected.record.source_url || "").startsWith("http") ? <a href={selected.record.source_url} target="_blank" rel="noreferrer" className="cursor-pointer rounded-xl border border-cyan-300/25 bg-cyan-300/[0.06] px-4 py-2.5 text-sm font-semibold text-cyan-300">Open original source ↗</a> : null}</div>
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Metric label="Detection pathway" value={detectionSegmentLabel(selected.record)} tooltip="The effective PV screening segment. A governed reviewer reclassification overrides the displayed pathway without changing the original automated detection evidence." /><Metric label="Original post date" value={formatDate(selected.record.posted_at)} tooltip="When the author originally published the mention online." /><Metric label="Content available to AskSocial" value={formatDate(selected.record.identified_at)} tooltip="When the mention became available to authorized AskSocial reviewers." /><Metric label={isHealthExperience ? "Health experience confidence" : "Detection score"} value={`${isHealthExperience ? selected.record.health_experience_confidence : selected.record.detection_score}/100`} tooltip={isHealthExperience ? "AskSocial’s confidence that the source contains a safety-significant medical experience or special situation. It is not an AE/ADR determination." : PV_SCORE_TOOLTIP} /></div>
      <IdentifiabilitySummary assessment={selected.record.identifiability_assessment} />
      <div className="mt-5 flex flex-wrap gap-3">

        {canContinue ? <ActionButton type="button" onClick={() => { onClose(); onContinueReview(); }} disabled={busy === `review-start:${selected.record.id}`} className="cursor-pointer rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black disabled:cursor-not-allowed disabled:opacity-40">{busy === `review-start:${selected.record.id}` ? "Starting structured review…" : "Continue to mention review"}</ActionButton> : null}
        {canUpdate ? <ActionButton type="button" onClick={() => { onClose(); onUpdateReview(); }} disabled={busy === `review-reopen:${selected.record.id}`} className="cursor-pointer rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black disabled:cursor-not-allowed disabled:opacity-40">{busy === `review-reopen:${selected.record.id}` ? "Opening review…" : "Update reviewed mention"}</ActionButton> : null}
      </div>
    </div>
  </ModalSurface>;
}

function LifecycleRecords({ status, expectedCount, therapeuticArea, selected, busy, onOpen, onContinueReview, onUpdateReview, onBack }) {
  const pageSize = 20;
  const [page, setPage] = useState(1);
  const [records, setRecords] = useState([]);
  const [total, setTotal] = useState(expectedCount);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function loadLifecyclePage() {
      setLoading(true);
      setLoadError("");
      try {
        const params = new URLSearchParams({ status, page: String(page), pageSize: String(pageSize) });
        if (therapeuticArea) params.set("therapeuticArea", therapeuticArea);
        const response = await fetch(`/api/pv/records?${params.toString()}`, { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok || !data.ok) throw new Error(data.error || "Unable to load lifecycle records.");
        setRecords(data.records || []);
        setTotal(data.total || 0);
      } catch (error) {
        if (error?.name !== "AbortError") setLoadError(error instanceof Error ? error.message : "Unable to load lifecycle records.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    loadLifecyclePage();
    return () => controller.abort();
  }, [page, status, therapeuticArea]);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(page, pageCount);
  async function openMention(recordId) {
    const detail = await onOpen(recordId);
    if (detail) setPreviewOpen(true);
  }

  return <div id="pv-lifecycle-ledger" tabIndex={-1} className="space-y-5 outline-none">
    {previewOpen ? <PvMentionDialog selected={selected} busy={busy} onClose={() => setPreviewOpen(false)} onContinueReview={onContinueReview} onUpdateReview={onUpdateReview} /> : null}
    <Card title={`PV lifecycle · ${label(status)}`} subtitle={`${total} ${total === 1 ? "mention" : "mentions"} currently comprise this lifecycle count.`} actions={<ActionButton type="button" onClick={onBack} className="cursor-pointer rounded-xl border border-white/10 px-4 py-2.5 text-sm text-white/60 transition-colors hover:text-white">← Back to Compliance Overview</ActionButton>}>
      {loadError ? <div className="as-inset rounded-xl border border-rose-400/20 bg-rose-400/[0.07] px-4 py-3 text-sm text-rose-200">{loadError}</div> : loading ? <ContentSkeleton label={`Loading ${label(status)} mentions…`} /> : records.length ? <>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1320px] text-left text-xs">
            <thead className="border-b border-white/10 text-white/35"><tr><th className="px-3 py-3 font-medium">Detection pathway</th><th className="px-3 py-3 font-medium">Mention</th><th className="px-3 py-3 font-medium">Product</th><th className="px-3 py-3 font-medium">Potential event / observation</th><th className="px-3 py-3 font-medium">Source</th><th className="px-3 py-3 font-medium">Published</th><th className="px-3 py-3 font-medium">Review timestamp</th><th className="px-3 py-3 font-medium">Reviewer</th></tr></thead>
            <tbody>{records.map((record) => <tr key={record.id} className="border-b border-white/[0.06] text-white/60"><td className="px-3 py-3"><ToneBadge tone={record.detection_segment === "health_experience" ? "healthy" : "approaching"}>{detectionSegmentLabel(record)}</ToneBadge></td><td className="max-w-[420px] px-3 py-3"><ActionButton type="button" onClick={() => openMention(record.id)} disabled={busy === `record:${record.id}`} className="line-clamp-3 cursor-pointer text-left leading-5 text-cyan-100/65 transition-colors hover:text-cyan-200 disabled:opacity-40">{busy === `record:${record.id}` ? "Opening full mention…" : record.original_verbatim}</ActionButton></td><td className="px-3 py-3 text-white/80">{record.product_name || "Unresolved"}</td><td className="px-3 py-3">{record.potential_event || "Other observation"}</td><td className="px-3 py-3">{sourceLabel(record)}</td><td className="px-3 py-3">{formatDate(record.publication_timestamp)}</td><td className="px-3 py-3">{formatDate(record.review_timestamp)}</td><td className="px-3 py-3">{record.review_started_by || record.assigned_reviewer_id || "Unassigned"}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-white/40"><span>Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, total)} of {total} {label(status)} mentions</span><div className="flex items-center gap-2"><ActionButton type="button" onClick={() => setPage(Math.max(1, currentPage - 1))} disabled={currentPage <= 1} className="cursor-pointer rounded-lg border border-white/10 px-3 py-2 text-white/55 disabled:cursor-not-allowed disabled:opacity-30">← Previous</ActionButton><span>Page {currentPage} of {pageCount}</span><ActionButton type="button" onClick={() => setPage(Math.min(pageCount, currentPage + 1))} disabled={currentPage >= pageCount} className="cursor-pointer rounded-lg border border-white/10 px-3 py-2 text-white/55 disabled:cursor-not-allowed disabled:opacity-30">Next →</ActionButton></div></div>
      </> : <Empty>No mentions are currently in the {label(status)} lifecycle state.</Empty>}
    </Card>
  </div>;
}

function HealthExperienceDetection({ records, selected, busy, onOpen, onContinueReview, onUpdateReview }) {
  const pageSize = 20;
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const healthExperienceRecords = useMemo(
    () => records.filter((record) => record.detection_segment === "health_experience"),
    [records]
  );
  const filteredRecords = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return healthExperienceRecords;
    return healthExperienceRecords.filter((record) => [
      record.product_name,
      record.potential_event,
      record.original_verbatim,
      sourceLabel(record),
      ...healthExperienceTags(record).map(label),
    ].filter(Boolean).join(" ").toLowerCase().includes(normalizedQuery));
  }, [healthExperienceRecords, query]);
  const pageCount = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRecords = filteredRecords.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  async function openMention(recordId) {
    const detail = await onOpen(recordId);
    if (detail) setPreviewOpen(true);
  }

  return <div className="space-y-5">
    {previewOpen ? <PvMentionDialog selected={selected} busy={busy} onClose={() => setPreviewOpen(false)} onContinueReview={onContinueReview} onUpdateReview={onUpdateReview} /> : null}
    <Card title="Health Experience Detection" subtitle="Broader product-linked medical experiences and special situations are retained here separately from potential AE/ADR records in the Review Queue.">
      <div className="rounded-xl border border-cyan-300/15 bg-cyan-300/[0.05] p-4 text-xs leading-5 text-cyan-100/65">
        This segment includes medication errors, overdose, misuse or abuse, pregnancy exposure, lack of efficacy, product-quality complaints, and other safety-significant observations. Slang, misspellings, and variable patient language are normalized through the configured detection concepts. These records are safety signals for surveillance—not confirmed adverse reactions.
      </div>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="sr-only" htmlFor="health-experience-search">Search health experience detections</label>
        <Field label="Search health experiences by keyword or tag…"><input id="health-experience-search" type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search health experiences by keyword or tag…" className="w-full rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-cyan-300/40 sm:max-w-xl" /></Field>
        <p className="text-xs text-white/35">{filteredRecords.length.toLocaleString()} of {healthExperienceRecords.length.toLocaleString()} detected health experience{healthExperienceRecords.length === 1 ? "" : "s"}</p>
      </div>
      {pageRecords.length ? <>
        <div className="as-inset mt-4 overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full min-w-[1280px] text-left text-xs">
            <thead className="border-b border-white/10 bg-black/30 text-white/35"><tr><th className="px-3 py-3 font-medium">Health-experience tags</th><th className="px-3 py-3 font-medium">Product / procedure</th><th className="px-3 py-3 font-medium">Detected observation</th><th className="px-3 py-3 font-medium">Full mention</th><th className="px-3 py-3 font-medium">Confidence</th><th className="px-3 py-3 font-medium">Source</th><th className="px-3 py-3 font-medium">Published</th></tr></thead>
            <tbody>{pageRecords.map((record) => <tr key={record.id} className="border-b border-white/[0.06] align-top text-white/60"><td className="px-3 py-3"><div className="flex max-w-[260px] flex-wrap gap-1.5">{healthExperienceTags(record).map((tag) => <ToneBadge key={tag}>{label(tag)}</ToneBadge>)}</div></td><td className="px-3 py-3 text-white/80">{record.product_name || "Unresolved"}</td><td className="px-3 py-3">{record.potential_event || "Other observation"}</td><td className="max-w-[420px] px-3 py-3"><ActionButton type="button" onClick={() => openMention(record.id)} disabled={busy === `record:${record.id}`} className="line-clamp-3 cursor-pointer text-left leading-5 text-cyan-100/65 transition-colors hover:text-cyan-200 disabled:opacity-40">{busy === `record:${record.id}` ? "Opening full mention…" : record.original_verbatim}</ActionButton></td><td className="px-3 py-3">{record.health_experience_confidence}/100</td><td className="px-3 py-3">{sourceLabel(record)}</td><td className="px-3 py-3">{formatDate(record.publication_timestamp)}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-white/40"><span>Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredRecords.length)} of {filteredRecords.length} health experiences</span><div className="flex items-center gap-2"><ActionButton type="button" onClick={() => setPage(Math.max(1, currentPage - 1))} disabled={currentPage <= 1} className="cursor-pointer rounded-lg border border-white/10 px-3 py-2 text-white/55 disabled:cursor-not-allowed disabled:opacity-30">← Previous</ActionButton><span>Page {currentPage} of {pageCount}</span><ActionButton type="button" onClick={() => setPage(Math.min(pageCount, currentPage + 1))} disabled={currentPage >= pageCount} className="cursor-pointer rounded-lg border border-white/10 px-3 py-2 text-white/55 disabled:cursor-not-allowed disabled:opacity-30">Next →</ActionButton></div></div>
      </> : <div className="mt-4"><Empty>{query ? "No health experience detections match this search." : "No health-experience-only records were detected for this topic."}</Empty></div>}
    </Card>
  </div>;
}

function ReviewQueue({ therapeuticArea, workspaceId, workspaces, onRefreshWorkspaces, records, reviewLists, selected, busy, onOpen, onContinueReview, onMutate }) {
  const pageSize = 20;
  const pendingRecords = useMemo(() => records.filter((record) => record.detection_segment !== "health_experience" && ["new", "in_review"].includes(record.status)), [records]);
  const writableWorkspaces = useMemo(
    () => workspaces.filter((workspace) => !workspace.archivedAt && workspace.role !== "viewer"),
    [workspaces]
  );
  const initialWorkspaceId = writableWorkspaces.some((workspace) => workspace.id === workspaceId)
    ? workspaceId
    : writableWorkspaces[0]?.id || "";
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState({ key: "", direction: "" });
  const [selectedIds, setSelectedIds] = useState([]);
  const [saveOpen, setSaveOpen] = useState(false);
  const [listWorkspaceId, setListWorkspaceId] = useState(initialWorkspaceId);
  const [listAssignments, setListAssignments] = useState({});
  const [shareEmails, setShareEmails] = useState({});
  const [previewOpen, setPreviewOpen] = useState(false);
  const [nowMs, setNowMs] = useState(null);
  const sortedRecords = useMemo(() => {
    if (!sort.key) return pendingRecords;
    const direction = sort.direction === "desc" ? -1 : 1;
    const sortValue = (record) => {
      const values = {
        status: record.status,
        product: record.product_name,
        event: record.potential_event,
        mention: record.original_verbatim,
        source: sourceLabel(record),
        publication: record.publication_timestamp,
        collection: record.collection_timestamp,
        review: record.review_timestamp,
        escalation: record.escalation_timestamp,
        "day-zero": record.reportability_identified_at,
        score: record.detection_score,
        reviewer: record.review_started_by || record.assigned_reviewer_id,
      };
      return values[sort.key];
    };
    return [...pendingRecords].sort((left, right) => {
      const leftValue = sortValue(left);
      const rightValue = sortValue(right);
      const leftMissing = leftValue === null || leftValue === undefined || leftValue === "";
      const rightMissing = rightValue === null || rightValue === undefined || rightValue === "";
      if (leftMissing && rightMissing) return 0;
      if (leftMissing) return 1;
      if (rightMissing) return -1;
      if (sort.key === "score") return (Number(leftValue) - Number(rightValue)) * direction;
      if (["publication", "collection", "review", "escalation", "day-zero"].includes(sort.key)) {
        return (new Date(leftValue).getTime() - new Date(rightValue).getTime()) * direction;
      }
      return String(leftValue).localeCompare(String(rightValue), undefined, { numeric: true, sensitivity: "base" }) * direction;
    });
  }, [pendingRecords, sort]);
  const pageCount = Math.max(1, Math.ceil(sortedRecords.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const availableRecordIds = useMemo(() => new Set(pendingRecords.map((record) => record.id)), [pendingRecords]);
  const validSelectedIds = selectedIds.filter((id) => availableRecordIds.has(id));
  const pageRecords = sortedRecords.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const pageIds = pageRecords.map((record) => record.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => validSelectedIds.includes(id));

  useEffect(() => {
    const initialTimer = window.setTimeout(() => setNowMs(Date.now()), 0);
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(timer);
    };
  }, []);

  async function openMention(recordId) { const detail = await onOpen(recordId); if (detail) setPreviewOpen(true); }
  function sortByColumn(key) {
    setSort((current) => current.key === key
      ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
      : { key, direction: key === "score" ? "desc" : "asc" });
    setPage(1);
  }
  function toggleRecord(recordId) { setSelectedIds((current) => current.includes(recordId) ? current.filter((id) => id !== recordId) : [...current, recordId]); }
  function togglePage() {
    setSelectedIds((current) => allPageSelected
      ? current.filter((id) => !pageIds.includes(id))
      : [...new Set([...current, ...pageIds])]);
  }
  async function openSaveDialog() {
    if (!validSelectedIds.length) return;
    const refreshedWorkspaces = typeof onRefreshWorkspaces === "function" ? await onRefreshWorkspaces() : null;
    const currentWorkspaces = refreshedWorkspaces || workspaces;
    const currentWritableWorkspaces = currentWorkspaces.filter((workspace) => !workspace.archivedAt && workspace.role !== "viewer");
    const currentWorkspaceId = currentWritableWorkspaces.some((workspace) => workspace.id === workspaceId)
      ? workspaceId
      : currentWritableWorkspaces[0]?.id || "";
    setListWorkspaceId(currentWritableWorkspaces.some((workspace) => workspace.id === listWorkspaceId) ? listWorkspaceId : currentWorkspaceId);
    setSaveOpen(true);
  }
  async function createList(event) {
    event.preventDefault();
    const generatedName = `${therapeuticArea || "PV"} review list · ${new Date().toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}`;
    const data = await onMutate(
      "/api/pv/review-lists",
      { payload: { name: generatedName, workspaceId: listWorkspaceId, therapeuticArea, recordIds: validSelectedIds } },
      "review-list:create",
      "Selected mentions saved to the chosen workspace as a governed PV review list."
    );
    if (data) {
      setSelectedIds([]);
      setSaveOpen(false);
    }
  }
  async function assignList(list) {
    await onMutate(`/api/pv/review-lists/${list.id}`, { method: "PATCH", payload: { assignedTo: listAssignments[list.id] ?? list.assigned_to ?? "" } }, `review-list:assign:${list.id}`, "PV review list assignment saved.");
  }
  async function shareList(list) {
    const email = String(shareEmails[list.id] || "").trim();
    const data = await onMutate(`/api/pv/review-lists/${list.id}`, { method: "PATCH", payload: { sharedEmail: email } }, `review-list:share:${list.id}`, "Email share recorded in the PV audit trail.");
    if (data) {
      const subject = encodeURIComponent(`AskSocial PV review list: ${list.name}`);
      const body = encodeURIComponent(`${list.name} contains ${list.items?.length || 0} potential PV mentions for ${list.therapeutic_area}.\n\nOpen AskSocial Workspaces to review the governed list: ${window.location.origin}/workspace`);
      window.location.href = `mailto:${encodeURIComponent(email)}?subject=${subject}&body=${body}`;
    }
  }

  return <div className="space-y-5">
    {saveOpen ? (
      <ModalSurface className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="Save PV review list" onMouseDown={(event) => { if (event.target === event.currentTarget && busy !== "review-list:create") setSaveOpen(false); }} onRequestClose={()=>setSaveOpen(false)} dismissDisabled={busy==="review-list:create"}>
        <ActionForm onSubmit={createList} className="w-full max-w-lg rounded-3xl border border-white/15 bg-[var(--as-field)] p-6 shadow-2xl">
          <div className="flex items-start justify-between gap-4">
            <div><p className="text-xs text-cyan-300/70">Save review list</p><p className="mt-2 text-sm text-white/45">{validSelectedIds.length} selected mentions will be saved together in the chosen workspace.</p></div>
            <ActionButton type="button" onClick={() => setSaveOpen(false)} disabled={busy === "review-list:create"} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 disabled:opacity-40">Close</ActionButton>
          </div>
          <label className="mt-6 block text-xs font-medium text-white/55" htmlFor="pv-review-list-workspace">Save to workspace</label>
          <Field label="a workspace"><select id="pv-review-list-workspace" autoFocus value={listWorkspaceId} onChange={(event) => setListWorkspaceId(event.target.value)} className="mt-2 w-full rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-sm text-white">
            <option value="">Select a workspace</option>
            {writableWorkspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
          </select></Field>
          {!writableWorkspaces.length ? <p className="mt-2 text-xs text-amber-200/70">Create a workspace before saving a list</p> : null}
          <div className="mt-6 flex justify-end gap-3">
            <ActionButton type="button" onClick={() => setSaveOpen(false)} disabled={busy === "review-list:create"} className="rounded-xl border border-white/10 px-4 py-2.5 text-sm text-white/55 disabled:opacity-40">Cancel</ActionButton>
            <ActionButton type="submit" disabled={!listWorkspaceId || busy === "review-list:create"} className="rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black disabled:opacity-40">{busy === "review-list:create" ? "Saving…" : "Save"}</ActionButton>
          </div>
        </ActionForm>
      </ModalSurface>
    ) : null}

    {previewOpen ? <PvMentionDialog selected={selected} busy={busy} onClose={() => setPreviewOpen(false)} onContinueReview={onContinueReview} /> : null}

    <Card title="Potential AE/ADR review queue" subtitle="Only product-linked records with an adverse-experience signal appear here. Broader health experiences and special situations remain available in Health Experience Detection. Click any mention to view the full source text.">
      {pendingRecords.length ? <>
        <div className="overflow-x-auto">
          <table className="pv-review-queue-table w-full min-w-[1900px] text-left text-xs">
            <thead className="border-b border-white/10 text-white/35">
              <tr>
                <th className="px-3 py-3">
                  <Tooltip content="Select or clear every mention currently displayed on this page. Selections on other pages are preserved." delay={200} side="bottom" align="start"><span className="inline-flex cursor-help"><input type="checkbox" aria-label="Select all PV mentions on this page" checked={allPageSelected} onChange={togglePage} /></span></Tooltip>
                </th>
                {PV_QUEUE_HEADERS.map((head) => (
                  <th
                    key={head.key}
                    className="px-3 py-3 font-medium"
                    aria-sort={sort.key === head.key ? sort.direction === "desc" ? "descending" : "ascending" : "none"}
                  >
                    <div className="flex items-center gap-1.5"><ActionButton type="button" onClick={() => sortByColumn(head.key)} aria-label={`Sort by ${head.label} ${sort.key === head.key && sort.direction === "asc" ? "descending" : head.key === "score" ? "highest to lowest" : "ascending"}`} className="inline-flex cursor-pointer items-center gap-1 text-left transition-colors hover:text-cyan-200 focus:outline-none focus-visible:text-cyan-200 focus-visible:ring-2 focus-visible:ring-cyan-400/60"><span>{head.label}</span><span aria-hidden="true" className={sort.key === head.key ? "text-cyan-300" : "text-white/25"}>{sort.key === head.key && sort.direction === "asc" ? "↑" : "↓"}</span></ActionButton><Tooltip content={head.tooltip} delay={200} side="bottom" align="start"><ActionButton type="button" aria-label={`About ${head.label}: ${head.tooltip}`} className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-white/20 text-[10px] text-white/50 transition-colors hover:text-white focus:outline-none focus-visible:text-white focus-visible:ring-2 focus-visible:ring-cyan-400/60">?</ActionButton></Tooltip></div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageRecords.map((record) => {
                const countdown = reviewCountdown(record, nowMs);
                return <tr key={record.id} className={`border-b border-white/[0.06] text-white/60 ${selectedIds.includes(record.id) ? "bg-cyan-400/[0.05]" : ""}`}><td className="px-3 py-3"><input type="checkbox" aria-label={`Select mention ${record.id}`} checked={selectedIds.includes(record.id)} onChange={() => toggleRecord(record.id)} /></td><td className="px-3 py-3"><ToneBadge tone={record.status === "not_relevant" ? "neutral" : record.status === "acknowledged" || record.status === "reconciled" ? "complete" : "approaching"}>{label(record.status)}</ToneBadge></td><td className="px-3 py-3 text-white/80">{record.product_name || "Unresolved"}</td><td className="px-3 py-3">{record.potential_event || "Review required"}</td><td className="max-w-[360px] px-3 py-3"><ActionButton type="button" onClick={() => openMention(record.id)} disabled={busy === `record:${record.id}`} className="line-clamp-3 cursor-pointer text-left leading-5 text-cyan-100/65 hover:text-cyan-200 disabled:opacity-40">{busy === `record:${record.id}` ? "Opening full mention…" : record.original_verbatim}</ActionButton></td><td className="px-3 py-3">{sourceLabel(record)}</td><td className="px-3 py-3">{formatDate(record.publication_timestamp)}</td><td className="px-3 py-3">{formatDate(record.collection_timestamp)}</td><td className="px-3 py-3 font-medium text-cyan-100/70">{formatDate(record.review_timestamp)}</td><td className="px-3 py-3">{formatDate(record.escalation_timestamp)}</td><td className="px-3 py-3"><ToneBadge tone={countdown.tone}>{countdown.label}</ToneBadge></td><td className="px-3 py-3">{record.detection_score}</td><td className="px-3 py-3">{record.review_started_by || record.assigned_reviewer_id || "Unassigned"}</td></tr>;
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-white/40"><span>Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, pendingRecords.length)} of {pendingRecords.length} mentions awaiting review</span><div className="flex items-center gap-2"><ActionButton type="button" onClick={() => setPage(Math.max(1, currentPage - 1))} disabled={currentPage <= 1} className="cursor-pointer rounded-lg border border-white/10 px-3 py-2 text-white/55 disabled:cursor-not-allowed disabled:opacity-30">← Previous</ActionButton><span>Page {currentPage} of {pageCount}</span><ActionButton type="button" onClick={() => setPage(Math.min(pageCount, currentPage + 1))} disabled={currentPage >= pageCount} className="cursor-pointer rounded-lg border border-white/10 px-3 py-2 text-white/55 disabled:cursor-not-allowed disabled:opacity-30">Next →</ActionButton></div></div>
      </> : <Empty>No potential PV records are awaiting review.</Empty>}
      <div className="as-inset mt-5 rounded-2xl border border-cyan-400/15 bg-cyan-400/[0.04] p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-medium text-white/60">Save selected mentions</p><p className="mt-1 text-[11px] text-white/30">{validSelectedIds.length} selected across the review queue</p></div><ActionButton type="button" onClick={openSaveDialog} disabled={!validSelectedIds.length || busy === "review-list:create"} className="rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black disabled:opacity-40">Save review list</ActionButton></div></div>
    </Card>

    <Card title="Saved aggregate review lists" subtitle="Lists are also available in their selected workspace for governed assignment and email sharing.">{reviewLists.length ? <div className="space-y-3">{reviewLists.map((list) => <div key={list.id} className="as-inset rounded-xl border border-white/10 bg-black/30 p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm font-medium text-white/75">{list.name}</p><p className="mt-1 text-xs text-white/35">{list.items?.length || 0} mentions · {list.therapeutic_area} · Assigned to {list.assigned_to || "nobody"}</p></div><div className="flex gap-2"><ToneBadge tone={list.status === "exported" ? "complete" : "neutral"}>{label(list.status)}</ToneBadge><DownloadLink href={`/api/pv/review-lists/${list.id}/export`} download className="rounded-lg border border-white/10 px-3 py-2 text-xs text-cyan-300">Download CSV</DownloadLink></div></div><div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto_1fr_auto]"><Field label="Assignee email or user ID"><input value={listAssignments[list.id] ?? list.assigned_to ?? ""} onChange={(event) => setListAssignments((current) => ({ ...current, [list.id]: event.target.value }))} placeholder="Assignee email or user ID" className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white" /></Field><ActionButton type="button" onClick={() => assignList(list)} disabled={busy === `review-list:assign:${list.id}`} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60">Assign</ActionButton><Field label="Recipient email"><input type="email" value={shareEmails[list.id] || ""} onChange={(event) => setShareEmails((current) => ({ ...current, [list.id]: event.target.value }))} placeholder="Recipient email" className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white" /></Field><ActionButton type="button" onClick={() => shareList(list)} disabled={!String(shareEmails[list.id] || "").trim() || busy === `review-list:share:${list.id}`} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-cyan-300">Share by email</ActionButton></div></div>)}</div> : <Empty>No aggregate PV review lists have been saved.</Empty>}</Card>
  </div>;
}

function RecordWorkbench({ detail, busy, onMutate, onRefresh }) {
  const { record, clock, reviews, transfers, audit } = detail;
  const retainedOntology = reviews[0]?.validated_ae_ontology;

  const [reviewPath, setReviewPath] = useState(null);
  const canReview = ["new", "in_review"].includes(record.status);
  function chooseReviewPath(path) {
    setReviewPath(path);
    setCasePreview(null);
    setCompletionAttested(false);
    setReviewError("");
  }
  const [productMention, setProductMention] = useState("unclear");
  const [healthExperience, setHealthExperience] = useState("unclear");
  const [selectedClasses, setSelectedClasses] = useState(record.proposed_classifications || []);
  const [rationale, setRationale] = useState("");
  const [followUpOwner, setFollowUpOwner] = useState(record.follow_up_owner || "");
  const [followUpDueAt, setFollowUpDueAt] = useState("");
  const identificationTime = "";
  const [reviewError, setReviewError] = useState("");
  const [reviewedFields,setReviewedFields]=useState(reviews[0]?.validated_ae_ontology?.reviewedCaseFields||{});
  const [initialFollowUp,setInitialFollowUp]=useState("Initial");
  const [casePreview,setCasePreview]=useState(null);
  const [completionAttested,setCompletionAttested]=useState(false);
  const [patientEvidenceConfirmed, setPatientEvidenceConfirmed] = useState(retainedOntology?.icsrAssessment?.patientAssessment?.reviewerConfirmed === true);
  const [observationDestination, setObservationDestination] = useState("");
  const [observationPackage, setObservationPackage] = useState(null);
  const [historyView, setHistoryView] = useState("history");
  const proposedOntology = retainedOntology && Object.keys(retainedOntology).length ? retainedOntology : record.ae_ontology || {};
  const retainedIcsr = proposedOntology.icsrAssessment || {};
  const proposedIdentifiability = record.identifiability_assessment || {};
  const retainedPatient = retainedIcsr.patientAssessment || {};
  const retainedReporter = retainedIcsr.reporterAssessment || {};
  const [ontologyReview, setOntologyReview] = useState({
    productProcedure: proposedOntology.productProcedures?.map(p=>p.value).join("\n") || record.product_name || "",
    adverseEvent: proposedOntology.adverseEvents?.map(e=>e.value).join("\n") || record.potential_event || "",
    seriousness: proposedOntology.seriousness?.value || "unclear",
    outcome: proposedOntology.outcomes?.[0]?.category || "unknown",
    timeToOnset: proposedOntology.timeToOnset?.category || "unknown",
    timeToOnsetDetail: proposedOntology.timeToOnset?.value || "",
    severity: proposedOntology.severity?.value || "unclear",
    unexpectedness: proposedOntology.unexpectedness?.value || "unclear",
    causalityLanguage: proposedOntology.causality?.[0]?.phrase || "",
  });
  const [e2dReview, setE2dReview] = useState({
    reportType: retainedIcsr.reportType || "undetermined",
    primarySourceType: retainedIcsr.primarySourceType || "unknown",
    patientIdentifierBasis: retainedIcsr.minimumCriteria?.identifiablePatient?.evidence || proposedIdentifiability.patient?.qualifyingCharacteristics?.join("; ") || "",
    patientAssociation: retainedPatient.association || proposedIdentifiability.patient?.association || "unclear",
    patientExistenceStatus: retainedPatient.existenceStatus || proposedIdentifiability.patient?.status || "not_established",
    patientCharacteristicTypes: retainedPatient.characteristicTypes || proposedIdentifiability.patient?.characteristicTypes || [],
    patientVerificationEvidence: retainedPatient.verificationEvidence || proposedIdentifiability.patient?.verificationEvidence || "",
    patientFollowUpFeasibility: retainedPatient.followUpFeasibility || "unclear",
    patientFollowUpStatus: retainedPatient.followUpStatus || "not_started",
    reporterIdentifierBasis: retainedIcsr.minimumCriteria?.identifiableReporter?.evidence || proposedIdentifiability.reporter?.qualifyingCharacteristics?.join("; ") || "",
    reporterRelationship: retainedReporter.relationship || proposedIdentifiability.reporter?.relationship || "unclear",
    reporterExistenceStatus: retainedReporter.existenceStatus || proposedIdentifiability.reporter?.status || "not_established",
    reporterVerificationEvidence: retainedReporter.verificationEvidence || proposedIdentifiability.reporter?.verificationEvidence || "",
    reporterFollowUpFeasibility: retainedReporter.followUpFeasibility || "unclear",
    reporterFollowUpStatus: retainedReporter.followUpStatus || "not_started",
    seriousnessCriteria: retainedIcsr.seriousnessCriteria || proposedOntology.seriousness?.criteria || [],
    patientCharacteristics: retainedIcsr.clinicalNarrative?.patientCharacteristics || "",
    therapyDetails: retainedIcsr.clinicalNarrative?.therapyDetails || "",
    medicalHistory: retainedIcsr.clinicalNarrative?.medicalHistory || "",
    concurrentConditions: retainedIcsr.clinicalNarrative?.concurrentConditions || "",
    clinicalCourse: retainedIcsr.clinicalNarrative?.clinicalCourse || "",
    diagnosisAndLaboratoryEvidence: retainedIcsr.clinicalNarrative?.diagnosisAndLaboratoryEvidence || "",
    alternativeCausesAndConfounders: retainedIcsr.clinicalNarrative?.alternativeCausesAndConfounders || "",
    followUpNeeded: retainedIcsr.followUp?.needed || "unclear",
    followUpQuestions: retainedIcsr.followUp?.questions || "",
    duplicateStatus: retainedIcsr.duplicateAssessment?.status || "not_checked",
    duplicateReference: retainedIcsr.duplicateAssessment?.reference || "",
    regionalReportingAssessment: retainedIcsr.regionalReportingAssessment || "",
  });
  const patientExistenceStatus =
    e2dReview.patientAssociation === "specific_patient" &&
    e2dReview.patientCharacteristicTypes.length > 0 &&
    e2dReview.patientIdentifierBasis.trim()
      ? "characteristics_detected"
      : "not_established";
  const assessedPatientCriterion = patientCriterionStatus({
    association: e2dReview.patientAssociation,
    existenceStatus: patientExistenceStatus,
    characteristicTypes: e2dReview.patientCharacteristicTypes,
    identifierBasis: e2dReview.patientIdentifierBasis,
    verificationEvidence: e2dReview.patientVerificationEvidence,
  });
  const patientCriterion = patientEvidenceConfirmed
    ? assessedPatientCriterion
    : assessedPatientCriterion === "no"
      ? "no"
      : "unclear";
  const reporterCriterion = reporterCriterionStatus({
    relationship: e2dReview.reporterRelationship,
    existenceStatus: e2dReview.reporterExistenceStatus,
    identifierBasis: e2dReview.reporterIdentifierBasis,
    verificationEvidence: e2dReview.reporterVerificationEvidence,
  });
  const [draftRevision, setDraftRevision] = useState(null);
  const [draftReady, setDraftReady] = useState(false);
  const [draftError, setDraftError] = useState("");
  const [draftNotice, setDraftNotice] = useState("");
  const [draftSaving, setDraftSaving] = useState(false);
  const [draftAttempt, setDraftAttempt] = useState(0);
  const [savedScreeningJson, setSavedScreeningJson] = useState("");
  useEffect(() => {
    let cancelled = false;
    async function loadDraft() {
      setDraftReady(false); setDraftError("");
      try {
        const response = await fetch(`/api/pv/records/${record.id}/icsr`, { cache: "no-store" });
        const payload = await response.json();
        if (!response.ok || !payload.ok) throw new Error(payload.error || "Unable to load the saved screening assessment.");
        if (cancelled) return;
        setDraftRevision(payload.snapshot.revision);
        const draft = payload.snapshot.screeningDraft;
        if (draft && draft.recordUpdatedAt === record.updated_at) {
          setProductMention(draft.productMention); setHealthExperience(draft.healthExperience);
          setSelectedClasses(draft.selectedClasses); setRationale(draft.rationale);
          setFollowUpOwner(draft.followUpOwner); setFollowUpDueAt(draft.followUpDueAt);
 setPatientEvidenceConfirmed(draft.patientEvidenceConfirmed);
          setReviewedFields(draft.reviewedFields || {}); setInitialFollowUp(draft.initialFollowUp || "Initial");
          setOntologyReview(draft.ontologyReview); setE2dReview(draft.e2dReview);
          const { savedBy: _actor, savedAt: _time, ...fields } = draft;
          setSavedScreeningJson(screeningDraftFingerprint(fields));
          setDraftNotice(`Saved screening draft restored · ${formatDate(draft.savedAt)}. No disposition or reportability confirmation was made by saving it.`);
        } else if (draft) setDraftNotice("An earlier screening draft is retained in revision history. It predates the current record disposition and was not reapplied.");
        setDraftReady(true);
      } catch (failure) { if (!cancelled) setDraftError(failure.message); }
    }
    loadDraft();
    return () => { cancelled = true; };
    // Drafts preceding a disposition change are retained but never reapplied.
  }, [record.id, record.updated_at, draftAttempt]);
  function screeningFields() {
    return { recordUpdatedAt: record.updated_at, productMention, healthExperience, selectedClasses, rationale, followUpOwner, followUpDueAt, identificationTime, patientEvidenceConfirmed, ontologyReview, e2dReview, reviewedFields, initialFollowUp };
  }
  async function saveScreeningDraft() {
    setCasePreview(null); setCompletionAttested(false);
    setDraftSaving(true); setDraftError(""); setDraftNotice("");
    try {
      const screening = screeningFields();
      const response = await fetch(`/api/pv/records/${record.id}/icsr`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "save_screening", revision: draftRevision, screening }) });
      const payload = await response.json();
      if (!response.ok || !payload.ok) throw new Error(payload.error || "The screening draft could not be saved.");
      setDraftRevision(payload.snapshot.revision); setSavedScreeningJson(screeningDraftFingerprint(screening));
      setDraftNotice(`Screening draft saved · ${formatDate(payload.snapshot.screeningDraft.savedAt)}. Record disposition and existing clocks are unchanged. Nothing was sent.`);
      if (payload.auditWarning) setDraftError(payload.auditWarning);
    } catch (failure) { setDraftError(failure.message); } finally { setDraftSaving(false); }
  }
  function validatedOntology() {
    return {
      ...proposedOntology,
      productProcedures: ontologyReview.productProcedure.split("\n").map(v=>v.trim()).filter(Boolean).map(value=>({value,evidence:proposedOntology.productProcedures?.find(p=>p.value===value)?.evidence || "Reviewer confirmed",confidence:1})),
      adverseEvents: ontologyReview.adverseEvent.split("\n").map(v=>v.trim()).filter(Boolean).map(value=>({value,evidence:proposedOntology.adverseEvents?.find(e=>e.value===value)?.evidence || "Reviewer confirmed",confidence:1})),
      seriousness: { ...(proposedOntology.seriousness || {}), value: ontologyReview.seriousness, criteria: e2dReview.seriousnessCriteria, confidence: ontologyReview.seriousness === "unclear" ? 0 : 1 },
      outcomes: ontologyReview.outcome === "unknown" ? [] : [{ category: ontologyReview.outcome, value: ontologyReview.outcome, evidence: proposedOntology.outcomes?.[0]?.evidence || "Reviewer confirmed", confidence: 1 }],
      timeToOnset: { category: ontologyReview.timeToOnset, value: ontologyReview.timeToOnsetDetail || undefined, evidence: proposedOntology.timeToOnset?.evidence, confidence: ontologyReview.timeToOnset === "unknown" ? 0 : 1 },
      severity: { ...(proposedOntology.severity || {}), value: ontologyReview.severity, confidence: ontologyReview.severity === "unclear" ? 0 : 1 },
      unexpectedness: { ...(proposedOntology.unexpectedness || {}), value: ontologyReview.unexpectedness, confidence: ontologyReview.unexpectedness === "unclear" ? 0 : 1 },
      causality: ontologyReview.causalityLanguage ? [{ value: causalityTypeForLanguage(ontologyReview.causalityLanguage), phrase: ontologyReview.causalityLanguage, evidence: ontologyReview.causalityLanguage, confidence: 1 }] : [],
      ontologyVersion: proposedOntology.ontologyVersion || record.ontology_version,
      reviewedByHuman: true,
      icsrAssessment: {
        reportType: e2dReview.reportType,
        primarySourceType: e2dReview.primarySourceType,
        minimumCriteria: {
          suspectProduct: { status: productMention, evidence: ontologyReview.productProcedure || record.product_name || "" },
          adverseEventOrObservation: { status: healthExperience, evidence: ontologyReview.adverseEvent || record.potential_event || selectedClasses.join(", ") },
          identifiablePatient: { status: patientCriterion, evidence: e2dReview.patientIdentifierBasis },
          identifiableReporter: { status: reporterCriterion, evidence: e2dReview.reporterIdentifierBasis },
        },
        patientAssessment: {
          association: e2dReview.patientAssociation,
          existenceStatus: patientExistenceStatus,
          characteristicTypes: e2dReview.patientCharacteristicTypes,
          qualifyingCharacteristics: e2dReview.patientIdentifierBasis.split(/\n|;/).map((item) => item.trim()).filter(Boolean),
          identifierBasis: e2dReview.patientIdentifierBasis,
          verificationEvidence: e2dReview.patientVerificationEvidence,
          reviewerConfirmed: patientEvidenceConfirmed,
          followUpFeasibility: e2dReview.patientFollowUpFeasibility,
          followUpStatus: e2dReview.patientFollowUpStatus,
        },
        reporterAssessment: {
          relationship: e2dReview.reporterRelationship,
          existenceStatus: e2dReview.reporterExistenceStatus,
          qualifyingCharacteristics: e2dReview.reporterIdentifierBasis.split(/\n|;/).map((item) => item.trim()).filter(Boolean),
          identifierBasis: e2dReview.reporterIdentifierBasis,
          verificationEvidence: e2dReview.reporterVerificationEvidence,
          followUpFeasibility: e2dReview.reporterFollowUpFeasibility,
          followUpStatus: e2dReview.reporterFollowUpStatus,
        },
        seriousnessCriteria: e2dReview.seriousnessCriteria,
        clinicalNarrative: {
          patientCharacteristics: e2dReview.patientCharacteristics,
          therapyDetails: e2dReview.therapyDetails,
          medicalHistory: e2dReview.medicalHistory,
          concurrentConditions: e2dReview.concurrentConditions,
          clinicalCourse: e2dReview.clinicalCourse,
          diagnosisAndLaboratoryEvidence: e2dReview.diagnosisAndLaboratoryEvidence,
          alternativeCausesAndConfounders: e2dReview.alternativeCausesAndConfounders,
        },
        followUp: {
          needed: [productMention, healthExperience, patientCriterion, reporterCriterion].every((status) => status === "yes") ? "no" : "yes",
          questions: e2dReview.followUpQuestions,
        },
        duplicateAssessment: { status: e2dReview.duplicateStatus, reference: e2dReview.duplicateReference },
        regionalReportingAssessment: e2dReview.regionalReportingAssessment,
      },
    };
  }
  function toggleClassification(value) { setCasePreview(null);setCompletionAttested(false);setSelectedClasses((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value]); }
  async function review(decision, includeStructuredAssessment = true, finalize = false) {
    if (draftSaving || busy) return;
    const requiredPath = decision === "reclassify_health_experience" ? "health" : decision === "close_not_relevant" ? "close" : "structured";
    if (!canReview || reviewPath !== requiredPath) {
      setReviewError("Choose the appropriate review path before recording this decision.");
      return;
    }
    if (!rationale.trim()) {
      setReviewError("Enter a reviewer rationale before saving this PV decision.");
      return;
    }
    if (decision === "reclassify_health_experience") {
      const retainedHealthClasses = selectedClasses.filter((classification) => classification !== "adverse_event");
      if (!retainedHealthClasses.length) {
        setReviewError("Select at least one Health Experience classification before saving the reclassification.");
        return;
      }
    }
    if (decision === "escalate") {
      if (productMention !== "yes") {
        setReviewError("Confirm that the source mentions or reasonably implies the sponsor product before escalating.");
        return;
      }
      if (healthExperience !== "yes") {
        setReviewError("Confirm that the source describes an AE/ADR, health experience, or reportable special situation before escalating.");
        return;
      }
      if (e2dReview.patientAssociation !== "specific_patient") {
        setReviewError("Patient criterion: confirm that the AE/ADR is associated with one specific patient.");
        return;
      }
      if (!e2dReview.patientCharacteristicTypes.length) {
        setReviewError("Patient criterion: select at least one controlled ICH qualifying patient characteristic.");
        return;
      }
      if (!e2dReview.patientIdentifierBasis.trim()) {
        setReviewError("Patient criterion: document the supporting source evidence for the selected qualifying characteristic.");
        return;
      }
      if (!patientEvidenceConfirmed) {
        setReviewError("Patient criterion: attest that you verified the specific patient, qualifying characteristic, and supporting evidence against the retained source.");
        return;
      }
      if (!["self_report", "first_hand_other"].includes(e2dReview.reporterRelationship)) {
        setReviewError("Reporter criterion: confirm that the reporter experienced the event or has first-hand knowledge of it.");
        return;
      }
      if (!["verified", "anonymous_verified"].includes(e2dReview.reporterExistenceStatus)) {
        setReviewError("Reporter criterion: verify that a real reporter exists; a digital handle alone is insufficient.");
        return;
      }
      if (!e2dReview.reporterVerificationEvidence.trim()) {
        setReviewError("Reporter criterion: document evidence verifying the reporter’s existence and first-hand knowledge.");
        return;
      }
      if (e2dReview.reporterExistenceStatus === "verified" && !e2dReview.reporterIdentifierBasis.trim()) {
        setReviewError("Reporter criterion: document at least one qualifying reporter characteristic.");
        return;
      }
      if (!ontologyReview.productProcedure.trim() || !ontologyReview.adverseEvent.trim()) {
        setReviewError("Confirm the product / procedure and adverse event fields before escalating.");
        return;
      }
      if (!selectedClasses.length) {
        setReviewError("Select at least one PV classification before escalating.");
        return;
      }
      const minimumStatuses = [productMention, healthExperience, patientCriterion, reporterCriterion];
      if (!minimumStatuses.every((status) => status === "yes")) {
        setReviewError("Confirm the suspect product and AE/ADR or observation. The patient criterion requires one specific patient, at least one controlled ICH qualifying characteristic, and supporting evidence. The reporter criterion requires verified existence, first-hand information, and documented verification evidence. This confirmation starts Day Zero.");
        return;
      }
    }
    if (decision === "forward_observation") {
      try { validateObservationForward({ productMention, healthExperience, classifications: selectedClasses, followUpOwner, followUpDueAt }); }
      catch (error) { setReviewError(error.message); return; }
    }
    setReviewError("");
    const reclassifying = decision === "reclassify_health_experience";
    const classifications = reclassifying
      ? selectedClasses.filter((classification) => classification !== "adverse_event")
      : includeStructuredAssessment ? selectedClasses : [];
    const payload={ action:decision === "escalate"&&!finalize?"review_preview":"review",productMention:reclassifying?"yes":productMention,healthExperience:reclassifying?"yes":healthExperience,classifications,rationale,decision,ontologyReview:includeStructuredAssessment&&!reclassifying?validatedOntology():undefined,initialFollowUp,reviewedFields,followUpOwner,followUpDueAt:followUpDueAt?new Date(followUpDueAt).toISOString():undefined,expectedUpdatedAt:record.updated_at };
    if(decision === "escalate"&&!finalize){
      const preview=await onMutate(`/api/pv/records/${record.id}`,{method:"PATCH",payload},"review:preview","Case summary prepared for Structured Review.",{refresh:false,onError: setReviewError});
      if(preview){setCasePreview(preview);setCompletionAttested(false);}return;
    }
    if(decision==="escalate"&&(!casePreview||!completionAttested)){setReviewError("Review the current case summary and attest completion.");return;}
    const completionNavigation=resolvePvReviewCompletionNavigation(decision);
    const data=await onMutate(`/api/pv/records/${record.id}`,{method:"PATCH",payload:{...payload,completionAttested,previewHash:casePreview?.previewHash}},`review:${decision}`,decision==="forward_observation"?"Incomplete observation retained for sponsor assessment. No complete ICSR approval or email was created.":decision==="escalate"?"Structured Review completed. Case added to the reviewed-case email queue; nothing was sent.":reclassifying?"Record reclassified as Health Experience.":"Record retained and closed as not reportable.",{ refresh: !completionNavigation, completionNavigation, onError: setReviewError });
    if (data && !completionNavigation) onRefresh();
  }
  if (!draftReady) return <Card title="Screening assessment"><p role="status">{draftError || "Loading saved assessment…"}</p>{draftError ? <ActionButton type="button" onClick={() => setDraftAttempt(value => value + 1)}>Retry loading assessment</ActionButton> : null}</Card>;
  return <div className="space-y-5">
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(220px,260px)]">
      <Card title={`PV Record ${record.id.slice(0, 8)}`} subtitle="Original evidence is immutable. Translations, review decisions, and workflow events are stored separately.">
        <div className="space-y-4"><div className="rounded-xl border border-white/10 bg-black/40 p-4"><div className="flex flex-wrap items-center gap-2"><ToneBadge>{sourceLabel(record)}</ToneBadge><ToneBadge>{record.original_language}</ToneBadge><ToneBadge tone={record.priority === "critical" ? "breached" : record.priority === "high" ? "approaching" : "neutral"}>{record.priority} priority</ToneBadge></div><blockquote className="mt-4 border-l-2 border-cyan-300/40 pl-4 text-sm leading-7 text-white/75">{record.original_verbatim}</blockquote><div className="mt-3">{String(record.source_url || "").startsWith("http") ? <a href={record.source_url} target="_blank" rel="noreferrer" className="inline-block cursor-pointer rounded-lg border border-cyan-300/20 px-3 py-2 text-xs font-semibold text-cyan-300">Open original source ↗</a> : null}</div><div className="mt-4 grid gap-3 text-xs sm:grid-cols-2"><div className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3"><p className="text-[10px] text-white/25">Original post date</p><p className="mt-1 text-white/65">{formatDate(record.posted_at)}</p><p className="mt-1 text-[10px] text-white/25">{record.posted_at_source_column ? `CSV date column: ${record.posted_at_source_column}${record.posted_at_raw_value ? ` · Raw: ${record.posted_at_raw_value}` : ""}` : "Captured from the source record"}</p></div><div className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3"><p className="text-[10px] text-white/25">Content availability</p><p className="mt-1 text-white/65">{formatDate(record.identified_at)}</p><p className="mt-1 text-[10px] text-white/25">{record.import_batch_id ? "Server time when the CSV became available to this AskSocial tenant" : "Timestamp when AskSocial made the content available for review"}</p></div><div className="rounded-lg border border-cyan-400/15 bg-cyan-400/[0.04] p-3"><p className="text-[10px] text-cyan-200/45">Structured review started</p><p className="mt-1 text-cyan-100/75">{formatDate(record.review_started_at)}</p><p className="mt-1 text-[10px] text-white/25">{record.review_started_at ? `Started by ${record.review_started_by || record.assigned_reviewer_id || "authorized reviewer"}` : "Populates when Continue to structured review is selected."}</p></div><div className="rounded-lg border border-cyan-400/15 bg-cyan-400/[0.04] p-3"><p className="text-[10px] text-cyan-200/45">Reportability review / Day Zero</p><p className="mt-1 text-cyan-100/75">{record.reportability_identified_at ? formatDate(record.reportability_identified_at) : "Not started"}</p><p className="mt-1 text-[10px] leading-4 text-white/25">{record.day_zero_reason || "Starts only when a qualified reviewer confirms all four minimum ICSR criteria."}</p></div></div><p className="mt-3 break-all text-[10px] text-white/20">Evidence hash {record.evidence_hash}</p></div>
        <div className="grid gap-3 md:grid-cols-4"><Metric label="PV detection score" value={`${record.detection_score}/100`} tooltip="AskSocial's combined screening score based on product, health-experience, context, and configured detection signals. It prioritizes the record for human review and is not an adverse-event determination." /><Metric label="Product confidence" value={`${record.product_confidence}%`} tooltip="AskSocial's confidence that the mention refers to the implicated product or procedure. A qualified reviewer must confirm the product relationship against the source evidence." /><Metric label="Health experience" value={`${record.health_experience_confidence}%`} tooltip="AskSocial's confidence that the mention describes a health experience or potential safety-significant situation. This score supports triage and does not establish an adverse event." /><Metric label="Evidence origin" value={evidenceOriginLabel(record)} tooltip="Where the evidence entered AskSocial. Mentions ingested from CSV social-data files are labeled Social; other origins retain their governed provenance label. Origin provides provenance and does not indicate evidence quality or causality." /></div>
        <details className="group rounded-xl border border-white/10 p-3"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-xs font-medium text-white/55">Why AskSocial surfaced this<span aria-hidden="true" className="transition-transform group-open:rotate-180">⌄</span></summary><div className="mt-2 space-y-2">{(record.detection_rationale || []).map((reason, index) => <p key={index} className="rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-xs leading-5 text-white/40">{reason}</p>)}</div></details>
        <details className="group rounded-xl border border-white/10 p-3"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-xs font-medium text-white/55">Matched concepts<span aria-hidden="true" className="transition-transform group-open:rotate-180">⌄</span></summary><div className="mt-2 flex flex-wrap gap-2">{(record.matched_concepts || []).map((match) => <ToneBadge key={`${match.conceptId}-${match.matchedTerm}`}>{label(match.category)} · {match.matchedTerm}</ToneBadge>)}</div></details></div>
      </Card>
      <Card title="Compliance clock" subtitle={`Clock stage: ${label(clock.stage)}`}><div className="rounded-xl border border-white/10 bg-black/30 p-4"><div className="flex flex-col items-start gap-2"><ToneBadge tone={clock.state}>{label(clock.state)}</ToneBadge><span className="text-[11px] leading-4 text-white/35">{clock.state === "not_started" ? "Awaiting reportability determination" : `${clock.percentConsumed}% consumed`}</span></div><div className="mt-3 rounded-lg border border-cyan-400/15 bg-cyan-400/[0.05] p-3"><p className="text-[10px] text-cyan-200/45">Governing clock</p><p className="mt-1 text-xs font-medium text-cyan-100/75">{clock.governingClock === "reportability_identified_at" ? "Qualified reportability review" : clock.governingClock === "identified_at" ? "Reviewer identification" : label(clock.governingClock)}</p><p className="mt-1 text-[11px] text-white/35">Day zero: {formatDate(clock.governingTimestamp)}</p></div>{clock.state === "not_started" ? <p className="mt-3 text-xs leading-5 text-white/45">Confirm all four minimum ICSR criteria and escalate the record to start Day Zero.</p> : <><p className="mt-4 text-2xl font-semibold text-white">{Math.floor(clock.elapsedMinutes / 60)}h {clock.elapsedMinutes % 60}m</p><p className="mt-1 text-[11px] text-white/35">Elapsed in current stage</p><div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10"><div className={`h-full ${clock.state === "breached" ? "bg-rose-400" : clock.state === "approaching" ? "bg-amber-400" : "bg-emerald-400"}`} style={{ width: `${Math.min(100, clock.percentConsumed)}%` }} /></div><dl className="mt-4 space-y-2 text-[11px]"><div className="flex justify-between gap-2"><dt className="text-white/35">Started</dt><dd className="text-right text-white/65">{formatDate(clock.startedAt)}</dd></div><div className="flex justify-between gap-2"><dt className="text-white/35">Due</dt><dd className="text-right text-white/65">{formatDate(clock.dueAt)}</dd></div><div className="flex justify-between gap-2"><dt className="text-white/35">Remaining</dt><dd className="text-right text-white/65">{clock.remainingMinutes ?? 0} min</dd></div></dl></>}</div></Card>
    </div>
    {canReview ? <Card className="pv-review-path-card" title="Choose the next step" subtitle="After reviewing the mention, select a path. Selecting a path does not record a decision or start Day Zero.">
      <div role="group" aria-label="Mention review path" className="grid gap-3 lg:grid-cols-3">
        {[
          ["health", "Reclassify as Health Experience", "A product-linked safety observation or special situation without an AE/ADR signal."],
          ["close", "Close as Not Reportable", "The source supports closing this mention as a non-case. Retain your rationale."],
          ["structured", "Process with Structured Human Review", "Assess a potential safety case, verify minimum criteria and review the clinical details."],
        ].map(([path, title, description]) => <div key={path} className="pv-review-path-option rounded-xl border border-white/15 bg-black/20 p-4">
          <ActionButton type="button" aria-pressed={reviewPath === path} aria-controls="pv-review-path-content" aria-describedby={`pv-review-path-${path}-description`} disabled={!!busy || draftSaving} onClick={() => chooseReviewPath(path)} className="pv-review-path-button rounded-xl bg-white px-4 py-2.5 text-left text-sm font-medium text-black disabled:opacity-40">{title}</ActionButton>
          <p id={`pv-review-path-${path}-description`} className="mt-3 text-xs leading-5 text-white/45">{description}</p>
        </div>)}
      </div>
    </Card> : null}
    <div id="pv-review-path-content" className="space-y-5">
    {canReview && ["health", "close"].includes(reviewPath) ? <Card title={reviewPath === "health" ? "Health Experience reclassification" : "Close as Not Reportable"} subtitle={reviewPath === "health" ? "Record the non-AE safety observation and why this pathway applies. Original detection evidence is retained." : "Document why the available source supports a non-reportable disposition. The mention and review remain in history."}>
      {reviewPath === "health" ? <fieldset><legend className="text-xs font-medium text-white/55">Health Experience classification</legend><div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{HEALTH_EXPERIENCE_CLASSIFICATIONS.map(classification => <label key={classification} className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-white/55"><input type="checkbox" checked={selectedClasses.includes(classification)} onChange={() => toggleClassification(classification)} />{label(classification)}</label>)}</div></fieldset> : null}
      <label className="mt-4 block text-xs font-medium text-white/55">Reviewer rationale (required)<textarea value={rationale} onChange={event => { setRationale(event.target.value); setReviewError(""); }} rows={4} placeholder={reviewPath === "health" ? "Explain the safety-significant observation and why it is a Health Experience rather than an AE/ADR." : "Document the source evidence supporting closure as Not Reportable."} className="mt-2 w-full rounded-xl border border-white/10 bg-black/40 px-3 py-3 text-sm text-white" /></label>
      {reviewError ? <p role="alert" className="mt-3 text-xs text-amber-300">{reviewError}</p> : null}
      <ActionButton type="button" disabled={!!busy || draftSaving || !rationale.trim() || (reviewPath === "health" && !selectedClasses.some(value => HEALTH_EXPERIENCE_CLASSIFICATIONS.includes(value)))} onClick={() => review(reviewPath === "health" ? "reclassify_health_experience" : "close_not_relevant", false)} className="mt-4 rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black disabled:opacity-40">{reviewPath === "health" ? "Save Health Experience reclassification" : "Confirm close as Not Reportable"}</ActionButton>
    </Card> : null}
    {canReview && reviewPath === "structured" ? (
      <Card title="Structured human review" subtitle="Assess available evidence and save unfinished work. Complete ICSR approval still requires all four minimum criteria.">
        <MinimumCriteriaSummary product={productMention} event={healthExperience} patient={patientCriterion} reporter={reporterCriterion} />
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <DecisionSelect labelText="Does the content mention or reasonably imply a sponsor product?" value={productMention} onChange={value=>{setProductMention(value);setCasePreview(null);setCompletionAttested(false);}} />
          <DecisionSelect labelText="Does it describe a health experience or potential special situation?" value={healthExperience} onChange={value=>{setHealthExperience(value);setCasePreview(null);setCompletionAttested(false);}} />
        </div>
        <div className="mt-5"><E2dCaseAssessment value={e2dReview} onChange={value=>{setE2dReview(value);setCasePreview(null);setCompletionAttested(false);}} patientCriterion={patientCriterion} reporterCriterion={reporterCriterion} patientEvidenceConfirmed={patientEvidenceConfirmed} onPatientEvidenceConfirmed={value=>{setPatientEvidenceConfirmed(value);setCasePreview(null);setCompletionAttested(false);}} /></div>
        <label className="mt-5 block text-sm text-white/65">Initial / Follow-up<select aria-label="Initial or Follow-up" value={initialFollowUp} onChange={e=>{setInitialFollowUp(e.target.value);setCasePreview(null);setCompletionAttested(false);}} className="ml-3 rounded-lg border border-white/20 bg-black p-2"><option>Initial</option><option>Follow-up</option></select></label>
        <p className="mt-2 text-xs text-white/40">Enter separate products and events on separate lines. Report origin (spontaneous/solicited) is separate from Initial/Follow-up.</p>
        <div className="mt-5"><PvOntologyReview value={ontologyReview} onChange={value=>{setOntologyReview(value);setCasePreview(null);setCompletionAttested(false);}} /></div>
        <PvStructuredClinicalFields initialReviewedFields={reviewedFields} recordId={record.id} onChange={(path,field)=>{setReviewedFields(current=>({...current,[path]:field}));setCasePreview(null);setCompletionAttested(false);}}/>
        <div className="mt-5 grid gap-5 xl:grid-cols-2">
          <div>
            <p className="text-xs font-medium text-white/55"><FieldLabel labelText="Classification" /></p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">{CLASSIFICATIONS.map((classification) => <label key={classification} className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white/55"><input type="checkbox" checked={selectedClasses.includes(classification)} onChange={() => toggleClassification(classification)} />{label(classification)}</label>)}</div>
          </div>
          <div>
            <label className="text-xs font-medium text-white/55"><FieldLabel labelText="Reviewer rationale" /></label>
            <FormField label="Document the source evidence and reasoning support"><textarea value={rationale} onChange={(event) => { setRationale(event.target.value);setCasePreview(null);setCompletionAttested(false); if (reviewError) setReviewError(""); }} rows={6} placeholder="Document the source evidence and reasoning supporting the final decision." className="mt-2 w-full rounded-xl border border-white/10 bg-black/40 px-3 py-3 text-sm text-white outline-none" /></FormField>
            {reviewError ? <p role="alert" className="mt-2 text-xs text-amber-300">{reviewError}</p> : <p className="mt-2 text-[11px] text-white/30">A rationale and at least one classification are required for escalation.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <div className="w-full rounded-xl border border-cyan-300/20 p-3"><p className="text-xs text-white/60">Incomplete observations and special situations can be forwarded for sponsor assessment without asserting complete ICSR criteria. Existing clock policies remain unchanged. Nothing is sent by this action.</p><label className="mt-2 block text-xs text-white/60">Follow-up owner<input value={followUpOwner} onChange={(e) => setFollowUpOwner(e.target.value)} className="mt-1 block rounded-lg bg-black/40 p-2 text-white" /></label><label className="mt-2 block text-xs text-white/60">Follow-up due date<input type="datetime-local" value={followUpDueAt} onChange={(e) => setFollowUpDueAt(e.target.value)} className="mt-1 block rounded-lg bg-black/40 p-2 text-white" /></label><ActionButton type="button" disabled={draftSaving || !!busy || !followUpOwner.trim() || !followUpDueAt} onClick={() => review("forward_observation", true)} className="mt-3 rounded-lg border border-cyan-300/30 px-3 py-2 text-sm text-cyan-200 disabled:opacity-40">Forward observation for sponsor assessment</ActionButton></div><ActionButton type="button" disabled={draftSaving || !!busy} onClick={() => review("escalate")} className="cursor-pointer rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black disabled:cursor-not-allowed disabled:opacity-40">{busy === "review:escalate" ? "Saving…" : "Review case summary"}</ActionButton>
              <ActionButton type="button" disabled={draftSaving || !!busy} onClick={saveScreeningDraft} className="cursor-pointer rounded-xl border border-white/10 px-4 py-2.5 text-sm text-white/60 disabled:opacity-40">{draftSaving ? "Saving draft…" : "Save incomplete assessment"}</ActionButton>
            </div>
          </div>
        </div>
      </Card>
    ) : null}

    {canReview && reviewPath && reviewPath !== "structured" ? <ActionButton type="button" disabled={draftSaving || !!busy} onClick={saveScreeningDraft} className="rounded-xl border border-white/15 px-4 py-2.5 text-sm text-white/65 disabled:opacity-40">{draftSaving ? "Saving draft…" : "Save incomplete assessment"}</ActionButton> : null}
    {canReview && reviewPath ? <div aria-label="Assessment save status" className="space-y-2">
      {draftNotice ? <p role="status" className="text-sm text-cyan-100">{draftNotice}</p> : null}
      {draftError ? <p role="alert" className="text-sm text-amber-200">{draftError}</p> : null}
      {screeningDraftFingerprint(screeningFields()) !== savedScreeningJson ? <p className="text-xs text-white/45">Assessment changes have not been saved.</p> : null}
    </div> : null}
    </div>
    {canReview && reviewPath === "structured" && casePreview ? <section aria-label="Structured Review completion" className="as-card rounded-xl border border-cyan-300/30 p-5"><h3 className="font-semibold text-white">Complete Structured Review</h3><p className="mt-2 text-sm text-white/55">Inspect the complete case summary, source evidence and missing information. Make corrections in Structured Review above, then prepare a fresh summary. Completion enables email composition; it does not send.</p><label className="mt-3 block text-sm text-white/70">Case summary<textarea readOnly rows={20} className="mt-2 w-full rounded-xl border border-white/20 bg-black/40 p-3 text-sm text-white" value={casePreview.text}/></label><label className="mt-3 flex items-start gap-2 text-sm text-white/70"><input type="checkbox" checked={completionAttested} onChange={e=>setCompletionAttested(e.target.checked)}/>I reviewed all case details, source evidence, the narrative and explicit missing information, and approve this case for the R3 email queue.</label><ActionButton type="button" disabled={!completionAttested||draftSaving||!!busy} onClick={()=>review("escalate",true,true)} className="mt-4 rounded-xl bg-cyan-100 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-40">Complete Structured Review & add to email queue</ActionButton>{reviewError?<p role="alert" className="mt-2 text-amber-200">{reviewError}</p>:null}</section>:null}
    {record.status === "ready_for_transfer" ? <Card title="Review completed" subtitle={reviews[0]?.decision === "forward_observation" ? "Incomplete observation retained for sponsor assessment. It is excluded from complete ICSR email approval; no notification was sent." : "Compose and send notifications from Reviewed Cases & Email. Review completion does not send an email."} /> : null}
    {record.status === "ready_for_transfer" && reviews[0]?.decision === "forward_observation" ? <Card title="Incomplete observation handoff" subtitle="Prepare a controlled manual package for assessment. This does not send an email or record sponsor receipt."><p className="text-sm text-white/65">Follow-up owner: {record.follow_up_owner} · Due: {formatDate(record.follow_up_due_at)}</p><label className="mt-3 block text-xs text-white/60">Assessment destination reference<input value={observationDestination} onChange={e=>setObservationDestination(e.target.value)} className="mt-1 block rounded-lg bg-black/40 p-2 text-white" /></label><ActionButton type="button" disabled={!!busy || !observationDestination.trim()} onClick={async()=>{const result=await onMutate(`/api/pv/records/${record.id}`,{method:"PATCH",payload:{action:"prepare_observation",destination:observationDestination}},"observation:package","Manual observation package prepared. Nothing was sent.",{refresh:false});if(result)setObservationPackage(result.transfer);}} className="mt-3 rounded-lg bg-white px-3 py-2 text-sm text-black disabled:opacity-40">Prepare observation package</ActionButton>{observationPackage ? <div className="mt-3"><p role="status" className="text-sm text-cyan-100">Queued manual package · {observationPackage.id} · No dispatch or sponsor receipt recorded.</p><DownloadLink href={`/api/pv/transfers/${observationPackage.id}/export`} download className="mt-2 inline-block text-sm text-cyan-200">Download incomplete observation package</DownloadLink></div> : null}</Card> : null}
    <details className="group rounded-2xl border border-white/10 bg-white/[0.02]">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-sm font-medium text-white/70 marker:hidden">
        <span><span className="block">History &amp; Audit</span><span className="mt-1 block text-xs font-normal text-white/30">The complete review, transfer, and provenance ledger for this record.</span></span>
        <span aria-hidden="true" className="text-lg text-white/35 transition-transform group-open:rotate-45">+</span>
      </summary>
      <div className="border-t border-white/10 p-5">
        <div className="mb-4 flex flex-wrap gap-2" role="tablist" onKeyDown={handleTabKeys} aria-label="History and audit views">
          <ActionButton type="button" role="tab" aria-selected={historyView === "history"} onClick={() => setHistoryView("history")} className={`cursor-pointer rounded-lg border px-3 py-2 text-xs ${historyView === "history" ? "border-cyan-300/30 bg-cyan-300/10 text-cyan-200" : "border-white/10 text-white/45"}`}>Record history</ActionButton>
          <ActionButton type="button" role="tab" aria-selected={historyView === "audit"} onClick={() => setHistoryView("audit")} className={`cursor-pointer rounded-lg border px-3 py-2 text-xs ${historyView === "audit" ? "border-cyan-300/30 bg-cyan-300/10 text-cyan-200" : "border-white/10 text-white/45"}`}>Audit details</ActionButton>
        </div>
        {historyView === "history" ? <div role="tabpanel" className="space-y-2">{[...reviews.map((item) => ({ id: item.id, title: `Review: ${label(item.decision)}`, at: item.reviewed_at, detail: item.rationale })), ...transfers.map((item) => ({ id: item.id, title: `Transfer: ${label(item.status)}`, at: item.transferred_at || item.created_at, detail: `${item.transfer_method} to ${item.destination}` }))].sort((a, b) => new Date(b.at) - new Date(a.at)).map((item) => <div key={item.id} className="as-inset rounded-xl border border-white/10 bg-black/30 p-3"><div className="flex justify-between gap-3"><p className="text-xs font-medium text-white/65">{item.title}</p><p className="text-[11px] text-white/25">{formatDate(item.at)}</p></div><p className="mt-1 text-xs leading-5 text-white/35">{item.detail}</p></div>)}</div> : <div role="tabpanel" className="space-y-2">{audit.map((event) => <div key={event.id} className="as-inset rounded-xl border border-white/10 bg-black/30 p-3"><div className="flex justify-between"><p className="text-xs text-white/65">{label(event.action)}</p><ToneBadge>{event.outcome}</ToneBadge></div><p className="mt-2 text-[10px] text-white/25">Actor {event.actor_id} · {formatDate(event.occurred_at)}</p><p className="mt-1 break-all text-[9px] text-white/15">{event.event_hash}</p></div>)}</div>}
      </div>
    </details>
  </div>;
}

function MinimumCriteriaSummary({ product, event, patient, reporter }) {
  const criteria = [
    ["Suspect product", product],
    ["AE/ADR or observation", event],
    ["Identifiable patient", patient],
    ["Identifiable reporter", reporter],
  ];
  return <section aria-label="Minimum ICSR criteria status" className="as-card rounded-2xl border border-cyan-400/15 bg-cyan-400/[0.04] p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-xs font-semibold text-cyan-100/75">Four minimum ICSR criteria</h3><p className="mt-1 text-xs leading-5 text-white/35">All four must be Yes before reportability can be confirmed and Day Zero can start.</p></div><ToneBadge tone={criteria.every(([, status]) => status === "yes") ? "healthy" : "approaching"}>{criteria.filter(([, status]) => status === "yes").length} of 4 confirmed</ToneBadge></div><div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{criteria.map(([criterion, status]) => <div key={criterion} className="as-inset rounded-xl border border-white/10 bg-black/30 p-3"><p className="text-[11px] text-white/40">{criterion}</p><div className="mt-2"><ToneBadge tone={status === "yes" ? "healthy" : status === "no" ? "breached" : "approaching"}>{label(status)}</ToneBadge></div></div>)}</div></section>;
}

function DecisionSelect({ labelText, value, onChange }) { return <fieldset><legend className="text-xs font-medium text-white/55"><FieldLabel labelText={labelText} /></legend><div className="mt-2 flex gap-2">{["yes", "no", "unclear"].map((option) => <label key={option} className={`cursor-pointer rounded-lg border px-3 py-2 text-xs ${value === option ? "border-white bg-white text-black" : "border-white/10 text-white/50"}`}><input className="sr-only" type="radio" value={option} checked={value === option} onChange={() => onChange(option)} />{label(option)}</label>)}</div></fieldset>; }

function PvOntologyReview({ value, onChange }) {
  function field(key) { return { value: value[key], onChange: (event) => onChange((current) => ({ ...current, [key]: event.target.value })) }; }
  const causalityLanguageOptions = AE_ONTOLOGY_OPTIONS.causalityLanguage.includes(value.causalityLanguage)
    ? AE_ONTOLOGY_OPTIONS.causalityLanguage
    : [...AE_ONTOLOGY_OPTIONS.causalityLanguage, value.causalityLanguage];
  return <section className="as-card rounded-2xl border border-cyan-400/15 bg-cyan-400/[0.04] p-4"><h3 className="text-xs font-semibold text-cyan-100/75">Adverse-event assessment</h3><p className="mt-1 text-xs leading-5 text-white/35">Confirm the sponsor-ready safety facts against the verbatim and applicable reference label. AskSocial derives the causality category from the selected source language.</p><div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4"><OntologyText labelText="Product / procedure" {...field("productProcedure")} /><OntologyText labelText="Adverse event" {...field("adverseEvent")} /><OntologySelect labelText="Seriousness" options={AE_ONTOLOGY_OPTIONS.seriousness} {...field("seriousness")} /><OntologySelect labelText="Outcome" options={AE_ONTOLOGY_OPTIONS.outcome} {...field("outcome")} /><OntologySelect labelText="Time to onset" options={AE_ONTOLOGY_OPTIONS.timeToOnset} {...field("timeToOnset")} /><OntologyText labelText="Onset detail" {...field("timeToOnsetDetail")} /><OntologySelect labelText="Severity" options={AE_ONTOLOGY_OPTIONS.severity} {...field("severity")} /><OntologySelect labelText="Unexpectedness" options={AE_ONTOLOGY_OPTIONS.unexpectedness} {...field("unexpectedness")} /><OntologySelect labelText="Causality language" options={causalityLanguageOptions} emptyLabel="Not stated / unclear" {...field("causalityLanguage")} /></div></section>;
}

function E2dCaseAssessment({ value, onChange, patientCriterion, reporterCriterion, patientEvidenceConfirmed, onPatientEvidenceConfirmed }) {
  const seriousnessCriteria = seriousnessReviewOptions(value.seriousnessCriteria);
  function field(key) { return { value: value[key], onChange: (event) => onChange((current) => ({ ...current, [key]: event.target.value })) }; }
  function toggleCriterion(criterion) {
    onChange((current) => ({
      ...current,
      seriousnessCriteria: current.seriousnessCriteria.includes(criterion)
        ? current.seriousnessCriteria.filter((item) => item !== criterion)
        : [...current.seriousnessCriteria, criterion],
    }));
  }
  function togglePatientCharacteristic(characteristic) {
    onChange((current) => ({
      ...current,
      patientCharacteristicTypes: current.patientCharacteristicTypes.includes(characteristic)
        ? current.patientCharacteristicTypes.filter((item) => item !== characteristic)
        : [...current.patientCharacteristicTypes, characteristic],
    }));
  }
  return <section className="as-card rounded-2xl border border-violet-400/15 bg-violet-400/[0.04] p-4">
    <h3 className="text-xs font-semibold text-violet-100/75">ICH E2D(R1) identifiability gate</h3>
    <p className="mt-1 text-xs leading-5 text-white/35">Complete the three numbered patient inputs below. The criterion becomes Yes only when the event is tied to one specific patient, at least one controlled ICH characteristic is selected, and supporting source evidence is documented.</p>

    <div className="as-inset mt-4 rounded-2xl border border-violet-300/15 bg-black/20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold text-white/70">Patient identifiability · required</p><p className="mt-1 text-[11px] text-white/35">Do not use a digital handle or an aggregate patient statement as the patient identifier.</p></div><ToneBadge tone={patientCriterion === "yes" ? "healthy" : patientCriterion === "no" ? "breached" : "approaching"}>Criterion: {label(patientCriterion)}</ToneBadge></div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div><p className="mb-1 text-[10px] font-semibold text-violet-200/55">1 · One specific patient</p><OntologySelect labelText="Patient association (required)" options={["unclear", "specific_patient", "aggregate_patients"]} {...field("patientAssociation")} /></div>
        <div className="as-inset rounded-xl border border-white/10 bg-black/30 px-3 py-2.5"><p className="text-xs font-medium text-white/55"><FieldLabel labelText="Identifiable patient criterion" /></p><div className="mt-2"><ToneBadge tone={patientCriterion === "yes" ? "healthy" : patientCriterion === "no" ? "breached" : "approaching"}>{label(patientCriterion)}</ToneBadge></div><p className="mt-2 text-[10px] leading-4 text-white/30">Yes requires all three numbered patient inputs. This is independently revalidated by the server before escalation.</p></div>
      </div>
      <fieldset aria-required="true" className="mt-4"><legend className="text-xs font-medium text-white/55"><span className="mb-1 block text-[10px] font-semibold text-violet-200/55">2 · Controlled ICH characteristic</span><FieldLabel labelText="ICH qualifying patient characteristic (select at least one)" /></legend><div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{PATIENT_CHARACTERISTIC_TYPES.map((characteristic) => <label key={characteristic} className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white/55"><input type="checkbox" checked={value.patientCharacteristicTypes.includes(characteristic)} onChange={() => togglePatientCharacteristic(characteristic)} />{label(characteristic)}</label>)}</div></fieldset>
      <div className="mt-4"><p className="mb-1 text-[10px] font-semibold text-violet-200/55">3 · Supporting evidence</p><E2dTextArea required labelText="Patient supporting evidence (required)" {...field("patientIdentifierBasis")} placeholder="Quote the source text or precisely document the retained evidence linking the selected characteristic to this patient." /></div>
      <label className={`mt-4 flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-xs leading-5 ${patientEvidenceConfirmed ? "border-emerald-400/25 bg-emerald-400/[0.06] text-emerald-100/75" : "border-amber-400/20 bg-amber-400/[0.04] text-white/55"}`}><input type="checkbox" checked={patientEvidenceConfirmed} onChange={(event) => onPatientEvidenceConfirmed(event.target.checked)} className="mt-0.5 size-4 cursor-pointer accent-emerald-300" /><span><span className="font-medium"><FieldLabel labelText="Reviewer patient-evidence confirmation" /></span><span className="mt-1 block text-[11px] text-white/35">I verified that the AE/ADR is tied to one specific patient, that at least one selected ICH characteristic is supported, and that the evidence above is present in the retained source.</span></span></label>
    </div>

    <div className="as-inset mt-4 rounded-2xl border border-white/10 bg-black/20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold text-white/70">Reporter identifiability · required</p><p className="mt-1 text-[11px] text-white/35">Confirm a real, first-hand reporter and document how that was verified.</p></div><ToneBadge tone={reporterCriterion === "yes" ? "healthy" : reporterCriterion === "no" ? "breached" : "approaching"}>Criterion: {label(reporterCriterion)}</ToneBadge></div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <OntologySelect labelText="Reporter knowledge of the event (required)" options={["unclear", "self_report", "first_hand_other", "second_hand"]} {...field("reporterRelationship")} />
        <OntologySelect labelText="Reporter existence verification (required)" options={["not_established", "characteristics_detected", "verified", "anonymous_verified"]} {...field("reporterExistenceStatus")} />
        <OntologyText labelText="Reporter qualifying characteristic or anonymous status" {...field("reporterIdentifierBasis")} />
        <OntologyText labelText="Reporter verification evidence (required)" {...field("reporterVerificationEvidence")} />
      </div>
    </div>

    <details className="group mt-4 rounded-2xl border border-white/10 bg-black/20">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-xs font-medium text-white/60 marker:hidden"><span>PV follow-up, seriousness, and duplicate checks</span><span aria-hidden="true" className="text-lg text-white/30 transition-transform group-open:rotate-45">+</span></summary>
      <div className="border-t border-white/10 p-4">
        <fieldset><legend className="text-xs font-medium text-white/55"><FieldLabel labelText="Seriousness criteria (select every criterion supported by the source)" /></legend><div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{seriousnessCriteria.map((criterion) => <label key={criterion} className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white/55"><input type="checkbox" checked={value.seriousnessCriteria.includes(criterion)} onChange={() => toggleCriterion(criterion)} />{label(criterion)}</label>)}</div></fieldset>
        <div className="mt-4 grid gap-3 md:grid-cols-2"><OntologySelect labelText="Duplicate assessment" options={["not_checked", "no_match", "potential_duplicate", "confirmed_duplicate"]} {...field("duplicateStatus")} /><OntologyText labelText="Duplicate / linked-case reference" {...field("duplicateReference")} /><E2dTextArea labelText="Targeted follow-up questions" {...field("followUpQuestions")} placeholder="Document only the missing information that should be requested where follow-up is permissible and feasible." className="md:col-span-2" /></div>
      </div>
    </details>
  </section>;
}

function OntologyText({ labelText, value, onChange }) { return <label className="text-xs text-white/40"><FieldLabel labelText={labelText} /><textarea rows={2} value={value} onChange={onChange} className="mt-1.5 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white" /></label>; }
function OntologySelect({ labelText, options, value, onChange, emptyLabel = "Unclear" }) {
  const choices = options.includes("not_applicable") ? options : [...options, "not_applicable"];
  return <label className="text-xs text-white/40"><FieldLabel labelText={labelText} /><select value={value} onChange={onChange} className="mt-1.5 w-full cursor-pointer rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white">{choices.map((option) => <option key={option || "empty"} value={option}>{option === "not_applicable" ? "N/A" : option ? label(option) : emptyLabel}</option>)}</select></label>;
}
function E2dTextArea({ labelText, value, onChange, placeholder, className = "", required = false }) { return <label className={`text-xs text-white/40 ${className}`}><FieldLabel labelText={labelText} /><textarea value={value} onChange={onChange} rows={3} placeholder={placeholder} required={required} aria-required={required || undefined} className="mt-1.5 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white" /></label>; }

function StructuredReview({ selected, busy, onMutate, onRefreshRecord, onReturnToQueue }) {
  if (!selected) return <Card title="Structured Review" subtitle="Open a mention from the Review Queue to begin a governed reportability decision."><Empty>No PV mention is currently open for structured review.</Empty></Card>;
  return <section id="pv-structured-review" className="as-card space-y-5 scroll-mt-6">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cyan-400/20 bg-cyan-400/[0.06] p-4"><div><p className="text-xs font-semibold text-cyan-200/70">Mention Review</p><p className="mt-1 text-sm text-white/45">Assess available evidence, retain incomplete work for follow-up, and complete an ICSR review only when the source supports it.</p></div><div className="flex flex-wrap gap-2"><PvReviewHowTo /><ActionButton type="button" onClick={onReturnToQueue} className="cursor-pointer rounded-xl border border-white/10 px-4 py-2.5 text-sm text-white/60">Return to Review Queue</ActionButton></div></div>

    <RecordWorkbench key={selected.record.id} detail={selected} busy={busy} onMutate={onMutate} onRefresh={() => onRefreshRecord(selected.record.id)} />
  </section>;
}

function SponsorHandoff({ therapeuticArea, qaNotRelevantCases, emailDeliveryConfigured, busy, onMutate, onOpenRecord }) {
 return <div className="space-y-5"><PvReviewedEmailQueue key={therapeuticArea} therapeuticArea={therapeuticArea} onOpenRecord={onOpenRecord}/><QaNotRelevantHandoff therapeuticArea={therapeuticArea} cases={qaNotRelevantCases} emailDeliveryConfigured={emailDeliveryConfigured} busy={busy} onMutate={onMutate}/></div>;
}

function QaNotRelevantHandoff({ therapeuticArea, cases, emailDeliveryConfigured, busy, onMutate }) {
  const [recipientEmail, setRecipientEmail] = useState("");
  const [testRecipientConfirmed, setTestRecipientConfirmed] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deliveryNotice, setDeliveryNotice] = useState("");
  const params = new URLSearchParams({ mode: "qa_not_relevant" });
  if (therapeuticArea) params.set("therapeuticArea", therapeuticArea);
  const exportHref = `/api/pv/sponsor-reports/export?${params.toString()}`;

  async function shareQaReport() {
    const email = recipientEmail.trim();
    const data = await onMutate(
      "/api/pv/sponsor-reports",
      { payload: { therapeuticArea, recipientEmail: email, mode: "qa_not_relevant" } },
      "sponsor-report:qa-share",
      "QA-only Not Reportable export activity recorded. No PV lifecycle status or Day Zero timestamp was changed."
    );
    setConfirmOpen(false);
    if (!data) return;
    setDeliveryNotice(data.message || (data.delivery === "provider" ? "QA email sent." : "No email was sent. The PDF was prepared for a manual email draft."));
    if (data.delivery === "provider") return;
    try {
      await downloadFile(exportHref, data.fileName || "asksocial-pv-qa-not-reportable-export-test.pdf");
    } catch (failure) {
      setDeliveryNotice(failure.message || "The QA PDF could not be downloaded. Please try again.");
      return;
    }
    const subject = encodeURIComponent(`[QA TEST - NOT FOR SUBMISSION] AskSocial PV export - ${therapeuticArea || "All topics"}`);
    const body = encodeURIComponent(`QA TEST ONLY - NOT FOR SPONSOR SUBMISSION OR REGULATORY REPORTING.\n\nThe attached AskSocial PDF contains ${data.caseCount} mention${data.caseCount === 1 ? "" : "s"} closed as Not Reportable and is being used only to validate export and handoff mechanics. The PDF has been downloaded to this device; attach it before sending.`);
    window.location.href = `mailto:${encodeURIComponent(email)}?subject=${subject}&body=${body}`;
  }

  return <Card title="QA export test · Not Reportable mentions" subtitle="Use recently closed records to validate PDF rendering and email mechanics when no four-criteria ICSR case is available. QA activity is segregated from sponsor submission and never changes lifecycle status or starts Day Zero." actions={<ToneBadge tone="approaching">QA TEST ONLY</ToneBadge>}>
    {confirmOpen ? <ModalSurface className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="Confirm Not Reportable QA handoff" onRequestClose={()=>setConfirmOpen(false)} dismissDisabled={busy==="sponsor-report:qa-share"}><div className="as-inset w-full max-w-lg rounded-3xl border border-rose-400/25 bg-[var(--as-field)] p-6 shadow-2xl"><p className="text-xs font-semibold text-rose-300">QA test · not for submission</p><h2 className="mt-2 text-xl font-semibold text-white">Share {cases.length} Not reportable QA example{cases.length === 1 ? "" : "s"}?</h2><p className="mt-3 text-sm leading-6 text-white/45">{emailDeliveryConfigured ? <>AskSocial will email a prominently labeled QA PDF to <span className="font-medium text-white/75">{recipientEmail.trim()}</span>.</> : <>Direct email is not configured. AskSocial will download the QA PDF and attempt to open a local email draft addressed to <span className="font-medium text-white/75">{recipientEmail.trim()}</span>; you must attach the PDF and send the draft yourself.</>} It will not create a sponsor transfer, change record status, or start Day Zero.</p><div className="mt-6 flex justify-end gap-3"><ActionButton type="button" onClick={() => setConfirmOpen(false)} disabled={busy === "sponsor-report:qa-share"} className="cursor-pointer rounded-xl border border-white/10 px-4 py-2.5 text-sm text-white/60 disabled:opacity-40">Cancel</ActionButton><ActionButton type="button" onClick={shareQaReport} disabled={busy === "sponsor-report:qa-share"} className="cursor-pointer rounded-xl bg-rose-100 px-4 py-2.5 text-sm font-semibold text-rose-950 disabled:opacity-40">{busy === "sponsor-report:qa-share" ? "Preparing…" : emailDeliveryConfigured ? "Send QA email" : "Download PDF & open draft"}</ActionButton></div></div></ModalSurface> : null}
    {cases.length ? <div className="space-y-4">
      <div className="as-inset rounded-xl border border-rose-400/20 bg-rose-400/[0.06] px-4 py-3 text-xs leading-5 text-rose-100/75"><strong>Non-reportable test population:</strong> the {cases.length} most recent permitted mentions closed as Not Reportable. The PDF and email are marked QA TEST ONLY and must be sent only to an internal or controlled test mailbox.</div>
      {!emailDeliveryConfigured ? <div className="as-inset rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-4 py-3 text-xs leading-5 text-amber-100/75"><strong>Direct email is not configured:</strong> AskSocial cannot send this package from staging. Sharing will download the PDF and attempt to open an email draft; you must attach the file and send it manually.</div> : null}
      {deliveryNotice ? <div role="status" className={`rounded-xl border px-4 py-3 text-xs leading-5 ${emailDeliveryConfigured ? "border-cyan-400/20 bg-cyan-400/[0.06] text-cyan-100/75" : "border-amber-400/20 bg-amber-400/[0.06] text-amber-100/75"}`}>{deliveryNotice}</div> : null}
      <div className="as-inset max-h-80 overflow-auto rounded-xl border border-white/10"><div className="as-table-scroll" role="region" aria-label="Scrollable data table" tabIndex={0}><table className="w-full min-w-[880px] text-left text-xs"><thead className="sticky top-0 bg-[var(--as-field)] text-white/35"><tr>{["Product / procedure", "Potential event", "Reviewer", "Review rationale", "Lifecycle status"].map((item) => <th key={item} className="px-3 py-3">{item}</th>)}</tr></thead><tbody>{cases.map((item) => <tr key={item.id} className="border-t border-white/[0.06] text-white/55"><td className="px-3 py-3 text-white/75">{item.record.product_name || "Unspecified"}</td><td className="px-3 py-3">{item.record.potential_event || "Unspecified"}</td><td className="px-3 py-3">{item.review.reviewer_id}</td><td className="max-w-[360px] px-3 py-3"><p className="line-clamp-3 leading-5">{item.review.rationale || "No rationale retained"}</p></td><td className="px-3 py-3"><ToneBadge>{label(item.record.status)}</ToneBadge></td></tr>)}</tbody></table></div></div>
      <div className="as-inset grid gap-3 rounded-xl border border-rose-400/15 bg-rose-400/[0.04] p-4 lg:grid-cols-[auto_1fr_auto] lg:items-end">
        <DownloadLink href={exportHref} download className="inline-flex cursor-pointer items-center justify-center rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-black">Create QA PDF</DownloadLink>
        <label className="text-xs text-white/40">Internal/test recipient email<input type="email" value={recipientEmail} onChange={(event) => setRecipientEmail(event.target.value)} placeholder="pv-qa@company.com" className="mt-1.5 w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /></label>
        <ActionButton type="button" onClick={() => { setDeliveryNotice(""); setConfirmOpen(true); }} disabled={!recipientEmail.trim() || !testRecipientConfirmed || busy === "sponsor-report:qa-share"} className="cursor-pointer rounded-xl border border-rose-300/30 px-4 py-2.5 text-sm font-semibold text-rose-200 disabled:cursor-not-allowed disabled:opacity-40">Share QA handoff</ActionButton>
      </div>
      <label className="flex cursor-pointer items-start gap-2 text-xs leading-5 text-white/45"><input type="checkbox" checked={testRecipientConfirmed} onChange={(event) => setTestRecipientConfirmed(event.target.checked)} className="mt-1" /><span>I confirm the recipient is an internal or controlled test mailbox and this QA package will not be used for sponsor submission or regulatory reporting.</span></label>
    </div> : <Empty>No Not Reportable reviews are available for QA export in the selected topic.</Empty>}
  </Card>;
}

function Transfers({ transfers, busy, onMutate }) {
  const [references, setReferences] = useState({});
  async function acknowledge(transfer) { await onMutate(`/api/pv/transfers/${transfer.id}`, { method: "PATCH", payload: { acknowledgmentReference: references[transfer.id] || "" } }, `ack:${transfer.id}`, "Sponsor acknowledgment recorded and linked to the transfer package."); }
  return <Card title="Sponsor Transfers" subtitle="Payloads are versioned and hash-verified; acknowledgment completes the dual-record handoff loop.">{transfers.length ? <div className="space-y-3">{transfers.map((transfer) => <div key={transfer.id} className="rounded-xl border border-white/10 bg-black/30 p-4"><div className="flex flex-wrap items-start justify-between gap-4"><div><div className="flex items-center gap-2"><p className="text-sm font-medium text-white/75">{transfer.pv_records?.product_name || "PV record"} · {transfer.pv_records?.potential_event || "Potential event"}</p><ToneBadge tone={transfer.status === "acknowledged" ? "complete" : transfer.status === "failed" ? "breached" : "approaching"}>{label(transfer.status)}</ToneBadge></div><p className="mt-2 text-xs text-white/35">{label(transfer.transfer_method)} to {transfer.destination} · {formatDate(transfer.transferred_at || transfer.created_at)}</p><p className="mt-2 break-all text-[10px] text-white/20">Payload hash {transfer.payload_hash}</p></div>{transfer.status === "delivered" ? <div className="flex gap-2"><FormField label="Sponsor acknowledgment ID"><input value={references[transfer.id] || ""} onChange={(event) => setReferences((current) => ({ ...current, [transfer.id]: event.target.value }))} placeholder="Sponsor acknowledgment ID" className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white" /></FormField><ActionButton type="button" onClick={() => acknowledge(transfer)} disabled={busy === `ack:${transfer.id}` || !(references[transfer.id] || "").trim()} className="rounded-lg bg-white px-3 py-2 text-xs font-medium text-black disabled:opacity-40">Acknowledge</ActionButton></div> : null}</div></div>)}</div> : <Empty>No sponsor transfer packages have been created.</Empty>}</Card>;
}

function Reconciliation({ runs, busy, onMutate }) {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const bounds = useMemo(() => { const start = new Date(`${month}-01T00:00:00.000Z`); const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0, 23, 59, 59, 999)); return { start: start.toISOString(), end: end.toISOString() }; }, [month]);
  return <div className="space-y-5"><Card title="Monthly reconciliation" subtitle="Compare detected and reviewed records against transfers, acknowledgments, screening runs, and nil returns." actions={<ToneBadge tone="complete">Objective: zero unexplained records</ToneBadge>}><div className="flex flex-wrap items-end gap-3"><label className="text-xs text-white/45">Reconciliation month<input type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="mt-2 block rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white" /></label><ActionButton type="button" onClick={() => onMutate("/api/pv/reconciliation", { payload: { periodStart: bounds.start, periodEnd: bounds.end } }, "reconcile", "Reconciliation completed and exceptions were retained for resolution.")} disabled={busy === "reconcile"} className="rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black disabled:opacity-40">{busy === "reconcile" ? "Reconciling…" : "Run reconciliation"}</ActionButton></div></Card><Card title="Reconciliation history">{runs.length ? <div className="grid gap-3 md:grid-cols-2">{runs.map((run) => <div key={run.id} className="as-inset rounded-xl border border-white/10 bg-black/30 p-4"><div className="flex justify-between"><div><p className="text-sm text-white/75">{new Date(run.period_start).toLocaleDateString()} – {new Date(run.period_end).toLocaleDateString()}</p><p className="mt-1 text-xs text-white/30">Prepared by {run.prepared_by}</p></div><ToneBadge tone={run.status === "reconciled" || run.status === "approved" ? "complete" : "approaching"}>{label(run.status)}</ToneBadge></div><div className="mt-4 grid grid-cols-4 gap-2 text-center"><div><p className="text-lg text-white">{run.record_count}</p><p className="text-[10px] text-white/30">Records</p></div><div><p className="text-lg text-white">{run.transfer_count}</p><p className="text-[10px] text-white/30">Transfers</p></div><div><p className="text-lg text-white">{run.acknowledgment_count}</p><p className="text-[10px] text-white/30">Ack.</p></div><div><p className="text-lg text-white">{run.issue_count}</p><p className="text-[10px] text-white/30">Issues</p></div></div></div>)}</div> : <Empty>No reconciliation periods have been run.</Empty>}</Card></div>;
}

function SourceRegistry({ corpusRegistry, sources, screenings, busy, onMutate }) {
  const [form, setForm] = useState({ name: "", sourceType: "social", sourceUrl: "", ownershipClassification: "controlled", sponsorName: "", businessOwner: "", products: "", markets: "US", languages: "en", cadenceMinutes: 1440 });
  const [screeningSourceId, setScreeningSourceId] = useState("");
  const [itemsScreened, setItemsScreened] = useState(0);
  const [potentialRecords, setPotentialRecords] = useState(0);
  function field(key) { return { value: form[key], onChange: (event) => setForm((current) => ({ ...current, [key]: event.target.value })) }; }
  async function submit(event) { event.preventDefault(); const data = await onMutate("/api/pv/sources", { payload: { ...form, cadenceMinutes: Number(form.cadenceMinutes), products: form.products.split(",").map((item) => item.trim()).filter(Boolean), markets: form.markets.split(",").map((item) => item.trim()).filter(Boolean), languages: form.languages.split(",").map((item) => item.trim()).filter(Boolean) } }, "source", "Source added to the governed PV monitoring scope."); if (data) setForm((current) => ({ ...current, name: "", sourceUrl: "" })); }
  async function logScreeningRun(event) { event.preventDefault(); const screenedUntil = new Date().toISOString(); await onMutate("/api/pv/screenings", { payload: { sourceId: screeningSourceId, screenedFrom: new Date(Date.now() - 86400000).toISOString(), screenedUntil, itemsScreened, potentialRecords, nilReturn: potentialRecords === 0 } }, "screening", "Source screening run and nil-return status recorded."); }
  return <div className="space-y-5">{corpusRegistry ? <CorpusSourceRegistry key={corpusRegistry.revision} registry={corpusRegistry} /> : null}<Card title="Source Screening Coverage" subtitle="Operational coverage for governed sources: cadence, ownership, scope, and current monitoring status. This is separate from individual AE/ADR review status."><div className="overflow-x-auto">{sources.length ? <table className="w-full min-w-[760px] text-left text-xs"><thead className="text-white/35"><tr>{["Source", "Ownership", "Cadence", "Products", "Markets", "Status"].map((item) => <th className="px-3 py-3" key={item}>{item}</th>)}</tr></thead><tbody>{sources.map((source) => <tr key={source.id} className="border-t border-white/[0.06] text-white/55"><td className="px-3 py-3 text-white/75">{source.name}</td><td className="px-3 py-3">{label(source.ownership_classification)}</td><td className="px-3 py-3">Every {source.cadence_minutes} min</td><td className="px-3 py-3">{source.products?.join(", ") || "—"}</td><td className="px-3 py-3">{source.markets?.join(", ") || "—"}</td><td className="px-3 py-3"><ToneBadge tone={source.active ? "healthy" : "neutral"}>{source.active ? "Active" : "Inactive"}</ToneBadge></td></tr>)}</tbody></table> : <Empty>Add a governed source before recording screening runs.</Empty>}</div></Card><Card title="Log Source Screening Run" subtitle="Operations-only control for documenting a completed manual source-screening run or an explicit nil return. Automated screening runs are recorded by the system."><ActionForm onSubmit={logScreeningRun} className="grid gap-3 md:grid-cols-4"><select value={screeningSourceId} onChange={(event) => setScreeningSourceId(event.target.value)} className="cursor-pointer rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white"><option value="">Select source</option>{sources.map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}</select><FormField label="Items screened"><input type="number" min="0" value={itemsScreened} onChange={(event) => setItemsScreened(Number(event.target.value))} placeholder="Items screened" className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /><FormField label="Potential records"></FormField><input type="number" min="0" value={potentialRecords} onChange={(event) => setPotentialRecords(Number(event.target.value))} placeholder="Potential records" className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /></FormField><ActionButton disabled={!screeningSourceId || busy === "screening"} className="cursor-pointer rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black disabled:cursor-not-allowed disabled:opacity-40">{busy === "screening" ? "Recording…" : potentialRecords === 0 ? "Record nil return" : "Complete screening"}</ActionButton></ActionForm><div className="mt-5 space-y-2">{screenings.slice(0, 12).map((run) => <div key={run.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-xs"><div><p className="text-white/65">{run.pv_sources?.name || run.source_id}</p><p className="mt-1 text-white/30">{run.items_screened} screened · {run.potential_records} routed · {formatDate(run.completed_at)}</p></div><ToneBadge tone={run.status === "completed" ? "healthy" : "breached"}>{run.nil_return ? "Nil return" : label(run.status)}</ToneBadge></div>)}</div></Card><Card title="Authoritative Source Registry" subtitle="The governed answer to exactly what AskSocial agreed to monitor, for whom, where, and how often.">{sources.length ? <div className="grid gap-3 lg:grid-cols-2">{sources.map((source) => <div key={source.id} className="rounded-xl border border-white/10 bg-black/30 p-4"><div className="flex justify-between gap-3"><div><p className="text-sm font-medium text-white/75">{source.name}</p><p className="mt-1 text-xs text-white/30">{source.source_type} · {label(source.ownership_classification)}</p></div><ToneBadge tone={source.active ? "healthy" : "neutral"}>{source.active ? "Active" : "Inactive"}</ToneBadge></div><dl className="mt-4 grid grid-cols-2 gap-3 text-xs"><div><dt className="text-white/25">Sponsor</dt><dd className="mt-1 text-white/55">{source.sponsor_name || "—"}</dd></div><div><dt className="text-white/25">Business owner</dt><dd className="mt-1 text-white/55">{source.business_owner || "—"}</dd></div><div><dt className="text-white/25">Products</dt><dd className="mt-1 text-white/55">{source.products?.join(", ") || "—"}</dd></div><div><dt className="text-white/25">Cadence</dt><dd className="mt-1 text-white/55">Every {source.cadence_minutes} min</dd></div></dl></div>)}</div> : <Empty>No governed PV sources have been registered.</Empty>}</Card><Card title="Register source" subtitle="Scope changes are auditable and should be approved through sponsor governance."><ActionForm onSubmit={submit} className="grid gap-3 md:grid-cols-2 xl:grid-cols-4"><FormField label="Source name"><input {...field("name")} placeholder="Source name" required className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /><FormField label="Source URL"></FormField><input {...field("sourceUrl")} placeholder="Source URL" required className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /><FormField label="Sponsor"></FormField><input {...field("sponsorName")} placeholder="Sponsor" className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /><FormField label="Business owner"></FormField><input {...field("businessOwner")} placeholder="Business owner" className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /><FormField label="Products, comma separated"></FormField><input {...field("products")} placeholder="Products, comma separated" className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /><FormField label="Markets"></FormField><input {...field("markets")} placeholder="Markets" className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /></FormField><select {...field("ownershipClassification")} className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white"><option value="controlled">Controlled</option><option value="owned">Owned</option><option value="discovered">Discovered</option></select><label className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/40 px-3 text-xs text-white/40">Cadence <input type="number" min="1" {...field("cadenceMinutes")} className="w-24 bg-transparent text-sm text-white" /> min</label><ActionButton disabled={busy === "source"} className="rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black disabled:opacity-40">{busy === "source" ? "Registering…" : "Register source"}</ActionButton></ActionForm></Card></div>;
}

function Configuration({ therapeuticArea, libraries, concepts, busy, onMutate }) {
  const [libraryForm, setLibraryForm] = useState({ name: "", sponsorName: "", productId: "", market: "US", language: "en", detectionThreshold: 55, expectedEventTerms: "" });
  const [conceptForm, setConceptForm] = useState({ libraryId: "", category: "product", canonicalTerm: "", terms: "", exclusions: "", language: "en", market: "US", weight: 60 });
  function libraryField(key) { return { value: libraryForm[key], onChange: (event) => setLibraryForm((current) => ({ ...current, [key]: event.target.value })) }; }
  function conceptField(key) { return { value: conceptForm[key], onChange: (event) => setConceptForm((current) => ({ ...current, [key]: event.target.value })) }; }
  return <div className="space-y-5">{therapeuticArea === "Botulinum toxin" ? <Card title="Dataset synchronization" subtitle={`Synchronize the governed ${therapeuticArea} PV dataset into the current authenticated environment. Existing records are retained and duplicate source identifiers are not re-created.`}><ActionButton type="button" onClick={() => onMutate("/api/pv/corpora/botulinum-toxin", { payload: {} }, "corpus-sync", "PV dataset synchronized. AE/ADR and Health Experience Detection counts have been refreshed.")} disabled={busy === "corpus-sync"} className="cursor-pointer rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-black disabled:cursor-not-allowed disabled:opacity-40">{busy === "corpus-sync" ? "Synchronizing dataset…" : "Sync current PV dataset"}</ActionButton></Card> : null}<Card title="PV detection library" subtitle="Configured concepts trigger evaluation—not an adverse-event determination. Active libraries require controlled approval and version history.">{libraries.length ? <div className="grid gap-3 md:grid-cols-2">{libraries.map((library) => <div key={library.id} className="as-inset rounded-xl border border-white/10 bg-black/30 p-4"><div className="flex justify-between"><div><p className="text-sm text-white/75">{library.name}</p><p className="mt-1 text-xs text-white/30">{library.therapeutic_area || "Unscoped"} · {library.sponsor_name || "No sponsor"} · {library.market || "All markets"} · {library.language}</p></div><ToneBadge tone={library.status === "active" ? "healthy" : "neutral"}>{label(library.status)} v{library.version}</ToneBadge></div><div className="mt-3 flex items-center justify-between gap-3"><p className="text-xs text-white/40">Detection threshold {library.detection_threshold}/100 · {concepts.filter((concept) => concept.library_id === library.id).length} concepts · {library.expected_event_terms?.length || 0} expected label events</p>{library.status === "draft" ? <ActionButton type="button" onClick={() => onMutate("/api/pv/library", { method: "PATCH", payload: { action: "activate", libraryId: library.id } }, `activate:${library.id}`, "PV Detection Library approved and activated.")} disabled={busy === `activate:${library.id}`} className="text-xs text-cyan-300 disabled:opacity-40">Approve & activate</ActionButton> : null}</div></div>)}</div> : <Empty>Create a sponsor-specific detection library to begin configuration.</Empty>}</Card><div className="grid gap-5 xl:grid-cols-2"><Card title="Create detection library"><ActionForm onSubmit={(event) => { event.preventDefault(); onMutate("/api/pv/library", { payload: { ...libraryForm, therapeuticArea, expectedEventTerms: libraryForm.expectedEventTerms.split(",").map((item) => item.trim()).filter(Boolean), detectionThreshold: Number(libraryForm.detectionThreshold) } }, "library", "PV Detection Library created in draft status."); }} className="space-y-3"><div className="as-inset rounded-xl border border-cyan-300/15 bg-cyan-300/[0.05] px-3 py-2.5 text-xs text-cyan-100/65">Topic: {therapeuticArea}</div><Field label="Library name"><input {...libraryField("name")} placeholder="Library name" required className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /></Field><div className="grid gap-3 sm:grid-cols-2"><Field label="Sponsor"><input {...libraryField("sponsorName")} placeholder="Sponsor" className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /><Field label="Product identifier"></Field><input {...libraryField("productId")} placeholder="Product identifier" className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /><Field label="Market"></Field><input {...libraryField("market")} placeholder="Market" className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /></Field><label className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/40 px-3 text-xs text-white/40">Threshold <input type="number" min="1" max="100" {...libraryField("detectionThreshold")} className="w-16 bg-transparent text-white" /></label></div><Field label="Expected label events"><input {...libraryField("expectedEventTerms")} placeholder="Expected label events, comma separated" className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /></Field><p className="text-[11px] leading-5 text-white/30">Versioned label references support expectedness proposals. Without one, expectedness remains unclear unless explicitly described.</p><ActionButton disabled={busy === "library"} className="rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black disabled:opacity-40">Create library</ActionButton></ActionForm></Card><Card title="Add detection concept"><ActionForm onSubmit={(event) => { event.preventDefault(); onMutate("/api/pv/library", { payload: { resource: "concept", ...conceptForm, weight: Number(conceptForm.weight), terms: conceptForm.terms.split(",").map((item) => item.trim()).filter(Boolean), exclusions: conceptForm.exclusions.split(",").map((item) => item.trim()).filter(Boolean) } }, "concept", "Detection concept added with versioned provenance."); }} className="space-y-3"><Field label="detection library"><select {...conceptField("libraryId")} required className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white"><option value="">Select detection library</option>{libraries.map((library) => <option value={library.id} key={library.id}>{library.name}</option>)}</select></Field><div className="grid gap-3 sm:grid-cols-2"><select {...conceptField("category")} className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white">{["product", "adverse_experience", "severity", "treatment_change", "lack_of_efficacy", "medication_error", "overdose", "pregnancy", "misuse_abuse", "product_quality"].map((category) => <option key={category} value={category}>{label(category)}</option>)}</select><Field label="Canonical term"><input {...conceptField("canonicalTerm")} placeholder="Canonical term" required className="rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /></Field></div><Field label="Terms, synonyms, misspellings, phrases"><input {...conceptField("terms")} placeholder="Terms, synonyms, misspellings, phrases" required className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /><Field label="Exclusion phrases"></Field><input {...conceptField("exclusions")} placeholder="Exclusion phrases" className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-white" /></Field><label className="flex items-center gap-2 text-xs text-white/40">Severity weight <input type="number" min="0" max="100" {...conceptField("weight")} className="rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-white" /></label><ActionButton disabled={busy === "concept"} className="rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black disabled:opacity-40">Add concept</ActionButton></ActionForm></Card></div><Card title="Configured concepts">{concepts.length ? <div className="grid gap-2 md:grid-cols-2">{concepts.map((concept) => <div key={concept.id} className="as-inset rounded-xl border border-white/10 bg-black/30 p-3"><div className="flex justify-between"><p className="text-xs font-medium text-white/65">{concept.canonical_term}</p><ToneBadge>{label(concept.category)}</ToneBadge></div><p className="mt-2 text-xs text-white/35">{concept.terms?.join(", ")}</p>{concept.exclusions?.length ? <p className="mt-1 text-[11px] text-rose-300/50">Excludes: {concept.exclusions.join(", ")}</p> : null}</div>)}</div> : <Empty>No detection concepts configured.</Empty>}</Card></div>;
}
