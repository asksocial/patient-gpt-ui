import { normalizeTherapeuticAreaId } from '../../analytics/coverage';
type SavedAccess = { enabled: boolean; workspaceId: unknown; therapeuticArea?: unknown; resolve: (workspace: unknown, receipt: unknown) => Promise<Record<string,unknown>> };
/** Read-time projection only. Stored history and non-integrity analytics survive. */
export async function projectSavedEvidence<T>(value:T,access:SavedAccess):Promise<T>{
 const serialized=JSON.stringify(value);
 if(!serialized?.includes('"evidenceIntegrity"'))return value;
 const ids=new Set<string>();
 JSON.parse(serialized,(key,entry)=>{if(key==='evidenceIntegrity'&&typeof entry?.receiptId==='string')ids.add(entry.receiptId);return entry;});
 const permitted=new Map<string,Record<string,unknown>>();
 if(access.enabled&&typeof access.workspaceId==='string'){
  // Existing list endpoints return at most 100 products. Unsupported larger
  // nested histories withhold extra summaries, never alter analytical counts.
  const candidates=[...ids].slice(0,100);
  for(let start=0;start<candidates.length;start+=5)await Promise.all(candidates.slice(start,start+5).map(async id=>{
   try{const summary=await access.resolve(access.workspaceId,id);
    if(access.therapeuticArea&&normalizeTherapeuticAreaId(String(summary.scopeTherapeuticArea))!==normalizeTherapeuticAreaId(String(access.therapeuticArea)))return;
    permitted.set(id,summary);
   }catch{/* Denied, disabled, stale or unavailable summaries are withheld. */}
  }));
 }
 return JSON.parse(serialized,(key,entry)=>key==='evidenceIntegrity'?permitted.get(entry?.receiptId):entry) as T;
}
