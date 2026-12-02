import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localChromePageSocket } from './m9-chrome-target.mjs';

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
