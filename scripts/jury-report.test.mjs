import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serializeJuryReport } from './jury-report.mjs';

const id = n => 'c' + String(n).padStart(24, '0');
const input = () => ({
  sha: 'a'.repeat(40),
  readiness: 'READY_FOR_REVIEW',
  listings: {
    'don-lampe': id(1), 'don-etagere': id(2),
    'troc-sac': id(3), 'troc-livres': id(4),
  },
  proposals: { rejected: id(5), donationAccepted: id(6), tradeAccepted: id(7) },
});

test('preserves the exact historic jury report contract and supports a local null SHA', () => {
  const fixture = input();
  const report = serializeJuryReport(fixture);
  assert.ok(report.endsWith('\n'));
  assert.deepEqual(JSON.parse(report), {
    ...fixture,
    outcomes: {
      donationRejected: 'REJECTED', donationAccepted: 'COMPLETED',
      trade: 'COMPLETED', adminRbac: 'PASS',
      media: '20/20 byte-identical after browser upload', notificationRejectedUnique: 'PASS',
    },
  });
  assert.equal(JSON.parse(serializeJuryReport({ ...fixture, sha: null })).sha, null);
});

test('projects only the seven named identifiers and ignores response bodies and extra properties', () => {
  const fixture = input();
  fixture.token = 'must-not-write';
  fixture.listings.raw = { email: 'must-not-write' };
  fixture.proposals.raw = 'must-not-write';
  fixture.outcomes = { trade: 'must-not-write' };
  assert.ok(!serializeJuryReport(fixture).includes('must-not-write'));
  assert.equal(Object.keys(JSON.parse(serializeJuryReport(fixture)).listings).length, 4);
});

test('rejects invalid revisions and readiness', () => {
  for (const sha of [undefined, 123, 'a'.repeat(39), 'A'.repeat(40), 'a'.repeat(40) + '\n']) {
    assert.throws(() => serializeJuryReport({ ...input(), sha }), /revision/);
  }
  for (const readiness of [undefined, null, 'DRAFT_NOT_READY', 'READY_FOR_REVIEW\n']) {
    assert.throws(() => serializeJuryReport({ ...input(), readiness }), /readiness/);
  }
});

test('rejects arbitrary content, paths, objects, missing IDs and oversized strings in every field', () => {
  for (const group of ['listings', 'proposals']) {
    for (const key of Object.keys(input()[group])) {
      for (const invalid of [undefined, null, {}, 123, '../private', '<script>', 'c' + 'x'.repeat(25), id(1) + '\n']) {
        const fixture = input();
        fixture[group][key] = invalid;
        assert.throws(() => serializeJuryReport(fixture), /identifier/);
      }
    }
    const fixture = input();
    fixture[group] = null;
    assert.throws(() => serializeJuryReport(fixture), /identifier/);
  }
});

test('rejects duplicate listing or proposal IDs', () => {
  const a = input(); a.listings['don-etagere'] = a.listings['don-lampe'];
  assert.throws(() => serializeJuryReport(a), /Duplicate/);
  const b = input(); b.proposals.tradeAccepted = b.proposals.rejected;
  assert.throws(() => serializeJuryReport(b), /Duplicate/);
});
