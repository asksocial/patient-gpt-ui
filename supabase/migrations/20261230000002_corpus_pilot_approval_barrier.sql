begin;

-- One immutable decision per stage. References point to approved redacted operator records.
create table corpus_builder.pilot_dispatch_decisions (
  workspace_id uuid not null,
  plan_id uuid not null,
  decision text not null check (decision in ('first_authorized','first_reviewed','remainder_authorized')),
  evidence_ref uuid not null,
  actor_id text not null,
  recorded_at timestamptz not null default clock_timestamp(),
  first_work_id uuid not null,
  billing_valid_until timestamptz,
  remaining_work_ids uuid[],
  review_result jsonb,
  primary key (workspace_id,plan_id,decision),
  unique (workspace_id,plan_id,evidence_ref),
  foreign key (workspace_id,plan_id,first_work_id) references corpus_builder.acquisition_work(workspace_id,plan_id,id),
  check ((decision='first_authorized') = (billing_valid_until is not null)),
  check ((decision='first_reviewed') = (review_result is not null)),
  check ((decision='remainder_authorized') = (remaining_work_ids is not null))
);
alter table corpus_builder.pilot_dispatch_decisions enable row level security;
revoke all on corpus_builder.pilot_dispatch_decisions from public,anon,authenticated,authenticator,service_role;
create trigger corpus_pilot_dispatch_immutable before update or delete on corpus_builder.pilot_dispatch_decisions
  for each row execute function corpus_builder.immutable();
create trigger corpus_pilot_dispatch_no_truncate before truncate on corpus_builder.pilot_dispatch_decisions
  for each statement execute function corpus_builder.immutable();

create function corpus_builder.pilot_dispatch_allowed(p_workspace uuid,p_plan uuid,p_work uuid)
returns boolean language sql volatile set search_path='' as $$
  select exists (
    select 1 from corpus_builder.pilot_dispatch_decisions arm
      join corpus_builder.acquisition_work w on (w.workspace_id,w.plan_id)=(arm.workspace_id,arm.plan_id)
      join corpus_builder.attempts a on (a.workspace_id,a.id)=(w.workspace_id,w.attempt_id)
      where arm.workspace_id=p_workspace and arm.plan_id=p_plan and arm.decision='first_authorized'
        and arm.billing_valid_until>clock_timestamp() and w.id=p_work
        and w.max_rows=20 and a.expected_rows=20 and a.reserved_cents=20
        and (w.id=arm.first_work_id or exists (
          select 1 from corpus_builder.pilot_dispatch_decisions release
          where release.workspace_id=p_workspace and release.plan_id=p_plan and release.decision='remainder_authorized'
            and w.id=any(release.remaining_work_ids)
        ))
  )
$$;
revoke all on function corpus_builder.pilot_dispatch_allowed(uuid,uuid,uuid)
  from public,anon,authenticated,authenticator,service_role;

create function public.corpus_acquisition_pilot_decide(p_principal text,p_workspace uuid,p_actor text,
  p_plan uuid,p_first_work uuid,p_decision text,p_evidence uuid,p_billing_valid_until timestamptz default null,
  p_remaining_work uuid[] default null)
returns void language plpgsql security definer set search_path='' as $$
declare
  plan corpus_builder.acquisition_plans;
  first_work corpus_builder.acquisition_work;
  attempt corpus_builder.attempts;
  old corpus_builder.pilot_dispatch_decisions;
  arm corpus_builder.pilot_dispatch_decisions;
  remaining uuid[];
  approved_remaining uuid[];
  result jsonb;
