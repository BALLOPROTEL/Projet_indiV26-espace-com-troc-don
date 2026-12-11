import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { assertDisjointWebCoverage, normalizeReports } from './sonar-normalize-lcov.mjs';

const services = ['catalog-service', 'marketplace-service', 'notification-service', 'commerce-service', 'gateway', 'web'];

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'sonar-lcov-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const service of services) {
    mkdirSync(join(root, 'apps', service, 'src'), { recursive: true });
    mkdirSync(join(root, 'coverage', service), { recursive: true });
    writeFileSync(join(root, 'apps', service, 'src', 'sample.ts'), 'export const value = 1;\n');
    writeFileSync(join(root, 'coverage', service, 'lcov.info'), 'TN:\nSF:src/sample.ts\nDA:1,1\nend_of_record\n');
  }
  return root;
}

function report(root, service, content) {
  writeFileSync(join(root, 'coverage', service, 'lcov.info'), content);
}

test('normalizes app-relative, repository-relative and absolute source paths without altering counters', t => {
  const root = fixture(t);
  report(root, 'catalog-service', 'SF:apps/catalog-service/src/sample.ts\nDA:1,2\nend_of_record\n');
  report(root, 'commerce-service', 'SF:' + join(root, 'apps/commerce-service/src/sample.ts') + '\nDA:1,0\nend_of_record\n');
  normalizeReports(root);
  for (const service of services) {
    const data = readFileSync(join(root, 'reports/sonar', service + '.lcov'), 'utf8');
    assert.ok(data.includes('SF:apps/' + service + '/src/sample.ts\n'));
    const count = service === 'catalog-service' ? 2 : service === 'commerce-service' ? 0 : 1;
    assert.ok(data.includes('DA:1,' + count + '\n'));
  }
});

test('rejects missing source files', t => {
  const root = fixture(t);
  report(root, 'marketplace-service', 'SF:src/missing.ts\n');
  assert.throws(() => normalizeReports(root), /Unresolved or out-of-scope/);
});

test('rejects paths belonging to another service', t => {
  const root = fixture(t);
  report(root, 'marketplace-service', 'SF:../catalog-service/src/sample.ts\n');
  assert.throws(() => normalizeReports(root), /Unresolved or out-of-scope/);
});

test('rejects an empty report and a missing report', t => {
  const root = fixture(t);
  report(root, 'marketplace-service', 'TN:\n');
  assert.throws(() => normalizeReports(root), /No source records/);
  rmSync(join(root, 'coverage/marketplace-service/lcov.info'));
  assert.throws(() => normalizeReports(root), { code: 'ENOENT' });
});

test('rejects Gateway coverage attributed to compiled JavaScript', t => {
  const root = fixture(t);
  mkdirSync(join(root, 'apps/gateway/dist'));
  writeFileSync(join(root, 'apps/gateway/dist/sample.js'), 'exports.value = 1;\n');
  report(root, 'gateway', 'SF:dist/sample.js\nDA:1,1\nend_of_record\n');
  assert.throws(() => normalizeReports(root), /Gateway LCOV must reference TypeScript sources/);
});

test('rejects undefined or out-of-range LCOV source coordinates without rewriting counters', t => {
  const root = fixture(t);
  for (const invalid of ['FN:undefined,stripApiPrefix', 'BRDA:undefined,1,0,26', 'DA:2,1', 'DA:0,1']) {
    report(root, 'gateway', 'SF:src/sample.ts\nDA:1,1\n' + invalid + '\nend_of_record\n');
    assert.throws(() => normalizeReports(root), /Invalid LCOV (DA|FN|BRDA) line/);
  }
});

test('accepts valid branch and function coordinates and preserves reporter summaries', t => {
  const root = fixture(t);
  const counters = 'FN:1,value\nBRDA:1,0,0,1\nDA:1,1\nLF:2\nLH:2\nend_of_record\n';
  report(root, 'gateway', 'SF:src/sample.ts\n' + counters);
  normalizeReports(root);
  assert.equal(readFileSync(join(root, 'reports/sonar/gateway.lcov'), 'utf8'),
    'SF:apps/gateway/src/sample.ts\n' + counters);
});

test('normalizes actual Web TSX source paths and rejects coverage of test files', t => {
  const root = fixture(t);
  mkdirSync(join(root, 'apps/web/components'));
  writeFileSync(join(root, 'apps/web/components/card.tsx'), 'export const Card = () => null;\n');
  report(root, 'web', 'SF:components/card.tsx\nDA:1,1\nend_of_record\n');
  normalizeReports(root);
  assert.match(readFileSync(join(root, 'reports/sonar/web.lcov'), 'utf8'),
    /^SF:apps\/web\/components\/card\.tsx$/m);
  writeFileSync(join(root, 'apps/web/components/card.test.tsx'), 'export {};\n');
  report(root, 'web', 'SF:components/card.test.tsx\nDA:1,1\nend_of_record\n');
  assert.throws(() => normalizeReports(root), /Web LCOV must reference production TypeScript/);
});

test('rejects Web test directories and spec files, but accepts similarly named production directories', t => {
  const root = fixture(t);
  for (const dir of ['test', 'tests', 'src/__tests__', 'src/contest']) {
    mkdirSync(join(root, 'apps/web', dir), { recursive: true });
    writeFileSync(join(root, 'apps/web', dir, 'sample.ts'), 'export const value = 1;\n');
  }
  writeFileSync(join(root, 'apps/web/src/sample.spec.ts'), 'export {};\n');
  for (const source of ['test/sample.ts', 'tests/sample.ts', 'src/__tests__/sample.ts', 'src/sample.spec.ts']) {
    report(root, 'web', 'SF:' + source + '\nDA:1,1\nend_of_record\n');
    assert.throws(() => normalizeReports(root), /Web LCOV must reference production TypeScript/);
  }
  report(root, 'web', 'SF:src/contest/sample.ts\nDA:1,1\nend_of_record\n');
  assert.doesNotThrow(() => normalizeReports(root));
});

test('rejects duplicate Web source coverage across the native report and tools', t => {
  const root = fixture(t);
  normalizeReports(root);
  const path = join(root, 'reports/sonar/tools.lcov');
  writeFileSync(path, 'SF:scripts/example.mjs\nend_of_record\n');
  assert.doesNotThrow(() => assertDisjointWebCoverage(root));
  writeFileSync(path, 'SF:apps/web/src/sample.ts\nend_of_record\n');
  assert.throws(() => assertDisjointWebCoverage(root), /Duplicate Web LCOV source/);
  writeFileSync(path, 'TN:\n');
  assert.throws(() => assertDisjointWebCoverage(root), /Missing LCOV source records/);
});
