import assert from 'node:assert/strict';

export function createOutboxAcceptanceChecks({
  env, execFileSync, request, call, auth, delay, info, gateway, catalog, notification, internalToken, listingId,
}) {
  function docker(args, options = {}) {
    assert.equal(env.COMPOSE_PROJECT_NAME, 'projet-indiv26-m6-ci');
    assert.equal(env.M8_RUN_INTEGRATION, 'true');
    assert.match(listingId, /^m8-[0-9a-f-]{36}$/i);
    return execFileSync('/usr/bin/docker', [
      'compose', '--project-name', 'projet-indiv26-m6-ci', '-f', 'compose.yaml', ...args,
    ], { timeout: 60000, ...options });
  }

  function snapshot() {
    return JSON.parse(docker(['exec', '-T', 'marketplace-service', 'node', '-e', `
      const { readFileSync } = require('node:fs');
      const { PrismaClient } = require('./generated/prisma');
      const id = JSON.parse(readFileSync(0, 'utf8'));
      if (typeof id !== 'string' || !/^m8-[0-9a-f-]{36}$/i.test(id)) throw new Error('Invalid lab listing');
      const prisma = new PrismaClient();
      (async () => {
        try {
          const proposals = await prisma.proposal.findMany({
            where: { targetListingId: id }, orderBy: { id: 'asc' },
            select: { id: true, status: true, resolvedAt: true },
          });
          const transactions = await prisma.marketplaceTransaction.findMany({
            where: { targetListingId: id }, orderBy: { id: 'asc' },
          });
          const events = await prisma.marketplaceOutboxEvent.findMany({
            where: { type: { in: ['proposal.accepted', 'proposal.rejected'] },
              payload: { path: ['targetListingId'], equals: id } },
            orderBy: { eventId: 'asc' },
          });
          process.stdout.write(JSON.stringify({ proposals, transactions, events }));
        } finally { await prisma.$disconnect(); }
      })().catch(() => { process.exitCode = 1; });
    `], { input: JSON.stringify(listingId), encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] }));
  }

  function constraint(sql) {
    docker(['exec', '-T', 'postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'app', '-d', 'projet_indiv26'],
      { input: sql, stdio: ['pipe', 'pipe', 'inherit'] });
  }

  async function assertAvailability(expected) {
    const state = await request(catalog, '/internal/listings/' + listingId,
      { headers: { 'x-internal-service-token': internalToken } }, 200);
    assert.equal(state.availabilityStatus, expected);
  }

  async function verifyRollback(route, options) {
    const before = snapshot();
    constraint("ALTER TABLE marketplace.\"MarketplaceOutboxEvent\" ADD CONSTRAINT j05_test_reject_accepted CHECK (type <> 'proposal.accepted') NOT VALID;\n");
    try {
      await request(gateway, route, options, 500);
      assert.deepEqual(snapshot(), before, 'Acceptance, competing rejections and outbox must roll back together');
      await assertAvailability('AVAILABLE');
    } finally {
      constraint('ALTER TABLE marketplace."MarketplaceOutboxEvent" DROP CONSTRAINT j05_test_reject_accepted;\n');
    }
    info('J05.2 proposal.accepted: real rollback and Catalog compensation: PASS');
  }

  function requeue(eventId) {
    docker(['exec', '-T', 'marketplace-service', 'node', '-e', `
      const { readFileSync } = require('node:fs');
      const { PrismaClient } = require('./generated/prisma');
      const { eventId, targetId } = JSON.parse(readFileSync(0, 'utf8'));
      if (typeof eventId !== 'string' || !/^[0-9a-f-]{36}$/i.test(eventId) ||
          typeof targetId !== 'string' || !/^m8-[0-9a-f-]{36}$/i.test(targetId)) throw new Error('Invalid lab replay');
      const prisma = new PrismaClient();
      (async () => {
        try {
          const result = await prisma.marketplaceOutboxEvent.updateMany({
            where: { eventId, type: 'proposal.accepted', publishedAt: { not: null },
              payload: { path: ['targetListingId'], equals: targetId } },
            data: { publishedAt: null },
          });
          if (result.count !== 1) throw new Error('Expected one acceptance event');
        } finally { await prisma.$disconnect(); }
      })().catch(() => { process.exitCode = 1; });
    `], { input: JSON.stringify({ eventId, targetId: listingId }), stdio: ['pipe', 'pipe', 'inherit'] });
  }

  async function waitForDelivery(events) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const current = snapshot().events;
      const inbox = await request(notification, '/notifications/recent', {}, 200);
      const ready = await call(gateway, '/api/health/ready');
      if (ready.status === 200 && events.every(event => current.some(row => row.eventId === event.eventId && row.publishedAt)
          && inbox.filter(item => item.event?.eventId === event.eventId).length === 1)) {
        for (const event of events) {
          const delivered = inbox.find(item => item.event.eventId === event.eventId).event;
          assert.equal(delivered.type, event.type);
          assert.equal(delivered.version, 1);
          assert.deepEqual(delivered.data, event.payload);
        }
        return;
      }
      await delay(500);
    }
    assert.fail('Acceptance and competing rejection must recover after broker restart');
  }

  async function verifyReplay(event) {
    const before = snapshot().events.find(row => row.eventId === event.eventId);
    assert.ok(before?.publishedAt);
    requeue(event.eventId);
    for (let attempt = 0; attempt < 40; attempt++) {
      const row = snapshot().events.find(item => item.eventId === event.eventId);
      const logs = docker(['logs', '--no-color', '--tail=200', 'notification-service'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
      if (row?.publishedAt && row.attempts > before.attempts &&
          logs.includes('Duplicate RabbitMQ event ignored: ' + event.eventId)) {
        const inbox = await request(notification, '/notifications/recent', {}, 200);
        assert.equal(inbox.filter(item => item.event?.eventId === event.eventId).length, 1);
        info('J05.2 proposal.accepted: real replay and inbox deduplication: PASS');
        return;
      }
      await delay(500);
    }
    assert.fail('Acceptance replay must actually be received and deduplicated');
  }

  async function accept(proposal, competitor, owner) {
    const route = '/api/proposals/' + proposal.id + '/accept';
    const options = { method: 'POST', headers: auth(owner) };
    await verifyRollback(route, options);
    let transaction;
    let accepted;
    let rejected;
    try {
      docker(['stop', 'rabbitmq'], { stdio: 'inherit' });
      const outcomes = await Promise.all([call(gateway, route, options), call(gateway, route, options)]);
      assert.deepEqual(outcomes.map(result => result.status).sort((left, right) => left - right), [201, 409]);
      transaction = outcomes.find(result => result.status === 201).body;
      const saved = snapshot();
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
      const inbox = await request(notification, '/notifications/recent', {}, 200);
      assert.ok(!inbox.some(item => [accepted.eventId, rejected.eventId].includes(item.event?.eventId)));
    } finally {
      docker(['start', 'rabbitmq'], { stdio: 'inherit' });
    }
    await waitForDelivery([accepted, rejected]);
    info('J05.2 proposal.accepted: real concurrent acceptance, broker outage and recovery: PASS');
    await verifyReplay(accepted);
    return transaction;
  }
  return { accept };
}
