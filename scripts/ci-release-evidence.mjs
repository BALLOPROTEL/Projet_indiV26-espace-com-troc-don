import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const requiredReleaseChecks = [
  ['bootstrap-ci.yml', 'push'],
  ['devsecops-security.yml', 'push'],
  ['dependency-security.yml', 'push'],
  ['infrastructure-security.yml', 'push'],
  ['secret-scanning.yml', 'push'],
  ['m8-real-integration.yml', 'workflow_dispatch'],
  ['dynamic-security.yml', 'workflow_dispatch'],
];

export function verifyReleaseEvidence(sha, loadRuns) {
  assert.match(sha, /^[a-f0-9]{40}$/, 'A full target commit SHA is required');
  const checks = requiredReleaseChecks.map(([workflow, event]) => {
    const runs = loadRuns(workflow, event, sha);
    assert.ok(Array.isArray(runs), 'Invalid workflow response: ' + workflow);
    const matching = runs.filter(run => run.head_sha === sha && run.head_branch === 'main' && run.event === event);
    assert.ok(matching.length > 0, 'Missing exact-SHA main evidence: ' + workflow);
    assert.ok(matching.every(run => Number.isSafeInteger(run.run_number) && run.run_number > 0 &&
      Number.isSafeInteger(run.id) && run.id > 0 &&
      Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0),
    'Invalid workflow execution identity: ' + workflow);
    // A previous successful attempt cannot conceal a more recent failed or pending run.
    let latest = matching[0];
    for (const candidate of matching.slice(1)) {
      if (candidate.run_number > latest.run_number ||
        (candidate.run_number === latest.run_number && candidate.run_attempt > latest.run_attempt)) {
        latest = candidate;
      }
    }
    assert.ok(latest.status === 'completed' && latest.conclusion === 'success',
      'Latest exact-SHA check not successful: ' + workflow);
    return { workflow, event, runId: latest.id, runNumber: latest.run_number, attempt: latest.run_attempt };
  });
  return { revision: sha, branch: 'main', checks };
}

export function readWorkflowRuns(repository, workflow, event, sha, exec = execFileSync) {
  assert.match(repository, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, 'Invalid repository');
  assert.ok(requiredReleaseChecks.some(([file, trigger]) => file === workflow && trigger === event),
    'Unexpected workflow or event');
  assert.match(sha, /^[a-f0-9]{40}$/);
  const endpoint = 'repos/' + repository + '/actions/workflows/' + workflow + '/runs?' +
    new URLSearchParams({ branch: 'main', head_sha: sha, event, per_page: '100' });
  const result = exec('gh', ['api', endpoint, '--paginate', '--jq',
    '.workflow_runs[] | {id,run_number,run_attempt,head_sha,head_branch,event,status,conclusion}'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  return result ? result.split('\n').map(line => JSON.parse(line)) : [];
}

export function runReleaseGate({
  env = process.env,
  loadRuns = (workflow, event, sha) => readWorkflowRuns(env.GITHUB_REPOSITORY, workflow, event, sha),
  save = (file, value) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, value);
  },
  log = console.log,
  reportError = console.error,
} = {}) {
  try {
    assert.equal(env.GITHUB_REF, 'refs/heads/main', 'Release must be dispatched from main');
    assert.equal(env.TARGET, env.GITHUB_SHA, 'Release target must equal the dispatched SHA');
    const evidence = verifyReleaseEvidence(env.TARGET, loadRuns);
    save('reports/release/ci-evidence.json', JSON.stringify(evidence, null, 2) + '\n');
    log('Release evidence: ' + evidence.checks.length + ' exact-SHA checks passed');
    return 0;
  } catch (error) {
    // Do not dump subprocess stderr or request environment.
    reportError('Release evidence verification failed: ' +
      (error instanceof assert.AssertionError ? error.message : 'GitHub evidence unavailable'));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = runReleaseGate();
}
