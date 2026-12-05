export const ALERT_THRESHOLDS = { job_failures: 2, dead_letters: 1, cycle_stalled: 600, lease_expired: 1, backlog: 100, latency: 300, coverage_decline: 90, database_failures: 2, binding_invalidated: 1 } as const;
export type AlertCategory = keyof typeof ALERT_THRESHOLDS;
export type OperationalMetric = { monitorId: string; principalId: string; workspaceId: string; actorId: string; enabled: boolean; claimed?: boolean; leaseUntil?: string; cycleStatus?: string; cycleStartedAt?: string; failedJobs?: number; pendingJobs?: number; oldestPendingSeconds?: number; expiredJobs?: number; inputRecords?: number; screenedRecords?: number; lastError?: string; databaseFailures?: number; bindingInvalidated?: boolean };
export const OPERATOR_ACTIONS: Record<AlertCategory,string> = {
 job_failures:'Inspect durable job failures and dependency health; retry only through governed configuration.',
 dead_letters:'Inspect dead-letter history; preserve sources and PV processing; correct the cause before governed reassessment.',
 cycle_stalled:'Inspect monitor heartbeat, durable cursor and dependency health; let valid leases expire before recovery.',
 lease_expired:'Inspect interrupted workers and subsequent lease reclamation; never reuse an expired token.',
 backlog:'Compare queue growth with the validated envelope; reduce ingestion or increase approved worker capacity.',
 latency:'Inspect oldest queued work, database latency and bounded worker progress.',
 coverage_decline:'Inspect missing/failed assessments and source changes; do not infer authorship or exclude records.',
 database_failures:'Check scoped database connectivity and external health monitoring; retain durable work.',
 binding_invalidated:'Reconcile the current source/policy snapshot before analytical counting or reporting.',
};
export function operationalSignals(metric: OperationalMetric, now=Date.now()) {
 const age=metric.cycleStartedAt?Math.max(0,(now-Date.parse(metric.cycleStartedAt))/1000):0;
 const inputs=Number(metric.inputRecords)||0,screened=Number(metric.screenedRecords)||0;
 const coverage=inputs?Math.min(100,screened*100/inputs):100;
 const values:Record<AlertCategory,number>={job_failures:Number(metric.failedJobs)||0,dead_letters:metric.cycleStatus==='dead_letter'?1:0,cycle_stalled:metric.cycleStatus==='processing'?age:0,lease_expired:(metric.claimed&&metric.leaseUntil&&Date.parse(metric.leaseUntil)<=now?1:0)+(Number(metric.expiredJobs)||0),backlog:Number(metric.pendingJobs)||0,latency:Number(metric.oldestPendingSeconds)||0,coverage_decline:coverage,database_failures:Number(metric.databaseFailures)||0,binding_invalidated:metric.bindingInvalidated&&metric.cycleStatus?1:0};
 return (Object.keys(ALERT_THRESHOLDS) as AlertCategory[]).map(category=>({category,metric:values[category],threshold:ALERT_THRESHOLDS[category],active:metric.enabled&&(category==='coverage_decline'?['completed','dead_letter'].includes(metric.cycleStatus||'')&&inputs>0&&coverage<ALERT_THRESHOLDS.coverage_decline:values[category]>=ALERT_THRESHOLDS[category])}));
}
export function operationalEnvironment(env:Record<string,string|undefined>){return env.NODE_ENV==='production'?env.VERCEL_ENV==='preview'?'staging':'production':'local';}
export function alertsEnabled(env:Record<string,string|undefined>){return env.ASKSOCIAL_EVIDENCE_FOUNDATION_ENABLED==='true'&&env.ASKSOCIAL_EVIDENCE_ALERTING_ENABLED==='true';}
export function alertProjection(event:Record<string,unknown>){
 const category=event.category as AlertCategory;
 if(!Object.hasOwn(OPERATOR_ACTIONS,category)||!['local','staging','production'].includes(String(event.environment))||!['critical','warning','recovery'].includes(String(event.severity))||!Number.isFinite(Number(event.metric))||!Number.isFinite(Number(event.threshold)))throw new Error('Invalid operational alert.');
 for(const field of ['id','monitor_id','correlation_id'])if(!/^[a-f0-9-]{36}$/i.test(String(event[field])))throw new Error('Invalid operational identifier.');
 if(!Number.isFinite(Date.parse(String(event.recorded_at))))throw new Error('Invalid operational timestamp.');
 return {category,environment:event.environment,timestamp:event.recorded_at,monitorId:event.monitor_id,severity:event.severity,metric:Number(event.metric),threshold:Number(event.threshold),correlationId:event.correlation_id,eventId:event.id,operatorAction:OPERATOR_ACTIONS[category],thresholdStatus:'provisional; requires operating-envelope review'};
}
export type AlertRpc=(name:string,args:Record<string,unknown>)=>Promise<any>;
export async function captureOperationalAlerts(rpc:AlertRpc,env:Record<string,string|undefined>,databaseFailures=0){
 if(!alertsEnabled(env))return{enabled:false,events:0};
 let after:string|null=null,events=0,scanned=0;
 // 100 monitors per scan is an explicit operating bound; overflow is unhealthy,
 // never silently reported as complete coverage.
 const metrics=await rpc('read_evidence_operational_metrics',{p_after:null,p_limit:100}) as OperationalMetric[];
 for(const metric of metrics){events+=await rpc('record_evidence_operational_alerts',{p_principal:metric.principalId,p_workspace:metric.workspaceId,p_actor:metric.actorId,p_monitor:metric.monitorId,p_environment:operationalEnvironment(env),p_signals:operationalSignals({...metric,databaseFailures}),p_config:ALERT_THRESHOLDS});scanned++;after=metric.monitorId;}
 if(metrics.length===100){const extra=await rpc('read_evidence_operational_metrics',{p_after:after,p_limit:1});if(extra.length)throw new Error('Operational monitor scan exceeds validated bound.');}
 await rpc('evidence_operational_health',{p_environment:operationalEnvironment(env),p_completed:true});
 return{enabled:true,events,scanned};
}
export function approvedAlertDestination(env:Record<string,string|undefined>){
 const destination=env.ASKSOCIAL_EVIDENCE_ALERT_WEBHOOK_URL,host=env.ASKSOCIAL_EVIDENCE_ALERT_ALLOWED_HOST,secret=env.ASKSOCIAL_EVIDENCE_ALERT_WEBHOOK_SECRET;
 if(!destination||!host||!secret)return undefined;
 const url=new URL(destination);
 if(url.protocol!=='https:'||url.hostname!==host||url.username||url.password||url.hash||url.search||/^(localhost|127\.|0\.|169\.254\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)/i.test(url.hostname))throw new Error('An explicitly approved HTTPS alert destination is required.');
 return url;
}
export async function dispatchOperationalAlerts(rpc:AlertRpc,env:Record<string,string|undefined>,transport:typeof fetch=fetch){
 if(!alertsEnabled(env))return{enabled:false,configured:false,attempted:0};
 const url=approvedAlertDestination(env),secret=env.ASKSOCIAL_EVIDENCE_ALERT_WEBHOOK_SECRET;
 if(!url||!secret)return{enabled:true,configured:false,attempted:0};
 const deliveries=await rpc('claim_evidence_operational_deliveries',{p_environment:operationalEnvironment(env),p_limit:5});let delivered=0;
 // Five bounded requests keep the 30-second lease; destination must honor the
 // stable idempotency key for ambiguous transport outcomes (at-least-once).
 await Promise.all(deliveries.map(async(d:any)=>{let success=false;try{const payload=alertProjection(d.event);const response=await transport(url,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+secret,'Idempotency-Key':payload.eventId as string},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});success=response.ok;await response.body?.cancel();}catch{/* Do not persist provider bodies/errors, which can contain secrets. */}await rpc('finish_evidence_operational_delivery',{p_delivery:d.deliveryId,p_token:d.claimToken,p_success:success});if(success)delivered++;}));
 return{enabled:true,configured:true,attempted:deliveries.length,delivered};
}
