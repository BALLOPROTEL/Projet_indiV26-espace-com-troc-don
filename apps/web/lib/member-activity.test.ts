import { describe, expect, it } from 'vitest';
import { archivedRequestContext, exchangeActivity, listingCounts, listingState, transactionPerspective } from './member-activity';
import type { Listing, MarketplaceProposal, MarketplaceTransaction } from './types';

const proposal = (id: string, status: MarketplaceProposal['status']): MarketplaceProposal => ({
  id, status, targetListingId: 'target-'+id, requesterId: 'member',
  type: 'DONATION_REQUEST', offeredListingId: null, message: null,
  createdAt: '', updatedAt: '', resolvedAt: null,
});
const tx = (id: string, ownerId: string, requesterId: string,
  status: MarketplaceTransaction['status'], offeredListingId: string | null = null): MarketplaceTransaction => ({
  id, proposalId: id, targetListingId: 'target-'+id, offeredListingId, ownerId, requesterId, status,
  ownerConfirmedAt: status === 'COMPLETED' ? '2026-12-14' : null,
  requesterConfirmedAt: status === 'COMPLETED' ? '2026-12-14' : null,
  completedAt: status === 'COMPLETED' ? '2026-12-14' : null, createdAt: '',
});
const listing = (status: Listing['status'], availabilityStatus: Listing['availabilityStatus'],
  operationType: Listing['operationType'] = 'DONATION'): Listing => ({
  id: status+availabilityStatus, ownerId: 'member', title: 'Objet', description: 'Description',
  status, availabilityStatus, operationType, moderationReason: null, createdAt: '', updatedAt: '',
  images: [], tradeWishes: [],
});

describe('member activity', () => {
  it('counts completed donations by direction, not by accepted requests', () => {
    const given = tx('given', 'member', 'other', 'COMPLETED');
    const received = tx('received', 'other', 'member', 'COMPLETED');
    const result = exchangeActivity([proposal('given','ACCEPTED')],
      [proposal('received','ACCEPTED'), proposal('refused','REJECTED')],
      [given, received, given], 'member');
    expect(result.counts).toEqual({ given: 1, received: 1, trade: 0, toConfirm: 0 });
    expect(result.pendingReceived).toEqual([]);
    expect(result.pendingSent).toEqual([]);
    expect(result.history).toHaveLength(2);
    expect(result.archived.map(x => x.proposal.id)).toEqual(['refused']);
  });
  it('shows outgoing and incoming trade objects from both perspectives', () => {
    const trade = tx('trade', 'owner', 'requester', 'COMPLETED', 'offer');
    expect(transactionPerspective(trade,'owner')).toMatchObject({kind:'trade', outgoingId:'target-trade', incomingId:'offer'});
    expect(transactionPerspective(trade,'requester')).toMatchObject({kind:'trade', outgoingId:'offer', incomingId:'target-trade'});
    expect(transactionPerspective(trade,'stranger')).toBeNull();
    expect(exchangeActivity([],[],[trade],'owner').counts.trade).toBe(1);
    expect(exchangeActivity([],[],[trade],'requester').counts.trade).toBe(1);
  });
  it('separates pending, ongoing, cancelled and accepted without a loaded transaction', () => {
    const active = tx('active','member','other','IN_PROGRESS');
    const cancelled = tx('cancelled','other','member','CANCELLED');
    const result = exchangeActivity([proposal('pending','PENDING'), proposal('active','ACCEPTED')],
      [proposal('waiting','PENDING'), proposal('sync','ACCEPTED'), proposal('cancelled','ACCEPTED')],
      [active, cancelled, tx('foreign','x','y','COMPLETED')], 'member');
    expect(result.pendingReceived.map(p => p.id)).toEqual(['pending']);
    expect(result.pendingSent.map(p => p.id)).toEqual(['waiting']);
    expect(result.ongoing).toEqual([active]);
    expect(result.history).toEqual([cancelled]);
    expect(result.unmatchedAccepted.map(p => p.id)).toEqual(['sync']);
    expect(result.counts).toEqual({given:0, received:0, trade:0, toConfirm:1});
  });
  it('does not request confirmation twice and does not count cancelled transactions as success', () => {
    const active = {...tx('active','other','member','IN_PROGRESS'), requesterConfirmedAt:'2026-12-14'};
    expect(exchangeActivity([],[],[active],'member').counts.toConfirm).toBe(0);
  });
  it('makes moderation and availability counters mutually exclusive', () => {
    const complete = listing('APPROVED','COMPLETED');
    expect(listingState(complete).label).toBe('Don effectué');
    expect(listingState(listing('APPROVED','COMPLETED','TRADE')).label).toBe('Troc réalisé');
    expect(listingCounts([complete, listing('APPROVED','AVAILABLE'), listing('APPROVED','RESERVED'),
      listing('PENDING','AVAILABLE'), listing('REJECTED','AVAILABLE')]))
      .toEqual({approved:1,reserved:1,pending:1,rejected:1,completed:1});
  });
});

