import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyListingRejections, verifyPublicationBoundaries } from './simp-listing-rejections.mjs';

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


function boundaryFixture(override) {
  const calls = [];
  const rows = new Map();
  const bytes = new Map();
  const owner = 'boundary-owner';
  const moderator = 'boundary-moderator';
  const http = async (path, opts = {}) => {
    const method = opts.method ?? 'GET';
    const status = opts.status ?? 200;
    calls.push({ path, method, status, ...opts });
    const overridden = override?.(path, opts, rows);
    if (overridden !== undefined) return overridden;
    if (status >= 400) return {};
    if (path === '/api/listings/me') return structuredClone([...rows.values()]);
    if (path === '/api/listings' && method === 'POST') {
      const row = { id: 'listing-' + rows.size, status: 'PENDING', operationType: opts.body.operationType,
        updatedAt: '2026-12-11T00:00:00Z', images: [], tradeWishes: opts.body.tradeWishes.map(label => ({ label })) };
      rows.set(row.id, row);
      return structuredClone(row);
    }
    const match = path.match(/\/listings\/([^/]+)/);
    const row = rows.get(match?.[1]);
    assert.ok(row, 'Unexpected fixture route: ' + path);
    if (method === 'PUT') {
      row.updatedAt = '2026-12-11T00:00:01Z';
      const files = opts.body.getAll('images');
      row.images = await Promise.all(files.map(async (file, position) => {
        const id = row.id + '-image-' + position;
        bytes.set(id, Buffer.from(await file.arrayBuffer()));
        return { id, position };
      }));
      return structuredClone(row.images);
    }
    if (path.endsWith('/approve')) {
      assert.equal(opts.body.reviewedUpdatedAt, row.updatedAt);
      row.status = 'APPROVED';
      return structuredClone(row);
    }
    if (opts.binary) return { bytes: bytes.get(path.split('/')[5]) };
    return structuredClone(row);
  };
  return { calls, rows, input: { http, owner, moderator, picture: color => Buffer.from([color]), suffix: 'unit' } };
}

test('DON and TROC boundary recipe checks invalid creation, eight images, exact wishes, byte preservation and ownership', async () => {
  const { calls, rows, input } = boundaryFixture();
  await verifyPublicationBoundaries(input);
  const creations = calls.filter(c => c.method === 'POST' && c.path === '/api/listings');
  assert.deepEqual(creations.map(c => [c.status, c.body.tradeWishes.length]), [[400, 1], [400, 4], [400, 5], [400, 11], [201, 0], [201, 10]]);
  const uploads = calls.filter(c => c.method === 'PUT');
  assert.deepEqual(uploads.map(c => [c.auth, c.status, c.body.getAll('images').length]), Array.from({ length: 2 }, () => [
    [input.moderator, 403, 8], [input.owner, 200, 8], [input.owner, 400, 4], [input.owner, 400, 9], [input.owner, 409, 8],
  ]).flat());
  assert.equal(calls.filter(c => c.binary).length, 32);
  assert.deepEqual([...rows.values()].map(row => [row.status, row.images.length, row.tradeWishes.length]), [['APPROVED', 8, 0], ['APPROVED', 8, 10]]);
});

test('boundary recipe detects invalid mutations, missing persisted row and corrupted image bytes', async () => {
  const cases = [
    [(path, opts, rows) => { if (path === '/api/listings' && opts.status === 400) rows.set('unexpected', { id: 'unexpected' }); }, /Invalid creation mutated/],
    [(path, opts, rows) => { if (opts.method === 'PUT' && opts.status === 403) rows.clear(); }, /Boundary listing must persist/],
    [(path, opts) => opts.binary ? { bytes: Buffer.from('corrupt') } : undefined, /Invalid upload changed stored bytes/],
  ];
  for (const [override, message] of cases) await assert.rejects(verifyPublicationBoundaries(boundaryFixture(override).input), message);
});
