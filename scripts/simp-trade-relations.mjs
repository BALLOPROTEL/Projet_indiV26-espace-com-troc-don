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
  const transaction = successfulAcceptance(results).body;
  assertAcceptedTransaction(transaction, proposal, owner, requester);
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

function successfulAcceptance(results) {
  assert.deepEqual(results.map(result => result.status).sort((a,b)=>a-b), [201,409],
    'Exactly one acceptance and one conflict required');
  return results.find(result=>result.status===201);
}

function assertAcceptedTransaction(transaction, proposal, owner, requester) {
  assert.ok(transaction.id);
  assert.equal(transaction.proposalId, proposal.id);
  assert.equal(transaction.targetListingId, proposal.targetListingId);
  assert.equal(transaction.offeredListingId, proposal.offeredListingId);
  assert.equal(transaction.status, 'IN_PROGRESS');
  assert.equal(transaction.ownerId, owner.sub);
  assert.equal(transaction.requesterId, requester.sub);
}

/** Race two distinct pending donation requests for a single listing. */
export async function verifyCompetingAcceptance({ accept, read, listingState, owner, requesters, proposals }) {
  assert.equal(requesters.length, 2);
  assert.equal(proposals.length, 2);
  assert.equal(new Set([owner.sub, ...requesters.map(actor=>actor.sub)]).size, 3, 'Distinct actors required');
  const targetId = proposals[0].targetListingId;
  assert.ok(targetId && proposals[0].id && proposals[1].id && proposals[0].id !== proposals[1].id);
  for (const [index, proposal] of proposals.entries()) {
    assert.equal(proposal.targetListingId, targetId);
    assert.equal(proposal.requesterId, requesters[index].sub);
    assert.equal(proposal.type, 'DONATION_REQUEST');
    assert.equal(proposal.offeredListingId, null);
    assert.equal(proposal.status, 'PENDING');
  }
  const results = await Promise.all(proposals.map(proposal=>accept(proposal.id)));
  const winnerIndex = results.indexOf(successfulAcceptance(results));
  const loserIndex = 1 - winnerIndex;
  const winner = proposals[winnerIndex];
  const loser = proposals[loserIndex];
  const transaction = results[winnerIndex].body;
  assertAcceptedTransaction(transaction, winner, owner, requesters[winnerIndex]);

  const incoming = (await read(owner, '/api/proposals/received')).filter(record=>record.targetListingId===targetId);
  assert.equal(incoming.length, 2, 'Exactly two received proposals');
  for (const [index, proposal] of proposals.entries()) {
    const expected = index===winnerIndex ? 'ACCEPTED' : 'REJECTED';
    const outgoing = (await read(requesters[index], '/api/proposals/me')).filter(record=>record.targetListingId===targetId);
    const received = incoming.filter(record=>record.id===proposal.id);
    assert.equal(outgoing.length,1);
    assert.equal(received.length,1);
    for (const record of [outgoing[0],received[0]]) {
      assert.equal(record.id,proposal.id);
      assert.equal(record.requesterId,requesters[index].sub);
      assert.equal(record.status,expected);
    }
    const mine = (await read(requesters[index], '/api/transactions/me')).filter(record=>record.targetListingId===targetId);
    assert.deepEqual(mine,index===winnerIndex?[transaction]:[], 'Only winning requester may have the transaction');
  }
  const ownerTransactions = (await read(owner, '/api/transactions/me')).filter(record=>record.targetListingId===targetId);
  assert.deepEqual(ownerTransactions,[transaction], 'Exactly one transaction for owner');
  const listing = await listingState(targetId);
  assert.equal(listing.id,targetId);
  assert.equal(listing.ownerId,owner.sub);
  assert.equal(listing.status,'APPROVED');
  assert.equal(listing.availabilityStatus,'RESERVED');
  return { transaction, winner, loser };
}

/** Return false only while events are pending; reject contradictory persisted evidence. */
export function verifyCompetingEvents(entries, race, owner) {
  const relevant = entries.filter(item=>item.event?.data?.targetListingId===race.winner.targetListingId &&
    ['proposal.accepted','proposal.rejected'].includes(item.event.type));
  if (relevant.length < 2) return false;
  assert.equal(relevant.length, 2, 'Exactly one acceptance and one rejection event');
  const accepted = relevant.find(item=>item.event.type==='proposal.accepted')?.event;
  const rejected = relevant.find(item=>item.event.type==='proposal.rejected')?.event;
  assert.ok(accepted && rejected, 'Both event types required');
  assert.equal(accepted.data.proposalId, race.winner.id);
  assert.equal(accepted.data.transactionId, race.transaction.id);
  assert.equal(accepted.data.requesterId, race.winner.requesterId);
  assert.equal(accepted.data.ownerId, owner.sub);
  assert.equal(rejected.data.proposalId, race.loser.id);
  assert.equal(rejected.data.requesterId, race.loser.requesterId);
  assert.equal(rejected.data.ownerId, owner.sub);
  assert.ok(accepted.eventId && rejected.eventId);
  assert.notEqual(accepted.eventId, rejected.eventId);
  return true;
}

