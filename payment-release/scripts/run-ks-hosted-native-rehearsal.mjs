// Native test runner. Only the disposable database server runs under a reduced UID.
// No host account changes, production credentials or external service requests.
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,rm,chown,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {randomBytes} from 'node:crypto';
import pg from 'pg';
import {testCompleteAutomaticPurchase} from './test-ks-complete-automatic-purchase.mjs';
if(process.env.VERCEL_ENV!=='preview'||process.env.KS_LIVE_RUNTIME_ENABLED!=='false'||process.env.KS_LIVE_PAYMENTS_ENABLED!=='false'||process.env.STRIPE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.KS_LIVE_ROOMBA_API_KEY)throw Error('native rehearsal must be isolated');
if(process.platform!=='linux')throw Error('native rehearsal requires Linux');
const root=await mkdtemp(join(tmpdir(),'ks-native-fixture-'));
const identity=process.getuid?.()===0?{uid:65534,gid:65534}:{};
const cleanEnv={PATH:process.env.PATH,HOME:root,TMPDIR:root,LANG:'C'};
const port=()=>new Promise((resolve,reject)=>{const s=createServer();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(e=>e?reject(e):resolve(p));});});
const exited=child=>new Promise(resolve=>{if(child.exitCode!==null||child.signalCode!==null)resolve();else child.once('exit',resolve);});
try{
 if(identity.uid!==undefined)await chown(root,identity.uid,identity.gid);
 const bootstrap=join(root,'server.mjs');
 await writeFile(bootstrap,`import EmbeddedPostgres from 'embedded-postgres';
const [databaseDir,port,password]=process.argv.slice(2);
const cluster=new EmbeddedPostgres({databaseDir,port:Number(port),user:'postgres',password,persistent:false,createPostgresUser:false,autoRehydrateSymlinks:true,initdbFlags:['--locale=C','--encoding=UTF8'],postgresFlags:['-h','127.0.0.1','-k',process.env.HOME],onLog:()=>{},onError:console.error});
try{await cluster.initialise();await cluster.start();process.send('ready');}catch(e){console.error('Disposable PostgreSQL start failed:',e.message);process.exit(1);}
let stopping=false;
async function stop(){if(stopping)return;stopping=true;try{await cluster.stop();process.exit(0);}catch(e){console.error(e.message);process.exit(1);}}
process.on('message',m=>{if(m==='stop')void stop();});
process.on('disconnect',stop);
process.on('SIGTERM',stop);
`,{mode:0o644});
 const npm=spawnSync('npm',['install','--prefix',root,'--no-save','--package-lock=false','--ignore-scripts','--no-audit','--no-fund','embedded-postgres@15.20.0-beta.19'],{...identity,cwd:root,stdio:'inherit',env:cleanEnv,timeout:90000});
 if(npm.error||npm.status!==0)throw Error('isolated native PostgreSQL dependency unavailable: '+(npm.error?.message??npm.status));
 for(const [tier,connections] of [['bronze',1],['silver',2],['gold',3],['platinum',5]]){
  const password=randomBytes(24).toString('hex'),p=await port();
  const child=spawn(process.execPath,[bootstrap,join(root,'db-'+tier),String(p),password],{...identity,cwd:root,env:cleanEnv,stdio:['ignore','inherit','inherit','ipc']});
  const done=exited(child);
  let client;
  try{
   await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('native database startup timeout')),30000);const finish=(e)=>{clearTimeout(timer);e?reject(e):resolve();};child.once('message',m=>finish(m==='ready'?null:Error('unexpected database response')));child.once('error',finish);child.once('exit',code=>finish(Error('native database exited '+code)));});
   const connect=async()=>{const c=new pg.Client({host:'127.0.0.1',port:p,user:'postgres',password,database:'postgres',connectionTimeoutMillis:5000,query_timeout:15000});await c.connect();return c;};
   client=await connect();
   const query=async(c,s,params=[])=>{
    const statement=s.trim().replace(/;$/,'');
    if(!/^select\b/i.test(statement))throw Error('fixture query must be SELECT');
    const r=await c.query("select coalesce(json_agg(t),'[]'::json) as v from ("+statement+") t",params);
    return {rows:r.rows[0].v};
   };
   await testCompleteAutomaticPurchase({exec:s=>client.query(s),query:(s,p)=>query(client,s,p),workerQuery:async(s,p)=>{const worker=await connect();try{await worker.query('set session authorization ks_auto_order_worker');return await query(worker,s,p);}finally{await worker.end();}}},{tier,connections});
  }finally{
   if(client)await client.end();
   if(child.connected)child.send('stop');
   const timer=setTimeout(()=>child.kill('SIGTERM'),10000);await done;clearTimeout(timer);
  }
 }
 console.log('PASS: native catalog checkout-to-fulfillment rehearsal across all four tiers; zero real payments, provider credits, email or production writes');
}finally{await rm(root,{recursive:true,force:true});}
