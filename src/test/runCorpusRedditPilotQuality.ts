import assert from "node:assert/strict";
import { createRedditPilotProvider, REDDIT_PILOT, redditPilotInput } from "../lib/corpus-builder/acquisition/reddit";
import { runAcquisitionStep, type AcquisitionStore, type Work } from "../lib/corpus-builder/acquisition/orchestrator";
import type { ApifyTransport } from "../lib/corpus-builder/acquisition/apify";

const workspace = "31000000-0000-4000-8000-000000000001";
const attempt = "31000000-0000-4000-8000-000000000002";
const keywords = ["GLP-1", "semaglutide", "tirzepatide", "Ozempic", "Mounjaro"];
const started = "2026-12-30T10:00:00.000Z";
const finished = "2026-12-30T10:05:00.000Z";
const now = Date.parse(finished);
const input = { ...REDDIT_PILOT, correlationId: attempt, query: keywords[0] };
const buildRequest = redditPilotInput(input);
const schema = { required: [], properties: Object.fromEntries(Object.entries(buildRequest).map(([key, value]) =>
  [key, { type: Array.isArray(value) ? "array" : typeof value === "number" ? "integer" : typeof value }])) };
const base = {
  subreddit: "SyntheticTrial", createdAt: "2026-12-01T00:00:00.000Z", scrapedAt: finished,
  postId: "t3_abc", sourceInput: "GLP-1", sourceType: "search",
};
const post = { ...base, dataType: "post", id: "t3_abc", title: "Synthetic study topic",
  url: "https://old.reddit.com/r/SyntheticTrial/comments/abc/example/?tracking=ignored", body: "Synthetic post", numComments: 1 };
const comment = { ...base, dataType: "comment", id: "t1_def", parentId: "t1_unseen",
  url: "https://www.reddit.com/r/SyntheticTrial/comments/abc/example/def/", body: "Synthetic reply", score: -1 };
const prices = { post: 0.00094, comment: 0.00054, "post-with-text": 0.00145, "apify-actor-start": 0.0023 };

function fixture(mode = "success") {
  const calls: Parameters<ApifyTransport>[0][] = [];
  let rows = 2;
  const run = {
    id: "synthetic-run", actId: REDDIT_PILOT.actorId, buildId: REDDIT_PILOT.buildId,
    defaultDatasetId: "synthetic-dataset", status: "SUCCEEDED", startedAt: started,
    finishedAt: finished, usageTotalUsd: mode === "unknown-cost" ? null : 0.00429,
    chargedEventCounts: { "apify-actor-start": 1, "post-with-text": 1, comment: 1, ...(mode === "extra-cost" ? { other: 1 } : {}) },
    eventUsage: {
      "apify-actor-start": { eventTotalUsd: 0.0023 },
      "post-with-text": { eventTotalUsd: 0.00145 },
      comment: { eventTotalUsd: 0.00054 },
    },
  };
  const response = (body: unknown, headers = {}, status = 200) => ({ status, headers, body });
  const transport: ApifyTransport = async request => {
    calls.push(request);
    if (request.path.startsWith("/v2/actor-builds/")) return response({ data: {
      id: mode === "wrong-build" ? "incorrect" : REDDIT_PILOT.buildId, actId: REDDIT_PILOT.actorId,
      buildNumber: REDDIT_PILOT.build, status: "SUCCEEDED", inputSchema: schema,
    } });
    if (request.path === `/v2/acts/${REDDIT_PILOT.actorId}`) return response({ data: {
      id: REDDIT_PILOT.actorId, pricingInfos: [{
        startedAt: "2026-12-29T11:24:47.908Z", pricingModel: "PAY_PER_EVENT",
        pricingPerEvent: {
          isPPEPlatformUsagePaidByUser: mode === "unknown-pricing" ? undefined : false,
          minimalMaxTotalChargeUsd: 0,
          actorChargeEvents: Object.fromEntries(Object.entries(prices).map(([key, price]) =>
            [key, { eventTieredPricingUsd: { FREE: { tieredEventPriceUsd: price } } }])),
        },
      }],
    } });
    if (request.path === "/v2/users/me") return response({ data: {
      id: mode === "wrong-credential-account" ? "other" : "synthetic-owner", plan: { tier: "FREE" },
    } });
    if (request.method === "POST") {
      if (mode === "lost") throw new Error("Synthetic lost submission response");
      if (mode === "rejected") return response({}, {}, 400);
      return response({ data: run });
    }
    if (request.path === "/v2/actor-runs/synthetic-run") return response({ data: run });
    if (request.path.endsWith("/items")) {
      if (mode === "dataset-missing") return response({}, {}, 404);
      if (mode === "transient-page" && calls.filter(call => call.path.endsWith("/items")).length === 1) {
        return response({}, {}, 503);
      }
      const seek = String(request.query?.offset ?? 0);
      return response([post, comment], {
        "x-apify-pagination-offset": seek, "x-apify-pagination-count": "2", "x-apify-pagination-total": "2",
      });
    }
    if (request.path === "/v2/datasets/synthetic-dataset") return response({ data: {
      id: "synthetic-dataset", userId: mode === "unowned" ? "other" : "synthetic-owner",
      actId: REDDIT_PILOT.actorId, actRunId: run.id, generalAccess: "RESTRICTED", itemCount: rows,
    } });
    assert.fail("Unexpected mock endpoint");
  };
  const provider = createRedditPilotProvider({ transport, approvedActors: new Set([REDDIT_PILOT.actorId]),
    exclusiveDatasetAccountId: "synthetic-owner", sourcePolicyRef: "synthetic-only",
    retentionPolicyRef: "synthetic-retention", now: () => now });
  return { provider, calls, setRows: (count: number) => { rows = count; } };
}

