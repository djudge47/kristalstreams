// Local PostgreSQL fixture adapter only. Never acquires a network connection.
// Re-check disposable database identity on the supplied client for every call.
export function createFixturePostgresTrialStore({env={},client}={}){
 const invoke=async(name,args,casts)=>{
  if(env.VERCEL_ENV!=='preview'||env.KS_SELF_SERVICE_TRIAL_MODE!=='fixture'||!client)throw Error('fixture_store_locked');
  const {rows:[db]}=await client.query('select current_database() db,current_user role');
  if(db?.db!=='ks_trial_fixture'||db.role!=='service_role')throw Error('fixture_database_required');
  const params=casts.map((t,i)=>`$${i+1}::${t}`).join(',');
  const {rows:[row]}=await client.query(`select ks_trial_fixture_private.${name}(${params}) as value`,args);
  if(!row||!Object.hasOwn(row,'value'))throw Error('fixture_response_invalid');return row.value;
 };
 return {
  inspect:i=>invoke('inspect',[i],['jsonb']),
  claim:(a,i)=>invoke('claim',[a,i],['jsonb','jsonb']),
  checkDispatch:(a,i)=>invoke('dispatch_ok',[a,i],['uuid','jsonb']),
  markVerified:(a,i,v)=>invoke('verified',[a,i,v],['uuid','jsonb','jsonb']),
  markUncertain:(a,i)=>invoke('uncertain',[a,i],['uuid','jsonb']),
  complete:(a,i,v,u)=>invoke('complete',[a,i,v,u],['uuid','jsonb','jsonb','text']),
  readLogin:(a,i)=>invoke('read_login',[i,a],['jsonb','uuid'])
 };
}
