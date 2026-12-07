import assert from 'node:assert/strict';
import test from 'node:test';
import { UnauthorizedException } from '@nestjs/common';
import { MetricsController } from '../dist/metrics.controller.js';
import { GatewayMetrics } from '../dist/observability.js';

function configure(t, environment, token) {
  const values = { NODE_ENV: environment, METRICS_TOKEN: token };
  const previous = Object.fromEntries(
    Object.keys(values).map(key => [key, process.env[key]]),
  );
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function assertUnauthorized(controller, authorization) {
  assert.throws(() => controller.getMetrics(authorization), error => {
    assert.ok(error instanceof UnauthorizedException);
    assert.equal(error.getStatus(), 401);
    return true;
  });
}

test('allows local metrics without a configured token', t => {
  configure(t, 'test', undefined);
  const metrics = new GatewayMetrics();
  const controller = new MetricsController(metrics);
  assert.match(controller.getMetrics(), /projet_indiv26_process_resident_memory_bytes/);
});

test('rejects missing or blank token configuration in production without exposing metrics', t => {
  configure(t, 'production', undefined);
  const metrics = new GatewayMetrics();
  const spy = t.mock.method(metrics, 'metrics');
  const controller = new MetricsController(metrics);
  assertUnauthorized(controller, undefined);
  assertUnauthorized(controller, 'Bearer fixture-only');
  process.env.METRICS_TOKEN = '   ';
  assertUnauthorized(controller, undefined);
  assertUnauthorized(controller, 'Bearer fixture-only');
  assert.equal(spy.mock.callCount(), 0);
});

test('requires a valid bearer token whenever one is configured', t => {
  const token = 'fixture-only';
  configure(t, 'production', '  ' + token + '  ');
  const metrics = new GatewayMetrics();
  const spy = t.mock.method(metrics, 'metrics');
  const controller = new MetricsController(metrics);

  for (const environment of ['production', 'test']) {
    process.env.NODE_ENV = environment;
    for (const authorization of [
      undefined,
      '',
      '   ',
      'Bearer',
      'Basic ' + token,
      'Bearer short',
      'Bearer fixture-onlx',
      'Bearer ' + token + ' extra',
    ]) {
      assertUnauthorized(controller, authorization);
    }
  }
  assert.equal(spy.mock.callCount(), 0);

  for (const environment of ['production', 'test']) {
    process.env.NODE_ENV = environment;
    assert.match(controller.getMetrics('Bearer ' + token), /projet_indiv26_process_resident_memory_bytes/);
    assert.match(controller.getMetrics('  bEaReR  ' + token + '  '), /projet_indiv26_process_resident_memory_bytes/);
  }
  assert.equal(spy.mock.callCount(), 4);
});

test('exports cumulative histogram buckets and exact HTTP counters', () => {
  const metrics = new GatewayMetrics();
  metrics.observe('GET', '/api/listings', 200, 0.125);
  metrics.observe('GET', '/api/listings', 200, 0.5);
  const lines = metrics.metrics().split('\n');
  const labels = 'method="GET",route="/api/listings",status_code="200"';
  const histogram = 'projet_indiv26_http_request_duration_seconds';

  assert.ok(lines.includes('projet_indiv26_http_requests_total{' + labels + '} 2'));
  for (const [bucket, count] of [['0.01', 0], ['0.025', 0], ['0.05', 0], ['0.1', 0], ['0.25', 1], ['0.5', 2], ['1', 2], ['2.5', 2], ['5', 2], ['+Inf', 2]]) {
    assert.ok(
      lines.includes(histogram + '_bucket{' + labels + ',le="' + bucket + '"} ' + count),
      'Unexpected cumulative bucket ' + bucket,
    );
  }
  assert.ok(lines.includes(histogram + '_count{' + labels + '} 2'));
  assert.ok(lines.includes(histogram + '_sum{' + labels + '} 0.625'));
});
