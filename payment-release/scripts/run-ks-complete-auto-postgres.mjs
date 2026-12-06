// Standalone local native PostgreSQL purchase rehearsal. No production credentials,
// host ports, provider transports, live network calls, or Docker image pulls.
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {testCompleteAutomaticPurchase} from './test-ks-complete-automatic-purchase.mjs';
const name='ks-auto-full-'+randomUUID().slice(0,12);
function run(args,input){const r=spawnSync('docker',args,{input,encoding:'utf8',timeout:90000,maxBuffer:16*1024*1024});if(r.error||r.status!==0)throw Error((r.stderr||r.error?.message||'Docker command failed').trim());return r.stdout.trim();}
const args=['exec','-i',name,'psql','-h','127.0.0.1','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'];
const sql=s=>run(args,s);
const literal=v=>{
 if(v===null||v===undefined)return 'NULL';
 if(typeof v==='boolean')return v?'true':'false';
 if(typeof v==='number'){if(!Number.isFinite(v))throw Error('invalid fixture number');return String(v);}
 if(typeof v==='bigint')return String(v);
 if(Array.isArray(v))return 'ARRAY['+v.map(literal).join(',')+']';
 if(typeof v!=='string')throw Error('unsupported fixture parameter');
 return "'"+v.replace(/'/g,"''")+"'";
};
function query(s,params=[],worker=false){
 // Fixture-only adapter; no arbitrary production SQL or real customer input.
 const statement=s.replace(/\$(\d+)/g,(_,n)=>{const i=Number(n)-1;if(i<0||i>=params.length)throw Error('missing fixture parameter');return literal(params[i]);}).trim().replace(/;$/,'');
 if(!/^select\b/i.test(statement))throw Error('fixture query must be SELECT');
 const output=sql((worker?'set session authorization ks_auto_order_worker; ':'')+"select coalesce(json_agg(t),'[]'::json)::text from ("+statement+") t;");
 return {rows:JSON.parse(output)};
}
let started=false;
try{
 run(['image','inspect','postgres:15']);
 run(['run','--detach','--pull=never','--network','none','--name',name,'-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:15']);started=true;
 let ready=false;
 for(let i=0;i<120;i++){const r=spawnSync('docker',['exec',name,'psql','-h','127.0.0.1','-X','-q','-A','-t','-U','postgres','-d','postgres','-c','select 1'],{encoding:'utf8',timeout:5000});if(r.status===0&&r.stdout.trim()==='1'){ready=true;break;}await new Promise(r=>setTimeout(r,500));}
 if(!ready)throw Error('Disposable database final TCP server did not start');
 await testCompleteAutomaticPurchase({exec:async s=>sql(s),query:async(s,p)=>query(s,p),workerQuery:async(s,p)=>query(s,p,true)});
}finally{if(started){const r=spawnSync('docker',['rm','-f','-v',name],{encoding:'utf8',timeout:45000});if(r.status!==0)throw Error('Disposable container cleanup failed: '+name);}}
