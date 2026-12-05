import { isAdmin } from "../../../../../lib/auth/isAdmin";
import { validateSupabaseTarget } from "../../../../../lib/supabase/target";
export const dynamic="force-dynamic";
export async function GET(){
 if(!await isAdmin())return Response.json({error:"Forbidden"},{status:403});
 const names=["FOUNDATION","SOURCE_RETENTION","OBSERVATION","ASSESSMENT_WORKER","SCREENING","MONITORING","COUNTING","CLIENT_REPORTING","ROBUSTNESS","ALERTING"];
 return Response.json({purpose:"Isolated Gate 2C test instrumentation",flags:Object.fromEntries(names.map(n=>[n,process.env["ASKSOCIAL_EVIDENCE_"+n+"_ENABLED"]==="true"])),database:validateSupabaseTarget(process.env),environment:process.env.VERCEL_ENV},{headers:{"Cache-Control":"no-store"}});
}
