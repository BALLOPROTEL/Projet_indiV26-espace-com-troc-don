import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyCompletedTrade, verifyConcurrentAcceptance, verifyCompetingAcceptance, verifyCompetingEvents, verifyConcurrentConfirmation, verifySingleCompletionEvent, verifyCompletedReloads } from './simp-trade-relations.mjs';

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

function confirmationFixture(options={}) {
  const loser={sub:'loser'};
  const active={...transaction,offeredListingId:null,status:'IN_PROGRESS',
    ownerConfirmedAt:null,requesterConfirmedAt:null,completedAt:null};
  const completed={...active,status:'COMPLETED',ownerConfirmedAt:'2026-01-01T10:00:00Z',
    requesterConfirmedAt:'2026-01-01T10:00:00Z',completedAt:'2026-01-01T10:00:01Z'};
  const calls=[];
  let release;
  const barrier=new Promise(resolve=>{release=resolve;});
  const confirm=async(actor,id)=>{
    assert.equal(id,active.id);
    calls.push(actor.sub);
    if(calls.length===2)release();
    await barrier;
    const partial=options.firstPartial===actor.sub||options.neitherCompleted;
    const body=partial?{...completed,status:'IN_PROGRESS',completedAt:null,
      [actor===owner?'requesterConfirmedAt':'ownerConfirmedAt']:null}:{...completed};
    if(options.wrongResponseId)body.id='wrong';
    if(options.missingOwnConfirmation)body[actor===owner?'ownerConfirmedAt':'requesterConfirmedAt']=null;
    return {status:options.httpStatus??201,body};
  };
  const read=async(actor,path)=>{
    assert.equal(path,'/api/transactions/me');
    if(actor===loser)return options.loserSees?[completed]:[];
    const row={...completed,...options.persistedPatch};
    return options.duplicate&&actor===owner?[row,row]:[row];
  };
  const listingState=async id=>({id,ownerId:owner.sub,status:'APPROVED',
    availabilityStatus:calls.length?(options.finalAvailability??'COMPLETED'):(options.initialAvailability??'RESERVED')});
  return {input:{confirm,read,listingState,owner,winner:requester,loser,transaction:active},completed,calls};
}

test('simultaneous confirmations persist both actors and complete one donation',async()=>{
  for(const firstPartial of [undefined,owner.sub,requester.sub]){
    const {input,completed,calls}=confirmationFixture({firstPartial});
    assert.deepEqual(await verifyConcurrentConfirmation(input),completed);
    assert.deepEqual(calls,[owner.sub,requester.sub]);
  }
});

test('confirmation evidence rejects invalid responses and persisted states',async()=>{
  for(const options of [
    {httpStatus:409},{wrongResponseId:true},{missingOwnConfirmation:true},{neitherCompleted:true},
    {duplicate:true},{loserSees:true},{finalAvailability:'RESERVED'},
    {persistedPatch:{status:'IN_PROGRESS'}},{persistedPatch:{ownerConfirmedAt:null}},
    {persistedPatch:{requesterConfirmedAt:'invalid'}},{persistedPatch:{completedAt:null}},
  ]){
    await assert.rejects(verifyConcurrentConfirmation(confirmationFixture(options).input));
  }
});

test('confirmation requires valid unconfirmed donation before mutation',async()=>{
  for(const mutate of [
    input=>{input.loser=input.winner;},
    input=>{input.transaction.status='COMPLETED';},
    input=>{input.transaction.requesterId='other';},
    input=>{input.transaction.ownerConfirmedAt='2026-01-01';},
    input=>{input.transaction.offeredListingId='trade';},
  ]){
    const {input,calls}=confirmationFixture();
    mutate(input);
    await assert.rejects(verifyConcurrentConfirmation(input));
    assert.equal(calls.length,0);
  }
  const {input,calls}=confirmationFixture({initialAvailability:'AVAILABLE'});
  await assert.rejects(verifyConcurrentConfirmation(input));
  assert.equal(calls.length,0);
});

