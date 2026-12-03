import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requiredReleaseChecks, verifyReleaseEvidence, readWorkflowRuns } from './ci-release-evidence.mjs';

const sha = 'a'.repeat(40);
const run = (event, changes = {}) => ({
  id: 101, run_number: 1, run_attempt: 1, head_sha: sha, head_branch: 'main',
  event, status: 'completed', conclusion: 'success', ...changes,
});
test('requires seven workflow files with the correct main trigger and records immutable run identity', () => {
  const calls = [];
  const evidence = verifyReleaseEvidence(sha, (workflow, event, target) => {
    calls.push([workflow,event]); assert.equal(target,sha);
    return [run(event)];
  });
  assert.deepEqual(calls, requiredReleaseChecks);
  assert.equal(evidence.revision, sha);
  assert.equal(evidence.checks.length,7);
  assert.equal(evidence.checks[0].runId,101);
});
test('rejects missing evidence and successful runs from another SHA, branch or trigger', () => {
  assert.throws(() => verifyReleaseEvidence('abc', () => []));
  for (const changes of [{head_sha:'b'.repeat(40)}, {head_branch:'feature'}, {event:'pull_request'}]) {
    assert.throws(() => verifyReleaseEvidence(sha, (_,event) => [run(event,changes)]), /Missing exact-SHA/);
  }
  assert.throws(() => verifyReleaseEvidence(sha, () => []), /Missing exact-SHA/);
  assert.throws(() => verifyReleaseEvidence(sha, () => null), /Invalid workflow response/);
});
test('blocks failed, cancelled, skipped and pending latest runs despite an older success', () => {
  for (const changes of [
    {conclusion:'failure'}, {conclusion:'cancelled'}, {conclusion:'skipped'},
    {status:'in_progress',conclusion:null},
  ]) assert.throws(() => verifyReleaseEvidence(sha, (_,event) =>
    [run(event),run(event,{id:102,run_number:2,...changes})]), /Latest exact-SHA/);
  assert.throws(() => verifyReleaseEvidence(sha, (_,event) =>
    [run(event),run(event,{run_attempt:2,conclusion:'failure'})]), /Latest exact-SHA/);
  assert.throws(() => verifyReleaseEvidence(sha, (_,event) => [run(event,{id:0})]), /Invalid workflow execution/);
  assert.equal(verifyReleaseEvidence(sha, (_,event) =>
    [run(event,{id:103,run_number:3}),run(event)]).checks[0].runId,103);
});
test('queries only exact repository workflow and parses paginated JSON lines', () => {
  const exec = (command,args,options) => {
    assert.equal(command,'gh');
    assert.equal(args[0],'api');
    assert.match(args[1], /^repos\/owner\/repo\/actions\/workflows\/bootstrap-ci.yml\/runs\?/);
    const query=new URLSearchParams(args[1].split('?')[1]);
    assert.equal(query.get('head_sha'),sha);
    assert.equal(query.get('branch'),'main');
    assert.equal(query.get('event'),'push');
    assert.ok(args.includes('--paginate'));
    assert.equal(options.encoding,'utf8');
    return [JSON.stringify(run('push')),JSON.stringify(run('push',{id:102}))].join('\n');
  };
  assert.equal(readWorkflowRuns('owner/repo','bootstrap-ci.yml','push',sha,exec).length,2);
  assert.deepEqual(readWorkflowRuns('owner/repo','bootstrap-ci.yml','push',sha,()=>''),[]);
  assert.throws(() => readWorkflowRuns('owner/repo','unknown.yml','push',sha,exec));
  assert.throws(() => readWorkflowRuns('../bad/repo','bootstrap-ci.yml','push',sha,exec));
  assert.throws(() => readWorkflowRuns('owner/repo','bootstrap-ci.yml','push',sha,()=>{throw new Error('network');}));
});
