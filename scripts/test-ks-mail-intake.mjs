import assert from 'node:assert/strict';
import { loginDestination } from '../src/lib/loginDestination.ts';
import { SUPPORT_ADDRESS, CONTACT_EMAIL_LINK, NEWSLETTER_EMAIL_LINK, NEWSLETTER_REQUEST_PATH, NEWSLETTER_SUBJECT, NEWSLETTER_DESCRIPTION, isNewsletterRequest } from '../src/lib/mail-intake.ts';
assert.equal(SUPPORT_ADDRESS, 'support@kristalstream.com');
for (const link of [CONTACT_EMAIL_LINK, NEWSLETTER_EMAIL_LINK]) {
  const uri = new URL(link);
  assert.equal(uri.protocol, 'mailto:');
  assert.equal(uri.pathname, SUPPORT_ADDRESS);
  assert.ok(uri.searchParams.get('subject'));
  assert.ok(!uri.searchParams.has('to') && !uri.searchParams.has('cc') && !uri.searchParams.has('bcc'));
}
assert.equal(new URL(NEWSLETTER_EMAIL_LINK).searchParams.get('subject'), NEWSLETTER_SUBJECT);
assert.ok(NEWSLETTER_DESCRIPTION.includes('not an activated subscription'));
const destination = new URL(NEWSLETTER_REQUEST_PATH, 'https://example.invalid');
assert.equal(loginDestination(NEWSLETTER_REQUEST_PATH), NEWSLETTER_REQUEST_PATH);
assert.equal(loginDestination('https://outside.invalid'), '/dashboard');
assert.equal(destination.pathname, '/client/support/new');
assert.equal(isNewsletterRequest(destination.search), true);
assert.equal(isNewsletterRequest('?request=wrong'), false);
assert.equal(isNewsletterRequest(''), false);
assert.equal(isNewsletterRequest('?request=NEWSLETTER'), false);
console.log('PASS: Fixed Zoho inbox, safe contact and newsletter draft links, explicit request-only behavior, verified account ticket route.');
