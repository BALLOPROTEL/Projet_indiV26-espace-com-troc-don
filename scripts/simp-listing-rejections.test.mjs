import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyListingRejections } from './simp-listing-rejections.mjs';

const id = 'negative-test';
const route = '/api/listings/' + id;
const mod = '/api/moderation/listings/' + id;
const queue = '/api/moderation/listings?status=PENDING';
const initial = { id, status: 'PENDING', updatedAt: '2026-01-01T00:00:00.000Z', images: [] };
const revised = { ...initial, updatedAt: '2026-01-01T00:00:01.000Z' };
const rejected = { ...revised, status: 'REJECTED', moderationReason: 'Description requires additional information.' };

function fixture(override) {
  const calls = [];
  let listing = initial;
  const http = async (path, options = {}) => {
    const method = options.method ?? 'GET';
    const status = options.status ?? 200;
    calls.push({ path, method, status, ...options });
    const result = override?.(path, method, status, listing);
    if (result !== undefined) return result;
    if (status >= 400) return {};
    if (path === '/api/listings' && method === 'POST') return initial;
    if (path === '/api/listings/me' || path === queue) return [listing];
    if (path === route && method === 'PATCH') { listing = revised; return listing; }
    if (path === mod + '/reject') { listing = rejected; return listing; }
    if (path === mod + '/decisions?limit=1') return [{ id: 'decision-1', listingId: id, action: 'REJECT', beforeState: 'PENDING', afterState: 'REJECTED', reasonText: rejected.moderationReason, reviewedUpdatedAt: revised.updatedAt, actorId: 'moderator-sub', occurredAt: revised.updatedAt }];
    if (path === '/api/listings') return [];
    throw new Error('Unexpected successful test request: ' + path);
  };
  return { calls, input: { http, owner: 'owner-fixture', moderator: 'moderator-fixture', picture: color => Buffer.from([color]), suffix: 'unit' } };
}

test('replays negative HTTP contracts, followed by a persisted private rejection', async () => {
  const { calls, input } = fixture();
  await verifyListingRejections(input);
  assert.deepEqual(calls.slice(0, 4).map(c => [c.method, c.status, c.auth]), [
    ['POST', 401, undefined], ['POST', 400, input.owner], ['POST', 400, input.owner], ['POST', 201, input.owner],
  ]);
  assert.equal(calls[1].body.unexpected, true);
  assert.equal(calls[2].body.operationType, 'INVALID');
  const uploads = calls.filter(c => c.method === 'PUT');
  assert.deepEqual(uploads.map(c => [c.path, c.status, c.auth, c.body.getAll('images').length]), [
    [route + '/images', 400, input.owner, 4], [route + '/images', 400, input.owner, 5],
  ]);
  assert.equal(await uploads[1].body.getAll('images')[0].text(), 'not-an-image-0');
  const moderation = calls.filter(c => c.method === 'POST' && c.path.startsWith(mod + '/'));
  assert.deepEqual(moderation.map(c => [c.path, c.status, c.auth, c.body.reviewedUpdatedAt]), [
    [mod + '/approve', 409, input.moderator, initial.updatedAt],
    [mod + '/reject', 409, input.moderator, initial.updatedAt],
    [mod + '/reject', 200, input.moderator, revised.updatedAt],
  ]);
  assert.ok(calls.some(c => c.path === route && c.status === 404));
  const audit = calls.filter(c => c.path.startsWith(mod + '/decisions'));
  assert.deepEqual(audit.map(c => [c.status, c.auth]), [[401, undefined], [403, input.owner], ...Array.from({ length: 4 }, () => [400, input.moderator]), [200, input.moderator]]);
});

test('rejects invalid upload metadata, stale edits, and public leakage', async () => {
  const cases = [
    [(path) => path === mod + '/decisions?limit=1' ? [] : undefined, /Only the persisted moderation decision/],
    [(path, method, status, listing) => path === '/api/listings/me' && listing === initial ? [{ ...initial, images: [{ id: 'unexpected' }] }] : undefined, /Invalid upload must not persist/],
    [(path, method) => path === route && method === 'PATCH' ? initial : undefined, /Owner edit must change reviewed revision/],
    [(path, method) => path === '/api/listings' && method === 'GET' ? [rejected] : undefined, /Rejected listing must remain private/],
  ];
  for (const [override, message] of cases) {
    await assert.rejects(verifyListingRejections(fixture(override).input), message);
  }
});
