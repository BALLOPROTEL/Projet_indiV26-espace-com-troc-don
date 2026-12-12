#!/usr/bin/env node
// M8-C E2E TROC + authorization + RabbitMQ duplicate/durable replay + recovery.
// Reuses the disposable Compose environment prepared by m6-compose-smoke.sh.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { verifyConcurrentAcceptance, verifyCompetingAcceptance, verifyCompetingEvents, verifyConcurrentConfirmation, verifySingleCompletionEvent } from './simp-trade-relations.mjs';

assert.equal(process.env.COMPOSE_PROJECT_NAME, 'projet-indiv26-m6-ci',
  'Refusing M8-C against a non-isolated Compose project');
assert.equal(process.env.M8_RUN_INTEGRATION, 'true',
  'M8-C requires the disposable, health-checked M8-B integration stack');

const gateway = 'http://127.0.0.1:' + (process.env.GATEWAY_HOST_PORT ?? '13000');
const catalog = 'http://127.0.0.1:' + (process.env.CATALOG_HOST_PORT ?? '13101');
const notification = 'http://127.0.0.1:' + (process.env.NOTIFICATION_HOST_PORT ?? '13103');
const keycloak = process.env.KEYCLOAK_PUBLIC_URL ?? 'http://localhost:18081';
const rabbitManagement = 'http://127.0.0.1:' + (process.env.RABBITMQ_MANAGEMENT_HOST_PORT ?? '15682');
const internalToken = 'local_internal_change_me_2026_very_long_token';
const tradeTarget = 'm8-trade-target-' + randomUUID();
const tradeOffer = 'm8-trade-offer-' + randomUUID();
const recoveryTarget = 'm8-recovery-' + randomUUID();
const competingTarget = 'm8-competing-donation-' + randomUUID();

const say = value => console.log('[M8-C] ' + value);
function compose(...args) {
  return execFileSync('docker', ['compose', '-f', 'compose.yaml', ...args], {
    encoding: 'utf8', timeout: 90_000, stdio: ['ignore', 'pipe', 'pipe'],
  });
}
async function call(base, route, { expected = 200, ...opts } = {}) {
  const result = await fetch(new URL(route, base), {
    ...opts, signal: AbortSignal.timeout(12_000),
  });
  const raw = await result.text();
  let data;
  try { data = JSON.parse(raw); } catch { data = raw; }
  assert.equal(result.status, expected,
    (opts.method ?? 'GET') + ' ' + route + ': HTTP ' + result.status +
    ', expected ' + expected + ': ' + JSON.stringify(data).slice(0, 320));
  return data;
}
const internal = () => ({ 'x-internal-service-token': internalToken });
const jwtHeader = jwt => ({ authorization: 'Bearer ' + jwt.value });
const jsonHeaders = jwt => ({ ...jwtHeader(jwt), 'content-type': 'application/json' });
async function token(username) {
  const data = await call(keycloak, '/realms/projet-indiv26/protocol/openid-connect/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'password', client_id: 'cli',
      username, password: username + '-local' }),
  });
  const payload = JSON.parse(Buffer.from(data.access_token.split('.')[1], 'base64url'));
  assert.equal(payload.iss, keycloak + '/realms/projet-indiv26');
  assert.ok([payload.aud].flat().includes('api'));
  return { value: data.access_token, sub: payload.sub };
}
async function poll(label, action, maxAttempts = 35) {
  let lastError;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const answer = await action();
      if (answer !== false) return answer;
    } catch (error) { lastError = error; }
    await delay(400);
  }
  throw new Error('Timeout waiting for ' + label + ': ' + (lastError?.message ?? 'not ready'));
}

