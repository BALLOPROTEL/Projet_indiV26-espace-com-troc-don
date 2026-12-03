import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Only these Dockerfiles and targets are equivalent between Compose and Kind.
// Web has different compiled public origins; Keycloak uses a different image.
export const compatibleImages = [
  ['legacy-api', 'projet-indiv26-legacy-api:m7-local', 'apps/api/Dockerfile'],
  ['legacy-migrate', 'projet-indiv26-legacy-migrate:m7-local', 'apps/api/Dockerfile', 'migration'],
  ['gateway', 'projet-indiv26-gateway:m7-local', 'apps/gateway/Dockerfile'],
  ['catalog-service', 'projet-indiv26-catalog-service:m7-local', 'apps/catalog-service/Dockerfile'],
  ['catalog-migrate', 'projet-indiv26-catalog-migrate:m7-local', 'apps/catalog-service/Dockerfile', 'migration'],
  ['marketplace-service', 'projet-indiv26-marketplace-service:m7-local', 'apps/marketplace-service/Dockerfile'],
  ['marketplace-migrate', 'projet-indiv26-marketplace-migrate:m7-local', 'apps/marketplace-service/Dockerfile', 'migration'],
  ['notification-service', 'projet-indiv26-notification-service:m8-local', 'apps/notification-service/Dockerfile'],
  ['notification-migrate', 'projet-indiv26-notification-migrate:m8-local', 'apps/notification-service/Dockerfile', 'migration'],
  ['commerce-service', 'projet-indiv26-commerce-service:l5a-local', 'apps/commerce-service/Dockerfile'],
  ['commerce-migrate', 'projet-indiv26-commerce-migrate:l5a-local', 'apps/commerce-service/Dockerfile', 'migration'],
  ['minio', 'projet-indiv26-minio:lot9b-local', 'infra/minio/Dockerfile.server'],
  ['minio-init', 'projet-indiv26-minio-bootstrap:lot9b-local', 'infra/minio/Dockerfile.mc-bootstrap'],
];

const project = 'projet-indiv26-m6-ci';
const imageId = /^sha256:[a-f0-9]{64}$/;

export function composeBuildMatches(service, entry, cwd) {
  const [, , file, target = ''] = entry;
  const build = service?.build;
  if (!build || typeof build !== 'object' || service.platform) return false;
  if (Object.keys(build).some(key => !['context', 'dockerfile', 'target', 'args'].includes(key))) return false;
  if (typeof build.context !== 'string' || typeof build.dockerfile !== 'string') return false;
  if (build.args != null && (typeof build.args !== 'object' || Array.isArray(build.args) ||
    Object.keys(build.args).length !== 0)) return false;
  return resolve(cwd, build.context) === cwd &&
    resolve(cwd, build.dockerfile) === resolve(cwd, file) &&
    (build.target ?? '') === target;
}

function identity(env, cwd, run) {
  assert.ok(env.CI_REUSE_COMPOSE_IMAGES === 'true' && env.GITHUB_ACTIONS === 'true' &&
    env.RUNNER_ENVIRONMENT === 'github-hosted' && env.GITHUB_JOB === 'repository-structure',
  'Image reuse requires the isolated hosted Build & Test job');
  assert.match(env.GITHUB_SHA ?? '', /^[a-f0-9]{40}$/);
  assert.match(env.GITHUB_RUN_ID ?? '', /^[0-9]+$/);
  assert.match(env.GITHUB_RUN_ATTEMPT ?? '', /^[0-9]+$/);
  assert.ok(env.RUNNER_TEMP && isAbsolute(env.RUNNER_TEMP) &&
    env.GITHUB_WORKSPACE && resolve(env.GITHUB_WORKSPACE) === cwd, 'Invalid runner paths');
  assert.equal(run('git', ['rev-parse', 'HEAD']), env.GITHUB_SHA, 'Unexpected checkout revision');
  return {
    revision: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT,
  };
}

function inspectImage(run, id) {
  assert.match(id, imageId, 'Invalid image ID');
  assert.equal(run('docker', ['image', 'inspect', '--format', '{{.Id}}', id]), id,
    'Image ID is no longer available on this runner');
}

export function executeImageReuse([mode, target, ...args], {
  env = process.env, cwd = process.cwd(),
  run = (command, argv) => execFileSync(command, argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(),
  read = file => readFileSync(file, 'utf8'),
  write = (file, value) => writeFileSync(file, value, { flag: 'wx', mode: 0o600 }),
  log = message => console.error(message),
} = {}) {
  assert.ok(mode === 'capture' || mode === 'reuse', 'Unknown image reuse operation');
  const current = identity(env, cwd, run);
  const manifestPath = resolve(env.RUNNER_TEMP, 'compose-kind-images-' + current.runId + '-' + current.attempt + '.json');
  if (mode === 'capture') {
    assert.equal(env.COMPOSE_PROJECT_NAME, project, 'Unexpected Compose project');
    const config = JSON.parse(run('docker', ['compose', '-f', 'compose.yaml', 'config', '--format', 'json']));
    assert.equal(config.name, project, 'Unexpected Compose configuration');
    const images = {};
    for (const entry of compatibleImages) {
      const [service, name] = entry;
      if (!composeBuildMatches(config.services?.[service], entry, cwd)) {
        log('Build configuration differs; rebuild in Kind: ' + service);
        continue;
      }
      const container = run('docker', ['compose', '-f', 'compose.yaml', 'ps', '--all', '--quiet', service]);
      assert.match(container, /^[a-f0-9]{12,64}$/, 'Expected exactly one Compose container for ' + service);
      const id = run('docker', ['inspect', '--type', 'container', '--format', '{{.Image}}', container]);
      inspectImage(run, id);
      images[name] = id;
    }
    write(manifestPath, JSON.stringify({ ...current, images }));
    return 'Captured ' + Object.keys(images).length + ' compatible Compose image IDs';
  }
  const entry = compatibleImages.find(([, name]) => name === target);
  if (!entry) return 'build';
  const [, , file, stage] = entry;
  const expected = [...(stage ? ['--target', stage] : []), '-f', file];
  if (JSON.stringify(args) !== JSON.stringify(expected)) return 'build';
  const manifest = JSON.parse(read(manifestPath));
  for (const [key, value] of Object.entries(current)) {
    assert.equal(manifest[key], value, 'Compose image manifest is from another CI execution');
  }
  assert.ok(manifest.images && typeof manifest.images === 'object' && !Array.isArray(manifest.images),
    'Invalid image manifest');
  if (!Object.hasOwn(manifest.images, target)) return 'build';
  const id = manifest.images[target];
  inspectImage(run, id);
  run('docker', ['image', 'tag', id, target]);
  assert.equal(run('docker', ['image', 'inspect', '--format', '{{.Id}}', target]), id,
    'Kind image tag does not match the Compose image ID');
  return 'reused';
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    console.log(executeImageReuse(process.argv.slice(2)));
  } catch {
    // Compose config and command diagnostics can contain environment values.
    // Do not dump exceptions or the resolved Compose configuration into CI logs.
    console.error('Compose/Kind image reuse failed its provenance or compatibility check.');
    process.exitCode = 1;
  }
}
