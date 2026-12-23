# Corpus Acquisition staging database plan

Target a new isolated synthetic-only Supabase project. This plan requires explicit approval before creating a project, changing settings, using credentials, or applying migrations.

## Current candidate findings and Gate 1A blockers

| Area | Catalog or retained evidence | Required resolution |
| --- | --- | --- |
| Target identity and baseline | Candidate `asksocial-strategic-intelligence-staging`, PostgreSQL 17.12, `pgcrypto` 1.3, no observed `vector`, no canonical ledger table, no `corpus_builder` schema, no visible branches | Existing objects and absent ledger preclude a clean replay in place. Select an empty approved target with no live dependencies. |
| Provisioning | `public.user_provisioning` has RLS. `service_role` can SELECT, and effective INSERT, UPDATE, DELETE and TRUNCATE checks are false. `change_user_provisioning(text,text,uuid,integer,text,text,text,text[],text,text)` is SECURITY DEFINER under `asksocial_a3_owner`. Service can execute and authenticated cannot. Candidate workspace, membership and topic tables have RLS. Authenticated topic SELECT is limited to the three scoped columns. The transport role can switch to the three API roles without inheriting them. No PV audit table was observed. Candidate catalog evidence cannot establish checksum or application parity. | Match role graph/default privileges, table/column/sequence ACLs, effective RPC rights including PUBLIC and inherited privileges, owner and search path, tenant scope, direct-DML denials, audit atomicity, provisioning revision checks, and exact PostgREST behavior. RLS does not constrain the observed BYPASSRLS service role. |
| Concurrent transitions | RPC still contains SQLSTATE `40001`. Prior Gate 1A recorded retries/timeouts with QA PostgREST 14.18. Loopback tests used 16.6 for the Corpus stack. Actual hosted API version and signed behavior are unverified. | Obtain target PostgREST version and exercise real authenticated concurrent transitions. Require one winner, deterministic bounded stale/conflict response, one audit event, no duplicate write. If unsafe retry persists, isolate and separately approve an additive application or RPC correction before accepting the target. |
| Runtime provisioning | The retained tree refers to `src/lib/auth/provisioning/session.ts` in Corpus server code. No corresponding tracked provisioning implementation exists at the retained tip. | Review the separately managed provisioning source and authorize the minimum integration from a reviewed commit. Obtain clean-lockfile install and build in an isolated checkout before approving the first hosted deployment. |
| PV audit and shared ACLs | Legacy direct service audit INSERT was restored for compatibility. Recorded QA metadata includes additional UPDATE/DELETE and lacks the audited mutation trigger. The older full-chain ODCS expectation conflicts with the compatibility migration. Retained metadata also records broad defaults and API-role differences for shared objects. | PV owner confirms actual writers and required INSERT scope, resolves the legacy full-chain expectation and mutation contract separately. Inventory and explicitly disposition inherited chat, workspace, membership, audit and sequence privileges in the chosen profile. No PV edits or blanket grants in this plan. |
| Recovery, auth and ownership | Backup policy, retained restore point, actual target Clerk trust, full tenant isolation, and absence of other workstreams are not established. | Owner supplies plan and recovery evidence, synthetic restore verification, endpoint/ref binding and actual signed tenant matrix. Active Evidence may remain separately unverified on an independent target. |

## Ordered migration procedure

