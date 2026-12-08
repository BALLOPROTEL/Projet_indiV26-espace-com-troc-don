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

/** Exercise two overlapping acceptance requests, never retry a mutation. */
export async function verifyConcurrentAcceptance({ accept, read, owner, requester, proposal }) {
  assert.ok(owner.sub && requester.sub && owner.sub !== requester.sub, 'Distinct actors required');
  assert.equal(proposal.requesterId, requester.sub);
  assert.equal(proposal.status, 'PENDING');
  const results = await Promise.all([accept(proposal.id), accept(proposal.id)]);
  assert.deepEqual(results.map(result => result.status).sort((a,b)=>a-b), [201,409],
    'Exactly one acceptance and one conflict required');
  const transaction = results.find(result=>result.status===201).body;
  assert.ok(transaction.id);
  assert.equal(transaction.proposalId, proposal.id);
  assert.equal(transaction.targetListingId, proposal.targetListingId);
  assert.equal(transaction.offeredListingId, proposal.offeredListingId);
  assert.equal(transaction.status, 'IN_PROGRESS');
  assert.equal(transaction.ownerId, owner.sub);
  assert.equal(transaction.requesterId, requester.sub);
  const [incoming, outgoing, ownerTransactions, requesterTransactions] = await Promise.all([
    read(owner, '/api/proposals/received'), read(requester, '/api/proposals/me'),
    read(owner, '/api/transactions/me'), read(requester, '/api/transactions/me'),
  ]);
  for (const records of [incoming,outgoing]) {
    const matches = records.filter(record=>record.id===proposal.id);
    assert.equal(matches.length,1);
    assert.equal(matches[0].status,'ACCEPTED');
  }
  for (const records of [ownerTransactions,requesterTransactions]) {
    const matches = records.filter(record=>record.targetListingId===proposal.targetListingId);
    assert.equal(matches.length,1,'Exactly one persisted transaction for target');
    assert.deepEqual(matches[0],transaction);
  }
  return transaction;
}
