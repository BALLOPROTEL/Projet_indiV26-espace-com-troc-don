import assert from 'node:assert/strict';

export function createOutboxCompletionChecks({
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
          const transactions = await prisma.marketplaceTransaction.findMany({ where: { targetListingId: id } });
          const events = await prisma.marketplaceOutboxEvent.findMany({
            where: { type: 'transaction.completed', payload: { path: ['targetListingId'], equals: id } },
          });
          process.stdout.write(JSON.stringify({ transactions, events }));
        } finally { await prisma.$disconnect(); }
      })().catch(() => { process.exitCode = 1; });
    `], { input: JSON.stringify(listingId), encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] }));
  }

  function constraint(sql) {
    docker(['exec', '-T', 'postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'app', '-d', 'projet_indiv26'],
      { input: sql, stdio: ['pipe', 'pipe', 'inherit'] });
  }

  async function assertCatalogCompleted(id) {
    const state = await request(catalog, '/internal/listings/' + encodeURIComponent(id),
      { headers: { 'x-internal-service-token': internalToken } }, 200);
    assert.equal(state.availabilityStatus, 'COMPLETED');
  }

  async function verifyRollback(route, options, transaction) {
    constraint("ALTER TABLE marketplace.\"MarketplaceOutboxEvent\" ADD CONSTRAINT j05_test_reject_completed CHECK (type <> 'transaction.completed') NOT VALID;\n");
    try {
      await request(gateway, route, options, 500);
      const saved = snapshot();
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
    } finally {
      constraint('ALTER TABLE marketplace."MarketplaceOutboxEvent" DROP CONSTRAINT j05_test_reject_completed;\n');
    }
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
            where: { eventId, type: 'transaction.completed', publishedAt: { not: null },
              payload: { path: ['targetListingId'], equals: targetId } },
            data: { publishedAt: null },
          });
          if (result.count !== 1) throw new Error('Expected one completion event');
        } finally { await prisma.$disconnect(); }
      })().catch(() => { process.exitCode = 1; });
    `], { input: JSON.stringify({ eventId, targetId: listingId }), stdio: ['pipe', 'pipe', 'inherit'] });
  }

  async function waitForDelivery(event) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const row = snapshot().events.find(item => item.eventId === event.eventId);
      const inbox = await request(notification, '/notifications/recent', {}, 200);
      const ready = await call(gateway, '/api/health/ready');
      const delivered = inbox.filter(item => item.event?.eventId === event.eventId);
      if (ready.status === 200 && row?.publishedAt && delivered.length === 1) {
        assert.equal(delivered[0].event.type, 'transaction.completed');
        assert.equal(delivered[0].event.version, 1);
        assert.deepEqual(delivered[0].event.data, event.payload);
        return;
      }
      await delay(500);
    }
    assert.fail('Completion event must recover after broker restart');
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
        info('J05.2 transaction.completed: real replay and inbox deduplication: PASS');
        return;
      }
      await delay(500);
    }
    assert.fail('Completion replay must actually be received and deduplicated');
  }

  async function complete(transaction, owner, requester) {
    const initial = snapshot();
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
    try {
      docker(['stop', 'rabbitmq'], { stdio: 'inherit' });
      const outcomes = await Promise.all([call(gateway, route, ownerOptions), call(gateway, route, requesterOptions)]);
      assert.ok(outcomes.every(result => [201, 409].includes(result.status)));
      assert.ok(outcomes.some(result => result.status === 201 && result.body.status === 'COMPLETED'));
      const saved = snapshot();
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
      const inbox = await request(notification, '/notifications/recent', {}, 200);
      assert.ok(!inbox.some(item => item.event?.eventId === event.eventId));
    } finally {
      docker(['start', 'rabbitmq'], { stdio: 'inherit' });
    }
    await waitForDelivery(event);
    info('J05.2 transaction.completed: real concurrent retries, broker outage and recovery: PASS');
    await verifyReplay(event);
    return completed;
  }
  return { complete };
}
