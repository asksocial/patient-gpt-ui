# Gate 2D-B — staged GLP-1 dispatch

**PASS for isolated synthetic validation. Live acquisition remains blocked.**

Gate 2D-B starts from `5e24aee58b966333da6c0ca1cb2acad8977fc603` on `codex/corpus-acquisition-retention`. The new additive migration is `20261230000002_corpus_pilot_approval_barrier.sql` with SHA-256 `35f487a5de2ec8d4e32c638171f043ec4b7087b3b4ce61c2671eeebec4139a78`. Gate 2A–2C migrations are unchanged. No version collision appeared in the valid local refs or named active Evidence migrations reviewed in the preceding compatibility assessment. Full future integration requires the reviewed Evidence source and complete migration manifest.

## Durable authorization

The existing plan approval reserves 20 cents for each of five independently attributed attempts. The plan still caps at 100 records and $1. New decisions are append-only in private Corpus Builder storage, with workspace-scoped access, existing managed administrator and workspace edit requirements, and one immutable decision per stage. Each decision records the actor, time, and a distinct opaque reference to approved redacted evidence. A retry of the same decision by the same actor acknowledges it without writing another event. Changing the approval details requires a separate disposition.

| Stage | Required action and effect |
| --- | --- |
| Plan approved | Five fixed reservations exist. All five attempts are held for submission. Authorized cancellation may still settle an unused reservation without starting a provider request. |
| `first_authorized` | An authorized administrator names the GLP-1 work ID and supplies an approved billing-evidence reference and finite validity end within the plan deadline. Only GLP-1 can be claimed for submission. It must retain the fixed allocation of 20 rows and 20 cents. |
| `first_reviewed` | A separate administrator action records successful human review against an evidence reference. The database requires a known, owned dataset, a completed nonempty result with all checkpoints, eligible source revisions, and matching reconciled usage and settlement. It records the protected run and dataset IDs, row count, and actual cents. This decision releases no additional work. |
| `remainder_authorized` | Another explicit administrator action names all four currently held work IDs, references its distinct authorization, and requires the first review, still-eligible first result and current billing approval. The four become eligible for sequential dispatch within their original reservations. |

The database checks the barrier on both claim and submit, including submit under a lease issued before migration. The worker requires a Reddit provider preflight before recording submission intent. It still verifies pinned build, event prices, platform-usage treatment, supported provider cap, and the scoped credential account. An operator reference is an attestation and does not substitute for that provider check. Expired billing authorization blocks new spend while already confirmed work may be polled or settled through existing rules. There is no in-place extension of expired authorization. An ambiguous submission remains held with its reservation and is never automatically resubmitted. The migration does not convert existing in-flight attempts into new authorizations.

The server-side service exposes the decision operation and status projection under its current disabled-by-default flag checks. Status reports the query, submission hold, and decision trail. The adapter request, provider ownership, source identity, lineage, checkpoint replay, evidence eligibility, retention, frozen-reference, and release flows remain under the existing contracts. Prior Evidence Integrity and PV implementation and flags were excluded from the diff.

## Synthetic regression evidence

Two new PostgreSQL 17.12 and PostgREST 16.6 profiles ran the Corpus foundation, Gate 2A connector, retention, Reddit pilot and approval tests. Both matched schema fingerprint `a3fa0e814f99ce4721ab9c692323a56dfa4174b589489a6de64ead30a514a29f`, Reddit frame `3f3d1dc3d8182b2e4f38607ece93897906c85262c1972574f25f35add52496b1`, and Reddit manifest `bd2af64142d513694d7ee3a3c4cb3d7e9badd89fcd1c632ebfa67b174ffcc644`. The prior Corpus Builder frame, manifest and connector fingerprints remained unchanged.

- Authorization tests rejected non-admin/viewer and foreign-workspace decisions, wrong first work, missing or expired billing authority, forged prior lease on held work, duplicate/reused approvals with changed payload, and an incorrect continuation list. Concurrent claims and release replay preserved the single-dispatch and single-audit-event contracts.
- Synthetic results rejected more than 20 rows or cents, held continuation before GLP-1 completion and after completion without review and release, held an empty successful response and an ambiguous submission, and proved reconciled spend and protected usage reservations at the plan level. Replay, frozen lineage, expiry, and independent retention release tests continued to pass.
- A separate rollback-only Evidence compatibility callback in both profiles verified retained scoped RPC roles, cross-workspace denial, direct grant restrictions, immutable revision and manifest reads, provenance, replay, hash-chain integrity and public-rate suppression. Existing public Evidence and PV catalogs and sentinel data matched across migration/operation checks. These results apply to the retained Evidence database baseline. The active Evidence branch and preview bundle were not integrated or executed.
- Mocked Reddit preflight and recovery, generic connector and Corpus Builder suites passed. Scoped TypeScript and ESLint passed. The standalone application validation still requires its separately managed provisioning integration. Hosted runtime and actual provider behavior were not tested.

Repeat the tracked database suite with `python3 scripts/test-corpus-reddit.py --pg-bin <PostgreSQL-17.12-bin> --postgrest <PostgREST-16.6-binary>`. The added Evidence-specific callback was local to the disposable test harness. External spending was **$0**.

## Required operator decisions before a live gate

1. Clear the Gate 2D-A push and hosted-integration blockers. Verify a branch-specific Git/Vercel deployment exclusion, review GitHub hooks and paid jobs, resolve Gate 1A and tracked provisioning, and verify the protected nonproduction Vercel, Supabase and Clerk bindings. Obtain separate authorization for any push, hosted migration, deployment, credential provisioning or feature activation.
2. Have Provider/Security approve the designated account, exact build, billing cap coverage and validity period, output contract, storage expiry and ambiguous-run disposition. Obtain account-specific confirmation of preflight fields that are absent from public pricing metadata. Complete the Legal, Privacy and PV approvals for source rights, handling health discussion, retention, takedowns, ownership and outbound isolation.
3. Only after those controls pass, issue separate live authorization for the exact GLP-1 work ID, with 20 rows and $0.20 as ceilings. Provide the redacted billing-evidence reference and expiry for `first_authorized`. Review normalization, UTC bounds, identifiers, ownership, lineage, checkpoints, eligibility, retention, and billed events and totals after the first run. Supply a separate review reference for `first_reviewed`. Explicitly authorize the exact remaining four work IDs with another reference, or leave them held.

No push, deployment, hosted migration, credential provisioning, feature activation or live acquisition is part of this gate.
