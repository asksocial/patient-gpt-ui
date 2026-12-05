import { getSupabaseServerClient } from '../../../../lib/supabase/server';
import { validEvidenceOperationalAuthorization } from '../../../../lib/evidence-integrity/operations/authorization';
import { alertsEnabled,operationalEnvironment,approvedAlertDestination } from '../../../../lib/evidence-integrity/operations/alerts';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 const headers={'Cache-Control':'no-store'};
 if(!validEvidenceOperationalAuthorization(request.headers.get('authorization'),process.env.CRON_SECRET))return Response.json({healthy:false},{status:401,headers});
 if(!alertsEnabled(process.env))return Response.json({healthy:false,enabled:false},{status:503,headers});
 try{
  const result=await getSupabaseServerClient().rpc('evidence_operational_health',{p_environment:operationalEnvironment(process.env),p_completed:false});
  const deliveryConfigured=Boolean(approvedAlertDestination(process.env));
  const healthy=deliveryConfigured&&!result.error&&!!result.data?.lastCompletedAt&&Date.now()-Date.parse(result.data.lastCompletedAt)<300000&&result.data.needsAttention===0;
  return Response.json({healthy,enabled:true,deliveryConfigured},{status:healthy?200:503,headers});
 }catch{return Response.json({healthy:false,enabled:true},{status:503,headers});}
}