function harness(mode: string) {
  const f = fixture(mode);
  const work: Work = {
    id: attempt, plan_id: attempt, provider: "apify", mapping_ref: f.provider.approval.ref,
    mapping_digest: f.provider.approval.fingerprint, normalization_version: REDDIT_PILOT.normalizationVersion,
    exclusive_dataset_required: true, platform: "reddit", query: input.query, start: input.start, end: input.end,
    max_rows: 20, cents: 20, rows: 20, offset: 0, deadline: "2027-01-07T11:00:00Z", phase: "ready",
    lease_token: "mock-lease", submitted_at: null, run_id: null, dataset_id: null, collected_at: null,
    verified_cost: null, failures: 0, cancel_requested: false, abort_sent: false,
  };
  let outcome: string | undefined;
  let busy = false;
  let readers = 0;
  let clock = now;
  const store: AcquisitionStore = {
    async claim() { if (outcome || busy) return null; busy = true; return { ...work }; },
    async cancel() { work.cancel_requested = true; },
    async openDatasetRead() { readers++; return "synthetic-reader"; },
    async closeDatasetRead() { readers--; },
    async advance(_, ...[step, data]) {
      if (step === "submit") { work.phase = "submitting"; work.submitted_at = started; return; }
      if (step === "run") { work.phase = "running"; work.run_id = data.run_id; }
      if (step === "bind") {
        assert.equal(data.dataset_expires_at, "2027-01-06T10:00:00.000Z");
        assert.equal(data.ownership?.account_id, "synthetic-owner");
        Object.assign(work, { phase: "paging", dataset_id: data.dataset_id, rows: data.total, collected_at: data.collected_at,
          verified_cost: data.cents, dataset_expires_at: data.dataset_expires_at });
      }
      if (step === "page") { assert.equal(readers, 0); work.offset += data.rows.length; }
      if (step === "finish") outcome = data.outcome;
      if (step === "review") outcome = data.code;
      if (step === "retry") work.failures++;
      busy = false;
    },
  };
  const step = () => runAcquisitionStep({ planId: attempt, workspace, store, providerFor: () => mode === "no-preflight" ? { ...f.provider, preflight: undefined } : f.provider, now: () => clock });
  const drain = async () => {
    for (let i = 0; i < 10; i++) if (await step() === "idle") return outcome;
    assert.fail("Mock lifecycle did not stop");
  };
  return { ...f, work, step, drain, advanceClock: (value: string) => { clock = Date.parse(value); } };
}