begin
  perform corpus_builder.guard(p_principal,p_workspace,p_actor,true);
  select * into plan from corpus_builder.acquisition_plans
    where workspace_id=p_workspace and id=p_plan and normalization_version='reddit-pilot-v1';
  if not found then raise insufficient_privilege using message='Reddit pilot plan unavailable'; end if;
  select w.* into first_work from corpus_builder.acquisition_work w join corpus_builder.jobs j
    on (j.workspace_id,j.id)=(w.workspace_id,w.job_id)
    join corpus_builder.queries q on (q.workspace_id,q.id)=(j.workspace_id,j.query_id)
    where w.workspace_id=p_workspace and w.plan_id=p_plan and w.id=p_first_work and q.expression='GLP-1';
  if not found then raise invalid_parameter_value using message='First work must be the GLP-1 attempt'; end if;

  if p_evidence is null or p_evidence='00000000-0000-0000-0000-000000000000'::uuid
    or p_decision is null or p_decision not in ('first_authorized','first_reviewed','remainder_authorized')
    or (p_billing_valid_until is not null)<>(p_decision='first_authorized')
    or (p_remaining_work is not null)<>(p_decision='remainder_authorized') then
    raise invalid_parameter_value using message='Invalid pilot approval decision';
  end if;
  if p_remaining_work is not null then
    if array_ndims(p_remaining_work) is distinct from 1 or cardinality(p_remaining_work)<>4 then
      raise invalid_parameter_value using message='Four exact remaining work IDs required';
    end if;
    select array_agg(id order by id) into remaining from unnest(p_remaining_work) as ids(id);
  end if;

  select * into old from corpus_builder.pilot_dispatch_decisions
    where workspace_id=p_workspace and plan_id=p_plan and decision=p_decision;
  if found then
    if (old.first_work_id,old.evidence_ref,old.actor_id,old.billing_valid_until,old.remaining_work_ids)
      is distinct from (p_first_work,p_evidence,p_actor,p_billing_valid_until,remaining) then
      raise invalid_parameter_value using message='Pilot approval replay differs';
    end if;
    return;
  end if;

  if plan.deadline<=clock_timestamp() then raise exception 'Pilot plan expired'; end if;
  select * into strict attempt from corpus_builder.attempts where workspace_id=p_workspace and id=first_work.attempt_id;
  if p_decision='first_authorized' then
    if not isfinite(p_billing_valid_until) or p_billing_valid_until<=clock_timestamp()
      or p_billing_valid_until>plan.deadline or first_work.max_rows<>20
      or attempt.reserved_cents<>20 or attempt.expected_rows<>20 or attempt.status<>'running'
      or exists (select 1 from corpus_builder.acquisition_work w
        where w.workspace_id=p_workspace and w.plan_id=p_plan
          and (w.phase<>'ready' or w.submitted_at is not null or w.cancel_requested)) then
      raise exception 'Pilot first dispatch prerequisites unavailable';
    end if;
  else
    select * into arm from corpus_builder.pilot_dispatch_decisions
      where workspace_id=p_workspace and plan_id=p_plan and decision='first_authorized';
    if not found or arm.first_work_id<>p_first_work then raise exception 'Pilot first dispatch was not authorized'; end if;
    if first_work.phase<>'done' or first_work.cancel_requested or first_work.run_id is null or first_work.dataset_id is null
      or attempt.status<>'succeeded' or attempt.expected_rows not between 1 and 20
      or attempt.next_offset<>attempt.expected_rows or attempt.actual_cents is null
      or attempt.actual_cents not between 0 and 20 or first_work.verified_cost is distinct from attempt.actual_cents
      or not exists (select 1 from corpus_builder.usage_ledger l where l.workspace_id=p_workspace
        and l.attempt_id=attempt.id and l.event_type='settle' and l.cents=attempt.actual_cents)
      or not exists (select 1 from corpus_builder.exclusive_datasets d where d.workspace_id=p_workspace
        and d.work_id=p_first_work and d.attempt_id=attempt.id and d.run_id=first_work.run_id
        and d.dataset_id=first_work.dataset_id and d.verified_at is not null
        and d.owner_account_id=plan.dataset_account_id) then
      raise exception 'Pilot first attempt did not complete successfully with a reconciled owned dataset';
    end if;
    if (select count(*) from corpus_builder.observations o
      join corpus_builder.observation_lineage l on (l.workspace_id,l.observation_id)=(o.workspace_id,o.id)
      join corpus_builder.source_content c on (c.workspace_id,c.revision_id)=(o.workspace_id,o.revision_id)
      join corpus_builder.social_records r on (r.workspace_id,r.id)=(o.workspace_id,o.record_id)
      where o.workspace_id=p_workspace and o.attempt_id=attempt.id and c.expires_at>clock_timestamp()
        and r.withdrawn_at is null) <> attempt.expected_rows then
      raise exception 'Pilot first attempt no longer has a complete eligible result';
    end if;
    if p_decision='first_reviewed' then
      result := jsonb_build_object('run_id',first_work.run_id,'dataset_id',first_work.dataset_id,
        'rows',attempt.next_offset,'settled_cents',attempt.actual_cents);
    else
      if arm.billing_valid_until<=clock_timestamp() or not exists (
        select 1 from corpus_builder.pilot_dispatch_decisions d where d.workspace_id=p_workspace
          and d.plan_id=p_plan and d.decision='first_reviewed' and d.first_work_id=p_first_work
      ) then raise exception 'Pilot continuation review or billing authorization unavailable'; end if;
      select array_agg(w.id order by w.id) into approved_remaining from corpus_builder.acquisition_work w
        where w.workspace_id=p_workspace and w.plan_id=p_plan and w.id<>p_first_work
          and w.phase='ready' and w.submitted_at is null and not w.cancel_requested;
      if cardinality(approved_remaining) is distinct from 4 or remaining is distinct from approved_remaining then
        raise invalid_parameter_value using message='Continuation must name all four held work IDs';
      end if;
    end if;
  end if;

  insert into corpus_builder.pilot_dispatch_decisions(workspace_id,plan_id,decision,evidence_ref,actor_id,
    first_work_id,billing_valid_until,remaining_work_ids,review_result)
    values(p_workspace,p_plan,p_decision,p_evidence,p_actor,p_first_work,p_billing_valid_until,remaining,result);
  perform corpus_builder.audit(p_workspace,p_actor,'pilot.'||p_decision,p_plan);
