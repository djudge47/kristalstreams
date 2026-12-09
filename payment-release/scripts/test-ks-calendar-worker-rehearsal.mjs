// Isolated worker rehearsal. The dispatcher below only writes to a local fixture.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildTwentyFourMonthReview } from '../../_server/ks-roomba-plan-mapping.js';
import { reviewCalendarFulfillment } from '../_server/ks-calendar-fulfillment-review.js';

const [catalogPath, ...extra] = process.argv.slice(2);
if (!catalogPath || extra.length) throw new Error('Supply a read-only XUI package summary.');
const packageSummary = JSON.parse(await readFile(catalogPath, 'utf8'));
const { entries } = buildTwentyFourMonthReview(packageSummary);
const { PGlite } = await import(process.env.KS_PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const userId = '11111111-1111-4111-8111-111111111111';
const sends = [];

async function rehearse(sessionId, { loseResponse = false, catalog = packageSummary } = {}) {
  const { rows: [receipt] } = await db.query('select * from public.ks_calendar_checkout_receipts where checkout_session_id=$1', [sessionId]);
  const { rows: [queued] } = await db.query('select * from public.ks_calendar_setup_queue where checkout_session_id=$1', [sessionId]);
  const review = reviewCalendarFulfillment({ receipt, queued, packageSummary: catalog });
  const { rows } = await db.query("insert into rehearsal_dispatch values ($1,'sending') on conflict do nothing returning state", [sessionId]);
  if (!rows.length) {
    const { rows: [existing] } = await db.query('select state from rehearsal_dispatch where session_id=$1', [sessionId]);
    return existing.state === 'complete' ? 'replayed' : 'requires_review';
  }

  sends.push({ sessionId, packageId: review.packageId, durationMonths: review.durationMonths, connections: review.connections });
  if (loseResponse) {
    await db.query("update rehearsal_dispatch set state='uncertain' where session_id=$1", [sessionId]);
    return 'requires_review';
  }
  await db.query("update rehearsal_dispatch set state='complete' where session_id=$1", [sessionId]);
  return 'complete';
}

try {
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key)');
  await db.query('insert into auth.users values ($1)', [userId]);
  await db.exec(await readFile(new URL('../sql/ks-24-month-fulfillment-candidate.sql', import.meta.url), 'utf8'));
  await db.exec("create temporary table rehearsal_dispatch(session_id text primary key, state text not null check(state in ('sending','complete','uncertain')))");
  for (const entry of entries) {
    await db.query('insert into public.ks_calendar_checkout_packages values ($1,$2,$3)',
      [entry.connections, entry.provider.id, entry.provider.fingerprint]);
  }

  async function queue(entry, suffix) {
    const id = 'cs_live_Rehearsal' + suffix;
    await db.query('select public.ks_record_calendar_checkout($1,$2,$3,$4,$5,$6,$7)',
      [id, 'pi_Rehearsal' + suffix, userId, entry.connections, 24, entry.customerPriceCents, 'usd']);
    return id;
  }

  for (const entry of entries) {
    const id = await queue(entry, entry.connections);
    const attempts = await Promise.all([rehearse(id), rehearse(id)]);
    assert.equal(attempts.filter(status => status === 'complete').length, 1);
    assert.equal(await rehearse(id), 'replayed');
    assert.deepEqual(sends.filter(send => send.sessionId === id), [{
      sessionId: id, packageId: entry.provider.id, durationMonths: 24, connections: entry.connections,
    }]);
  }

  const uncertain = await queue(entries[0], 'Uncertain');
  assert.equal(await rehearse(uncertain, { loseResponse: true }), 'requires_review');
  assert.equal(await rehearse(uncertain), 'requires_review');
  assert.equal(sends.filter(send => send.sessionId === uncertain).length, 1);

  const changed = await queue(entries[0], 'Changed');
  const catalog = structuredClone(packageSummary);
  catalog.packages.find(pkg => pkg.id === entries[0].provider.id).paid.credits += 1;
  await assert.rejects(() => rehearse(changed, { catalog }), /calendar_order_package_changed/);
  assert.equal(sends.some(send => send.sessionId === changed), false);
  console.log('PASS: five packages retained 24 months, concurrent retries simulated one send each, and lost or changed results stopped safely.');
} finally {
  await db.close();
}
