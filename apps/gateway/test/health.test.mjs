import assert from 'node:assert/strict';
import test from 'node:test';
import { HealthController } from '../dist/health.controller.js';

const catalog = (process.env.CATALOG_SERVICE_URL ?? 'http://127.0.0.1:3101') + '/health/ready';
const marketplace = (process.env.MARKETPLACE_SERVICE_URL ?? 'http://127.0.0.1:3102') + '/health/ready';

test('Gateway readiness only depends on the active required business services', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(url);
    return { ok: true };
  });
  const health = new HealthController();
  assert.deepEqual(health.live(), { status: 'ok', service: 'gateway' });
  assert.deepEqual(await health.ready(), {
    status: 'ready', service: 'gateway', dependencies: ['catalog', 'marketplace'],
  });
  assert.deepEqual(calls, [catalog, marketplace]);
});

test('Gateway readiness fails closed on a required dependency HTTP or network failure', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (url === catalog) return { ok: false };
    if (url === marketplace) throw new Error('unavailable');
    throw new Error('Unexpected dependency');
  });
  await assert.rejects(new HealthController().ready(), error => {
    assert.equal(error.getStatus(), 503);
    assert.deepEqual(error.getResponse(), {
      status: 'unavailable', service: 'gateway', unavailable: ['catalog', 'marketplace'],
    });
    return true;
  });
});
