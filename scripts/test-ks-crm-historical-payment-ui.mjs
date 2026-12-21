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
 const result=await build({entryPoints:['src/pages/admin/HistoricalCrmPayment.tsx'],bundle:true,write:false,format:'esm',platform:'node',jsx:'automatic',define:{'import.meta.env':JSON.stringify({VITE_KS_CRM_HISTORICAL_PAYMENT:enabled?'1':'0'})},external:['react/jsx-runtime'],plugins:[{name:'fictional-ui',setup(b){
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
const draw=(C,row=customer)=>{globalThis.__manualHooks.index=0;return C({customer:row,payment:null,onClose:()=>closed++,onSaved:()=>saved++});};

function review(C){let tree=draw(C);for(const [label,value] of [['Actual amount received','75.25'],['Original payment date','2020-01-02'],['Payment method','cash'],['Reason / reference','Confirmed historical cash receipt']]){update(tree,label,value);tree=draw(C);}button(tree,'Review payment').props.onClick();return draw(C);}
try{
 const Preview=await compile(false),Enabled=await compile(true);
 reset();let tree=review(Preview);assert.equal(button(tree,'Confirm received payment').props.disabled,true);
 reset();tree=review(Enabled);assert.ok(renderToStaticMarkup(tree).includes('$75.25'));assert.ok(renderToStaticMarkup(tree).includes('2020-01-02'));assert.equal(field(tree,'Actual amount received').props.disabled,true);
 let calls=0,release;globalThis.fetch=async(url,options)=>{calls++;assert.equal(url,'/api/ks-roomba-crm?view=historical-payment');const payload=JSON.parse(options.body);assert.equal(payload.customerId,customer.id);assert.equal(payload.panelId,customer.external_id);assert.deepEqual(payload.proposed,{amountCents:7525,paidDate:'2020-01-02',method:'cash'});assert.equal(payload.paymentId,null);assert.equal(payload.expected,null);assert.equal(payload.confirmed,true);return new Promise(resolve=>release=()=>resolve(new Response(JSON.stringify({status:'saved',customerId:customer.id,operationId:payload.operationId,paymentId:payload.operationId}),{status:200})));};
 const confirm=button(tree,'Confirm received payment');confirm.props.onClick();confirm.props.onClick();await drain();assert.equal(calls,1);release();await drain();assert.equal(saved,1);
 console.log('PASS: actual receipt form records exact amount, date and method; preview disabled; explicit confirm and double-click protection.');
}finally{globalThis.fetch=originalFetch;delete globalThis.__manualHooks;await rm(directory,{recursive:true,force:true});}
