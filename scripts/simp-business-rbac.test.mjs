import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyBusinessRbac, verifyModerationAuditRbac } from './simp-business-rbac.mjs';

const requester = { subject: 'user', value: 'user' };
const owner = { subject: 'moderator', value: 'moderator' };
const admin = { subject: 'admin', value: 'admin' };
const seededIds = ['first', 'second'];
const owned = seededIds.map(id => ({ id, ownerId: owner.subject }));

function fixture({ override } = {}) {
  const calls = [];
  const request = async (route, options, status) => {
    const actor = options.headers?.authorization?.replace('Bearer ', '') ?? 'anonymous';
    calls.push([route, actor, status]);
    if (override) {
      const result = override(route, actor, status);
      if (result !== undefined) return result;
    }
    return route === '/api/listings/me' && actor === owner.value ? owned : [];
  };
  return { calls, input: { request, requester, owner, admin, seededIds } };
}

test('business RBAC covers actual routes, roles and seeded ownership', async () => {
  const { calls, input } = fixture();
  await verifyBusinessRbac(input);
  const routes = ['/api/listings/me', '/api/moderation/listings', '/api/admin/products'];
  for (const route of routes) {
    for (const actor of ['anonymous', 'invalid-test-token']) {
      assert.ok(calls.some(call => call[0] === route && call[1] === actor && call[2] === 401));
    }
  }
  for (const actor of ['user', 'moderator', 'admin']) {
    assert.ok(calls.some(call => call[0] === routes[0] && call[1] === actor && call[2] === 200));
    assert.ok(calls.some(call => call[0] === routes[1] && call[1] === actor && call[2] === (actor === 'user' ? 403 : 200)));
    assert.ok(calls.some(call => call[0] === routes[2] && call[1] === actor && call[2] === (actor === 'admin' ? 200 : 403)));
  }
  assert.equal(calls.length, 15);
});

test('rejects empty fixtures and duplicate identities', async () => {
  const { calls, input } = fixture();
  await assert.rejects(verifyBusinessRbac({ ...input, seededIds: [] }), /Nonempty seeded IDs/);
  await assert.rejects(verifyBusinessRbac({ ...input, admin: owner }));
  assert.equal(calls.length, 0);
});

test('rejects a vacuous or incomplete owner result', async () => {
  for (const result of [[], [owned[0]]]) {
    const { input } = fixture({ override: (route, actor) =>
      route === '/api/listings/me' && actor === owner.value ? result : undefined });
    await assert.rejects(verifyBusinessRbac(input), /Seeded owner listings missing/);
  }
});

test('rejects foreign data even if owner labels are altered', async () => {
  for (const listing of [owned[0], { ...owned[0], ownerId: requester.subject }]) {
    const { input } = fixture({ override: (route, actor) =>
      route === '/api/listings/me' && actor === requester.value ? [listing] : undefined });
    await assert.rejects(verifyBusinessRbac(input), /Foreign listing returned|Seeded foreign listing returned/);
  }
});

test('rejects invalid response contracts and failed HTTP checks', async () => {
  for (const route of ['/api/listings/me', '/api/moderation/listings', '/api/admin/products']) {
    const { input } = fixture({ override: (path, actor, status) => path === route && status === 200 ? {} : undefined });
    await assert.rejects(verifyBusinessRbac(input), /must be an array/);
  }
  const { input } = fixture();
  await assert.rejects(verifyBusinessRbac({ ...input, request: async () => { throw new Error('HTTP mismatch'); } }), /HTTP mismatch/);
});


function auditFixture(override) {
  const calls = [];
  const created = { id: 'audit-fixture', ownerId: requester.subject, status: 'PENDING', updatedAt: '2026-12-12T00:00:00Z' };
  let listing = created;
  let decisions = [];
  const route = '/api/moderation/listings/' + created.id;
  const request = async (path, options, status) => {
    const actor = options.headers?.authorization?.replace('Bearer ', '') ?? 'anonymous';
    const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ path, actor, status, body });
    const overridden = override?.(path, actor, status);
    if (overridden !== undefined) return overridden;
    if (status === 400 && body?.actorId) return { message: ['property actorId should not exist'] };
    if (status >= 400) return {};
    if (path === '/api/listings') return created;
    if (path === '/api/listings/me') return [listing];
    if (path === route + '/reject') {
      listing = { ...created, status: 'REJECTED' };
      decisions = [{ id: 'decision-1', actorId: actor, listingId: created.id, action: 'REJECT', reasonText: body.reason, reviewedUpdatedAt: body.reviewedUpdatedAt }];
      return listing;
    }
    if (path === route + '/decisions') return decisions;
    return [];
  };
  return { calls, route, input: { request, requester, owner, admin, seededIds, suffix: 'unit' } };
}

test('audit recipe verifies forged identity, blank reason, exact authenticated actor and isolation', async () => {
  const { calls, route, input } = auditFixture();
  await verifyModerationAuditRbac(input);
  const rejected = calls.filter(c => c.path === route + '/reject');
  assert.deepEqual(rejected.map(c => [c.actor,c.status]), [['user',403],['moderator',400],['moderator',400],['moderator',200]]);
  assert.equal(rejected[1].body.actorId, admin.subject);
  assert.equal(rejected[2].body.reason, '   ');
  assert.ok(calls.some(c=>c.path===route+'/approve'&&c.status===400&&c.body.actorId===admin.subject));
  assert.ok(calls.some(c=>c.path===route+'/decisions'&&c.actor==='admin'&&c.status===200));
});
test('audit recipe detects a missing owner row, invalid mutation and leaked object history', async () => {
  for (const [override, message] of [
    [(path,actor,status)=>path.endsWith('/approve')&&status===400?{message:'Missing images'}:undefined,/must identify the forbidden actorId field/],
    [(path)=>path==='/api/listings/me'?[]:undefined,/Missing owner fixture/],
    [(path)=>path==='/api/listings/me'?[{id:'audit-fixture',status:'REJECTED'}]:undefined,/Invalid moderation changed listing/],
    [(path)=>path==='/api/moderation/listings/first/decisions'?[{listingId:'audit-fixture'}]:undefined,/Audit object isolation failed/],
  ]) await assert.rejects(verifyModerationAuditRbac(auditFixture(override).input),message);
});
