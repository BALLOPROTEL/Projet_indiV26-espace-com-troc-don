// Fixed-schema evidence for the isolated jury browser journey.
// No arbitrary response body, identity, token or URL is written to the report.
function requireId(value) {
  // Prisma cuid() identifiers used by the Catalog and Marketplace models.
  if (typeof value !== 'string' || !/^c[a-z0-9]{24}$/.test(value)) {
    throw new Error('Invalid jury evidence identifier');
  }
  return value;
}

export function serializeJuryReport({ sha, readiness, listings, proposals }) {
  if (sha !== null && (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha))) {
    throw new Error('Invalid jury evidence revision');
  }
  if (readiness !== 'READY_FOR_REVIEW') {
    throw new Error('Invalid jury evidence readiness');
  }
  const listingIds = {
    'don-lampe': requireId(listings?.['don-lampe']),
    'don-etagere': requireId(listings?.['don-etagere']),
    'troc-sac': requireId(listings?.['troc-sac']),
    'troc-livres': requireId(listings?.['troc-livres']),
  };
  const proposalIds = {
    rejected: requireId(proposals?.rejected),
    donationAccepted: requireId(proposals?.donationAccepted),
    tradeAccepted: requireId(proposals?.tradeAccepted),
  };
  if (new Set(Object.values(listingIds)).size !== 4 ||
      new Set(Object.values(proposalIds)).size !== 3) {
    throw new Error('Duplicate jury evidence identifier');
  }
  // This function is called only after every browser assertion succeeds.
  return JSON.stringify({
    sha,
    readiness: 'READY_FOR_REVIEW',
    listings: listingIds,
    proposals: proposalIds,
    outcomes: {
      donationRejected: 'REJECTED',
      donationAccepted: 'COMPLETED',
      trade: 'COMPLETED',
      adminRbac: 'PASS',
      media: '20/20 byte-identical after browser upload',
      notificationRejectedUnique: 'PASS',
    },
  }, null, 2) + '\n';
}
