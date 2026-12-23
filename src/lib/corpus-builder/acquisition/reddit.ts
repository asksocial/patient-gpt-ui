import type { BuilderSource } from "../service";
import { createApifyProvider, type ApifySourceProfile, type ApifyTransport } from "./apify";
import { ProviderFailure, providerDate, validProviderId, type AcquisitionInput } from "./provider";

export const REDDIT_PILOT = Object.freeze({
  actorId: "GN42ibsBemoEnaqmD",
  build: "0.1.102",
  buildId: "KOjBBzXHJeqguoCVw",
  normalizationVersion: "reddit-pilot-v1",
  start: "2026-12-01T00:00:00.000Z",
  end: "2026-12-08T00:00:00.000Z",
  maxRows: 20,
  cents: 20,
  timeoutSeconds: 300,
  memoryMb: 1024,
  expiryDays: 7,
});

const keywords = new Set(["GLP-1", "semaglutide", "tirzepatide", "Ozempic", "Mounjaro"]);
const fields = ["dataType", "id", "url", "postId", "parentId", "title", "body", "subreddit",
  "createdAt", "scrapedAt", "score", "numComments", "sourceType", "sourceInput"] as const;
const projected = new Set<string>(fields);
const eventRates = Object.freeze({ post: 940, comment: 540, "post-with-text": 1450, "apify-actor-start": 2300 });
const pricingStartsAt = "2026-12-29T11:24:47.908Z";
const DAY = 86400000;

function invalid(): never {
  throw new ProviderFailure("schema");
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}

function date(value: unknown): string {
  const raw = providerDate(value);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(raw)) invalid();
  const iso = new Date(raw).toISOString();
  if (iso.slice(0, 19) !== raw.slice(0, 19)) invalid();
  return iso;
}

function text(value: unknown, max: number, optional = false): string | null {
  if (value == null && optional) return null;
  if (typeof value !== "string" || value.length > max || value.includes("\u0000")) invalid();
  const trimmed = value.trim();
  if (!trimmed && !optional) invalid();
  return trimmed || null;
}

const fixedInput = Object.freeze({
  commentSort: "new", includeComments: true, includeNsfw: false, maxCommentsPerPost: 1,
  maxItems: 20, maxItemsPerSource: 10, onlyNew: false, searchIncludePostDetails: true,
  searchMatchAllWords: true, searchFor: "posts", searchSort: "new", searchTime: "all",
  skipModeratorPosts: false, skipPinnedPosts: false, useFeeds: false,
});

export function redditPilotInput(input: AcquisitionInput) {
  if (!keywords.has(input.query) || date(input.start) !== REDDIT_PILOT.start || date(input.end) !== REDDIT_PILOT.end ||
    input.maxRows !== REDDIT_PILOT.maxRows || input.cents !== REDDIT_PILOT.cents) invalid();
  const after = input.start.slice(0, 10);
  const before = new Date(Date.parse(input.end) - DAY).toISOString().slice(0, 10);
  return {
    ...fixedInput, searches: [input.query],
    publishedAfter: after, publishedBefore: before, commentsPublishedAfter: after, commentsPublishedBefore: before,
    proxyConfiguration: { useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"] },
  };
}

function validateBuild(build: Record<string, unknown>) {
  if (build.id !== REDDIT_PILOT.buildId || build.actId !== REDDIT_PILOT.actorId ||
    build.buildNumber !== REDDIT_PILOT.build || build.status !== "SUCCEEDED") invalid();
  let schema: unknown = build.inputSchema;
  if (typeof schema === "string") {
    try { schema = JSON.parse(schema); } catch { invalid(); }
  }
  const definition = object(schema);
  const props = object(definition.properties);
  const input = redditPilotInput({ ...REDDIT_PILOT, query: "GLP-1", correlationId: "schema-check" });
  if (!Array.isArray(definition.required) || definition.required.some(key => !Object.hasOwn(input, key))) invalid();
  for (const [key, value] of Object.entries(input)) {
    const field = object(props[key]);
    const expected = Array.isArray(value) ? "array" : typeof value === "number" ? "integer" : typeof value;
    if (field.type !== expected && !(key.endsWith("Before") || key.endsWith("After") ?
      Array.isArray(field.type) && field.type.includes("string") : false)) invalid();
    if (Array.isArray(field.enum) && !field.enum.includes(value)) invalid();
  }
}

function microusd(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) return null;
  const scaled = value * 1e6;
  const rounded = Math.round(scaled);
  return Math.abs(scaled - rounded) < 1e-7 ? rounded : null;
}

function validatePricing(actor: Record<string, unknown>, now: number) {
  if (actor.id !== REDDIT_PILOT.actorId || !Array.isArray(actor.pricingInfos)) invalid();
  const effective = actor.pricingInfos.map(object)
    .filter(price => typeof price.startedAt === "string" && Date.parse(price.startedAt) <= now)
    .sort((a, b) => Date.parse(String(b.startedAt)) - Date.parse(String(a.startedAt)))[0];
  if (!effective || effective.pricingModel !== "PAY_PER_EVENT" || effective.startedAt !== pricingStartsAt) invalid();
  const pricing = object(effective.pricingPerEvent);
  if ((pricing.isPPEPlatformUsagePaidByUser ?? effective.isPPEPlatformUsagePaidByUser) !== false) invalid();
  const floor = microusd(pricing.minimalMaxTotalChargeUsd ?? effective.minimalMaxTotalChargeUsd);
  if (floor === null || floor > REDDIT_PILOT.cents * 10000) invalid();
  const events = object(pricing.actorChargeEvents);
  if (Object.keys(events).length !== Object.keys(eventRates).length) invalid();
  for (const [key, rate] of Object.entries(eventRates)) {
    const event = object(events[key]);
    const free = object(object(event.eventTieredPricingUsd).FREE);
    if (microusd(free.tieredEventPriceUsd) !== rate) invalid();
  }
}

