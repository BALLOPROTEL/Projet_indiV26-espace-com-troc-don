import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const prepare = fileURLToPath(new URL('./prepare-codespaces.mjs', import.meta.url));

test('fresh Codespace generates active configuration without creating the retired package', t => {
  const root = mkdtempSync(join(tmpdir(), 'codespaces-prepare-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const services = ['gateway', 'catalog-service', 'marketplace-service', 'notification-service', 'commerce-service', 'web'];
  for (const service of services) {
    mkdirSync(join(root, 'apps', service), { recursive: true });
  }
  mkdirSync(join(root, 'infra/keycloak'), { recursive: true });
  writeFileSync(join(root, 'infra/keycloak/projet-indiv26-realm.json'), JSON.stringify({ clients: [{ clientId: 'web' }] }));
  const env = {
    ...process.env,
    CODESPACES: 'true',
    CODESPACE_NAME: 'fixture',
    GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: 'example.invalid',
  };
  const run = () => execFileSync(process.execPath, [prepare], { cwd: root, env });
  assert.doesNotThrow(run);
  assert.equal(existsSync(join(root, 'apps', 'api')), false);
  assert.equal(existsSync(join(root, '.env')), false);
  for (const service of services.filter(name => !['web', 'commerce-service'].includes(name))) {
    assert.ok(readFileSync(join(root, 'apps', service, '.env'), 'utf8').includes('PORT='));
  }
  assert.ok(readFileSync(join(root, 'apps/web/.env.local'), 'utf8').includes('NEXT_PUBLIC_API_URL=/api'));
  assert.ok(readFileSync(join(root, '.codespaces/codespace.env'), 'utf8').includes('WEB_PUBLIC_URL=https://fixture-3001.example.invalid'));
  const realm = JSON.parse(readFileSync(join(root, '.codespaces/keycloak-realm.json'), 'utf8'));
  assert.deepEqual(realm.clients[0].redirectUris, ['https://fixture-3001.example.invalid/*']);
  writeFileSync(join(root, '.env'), 'USER_SETTING=preserve\n');
  assert.doesNotThrow(run);
  assert.equal(readFileSync(join(root, '.env'), 'utf8'), 'USER_SETTING=preserve\n');
  assert.equal(existsSync(join(root, 'apps', 'api')), false);
});