end $$;
revoke all on function public.corpus_acquisition_pilot_decide(text,uuid,text,uuid,uuid,text,uuid,timestamptz,uuid[])
  from public,anon,authenticated,authenticator,service_role;
grant execute on function public.corpus_acquisition_pilot_decide(text,uuid,text,uuid,uuid,text,uuid,timestamptz,uuid[])
  to service_role;

create or replace function public.corpus_acquisition_claim(p_principal text,p_workspace uuid,p_actor text,p_plan uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  plan corpus_builder.acquisition_plans;
  work corpus_builder.acquisition_work;
  concurrent integer;
  workspace_concurrent integer;
  result jsonb;
begin
  perform corpus_builder.guard(p_principal,p_workspace,p_actor,true);
  select * into plan from corpus_builder.acquisition_plans where workspace_id=p_workspace and id=p_plan;
  if not found then raise insufficient_privilege using message='Plan unavailable'; end if;
  -- Count uncertain or quarantined runs as active until a known settlement.
  select count(*) filter (where w.plan_id=p_plan),count(*) into concurrent,workspace_concurrent
    from corpus_builder.acquisition_work w where w.workspace_id=p_workspace
    and (w.phase in ('submitting','running','paging')
      or w.phase='review' and w.submitted_at is not null
      or w.phase='ready' and w.lease_until>clock_timestamp());
  select w.* into work from corpus_builder.acquisition_work w where w.workspace_id=p_workspace and w.plan_id=p_plan
    and w.phase not in ('done','review') and w.next_at<=clock_timestamp()
    and (w.lease_until is null or w.lease_until<=clock_timestamp())
    and (w.phase<>'ready' or w.cancel_requested or (
      concurrent<plan.concurrency_limit and workspace_concurrent<8
      and (plan.normalization_version<>'reddit-pilot-v1' or
        corpus_builder.pilot_dispatch_allowed(p_workspace,p_plan,w.id))
      and (plan.normalization_version<>'reddit-pilot-v1' or not exists (
        select 1 from corpus_builder.acquisition_work prior
        where prior.workspace_id=w.workspace_id and prior.plan_id=w.plan_id and prior.phase='review'
      ))
    ))
    order by w.cancel_requested desc,w.next_at,w.id limit 1;
  if not found then return null; end if;
  update corpus_builder.acquisition_work set lease_token=gen_random_uuid(),
    lease_until=clock_timestamp()+interval '90 seconds' where workspace_id=p_workspace and id=work.id
    returning * into work;
  select to_jsonb(work) - 'workspace_id' || jsonb_build_object('provider',plan.provider,'mapping_ref',plan.mapping_ref,
      'mapping_digest',plan.mapping_digest,'normalization_version',plan.normalization_version,
      'deadline',plan.deadline,'platform',p.platform,
      'query',q.expression,'start',j.slice_start,'end',j.slice_end,
      'offset',a.next_offset,'rows',a.expected_rows,'cents',a.reserved_cents)
    into result from corpus_builder.jobs j
    join corpus_builder.queries q on (q.workspace_id,q.id)=(j.workspace_id,j.query_id)
    join corpus_builder.protocols p on (p.workspace_id,p.id)=(j.workspace_id,j.protocol_id)
    join corpus_builder.attempts a on a.workspace_id=j.workspace_id and a.id=work.attempt_id
    where j.workspace_id=p_workspace and j.id=work.job_id;
  return result;
end $$;

create or replace function public.corpus_acquisition_advance(p_principal text,p_workspace uuid,p_actor text,p_work uuid,
  p_lease uuid,p_step text,p_data jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  work corpus_builder.acquisition_work;
  attempt corpus_builder.attempts;
  total integer;
  cents bigint;
  outcome text;
  delay integer;
  pilot boolean;
  designated_account text;
begin
  perform corpus_builder.guard(p_principal,p_workspace,p_actor,true);
  select * into work from corpus_builder.acquisition_work where workspace_id=p_workspace and id=p_work;
  if not found or p_lease is null or work.lease_token is distinct from p_lease or work.lease_until<=clock_timestamp() then
    raise insufficient_privilege using message='Worker lease unavailable';
  end if;
  select * into strict attempt from corpus_builder.attempts where workspace_id=p_workspace and id=work.attempt_id;
  if attempt.status <> 'running' then raise exception 'Acquisition attempt is not open'; end if;
  select normalization_version='reddit-pilot-v1',dataset_account_id into strict pilot,designated_account
    from corpus_builder.acquisition_plans where workspace_id=p_workspace and id=work.plan_id;

  case p_step
    when 'submit' then
      if pilot and not corpus_builder.pilot_dispatch_allowed(p_workspace,work.plan_id,p_work) then
        raise exception 'Reddit pilot dispatch is held';
      end if;
      if work.phase<>'ready' or work.cancel_requested or exists (
        select 1 from corpus_builder.acquisition_plans where workspace_id=p_workspace and id=work.plan_id
          and deadline<=clock_timestamp()) then raise exception 'Submission not allowed'; end if;
      update corpus_builder.acquisition_work set phase='submitting',submitted_at=clock_timestamp()
        where workspace_id=p_workspace and id=p_work;
      return; -- Keep the lease for the single submission call.
    when 'run' then
      if work.phase<>'submitting' or p_data->>'run_id' is null then raise exception 'Run reconciliation not allowed'; end if;
      work.run_id := p_data->>'run_id';
      work.phase := 'running';
    when 'bind' then
      total := (p_data->>'total')::integer;
      cents := (p_data->>'cents')::bigint;
      if work.phase<>'running' or work.run_id is distinct from p_data->>'run_id'
        or total is null or total not between 0 and work.max_rows or cents is null
        or cents not between 0 and attempt.reserved_cents or attempt.next_offset<>0
        or p_data->>'dataset_id' is null or p_data->>'collected_at' is null then
        raise exception 'Dataset binding not allowed';
      end if;
      work.dataset_id := p_data->>'dataset_id';
      work.collected_at := (p_data->>'collected_at')::timestamptz;
      if not isfinite(work.collected_at) or work.collected_at>clock_timestamp() then
        raise invalid_parameter_value using message='Invalid dataset collection time';
      end if;
      if pilot then
        if p_data->'ownership'->>'account_id' is distinct from designated_account then
          raise invalid_parameter_value using message='Pilot dataset owner does not match the approval';
        end if;
        work.dataset_expires_at := (p_data->>'dataset_expires_at')::timestamptz;
        if work.dataset_expires_at is null or not isfinite(work.dataset_expires_at)
          or work.dataset_expires_at<=clock_timestamp()
          or work.dataset_expires_at>work.collected_at+interval '168 hours' then
          raise invalid_parameter_value using message='Provider dataset deadline unavailable';
        end if;
      end if;
      perform corpus_builder.bind_exclusive_dataset(p_workspace,p_work,p_data);
      if p_data->'ownership' is not null then
        perform corpus_builder.audit(p_workspace,p_actor,'dataset.ownership_verified',p_work);
      end if;
      work.verified_cost := cents;
      update corpus_builder.attempts set dataset_key=work.dataset_id,expected_rows=total
        where workspace_id=p_workspace and id=work.attempt_id;
      work.phase := 'paging';
    when 'page' then
      if work.phase<>'paging' or work.cancel_requested or work.dataset_id is distinct from p_data->>'dataset_id'
        or attempt.expected_rows is distinct from (p_data->>'total')::integer then raise exception 'Page checkpoint conflict'; end if;
      perform public.corpus_builder_page(p_principal,p_workspace,p_actor,work.attempt_id,
        (p_data->>'offset')::integer,p_data->'rows');
    when 'finish' then
      outcome := p_data->>'outcome';
      cents := (p_data->>'cents')::bigint;
      if not coalesce((
        work.phase='ready' and outcome='cancelled' and cents=0 and work.cancel_requested
        or work.phase='running' and outcome in ('failed','cancelled') and work.run_id=p_data->>'run_id'
        or work.phase='paging' and cents=work.verified_cost and (
          outcome='failed' or outcome='cancelled' and work.cancel_requested
          or outcome='succeeded' and not work.cancel_requested
            and (not pilot or work.dataset_expires_at>clock_timestamp()))
      ),false) then raise exception 'Settlement not allowed'; end if;
      perform public.corpus_builder_finish(p_principal,p_workspace,p_actor,work.attempt_id,outcome,cents);
      work.phase := 'done';
    when 'abort_sent' then
      if work.phase<>'running' or not work.cancel_requested then raise exception 'Cancellation not requested'; end if;
      work.abort_sent := true;
    when 'wait' then
      if work.phase not in ('submitting','running') then raise exception 'Wait not allowed'; end if;
    when 'retry' then
      work.failures := work.failures+1;
      if work.failures>=6 then
        work.phase := 'review';
        work.review_code := 'retries';
      end if;
    when 'review' then
      work.phase := 'review';
      work.review_code := p_data->>'code';
      if work.review_code is null then raise invalid_parameter_value using message='Review code required'; end if;
    else raise invalid_parameter_value using message='Unknown worker transition';
  end case;
  delay := coalesce((p_data->>'delay')::integer,0);
  if delay not between 0 and 3600 or (p_step in ('wait','retry','abort_sent') and delay<5) then
    raise invalid_parameter_value using message='Invalid worker delay';
  end if;
  if p_step<>'retry' then work.failures := 0; end if;
  update corpus_builder.acquisition_work set phase=work.phase,run_id=work.run_id,dataset_id=work.dataset_id,
    collected_at=work.collected_at,dataset_expires_at=work.dataset_expires_at,
    verified_cost=work.verified_cost,failures=work.failures,
    abort_sent=work.abort_sent,review_code=work.review_code,next_at=clock_timestamp()+make_interval(secs=>delay),
    lease_token=null,lease_until=null where workspace_id=p_workspace and id=p_work;
  perform corpus_builder.audit(p_workspace,p_actor,'acquisition.'||p_step,p_work);
end $$;

create or replace function public.corpus_acquisition_status(p_principal text,p_workspace uuid,p_actor text,p_plan uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  result jsonb;
begin
  perform corpus_builder.guard(p_principal,p_workspace,p_actor,false);
  select jsonb_build_object('id',p.id,'deadline',p.deadline,'pilot_decisions',case
    when p.normalization_version='reddit-pilot-v1' then coalesce((
      select jsonb_agg(to_jsonb(d)-'workspace_id'-'plan_id' order by d.recorded_at)
        from corpus_builder.pilot_dispatch_decisions d where d.workspace_id=p_workspace and d.plan_id=p.id
      ),'[]') end,'jobs',coalesce((
    select jsonb_agg(jsonb_build_object('id',w.id,'phase',w.phase,'cancel_requested',w.cancel_requested,
      'review_code',w.review_code,'offset',a.next_offset,'rows',a.expected_rows,
      'attempt_status',a.status,'reserved_cents',a.reserved_cents,'actual_cents',a.actual_cents,
      'query',q.expression,'dispatch_held',p.normalization_version='reddit-pilot-v1' and w.phase='ready'
        and not corpus_builder.pilot_dispatch_allowed(p_workspace,p.id,w.id)) order by w.id)
    from corpus_builder.acquisition_work w join corpus_builder.attempts a
      on (a.workspace_id,a.id)=(w.workspace_id,w.attempt_id)
    join corpus_builder.queries q on (q.workspace_id,q.id)=(a.workspace_id,a.query_id)
    where w.workspace_id=p_workspace and w.plan_id=p_plan),'[]'))
    into result from corpus_builder.acquisition_plans p where p.workspace_id=p_workspace and p.id=p_plan;
  if not found then raise insufficient_privilege using message='Plan unavailable'; end if;
  return result;
end $$;

commit;
