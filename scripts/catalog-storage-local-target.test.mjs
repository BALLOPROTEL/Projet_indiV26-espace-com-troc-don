import assert from 'node:assert/strict';
import test from 'node:test';
import { inspect, validateModel, validateTarget, verify } from './catalog-storage-local-target.mjs';

const project = 'simp03-storage-0123456789abcdef01234567';
const env = {
  CATALOG_STORAGE_FIXTURE_PROJECT: project,
  CATALOG_DATABASE_URL: 'postgresql://app:app_local_change_me@127.0.0.1:55443/simp03_storage_local?schema=catalog',
  S3_ENDPOINT: 'http://127.0.0.1:19100', S3_BUCKET: 'listing-images', S3_FORCE_PATH_STYLE: 'true',
};
function fixture(service, image, port, hostPort, mount, volume) {
  return {
    Config: { Image: image, Labels: { 'com.docker.compose.project': project, 'com.docker.compose.service': service } },
    State: { Health: { Status: 'healthy' } },
    NetworkSettings: { Ports: { [port]: [{ HostIp: '127.0.0.1', HostPort: hostPort }] } },
    Mounts: [{ Destination: mount, Type: 'volume', Name: project + '_' + volume }],
  };
}
const pg = () => fixture('postgres', 'projet-indiv26-postgres:sec03-local', '5432/tcp', '55443', '/var/lib/postgresql/data', 'projet_indiv26_pgdata');
const minio = () => fixture('minio', 'projet-indiv26-minio:lot9b-local', '9000/tcp', '19100', '/data', 'projet_indiv26_minio_data');
const model = () => ({
  name: project,
  volumes: {
    projet_indiv26_pgdata: { name: project + '_projet_indiv26_pgdata' },
    projet_indiv26_minio_data: { name: project + '_projet_indiv26_minio_data' },
  },
  services: {
    postgres: { volumes: [{ type: 'volume', source: 'projet_indiv26_pgdata', target: '/var/lib/postgresql/data' }] },
    minio: { volumes: [{ type: 'volume', source: 'projet_indiv26_minio_data', target: '/data' }] },
  },
});

test('accepts only the isolated fixture target and model', () => {
  assert.doesNotThrow(() => validateModel(project, model()));
  assert.doesNotThrow(() => validateTarget(env, pg(), minio()));
});
test('rejects a user database URL and normal Compose project', () => {
  assert.throws(() => validateTarget({ ...env, CATALOG_DATABASE_URL: 'postgresql://other/database' }, pg(), minio()));
  const target = pg();
  target.Config.Labels['com.docker.compose.project'] = 'projet-indiv26';
  assert.throws(() => validateTarget(env, target, minio()));
  assert.throws(() => validateModel('projet-indiv26', model()));
});
test('rejects non-loopback ports and unexpected host port', () => {
  const target = minio();
  target.NetworkSettings.Ports['9000/tcp'][0].HostIp = '0.0.0.0';
  assert.throws(() => validateTarget(env, pg(), target));
  const database = pg();
  database.NetworkSettings.Ports['5432/tcp'][0].HostPort = '5433';
  assert.throws(() => validateTarget(env, database, minio()));
});
test('rejects reused, external or bind-mounted data volumes', () => {
  const target = pg();
  target.Mounts[0].Name = 'projet-indiv26_projet_indiv26_pgdata';
  assert.throws(() => validateTarget(env, target, minio()));
  const storage = minio();
  storage.Mounts[0].Type = 'bind';
  assert.throws(() => validateTarget(env, pg(), storage));
  const config = model();
  config.volumes.projet_indiv26_pgdata.external = true;
  assert.throws(() => validateModel(project, config));
  const bind = model();
  bind.services.minio.volumes[0].type = 'bind';
  assert.throws(() => validateModel(project, bind));
});
test('verifies exact container IDs before accepting Docker metadata', () => {
  const pgId = 'a'.repeat(64);
  const minioId = 'b'.repeat(64);
  const execute = (command, args) => {
    assert.equal(command, 'docker');
    assert.equal(args[0], 'inspect');
    return JSON.stringify([{ ...(args[1] === pgId ? pg() : minio()), Id: args[1] }]);
  };
  verify({ ...env, CATALOG_STORAGE_FIXTURE_POSTGRES: pgId, CATALOG_STORAGE_FIXTURE_MINIO: minioId }, execute);
  assert.throws(() => inspect('normal-container', execute));
  assert.throws(() => inspect(pgId, () => '[]'));
  assert.throws(() => inspect(pgId, () => JSON.stringify([{ Id: minioId }])));
});
