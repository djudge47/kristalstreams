// Preserve unrelated existing diagnostics, but fail on every NEW diagnostic.
// Use exact previous accepted commit in the separate disposable git worktree.
// No application environment, credentials or production database calls.
import {spawnSync} from 'node:child_process';
import {mkdtemp,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
const baseline='677df9fa129a6f93cc2860927424f7236df5a1c5',root=process.cwd(),dir=await mkdtemp(join(tmpdir(),'ks-type-baseline-'));
const compiler=resolve('node_modules/typescript/bin/tsc');
function command(cmd,args,cwd=root){const r=spawnSync(cmd,args,{cwd,encoding:'utf8',maxBuffer:20*1024*1024});if(r.error)throw r.error;return r;}
try{
 const git=command('git',['worktree','add','--detach',dir,baseline]);assert.equal(git.status,0,git.stderr);
 await symlink(resolve('node_modules'),join(dir,'node_modules'),'dir');
 for(const cfg of ['tsconfig.app.json','tsconfig.node.json','tsconfig.api.json']){
  const diagnostics=cwd=>{
   const r=command(process.execPath,[compiler,'-p',cfg,'--noEmit','--pretty','false'],cwd);
   const lines=(r.stdout+'\n'+r.stderr).split(/\r?\n/).filter(l=>/error TS\d+:/.test(l)).map(l=>l.replaceAll(cwd,'<checkout>').replaceAll(root,'<checkout>'));
   if(r.status!==0&&!lines.length)throw Error('TypeScript failed without diagnostics: '+cfg);
   return lines;
  };
  const before=diagnostics(dir),after=diagnostics(root),remaining=[...before],added=[];
  for(const d of after){const i=remaining.indexOf(d);if(i<0)added.push(d);else remaining.splice(i,1);}
  if(before.length||after.length)console.log(cfg+' prior diagnostics: '+before.length+'; candidate diagnostics: '+after.length+'; newly introduced: '+added.length);
  if(added.length){console.error(added.join('\n'));throw Error('new candidate TypeScript diagnostics');}
  console.log('PASS no new TypeScript diagnostics '+cfg);
 }
}finally{
 await rm(join(dir,'node_modules'),{recursive:false,force:true}).catch(()=>{});
 command('git',['worktree','remove','--force',dir]);
 await rm(dir,{recursive:true,force:true});
}
