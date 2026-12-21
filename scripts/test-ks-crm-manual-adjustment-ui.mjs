import assert from 'node:assert/strict';
import { mkdtemp,writeFile,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const directory=await mkdtemp(join(process.cwd(),'node_modules','.ks-adjustment-ui-'));
const originalFetch=globalThis.fetch;
const customer={id:'11111111-1111-4111-8111-111111111111',external_id:12345,package_name:'12 Months + 1 connection',connections_allowed:1,expiration_at:'2027-12-31T15:30:00.000Z',account_status:'active',monthly_price:7.92,renewal_at:null,trial:false,payment_status:'paid',source:'fictional'};
const hookSource=`import React from ${JSON.stringify(import.meta.resolve('react'))};export default React;
export function useState(initial){const h=globalThis.__manualHooks,i=h.index++;if(!(i in h.values))h.values[i]=initial;return[h.values[i],v=>h.values[i]=typeof v==='function'?v(h.values[i]):v];}
export function useRef(initial){const h=globalThis.__manualHooks,i=h.index++;return h.values[i]??=( {current:initial} );}`;
async function compile(enabled){
 const result=await build({entryPoints:['src/pages/admin/ManualCrmAdjustment.tsx'],bundle:true,write:false,format:'esm',platform:'node',jsx:'automatic',define:{'import.meta.env':JSON.stringify({VITE_KS_CRM_MANUAL_ADJUSTMENT:enabled?'1':'0'})},external:['react/jsx-runtime'],plugins:[{name:'fictional-ui',setup(b){
 b.onResolve({filter:/^file:/},a=>({path:a.path,external:true}));b.onResolve({filter:/^react$/},()=>({path:'react',namespace:'fixture'}));b.onResolve({filter:/\/lib\/supabase$/},()=>({path:'auth',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},a=>({loader:'js',contents:a.path==='react'?hookSource:'export const supabase={auth:{getSession:async()=>({data:{session:{access_token:"fictional-token"}}})}};'}));
 }}]});
 const file=join(directory,enabled?'enabled.mjs':'preview.mjs');await writeFile(file,result.outputFiles[0].text);return (await import(pathToFileURL(file))).default;
}
const nodes=e=>!React.isValidElement(e)?[]:[e,...React.Children.toArray(e.props.children).flatMap(nodes)];
const text=e=>typeof e==='string'?e:React.isValidElement(e)?React.Children.toArray(e.props.children).map(text).join(''):'';
const button=(tree,label)=>nodes(tree).find(e=>e.type==='button'&&text(e)===label);
const field=(tree,label)=>nodes(tree).find(e=>e.type==='label'&&text(e).startsWith(label))?.props.children?.find?.(e=>React.isValidElement(e)&&['input','select','textarea'].includes(e.type));
const update=(tree,label,value)=>{const input=field(tree,label);assert.ok(input,label);assert.equal(input.props.disabled,false);input.props.onChange({target:{value}});};
const drain=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));};
let saved=0,closed=0;
const reset=()=>{globalThis.__manualHooks={index:0,values:[]};saved=closed=0;};
const draw=(C,row=customer)=>{globalThis.__manualHooks.index=0;return C({customer:row,onClose:()=>closed++,onSaved:()=>saved++});};
function review(C,row=customer){let tree=draw(C,row);update(tree,'Saved service status','suspended');tree=draw(C,row);update(tree,'Reason for adjustment','Fictional service record correction');tree=draw(C,row);button(tree,'Review changes').props.onClick();return draw(C,row);}
try{
 const Preview=await compile(false),Enabled=await compile(true);
 globalThis.fetch=()=>{throw Error('No request allowed until explicit confirmation');};
 reset();let tree=review(Preview);assert.ok(renderToStaticMarkup(tree).includes('Review-only candidate. Saving is disabled.'));assert.equal(button(tree,'Confirm CRM correction').props.disabled,true);button(tree,'Confirm CRM correction').props.onClick();await drain();assert.equal(saved,0);
 console.log('PASS: actual preview form can review but cannot submit');
 reset();tree=draw(Enabled,{...customer,trial:true,payment_status:'trial'});
 for(const label of ['Package label','Connection limit','Monthly CRM rate','Billing renewal date'])assert.equal(field(tree,label).props.disabled,true);
 assert.equal(field(tree,'Saved service expiration').props.disabled,false);assert.equal(field(tree,'Saved service status').props.disabled,false);
 console.log('PASS: trial billing inputs stay locked');
 reset();tree=draw(Enabled);update(tree,'Saved service status','suspended');tree=draw(Enabled);button(tree,'Review changes').props.onClick();tree=draw(Enabled);assert.ok(renderToStaticMarkup(tree).includes('Enter valid values and a reason'));assert.equal(button(tree,'Confirm CRM correction'),undefined);
 console.log('PASS: actual form requires the reason before confirmation');
 reset();tree=review(Enabled);let markup=renderToStaticMarkup(tree);assert.ok(markup.includes('Before: active'));assert.ok(markup.includes('After: suspended'));assert.equal(field(tree,'Saved service status').props.disabled,true);
 let calls=0,release;globalThis.fetch=async(url,options)=>{calls++;assert.equal(url,'/api/ks-roomba-crm?view=manual-adjustment');assert.equal(options.method,'POST');assert.equal(options.headers.Authorization,'Bearer fictional-token');const payload=JSON.parse(options.body);assert.equal(payload.customerId,customer.id);assert.equal(payload.panelId,customer.external_id);assert.equal(payload.expected.account_status,'active');assert.equal(payload.proposed.account_status,'suspended');assert.equal(payload.proposed.expiration_at,customer.expiration_at);assert.equal(payload.reason,'Fictional service record correction');assert.equal(payload.confirmed,true);return new Promise(resolve=>release=resolve);};
 const confirm=button(tree,'Confirm CRM correction');confirm.props.onClick();confirm.props.onClick();await drain();assert.equal(calls,1);
 release(new Response(JSON.stringify({status:'saved',customerId:customer.id}),{status:200}));await drain();assert.equal(saved,1);
 console.log('PASS: review and explicit confirmation send exactly one narrowly scoped CRM request even on double click');
 reset();tree=review(Enabled);globalThis.fetch=async()=>new Response(JSON.stringify({status:'saved',customerId:'other'}),{status:200});button(tree,'Confirm CRM correction').props.onClick();await drain();tree=draw(Enabled);assert.equal(saved,0);assert.ok(renderToStaticMarkup(tree).includes('Adjustment could not be verified'));
 console.log('PASS: a wrong-customer response cannot be accepted as a verified save');
}finally{globalThis.fetch=originalFetch;delete globalThis.__manualHooks;await rm(directory,{recursive:true,force:true});}
