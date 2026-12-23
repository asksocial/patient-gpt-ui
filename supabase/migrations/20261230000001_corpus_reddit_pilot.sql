begin;

alter table corpus_builder.acquisition_work add column dataset_expires_at timestamptz;
alter table corpus_builder.acquisition_plans add column dataset_account_id text;
alter table corpus_builder.acquisition_plans add foreign key (provider,dataset_account_id)
  references corpus_builder.exclusive_provider_accounts(provider,account_id);
alter table corpus_builder.acquisition_work drop constraint acquisition_work_review_code_check;
alter table corpus_builder.acquisition_work add constraint acquisition_work_review_code_check check (
  review_code in ('ambiguous','schema','partial','usage','limit','retries','deadline','withdrawn','provider','dataset_unavailable')
);

-- Observation details are purged on revision expiry and record withdrawal.
create table corpus_builder.observation_lineage (
  workspace_id uuid not null,
  observation_id uuid not null,
  record_kind text not null check (record_kind in ('post','comment')),
  root_native_id text not null check (root_native_id ~ '^t3_[a-z0-9]{1,37}$'),
  parent_native_id text check (parent_native_id ~ '^t[13]_[a-z0-9]{1,37}$'),
  community text not null check (community ~ '^[a-z0-9_]{1,40}$'),
  title text check (length(title) between 1 and 500),
  score bigint,
  attribution text not null,
  comment_query_mentioned boolean,
  check ((record_kind='post' and parent_native_id is null and attribution='search_result' and comment_query_mentioned is null)
    or (record_kind='comment' and parent_native_id is not null and title is null and attribution='inherited'
      and comment_query_mentioned is not null)),
  primary key (workspace_id,observation_id),
  foreign key (workspace_id,observation_id)
    references corpus_builder.observation_details(workspace_id,observation_id) on delete cascade
);
alter table corpus_builder.observation_lineage enable row level security;
revoke all on corpus_builder.observation_lineage from public,anon,authenticated,authenticator,service_role;

-- Plan limits are enforced inside the existing atomic approval transaction.
create function corpus_builder.validate_reddit_pilot_plan(p_workspace uuid,p_plan jsonb)
returns void language plpgsql set search_path='' as $$
declare keywords text[];
begin
  if (p_plan->>'provider',p_plan->>'platform',p_plan->>'mapping_ref',p_plan->>'concurrency')
    is distinct from ('apify','reddit','reddit-pilot:v1','1')
    or jsonb_array_length(p_plan->'jobs')<>5 then
    raise invalid_parameter_value using message='Invalid Reddit pilot plan';
  end if;
  select array_agg(q.expression order by q.expression collate "C") into keywords
    from jsonb_array_elements(p_plan->'jobs') as item(value)
    join corpus_builder.queries q on q.workspace_id=p_workspace and q.id=(value->>'query_id')::uuid
      and q.protocol_id=(p_plan->>'protocol_id')::uuid
    where (value->>'start')::timestamptz='2026-12-01T00:00:00Z'::timestamptz
      and (value->>'end')::timestamptz='2026-12-08T00:00:00Z'::timestamptz
      and (value->>'max_rows')::int=20 and (value->>'cents')::bigint=20;
  if keywords is distinct from array['GLP-1','Mounjaro','Ozempic','semaglutide','tirzepatide'] then
    raise invalid_parameter_value using message='Invalid Reddit pilot allocation';
  end if;
  if not exists (
    select 1 from corpus_builder.exclusive_provider_accounts
      where provider='apify' and account_id=p_plan->>'dataset_account_id'
  ) then raise insufficient_privilege using message='Reddit pilot account is not enrolled'; end if;
  if not exists (
    select 1 from corpus_builder.protocols where workspace_id=p_workspace
      and id=(p_plan->>'protocol_id')::uuid and retain_days=30 and budget_cents=100
  ) then raise invalid_parameter_value using message='Invalid Reddit pilot protocol'; end if;
