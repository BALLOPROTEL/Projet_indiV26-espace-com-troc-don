import assert from 'node:assert/strict';
import { createOutboxLab } from './j05-outbox-lab.mjs';

export function createOutboxAcceptanceChecks(deps) {
  const { request, call, auth, info, gateway, catalog, internalToken, listingId } = deps;
  const lab = createOutboxLab({ ...deps, type: 'proposal.accepted' });

  async function assertAvailability(expected) {
    const state = await request(catalog, '/internal/listings/' + listingId,
      { headers: { 'x-internal-service-token': internalToken } }, 200);
    assert.equal(state.availabilityStatus, expected);
  }

  async function verifyRollback(route, options) {
    const before = lab.snapshot();
    await lab.withRejectedInsert(async () => {
      await request(gateway, route, options, 500);
      assert.deepEqual(lab.snapshot(), before, 'Acceptance, competing rejections and outbox must roll back together');
      await assertAvailability('AVAILABLE');
    });
    info('J05.2 proposal.accepted: real rollback and Catalog compensation: PASS');
  }

  async function accept(proposal, competitor, owner) {
    const route = '/api/proposals/' + proposal.id + '/accept';
    const options = { method: 'POST', headers: auth(owner) };
    await verifyRollback(route, options);
    let transaction;
    let accepted;
    let rejected;
    await lab.withBrokerStopped(async () => {
      const outcomes = await Promise.all([call(gateway, route, options), call(gateway, route, options)]);
      assert.deepEqual(outcomes.map(result => result.status).sort((left, right) => left - right), [201, 409]);
      transaction = outcomes.find(result => result.status === 201).body;
      const saved = lab.snapshot();
      assert.equal(saved.proposals.length, 2);
      assert.deepEqual(Object.fromEntries(saved.proposals.map(item => [item.id, item.status])),
        { [proposal.id]: 'ACCEPTED', [competitor.id]: 'REJECTED' });
      assert.equal(saved.transactions.length, 1);
      assert.equal(saved.transactions[0].id, transaction.id);
      assert.equal(saved.transactions[0].proposalId, proposal.id);
      assert.equal(saved.events.length, 2);
      accepted = saved.events.find(event => event.type === 'proposal.accepted');
      rejected = saved.events.find(event => event.type === 'proposal.rejected');
      assert.ok(accepted && rejected);
      assert.notEqual(accepted.eventId, rejected.eventId);
      assert.equal(accepted.publishedAt, null);
      assert.equal(rejected.publishedAt, null);
      assert.deepEqual(accepted.payload, {
        proposalId: proposal.id, transactionId: transaction.id, targetListingId: listingId,
        offeredListingId: null, ownerId: owner.subject, requesterId: proposal.requesterId,
      });
      assert.deepEqual(rejected.payload, {
        proposalId: competitor.id, targetListingId: listingId,
        requesterId: competitor.requesterId, ownerId: owner.subject,
      });
      await assertAvailability('RESERVED');
      const inbox = await lab.inbox();
      assert.ok(!inbox.some(item => [accepted.eventId, rejected.eventId].includes(item.event?.eventId)));
    });
    await lab.waitForDelivery([accepted, rejected]);
    info('J05.2 proposal.accepted: real concurrent acceptance, broker outage and recovery: PASS');
    await lab.verifyReplay(accepted);
    info('J05.2 proposal.accepted: real replay and inbox deduplication: PASS');
    return transaction;
  }
  return { accept };
}
