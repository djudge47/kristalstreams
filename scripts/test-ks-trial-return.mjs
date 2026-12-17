import test from 'node:test';
import assert from 'node:assert/strict';
import {rememberTrialReturn,pendingTrialReturn,clearTrialReturn} from '../src/lib/trialReturn.ts';
const store=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}};
test('trial signup return hint survives same-browser email confirmation; sign-in consumes it',()=>{const s=store(),now=Date.now();assert.equal(pendingTrialReturn(s,now),false);rememberTrialReturn(s,now);assert.equal(pendingTrialReturn(s,now+10000),true);clearTrialReturn(s);assert.equal(pendingTrialReturn(s,now+10000),false);});
test('expired, future and unavailable browser storage fail safely without credentials',()=>{const s=store(),now=Date.now();rememberTrialReturn(s,now);assert.equal(pendingTrialReturn(s,now+86400001),false);rememberTrialReturn(s,now+1000);assert.equal(pendingTrialReturn(s,now),false);const bad={getItem(){throw Error()},setItem(){throw Error()},removeItem(){throw Error()}};rememberTrialReturn(bad,now);assert.equal(pendingTrialReturn(bad,now),false);clearTrialReturn(bad);});
