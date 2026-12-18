import assert from 'node:assert/strict';
import { EXISTING_SERVICE_LINK_PATH } from '../_shared/ks-existing-service-link.js';
import { 
  EXISTING_CUSTOMERS_PATH, EXISTING_CUSTOMER_CONNECT_PATH, EXISTING_CUSTOMER_LOGIN_PATH, EXISTING_CUSTOMER_REGISTER_PATH,
  EXISTING_CUSTOMER_VERIFY_PATH, existingCustomerIntent, rememberExistingCustomerReturn,
  pendingExistingCustomerReturn, clearExistingCustomerReturn, loginContinuation, suppressInstallPrompt
} from '../_shared/ks-existing-customer-navigation.js';

const checks = [];
function check(name, fn) { fn(); checks.push(name); }
const map = new Map();
const storage = {getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k)};
const now = 1_000_000_000;
check('fixed public journey paths',()=> {
  assert.equal(EXISTING_CUSTOMERS_PATH,'/existing-customers');
  assert.equal(EXISTING_CUSTOMER_LOGIN_PATH,'/login?existing=1');
  assert.equal(EXISTING_CUSTOMER_REGISTER_PATH,'/register?existing=1');
  assert.equal(EXISTING_CUSTOMER_VERIFY_PATH,'/verify-email?existing=1');
});
check('explicit intent only, no arbitrary redirect',()=> {
  assert.equal(existingCustomerIntent('?existing=1'),true);
  assert.equal(existingCustomerIntent('',EXISTING_SERVICE_LINK_PATH),true);
  for(const q of ['', '?existing=0','?existing=1&existing=1','?existing=1&next=https://evil.invalid','?next=/client'])assert.equal(existingCustomerIntent(q),false);
  assert.equal(existingCustomerIntent('?existing=1','/free-trial'),false);
});
check('non-sensitive browser hint, reload and expiration',()=> {
  rememberExistingCustomerReturn(storage,now);
  assert.deepEqual([...map.values()],[String(now)]);
  assert.equal(pendingExistingCustomerReturn(storage,now+1000),true);
  assert.equal(pendingExistingCustomerReturn(storage,now+86400001),false);
  assert.equal(map.size,0);
  rememberExistingCustomerReturn(storage,now+1);
  assert.equal(pendingExistingCustomerReturn(storage,now),false);
  rememberExistingCustomerReturn(storage,now);
  clearExistingCustomerReturn(storage);
  assert.equal(pendingExistingCustomerReturn(storage,now),false);
});
check('storage denial is safe',()=> {
  const blocked={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')},removeItem(){throw Error('blocked')}};
  rememberExistingCustomerReturn(blocked,now);
  clearExistingCustomerReturn(blocked);
  assert.equal(pendingExistingCustomerReturn(blocked,now),false);
});
check('existing sign-in returns to link request',()=> {
  assert.equal(loginContinuation(undefined,'?existing=1',false,false),EXISTING_SERVICE_LINK_PATH);
  assert.equal(loginContinuation(undefined,'',true,false),EXISTING_SERVICE_LINK_PATH);
  assert.equal(loginContinuation(EXISTING_SERVICE_LINK_PATH,'',false,true),EXISTING_SERVICE_LINK_PATH);
});
check('trial return and other explicit destinations are preserved',()=> {
  assert.equal(loginContinuation('/free-trial','?existing=1',true,true),'/free-trial');
  assert.equal(loginContinuation(undefined,'',true,true),'/free-trial');
  assert.equal(loginContinuation('/client/account','',true,true),'/client/account');
  assert.equal(loginContinuation(undefined,'',false,false),undefined);
});
check('download prompt hidden only during account entry and link request',()=> {
  for(const p of [EXISTING_CUSTOMERS_PATH,'/login','/register','/verify-email','/forgot-password','/reset-password'])assert.equal(suppressInstallPrompt(p),true);
  assert.equal(suppressInstallPrompt('/client/support/new','?request=link-service'),true);
  for(const p of ['/','/free-trial','/download-app','/pricing','/dashboard','/client/account'])assert.equal(suppressInstallPrompt(p),false);
  assert.equal(suppressInstallPrompt('/client/support/new','?request=renew-service'),false);
});
check('automatic connection respects explicit navigation and trial guard',()=> {
  assert.equal(loginContinuation(undefined,'?existing=1',false,false,true),EXISTING_CUSTOMER_CONNECT_PATH);
  assert.equal(loginContinuation(undefined,'',true,false,true),EXISTING_CUSTOMER_CONNECT_PATH);
  assert.equal(loginContinuation(undefined,'',true,true,true),'/free-trial');
  assert.equal(loginContinuation(EXISTING_SERVICE_LINK_PATH,'',false,true,true),EXISTING_SERVICE_LINK_PATH);
  assert.equal(existingCustomerIntent('',EXISTING_CUSTOMER_CONNECT_PATH),true);
  assert.equal(suppressInstallPrompt(EXISTING_CUSTOMER_CONNECT_PATH),true);
});
console.log('PASS:',checks.length,'existing-customer navigation checks');

