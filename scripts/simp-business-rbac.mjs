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