end $$;
revoke all on function corpus_builder.validate_reddit_pilot_plan(uuid,jsonb)
  from public,anon,authenticated,authenticator,service_role;

create function corpus_builder.validate_reddit_pilot_page(p_workspace uuid,p_attempt uuid,p_rows jsonb)
returns void language plpgsql set search_path='' as $$
begin
  if exists (
    select 1 from jsonb_array_elements(p_rows) as item(row)
    where jsonb_typeof(row->'lineage') is distinct from 'object'
      or (row->'lineage') - array['kind','root_id','parent_id','community','title','score','attribution','comment_query_mentioned'] <> '{}'::jsonb
      or jsonb_typeof(row->'published_at') is distinct from 'string'
      or row->>'source_url' is null or row->>'source_url' !~ '^https://www\.reddit\.com/r/[a-zA-Z0-9_]+/comments/'
      or row->>'author_key' is not null or row->>'match_kind' is distinct from 'returned'
      or not coalesce((
        (row->'lineage'->>'kind'='post' and row->>'post_id'=row->'lineage'->>'root_id'
          and row->>'post_id' ~ '^t3_[a-z0-9]{1,37}$')
        or (row->'lineage'->>'kind'='comment' and row->>'post_id' ~ '^t1_[a-z0-9]{1,37}$'
          and jsonb_typeof(row->'lineage'->'comment_query_mentioned')='boolean'
          and row->>'post_id'<>row->'lineage'->>'parent_id'
          and (row->'lineage'->>'parent_id'=row->'lineage'->>'root_id' or row->'lineage'->>'parent_id' ~ '^t1_[a-z0-9]{1,37}$'))
       ),false)
  ) then raise invalid_parameter_value using message='Invalid normalized pilot lineage'; end if;

  if exists (
    with observations as (
      select l.record_kind as kind,l.root_native_id as root
      from corpus_builder.observations o join corpus_builder.observation_lineage l
        on (l.workspace_id,l.observation_id)=(o.workspace_id,o.id)
      where o.workspace_id=p_workspace and o.attempt_id=p_attempt
      union all
      select row->'lineage'->>'kind',row->'lineage'->>'root_id' from jsonb_array_elements(p_rows) as item(row)
    )
    select 1 from observations group by kind having count(*)>10
    union all
    select 1 from observations where kind='comment' group by root having count(*)>1
  ) then raise invalid_parameter_value using message='Reddit pilot record allocation exceeded'; end if;
end $$;
revoke all on function corpus_builder.validate_reddit_pilot_page(uuid,uuid,jsonb)
  from public,anon,authenticated,authenticator,service_role;

