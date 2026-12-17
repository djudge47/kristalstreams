// Non-sensitive navigation hint only. It never grants eligibility, identifies a
// customer or changes the account. A successful sign-in consumes the hint.
const key='ks-trial-return-v1';
const maxAge=24*60*60*1000;
type StorageLike=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export function rememberTrialReturn(storage:StorageLike,now=Date.now()){try{storage.setItem(key,String(now));}catch{/* storage may be unavailable */}}
export function pendingTrialReturn(storage:StorageLike,now=Date.now()){try{const raw=storage.getItem(key);if(raw===null)return false;const at=Number(raw);if(Number.isSafeInteger(at)&&at>0&&at<=now&&now-at<=maxAge)return true;storage.removeItem(key);}catch{/* no hint */}return false;}
export function clearTrialReturn(storage:StorageLike){try{storage.removeItem(key);}catch{/* no hint */}}
