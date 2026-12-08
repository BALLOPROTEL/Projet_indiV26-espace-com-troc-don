import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyCompletedTrade, verifyConcurrentAcceptance } from './simp-trade-relations.mjs';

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