create or replace function public.corpus_acquisition_approve(p_principal text,p_workspace uuid,p_actor text,p_plan jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  plan corpus_builder.acquisition_plans;
  v_protocol uuid := (p_plan->>'protocol_id')::uuid;
  v_job uuid;
  v_attempt uuid;
  item jsonb;
  v_query uuid;
  digest bytea;
  hours integer := (p_plan->>'hours')::integer;
begin
  perform corpus_builder.guard(p_principal,p_workspace,p_actor,true);
  if jsonb_typeof(p_plan->'jobs') is distinct from 'array' or hours is null or hours not between 1 and 72
    or octet_length(p_plan::text)>50000 then
    raise invalid_parameter_value using message='Invalid acquisition plan';
  end if;
  if jsonb_array_length(p_plan->'jobs') not between 1 and 50 then
    raise invalid_parameter_value using message='Plan must explicitly list one to fifty jobs';
  end if;
  perform 1 from corpus_builder.protocols p where p.workspace_id=p_workspace and p.id=v_protocol
    and p.platform=p_plan->>'platform' and p.source_policy_ref=p_plan->>'source_policy_ref'
    and p.retention_policy_ref=p_plan->>'retention_policy_ref';
  if not found then raise insufficient_privilege using message='Approved source and retention policy required'; end if;
  if p_plan->>'normalization_version'='reddit-pilot-v1' or p_plan->>'mapping_ref'='reddit-pilot:v1' then
    if p_plan->>'normalization_version' is distinct from 'reddit-pilot-v1' then
      raise invalid_parameter_value using message='Invalid Reddit normalization version';
    end if;
    perform corpus_builder.validate_reddit_pilot_plan(p_workspace,p_plan);
  end if;
  digest := sha256(convert_to(p_plan::text,'UTF8'));
  select * into plan from corpus_builder.acquisition_plans a
    where a.workspace_id=p_workspace and a.request_key=p_plan->>'request_key';
  if found then
    if plan.request_digest<>digest then raise invalid_parameter_value using message='Plan replay differs'; end if;
    return plan.id;
  end if;
  insert into corpus_builder.acquisition_plans(workspace_id,protocol_id,request_key,request_digest,provider,
    mapping_ref,mapping_digest,normalization_version,concurrency_limit,approved_by,deadline,dataset_account_id)
    values(p_workspace,v_protocol,p_plan->>'request_key',digest,p_plan->>'provider',p_plan->>'mapping_ref',
      p_plan->>'mapping_digest',p_plan->>'normalization_version',(p_plan->>'concurrency')::integer,
      p_actor,clock_timestamp()+make_interval(hours=>hours),
      case when p_plan->>'normalization_version'='reddit-pilot-v1' then p_plan->>'dataset_account_id' end)
    returning * into plan;
  for item in select value from jsonb_array_elements(p_plan->'jobs') loop
    v_query := (item->>'query_id')::uuid;
    perform 1 from corpus_builder.queries q where q.workspace_id=p_workspace
      and q.protocol_id=plan.protocol_id and q.id=v_query
      and length(q.expression)<=1024 and q.expression !~ '[[:cntrl:]]';
    if not found then raise invalid_parameter_value using message='Query unavailable or invalid'; end if;
    v_job := public.corpus_builder_queue(p_principal,p_workspace,p_actor,v_query,
      (item->>'start')::timestamptz,(item->>'end')::timestamptz);
    perform 1 from corpus_builder.attempts a where a.workspace_id=p_workspace and a.job_id=v_job;
    if found then raise invalid_parameter_value using message='Plan job already has an attempt'; end if;
    v_attempt := public.corpus_builder_reserve(p_principal,p_workspace,p_actor,v_job,
      plan.id::text,plan.id::text,(item->>'max_rows')::integer,(item->>'cents')::bigint);
    insert into corpus_builder.acquisition_work(workspace_id,plan_id,job_id,attempt_id,max_rows)
      values(p_workspace,plan.id,v_job,v_attempt,(item->>'max_rows')::integer);
  end loop;
  perform corpus_builder.audit(p_workspace,p_actor,'acquisition.approved',plan.id);
  return plan.id;
end $$;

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

create or replace function public.corpus_acquisition_resume(p_principal text,p_workspace uuid,p_actor text,p_work uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform corpus_builder.guard(p_principal,p_workspace,p_actor,true);
  update corpus_builder.acquisition_work set phase=case
    when dataset_id is not null then 'paging' when run_id is not null then 'running'
    when submitted_at is not null then 'submitting' else 'ready' end,
    failures=0,review_code=null,next_at=clock_timestamp()
    where workspace_id=p_workspace and id=p_work and phase='review'
      and not (review_code='ambiguous' and exists (
        select 1 from corpus_builder.acquisition_plans p
        where p.workspace_id=p_workspace and p.id=acquisition_work.plan_id
          and p.normalization_version='reddit-pilot-v1'
      ));
  if not found then raise insufficient_privilege using message='Acquisition review unavailable'; end if;
  perform corpus_builder.audit(p_workspace,p_actor,'acquisition.resumed',p_work);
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

create or replace function public.corpus_builder_page(p_principal text, p_workspace uuid, p_actor text,
  p_attempt uuid, p_offset integer, p_rows jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  attempt corpus_builder.attempts;
  size integer;
  digest bytea;
  saved_digest bytea;
  item record;
  job corpus_builder.jobs;
  protocol corpus_builder.protocols;
  source corpus_builder.social_records;
  revision uuid;
  observation uuid;
  identity bytea;
  content_hash bytea;
  published timestamptz;
  collected timestamptz;
  missing text[];
  pilot boolean;
  provider_deadline timestamptz;
begin
  perform corpus_builder.guard(p_principal, p_workspace, p_actor, true);
  select * into attempt from corpus_builder.attempts where workspace_id=p_workspace and id=p_attempt;
  if not found then raise insufficient_privilege using message = 'Attempt unavailable'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or octet_length(p_rows::text) > 1000000 then
    raise invalid_parameter_value using message = 'Bounded dataset page required';
  end if;
  size := jsonb_array_length(p_rows);
  if size not between 1 and 100 then raise invalid_parameter_value using message = 'Invalid page size'; end if;
  digest := sha256(convert_to(p_rows::text,'UTF8'));
  select payload_digest into saved_digest from corpus_builder.pages
    where workspace_id=p_workspace and attempt_id=p_attempt and page_offset=p_offset;
  if found then
    if digest is distinct from saved_digest then
      raise invalid_parameter_value using message = 'Page replay conflicts with recorded payload';
    end if;
    return attempt.next_offset;
  end if;
  select p.normalization_version='reddit-pilot-v1',w.dataset_expires_at into pilot,provider_deadline
    from corpus_builder.acquisition_work w join corpus_builder.acquisition_plans p
      on (p.workspace_id,p.id)=(w.workspace_id,w.plan_id)
    where w.workspace_id=p_workspace and w.attempt_id=p_attempt;
  if pilot then
    if provider_deadline is null or provider_deadline<=clock_timestamp() then
      raise invalid_parameter_value using message='Provider dataset no longer available';
    end if;
    perform corpus_builder.validate_reddit_pilot_page(p_workspace,p_attempt,p_rows);
  end if;
  -- Existing checkpoints use their original digest even if their historic shape differs.
  if exists (
    select 1 from jsonb_array_elements(p_rows) as row(value)
    where jsonb_typeof(value) is distinct from 'object'
       or case when jsonb_typeof(value)='object' then
          value - (array['post_id','content','collected_at','published_at','source_url','author_key','engagement','match_kind']
            || case when pilot then array['lineage'] else array[]::text[] end) <> '{}'::jsonb
          else false end
  ) then raise invalid_parameter_value using message='Unexpected normalized source field'; end if;
  if attempt.status <> 'running' or p_offset is distinct from attempt.next_offset
    or size > attempt.expected_rows-attempt.next_offset then
    raise invalid_parameter_value using message = 'Attempt or page checkpoint does not accept this page';
  end if;
  select * into strict job from corpus_builder.jobs where workspace_id=p_workspace and id=attempt.job_id;
  select * into strict protocol from corpus_builder.protocols where workspace_id=p_workspace and id=job.protocol_id;
  insert into corpus_builder.pages(workspace_id,attempt_id,page_offset,row_count,payload_digest)
    values (p_workspace,p_attempt,p_offset,size,digest);
  for item in select value as row, ordinality::integer as ordinal
    from jsonb_array_elements(p_rows) with ordinality
  loop
    if jsonb_typeof(item.row) <> 'object'
      or length(btrim(item.row->>'post_id')) is null
      or length(btrim(item.row->>'post_id')) not between 1 and 200
      or jsonb_typeof(item.row->'content') is distinct from 'string' then
      raise invalid_parameter_value using message = 'Native post identity and content required';
    end if;
    published := (item.row->>'published_at')::timestamptz;
    collected := (item.row->>'collected_at')::timestamptz;
    if collected is null or not isfinite(collected) or collected > clock_timestamp()
      or (published is not null and (published < job.slice_start or published >= job.slice_end or published > collected)) then
      raise invalid_parameter_value using message = 'Invalid collection or publication time';
    end if;
    if collected + make_interval(days => protocol.retain_days) <= clock_timestamp() then
      raise invalid_parameter_value using message = 'Source retention window expired';
    end if;
    identity := sha256(convert_to(jsonb_build_array(protocol.platform,btrim(item.row->>'post_id'))::text,'UTF8'));
    insert into corpus_builder.social_records(workspace_id,platform,identity_digest,native_post_id)
      values (p_workspace,protocol.platform,identity,btrim(item.row->>'post_id'))
      on conflict (workspace_id,identity_digest) do nothing;
    select * into strict source from corpus_builder.social_records where workspace_id=p_workspace and identity_digest=identity;
    if source.withdrawn_at is not null then
      raise invalid_parameter_value using message = 'Source record has been withdrawn';
    end if;
    content_hash := sha256(convert_to(
      case when pilot then jsonb_build_array(item.row->>'content',item.row->'lineage'->>'title')::text
        else item.row->>'content' end,'UTF8'));
    insert into corpus_builder.source_revisions(workspace_id,record_id,content_digest)
      values (p_workspace,source.id,content_hash)
      on conflict (workspace_id,record_id,content_digest) do nothing returning id into revision;
    if revision is not null then
      insert into corpus_builder.source_content(workspace_id,revision_id,content,expires_at,retention_policy_ref)
        values(p_workspace,revision,item.row->>'content',collected + make_interval(days => protocol.retain_days),
          protocol.retention_policy_ref);
    else
      select id into strict revision from corpus_builder.source_revisions
        where workspace_id=p_workspace and record_id=source.id and content_digest=content_hash;
      -- Reobservation never lengthens retention, and a stricter protocol can shorten it.
      update corpus_builder.source_content
        set retention_policy_ref=case
              when collected + make_interval(days => protocol.retain_days)<expires_at
                then protocol.retention_policy_ref else retention_policy_ref end,
            expires_at=least(expires_at,collected + make_interval(days => protocol.retain_days))
        where workspace_id=p_workspace and revision_id=revision and expires_at > clock_timestamp();
      if not found then raise invalid_parameter_value using message = 'Source revision is no longer retainable'; end if;
    end if;
    missing := array_remove(array[
      case when published is null then 'published_at' end,
      case when item.row->>'source_url' is null then 'source_url' end,
      case when item.row->>'author_key' is null then 'author' end,
      case when item.row->>'engagement' is null then 'engagement' end],null);
    insert into corpus_builder.observations(workspace_id,attempt_id,query_id,page_offset,row_ordinal,
      record_id,revision_id,published_at,collected_at,engagement,missing_fields)
      values (p_workspace,p_attempt,attempt.query_id,p_offset,item.ordinal,source.id,revision,
        published,collected,(item.row->>'engagement')::bigint,missing) returning id into observation;
    insert into corpus_builder.observation_details values
      (p_workspace,observation,item.row->>'source_url',item.row->>'author_key');
    if pilot then
      insert into corpus_builder.observation_lineage(workspace_id,observation_id,record_kind,root_native_id,parent_native_id,
        community,title,score,attribution,comment_query_mentioned)
      values(p_workspace,observation,item.row->'lineage'->>'kind',item.row->'lineage'->>'root_id',
        item.row->'lineage'->>'parent_id',item.row->'lineage'->>'community',item.row->'lineage'->>'title',
        (item.row->'lineage'->>'score')::bigint,item.row->'lineage'->>'attribution',
        (item.row->'lineage'->>'comment_query_mentioned')::boolean);
    end if;
    insert into corpus_builder.query_matches values
      (p_workspace,observation,attempt.query_id,coalesce(item.row->>'match_kind','returned'));
  end loop;
  update corpus_builder.attempts set next_offset=p_offset+size where workspace_id=p_workspace and id=p_attempt;
  perform corpus_builder.audit(p_workspace,p_actor,'page.committed',p_attempt);
  return p_offset+size;
end $$;

create or replace function public.corpus_builder_freeze_frame(p_principal text,p_workspace uuid,p_actor text,p_protocol uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  entries jsonb;
  digest bytea;
  frame uuid;
begin
  perform corpus_builder.guard(p_principal,p_workspace,p_actor,true);
  perform 1 from corpus_builder.protocols where workspace_id=p_workspace and id=p_protocol;
  if not found then raise insufficient_privilege using message = 'Protocol unavailable'; end if;
  select jsonb_agg(jsonb_build_object('record_id',s.record_id,'revision_id',s.revision_id,
      'observation_id',s.observation_id,'identity',encode(s.identity_digest,'hex'),
      'revision',encode(s.content_digest,'hex'),'observation',encode(s.observation_digest,'hex'))
      order by s.identity_digest) into entries
    from (
      select distinct on (o.record_id) o.record_id,o.revision_id,o.id as observation_id,
        r.identity_digest,v.content_digest,
        sha256(convert_to((jsonb_build_array(extract(epoch from o.published_at),extract(epoch from o.collected_at),
          o.engagement,o.missing_fields,d.author_key,d.source_url,m.match_kind) ||
          case when l.observation_id is null then '[]'::jsonb else jsonb_build_array(
            l.record_kind,l.root_native_id,l.parent_native_id,l.community,l.title,l.score,l.attribution,l.comment_query_mentioned) end)::text,'UTF8')) as observation_digest
      from corpus_builder.observations o
      join corpus_builder.attempts a on (a.workspace_id,a.id)=(o.workspace_id,o.attempt_id)
      join corpus_builder.jobs j on (j.workspace_id,j.id)=(a.workspace_id,a.job_id)
      join corpus_builder.social_records r on (r.workspace_id,r.id)=(o.workspace_id,o.record_id)
      join corpus_builder.source_revisions v on (v.workspace_id,v.id)=(o.workspace_id,o.revision_id)
      join corpus_builder.source_content c on (c.workspace_id,c.revision_id)=(o.workspace_id,o.revision_id)
      join corpus_builder.observation_details d on (d.workspace_id,d.observation_id)=(o.workspace_id,o.id)
      left join corpus_builder.observation_lineage l on (l.workspace_id,l.observation_id)=(o.workspace_id,o.id)
      join corpus_builder.query_matches m on (m.workspace_id,m.observation_id,m.query_id)=(o.workspace_id,o.id,o.query_id)
      where o.workspace_id=p_workspace and j.protocol_id=p_protocol and a.status='succeeded'
        and r.withdrawn_at is null and c.expires_at>clock_timestamp()
      order by o.record_id,o.collected_at desc,(m.match_kind='confirmed') desc,v.content_digest,observation_digest,o.id
      limit 10001
    ) s;
  if entries is null or jsonb_array_length(entries)>10000 then
    raise invalid_parameter_value using message = 'Frame requires between one and ten thousand eligible records';
  end if;
  select sha256(convert_to(jsonb_agg(jsonb_build_array(x->'identity',x->'revision',x->'observation') order by n)::text,'UTF8'))
    into digest from jsonb_array_elements(entries) with ordinality as e(x,n);
  insert into corpus_builder.frames(workspace_id,protocol_id,input_digest,record_count)
    values (p_workspace,p_protocol,digest,jsonb_array_length(entries))
    on conflict (workspace_id,protocol_id,input_digest) do nothing returning id into frame;
  if frame is null then
    select id into strict frame from corpus_builder.frames
      where workspace_id=p_workspace and protocol_id=p_protocol and input_digest=digest;
    return frame;
  end if;
  insert into corpus_builder.frame_entries(workspace_id,frame_id,record_id,revision_id,observation_id)
    select p_workspace,frame,e.record_id,e.revision_id,e.observation_id
    from jsonb_to_recordset(entries) as e(record_id uuid,revision_id uuid,observation_id uuid);
  perform corpus_builder.audit(p_workspace,p_actor,'frame.frozen',frame);
  return frame;
end $$;

commit;
