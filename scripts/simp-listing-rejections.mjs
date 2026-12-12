import assert from 'node:assert/strict';

export async function verifyListingRejections({ http, owner, moderator, picture, suffix }) {
  const title = 'SIMP-03 negative listing ' + suffix;
  const body = { title, description: 'Disposable listing for HTTP contract validation.', operationType: 'DONATION' };
  await http('/api/listings', { method: 'POST', status: 401, body });
  await http('/api/listings', {
    method: 'POST', auth: owner, status: 400, body: { ...body, unexpected: true },
  });
  await http('/api/listings', {
    method: 'POST', auth: owner, status: 400, body: { ...body, operationType: 'INVALID' },
  });
  const created = await http('/api/listings', { method: 'POST', auth: owner, status: 201, body });
  assert.equal(created.status, 'PENDING');
  assert.equal(created.images.length, 0);
  const route = '/api/listings/' + created.id;
  const moderation = '/api/moderation/listings/' + created.id;
  const short = new FormData();
  const fake = new FormData();
  for (let i = 0; i < 4; i++) {
    short.append('images', new Blob([picture(20 + i)], { type: 'image/png' }), 'short-' + i + '.png');
  }
  for (let i = 0; i < 5; i++) {
    fake.append('images', new Blob(['not-an-image-' + i], { type: 'image/png' }), 'fake-' + i + '.png');
  }
  for (const data of [short, fake]) {
    await http(route + '/images', { method: 'PUT', auth: owner, status: 400, body: data });
    const mine = await http('/api/listings/me', { auth: owner });
    const pending = mine.find(x => x.id === created.id);
    assert.ok(pending, 'Pending listing must persist after invalid upload');
    assert.equal(pending.status, 'PENDING');
    assert.equal(pending.images.length, 0, 'Invalid upload must not persist image metadata');
  }

  const queue = await http('/api/moderation/listings?status=PENDING', { auth: moderator });
  const reviewed = queue.find(x => x.id === created.id);
  assert.ok(reviewed, 'Moderator must see pending listing');
  const updated = await http(route, {
    method: 'PATCH', auth: owner, body: { description: 'Description revised after moderation review.' },
  });
  assert.notEqual(updated.updatedAt, reviewed.updatedAt, 'Owner edit must change reviewed revision');
  const reason = 'Description requires additional information.';
  await http(moderation + '/approve', {
    method: 'POST', auth: moderator, status: 409, body: { reviewedUpdatedAt: reviewed.updatedAt },
  });
  await http(moderation + '/reject', {
    method: 'POST', auth: moderator, status: 409, body: { reviewedUpdatedAt: reviewed.updatedAt, reason },
  });
  const pendingQueue = await http('/api/moderation/listings?status=PENDING', { auth: moderator });
  assert.equal(pendingQueue.find(x => x.id === created.id)?.updatedAt, updated.updatedAt);
  const rejected = await http(moderation + '/reject', {
    method: 'POST', auth: moderator, body: { reviewedUpdatedAt: updated.updatedAt, reason },
  });
  assert.equal(rejected.status, 'REJECTED');
  assert.equal(rejected.moderationReason, reason);
  const owned = await http('/api/listings/me', { auth: owner });
  const stored = owned.find(x => x.id === created.id);
  assert.equal(stored?.status, 'REJECTED');
  assert.equal(stored.moderationReason, reason);
  const audit = moderation + '/decisions';
  await http(audit, { status: 401 });
  await http(audit, { auth: owner, status: 403 });
  for (const limit of ['0', '101', '1.5', 'invalid']) {
    await http(audit + '?limit=' + limit, { auth: moderator, status: 400 });
  }
  const decisions = await http(audit + '?limit=1', { auth: moderator });
  assert.equal(decisions.length, 1, 'Only the persisted moderation decision is visible');
  const decision = decisions[0];
  assert.equal(decision.listingId, created.id);
  assert.equal(decision.action, 'REJECT');
  assert.equal(decision.beforeState, 'PENDING');
  assert.equal(decision.afterState, 'REJECTED');
  assert.equal(decision.reasonText, reason);
  assert.equal(decision.reviewedUpdatedAt, updated.updatedAt);
  assert.ok(typeof decision.actorId === 'string' && decision.actorId.length > 0);
  assert.ok(Number.isFinite(Date.parse(decision.occurredAt)));
  assert.ok(!Object.hasOwn(stored, 'moderationDecisions'));
  assert.ok(!Object.hasOwn(stored, 'actorId'));
  await http(route, { status: 404 });
  const visible = await http('/api/listings');
  assert.ok(!visible.some(x => x.id === created.id), 'Rejected listing must remain private');
}


