import assert from 'node:assert/strict';

// Only connect to a page of the local Chrome instance launched for this run.
export function localChromePageSocket(page, port) {
  assert.ok(Number.isInteger(port) && port > 0 && port < 65536, 'Invalid Chrome debugging port');
  assert.ok(page?.type === 'page' && typeof page.id === 'string' &&
    /^[a-fA-F0-9]{32}$/.test(page.id), 'Invalid Chrome page target');

  const endpoint = `ws://127.0.0.1:${port}/devtools/page/${page.id}`;
  assert.equal(typeof page.webSocketDebuggerUrl, 'string', 'Missing Chrome page target URL');
  assert.ok(page.webSocketDebuggerUrl === endpoint, 'Unexpected Chrome page target URL');
  return endpoint;
}
