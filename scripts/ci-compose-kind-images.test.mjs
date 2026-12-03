import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compatibleImages, composeBuildMatches, executeImageReuse } from './ci-compose-kind-images.mjs';

const cwd = '/workspace/repo';
const revision = 'a'.repeat(40);
const id = 'sha256:' + 'b'.repeat(64);
const env = {
  CI_REUSE_COMPOSE_IMAGES: 'true', GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted',
  GITHUB_JOB: 'repository-structure', GITHUB_SHA: revision, GITHUB_RUN_ID: '101',
  GITHUB_RUN_ATTEMPT: '1', RUNNER_TEMP: '/runner/temp', GITHUB_WORKSPACE: cwd,
  COMPOSE_PROJECT_NAME: 'projet-indiv26-m6-ci',
};
const config = () => ({
  name: env.COMPOSE_PROJECT_NAME,
  services: Object.fromEntries(compatibleImages.map(([name, , dockerfile, target]) =>
    [name, { build: { context: cwd, dockerfile, ...(target ? { target } : {}) } }])),
});

function fixture(overrides = {}) {
  const commands = [];
  let manifest;
  const input = {
    env, cwd,
    run(command, args) {
      commands.push([command, ...args]);
      if (command === 'git') return revision;
      if (args.includes('config')) return JSON.stringify(config());
      if (args.includes('ps')) return 'c'.repeat(64);
      if (args[0] === 'inspect' || args[1] === 'inspect') return id;
      if (args[1] === 'tag') return '';
      assert.fail('Unexpected command');
    },
    read: () => manifest,
    write: (path, text) => { assert.equal(path, '/runner/temp/compose-kind-images-101-1.json'); manifest = text; },
    log: () => {},
    ...overrides,
  };
  return { input, commands, getManifest: () => JSON.parse(manifest) };
}
test('matches only equivalent Dockerfile/context/target without additional build inputs', () => {
  const entry = compatibleImages[0];
  const service = config().services[entry[0]];
  assert.equal(composeBuildMatches(service, entry, cwd), true);
  assert.equal(composeBuildMatches(null, entry, cwd), false);
  assert.equal(composeBuildMatches({ ...service, platform: 'linux/arm64' }, entry, cwd), false);
  for (const build of [
    { ...service.build, context: '/another' },
    { ...service.build, dockerfile: 'other/Dockerfile' },
    { ...service.build, target: 'migration' },
    { ...service.build, args: { NEXT_PUBLIC_URL: 'other' } },
    { ...service.build, args: [] },
    { ...service.build, additional_contexts: { other: '/other' } },
    { ...service.build, dockerfile: null },
  ]) assert.equal(composeBuildMatches({ build }, entry, cwd), false);
  assert.equal(composeBuildMatches({ build: { ...service.build, args: {} } }, entry, cwd), true);
});
test('records 13 actual local image IDs, then tags only the identical build target', () => {
  const f = fixture();
  assert.equal(executeImageReuse(['capture'], f.input), 'Captured 13 compatible Compose image IDs');
  assert.equal(Object.keys(f.getManifest().images).length, 13);
  assert.equal(executeImageReuse(['reuse', compatibleImages[0][1], '-f', compatibleImages[0][2]], f.input), 'reused');
  assert.deepEqual(f.commands.find(c => c[2] === 'tag'), ['docker','image','tag',id,compatibleImages[0][1]]);
  assert.equal(executeImageReuse(['reuse', compatibleImages[1][1], '--target', 'migration', '-f', compatibleImages[1][2]], f.input), 'reused');
  assert.equal(executeImageReuse(['reuse','projet-indiv26-web:m7-local'], f.input), 'build');
  assert.equal(executeImageReuse(['reuse','projet-indiv26-keycloak:m7-local'], f.input), 'build');
  assert.equal(executeImageReuse(['reuse',compatibleImages[1][1],'-f',compatibleImages[1][2]], f.input), 'build');
});
test('rebuilds incompatible Compose targets instead of reusing them', () => {
  const f = fixture();
  const original = f.input.run;
  f.input.run = (cmd, args) => {
    if (args.includes('config')) {
      const value = config();
      value.services['legacy-api'].build.args = { CUSTOM: '1' };
      return JSON.stringify(value);
    }
    return original(cmd, args);
  };
  assert.equal(executeImageReuse(['capture'], f.input), 'Captured 12 compatible Compose image IDs');
  assert.equal(executeImageReuse(['reuse',compatibleImages[0][1],'-f',compatibleImages[0][2]], f.input), 'build');
});
test('rejects non-hosted jobs, different checkout, wrong project and stale manifest', () => {
  for (const override of [
    { CI_REUSE_COMPOSE_IMAGES:'false' }, { RUNNER_ENVIRONMENT:'self-hosted' },
    { GITHUB_JOB:'other' }, { GITHUB_SHA:'d'.repeat(40) }, { GITHUB_RUN_ATTEMPT:'x' },
    { COMPOSE_PROJECT_NAME:'production' }, { GITHUB_WORKSPACE:'/other' },
  ]) assert.throws(() => executeImageReuse(['capture'], fixture({env:{...env,...override}}).input));
  const f = fixture();
  assert.throws(() => executeImageReuse(['unknown'], f.input));
  executeImageReuse(['capture'],f.input);
  const args = ['reuse', compatibleImages[0][1], '-f', compatibleImages[0][2]];
  assert.throws(() => executeImageReuse(args, {...f.input, read:()=>JSON.stringify({...f.getManifest(),attempt:'2'})}), /another CI execution/);
  assert.throws(() => executeImageReuse(args, {...f.input, read:()=>JSON.stringify({...f.getManifest(),images:null})}), /Invalid image manifest/);
  assert.throws(() => executeImageReuse(args, {...f.input, read:()=>JSON.stringify({...f.getManifest(),images:{[args[1]]:'not-id'}})}), /Invalid image ID/);
  assert.throws(() => executeImageReuse(args, {...f.input, run:(cmd,a)=>a[1]==='inspect'?'sha256:'+'d'.repeat(64):f.input.run(cmd,a)}), /no longer available/);
});