// US02-CA05: existing minimum cases are exercised by LOT9B-F. Qualify
// the upper boundaries and prove invalid submissions leave persisted state intact.
export async function verifyPublicationBoundaries({ http, owner, moderator, picture, suffix }) {
  const wishes = Array.from({ length: 10 }, (_, i) => 'Synthetic wish ' + (i + 1));
  const body = { title: 'J05 boundary ' + suffix, description: 'Disposable boundary fixture for DON and TROC.', operationType: 'TRADE' };
  const mine = () => http('/api/listings/me', { auth: owner });
  const before = await mine();
  for (const invalid of [
    { operationType: 'DONATION', tradeWishes: [wishes[0]] },
    { tradeWishes: wishes.slice(0, 4) },
    { tradeWishes: [...wishes.slice(0, 4), '  SYNTHETIC WISH 1  '] },
    { tradeWishes: [...wishes, 'Eleventh wish'] },
  ]) {
    await http('/api/listings', { method: 'POST', auth: owner, status: 400, body: { ...body, ...invalid } });
    assert.deepEqual(await mine(), before, 'Invalid creation mutated owner listings');
  }

  const form = assets => {
    const data = new FormData();
    assets.forEach((png, i) => data.append('images', new Blob([png], { type: 'image/png' }), 'boundary-' + i + '.png'));
    return data;
  };
  for (const operationType of ['DONATION', 'TRADE']) {
    const tradeWishes = operationType === 'TRADE' ? wishes : [];
    const created = await http('/api/listings', { method: 'POST', auth: owner, status: 201, body: {
      ...body, title: body.title + ' ' + operationType, operationType, tradeWishes,
    } });
    const route = '/api/listings/' + created.id;
    const mod = '/api/moderation/listings/' + created.id;
    const readOwned = async () => {
      const row = (await mine()).find(item => item.id === created.id);
      assert.ok(row, 'Boundary listing must persist for its owner');
      return row;
    };
    assert.equal(created.status, 'PENDING');
    assert.equal(created.operationType, operationType);
    assert.deepEqual(created.tradeWishes.map(wish => wish.label), tradeWishes);
    const assets = Array.from({ length: 8 }, (_, i) => picture(8 + i * 19 + (operationType === 'TRADE' ? 3 : 0)));
    await http(route + '/images', { method: 'PUT', auth: moderator, status: 403, body: form(assets) });
    assert.deepEqual(await readOwned(), created, 'Unauthorized upload changed listing');
    const saved = await http(route + '/images', { method: 'PUT', auth: owner, body: form(assets) });
    assert.equal(saved.length, 8);
    assert.deepEqual(saved.map(image => image.position), [0, 1, 2, 3, 4, 5, 6, 7]);
    const pending = await readOwned();
    assert.equal(pending.status, 'PENDING');
    assert.deepEqual(pending.images, saved);
    for (const invalid of [assets.slice(0, 4), [...assets, picture(250)]]) {
      await http(route + '/images', { method: 'PUT', auth: owner, status: 400, body: form(invalid) });
      assert.deepEqual(await readOwned(), pending, 'Invalid image count mutated existing listing');
    }
    await http(route, { status: 404 });
    for (const [i, image] of saved.entries()) {
      const content = route + '/images/' + image.id + '/content';
      await http(content, { status: 404 });
      const privateImage = await http(content + '/authorized', { auth: owner, binary: true });
      assert.deepEqual(privateImage.bytes, assets[i], 'Invalid upload changed stored bytes');
    }
    const approved = await http(mod + '/approve', { method: 'POST', auth: moderator, body: { reviewedUpdatedAt: pending.updatedAt } });
    assert.equal(approved.status, 'APPROVED');
    const visible = await http(route);
    assert.equal(visible.operationType, operationType);
    assert.deepEqual(visible.tradeWishes.map(wish => wish.label), tradeWishes);
    assert.deepEqual(visible.images, saved);
    for (const [i, image] of visible.images.entries()) {
      const served = await http(route + '/images/' + image.id + '/content', { binary: true });
      assert.deepEqual(served.bytes, assets[i], 'Public boundary image bytes changed');
    }
    await http(route + '/images', { method: 'PUT', auth: owner, status: 409, body: form(assets) });
    assert.deepEqual(await http(route), visible, 'Approved listing mutated after forbidden replacement');
  }
}
