import assert from 'node:assert/strict';
import test from 'node:test';
import { createOutboxCreationChecks } from './j05-outbox-creation.mjs';

const listingId = 'm8-11111111-1111-4111-8111-111111111111';
const transientId = 'm8-22222222-2222-4222-8222-222222222222';
const eventId = '33333333-3333-4333-8333-333333333333';
const gateway = 'http://gateway.invalid';
const notification = 'http://notification.invalid';
const requester = { subject: 'requester', value: 'test-requester' };
const owner = { subject: 'owner', value: 'test-owner' };
const payload = {
  proposalId: 'proposal-1', targetListingId: listingId, requesterId: requester.subject,
  ownerId: owner.subject, proposalType: 'DONATION_REQUEST', offeredListingId: null,
};
const envelope = { eventId, type: 'proposal.created', version: 1, data: payload };
const pending = { eventId, payload, publishedAt: null, attempts: 0 };
const persisted = { id: 'proposal-1', conversation: { id: 'conversation-1' } };

function fixture(options = {}) {
  const commands = [];
  const messages = [];
  let brokerStopped = false;
  let constraint = false;
  let replayed = false;
  let created = false;
  let waits = 0;
  let recoveryChecks = 0;
  let replayChecks = 0;
  let rollbackCalls = 0;
  const empty = { proposals: [], events: [] };

  function execFileSync(executable, args, settings) {
    assert.equal(executable, '/usr/bin/docker');
    assert.deepEqual(args.slice(0, 5), ['compose', '--project-name', 'projet-indiv26-m6-ci', '-f', 'compose.yaml']);
    assert.equal(settings.timeout, 60000);
    commands.push({ args, input: settings.input });
    if (args.includes('psql')) {
      assert.ok(args.includes('ON_ERROR_STOP=1'));
      if (settings.input.includes('ADD CONSTRAINT')) {
        assert.match(settings.input, /CHECK \(type <> 'proposal.created'\) NOT VALID/);
        constraint = true;
      } else {
        assert.match(settings.input, /DROP CONSTRAINT j05_test_reject_created/);
        constraint = false;
      }
      return '';
    }
    if (args[5] === 'stop') {
      assert.deepEqual(args.slice(5), ['stop', 'rabbitmq']);
      brokerStopped = true;
      return '';
    }
    if (args[5] === 'start') {
      assert.deepEqual(args.slice(5), ['start', 'rabbitmq']);
      brokerStopped = false;
      return '';
    }
    if (args[5] === 'logs') {
      assert.equal(args.at(-1), 'notification-service');
      return options.noDuplicate || replayChecks < 2 ? '' : 'Duplicate RabbitMQ event ignored: ' + eventId;
    }
    assert.deepEqual(args.slice(5, 10), ['exec', '-T', 'marketplace-service', 'node', '-e']);
    if (args.at(-1).includes('updateMany')) {
      assert.deepEqual(JSON.parse(settings.input), { eventId, targetId: listingId });
      assert.match(args.at(-1), /publishedAt: \{ not: null \}/);
      assert.match(args.at(-1), /type: 'proposal.created'/);
      replayed = true;
      return '';
    }
    const target = JSON.parse(settings.input);
    assert.ok([listingId, transientId].includes(target));
    if (target === transientId) {
      return JSON.stringify(options.badRollback && rollbackCalls ? { proposals: [persisted], events: [] } : empty);
    }
    assert.ok(created, 'snapshot must follow successful creation');
    if (brokerStopped) {
      return JSON.stringify({ proposals: [persisted], events: [pending] });
    }
    if (replayed) replayChecks++;
    const publishedAt = replayed && replayChecks === 1 ? null : '2026-12-11T00:00:00Z';
    return JSON.stringify({ proposals: [persisted], events: [{ ...pending, publishedAt, attempts: replayed ? 2 : 1 }] });
  }

  async function request(base, route, settings, expected) {
    if (base === gateway && route === '/api/proposals') {
      const body = JSON.parse(settings.body);
      assert.equal(settings.method, 'POST');
      assert.equal(settings.headers.authorization, 'Bearer ' + requester.value);
      assert.equal(body.type, 'DONATION_REQUEST');
      if (body.targetListingId === transientId) {
        assert.equal(expected, 500);
        assert.equal(constraint, true);
        rollbackCalls++;
        if (options.rollbackError) throw new Error('HTTP rollback mismatch');
        return {};
      }
      assert.equal(body.targetListingId, listingId);
      assert.equal(expected, 201);
      assert.equal(brokerStopped, true);
      if (options.createError) throw new Error('HTTP creation failed');
      created = true;
      return { id: persisted.id };
    }
    assert.equal(base, notification);
    assert.equal(route, '/notifications/recent');
    assert.equal(expected, 200);
    if (brokerStopped || options.noDelivery) return [];
    return [{ event: envelope }];
  }

  const checks = createOutboxCreationChecks({
    env: options.env ?? { COMPOSE_PROJECT_NAME: 'projet-indiv26-m6-ci', M8_RUN_INTEGRATION: 'true' },
    execFileSync, request,
    call: async (base, route) => {
      assert.equal(base, gateway);
      assert.equal(route, '/api/health/ready');
      recoveryChecks++;
      return { status: recoveryChecks === 1 ? 503 : 200 };
    },
    auth: actor => ({ authorization: 'Bearer ' + actor.value }),
    delay: async ms => { assert.equal(ms, 500); waits++; },
    info: message => messages.push(message),
    gateway, notification, listingId, transientId,
  });
  return { checks, commands, messages, state: () => ({ brokerStopped, constraint, waits, replayed }) };
}

