import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyCompletedTrade, verifyConcurrentAcceptance, verifyCompetingAcceptance, verifyCompetingEvents } from './simp-trade-relations.mjs';

const owner = { sub: 'owner' };
const requester = { sub: 'requester' };
const targetId = 'target';
const offeredId = 'offered';
const proposal = { id: 'proposal', targetListingId: targetId, offeredListingId: offeredId, type: 'TRADE_OFFER', status: 'ACCEPTED', requesterId: requester.sub };
const transaction = { id: 'transaction', proposalId: proposal.id, targetListingId: targetId, offeredListingId: offeredId, ownerId: owner.sub, requesterId: requester.sub, status: 'COMPLETED', ownerConfirmedAt: '2026-01-01', requesterConfirmedAt: '2026-01-01', completedAt: '2026-01-01' };
const listing = (id, actor) => ({ id, ownerId: actor.sub, operationType: 'TRADE', status: 'APPROVED', availabilityStatus: 'COMPLETED', images: Array(5).fill({}), tradeWishes: Array(5).fill({}) });

function fixture(override) {
  const calls = [];
  const read = async (actor, path) => {
    calls.push([actor.sub, path]);
    const value = override?.(actor, path);
    if (value !== undefined) return value;
    if (path.startsWith('/api/proposals/')) return [proposal];
    if (path === '/api/transactions/me') return [transaction];
    if (path === '/api/listings/target') return listing(targetId, owner);
    if (path === '/api/listings/offered') return listing(offeredId, requester);
    throw new Error('Unexpected request');
  };
  return { calls, input: { read, owner, requester, targetId, offeredId } };
}

test('re-reads both participants and both catalog records', async () => {
  const { calls, input } = fixture();
  await verifyCompletedTrade(input);
  assert.deepEqual(calls, [
    ['requester', '/api/proposals/me'], ['owner', '/api/proposals/received'],
    ['requester', '/api/transactions/me'], ['owner', '/api/transactions/me'],
    ['requester', '/api/listings/target'], ['requester', '/api/listings/offered'],
  ]);
});

test('rejects duplicate or missing records and broken proposal relations', async () => {
  for (const records of [[], [proposal, proposal], [{ ...proposal, offeredListingId: 'other' }]]) {
    await assert.rejects(verifyCompletedTrade(fixture((actor, path) =>
      path === '/api/proposals/received' ? records : undefined).input));
  }
  await assert.rejects(verifyCompletedTrade(fixture((actor, path) =>
    path === '/api/transactions/me' && actor === owner ? [{ ...transaction, proposalId: 'other' }] : undefined).input));
});

test('rejects incomplete confirmation or incomplete catalog assets', async () => {
  await assert.rejects(verifyCompletedTrade(fixture((actor, path) =>
    path === '/api/transactions/me' ? [{ ...transaction, completedAt: null }] : undefined).input));
  await assert.rejects(verifyCompletedTrade(fixture((actor, path) =>
    path === '/api/listings/offered' ? { ...listing(offeredId, requester), images: [] } : undefined).input));
});

test('requires distinct actors and listing identities', async () => {
  const { input, calls } = fixture();
  await assert.rejects(verifyCompletedTrade({ ...input, offeredId: targetId }), /Distinct trade listing/);
  await assert.rejects(verifyCompletedTrade({ ...input, requester: owner }), /Distinct actors/);
  assert.equal(calls.length, 0);
});

function acceptanceFixture(options={}) {
  const pending={...proposal,status:'PENDING'};
  const active={...transaction,status:'IN_PROGRESS',ownerConfirmedAt:null,requesterConfirmedAt:null,completedAt:null};
  let calls=0, release;
  const barrier=new Promise(resolve=>{release=resolve;});
  const accept=async id=>{
    assert.equal(id,pending.id);
    const index=calls++;
    if(calls===2)release();
    await barrier;
    return index===0?{status:201,body:active}:{status:options.secondStatus??409,body:{}};
  };
  const read=async(actor,path)=>{
    if(path.startsWith('/api/proposals/'))return [{...proposal,status:options.proposalStatus??'ACCEPTED'}];
    return options.duplicate?[active,active]:[{...active,...(options.wrongOwner?{ownerId:'other'}:{})}];
  };
  return {input:{accept,read,owner,requester,proposal:pending},active,calls:()=>calls};
}

test('overlapping acceptances must produce exactly one success and one conflict',async()=>{
  const {input,active,calls}=acceptanceFixture();
  assert.deepEqual(await verifyConcurrentAcceptance(input),active);
  assert.equal(calls(),2);
});

test('rejects invalid concurrent outcomes and mismatched persisted state',async()=>{
  for(const options of [{secondStatus:201},{secondStatus:500},{duplicate:true},{wrongOwner:true},{proposalStatus:'PENDING'}]){
    await assert.rejects(verifyConcurrentAcceptance(acceptanceFixture(options).input));
  }
});

