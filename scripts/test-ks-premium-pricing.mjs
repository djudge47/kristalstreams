import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { retailPlans } from '../_shared/ks-retail-pricing.js';
import { checkedNewOrder } from '../src/lib/liveCheckoutClient.js';

const temp=await mkdtemp(join(process.cwd(),'node_modules','.ks-premium-pricing-'));
try {
  async function component(entry,name) {
    const compiled=await build({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',packages:'external'});
    const file=join(temp,name+'.mjs');await writeFile(file,compiled.outputFiles[0].text);return (await import(pathToFileURL(file).href)).default;
  }
  const PricingPlans=await component('src/components/PricingPlans.tsx','pricing');
  const TierPlan=await component('src/pages/pricing/TierPlan.tsx','tier');
  const render=(Component,location,props)=>renderToStaticMarkup(React.createElement(StaticRouter,{location},React.createElement(Component,props)));
  const index=render(PricingPlans,'/pricing',{});
  const names={bronze:'Bronze',silver:'Silver',gold:'Gold',platinum:'Platinum'};
  for(const [tier,plan] of Object.entries(retailPlans)) {
    const name=names[tier];
    assert.ok(index.includes('data-tier="'+tier+'"'));
    for(let count=1;count<=5;count++){
      let href='/pricing/'+tier+'?connections='+count;
      assert.ok(index.includes('href="'+href+'"'));
      const markup=render(TierPlan,href,{tier});
      assert.ok(markup.includes(name+' Plan'));
      const match=markup.match(/aria-live="polite">\$([\d.]+)<\/span>/);
      assert.equal(Number(match?.[1]),plan.prices[count-1]/100,href);
      assert.equal((markup.match(/aria-pressed="true"/g)||[]).length,1);
      assert.ok(markup.includes('href="/checkout"'));
      assert.deepEqual(checkedNewOrder({plan:tier,interval:plan.interval,price:plan.prices[count-1]/100,connections:count}),{plan:tier,connections:count,interval:plan.interval,price:plan.prices[count-1]/100});
    }
    for(const invalid of ['', '?connections=0','?connections=6','?connections=nope']){
      const markup=render(TierPlan,'/pricing/'+tier+invalid,{tier});
      assert.match(markup,/aria-live="polite">\$([\d.]+)<\/span>/);
      assert.equal(Number(markup.match(/aria-live="polite">\$([\d.]+)<\/span>/)[1]),plan.prices[0]/100);
    }
  }
  const app=await readFile('src/App.tsx','utf8');
  for(const [old,current] of [['basic','Bronze'],['standard','Silver'],['premium','Gold'],['ultimate','Platinum']])assert.ok(app.includes('path="pricing/'+old+'" element={<P.'+current+'Plan />}'));
  console.log('PASS: four metallic tiers, all 20 exact prices and direct selection links, 16 default/invalid-link cases, four legacy aliases and verified checkout state. No external calls.');
} finally {await rm(temp,{recursive:true,force:true});}
