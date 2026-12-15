import {mkdtemp,rm,chmod,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pg_ctl,initdb,postgres} from '@embedded-postgres/linux-x64';
import pg from 'pg';
import net from 'node:net';
export async function isolatedPostgres({tls=false}={}){
 const root=await mkdtemp(path.join(tmpdir(),'ks-native-pg-'));
 await chmod(root,0o700);
 const data=path.join(root,'db'),log=path.join(root,'server.log');
 const port=await new Promise((resolve,reject)=>{const server=net.createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const port=server.address().port;server.close(()=>resolve(port));});});
 const env={PATH:process.env.PATH,HOME:root,LANG:'C',LC_ALL:'C',TZ:'UTC'};
 const call=(bin,args)=>{const x=spawnSync(bin,args,{env,encoding:'utf8',timeout:60000});if(x.status!==0)throw Error([bin,args.join(' '),x.error?.message,x.stderr,x.stdout].join('\n'));return x.stdout;};
 let started=false,clients=[];
 try{
  console.log('Native engine: '+call(postgres,['--version']).trim());
  if(tls){call('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',path.join(root,'server.key'),'-out',path.join(root,'server.crt')]);await chmod(path.join(root,'server.key'),0o600);}
  const ca=tls?await readFile(path.join(root,'server.crt'),'utf8'):null;
  call(initdb,['-D',data,'-U','postgres','--auth-local=trust','--auth-host=trust','--no-locale','-E','UTF8']);
  call(pg_ctl,['-D',data,'-l',log,'-o',"-c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c port="+port+" -c max_connections=30 -c statement_timeout=15000 -c lock_timeout=10000"+(tls?" -c ssl=on -c ssl_cert_file="+path.join(root,"server.crt")+" -c ssl_key_file="+path.join(root,"server.key"):""),'-w','start']);
  started=true;
  const connect=async(user='postgres',secure=tls)=>{const c=new pg.Client({host:'127.0.0.1',port,user,database:'postgres',connectionTimeoutMillis:5000,ssl:secure?{ca,rejectUnauthorized:true}:false});await c.connect();clients.push(c);return c;};
  const admin=await connect();
  const info=(await admin.query("select current_setting('server_version') as version, current_setting('listen_addresses') as listen_addresses, current_database() as db, session_user as role")).rows[0];
  if(info.version!=='15.14'||info.listen_addresses!=='127.0.0.1'||info.db!=='postgres'||info.role!=='postgres')throw Error('native isolation verification failed');
  return {connect,admin,ca,async close(){for(const c of clients)await c.end().catch(()=>{});if(started)call(pg_ctl,['-D',data,'-m','immediate','-w','stop']);await rm(root,{recursive:true,force:true});}};
 }catch(e){try{console.error(await readFile(log,'utf8'));}catch{}for(const c of clients)await c.end().catch(()=>{});if(started)try{call(pg_ctl,['-D',data,'-m','immediate','-w','stop']);}catch{}await rm(root,{recursive:true,force:true});throw e;}
}