test('completion event matches exact donation identity and occurs once',()=>{
  const {completed}=confirmationFixture();
  const entry={event:{type:'transaction.completed',eventId:'completion-1',data:{
    transactionId:completed.id,proposalId:completed.proposalId,targetListingId:completed.targetListingId,
    offeredListingId:completed.offeredListingId,ownerId:completed.ownerId,requesterId:completed.requesterId,
  }}};
  assert.equal(verifySingleCompletionEvent([],completed),false);
  assert.equal(verifySingleCompletionEvent([entry,{event:{type:'proposal.accepted'}}],completed),true);
  assert.throws(()=>verifySingleCompletionEvent([entry,entry],completed));
  for(const field of ['transactionId','proposalId','offeredListingId','ownerId','requesterId']){
    const wrong=structuredClone(entry);
    wrong.event.data[field]='wrong';
    assert.throws(()=>verifySingleCompletionEvent([wrong],completed));
  }
  const noId=structuredClone(entry);
  delete noId.event.eventId;
  assert.throws(()=>verifySingleCompletionEvent([noId],completed));
});

function reloadFixture(options={}){
  const donated={id:'donated',title:'Donation'};
  const traded={id:targetId,title:'Trade'};
  const offered={id:offeredId,title:'Offer'};
  const donProposal={...proposal,id:'don-proposal',targetListingId:donated.id,
    offeredListingId:null,type:'DONATION_REQUEST'};
  const donTransaction={...transaction,id:'don-transaction',proposalId:donProposal.id,
    targetListingId:donated.id,offeredListingId:null};
  const calls=[];
  const read=async(actor,path)=>{
    const after=calls.length>0;
    if(path.startsWith('/api/proposals/')){
      const rows=[donProposal,proposal].map(row=>({...row}));
      if(after&&options.changedProposal)rows[0].message='changed';
      if(options.duplicateProposal)rows.push({...rows[0]});
      return rows;
    }
    if(path==='/api/transactions/me'){
      const rows=[donTransaction,transaction].map(row=>({...row}));
      if(after&&options.changedTimestamp)rows[0].completedAt='2026-01-02';
      if(options.invalidTimestamp)rows[0].ownerConfirmedAt=null;
      if(options.duplicateTransaction)rows.push({...rows[0]});
      if(after&&options.ownerMismatch&&actor===owner)rows[0].id='other';
      return rows;
    }
    const item=[donated,traded,offered].find(x=>path==='/api/listings/'+x.id);
    assert.ok(item);
    return {...listing(item.id,item===offered?requester:owner),title:item.title,
      availabilityStatus:after&&options.changedListing?'RESERVED':'COMPLETED'};
  };
  const reload=async(actor,role,cases)=>{
    calls.push([actor.sub,role]);
    assert.deepEqual(cases.map(item=>[item.target.id,item.offer?.id??null]),
      [[donated.id,null],[traded.id,offered.id]]);
    if(options.failedReload)throw Error('reload failed');
  };
  return {input:{read,reload,owner,requester,donated,traded,offered},calls};
}

test('completed reloads verify both participants with unchanged exact records',async()=>{
  const {input,calls}=reloadFixture();
  const result=await verifyCompletedReloads(input);
  assert.deepEqual(calls,[[owner.sub,'owner'],[requester.sub,'requester']]);
  assert.equal(result.records.length,2);
  assert.equal(result.listings.length,3);
  assert.equal(result.records[0].transaction.status,'COMPLETED');
});

test('completed reload evidence rejects duplicates, mutation, invalid timestamps and reload failure',async()=>{
  for(const options of [
    {duplicateProposal:true},{duplicateTransaction:true},{invalidTimestamp:true},
    {changedProposal:true},{changedTimestamp:true},{ownerMismatch:true},
    {changedListing:true},{failedReload:true},
  ]){
    const {input}=reloadFixture(options);
    await assert.rejects(verifyCompletedReloads(input));
  }
});

test('completed reloads require distinct actors and fixtures before navigating',async()=>{
  for(const mutate of [
    input=>{input.owner=input.requester;},
    input=>{input.offered=input.traded;},
    input=>{input.donated.title='';},
  ]){
    const {input,calls}=reloadFixture();
    mutate(input);
    await assert.rejects(verifyCompletedReloads(input));
    assert.equal(calls.length,0);
  }
});
