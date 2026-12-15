import type { Listing, MarketplaceProposal, MarketplaceTransaction } from './types';

export function listingState(listing: Pick<Listing, 'status' | 'availabilityStatus' | 'operationType'>) {
  if (listing.status === 'PENDING') return { key: 'pending', label: 'En modération' };
  if (listing.status === 'REJECTED') return { key: 'rejected', label: 'À corriger' };
  if (listing.availabilityStatus === 'COMPLETED') return {
    key: 'completed', label: listing.operationType === 'DONATION' ? 'Don effectué' : 'Troc réalisé',
  };
  if (listing.availabilityStatus === 'RESERVED') return { key: 'reserved', label: 'Réservée' };
  return { key: 'approved', label: 'Disponible' };
}

export function listingCounts(listings: Listing[]) {
  const counts = { approved: 0, reserved: 0, pending: 0, rejected: 0, completed: 0 };
  for (const listing of listings) counts[listingState(listing).key as keyof typeof counts]++;
  return counts;
}

export function transactionPerspective(transaction: MarketplaceTransaction, subject: string) {
  const owner = transaction.ownerId === subject;
  if (!owner && transaction.requesterId !== subject) return null;
  const trade = Boolean(transaction.offeredListingId);
  return {
    kind: trade ? 'trade' as const : owner ? 'given' as const : 'received' as const,
    outgoingId: owner ? transaction.targetListingId : transaction.offeredListingId,
    incomingId: owner ? transaction.offeredListingId : transaction.targetListingId,
    mine: owner ? transaction.ownerConfirmedAt : transaction.requesterConfirmedAt,
    other: owner ? transaction.requesterConfirmedAt : transaction.ownerConfirmedAt,
  };
}

export function exchangeActivity(received: MarketplaceProposal[], sent: MarketplaceProposal[],
  transactions: MarketplaceTransaction[], subject: string) {
  const ownTransactions = Array.from(new Map(transactions.filter(t => transactionPerspective(t, subject))
    .map(t => [t.id, t])).values());
  const linked = new Set(ownTransactions.map(t => t.proposalId));
  const pendingReceived = received.filter(p => p.status === 'PENDING' && !linked.has(p.id));
  const pendingSent = sent.filter(p => p.status === 'PENDING' && !linked.has(p.id));
  const unmatchedAccepted = [...received, ...sent].filter(p => p.status === 'ACCEPTED' && !linked.has(p.id));
  const closedRequests = [...received.map(proposal => ({ proposal, incoming: true })),
    ...sent.map(proposal => ({ proposal, incoming: false }))]
    .filter(({ proposal }) => !linked.has(proposal.id) && (proposal.status === 'REJECTED' || proposal.status === 'CANCELLED'));
  const ongoing = ownTransactions.filter(t => t.status === 'IN_PROGRESS');
  const history = ownTransactions.filter(t => t.status !== 'IN_PROGRESS');
  const completed = history.filter(t => t.status === 'COMPLETED');
  // Consolidate only attempts for exactly the same participants and objects.
  // Never rewrite a refusal in storage or hide another member's failed request.
  const previousAttempts: Record<string, MarketplaceProposal[]> = {};
  const archived = closedRequests.filter(({ proposal, incoming }) => {
    const successful = completed.find(t =>
      t.targetListingId === proposal.targetListingId &&
      t.requesterId === proposal.requesterId &&
      t.offeredListingId === proposal.offeredListingId &&
      (incoming ? t.ownerId === subject : t.requesterId === subject));
    if (!successful) return true;
    (previousAttempts[successful.id] ??= []).push(proposal);
    return false;
  });
  const counts = { given: 0, received: 0, trade: 0, toConfirm: 0 };
  for (const t of completed) {
    const perspective = transactionPerspective(t, subject);
    if (perspective) counts[perspective.kind]++;
  }
  counts.toConfirm = ongoing.filter(t => !transactionPerspective(t, subject)?.mine).length;
  return { pendingReceived, pendingSent, unmatchedAccepted, archived, previousAttempts, ongoing, history, counts };
}

/** A request's historical outcome and an object's present availability are separate facts. */
export function archivedRequestContext(proposal: MarketplaceProposal,
  listing: Listing | undefined, transactions: MarketplaceTransaction[]) {
  const successful = transactions.find(t => t.status === 'COMPLETED'
    && t.targetListingId === proposal.targetListingId
    && t.requesterId === proposal.requesterId && t.proposalId !== proposal.id);
  if (successful) return 'Une autre demande pour cet objet a abouti. Voir l’historique des transactions.';
  if (listing?.availabilityStatus === 'COMPLETED') return 'Cet objet a été attribué. Cette demande ancienne n’a pas abouti.';
  if (listing?.availabilityStatus === 'RESERVED') return 'Cet objet est actuellement réservé.';
  if (listing?.availabilityStatus === 'AVAILABLE' && listing.status === 'APPROVED') return 'Cet objet est actuellement disponible.';
  return 'Disponibilité actuelle non confirmée.';
}
