// Test-only runner: temporary native PostgreSQL 15, synthetic services, no production credentials.
// Dependencies are installed into a temporary directory, never into the production dependency tree.
import {spawnSync} from 'node:child_process';
import {mkdtemp,rm,mkdir,chown} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createServer} from 'node:net';
import {randomBytes} from 'node:crypto';
import pg from 'pg';
import {testCompleteAutomaticPurchase} from './test-ks-complete-automatic-purchase.mjs';
if(process.env.VERCEL_ENV!=='preview'||process.env.KS_LIVE_RUNTIME_ENABLED!=='false'||process.env.KS_LIVE_PAYMENTS_ENABLED!=='false'||process.env.STRIPE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.KS_LIVE_ROOMBA_API_KEY)throw Error('native rehearsal must be isolated');
if(process.platform!=='linux')throw Error('native rehearsal requires Linux');
// Vercel builds run as root. Drop privileges in a child without changing host users or PostgreSQL security.
if(process.getuid?.()===0){
 const home=await mkdtemp(join(tmpdir(),'ks-unprivileged-'));
 try{await chown(home,65534,65534);const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url)],{uid:65534,gid:65534,env:{PATH:process.env.PATH,HOME:home,TMPDIR:home,VERCEL_ENV:'preview',KS_LIVE_RUNTIME_ENABLED:'false',KS_LIVE_PAYMENTS_ENABLED:'false'},stdio:'inherit',timeout:180000});if(child.error||child.status!==0)throw Error('unprivileged native rehearsal failed');}finally{await rm(home,{recursive:true,force:true});}
 process.exit(0);
}
const root=await mkdtemp(join(tmpdir(),'ks-native-fixture-'));
const port=()=>new Promise((resolve,reject)=>{const s=createServer();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(e=>e?reject(e):resolve(p));});});
try{
 const prefix=join(root,'deps');await mkdir(prefix);
 const npm=spawnSync('npm',['install','--prefix',prefix,'--no-save','--package-lock=false','--ignore-scripts','--no-audit','--no-fund','embedded-postgres@15.20.0-beta.19'],{stdio:'inherit',env:{PATH:process.env.PATH,HOME:root,TMPDIR:root},timeout:90000});
 if(npm.error||npm.status!==0)throw Error('isolated native PostgreSQL dependency unavailable');
 const req=createRequire(join(prefix,'fixture.cjs'));
 const {default:EmbeddedPostgres}=await import(pathToFileURL(req.resolve('embedded-postgres')).href);
 for(const [tier,connections] of [['bronze',1],['silver',2],['gold',3],['platinum',5]]){
  const password=randomBytes(24).toString('hex'),p=await port();
  const cluster=new EmbeddedPostgres({databaseDir:join(root,'db-'+tier),port:p,user:'postgres',password,persistent:false,createPostgresUser:false,autoRehydrateSymlinks:true,initdbFlags:['--locale=C','--encoding=UTF8'],postgresFlags:['-h','127.0.0.1','-k',root],onLog:()=>{},onError:()=>{}});
  const connect=async()=>{const c=new pg.Client({host:'127.0.0.1',port:p,user:'postgres',password,database:'postgres',connectionTimeoutMillis:5000,query_timeout:15000});await c.connect();return c;};
  let client,started=false;
  try{
   await cluster.initialise();await cluster.start();started=true;client=await connect();
   const query=async(c,s,params=[])=>{
    const statement=s.trim().replace(/;$/,'');
    if(!/^select\b/i.test(statement))throw Error('fixture query must be SELECT');
    const r=await c.query("select coalesce(json_agg(t),'[]'::json) as v from ("+statement+") t",params);
    return {rows:r.rows[0].v};
   };
   await testCompleteAutomaticPurchase({exec:s=>client.query(s),query:(s,p)=>query(client,s,p),workerQuery:async(s,p)=>{const worker=await connect();try{await worker.query('set session authorization ks_auto_order_worker');return await query(worker,s,p);}finally{await worker.end();}}},{tier,connections});
  }finally{if(client)await client.end();if(started)await cluster.stop();}
 }
 console.log('PASS: native catalog checkout-to-fulfillment rehearsal across all four tiers; zero real payments, provider credits, email or production writes');
}finally{await rm(root,{recursive:true,force:true});}
