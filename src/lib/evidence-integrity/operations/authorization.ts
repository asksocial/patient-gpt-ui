import { timingSafeEqual } from 'node:crypto';
export function validEvidenceOperationalAuthorization(value:string|null,secret:string|undefined){
 const expected=secret?`Bearer ${secret}`:'';
 return Boolean(secret&&value&&Buffer.byteLength(value)===Buffer.byteLength(expected)&&timingSafeEqual(Buffer.from(value),Buffer.from(expected)));
}
