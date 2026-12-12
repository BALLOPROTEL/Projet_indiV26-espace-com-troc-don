import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discoverLocalChromePageSocket, localChromePageSocket } from './m9-chrome-target.mjs';

const port = 12345;
const id = 'A0123456789ABCDEF0123456789ABCDE';
const endpoint = `ws://127.0.0.1:${port}/devtools/page/${id}`;
const page = { type: 'page', id, webSocketDebuggerUrl: endpoint };

test('accepts only the page endpoint of the launched local Chrome instance', () => {
  assert.equal(localChromePageSocket(page, port), endpoint);
});

test('rejects remote, mismatched and malformed WebSocket endpoints', () => {
  for (const url of [
    endpoint.replace('127.0.0.1', 'example.invalid'),
    endpoint.replace('127.0.0.1', 'localhost'),
    endpoint.replace(':12345', ':12346'),
    endpoint.replace('ws:', 'wss:'),
    endpoint.replace('127.0.0.1', 'user@127.0.0.1'),
    endpoint.replace('/page/', '/browser/'),
    endpoint.replace(id, 'B'.repeat(32)),
    endpoint + '?extra=true',
    endpoint + '#fragment',
    undefined,
  ]) {
    assert.throws(() => localChromePageSocket({ ...page, webSocketDebuggerUrl: url }, port),
      /Chrome page target URL/);
  }
});

test('rejects invalid page identifiers and target types', () => {
  for (const candidate of [
    null, { ...page, type: 'browser' },
    { ...page, id: '../browser' }, { ...page, id: 'A'.repeat(31) },
    { ...page, id: 'A'.repeat(33) }, { ...page, id: 123 },
  ]) assert.throws(() => localChromePageSocket(candidate, port), /Invalid Chrome page target/);
});

test('rejects invalid or nonnumeric debugging ports', () => {
  for (const value of [0, -1, 65536, 1.5, '12345', NaN]) {
    assert.throws(() => localChromePageSocket(page, value), /Invalid Chrome debugging port/);
  }
});

test('discovers the local page without following HTTP redirects', async () => {
  const fetchTargets = async (url, options) => {
    assert.equal(url, `http://127.0.0.1:${port}/json/list`);
    assert.deepEqual(options, { redirect: 'error' });
    return { status: 200, json: async () => [null, { type: 'worker' }, page] };
  };
  assert.equal(await discoverLocalChromePageSocket(port, fetchTargets), endpoint);
});

test('rejects invalid discovery responses and does not fall back to another origin', async () => {
  const response = (status, data) => async () => ({ status, json: async () => data });
  await assert.rejects(discoverLocalChromePageSocket(port, response(302, [page])),
    /Chrome target discovery failed/);
  await assert.rejects(discoverLocalChromePageSocket(port, response(200, {})),
    /Invalid Chrome target list/);
  await assert.rejects(discoverLocalChromePageSocket(port, response(200, [])),
    /Invalid Chrome page target/);
  await assert.rejects(discoverLocalChromePageSocket(port, response(200, [
    { ...page, webSocketDebuggerUrl: endpoint.replace('127.0.0.1', 'example.invalid') },
  ])), /Chrome page target URL/);
  await assert.rejects(discoverLocalChromePageSocket(port, async () => {
    throw new Error('Discovery unavailable');
  }), /Discovery unavailable/);
});

test('validates the debugging port before making a discovery request', async () => {
  await assert.rejects(discoverLocalChromePageSocket(0, async () => {
    assert.fail('invalid port must not trigger fetch');
  }), /Invalid Chrome debugging port/);
});
