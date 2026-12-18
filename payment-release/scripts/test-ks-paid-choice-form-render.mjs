// Render the real React component using synthetic props and no browser/network.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
test('actual form renders both choices, masked password and paid warning; trial unchanged',async()=>{
 const dir=await mkdtemp(join(process.cwd(),'node_modules','.ks-paid-choice-render-'));
 try{
  const out=await build({entryPoints:['src/components/StreamingCredentialChoiceForm.tsx'],bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',external:['react','react/jsx-runtime','lucide-react']});
  const file=join(dir,'form.mjs');await writeFile(file,out.outputFiles[0].text);
  const {default:Form}=await import(pathToFileURL(file).href);
  const render=props=>renderToStaticMarkup(createElement(Form,{onChoose:()=>{},...props}));
  const paid=render({paid:true,submitLabel:'Continue to secure Stripe payment'});
  assert.match(paid,/Choose my own login/);assert.match(paid,/Generate a secure login for me/);assert.match(paid,/Username availability cannot be checked before payment/);assert.match(paid,/type="password"/);assert.match(paid,/Continue to secure Stripe payment/);
  assert.doesNotMatch(render({}),/Username availability cannot be checked before payment/);
  const locked=render({paid:true,disabled:true});assert.match(locked,/<button type="submit" disabled=""/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
