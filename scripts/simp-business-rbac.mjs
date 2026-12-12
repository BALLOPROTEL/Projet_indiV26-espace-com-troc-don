import assert from 'node:assert/strict';

export async function verifyBusinessRbac({ request, requester, owner, admin, seededIds }) {
  assert.ok(Array.isArray(seededIds) && seededIds.length > 0, 'Nonempty seeded IDs required');
  assert.equal(new Set([requester.subject, owner.subject, admin.subject]).size, 3);
  const headers = actor => ({ authorization: 'Bearer ' + actor.value });
  const mineRoute = '/api/listings/me';
  const moderation = '/api/moderation/listings';
  const products = '/api/admin/products';
  for (const route of [mineRoute, moderation, products]) {
    await request(route, {}, 401);
    await request(route, { headers: { authorization: 'Bearer invalid-test-token' } }, 401);
  }
  for (const actor of [requester, owner, admin]) {
    const mine = await request(mineRoute, { headers: headers(actor) }, 200);
    assert.ok(Array.isArray(mine), 'Own listings must be an array');
    assert.ok(mine.every(listing => listing.ownerId === actor.subject), 'Foreign listing returned');
    const ids = new Set(mine.map(listing => listing.id));
    if (actor === owner) {
      assert.ok(seededIds.every(id => ids.has(id)), 'Seeded owner listings missing');
    } else {
      assert.ok(seededIds.every(id => !ids.has(id)), 'Seeded foreign listing returned');
    }
  }
  await request(moderation, { headers: headers(requester) }, 403);
  for (const actor of [owner, admin]) {
    const listings = await request(moderation, { headers: headers(actor) }, 200);
    assert.ok(Array.isArray(listings), 'Moderation listings must be an array');
  }
  for (const actor of [requester, owner]) {
    await request(products, { headers: headers(actor) }, 403);
  }
  const adminProducts = await request(products, { headers: headers(admin) }, 200);
  assert.ok(Array.isArray(adminProducts), 'Admin products must be an array');
}


// Actual Gateway/JWT proof for the residual US03-CA04 audit contract.
// Call only from the existing disposable M8 fixture.
export async function verifyModerationAuditRbac({ request, requester, owner, admin, seededIds, suffix }) {
  const headers = actor => ({ authorization: 'Bearer ' + actor.value });
  const post = (route, actor, data, status) => request(route, {
    method: 'POST', headers: { ...headers(actor), 'content-type': 'application/json' },
    body: JSON.stringify(data),
  }, status);
  const created = await post('/api/listings', requester, {
    title: 'J05 audit proof ' + suffix,
    description: 'Disposable moderation audit HTTP fixture.',
    operationType: 'DONATION',
  }, 201);
  assert.equal(created.ownerId, requester.subject);
  assert.equal(created.status, 'PENDING');
  const route = '/api/moderation/listings/' + created.id;
  const audit = route + '/decisions';
  const readAudit = actor => request(audit, { headers: headers(actor) }, 200);
  const readOwned = async () => {
    const row = (await request('/api/listings/me', { headers: headers(requester) }, 200)).find(x => x.id === created.id);
    assert.ok(row, 'Missing owner fixture');
    return row;
  };
  await request(audit, {}, 401);
  await request(audit, { headers: { authorization: 'Bearer invalid-test-token' } }, 401);
  await request(audit, { headers: headers(requester) }, 403);
  assert.deepEqual(await readAudit(admin), []);
  const reviewedUpdatedAt = created.updatedAt;
  const reason = 'Synthetic reason for rejection.';
  await post(route + '/reject', requester, { reviewedUpdatedAt, reason }, 403);
  for (const [action, payload] of [['reject', { reviewedUpdatedAt, reason }], ['approve', { reviewedUpdatedAt }]]) {
    const refused = await post(route + '/' + action, owner, { ...payload, actorId: admin.subject }, 400);
    // A generic 400 is insufficient: this draft also lacks publication images.
    assert.ok(Array.isArray(refused?.message) && refused.message.includes('property actorId should not exist'),
      'HTTP rejection must identify the forbidden actorId field: ' + action);
  }
  await post(route + '/reject', owner, { reviewedUpdatedAt, reason: '   ' }, 400);
  assert.deepEqual(await readOwned(), created, 'Invalid moderation changed listing');
  assert.deepEqual(await readAudit(owner), [], 'Invalid moderation created audit records');

  const rejected = await post(route + '/reject', owner, { reviewedUpdatedAt, reason }, 200);
  assert.equal(rejected.status, 'REJECTED');
  const rows = await readAudit(owner);
  assert.equal(rows.length, 1);
  const decision = rows[0];
  assert.equal(decision.actorId, owner.subject);
  assert.equal(decision.listingId, created.id);
  assert.equal(decision.action, 'REJECT');
  assert.equal(decision.reasonText, reason);
  assert.equal(decision.reviewedUpdatedAt, reviewedUpdatedAt);
  assert.deepEqual(await readAudit(admin), rows, 'ADMIN audit differs from moderator');
  const unrelated = await request('/api/moderation/listings/' + seededIds[0] + '/decisions', { headers: headers(admin) }, 200);
  assert.ok(Array.isArray(unrelated) && unrelated.every(row => row.listingId === seededIds[0]), 'Audit object isolation failed');
  assert.ok(!unrelated.some(row => row.id === decision.id), 'Audit leaked across listings');
  const stored = await readOwned();
  assert.ok(!Object.hasOwn(stored, 'actorId') && !Object.hasOwn(stored, 'moderationDecisions'));
  await request('/api/listings/' + created.id, {}, 404);
}