function settleCost(run: Record<string, unknown>): number | null {
  const total = microusd(run.usageTotalUsd);
  if (total === null || !run.chargedEventCounts || !run.eventUsage) return null;
  const counts = object(run.chargedEventCounts);
  const events = object(run.eventUsage);
  if (counts["apify-actor-start"] !== 1 || [...Object.keys(counts), ...Object.keys(events)]
    .some(key => !Object.hasOwn(eventRates, key))) return null;
  let expected = 0;
  for (const [key, rate] of Object.entries(eventRates)) {
    const count = counts[key] ?? 0;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0 || count > 10) return null;
    const reported = events[key] == null ? 0 : microusd(object(events[key]).eventTotalUsd);
    if (reported === null || reported !== count * rate) return null;
    expected += reported;
  }
  return total === expected ? Math.ceil(total / 10000) : null;
}

function normalize(rowValue: unknown, collectedAt: string, _workspace: string, input?: AcquisitionInput): BuilderSource {
  const row = object(rowValue);
  if (!input || !keywords.has(input.query) || Object.keys(row).some(key => !projected.has(key)) ||
    row.sourceType !== "search" || row.sourceInput !== input.query) invalid();

  const kind = row.dataType;
  if (kind !== "post" && kind !== "comment") invalid();
  const id = text(row.id, 40)!;
  const root = text(row.postId, 40)!;
  const parent = text(row.parentId, 40, true);
  const community = text(row.subreddit, 40)!;
  if (!/^t3_[0-9a-z]+$/.test(root) || !/^[a-zA-Z0-9_]+$/.test(community) ||
    (kind === "post" ? id !== root || parent !== null :
      !/^t1_[0-9a-z]+$/.test(id) || !parent || parent === id ||
      (parent !== root && !/^t1_[0-9a-z]+$/.test(parent)))) invalid();

  const title = kind === "post" ? text(row.title, 500, true) : null;
  const body = text(row.body, 16000, kind === "post");
  if (!body && !title) invalid();
  const collected = date(row.scrapedAt ?? collectedAt);
  const published = date(row.createdAt);
  if (published < REDDIT_PILOT.start || published >= REDDIT_PILOT.end || published > collected ||
    collected > date(collectedAt)) invalid();

  let url: URL;
  try { url = new URL(text(row.url, 2000)!); } catch { invalid(); }
  const pathname = /^\/r\/([a-z0-9_]+)\/comments\/([a-z0-9]+)\/(?:[a-z0-9_-]+)(?:\/([a-z0-9]+))?\/?$/i.exec(url.pathname);
  if (url.protocol !== "https:" || !["reddit.com", "www.reddit.com", "old.reddit.com"].includes(url.hostname) ||
    url.port || url.username || url.password || !pathname || pathname[1].toLowerCase() !== community.toLowerCase() ||
    pathname[2] !== root.slice(3) || pathname[3] !== (kind === "comment" ? id.slice(3) : undefined)) invalid();

  const score = row.score ?? null;
  const count = row.numComments ?? null;
  const commentQueryMentioned = kind === "comment"
    ? new RegExp(`(?<![\\p{L}\\p{N}_])${input.query}(?![\\p{L}\\p{N}_])`, "iu").test(body!)
    : null;
  if ((score !== null && (typeof score !== "number" || !Number.isSafeInteger(score))) ||
    (count !== null && (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0))) invalid();
  return {
    post_id: id, content: (body ?? title)!, source_url: "https://www.reddit.com" + url.pathname.replace(/\/?$/, "/"),
    published_at: published, collected_at: collected, engagement: count as number | null,
    match_kind: "returned" as const,
    lineage: { kind, root_id: root, parent_id: parent, community: community.toLowerCase(),
      title, score: score as number | null, comment_query_mentioned: commentQueryMentioned, attribution: kind === "post" ? "search_result" as const : "inherited" as const },
  };
}

/** Explicitly injected transport. The application registers no Reddit provider by default. */
export function createRedditPilotProvider(options: {
  transport: ApifyTransport;
  approvedActors: ReadonlySet<string>;
  exclusiveDatasetAccountId: string;
  sourcePolicyRef: string;
  retentionPolicyRef: string;
  now?: () => number;
}) {
  if (!validProviderId(options.exclusiveDatasetAccountId)) invalid();
  const profile: ApifySourceProfile = {
    normalizationVersion: REDDIT_PILOT.normalizationVersion,
    memoryMb: REDDIT_PILOT.memoryMb, fields,
    policy: { ...REDDIT_PILOT, fixedInput, keywords: [...keywords], eventRates, pricingStartsAt },
    input: redditPilotInput, validateBuild,
    validatePricing: actor => validatePricing(actor, (options.now ?? Date.now)()),
    validateAccount: account => {
      if (account.id !== options.exclusiveDatasetAccountId || object(account.plan).tier !== "FREE") invalid();
    },
    settleCost,
    expiresAt: run => new Date(Date.parse(date(run.startedAt)) + REDDIT_PILOT.expiryDays * DAY).toISOString(),
    normalize,
  };
  return createApifyProvider({
    ref: "reddit-pilot", version: 1, actorId: REDDIT_PILOT.actorId,
    build: REDDIT_PILOT.build, buildId: REDDIT_PILOT.buildId,
    timeoutSeconds: REDDIT_PILOT.timeoutSeconds, platform: "reddit",
    exclusiveDatasetAccountId: options.exclusiveDatasetAccountId,
    sourcePolicyRef: options.sourcePolicyRef, retentionPolicyRef: options.retentionPolicyRef,
  }, options, profile);
}
