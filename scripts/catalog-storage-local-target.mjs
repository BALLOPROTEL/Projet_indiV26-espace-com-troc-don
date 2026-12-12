import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const projectPattern = /^simp03-storage-[a-f0-9]{24}$/;
const databaseUrl = 'postgresql://app:app_local_change_me@127.0.0.1:55443/simp03_storage_local?schema=catalog';
const targets = [
  { service: 'postgres', image: 'projet-indiv26-postgres:sec03-local', port: '5432/tcp', hostPort: '55443', mount: '/var/lib/postgresql/data', volume: 'projet_indiv26_pgdata' },
  { service: 'minio', image: 'projet-indiv26-minio:lot9b-local', port: '9000/tcp', hostPort: '19100', mount: '/data', volume: 'projet_indiv26_minio_data' },
];

export function validateModel(project, model) {
  assert.match(project ?? '', projectPattern);
  assert.equal(model.name, project);
  for (const [key, volume] of Object.entries(model.volumes)) {
    assert.equal(volume.name, project + '_' + key);
    assert.ok(!volume.external, 'External fixture volume forbidden');
  }
  for (const target of targets) {
    const mounts = model.services[target.service].volumes;
    assert.equal(mounts.length, 1);
    assert.equal(mounts[0].type, 'volume');
    assert.equal(mounts[0].source, target.volume);
    assert.equal(mounts[0].target, target.mount);
    assert.ok(model.volumes[target.volume]);
  }
}

export function validateTarget(env, postgres, minio) {
  const project = env.CATALOG_STORAGE_FIXTURE_PROJECT;
  assert.match(project ?? '', projectPattern);
  assert.equal(env.CATALOG_DATABASE_URL, databaseUrl);
  assert.equal(env.S3_ENDPOINT, 'http://127.0.0.1:19100');
  assert.equal(env.S3_BUCKET, 'listing-images');
  assert.equal(env.S3_FORCE_PATH_STYLE, 'true');
  for (const [index, container] of [postgres, minio].entries()) {
    const target = targets[index];
    assert.equal(container.Config.Labels['com.docker.compose.project'], project);
    assert.equal(container.Config.Labels['com.docker.compose.service'], target.service);
    assert.equal(container.Config.Image, target.image);
    assert.equal(container.State.Health.Status, 'healthy');
    assert.deepEqual(container.NetworkSettings.Ports[target.port], [{ HostIp: '127.0.0.1', HostPort: target.hostPort }]);
    const data = container.Mounts.filter(entry => entry.Destination === target.mount);
    assert.equal(data.length, 1);
    assert.equal(data[0].Type, 'volume');
    assert.equal(data[0].Name, project + '_' + target.volume);
  }
}

export function inspect(id, execute = execFileSync) {
  assert.match(id ?? '', /^[a-f0-9]{64}$/);
  const result = JSON.parse(execute('docker', ['inspect', id], { encoding: 'utf8' }));
  assert.equal(result.length, 1);
  assert.equal(result[0].Id, id);
  return result[0];
}

export function verify(env, execute = execFileSync) {
  validateTarget(env, inspect(env.CATALOG_STORAGE_FIXTURE_POSTGRES, execute), inspect(env.CATALOG_STORAGE_FIXTURE_MINIO, execute));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--model') {
    validateModel(process.env.CATALOG_STORAGE_FIXTURE_PROJECT, JSON.parse(readFileSync(0, 'utf8')));
  } else {
    verify(process.env);
  }
}
