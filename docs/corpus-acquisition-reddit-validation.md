# Gate 2C synthetic validation

**PASS for isolated synthetic validation.** The test run used only synthetic Reddit records, fixtures, and disposable local databases. Public Apify metadata was read without credentials. There were no live Actor runs, charged requests, hosted migrations, deployments, or provider deletion requests.

| Check | Result |
| --- | --- |
| Reddit adapter and orchestrator | Passed pinned identity and mismatch, input shape, 300-second timeout, 1024 MB memory, per-attempt provider cap, unavailable pricing, mismatched credential account, inconsistent billing, explicit ambiguous response and restart holds, duplicate delivery, malformed rows, lineage and literal comment mentions, date boundaries, interrupted paging, ownership, missing datasets, expiry, and overflow. |
| Existing Corpus Builder and Gate 2A fixture suites | Passed default-off feature gating, administrator authorization, identity binding, recovery, budget holds, cancellation, callback verification, and safe errors. |
| Two fresh PostgreSQL 17.12 / PostgREST 16.6 profiles | Passed Gate 1B, 2A and 2B exercises plus the Reddit pilot. Five independently attributed attempts reserved a total of 100 cents, replayed idempotently, and produced ten observations from two unique records and three revisions. Concurrent claims had one winner. Source expiry removed comment lineage and invalidated the dependent frozen version. These profiles also compared the existing Evidence Integrity and PV DB contracts across the migration. |
| Scoped TypeScript and ESLint | Passed for the connector, Reddit adapter, Corpus Builder service contract and tests. The separately managed provisioning app dependency was outside this checkout's app validation. |
| Existing application regressions | Evidence Integrity security and privacy, Strategic Intelligence, Continuous Intelligence, workspace management, provisioning, PV Compliance, 41 E2B(R3) cases, and isolated ODCS/PV operations/identification passed against the unchanged primary application. |

Both database profiles had schema fingerprint `2746f13a8dea310b0e07dcd306239fd43bc04d991af160961a30f14a11f4ed4e`, Reddit frame fingerprint `3f3d1dc3d8182b2e4f38607ece93897906c85262c1972574f25f35add52496b1`, and Reddit manifest fingerprint `bd2af64142d513694d7ee3a3c4cb3d7e9badd89fcd1c632ebfa67b174ffcc644`. The lab's synthetic collection time is fixed to the common UTC test day, so Reddit corpus fingerprints are compared within the two runs. The earlier foundation and connector fingerprints remained unchanged. Migration `20261230000001` has SHA-256 `d7e4c74241b048b9b3f3199fe410108c0fe352c37031991cc8f4f7f3665b788d`.

Reproduce with:

```sh
node --import tsx src/test/runCorpusRedditPilotQuality.ts
node --import tsx src/test/runCorpusAcquisitionQuality.ts
node --import tsx src/test/runCorpusBuilderFoundationQuality.ts
python3 scripts/test-corpus-reddit.py --pg-bin <PostgreSQL-17-bin> --postgrest <PostgREST-binary>
```

Not tested against the provider or a hosted environment: actual build-specific output, the chosen account’s tier and charge coverage, bill timing, provider expiry, authenticated public data access, and hosted credential, provisioning, and tenant isolation. Source-use and retention approvals remain [Gate 2D conditions](corpus-acquisition-reddit-live-pilot-readiness.md).
