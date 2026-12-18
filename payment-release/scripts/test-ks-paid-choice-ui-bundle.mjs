// In-memory WEB ONLY rehearsal. Do not produce a deployable dist or APK.
// The production Vite configuration and its approved APK verification
// remain mandatory and untouched; this is not a distribution build.
import {build} from 'vite';
import react from '@vitejs/plugin-react';
import assert from 'node:assert/strict';
const outputs=await build({configFile:false,root:process.cwd(),mode:'ks-paid-choice-rehearsal',publicDir:false,plugins:[react()],build:{write:false,minify:false,reportCompressedSize:false}});
const chunks=(Array.isArray(outputs)?outputs:[outputs]).flatMap(x=>x.output||[]).filter(x=>x.type==='chunk');
assert(chunks.length>0);
const combined=chunks.map(x=>x.code).join('\n');
assert(combined.includes('Choose your streaming login'));
assert(combined.includes('/api/ks-create-checkout'));
assert(combined.includes('X-KS-Paid-Choice'));
assert(combined.includes('Resume previous checkout without re-entering your login'));
console.log('PASS React web bundle compiled in memory; no APK or deployment artifact generated');
