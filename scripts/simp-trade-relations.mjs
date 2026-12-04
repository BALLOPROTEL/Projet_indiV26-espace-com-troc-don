import assert from 'node:assert/strict';

export async function verifyCompletedTrade({ read, owner, requester, targetId, offeredId }) {
  assert.ok(targetId && offeredId && targetId !== offeredId, 'Distinct trade listing IDs required');
  assert.ok(owner.sub && requester.sub && owner.sub !== requester.sub, 'Distinct actors required');
  const [outgoing, incoming, requesterTransactions, ownerTransactions, target, offered] = await Promise.all([
    read(requester, '/api/proposals/me'),
    read(owner, '/api/proposals/received'),
    read(requester, '/api/transactions/me'),
    read(owner, '/api/transactions/me'),
    read(requester, '/api/listings/' + encodeURIComponent(targetId)),
    read(requester, '/api/listings/' + encodeURIComponent(offeredId)),
  ]);
  const one = (items, label) => {
    const matches = items.filter(item => item.targetListingId === targetId);
    assert.equal(matches.length, 1, label + ': exactly one record for target');
    return matches[0];
  };
  const proposal = one(outgoing, 'Requester proposal');
  const received = one(incoming, 'Owner proposal');
  const transaction = one(requesterTransactions, 'Requester transaction');
  const ownerTransaction = one(ownerTransactions, 'Owner transaction');
  assert.ok(proposal.id && transaction.id, 'Persisted IDs required');
  for (const record of [proposal, received]) {
    assert.equal(record.id, proposal.id);
    assert.equal(record.type, 'TRADE_OFFER');
    assert.equal(record.status, 'ACCEPTED');
    assert.equal(record.offeredListingId, offeredId);
    assert.equal(record.requesterId, requester.sub);
  }
  for (const record of [transaction, ownerTransaction]) {
    assert.equal(record.id, transaction.id);
    assert.equal(record.proposalId, proposal.id);
    assert.equal(record.offeredListingId, offeredId);
    assert.equal(record.status, 'COMPLETED');
    assert.equal(record.ownerId, owner.sub);
    assert.equal(record.requesterId, requester.sub);
    assert.ok(record.ownerConfirmedAt && record.requesterConfirmedAt && record.completedAt);
  }
  for (const [listing, id, subject] of [[target, targetId, owner.sub], [offered, offeredId, requester.sub]]) {
    assert.equal(listing.id, id);
    assert.equal(listing.ownerId, subject);
    assert.equal(listing.operationType, 'TRADE');
    assert.equal(listing.status, 'APPROVED');
    assert.equal(listing.availabilityStatus, 'COMPLETED');
    assert.equal(listing.images.length, 5);
    assert.equal(listing.tradeWishes.length, 5);
  }
}
