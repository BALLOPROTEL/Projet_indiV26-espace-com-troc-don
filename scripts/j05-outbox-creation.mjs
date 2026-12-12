import assert from 'node:assert/strict';
import { createOutboxLab } from './j05-outbox-lab.mjs';

export function createOutboxCreationChecks(deps) {
  const { request, auth, info, gateway, listingId, transientId } = deps;
  const lab = createOutboxLab({ ...deps, type: 'proposal.created' });

  async function verifyCreationRollback(requester) {
    const before = lab.snapshot(transientId);
    await lab.withRejectedInsert(async () => {
      await request(gateway, '/api/proposals', {
        method: 'POST',
        headers: { ...auth(requester), 'content-type': 'application/json' },
        body: JSON.stringify({ targetListingId: transientId, type: 'DONATION_REQUEST', message: 'Isolated rollback fixture' }),
      }, 500);
      assert.deepEqual(lab.snapshot(transientId), before,
        'Proposal, conversation and outbox must roll back together');
    });
    info('J05.2 proposal.created: real PostgreSQL outbox insert failure rolls back creation: PASS');
  }

  async function createDuringBrokerOutage(requester, owner) {
    let proposal;
    let event;
    await lab.withBrokerStopped(async () => {
      proposal = await request(gateway, '/api/proposals', {
        method: 'POST',
        headers: { ...auth(requester), 'content-type': 'application/json' },
        body: JSON.stringify({ targetListingId: listingId, type: 'DONATION_REQUEST' }),
      }, 201);
      const saved = lab.snapshot();
      assert.equal(saved.proposals.length, 1);
      assert.equal(saved.proposals[0].id, proposal.id);
      assert.ok(saved.proposals[0].conversation?.id);
      assert.equal(saved.events.length, 1);
      event = saved.events[0];
      assert.equal(event.publishedAt, null);
      assert.match(event.eventId, /^[0-9a-f-]{36}$/i);
      assert.deepEqual(event.payload, {
        proposalId: proposal.id, targetListingId: listingId, requesterId: requester.subject,
        ownerId: owner.subject, proposalType: 'DONATION_REQUEST', offeredListingId: null,
      });
      assert.ok(!(await lab.inbox()).some(item => item.event?.eventId === event.eventId));
    });
    await lab.waitForDelivery([event]);
    info('J05.2 proposal.created: real broker outage, pending outbox, stable ID and eventual inbox: PASS');
    await lab.verifyReplay(event);
    info('J05.2 proposal.created: real outbox replay and inbox deduplication: PASS');
    return proposal;
  }

  return { verifyCreationRollback, createDuringBrokerOutage };
}