async function main() {
  for (const query of keywords) {
    const value = redditPilotInput({ ...input, query });
    assert.deepEqual(value.searches, [query]);
    assert.equal(value.maxItems, 20);
    assert.equal(value.maxItemsPerSource, 10);
    assert.equal(value.maxCommentsPerPost, 1);
    assert.equal(value.publishedAfter, "2026-12-01");
    assert.equal(value.commentsPublishedBefore, "2026-12-07");
    assert.equal(Object.hasOwn(value, "correlation"), false);
  }
  assert.throws(() => redditPilotInput({ ...input, cents: 21 }));
  assert.throws(() => redditPilotInput({ ...input, end: "2026-12-07T00:00:00Z" }));
  const { provider } = fixture();
  assert.equal(provider.normalize(post, finished, workspace, input).post_id, post.id);
  assert.equal(provider.normalize(post, finished, workspace, input).source_url,
    "https://www.reddit.com/r/SyntheticTrial/comments/abc/example/");
  const lineage = provider.normalize(comment, finished, workspace, input).lineage!;
  assert.equal(lineage.parent_id, "t1_unseen");
  assert.equal(lineage.attribution, "inherited");
  assert.equal(lineage.score, -1);
  assert.equal(lineage.comment_query_mentioned, false);
  const mention = provider.normalize({ ...comment, body: "Synthetic GLP-1 example" }, finished, workspace, input);
  assert.equal(mention.lineage?.attribution, "inherited");
  assert.equal(mention.lineage?.comment_query_mentioned, true);
  assert.equal(provider.normalize({ ...comment, body: "Synthetic GLP-10 example" }, finished, workspace, input)
    .lineage?.comment_query_mentioned, false);
  for (const malformed of [
    { ...post, id: undefined }, { ...post, createdAt: "2026-12-08T00:00:00Z" },
    { ...post, createdAt: "2026-12-01T25:00:00Z" }, { ...post, author: "unused" },
    { ...post, sourceInput: "Mounjaro" }, { ...comment, parentId: null }, { ...comment, parentId: "t3_other" },
  ]) assert.throws(() => provider.normalize(malformed, finished, workspace, input));
  for (const [mode, expected] of [
    ["success", "succeeded"], ["no-preflight", "provider"], ["wrong-build", "schema"], ["unknown-pricing", "schema"],
    ["wrong-credential-account", "schema"], ["lost", "ambiguous"], ["rejected", "ambiguous"], ["unknown-cost", "usage"],
    ["extra-cost", "usage"], ["unowned", "schema"], ["dataset-missing", "dataset_unavailable"],
    ["transient-page", "succeeded"],
  ]) {
    const run = harness(mode);
    await Promise.all([run.step(), run.step()]);
    assert.equal(await run.drain(), expected);
    const posts = run.calls.filter(call => call.method === "POST");
    assert.equal(posts.length, ["no-preflight", "wrong-build", "unknown-pricing", "wrong-credential-account"].includes(mode) ? 0 : 1);
    if (posts.length) {
      assert.equal(posts[0].query?.memory, "1024");
      assert.equal(posts[0].query?.timeout, "300");
      assert.equal(posts[0].query?.build, REDDIT_PILOT.build);
      assert.equal(posts[0].query?.maxTotalChargeUsd, "0.20");
      assert.equal(posts[0].query?.maxItems, undefined);
      assert.deepEqual(posts[0].body, buildRequest);
    }
  }
  const crash = harness("success");
  crash.work.phase = "submitting";
  crash.work.submitted_at = started;
  assert.equal(await crash.drain(), "ambiguous");
  assert.deepEqual(crash.calls, []);
  const expiry = harness("success");
  await expiry.step();
  await expiry.step();
  expiry.advanceClock("2027-01-06T10:00:00.000Z");
  assert.equal(await expiry.drain(), "dataset_unavailable");
  assert.equal(expiry.calls.some(call => call.path.includes("/datasets/")), true);
  assert.equal(expiry.calls.some(call => call.path.endsWith("/items")), false);
  const overflow = harness("success");
  overflow.setRows(21);
  assert.equal(await overflow.drain(), "limit");
  console.log("PASS Reddit pilot build, exact input, provenance, spending, ambiguous submission and expiry fixtures");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
