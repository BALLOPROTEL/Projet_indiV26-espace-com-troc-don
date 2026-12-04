import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyBusinessRbac } from './simp-business-rbac.mjs';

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
