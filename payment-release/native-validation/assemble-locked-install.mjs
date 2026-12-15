// Emit the exact reviewed source candidates in one transaction. This command
// never connects to a database or executes the emitted SQL.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const paths=['ks-public-catalog-admission-candidate.sql','ks-public-catalog-worker-gateway-candidate.sql','ks-public-catalog-locked-privileges-candidate.sql'];
export async function assembleLockedInstall(){
 const files=await Promise.all(paths.map(async filename=>{
  const sql=await readFile(new URL('../sql/'+filename,import.meta.url),'utf8');
  if(!/^begin;\s*$/m.test(sql)||!/\ncommit;\s*$/i.test(sql))throw Error('unexpected transaction wrapper: '+filename);
  return '-- '+filename+' SHA256 '+createHash('sha256').update(sql).digest('hex')+'\n'+sql.replace(/^begin;\s*$/m,'').replace(/\ncommit;\s*$/i,'');
 }));
 return '-- LOCKED INSTALL CANDIDATE; no policy enable or provider dispatch.\nbegin;\nset local lock_timeout=\'5s\';\nset local statement_timeout=\'30s\';\n'+files.join('\n\n')+'\ncommit;\n';
}
if(process.argv[1]===fileURLToPath(import.meta.url))process.stdout.write(await assembleLockedInstall());