const seedSource = `
const { PrismaClient } = require('./generated/prisma');
(async () => {
  const prisma = new PrismaClient();
  try {
    for (const [id, ownerId, operationType] of [
      [process.env.M8_TARGET, process.env.M8_OWNER, 'TRADE'],
      [process.env.M8_OFFER, process.env.M8_REQUESTER, 'TRADE'],
      [process.env.M8_RECOVERY, process.env.M8_OWNER, 'DONATION'],
      [process.env.M8_COMPETING, process.env.M8_REQUESTER, 'DONATION'],
    ]) {
      await prisma.listing.create({
        data: { id, ownerId, operationType, title: 'M8-C E2E disposable listing',
          description: 'Trade and recovery integration checks against disposable Catalog PostgreSQL.',
          status: 'APPROVED', availabilityStatus: 'AVAILABLE' },
      });
    }
  } finally { await prisma.$disconnect(); }
})().catch(error => { console.error(error); process.exit(1); });
`;
function seed(owner, requester) {
  execFileSync('docker', [
    'compose', '-f', 'compose.yaml', 'exec', '-T',
    '-e', 'M8_TARGET=' + tradeTarget, '-e', 'M8_OFFER=' + tradeOffer,
    '-e', 'M8_RECOVERY=' + recoveryTarget,
    '-e', 'M8_COMPETING=' + competingTarget,
    '-e', 'M8_OWNER=' + owner.sub,
    '-e', 'M8_REQUESTER=' + requester.sub,
    'catalog-service', 'node', '-',
  ], { input: seedSource, stdio: ['pipe', 'pipe', 'inherit'], timeout: 60_000 });
}

function requestTrade(requester, targetListingId, offeredListingId) {
  return call(gateway, '/api/proposals', {
    method: 'POST', headers: jsonHeaders(requester),
    body: JSON.stringify({
      targetListingId,
      offeredListingId,
      type: 'TRADE_OFFER',
      message: 'Bonjour, je propose cet échange.',
    }),
    expected: 201,
  });
}

async function acceptProposal(owner, id) {
  // Only a Prisma CUID can be interpolated into this fixed local route.
  assert.match(id, /^c[a-z0-9]{24}$/, 'Expected synthetic proposal CUID');
  const endpoint = new URL(gateway);
  endpoint.pathname = '/api/proposals/' + id + '/accept';
  assert.equal(endpoint.hostname, '127.0.0.1');
  assert.equal(endpoint.protocol, 'http:');
  const response = await fetch(endpoint, {
    method: 'POST', headers: jwtHeader(owner), redirect: 'error',
    signal: AbortSignal.timeout(12000),
  });
  return { status: response.status, body: await response.json() };
}

async function listingState(id) {
  return call(catalog, '/internal/listings/' + id, { headers: internal() });
}
async function recent() {
  const data = await call(notification, '/notifications/recent');
  assert.ok(Array.isArray(data));
  return data;
}
async function waitForEvent(id) {
  return poll('event ' + id, async () => {
    const items = (await recent()).filter(item => item.event?.eventId === id);
    return items.length ? items : false;
  });
}

async function publish(event) {
  const response = await call(
    rabbitManagement, '/api/exchanges/%2F/marketplace.events/publish', {
      expected: 200,
      method: 'POST',
      headers: {
        authorization: 'Basic ' + Buffer.from(
          'app:rabbitmq_local_change_me_2026').toString('base64'),
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        properties: { delivery_mode: 2, content_type: 'application/json', message_id: event.eventId },
        routing_key: event.type,
        payload: JSON.stringify(event),
        payload_encoding: 'string',
      }),
    },
  );
  assert.equal(response.routed, true, 'RabbitMQ must route the durable message to Notification');
}

