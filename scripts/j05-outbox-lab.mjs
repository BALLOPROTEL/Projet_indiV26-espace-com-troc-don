import assert from 'node:assert/strict';

const eventScopes = {
  'proposal.created': ['proposal.created'],
  'proposal.accepted': ['proposal.accepted', 'proposal.rejected'],
  'transaction.completed': ['transaction.completed'],
};
const constraintNames = {
  'proposal.created': 'j05_test_reject_created',
  'proposal.accepted': 'j05_test_reject_accepted',
  'transaction.completed': 'j05_test_reject_completed',
};

export function createOutboxLab({
  env, execFileSync, request, call, delay, gateway, notification, listingId, type,
}) {
  assert.ok(Object.hasOwn(eventScopes, type), 'Unsupported outbox lab event');

  function docker(args, options = {}) {
    assert.equal(env.COMPOSE_PROJECT_NAME, 'projet-indiv26-m6-ci');
    assert.equal(env.M8_RUN_INTEGRATION, 'true');
    assert.match(listingId, /^m8-[0-9a-f-]{36}$/i);
    return execFileSync('/usr/bin/docker', [
      'compose', '--project-name', 'projet-indiv26-m6-ci', '-f', 'compose.yaml', ...args,
    ], { timeout: 60000, ...options });
  }

  function runPrisma(input, task, capture = false) {
    return docker(['exec', '-T', 'marketplace-service', 'node', '-e', `
      const { readFileSync } = require('node:fs');
      const { PrismaClient } = require('./generated/prisma');
      const input = JSON.parse(readFileSync(0, 'utf8'));
      const prisma = new PrismaClient();
      (async () => {
        try {
          ${task}
        } finally { await prisma.$disconnect(); }
      })().catch(() => { process.exitCode = 1; });
    `], {
      input: JSON.stringify(input),
      stdio: ['pipe', 'pipe', 'inherit'],
      ...(capture ? { encoding: 'utf8' } : {}),
    });
  }

  function snapshot(targetId = listingId) {
    assert.match(targetId, /^m8-[0-9a-f-]{36}$/i);
    return JSON.parse(runPrisma(targetId, `
      const id = input;
      if (typeof id !== 'string' || !/^m8-[0-9a-f-]{36}$/i.test(id)) throw new Error('Invalid lab listing');
      const scope = ${JSON.stringify(type)};
      const data = {};
      if (scope !== 'transaction.completed') {
        data.proposals = await prisma.proposal.findMany({
          where: { targetListingId: id }, orderBy: { id: 'asc' },
          select: scope === 'proposal.created'
            ? { id: true, conversation: { select: { id: true, messages: { select: { id: true } } } } }
            : { id: true, status: true, resolvedAt: true },
        });
      }
      if (scope !== 'proposal.created') {
        data.transactions = await prisma.marketplaceTransaction.findMany({
          where: { targetListingId: id }, orderBy: { id: 'asc' },
        });
      }
      data.events = await prisma.marketplaceOutboxEvent.findMany({
        where: { type: { in: ${JSON.stringify(eventScopes[type])} },
          payload: { path: ['targetListingId'], equals: id } },
        orderBy: { eventId: 'asc' },
      });
      process.stdout.write(JSON.stringify(data));
    `, true));
  }

  function constraint(sql) {
    docker(['exec', '-T', 'postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'app', '-d', 'projet_indiv26'],
      { input: sql, stdio: ['pipe', 'pipe', 'inherit'] });
  }

  async function withRejectedInsert(check) {
    const name = constraintNames[type];
    constraint("ALTER TABLE marketplace.\"MarketplaceOutboxEvent\" ADD CONSTRAINT " + name +
      " CHECK (type <> '" + type + "') NOT VALID;\n");
    try {
      return await check();
    } finally {
      constraint('ALTER TABLE marketplace."MarketplaceOutboxEvent" DROP CONSTRAINT ' + name + ';\n');
    }
  }

  async function withBrokerStopped(check) {
    try {
      docker(['stop', 'rabbitmq'], { stdio: 'inherit' });
      return await check();
    } finally {
      docker(['start', 'rabbitmq'], { stdio: 'inherit' });
    }
  }

  function requeue(eventId) {
    assert.match(eventId, /^[0-9a-f-]{36}$/i);
    runPrisma({ eventId, targetId: listingId }, `
      const { eventId, targetId } = input;
      if (typeof eventId !== 'string' || !/^[0-9a-f-]{36}$/i.test(eventId) ||
          typeof targetId !== 'string' || !/^m8-[0-9a-f-]{36}$/i.test(targetId)) throw new Error('Invalid lab replay');
      const result = await prisma.marketplaceOutboxEvent.updateMany({
        where: { eventId, type: '${type}', publishedAt: { not: null },
          payload: { path: ['targetListingId'], equals: targetId } },
        data: { publishedAt: null },
      });
      if (result.count !== 1) throw new Error('Expected one isolated replay event');
    `);
  }

  async function inbox() {
    return request(notification, '/notifications/recent', {}, 200);
  }

  async function waitForDelivery(events) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const current = snapshot().events;
      const received = await inbox();
      const ready = await call(gateway, '/api/health/ready');
      if (ready.status === 200 && events.every(event => current.some(row => row.eventId === event.eventId && row.publishedAt)
          && received.filter(item => item.event?.eventId === event.eventId).length === 1)) {
        for (const event of events) {
          const delivered = received.find(item => item.event.eventId === event.eventId).event;
          assert.equal(delivered.type, event.type ?? type);
          assert.equal(delivered.version, 1);
          assert.deepEqual(delivered.data, event.payload);
        }
        return;
      }
      await delay(500);
    }
    assert.fail(type + ' must recover after broker restart');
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
        assert.equal((await inbox()).filter(item => item.event?.eventId === event.eventId).length, 1);
        return;
      }
      await delay(500);
    }
    assert.fail(type + ' replay must actually receive and ignore the replay; event must actually be received and deduplicated');
  }

  return { snapshot, withRejectedInsert, withBrokerStopped, inbox, waitForDelivery, verifyReplay };
}
