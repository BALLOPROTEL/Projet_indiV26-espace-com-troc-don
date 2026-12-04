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
  await http(route, { status: 404 });
  const visible = await http('/api/listings');
  assert.ok(!visible.some(x => x.id === created.id), 'Rejected listing must remain private');
}