async function run() {
  const requester = await token('demo-user');
  const owner = await token('demo-moderator');
  const other = await token('demo-admin');
  assert.equal(new Set([owner.sub, requester.sub, other.sub]).size, 3);
  seed(owner, requester);

  // FRONT-V2/F4: exercise actual Gateway -> Catalog ADMIN-only route
  // with three distinct Keycloak realm roles, not a mocked JWT.
  await call(gateway, '/api/admin/catalog/summary', { expected: 401 });
  await call(gateway, '/api/admin/catalog/summary', {
    headers: jwtHeader(requester), expected: 403,
  });
  await call(gateway, '/api/admin/catalog/summary', {
    headers: jwtHeader(owner), expected: 403,
  });
  const adminSummary = await call(gateway, '/api/admin/catalog/summary', {
    headers: jwtHeader(other), expected: 200,
  });
  assert.ok(Number.isInteger(adminSummary.total) && adminSummary.total >= 3);
  assert.equal(
    adminSummary.byStatus.pending + adminSummary.byStatus.approved
      + adminSummary.byStatus.rejected,
    adminSummary.total,
    'ADMIN status totals must match persisted Catalog rows',
  );
  assert.equal(
    adminSummary.byOperation.donations + adminSummary.byOperation.trades,
    adminSummary.total,
    'ADMIN DON/TROC totals must match persisted Catalog rows',
  );
  assert.ok(adminSummary.approvedAvailability.available >= 0);
  assert.equal('ownerId' in adminSummary, false);
  await call(gateway, '/api/admin/users', {
    headers: jwtHeader(other), expected: 404,
  });
  say('F4 ADMIN summary: anonymous 401, USER/MODERATOR 403, ADMIN 200, real grouped totals: PASS');

  // Authentication + ownership, including a real 3rd-party JWT (not mocks).
  await call(gateway, '/api/proposals', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ targetListingId: tradeTarget, offeredListingId: tradeOffer, type: 'TRADE_OFFER' }),
    expected: 401,
  });
  await call(gateway, '/api/transactions/me', { expected: 401 });
  await call(gateway, '/api/notifications/me', { expected: 401 });
  await call(gateway, '/api/notifications/recent', { expected: 404 });
  await call(gateway, '/api/transactions/me', {
    headers: { authorization: 'Bearer invalid.jwt.value' }, expected: 401,
  });
  await call(catalog, '/internal/listings/' + tradeTarget, {
    headers: { 'x-internal-service-token': 'wrong' }, expected: 401,
  });
  await call(gateway, '/api/proposals', {
    method: 'POST', headers: jsonHeaders(owner),
    body: JSON.stringify({ targetListingId: tradeTarget, type: 'DONATION_REQUEST' }), expected: 403,
  });
  await call(gateway, '/api/proposals', {
    method: 'POST', headers: jsonHeaders(requester),
    body: JSON.stringify({ targetListingId: tradeTarget, type: 'DONATION_REQUEST' }), expected: 400,
  });
  await call(gateway, '/api/proposals', {
    method: 'POST', headers: jsonHeaders(requester),
    body: JSON.stringify({ targetListingId: tradeTarget, offeredListingId: tradeTarget, type: 'TRADE_OFFER' }),
    expected: 400,
  });
  await call(gateway, '/api/proposals', {
    method: 'POST', headers: jsonHeaders(other),
    body: JSON.stringify({ targetListingId: tradeTarget, offeredListingId: tradeOffer, type: 'TRADE_OFFER' }),
    expected: 403,
  });
  say('Real Keycloak JWT + invalid/unauthenticated + ownership 400/401/403: PASS');

  const proposal = await requestTrade(requester, tradeTarget, tradeOffer);
  assert.equal(proposal.type, 'TRADE_OFFER');
  assert.equal(proposal.status, 'PENDING');
  assert.equal(proposal.requesterId, requester.sub);

  const requesterConversations = await call(gateway, '/api/conversations', {
    headers: jwtHeader(requester),
  });
  const conversation = requesterConversations.find(
    item => item.proposalId === proposal.id,
  );
  assert.ok(conversation, 'Requester must see the proposal conversation');
  assert.equal(conversation.ownerId, owner.sub);
  assert.equal(conversation.requesterId, requester.sub);

  const ownerConversations = await call(gateway, '/api/conversations', {
    headers: jwtHeader(owner),
  });
  assert.ok(
    ownerConversations.some(item => item.id === conversation.id),
    'Owner must see the same conversation',
  );

  await call(gateway, '/api/conversations/' + conversation.id + '/messages', {
    headers: jwtHeader(other),
    expected: 404,
  });

  const initialMessages = await call(
    gateway,
    '/api/conversations/' + conversation.id + '/messages',
    { headers: jwtHeader(owner) },
  );
  assert.equal(initialMessages.length, 1);
  assert.equal(initialMessages[0].senderId, requester.sub);
  assert.equal(initialMessages[0].body, 'Bonjour, je propose cet échange.');

  const reply = await call(
    gateway,
    '/api/conversations/' + conversation.id + '/messages',
    {
      method: 'POST',
      headers: jsonHeaders(owner),
      body: JSON.stringify({ body: 'Entendu, poursuivons cet échange.' }),
      expected: 201,
    },
  );
  assert.equal(reply.senderId, owner.sub);

  await call(
    gateway,
    '/api/conversations/' + conversation.id + '/messages',
    {
      method: 'POST',
      headers: jsonHeaders(other),
      body: JSON.stringify({ body: 'Je ne dois pas entrer ici.' }),
      expected: 404,
    },
  );

  const read = await call(
    gateway,
    '/api/conversations/' + conversation.id + '/read',
    {
      method: 'POST',
      headers: jwtHeader(requester),
      expected: 201,
    },
  );
  assert.equal(read.updated, 1);
  say('Private conversation E2E: requester/owner 200, third-party 404, message + read receipt: PASS');
  await call(gateway, '/api/proposals/' + proposal.id + '/accept', {
    method: 'POST', headers: jwtHeader(other), expected: 403,
  });
  await call(gateway, '/api/proposals/' + proposal.id + '/accept', {
    method: 'POST', headers: jwtHeader(requester), expected: 403,
  });
  const transaction = await verifyConcurrentAcceptance({
    owner, requester, proposal,
    read: (actor, route) => call(gateway, route, { headers: jwtHeader(actor) }),
    accept: id => acceptProposal(owner, id),
  });
  say('J00.4 concurrent same-proposal acceptance: one 201, one 409, one persisted transaction: PASS');
  assert.equal(transaction.ownerId, owner.sub);
  assert.equal(transaction.requesterId, requester.sub);
  assert.equal(transaction.status, 'IN_PROGRESS');
  assert.equal((await listingState(tradeTarget)).availabilityStatus, 'RESERVED');
  assert.equal((await listingState(tradeOffer)).availabilityStatus, 'RESERVED');
  await call(gateway, '/api/proposals/' + proposal.id + '/accept', {
    method: 'POST', headers: jwtHeader(owner), expected: 409,
  });
  await call(gateway, '/api/transactions/' + transaction.id + '/confirm', {
    method: 'POST', headers: jwtHeader(other), expected: 403,
  });
  const first = await call(gateway, '/api/transactions/' + transaction.id + '/confirm', {
    method: 'POST', headers: jwtHeader(requester), expected: 201,
  });
  assert.equal(first.status, 'IN_PROGRESS');
  const second = await call(gateway, '/api/transactions/' + transaction.id + '/confirm', {
    method: 'POST', headers: jwtHeader(owner), expected: 201,
  });
  assert.equal(second.status, 'COMPLETED');
  assert.equal((await listingState(tradeTarget)).availabilityStatus, 'COMPLETED');
  assert.equal((await listingState(tradeOffer)).availabilityStatus, 'COMPLETED');
  await call(gateway, '/api/transactions/' + transaction.id + '/confirm', {
    method: 'POST', headers: jwtHeader(owner), expected: 409,
  });
  say('Real TROC E2E: 2 owners / 2 reserved listings / 2 confirmations / COMPLETED / replay 409: PASS');

  const events = await poll('three TROC RabbitMQ events', async () => {
    const entries = (await recent()).filter(item => item.event?.data?.targetListingId === tradeTarget);
    return new Set(entries.map(item => item.event?.type)).size === 3 ? entries : false;
  });
  assert.deepEqual(
    new Set(events.map(item => item.event.type)),
    new Set(['proposal.created', 'proposal.accepted', 'transaction.completed']),
  );
  assert.equal(new Set(events.map(item => item.event.eventId)).size, 3);

  const ownerInbox = await call(gateway, '/api/notifications/me', {
    headers: jwtHeader(owner),
  });
  const requesterInbox = await call(gateway, '/api/notifications/me', {
    headers: jwtHeader(requester),
  });
  const unrelatedInbox = await call(gateway, '/api/notifications/me', {
    headers: jwtHeader(other),
  });
  const forTarget = items =>
    items.filter(item => item.event?.data?.targetListingId === tradeTarget);
  assert.deepEqual(
    new Set(forTarget(ownerInbox).map(item => item.event.type)),
    new Set(['proposal.created', 'transaction.completed']),
  );
  assert.deepEqual(
    new Set(forTarget(requesterInbox).map(item => item.event.type)),
    new Set(['proposal.accepted', 'transaction.completed']),
  );
  assert.equal(forTarget(unrelatedInbox).length, 0);
  say('Notification JWT inbox is isolated for owner/requester/third party: PASS');
  say('TROC RabbitMQ 3 unique actual notifications: PASS');

  // Real duplicate delivery to the same queue while Notification is alive.
  const duplicateEvent = {
    ...events.find(item => item.event.type === 'proposal.created').event,
    eventId: randomUUID(),
    occurredAt: new Date().toISOString(),
  };
  await publish(duplicateEvent);
  await publish(duplicateEvent);
  await waitForEvent(duplicateEvent.eventId);
  await delay(700);
  assert.equal((await recent()).filter(item => item.event?.eventId === duplicateEvent.eventId).length, 1,
    'Notification must not display an event twice while in one process');
  say('RabbitMQ real duplicate eventId published twice -> Notification records once: PASS');

  // Stop consumer, enqueue a persistent message, restart consumer, require delivery.
  const recoveryEvent = {
    ...duplicateEvent,
    eventId: randomUUID(),
    occurredAt: new Date().toISOString(),
    data: { ...duplicateEvent.data, targetListingId: recoveryTarget },
  };
  compose('stop', 'notification-service');
  await publish(recoveryEvent);
  compose('start', 'notification-service');
  await poll('Notification health after restart', async () => {
    const r = await fetch(notification + '/health/ready', { signal: AbortSignal.timeout(2000) });
    return r.ok;
  }, 50);
  await waitForEvent(recoveryEvent.eventId);
  assert.equal((await recent()).filter(item => item.event?.eventId === recoveryEvent.eventId).length, 1);
  say('Notification outage + queued persistent RabbitMQ message + recovery: PASS');

  // Replay the SAME ID that existed before the container restart. The
  // persistent inbox must suppress it, unlike the old in-memory Set.
  await publish(duplicateEvent);
  await delay(900);
  assert.equal((await recent()).filter(item => item.event?.eventId === duplicateEvent.eventId).length, 1);
  say('Durable eventId dedup survives Notification container restart: PASS');

  // Two real Notification consumers share the same queue and Postgres unique
  // index. The second replica has no published host port (Compose run), but
  // its private HTTP API must expose the same durable 50-event inbox.
  const replicaName = 'm8-notification-replica-' + randomUUID().slice(0, 8);
  try {
    execFileSync('docker', ['compose', '-f', 'compose.yaml', 'run',
      '--no-deps', '-d', '--name', replicaName, 'notification-service'], {
      timeout: 90_000, stdio: ['ignore', 'pipe', 'pipe'],
    });
    await poll('second Notification replica health', async () => {
      const result = execFileSync('docker', ['exec', replicaName, 'node', '-e',
        "fetch('http://127.0.0.1:3103/health/ready').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"], {
        timeout: 6000, stdio: ['ignore', 'pipe', 'pipe'],
      });
      return result !== undefined;
    }, 30);
    const sharedEvent = {
      ...duplicateEvent, eventId: randomUUID(), occurredAt: new Date().toISOString(),
    };
    await Promise.all([publish(sharedEvent), publish(sharedEvent), publish(sharedEvent)]);
    await waitForEvent(sharedEvent.eventId);
    await delay(800);
    assert.equal((await recent()).filter(item => item.event?.eventId === sharedEvent.eventId).length, 1);
    const replicaSeen = execFileSync('docker', ['exec', '-e', 'TEST_EVENT_ID=' + sharedEvent.eventId, replicaName, 'node', '-e',
      "fetch('http://127.0.0.1:3103/notifications/recent').then(r=>r.json()).then(a=>{const n=a.filter(x=>x.event?.eventId===process.env.TEST_EVENT_ID).length; if(n!==1)process.exit(1)}).catch(()=>process.exit(1))"], {
      timeout: 7000, encoding: 'utf8', env: { ...process.env, TEST_EVENT_ID: sharedEvent.eventId },
    });
    assert.equal(typeof replicaSeen, 'string');
    // Seeing the same HTTP inbox is NOT proof that both consumers received
    // AMQP deliveries: force a batch of unique messages and require each
    // container's OWN logs to prove it persisted at least one distinct ID.
    const primaryId = compose('ps', '-q', 'notification-service').trim();
    assert.ok(primaryId, 'Primary Notification container must be running');
    const competing = Array.from({ length: 20 }, () => ({
      ...duplicateEvent,
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
    }));
    await Promise.all(competing.map(event => publish(event)));
    const ids = new Set(competing.map(event => event.eventId));
    await poll('all competing consumer deliveries persisted exactly once', async () => {
      const entries = (await recent()).filter(item => ids.has(item.event?.eventId));
      return entries.length === ids.size && new Set(entries.map(item => item.event.eventId)).size === ids.size
        ? true : false;
    }, 60);
    const deliveryProof = await poll('each replica persists a distinct RabbitMQ delivery', () => {
      const primaryLogs = execFileSync('docker', ['logs', primaryId], {
        encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'],
      });
      const replicaLogs = execFileSync('docker', ['logs', replicaName], {
        encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'],
      });
      const handled = logs => competing.filter(event =>
        logs.includes('Notification persisted: ' + event.type + ' (' + event.eventId + ')')
      ).map(event => event.eventId);
      const first = handled(primaryLogs);
      const second = handled(replicaLogs);
      return first.length > 0 && second.length > 0 && first.every(id => !second.includes(id))
        ? { first: first.length, second: second.length } : false;
    }, 40);
    assert.ok(deliveryProof.first > 0 && deliveryProof.second > 0);
    say('Two competing Notification replicas each persisted real RabbitMQ deliveries; shared inbox unique per eventId: PASS');
  } finally {
    try {
      execFileSync('docker', ['rm', '-f', replicaName], {
        timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch { /* container may have failed to start */ }
  }

  // Real synchronous dependency failure must not accept a phantom proposal.
  compose('stop', 'catalog-service');
  await call(gateway, '/api/proposals', {
    method: 'POST', headers: jsonHeaders(requester),
    body: JSON.stringify({ targetListingId: recoveryTarget, type: 'DONATION_REQUEST' }),
    expected: 502,
  });
  compose('start', 'catalog-service');
  await poll('Catalog ready after restart', async () => {
    const r = await fetch(catalog + '/health/ready', { signal: AbortSignal.timeout(2000) });
    return r.ok;
  }, 55);
  const recoveredProposal = await call(gateway, '/api/proposals', {
    method: 'POST', headers: jsonHeaders(requester),
    body: JSON.stringify({ targetListingId: recoveryTarget, type: 'DONATION_REQUEST' }),
    expected: 201,
  });
  assert.equal(recoveredProposal.targetListingId, recoveryTarget);
  say('Catalog outage -> HTTP 502; recovery -> authorized proposal succeeds: PASS');

  // Keep the browser suite's demo-user proposal quota unchanged: this actor
  // owns the separate donation while the other two actors submit requests.
  const competingOwner = requester;
  const requesters = [owner, other];
  const proposals = await Promise.all(requesters.map(actor=>call(gateway, '/api/proposals', {
    method: 'POST', headers: jsonHeaders(actor),
    body: JSON.stringify({ targetListingId: competingTarget, type: 'DONATION_REQUEST' }),
    expected: 201,
  })));
  const race = await verifyCompetingAcceptance({
    owner: competingOwner, requesters, proposals, listingState,
    accept: id => acceptProposal(competingOwner, id),
    read: (actor, route) => call(gateway, route, { headers: jwtHeader(actor) }),
  });
  await poll('competing donation acceptance and auto-rejection', async () =>
    verifyCompetingEvents(await recent(), race, competingOwner));
  say('J00.4 competing donation proposals: one 201/one 409, ACCEPTED/REJECTED, one transaction, RESERVED, events: PASS');

  const winner = requesters.find(actor=>actor.sub===race.winner.requesterId);
  const loser = requesters.find(actor=>actor.sub===race.loser.requesterId);
  const confirmDonation = async (actor,id) => {
    // The existing call helper enforces HTTP 201 and a bounded request timeout.
    assert.match(id, /^c[a-z0-9]{24}$/, 'Expected synthetic transaction CUID');
    const body = await call(gateway, '/api/transactions/' + id + '/confirm', {
      method: 'POST', headers: jwtHeader(actor), expected: 201, redirect: 'error',
    });
    return { status: 201, body };
  };
  await call(gateway, '/api/transactions/' + race.transaction.id + '/confirm', {
    method: 'POST', headers: jwtHeader(loser), expected: 403,
  });
  const completed = await verifyConcurrentConfirmation({
    owner: competingOwner, winner, loser, transaction: race.transaction, listingState,
    confirm: confirmDonation,
    read: (actor,route) => call(gateway, route, { headers: jwtHeader(actor) }),
  });
  for (const actor of [competingOwner,winner]) {
    await call(gateway, '/api/transactions/' + completed.id + '/confirm', {
      method: 'POST', headers: jwtHeader(actor), expected: 409,
    });
  }
  await poll('competing DON completion notification',async () =>
    verifySingleCompletionEvent(await recent(),completed));
  await delay(700);
  assert.equal(verifySingleCompletionEvent(await recent(),completed),true);
  say('J00.4 simultaneous DON confirmations: two 201, COMPLETED, timestamps persisted, loser isolated, one completion event, replay 409: PASS');

  const beforeRestartSub = owner.sub;
  compose('restart', 'keycloak');
  await poll('Keycloak OIDC after restart', async () => {
    const r = await fetch(keycloak + '/realms/projet-indiv26/.well-known/openid-configuration', {
      signal: AbortSignal.timeout(2000),
    });
    return r.ok;
  }, 75);
  const ownerAfter = await token('demo-moderator');
  assert.equal(ownerAfter.sub, beforeRestartSub);
  await call(gateway, '/api/transactions/me', { headers: jwtHeader(ownerAfter) });
  say('Keycloak container restart: JWT sub and authenticated API access preserved: PASS');
  say('M8-C E2E/security/resilience: PASS (scoped to disposable Compose)');
}
run().catch(error => {
  console.error('[M8-C FAIL]', error);
  process.exitCode = 1;
});
