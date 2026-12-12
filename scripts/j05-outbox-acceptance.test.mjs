import assert from 'node:assert/strict';
import test from 'node:test';
import { createOutboxAcceptanceChecks } from './j05-outbox-acceptance.mjs';

const listingId = 'm8-11111111-1111-4111-8111-111111111111';
const proposal = { id: 'p1', requesterId: 'requester' };
const competitor = { id: 'p2', requesterId: 'competitor' };
const owner = { subject: 'owner' };
const transaction = { id: 'tx1', proposalId: proposal.id };
const accepted = {
  eventId: '22222222-2222-4222-8222-222222222222', type: 'proposal.accepted',
  payload: { proposalId: proposal.id, transactionId: transaction.id, targetListingId: listingId,
    offeredListingId: null, ownerId: owner.subject, requesterId: proposal.requesterId },
};
const rejected = {
  eventId: '33333333-3333-4333-8333-333333333333', type: 'proposal.rejected',
  payload: { proposalId: competitor.id, targetListingId: listingId, ownerId: owner.subject,
    requesterId: competitor.requesterId },
};
const events = [accepted, rejected];

function fixture(options = {}) {
  let stopped = false;
  let constrained = false;
  let committed = false;
  let replayed = false;
  let calls = 0;
  let waits = 0;
  let recovery = 0;
  let replay = 0;
  let rollbackAttempted = false;
  const messages = [];
  const commands = [];
  function execFileSync(executable, args, settings) {
    assert.equal(executable, '/usr/bin/docker');
    assert.deepEqual(args.slice(0, 5), ['compose', '--project-name', 'projet-indiv26-m6-ci', '-f', 'compose.yaml']);
    assert.equal(settings.timeout, 60000);
    commands.push(args);
    if (args.includes('psql')) {
      constrained = settings.input.includes('ADD CONSTRAINT');
      assert.match(settings.input, /j05_test_reject_accepted/);
      return '';
    }
    if (args[5] === 'stop') { assert.equal(args[6], 'rabbitmq'); stopped = true; return ''; }
    if (args[5] === 'start') { assert.equal(args[6], 'rabbitmq'); stopped = false; return ''; }
    if (args[5] === 'logs') {
      return options.noReplay || replay < 2 ? '' : 'Duplicate RabbitMQ event ignored: ' + accepted.eventId;
    }
    assert.deepEqual(args.slice(5, 10), ['exec', '-T', 'marketplace-service', 'node', '-e']);
    if (args.at(-1).includes('updateMany')) {
      assert.deepEqual(JSON.parse(settings.input), { eventId: accepted.eventId, targetId: listingId });
      replayed = true;
      return '';
    }
    assert.equal(JSON.parse(settings.input), listingId);
    if (replayed) replay++;
    const changed = committed || (options.badRollback && rollbackAttempted);
    return JSON.stringify({
      proposals: [{ id: 'p1', status: changed ? 'ACCEPTED' : 'PENDING' },
        { id: 'p2', status: changed ? 'REJECTED' : 'PENDING' }],
      transactions: changed ? [transaction] : [],
      events: changed ? events.map(event => ({ ...event,
        publishedAt: stopped || (replayed && replay === 1) ? null : '2026-12-11T00:00:00Z',
        attempts: replayed ? 2 : 1,
      })) : [],
    });
  }
  const checks = createOutboxAcceptanceChecks({
    env: options.env ?? { COMPOSE_PROJECT_NAME: 'projet-indiv26-m6-ci', M8_RUN_INTEGRATION: 'true' },
    execFileSync, gateway: 'gateway', catalog: 'catalog', notification: 'notification', internalToken: 'lab', listingId,
    auth: actor => ({ authorization: actor.subject }),
    info: message => messages.push(message),
    delay: async ms => { assert.equal(ms, 500); waits++; },
    request: async (base, route, settings, expected) => {
      if (base === 'catalog') {
        assert.equal(route, '/internal/listings/' + listingId);
        assert.equal(settings.headers['x-internal-service-token'], 'lab');
        return { availabilityStatus: committed ? 'RESERVED' : 'AVAILABLE' };
      }
      if (base === 'gateway') {
        assert.equal(route, '/api/proposals/p1/accept');
        assert.equal(expected, 500);
        assert.equal(constrained, true);
        rollbackAttempted = true;
        if (options.rollbackError) throw new Error('Rollback response failed');
        return {};
      }
      assert.equal(base, 'notification');
      assert.equal(route, '/notifications/recent');
      return stopped || options.noDelivery ? [] : events.map(event => ({
        event: { eventId: event.eventId, type: event.type, data: event.payload, version: 1 },
      }));
    },
    call: async (base, route, settings) => {
      assert.equal(base, 'gateway');
      if (route === '/api/health/ready') {
        recovery++;
        return { status: recovery === 1 ? 503 : 200 };
      }
      assert.equal(route, '/api/proposals/p1/accept');
      assert.equal(settings.headers.authorization, 'owner');
      assert.equal(stopped, true);
      calls++;
      if (options.badRace) return { status: 409 };
      committed = true;
      return calls === 1 ? { status: 201, body: transaction } : { status: 409 };
    },
  });
  return { checks, messages, commands, state: () => ({ stopped, constrained, replayed, waits, calls }) };
}

test('rejects a non-isolated lab before Docker calls', async () => {
  const f = fixture({ env: { COMPOSE_PROJECT_NAME: 'wrong', M8_RUN_INTEGRATION: 'true' } });
  await assert.rejects(f.checks.accept(proposal, competitor, owner));
  assert.equal(f.commands.length, 0);
});

test('accepts exactly once, restores broker and observes replay', async () => {
  const f = fixture();
  assert.deepEqual(await f.checks.accept(proposal, competitor, owner), transaction);
  assert.equal(f.state().calls, 2);
  assert.equal(f.state().stopped, false);
  assert.equal(f.state().constrained, false);
  assert.equal(f.state().replayed, true);
  assert.ok(f.state().waits >= 2);
  assert.equal(f.messages.length, 3);
});

test('restores constraint when rollback assertion or response fails', async () => {
  for (const options of [{ badRollback: true }, { rollbackError: true }]) {
    const f = fixture(options);
    await assert.rejects(f.checks.accept(proposal, competitor, owner));
    assert.equal(f.state().constrained, false);
    assert.equal(f.state().calls, 0);
  }
});

test('restarts broker on a failed concurrency assertion', async () => {
  const f = fixture({ badRace: true });
  await assert.rejects(f.checks.accept(proposal, competitor, owner));
  assert.equal(f.state().stopped, false);
  assert.equal(f.state().replayed, false);
});

test('fails closed on missing delivery or replay', async () => {
  const missing = fixture({ noDelivery: true });
  await assert.rejects(missing.checks.accept(proposal, competitor, owner), /must recover after broker restart/);
  const replay = fixture({ noReplay: true });
  await assert.rejects(replay.checks.accept(proposal, competitor, owner), /must actually be received and deduplicated/);
  assert.equal(replay.state().stopped, false);
});