/** Both participants confirm the existing donation without replaying either mutation. */
export async function verifyConcurrentConfirmation({ confirm, read, listingState, owner, winner, loser, transaction }) {
  assert.ok([owner,winner,loser].every(actor=>actor.sub));
  assert.equal(new Set([owner.sub,winner.sub,loser.sub]).size,3);
  assert.ok(transaction.id && transaction.proposalId && transaction.targetListingId);
  assert.equal(transaction.ownerId,owner.sub);
  assert.equal(transaction.requesterId,winner.sub);
  assert.equal(transaction.offeredListingId,null);
  assert.equal(transaction.status,'IN_PROGRESS');
  assert.equal(transaction.ownerConfirmedAt,null);
  assert.equal(transaction.requesterConfirmedAt,null);
  assert.equal(transaction.completedAt,null);
  const targetId=transaction.targetListingId;
  assert.equal((await listingState(targetId)).availabilityStatus,'RESERVED');
  const results=await Promise.all([confirm(owner,transaction.id),confirm(winner,transaction.id)]);
  assert.deepEqual(results.map(result=>result.status),[201,201]);
  const identity=['id','proposalId','targetListingId','offeredListingId','ownerId','requesterId'];
  for(const [index,result] of results.entries()){
    for(const key of identity)assert.equal(result.body[key],transaction[key]);
    assert.ok(['IN_PROGRESS','COMPLETED'].includes(result.body.status));
    assert.ok(result.body[index===0?'ownerConfirmedAt':'requesterConfirmedAt']);
  }
  assert.ok(results.some(result=>result.body.status==='COMPLETED'),'At least one confirmation must observe completion');
  const [ownerRows,winnerRows,loserRows]=await Promise.all(
    [owner,winner,loser].map(actor=>read(actor,'/api/transactions/me')));
  const forTarget=rows=>rows.filter(row=>row.targetListingId===targetId);
  const records=forTarget(ownerRows);
  assert.equal(records.length,1);
  const completed=records[0];
  for(const key of identity)assert.equal(completed[key],transaction[key]);
  assert.equal(completed.status,'COMPLETED');
  for(const key of ['ownerConfirmedAt','requesterConfirmedAt','completedAt']){
    assert.ok(typeof completed[key]==='string'&&Number.isFinite(Date.parse(completed[key])),key+' must be persisted');
  }
  assert.deepEqual(forTarget(winnerRows),[completed]);
  assert.deepEqual(forTarget(loserRows),[]);
  const listing=await listingState(targetId);
  assert.equal(listing.id,targetId);
  assert.equal(listing.ownerId,owner.sub);
  assert.equal(listing.status,'APPROVED');
  assert.equal(listing.availabilityStatus,'COMPLETED');
  return completed;
}

export function verifySingleCompletionEvent(entries,transaction){
  const relevant=entries.filter(item=>item.event?.type==='transaction.completed'&&
    item.event.data?.targetListingId===transaction.targetListingId);
  if(!relevant.length)return false;
  assert.equal(relevant.length,1,'Exactly one completion event');
  const event=relevant[0].event;
  assert.ok(event.eventId);
  assert.equal(event.data.transactionId,transaction.id);
  for(const key of ['proposalId','targetListingId','offeredListingId','ownerId','requesterId']){
    assert.equal(event.data[key],transaction[key]);
  }
  return true;
}

/** Capture the exact completed DON and TROC records before and after each real reload. */
export async function verifyCompletedReloads({ read, reload, owner, requester, donated, traded, offered }) {
  assert.ok(owner.sub && requester.sub && owner.sub!==requester.sub);
  assert.ok([donated,traded,offered].every(item=>item.id && item.title));
  assert.equal(new Set([donated.id,traded.id,offered.id]).size,3);
  const cases=[
    {target:donated,offer:null,type:'DONATION_REQUEST'},
    {target:traded,offer:offered,type:'TRADE_OFFER'},
  ];
  async function snapshot(){
    const [incoming,outgoing,ownerTransactions,requesterTransactions]=await Promise.all([
      read(owner,'/api/proposals/received'),read(requester,'/api/proposals/me'),
      read(owner,'/api/transactions/me'),read(requester,'/api/transactions/me'),
    ]);
    const one=(rows,id)=>{
      const matches=rows.filter(row=>row.targetListingId===id);
      assert.equal(matches.length,1,'Exactly one persisted record for '+id);
      return matches[0];
    };
    const records=cases.map(({target,offer,type})=>{
      const proposal=one(incoming,target.id);
      const transaction=one(ownerTransactions,target.id);
      assert.deepEqual(one(outgoing,target.id),proposal);
      assert.deepEqual(one(requesterTransactions,target.id),transaction);
      assert.ok(proposal.id && transaction.id);
      assert.equal(proposal.status,'ACCEPTED');
      assert.equal(proposal.type,type);
      assert.equal(proposal.requesterId,requester.sub);
      assert.equal(proposal.offeredListingId,offer?.id??null);
      assert.equal(transaction.proposalId,proposal.id);
      assert.equal(transaction.ownerId,owner.sub);
      assert.equal(transaction.requesterId,requester.sub);
      assert.equal(transaction.offeredListingId,offer?.id??null);
      assert.equal(transaction.status,'COMPLETED');
      for(const field of ['ownerConfirmedAt','requesterConfirmedAt','completedAt']){
        assert.ok(typeof transaction[field]==='string'&&Number.isFinite(Date.parse(transaction[field])),field+' must persist');
      }
      return {proposal,transaction};
    });
    const listings=await Promise.all([donated,traded,offered].map(async (item,index)=>{
      const listing=await read(requester,'/api/listings/'+encodeURIComponent(item.id));
      assert.equal(listing.id,item.id);
      assert.equal(listing.title,item.title);
      assert.equal(listing.ownerId,index===2?requester.sub:owner.sub);
      assert.equal(listing.status,'APPROVED');
      assert.equal(listing.availabilityStatus,'COMPLETED');
      return {id:listing.id,title:listing.title,ownerId:listing.ownerId,status:listing.status,availabilityStatus:listing.availabilityStatus};
    }));
    return {records,listings};
  }
  const before=await snapshot();
  for(const [role,actor] of [['owner',owner],['requester',requester]]){
    await reload(actor,role,cases);
    assert.deepEqual(await snapshot(),before,'Persisted records changed after '+role+' browser reload');
  }
  return before;
}
