import assert from 'node:assert/strict';

// The real M8 runner supplies its isolated Docker/HTTP adapters. Unit tests
// exercise the orchestration without starting or mutating any services.
export function createOutboxCreationChecks({
  env, execFileSync, request, call, auth, delay, info, gateway, notification, listingId, transientId,
}) {
  // Failure injection is strictly scoped to the disposable M6/M8 database.
  function assertOutboxLab() {
    assert.equal(env.COMPOSE_PROJECT_NAME, 'projet-indiv26-m6-ci');
    assert.equal(env.M8_RUN_INTEGRATION, 'true');
  }

  function creationSnapshot(targetId) {
    assertOutboxLab();
    return JSON.parse(execFileSync('/usr/bin/docker', [
      'compose', '--project-name', 'projet-indiv26-m6-ci', '-f', 'compose.yaml',
      'exec', '-T', 'marketplace-service', 'node', '-e', `
        const { readFileSync } = require('node:fs');
        const { PrismaClient } = require('./generated/prisma');
        const targetId = JSON.parse(readFileSync(0, 'utf8'));
        if (typeof targetId !== 'string' || !/^m8-[0-9a-f-]{36}$/i.test(targetId)) {
          throw new Error('Invalid isolated listing ID');
        }
        const prisma = new PrismaClient();
        (async () => {
          try {
            const proposals = await prisma.proposal.findMany({
              where: { targetListingId: targetId },
              select: { id: true, conversation: { select: { id: true, messages: { select: { id: true } } } } },
            });
            const events = await prisma.marketplaceOutboxEvent.findMany({
              where: { type: 'proposal.created', payload: { path: ['targetListingId'], equals: targetId } },
            });
            process.stdout.write(JSON.stringify({ proposals, events }));
          } finally {
            await prisma.$disconnect();
          }
        })().catch(() => { process.stderr.write('Isolated outbox snapshot failed\\n'); process.exitCode = 1; });
      `,
    ], { input: JSON.stringify(targetId), encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'], timeout: 60000 }));
  }

  function rejectCreatedInLab() {
    assertOutboxLab();
    execFileSync('/usr/bin/docker', [
      'compose', '--project-name', 'projet-indiv26-m6-ci', '-f', 'compose.yaml',
      'exec', '-T', 'postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'app', '-d', 'projet_indiv26',
    ], {
      input: "ALTER TABLE marketplace.\"MarketplaceOutboxEvent\" ADD CONSTRAINT j05_test_reject_created CHECK (type <> 'proposal.created') NOT VALID;\n",
      stdio: ['pipe', 'pipe', 'inherit'], timeout: 60000,
    });
  }

  function restoreCreatedInLab() {
    assertOutboxLab();
    execFileSync('/usr/bin/docker', [
      'compose', '--project-name', 'projet-indiv26-m6-ci', '-f', 'compose.yaml',
      'exec', '-T', 'postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'app', '-d', 'projet_indiv26',
    ], {
      input: 'ALTER TABLE marketplace."MarketplaceOutboxEvent" DROP CONSTRAINT j05_test_reject_created;\n',
      stdio: ['pipe', 'pipe', 'inherit'], timeout: 60000,
    });
  }

  async function verifyCreationRollback(requester) {
    const before = creationSnapshot(transientId);
    rejectCreatedInLab();
    try {
      await request(gateway, '/api/proposals', {
        method: 'POST',
        headers: { ...auth(requester), 'content-type': 'application/json' },
        body: JSON.stringify({ targetListingId: transientId, type: 'DONATION_REQUEST', message: 'Isolated rollback fixture' }),
      }, 500);
      assert.deepEqual(creationSnapshot(transientId), before,
        'Proposal, conversation and outbox must roll back together');
    } finally {
      restoreCreatedInLab();
    }
    info('J05.2 proposal.created: real PostgreSQL outbox insert failure rolls back creation: PASS');
  }

  // Simulate replay after a delivery whose publishedAt marker was lost.
  // Only the exact synthetic creation event is made pending again.
  async function verifyCreationReplay(event) {
    assertOutboxLab();
    const published = creationSnapshot(listingId).events[0];
    assert.equal(published.eventId, event.eventId);
    assert.ok(published.publishedAt);
    execFileSync('/usr/bin/docker', [
      'compose', '--project-name', 'projet-indiv26-m6-ci', '-f', 'compose.yaml',
      'exec', '-T', 'marketplace-service', 'node', '-e', `
        const { readFileSync } = require('node:fs');
        const { PrismaClient } = require('./generated/prisma');
        const { eventId, targetId } = JSON.parse(readFileSync(0, 'utf8'));
        if (typeof eventId !== 'string' || !/^[0-9a-f-]{36}$/i.test(eventId) ||
            typeof targetId !== 'string' || !/^m8-[0-9a-f-]{36}$/i.test(targetId)) {
          throw new Error('Invalid isolated replay IDs');
        }
        const prisma = new PrismaClient();
        (async () => {
          try {
            const result = await prisma.marketplaceOutboxEvent.updateMany({
              where: { eventId, type: 'proposal.created', publishedAt: { not: null },
                payload: { path: ['targetListingId'], equals: targetId } },
              data: { publishedAt: null },
            });
            if (result.count !== 1) throw new Error('Expected exactly one isolated replay row');
          } finally {
            await prisma.$disconnect();
          }
        })().catch(() => { process.stderr.write('Isolated replay failed\\n'); process.exitCode = 1; });
      `,
    ], { input: JSON.stringify({ eventId: event.eventId, targetId: listingId }),
      stdio: ['pipe', 'pipe', 'inherit'], timeout: 60000 });

    let duplicateObserved = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      const row = creationSnapshot(listingId).events[0];
      const logs = execFileSync('/usr/bin/docker', [
        'compose', '--project-name', 'projet-indiv26-m6-ci', '-f', 'compose.yaml',
        'logs', '--no-color', '--tail=200', 'notification-service',
      ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 60000 });
      if (row?.publishedAt && row.attempts > published.attempts &&
          logs.includes('Duplicate RabbitMQ event ignored: ' + event.eventId)) {
        duplicateObserved = true;
        break;
      }
      await delay(500);
    }
    assert.ok(duplicateObserved, 'Consumer must actually receive and ignore the replay');
    const inbox = await request(notification, '/notifications/recent', {}, 200);
    assert.equal(inbox.filter(item => item.event?.eventId === event.eventId).length, 1);
    info('J05.2 proposal.created: real outbox replay and inbox deduplication: PASS');
  }

  async function createDuringBrokerOutage(requester, owner) {
    assertOutboxLab();
    let proposal;
    let event;
    try {
      execFileSync('/usr/bin/docker', [
        'compose', '--project-name', 'projet-indiv26-m6-ci', '-f', 'compose.yaml', 'stop', 'rabbitmq',
      ], { stdio: 'inherit', timeout: 60000 });
      proposal = await request(gateway, '/api/proposals', {
        method: 'POST',
        headers: { ...auth(requester), 'content-type': 'application/json' },
        body: JSON.stringify({ targetListingId: listingId, type: 'DONATION_REQUEST' }),
      }, 201);
      const saved = creationSnapshot(listingId);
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
      const before = await request(notification, '/notifications/recent', {}, 200);
      assert.ok(!before.some(item => item.event?.eventId === event.eventId),
        'No creation notification may appear while the broker is stopped');
    } finally {
      execFileSync('/usr/bin/docker', [
        'compose', '--project-name', 'projet-indiv26-m6-ci', '-f', 'compose.yaml', 'start', 'rabbitmq',
      ], { stdio: 'inherit', timeout: 60000 });
    }

    // Allow the recovering RabbitMQ clients to reconnect, then verify the exact
    // committed event in the real Notification inbox and the published outbox row.
    let recovered = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      const ready = await call(gateway, '/api/health/ready');
      const inbox = await request(notification, '/notifications/recent', {}, 200);
      const delivered = inbox.filter(item => item.event?.eventId === event.eventId);
      if (ready.status === 200 && delivered.length === 1) {
        const row = creationSnapshot(listingId).events[0];
        if (row?.publishedAt) {
          assert.equal(row.eventId, event.eventId);
          assert.equal(delivered[0].event.type, 'proposal.created');
          assert.equal(delivered[0].event.version, 1);
          assert.deepEqual(delivered[0].event.data, event.payload);
          recovered = true;
          break;
        }
      }
      await delay(500);
    }
    assert.ok(recovered, 'Committed proposal.created must recover after broker restart');
    info('J05.2 proposal.created: real broker outage, pending outbox, stable ID and eventual inbox: PASS');
    await verifyCreationReplay(event);
    return proposal;
  }

  return { verifyCreationRollback, createDuringBrokerOutage };
}
