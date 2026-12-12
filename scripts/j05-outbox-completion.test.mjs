import assert from 'node:assert/strict';
import test from 'node:test';
import { createOutboxCompletionChecks } from './j05-outbox-completion.mjs';

const listingId = 'm8-11111111-1111-4111-8111-111111111111';
const transaction = { id: 'tx1', proposalId: 'p1', offeredListingId: null };
const owner = { subject: 'owner' };
const requester = { subject: 'requester' };
const event = {
  eventId: '22222222-2222-4222-8222-222222222222', type: 'transaction.completed',
  payload: { transactionId: transaction.id, proposalId: transaction.proposalId,
    targetListingId: listingId, offeredListingId: null, ownerId: owner.subject, requesterId: requester.subject },
};
const at = '2026-12-11T00:00:00.000Z';

function fixture(options = {}) {
  let stopped = false;
  let constrained = false;
  let ownerConfirmed = false;
  let requesterConfirmed = false;
  let committed = false;
  let replayed = false;
  let waits = 0;
  let recovery = 0;
  let replay = 0;
  let retries = 0;
  const messages = [];
  const commands = [];
  function execFileSync(executable, args, settings) {
    assert.equal(executable, '/usr/bin/docker');
    assert.deepEqual(args.slice(0, 5), ['compose', '--project-name', 'projet-indiv26-m6-ci', '-f', 'compose.yaml']);
    assert.equal(settings.timeout, 60000);
    commands.push(args);
    if (args.includes('psql')) {
      constrained = settings.input.includes('ADD CONSTRAINT');
      assert.match(settings.input, /j05_test_reject_completed/);
      return '';
    }
    if (args[5] === 'stop') { assert.equal(args[6], 'rabbitmq'); stopped = true; return ''; }
    if (args[5] === 'start') { assert.equal(args[6], 'rabbitmq'); stopped = false; return ''; }
    if (args[5] === 'logs') {
      return options.noReplay || replay < 2 ? '' : 'Duplicate RabbitMQ event ignored: ' + event.eventId;
    }
    assert.deepEqual(args.slice(5, 10), ['exec', '-T', 'marketplace-service', 'node', '-e']);
    if (args.at(-1).includes('updateMany')) {
      assert.deepEqual(JSON.parse(settings.input), { eventId: event.eventId, targetId: listingId });
      replayed = true;
      return '';
    }
    assert.equal(JSON.parse(settings.input), listingId);
    if (replayed) replay++;
    const changed = committed || (options.badRollback && requesterConfirmed);
    return JSON.stringify({
      transactions: [{ ...transaction, status: changed ? 'COMPLETED' : 'IN_PROGRESS',
        ownerConfirmedAt: ownerConfirmed ? at : null, requesterConfirmedAt: requesterConfirmed ? at : null,
        completedAt: changed ? at : null }],
      events: changed ? [{ ...event, publishedAt: stopped || (replayed && replay === 1) ? null : at,
        attempts: replayed ? 2 : 1 }] : [],
    });
  }
  const checks = createOutboxCompletionChecks({
    env: options.env ?? { COMPOSE_PROJECT_NAME: 'projet-indiv26-m6-ci', M8_RUN_INTEGRATION: 'true' },
    execFileSync, gateway: 'gateway', catalog: 'catalog', notification: 'notification', internalToken: 'lab', listingId,
    auth: actor => ({ authorization: actor.subject }),
    info: message => messages.push(message),
    delay: async ms => { assert.equal(ms, 500); waits++; },
    request: async (base, route, settings, expected) => {
      if (base === 'catalog') {
        assert.equal(route, '/internal/listings/' + listingId);
        assert.equal(settings.headers['x-internal-service-token'], 'lab');
        assert.ok(requesterConfirmed);
        return { availabilityStatus: 'COMPLETED' };
      }
      if (base === 'gateway') {
        assert.equal(route, '/api/transactions/tx1/confirm');
        if (settings.headers.authorization === 'owner') {
          assert.equal(expected, 201);
          ownerConfirmed = true;
          return { status: 'IN_PROGRESS', ownerConfirmedAt: at };
        }
        assert.equal(expected, 500);
        assert.equal(constrained, true);
        requesterConfirmed = true;
        if (options.rollbackError) throw new Error('Rollback response failed');
        return {};
      }
      assert.equal(base, 'notification');
      assert.equal(route, '/notifications/recent');
      return stopped || options.noDelivery ? [] : [{
        event: { eventId: event.eventId, type: event.type, data: event.payload, version: 1 },
      }];
    },
    call: async (base, route, settings) => {
      assert.equal(base, 'gateway');
      if (route === '/api/health/ready') {
        recovery++;
        return { status: recovery === 1 ? 503 : 200 };
      }
      assert.equal(route, '/api/transactions/tx1/confirm');
      assert.ok(['owner', 'requester'].includes(settings.headers.authorization));
      assert.equal(stopped, true);
      retries++;
      if (options.badRace) return { status: 409 };
      committed = true;
      return retries === 1 ? { status: 201, body: { status: 'COMPLETED' } } : { status: 409 };
    },
  });
  return { checks, messages, commands, state: () => ({ stopped, constrained, replayed, waits, retries }) };
}

test('rejects a non-isolated lab before Docker calls', async () => {
  const f = fixture({ env: { COMPOSE_PROJECT_NAME: 'wrong', M8_RUN_INTEGRATION: 'true' } });
  await assert.rejects(f.checks.complete(transaction, owner, requester));
  assert.equal(f.commands.length, 0);
});

test('retains both confirmations and completes exactly one local event after rollback', async () => {
  const f = fixture();
  const result = await f.checks.complete(transaction, owner, requester);
  assert.equal(result.status, 'COMPLETED');
  assert.equal(result.ownerConfirmedAt, at);
  assert.equal(result.requesterConfirmedAt, at);
  assert.equal(f.state().retries, 2);
  assert.equal(f.state().stopped, false);
  assert.equal(f.state().constrained, false);
  assert.equal(f.state().replayed, true);
  assert.ok(f.state().waits >= 2);
  assert.equal(f.messages.length, 3);
});

test('restores constraint when rollback assertion or response fails', async () => {
  for (const options of [{ badRollback: true }, { rollbackError: true }]) {
    const f = fixture(options);
    await assert.rejects(f.checks.complete(transaction, owner, requester));
    assert.equal(f.state().constrained, false);
    assert.equal(f.state().retries, 0);
  }
});

test('restarts broker on a failed concurrency assertion', async () => {
  const f = fixture({ badRace: true });
  await assert.rejects(f.checks.complete(transaction, owner, requester));
  assert.equal(f.state().stopped, false);
  assert.equal(f.state().replayed, false);
});

test('fails closed on missing delivery or replay', async () => {
  const missing = fixture({ noDelivery: true });
  await assert.rejects(missing.checks.complete(transaction, owner, requester), /must recover after broker restart/);
  const replay = fixture({ noReplay: true });
  await assert.rejects(replay.checks.complete(transaction, owner, requester), /must actually be received and deduplicated/);
  assert.equal(replay.state().stopped, false);
});
