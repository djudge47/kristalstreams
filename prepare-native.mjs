import assert from 'node:assert/strict';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const base='7fa7f2baed576c4c6b8a19899ece06a4b0595bff', tree='55cd7aa2a4d55fbca84f2ded638cfb881d9cc915';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
assert.equal(git('rev-parse','HEAD'),base);
assert.equal(git('rev-parse','HEAD^{tree}'),tree);
const hash=b=>createHash('sha256').update(b).digest('hex');
const manifestPath='scripts/fixtures/ks-reviewed-handoff/source-manifest.json';
const manifestBytes=await readFile(manifestPath);
assert.equal(hash(manifestBytes),'184410482725203840a7894cadee29e63043b6cc09e16376ce0b7f26310b6000');
const manifest=JSON.parse(manifestBytes);
assert.equal(manifest.sourceCommit,'f434a3a2220a0ac09dd83aa367dfb9b78aaaebe3');
const report=JSON.parse(await readFile('docs/verification/signed-handoff-native-170006-20261020.json','utf8'));
assert.equal(report.passed,true);
assert.equal(Object.keys(report.sourceHashes).length,13);
const expected={...report.sourceHashes,'_server/ks-payment-validation.js':'43c0a89c9bd22758dd2cdfb10a835f637adcd2670b1c690437c44b0de4872e5e',...Object.fromEntries(Object.entries(manifest.files).map(([p,h])=>['scripts/'+p,h]))};
assert.equal(Object.keys(expected).length,21);
for(const [p,h] of Object.entries(expected)){assert.equal(hash(await readFile(p)),h,p);console.log('PASS: pinned source '+p);}
const entries=git('ls-tree','-r','HEAD','api','vercel.json','supabase/functions').split('\n');
assert.equal(entries.length,30);
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
for(const line of entries){
 const m=/^100(?:644|755) blob ([a-f0-9]{40})\t(vercel\.json|supabase\/functions\/[A-Za-z0-9_.\/-]+)$/.exec(line);
 assert.ok(m);const b=await readFile(m[2]);assert.equal(blob(b),m[1]);assert.ok(!b.toString().includes('ks-reviewed-handoff-rehearsal'));
}
assert.ok(!(await readdir('.')).includes('api'));
const conf=JSON.parse(await readFile('vercel.json','utf8'));assert.equal(conf.routes[0].src,'^/api(?:/.*)?$');assert.equal(conf.routes[0].status,403);
const oldSigned='scripts/fixtures/ks-reviewed-handoff/signed-scenarios.mjs';
let signed=await readFile(oldSigned,'utf8');
const start=signed.indexOf("    const entrypoints = await readdir(new URL('../../../api/', import.meta.url));");
const end=signed.indexOf("\n  });",start);
assert.ok(start>=0&&end>start);
const replacement=`    const recoveryRoot = new URL('../../../', import.meta.url);
    assert.ok(!(await readdir(recoveryRoot)).includes('api'));
    const config = JSON.parse(await readFile(new URL('vercel.json', recoveryRoot), 'utf8'));
    assert.equal(config.routes[0].src, '^/api(?:/.*)?$'); assert.equal(config.routes[0].status, 403);
    const edgeFiles = (await readdir(new URL('supabase/functions/', recoveryRoot), { recursive: true, withFileTypes: true })).filter(e => e.isFile());
    assert.equal(edgeFiles.length, 29);
    for (const file of edgeFiles) assert.ok(!(await readFile(file.parentPath + '/' + file.name, 'utf8')).includes('ks-reviewed-handoff-rehearsal'));`;
await writeFile('scripts/fixtures/ks-reviewed-handoff/signed-scenarios-pg15.mjs',signed.slice(0,start)+replacement+signed.slice(end));
let runner=await readFile('scripts/test-ks-reviewed-handoff-native.mjs','utf8');
for(const [a,b] of [["from './fixtures/ks-reviewed-handoff/signed-scenarios.mjs'","from './fixtures/ks-reviewed-handoff/signed-scenarios-pg15.mjs'"],["assert.ok(['170006','170011'].includes(report.server.version));","assert.equal(report.server.version,'150014');"]]){
 assert.equal(runner.split(a).length,2);runner=runner.replace(a,b);
}
await writeFile('scripts/test-ks-reviewed-handoff-native-pg15.mjs',runner);
console.log('PASS: 22 source hashes and 30 recovery boundary blobs; original prototype retained');
