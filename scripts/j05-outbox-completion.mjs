import assert from 'node:assert/strict';
import { createOutboxLab } from './j05-outbox-lab.mjs';

export function createOutboxCompletionChecks(deps) {
  const { request, call, auth, info, gateway, catalog, internalToken, listingId } = deps;
  const lab = createOutboxLab({ ...deps, type: 'transaction.completed' });

  async function assertCatalogCompleted(id) {
    const state = await request(catalog, '/internal/listings/' + encodeURIComponent(id),
      { headers: { 'x-internal-service-token': internalToken } }, 200);
    assert.equal(state.availabilityStatus, 'COMPLETED');
  }

  async function verifyRollback(route, options, transaction) {
    return await lab.withRejectedInsert(async () => {
      await request(gateway, route, options, 500);
      const saved = lab.snapshot();
      assert.equal(saved.transactions.length, 1);
      const pending = saved.transactions[0];
      assert.equal(pending.id, transaction.id);
      assert.equal(pending.status, 'IN_PROGRESS');
      assert.equal(pending.completedAt, null);
      assert.ok(pending.ownerConfirmedAt && pending.requesterConfirmedAt);
      assert.equal(saved.events.length, 0);
      // The remote listing has already completed. Do not pretend that a local
      // rollback reverses a cross-service side effect or recorded confirmations.
      await assertCatalogCompleted(listingId);
      return pending;
    });
  }

  async function complete(transaction, owner, requester) {
    const initial = lab.snapshot();
    assert.equal(initial.transactions.length, 1);
    assert.equal(initial.transactions[0].id, transaction.id);
    assert.equal(initial.transactions[0].status, 'IN_PROGRESS');
    assert.equal(initial.events.length, 0);
    const route = '/api/transactions/' + transaction.id + '/confirm';
    const ownerOptions = { method: 'POST', headers: auth(owner) };
    const requesterOptions = { method: 'POST', headers: auth(requester) };
    const first = await request(gateway, route, ownerOptions, 201);
    assert.equal(first.status, 'IN_PROGRESS');
    const pending = await verifyRollback(route, requesterOptions, transaction);
    assert.equal(pending.ownerConfirmedAt, first.ownerConfirmedAt);
    info('J05.2 transaction.completed: real local rollback with confirmations retained: PASS');

    let completed;
    let event;
    await lab.withBrokerStopped(async () => {
      const outcomes = await Promise.all([call(gateway, route, ownerOptions), call(gateway, route, requesterOptions)]);
      assert.ok(outcomes.every(result => [201, 409].includes(result.status)));
      assert.ok(outcomes.some(result => result.status === 201 && result.body.status === 'COMPLETED'));
      const saved = lab.snapshot();
      assert.equal(saved.transactions.length, 1);
      completed = saved.transactions[0];
      assert.equal(completed.id, transaction.id);
      assert.equal(completed.status, 'COMPLETED');
      assert.ok(completed.completedAt);
      assert.equal(completed.ownerConfirmedAt, pending.ownerConfirmedAt);
      assert.equal(completed.requesterConfirmedAt, pending.requesterConfirmedAt);
      assert.equal(saved.events.length, 1);
      event = saved.events[0];
      assert.equal(event.publishedAt, null);
      assert.match(event.eventId, /^[0-9a-f-]{36}$/i);
      assert.deepEqual(event.payload, {
        transactionId: transaction.id, proposalId: transaction.proposalId,
        targetListingId: listingId, offeredListingId: transaction.offeredListingId,
        ownerId: owner.subject, requesterId: requester.subject,
      });
      await assertCatalogCompleted(listingId);
      const inbox = await lab.inbox();
      assert.ok(!inbox.some(item => item.event?.eventId === event.eventId));
    });
    await lab.waitForDelivery([event]);
    info('J05.2 transaction.completed: real concurrent retries, broker outage and recovery: PASS');
    await lab.verifyReplay(event);
    info('J05.2 transaction.completed: real replay and inbox deduplication: PASS');
    return completed;
  }
  return { complete };
}