1. Bind the change ticket to the new ref and approved source SHA. Review [Gate 1A history](database-baseline/gate-1a.md), encrypted credential handling and cost approval before project creation. Inventory the empty hosted target's role memberships, default ACLs, extensions, exposed schemas, Auth and PostgREST versions, non-system objects and migration state. Agree a recoverable clean baseline with the operator and record who owns it. Capture schema and grants only. Exclude real data, raw logs and secrets.
2. Recalculate hashes against the exact Git tree and the [40-file manifest](database-baseline/migrations.sha256). Verify each tail migration in sequence below. Replay twice on fresh synthetic profiles. Compare migration lists and canonical schema fingerprints after stripping dump nonce lines. Inspect preinstalled Supabase extensions, auth glue and bootstrap grants separately from application schema. Install only approved prerequisites. Legacy `documents`, `match_documents`, and the original `vector` integration are outside the canonical retained baseline. Confirm no call path requires them or scope separate approval.
3. On the new approved target only, verify the CLI project ref and compare its read-only migration list with the reviewed manifest. An empty app baseline should have zero prior app entries. Halt on collisions, partial installs, pre-existing objects that overlap, unreviewed role/default differences or a dirty target. Never relabel existing ledger rows. `20260823232148 remote_schema` is a historical schema snapshot whose definitions overlap this chain. Retain its fingerprint and captured statements as evidence. Leave it out of the replay and leave existing ledgers untouched.
4. Under a separate execution authorization, use the reviewed Supabase migration runner from the pinned source, inspect its dry-run output for the exact target and the ordered sequence, then apply in order. Stop at the first mismatch or failure. Preserve the runner-maintained ledger and assert the actual installed signatures, grants, policies, schema objects and migration versions. A native dump hash may legitimately differ on managed Supabase for platform-owned objects. Record and review every difference affecting the app.
5. Verify with synthetic tenant A and B, owner/editor, viewer and non-admin, anonymous, service, transport role, and the definer owner. Test workspace RLS, cross-tenant access, therapeutic access limited to `therapeutic_area`, `clerk_user_id` and `organization_id`, provisioning default denial and HTTP transition conflict behavior. Run pinned fixture scenarios for frozen references, revision expiry, audit replay, provider ownership, budget and reconciliation. Verify retained Evidence and PV read/audit/PV regressions with no provider, background or mail activity.
6. Verify the dry-held five-attempt plan in a synthetic isolated harness. GLP-1 requires `first_authorized` and verified provider billing controls for 20 rows and $0.20 maximum. The other four stay held after a successful first run and after `first_reviewed` until distinct `remainder_authorized`. Assert no submission on ambiguous intent, disabled flags, unconfigured provider, or expired approval. Test with outbound provider requests intercepted or impossible.

| Order | Application migration |
| --- | --- |
| 1–40 | Exact manifest through `202611180001_admin_user_provisioning.sql`, including workspace/PV prerequisites and retained Evidence migrations `202611130001–002`, `202611160001–005`, `202611170001–004` |
| 41 | `202611180002_restrict_provisioning_privileges.sql` |
| 42 | `202611180003_corpus_builder_foundation.sql` |
| 43 | `202611180004_corpus_acquisition_connector.sql` |
| 44 | `202611180005_corpus_revision_retention.sql` |
| 45 | `202611180006_corpus_dataset_release.sql` |
| 46 | `20261230000001_corpus_reddit_pilot.sql` |
| 47 | `20261230000002_corpus_pilot_approval_barrier.sql` |

The 40 baseline fingerprints matched the checked-in manifest. The seven tail fingerprints at the retained commit are below.

```text
a9bae49aaaf4a25ce21aa0aee05a97fea1cc388e0cad6e22897bf1bb0630f84a  202611180002_restrict_provisioning_privileges.sql
d969dc9350c5b6fe36a12a9025083d8f5953bacbbded161040d4960710188e41  202611180003_corpus_builder_foundation.sql
4dc1006d182c54bb6e9020b4c5dab87e8b9dbd9012cf7a310d40857a10ad2d20  202611180004_corpus_acquisition_connector.sql
b1a01832c739597af676baa8cddeed4fbaee3be579afbb53ecd3c4fdba69d4c7  202611180005_corpus_revision_retention.sql
c1f3fd1742eb9cd6daf84b0a4c5ea542ebc46f17252e6e745081cad767064107  202611180006_corpus_dataset_release.sql
d7e4c74241b048b9b3f3199fe410108c0fe352c37031991cc8f4f7f3665b788d  20261230000001_corpus_reddit_pilot.sql
35f487a5de2ec8d4e32c638171f043ec4b7087b3b4ce61c2671eeebec4139a78  20261230000002_corpus_pilot_approval_barrier.sql
```

For rollback of a later authorized rollout, stop staging traffic and workers and keep acquisition off, then retain diagnostics, schema, ledger and restore point in the isolated project. For a synthetic empty target, build a fresh isolated target or restore into a separately approved isolated destination, verify its ref and remap staging after review. Treat privilege and irreversible data changes as forward-fix/restore decisions. Never restore over a shared target, remove ledger entries, or run speculative down SQL. [Supabase migration workflow](https://supabase.com/docs/guides/local-development/database-migrations) · [Supabase backups and recovery](https://supabase.com/docs/guides/platform/backups)