test('rejects any non-isolated project or missing integration flag before commands', async () => {
  for (const env of [
    { COMPOSE_PROJECT_NAME: 'other', M8_RUN_INTEGRATION: 'true' },
    { COMPOSE_PROJECT_NAME: 'projet-indiv26-m6-ci', M8_RUN_INTEGRATION: 'false' },
  ]) {
    const f = fixture({ env });
    await assert.rejects(f.checks.verifyCreationRollback(requester));
    await assert.rejects(f.checks.createDuringBrokerOutage(requester, owner));
    assert.deepEqual(f.commands, []);
  }
});

test('verifies rollback and removes the fault constraint on success and failures', async () => {
  const f = fixture();
  await f.checks.verifyCreationRollback(requester);
  assert.equal(f.state().constraint, false);
  assert.match(f.messages[0], /rolls back creation: PASS/);
  for (const options of [{ badRollback: true }, { rollbackError: true }]) {
    const broken = fixture(options);
    await assert.rejects(broken.checks.verifyCreationRollback(requester));
    assert.equal(broken.state().constraint, false);
    assert.deepEqual(broken.messages, []);
  }
});

test('checks durable pending state, waits for recovery and verifies the exact replay', async () => {
  const f = fixture();
  assert.deepEqual(await f.checks.createDuringBrokerOutage(requester, owner), { id: 'proposal-1' });
  assert.equal(f.state().brokerStopped, false);
  assert.equal(f.state().replayed, true);
  assert.ok(f.state().waits >= 2);
  assert.match(f.messages[0], /eventual inbox: PASS/);
  assert.match(f.messages[1], /inbox deduplication: PASS/);
});

test('always restarts the isolated broker after a failed creation', async () => {
  const f = fixture({ createError: true });
  await assert.rejects(f.checks.createDuringBrokerOutage(requester, owner), /HTTP creation failed/);
  assert.equal(f.state().brokerStopped, false);
  assert.equal(f.state().replayed, false);
});

test('fails on recovery timeout or an unobserved duplicate instead of declaring success', async () => {
  const missing = fixture({ noDelivery: true });
  await assert.rejects(missing.checks.createDuringBrokerOutage(requester, owner), /must recover after broker restart/);
  assert.equal(missing.state().brokerStopped, false);
  assert.equal(missing.messages.length, 0);
  const duplicate = fixture({ noDuplicate: true });
  await assert.rejects(duplicate.checks.createDuringBrokerOutage(requester, owner), /must actually receive and ignore the replay/);
  assert.equal(duplicate.state().brokerStopped, false);
  assert.equal(duplicate.messages.length, 1);
});
