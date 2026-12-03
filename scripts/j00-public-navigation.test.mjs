import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runJ00PublicNavigation } from './j00-public-navigation.mjs';

// Test the orchestration contract, not the real browser or the application.
// The separate Integration & E2E run remains the authoritative browser proof.
function harness({ failClick = false, responseStatus = 201, failReceipt = false } = {}) {
  const calls = [];
  const apiResponses = [];
  return {
    calls,
    deps: {
      projectName: 'projet-indiv26-m6-ci',
      apiResponses,
      command: async (method, params) => { calls.push(['command', method, params]); },
      journeyOpen: async (route, selector, label) => { calls.push(['open', route, selector, label]); },
      evaluate: async expression => {
        calls.push(['evaluate', expression]);
        if (failClick && expression.includes('notre-histoire')) return false;
        if (expression.includes('b.click()')) apiResponses.push({ path: '/api/contact', status: responseStatus });
        if (expression.includes('not-found-title') && expression.includes('textContent.trim()')) return 'Cette page s’est égarée.';
        return true;
      },
      waitUntil: async (label, predicate) => {
        calls.push(['wait', label, predicate]);
        if (failReceipt && label === 'J00.1 real contact receipt') throw new Error('receipt missing');
      },
      journeyScreenshot: async name => { calls.push(['screenshot', name]); },
    },
  };
}

test('orchestration requires footer destinations, a receipt, anonymous privacy gate and home recovery', async () => {
  const { calls, deps } = harness();
  await runJ00PublicNavigation(deps);
  assert.deepEqual(calls.filter(c => c[0] === 'screenshot').map(c => c[1]), [
    'j00-public-notre-histoire', 'j00-public-faq', 'j00-public-confidentialite',
    'j00-public-conditions', 'j00-public-mentions-legales', 'j00-public-contact',
    'j00-contact-receipt', 'j00-privacy-anonymous', 'j00-not-found',
  ]);
  assert.ok(calls.some(c => c[0] === 'wait' && c[1] === 'J00.1 real contact receipt' && c[2].includes('Référence')));
  assert.ok(calls.some(c => c[0] === 'wait' && c[1] === 'J00.1 anonymous privacy gate' && c[2].includes('disabled===true')));
  assert.equal(calls.at(-1)[1], 'J00.1 return from not-found');
});

test('rejects a non-isolated project before any browser action', async () => {
  const { calls, deps } = harness();
  await assert.rejects(runJ00PublicNavigation({ ...deps, projectName: 'production' }), /projet-indiv26-m6-ci/);
  assert.deepEqual(calls, []);
});

test('stops when a footer link is missing', async () => {
  const { calls, deps } = harness({ failClick: true });
  await assert.rejects(runJ00PublicNavigation(deps), /missing footer link/);
  assert.equal(calls.some(c => c[0] === 'screenshot'), false);
});

test('a contact UI receipt cannot certify a failed API request', async () => {
  for (const responseStatus of [199, 300, 500]) {
    const { calls, deps } = harness({ responseStatus });
    await assert.rejects(runJ00PublicNavigation(deps), /real successful API response/);
    assert.equal(calls.some(c => c[1] === 'j00-contact-receipt'), false);
  }
});

test('a successful API response cannot replace a missing UI receipt', async () => {
  const { calls, deps } = harness({ failReceipt: true });
  await assert.rejects(runJ00PublicNavigation(deps), /receipt missing/);
  assert.equal(calls.some(c => c[1] === 'j00-contact-receipt'), false);
});