function competingFixture(options={}) {
  const requesters=[requester,{sub:'other-requester'}];
  const proposals=requesters.map((actor,index)=>({
    id:'donation-'+index,targetListingId:targetId,offeredListingId:null,
    requesterId:actor.sub,type:'DONATION_REQUEST',status:'PENDING',
  }));
  const winnerIndex=options.winnerIndex??0;
  const winner=proposals[winnerIndex];
  const active={...transaction,proposalId:winner.id,offeredListingId:null,
    requesterId:winner.requesterId,status:'IN_PROGRESS',
    ownerConfirmedAt:null,requesterConfirmedAt:null,completedAt:null};
  const resolved=proposals.map((entry,index)=>({...entry,
    status:index===winnerIndex?'ACCEPTED':options.loserStatus??'REJECTED',
  }));
  const calls=[];
  let release;
  const barrier=new Promise(resolve=>{release=resolve;});
  const accept=async id=>{
    calls.push(id);
    if(calls.length===2)release();
    await barrier;
    return id===winner.id?{status:201,body:active}:{status:options.loserHttp??409,body:{}};
  };
  const read=async(actor,path)=>{
    const index=requesters.indexOf(actor);
    if(path==='/api/proposals/received')return resolved;
    if(path==='/api/proposals/me')return [resolved[index]];
    assert.equal(path,'/api/transactions/me');
    if(actor===owner)return options.duplicate?[active,active]:[active];
    return index===winnerIndex||options.loserSeesTransaction?[active]:[];
  };
  const listingState=async id=>({id,ownerId:owner.sub,status:'APPROVED',
    availabilityStatus:options.availability??'RESERVED'});
  return {input:{accept,read,listingState,owner,requesters,proposals},winner,active,calls};
}

test('distinct competing proposals accept either winner and reject the other',async()=>{
  for(const winnerIndex of [0,1]){
    const {input,winner,active,calls}=competingFixture({winnerIndex});
    const result=await verifyCompetingAcceptance(input);
    assert.deepEqual(result.transaction,active);
    assert.equal(result.winner.id,winner.id);
    assert.notEqual(result.loser.id,winner.id);
    assert.deepEqual(calls,input.proposals.map(entry=>entry.id));
  }
});

test('competing acceptance fails closed on invalid conflict, rejection, visibility or reservation',async()=>{
  for(const options of [
    {loserHttp:201},{loserHttp:500},{loserStatus:'PENDING'},
    {duplicate:true},{loserSeesTransaction:true},{availability:'AVAILABLE'},
  ]){
    await assert.rejects(verifyCompetingAcceptance(competingFixture(options).input));
  }
});

test('competing acceptance requires distinct actors, proposals and same target before mutation',async()=>{
  for(const mutate of [
    input=>{input.requesters[1]=input.requesters[0];},
    input=>{input.proposals[1].id=input.proposals[0].id;},
    input=>{input.proposals[1].targetListingId='different';},
    input=>{input.proposals[0].status='ACCEPTED';},
  ]){
    const {input,calls}=competingFixture();
    mutate(input);
    await assert.rejects(verifyCompetingAcceptance(input));
    assert.equal(calls.length,0);
  }
});

test('competing events identify both resolved proposals and exactly one transaction',async()=>{
  const {input}=competingFixture();
  const race=await verifyCompetingAcceptance(input);
  const event=(type,entry,id)=>({event:{type,eventId:id,data:{
    proposalId:entry.id,targetListingId:entry.targetListingId,requesterId:entry.requesterId,
    ownerId:owner.sub,...(type==='proposal.accepted'?{transactionId:race.transaction.id}:{}),
  }}});
  const accepted=event('proposal.accepted',race.winner,'accept-event');
  const rejected=event('proposal.rejected',race.loser,'reject-event');
  assert.equal(verifyCompetingEvents([accepted],race,owner),false);
  assert.equal(verifyCompetingEvents([accepted,rejected,{event:{type:'other'}}],race,owner),true);
  assert.throws(()=>verifyCompetingEvents([accepted,rejected,rejected],race,owner));
  assert.throws(()=>verifyCompetingEvents([accepted,accepted],race,owner));
  for(const [field,value] of [['proposalId','wrong'],['transactionId','wrong'],['requesterId','wrong'],['ownerId','wrong']]){
    const broken=structuredClone(accepted);
    broken.event.data[field]=value;
    assert.throws(()=>verifyCompetingEvents([broken,rejected],race,owner));
  }
  const duplicateId=structuredClone(rejected);
  duplicateId.event.eventId=accepted.event.eventId;
  assert.throws(()=>verifyCompetingEvents([accepted,duplicateId],race,owner));
});
