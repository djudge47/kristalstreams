// In-memory web builds only. The normal distribution build and approved APK
// verification are untouched. No live APIs or deployable artifacts.
import {build} from 'vite';
import react from '@vitejs/plugin-react';
import assert from 'node:assert/strict';
for(const mode of ['ks-paid-choice-rehearsal','production']){
 process.env.VITE_KS_PAID_CHOICE_UI='1';
 process.env.VITE_KS_PUBLIC_CATALOG_UI='1';
 if(mode==='production')process.env.VITE_KS_PAID_CHOICE_RELEASE_UI='1';
 else delete process.env.VITE_KS_PAID_CHOICE_RELEASE_UI;
 delete process.env.VITE_KS_PAID_CHOICE_CHECKOUT_LOCKED;
 const outputs=await build({configFile:false,root:process.cwd(),mode,publicDir:false,plugins:[react()],build:{write:false,minify:false,reportCompressedSize:false}});
 const chunks=(Array.isArray(outputs)?outputs:[outputs]).flatMap(x=>x.output||[]).filter(x=>x.type==='chunk');
 assert(chunks.length>0);
 const combined=chunks.map(x=>x.code).join('\n');
 for(const expected of ['Choose your streaming login','/api/ks-create-checkout','X-KS-Paid-Choice','Resume previous checkout without re-entering your login','USA Channels','Movies English','Series English','Adult programming is not included.'])assert(combined.includes(expected),expected);
 console.log('PASS '+mode+' React web bundle compiled in memory; no APK or deployment artifact generated');
}
