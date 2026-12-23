"""Run Gate 2B plus the Reddit pilot through two fresh local PostgreSQL/PostgREST profiles."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import importlib.util
from pathlib import Path
import sys

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("retention_profile", Path(__file__).with_name("test-corpus-retention.py"))
retention = importlib.util.module_from_spec(spec)
spec.loader.exec_module(retention)
base = retention.base
KEYWORDS = ["GLP-1", "semaglutide", "tirzepatide", "Ozempic", "Mounjaro"]
START, END = "2026-12-01T00:00:00Z", "2026-12-08T00:00:00Z"


def exercise(http, sql, *, barrier=False):
    digests = retention.exercise(http, sql)
    home = {"p_workspace": base.WORKSPACE, "p_principal": "org_builder", "p_actor": "builder-admin"}
    foreign = {"p_workspace": base.FOREIGN, "p_principal": "org_foreign", "p_actor": "other-admin"}

    def call(service, payload, scope=home, role="service_role"):
        return http("rpc/corpus_" + service, role, {**scope, **payload})

    def ok(service, payload, scope=home):
        status, result = call(service, payload, scope)
        assert status in (200, 204), (service, status, result)
        return result

    def deny(service, payload, scope=home, role="service_role", code=None):
        status, result = call(service, payload, scope, role)
        assert status in (400, 401, 403, 404, 409), (service, status, result)
        if code:
            assert result.get("code") == code, (service, status, result)

    def config(key):
        protocol = ok("builder_configure", {"p_config": {
            **base.CONFIG, "corpus_key": key, "platform": "reddit", "window_start": START, "window_end": END,
            "retain_days": 30, "budget_cents": 100, "attempt_limit_cents": 20,
            "queries": [{"key": f"keyword-{i}", "expression": query} for i, query in enumerate(KEYWORDS)],
        }})
        queries = ok("builder_status", {"p_protocol": protocol})["queries"]
        payload = {
            "protocol_id": protocol, "request_key": key, "provider": "apify", "platform": "reddit",
            "mapping_ref": "reddit-pilot:v1", "mapping_digest": "c" * 64, "normalization_version": "reddit-pilot-v1",
            "source_policy_ref": "synthetic-only", "retention_policy_ref": "test-retention",
            "concurrency": 1, "hours": 1, "dataset_account_id": "SyntheticOwner",
            "jobs": [{"query_id": q["id"], "start": START, "end": END, "max_rows": 20, "cents": 20} for q in queries],
        }
        return protocol, payload

    protocol, payload = config("reddit-pilot-tests")
    deny("acquisition_approve", {"p_plan": payload}, role="authenticated")
    deny("acquisition_approve", {"p_plan": {**payload, "dataset_account_id": "unenrolled"}}, code="42501")
    deny("acquisition_approve", {"p_plan": {**payload, "concurrency": 2}}, code="22023")
    for field, value in (("cents", 21), ("max_rows", 21), ("query_id", payload["jobs"][1]["query_id"])):
        bad = {**payload, "jobs": [{**payload["jobs"][0], field: value}, *payload["jobs"][1:]]}
        deny("acquisition_approve", {"p_plan": bad}, code="22023")
    # Spend a cent of the budget through a valid, independently bounded foundation reservation.
    reserve_protocol, reserve_payload = config("reddit-insufficient")
    q = reserve_payload["jobs"][0]["query_id"]
    job = ok("builder_queue", {"p_query": q, "p_start": START, "p_end": "2026-12-02T00:00:00Z"})
    ok("builder_reserve", {"p_job": job, "p_key": "prior", "p_dataset": "synthetic", "p_expected_rows": 1, "p_cents": 1})
    deny("acquisition_approve", {"p_plan": reserve_payload}, code="22023")
    assert not sql(f"select id from corpus_builder.acquisition_plans where protocol_id='{reserve_protocol}'")

    plan = ok("acquisition_approve", {"p_plan": payload})
    assert plan == ok("acquisition_approve", {"p_plan": payload})
    deny("acquisition_claim", {"p_plan": plan}, foreign, code="42501")
    # A stable clock on the local UTC day allows independent frame fingerprints to match.
    collected = sql("select date_trunc('day',clock_timestamp())::text")
    expires = sql("select (date_trunc('day',clock_timestamp())+interval '168 hours')::text")

    def claim(p=plan):
        return ok("acquisition_claim", {"p_plan": p})

    def args(work, operation, **data):
        return {"p_work": work["id"], "p_lease": work["lease_token"], "p_step": operation, "p_data": data}

    def advance(work, operation, **data):
        return ok("acquisition_advance", args(work, operation, **data))

    def decision(p, stage, suffix, **fields):
        status = ok("acquisition_status", {"p_plan": p})
        first = next(j["id"] for j in status["jobs"] if j["query"] == "GLP-1")
        return {"p_plan": p, "p_first_work": first, "p_decision": stage,
                "p_evidence": f"51000000-0000-4000-8000-{suffix:012d}", **fields}

    if barrier:
        status = ok("acquisition_status", {"p_plan": plan})
        assert all(j["dispatch_held"] for j in status["jobs"]) and claim() is None
        assert sum(j["reserved_cents"] for j in status["jobs"]) == 100
        first_auth = decision(plan, "first_authorized", 1, p_billing_valid_until=status["deadline"])
        later = [j["id"] for j in status["jobs"] if j["query"] != "GLP-1"]
        review = decision(plan, "first_reviewed", 2)
        release = decision(plan, "remainder_authorized", 3, p_remaining_work=later)
        deny("acquisition_pilot_decide", first_auth, role="authenticated")
        deny("acquisition_pilot_decide", first_auth, {**home, "p_actor": "builder-viewer"}, code="42501")
        deny("acquisition_pilot_decide", first_auth, foreign, code="42501")
        deny("acquisition_pilot_decide", {**first_auth, "p_first_work": later[0]}, code="22023")
        deny("acquisition_pilot_decide", {**first_auth, "p_billing_valid_until": collected}, code="P0001")
        deny("acquisition_pilot_decide", release, code="P0001")
        ok("acquisition_pilot_decide", first_auth)
        ok("acquisition_pilot_decide", first_auth)
        deny("acquisition_pilot_decide", {**first_auth, "p_evidence": review["p_evidence"]}, code="22023")
        deny("acquisition_pilot_decide", review, code="P0001")
        # Simulate a lease acquired before migration. A held row must still be un-submittable.
        legacy_token = "61000000-0000-4000-8000-000000000001"
        sql(f"""update corpus_builder.acquisition_work set lease_token='{legacy_token}',
             lease_until=clock_timestamp()+interval '1 minute' where id='{later[0]}'""")
        deny("acquisition_advance", {"p_work": later[0], "p_lease": legacy_token,
                                   "p_step": "submit", "p_data": {}}, code="P0001")
        sql(f"update corpus_builder.acquisition_work set lease_token=null,lease_until=null where id='{later[0]}'")

    def rows(keyword):
        common = {"published_at": "2026-12-01T00:00:00Z", "collected_at": collected, "match_kind": "returned"}
        lineage = {"root_id": "t3_abc", "community": "synthetic"}
        return [
            {**common, "post_id": "t3_abc", "content": "Synthetic test post",
             "source_url": "https://www.reddit.com/r/synthetic/comments/abc/a/",
             "lineage": {**lineage, "kind": "post", "parent_id": None, "score": None,
                         "title": "A changed title" if keyword == "Ozempic" else "A title", "attribution": "search_result"}},
            {**common, "post_id": "t1_def", "content": "Synthetic test reply about Mounjaro",
             "source_url": "https://www.reddit.com/r/synthetic/comments/abc/a/def/",
             "lineage": {**lineage, "kind": "comment", "parent_id": "t1_unknown", "score": -1,
                         "title": None, "attribution": "inherited", "comment_query_mentioned": keyword == "Mounjaro"}},
        ]

    seen = set()
    first_page = None
    for i in range(5):
        with ThreadPoolExecutor(2) as pool:
            leases = list(pool.map(lambda _: claim(), range(2)))
        assert sum(w is not None for w in leases) == 1
        work = next(w for w in leases if w)
        keyword, attempt = work["query"], work["attempt_id"]
        seen.add(keyword)
        if barrier and i == 0:
            assert keyword == "GLP-1" and work["id"] == first_auth["p_first_work"]
        advance(work, "submit")
        advance(work, "run", run_id=f"gate2c-run-{i}")
        work = claim()
        dataset = f"gate2c-dataset-{i}"
        binding = {"run_id": work["run_id"], "dataset_id": dataset, "total": 2, "cents": 2,
                   "collected_at": collected, "dataset_expires_at": expires,
                   "ownership": {"method": "apify.dataset-owner-v1", "account_id": "SyntheticOwner",
                                 "dataset_id": dataset, "run_id": work["run_id"]}}
        if i == 0:
            deny("acquisition_advance", args(work, "bind", **{**binding, "total": 21}), code="P0001")
            deny("acquisition_advance", args(work, "bind", **{**binding, "cents": 21}), code="P0001")
            deny("acquisition_advance", args(work, "bind", **{**binding, "dataset_expires_at": collected}), code="22023")
        advance(work, "bind", **binding)
        work = claim()
        source = rows(keyword)
        if i == 0:
            deny("acquisition_advance", args(work, "page", dataset_id=dataset, offset=0, total=2,
                 rows=[source[1], {**source[1], "post_id": "t1_duplicate"}]), code="22023")
            first_page = {"p_attempt": attempt, "p_offset": 0, "p_rows": source}
        advance(work, "page", dataset_id=dataset, offset=0, total=2, rows=source)
        advance(claim(), "finish", outcome="succeeded", cents=2)
        if barrier and i == 0:
            assert claim() is None
            deny("acquisition_pilot_decide", release, code="P0001")
            ok("acquisition_pilot_decide", review)
            assert claim() is None
            deny("acquisition_pilot_decide", {**release, "p_remaining_work": [*later[:3], later[0]]}, code="22023")
            deny("acquisition_pilot_decide", {**release, "p_evidence": review["p_evidence"]}, code="23505")
            with ThreadPoolExecutor(2) as pool:
                list(pool.map(lambda _: ok("acquisition_pilot_decide", release), range(2)))
            ok("acquisition_pilot_decide", {**release, "p_remaining_work": list(reversed(later))})
            decided = ok("acquisition_status", {"p_plan": plan})["pilot_decisions"]
            assert [d["decision"] for d in decided] == ["first_authorized", "first_reviewed", "remainder_authorized"]
            assert decided[1]["review_result"]["settled_cents"] == 2 and decided[1]["review_result"]["rows"] == 2
            assert len(set(decided[2]["remaining_work_ids"])) == 4
            assert sql(f"""select count(*) from corpus_builder.audit_events
                where resource_id='{plan}' and action like 'pilot.%'""") == "3"
    assert seen == set(KEYWORDS) and claim() is None
    assert ok("builder_page", first_page) == 2
    state = ok("acquisition_status", {"p_plan": plan})["jobs"]
    assert sum(j["reserved_cents"] for j in state) == 100
    assert sum(j["actual_cents"] for j in state) == 10
    assert sum(j["offset"] for j in state) == 10
    assert sql("select count(*) from corpus_builder.social_records where platform='reddit'") == "2"
    assert sql("""select count(*) from corpus_builder.source_revisions v join corpus_builder.social_records r
        on (r.workspace_id,r.id)=(v.workspace_id,v.record_id) where r.platform='reddit'""") == "3"
    assert sql("select count(*) from corpus_builder.observation_lineage where attribution='inherited'") == "5"
    assert sql("select count(*) from corpus_builder.observation_lineage where comment_query_mentioned") == "1"
    assert sql("""select count(distinct o.query_id) from corpus_builder.observations o
        join corpus_builder.observation_lineage l on (l.workspace_id,l.observation_id)=(o.workspace_id,o.id)
        where l.attribution='inherited' and l.parent_native_id='t1_unknown'""") == "5"
    frame = ok("builder_freeze_frame", {"p_protocol": protocol})
    frame_manifest = ok("builder_frame_manifest", {"p_frame": frame})
    assert frame_manifest["record_count"] == 2
    version = ok("builder_freeze_version", {"p_frame": frame, "p_method": "synthetic", "p_seed": "fixed",
                                            "p_records": frame_manifest["record_ids"]})
    new_manifest = ok("builder_version_status", {"p_version": version})
    assert new_manifest["valid"]
    cutoff = sql("""select clock_timestamp()::text""")
    sql("""update corpus_builder.source_content c set expires_at=clock_timestamp()-interval '1 minute'
        from corpus_builder.source_revisions v join corpus_builder.social_records r
        on (r.workspace_id,r.id)=(v.workspace_id,v.record_id) where (c.workspace_id,c.revision_id)=(v.workspace_id,v.id)
        and r.native_post_id='t1_def'""")
    assert not ok("builder_version_status", {"p_version": version})["valid"]
    assert ok("builder_expire_revisions", {"p_cutoff": cutoff, "p_limit": 5}) == 1
    assert sql("select count(*) from corpus_builder.observation_lineage where record_kind='comment'") == "0"

    _, held = config("reddit-review")
    held_plan = ok("acquisition_approve", {"p_plan": held})
    if barrier:
        deadline = ok("acquisition_status", {"p_plan": held_plan})["deadline"]
        ok("acquisition_pilot_decide", decision(held_plan, "first_authorized", 4, p_billing_valid_until=deadline))
    work = claim(held_plan)
    advance(work, "submit")
    advance(work, "review", code="ambiguous")
    assert claim(held_plan) is None
    deny("acquisition_resume", {"p_work": work["id"]}, code="42501")
    review = next(j for j in ok("acquisition_status", {"p_plan": held_plan})["jobs"] if j["id"] == work["id"])
    assert review["reserved_cents"] == 20 and review["actual_cents"] is None
    if barrier:
        deny("acquisition_pilot_decide", decision(held_plan, "first_reviewed", 5), code="P0001")
        _, empty = config("reddit-empty")
        empty_plan = ok("acquisition_approve", {"p_plan": empty})
        deadline = ok("acquisition_status", {"p_plan": empty_plan})["deadline"]
        ok("acquisition_pilot_decide", decision(empty_plan, "first_authorized", 6, p_billing_valid_until=deadline))
        work = claim(empty_plan)
        advance(work, "submit")
        advance(work, "run", run_id="gate2d-empty-run")
        work = claim(empty_plan)
        advance(work, "bind", run_id=work["run_id"], dataset_id="gate2d-empty-data", total=0, cents=1,
                collected_at=collected, dataset_expires_at=expires,
                ownership={"method": "apify.dataset-owner-v1", "account_id": "SyntheticOwner",
                           "dataset_id": "gate2d-empty-data", "run_id": work["run_id"]})
        advance(claim(empty_plan), "finish", outcome="succeeded", cents=1)
        assert claim(empty_plan) is None
        deny("acquisition_pilot_decide", decision(empty_plan, "first_reviewed", 7), code="P0001")

        _, expiring = config("reddit-billing-expiry")
        expiry_plan = ok("acquisition_approve", {"p_plan": expiring})
        short_expiry = sql("select (clock_timestamp()+interval '2 seconds')::text")
        ok("acquisition_pilot_decide", decision(expiry_plan, "first_authorized", 8, p_billing_valid_until=short_expiry))
        work = claim(expiry_plan)
        assert work and work["query"] == "GLP-1"
        sql("select pg_sleep(2.1)")
        deny("acquisition_advance", args(work, "submit"), code="P0001")
        assert claim(expiry_plan) is None
        assert sql("select not has_table_privilege('service_role','corpus_builder.pilot_dispatch_decisions','INSERT,UPDATE,DELETE')") == "t"
        print("PASS durable GLP-1-only dispatch, staged review/release, stale lease, and billing expiry", flush=True)
    print("PASS Reddit plan: fenced sequential claims, fixed allocations, deduplication, lineage, expiry, replay and ambiguous hold", flush=True)
    return {**digests, "reddit_frame": frame_manifest["digest"], "reddit_manifest": new_manifest["digest"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pg-bin", required=True, type=lambda path: Path(path).resolve())
    parser.add_argument("--postgrest", required=True, type=lambda path: Path(path).resolve())
    args = parser.parse_args()
    names = ("202611180004_corpus_acquisition_connector.sql", "202611180005_corpus_revision_retention.sql",
             "202611180006_corpus_dataset_release.sql", "20261230000001_corpus_reddit_pilot.sql",
             "20261230000002_corpus_pilot_approval_barrier.sql")
    migrations = tuple(base.MIGRATIONS / name for name in names)
    first, second = (base.build(args, base.migrations(), label, extension=migrations,
                               check_extension=lambda http, sql: exercise(http, sql, barrier=True), retention=True) for label in ("one", "two"))
    assert first == second, (first, second)
    print("PASS two fresh Reddit pilot profiles with matching fingerprints", first)


if __name__ == "__main__":
    main()