describe('archived request versus actual transfer', () => {
  const old = {...proposal('old','REJECTED'), targetListingId:'target-new', requesterId:'member'};
  const successful = tx('new','other','member','COMPLETED');
  it('distinguishes a refused attempt from a successful later or separate request for the same object', () => {
    const data = exchangeActivity([], [old, proposal('new','ACCEPTED')], [successful], 'member');
    expect(data.history).toEqual([successful]);
    expect(data.archived).toEqual([]);
    expect(data.previousAttempts).toEqual({new:[old]});
    const giver = exchangeActivity([old, proposal('new','ACCEPTED')], [], [successful], 'other');
    expect(giver.archived).toEqual([]);
    expect(giver.previousAttempts).toEqual({new:[old]});
    expect(data.counts.received).toBe(1);
    expect(archivedRequestContext(old, listing('APPROVED','COMPLETED'), data.history))
      .toContain('Une autre demande');
  });
  it('keeps refusals for another requester or different trade counterpart and unfinished exchanges separate', () => {
    const another = {...old, id:'another', requesterId:'third-party'};
    const differentTrade = {...old, id:'different', type:'TRADE_OFFER' as const, offeredListingId:'different-object'};
    const otherResult = exchangeActivity([old, another, differentTrade], [], [successful], 'other');
    expect(otherResult.archived.map(x => x.proposal.id)).toEqual(['another','different']);
    expect(otherResult.previousAttempts).toEqual({new:[old]});
    for (const status of ['IN_PROGRESS','CANCELLED'] as const) {
      const result = exchangeActivity([], [old], [{...successful,status}], 'member');
      expect(result.archived).toHaveLength(1);
      expect(result.previousAttempts).toEqual({});
    }
    const trade = {...successful, offeredListingId:'same-object'};
    const previousTrade = {...old, type:'TRADE_OFFER' as const, offeredListingId:'same-object'};
    const tradeResult = exchangeActivity([], [previousTrade,differentTrade], [trade], 'member');
    expect(tradeResult.previousAttempts).toEqual({new:[previousTrade]});
    expect(tradeResult.archived.map(x=>x.proposal.id)).toEqual(['different']);
  });
  it('does not imply that another requester was the beneficiary of this refused request', () => {
    expect(archivedRequestContext(old, listing('APPROVED','COMPLETED'), [{...successful, requesterId:'someone-else'}]))
      .toContain('Cette demande ancienne n’a pas abouti');
    expect(archivedRequestContext(old, listing('APPROVED','RESERVED'), [])).toContain('réservé');
    expect(archivedRequestContext(old, listing('APPROVED','AVAILABLE'), [])).toContain('disponible');
    expect(archivedRequestContext(old, listing('PENDING','AVAILABLE'), [])).toContain('non confirmée');
    expect(archivedRequestContext(old, undefined, [])).toContain('non confirmée');
    expect(archivedRequestContext(old, undefined, [{...successful, status:'CANCELLED'}])).toContain('non confirmée');
  });
});
