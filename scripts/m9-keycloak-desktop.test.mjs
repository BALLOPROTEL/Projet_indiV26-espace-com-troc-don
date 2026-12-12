import assert from 'node:assert/strict';
import test from 'node:test';
import { runKeycloakDesktopChecks } from './m9-keycloak-desktop.mjs';

function fixture(overrides = {}, includeShort = true) {
  let dimensions;
  const calls = [];
  const input = {
    includeShort,
    command: async (method, params) => {
      assert.equal(method, 'Emulation.setDeviceMetricsOverride');
      dimensions = params;
      calls.push(['viewport', params.width, params.height]);
      assert.equal(params.mobile, false);
    },
    evaluate: async expression => {
      if (expression === 'window.scrollTo(0,0)') return;
      assert.ok(expression.includes('#kc-login'));
      const {height} = dimensions;
      return { form: 460, container: 920, left: 465, brandRight: 465, brandWidth: 450,
        containerHeight: height - 42, viewportHeight: height, scrollHeight: height,
        submitBottom: height - 24, overflow: 0, containerTop: 16, containerBottom: height - 26,
        ...overrides };
    },
    waitUntil: async (_label, expression) => assert.ok(expression.includes('.pf-v5-c-login__main')),
    assertPasswordLayout: async label => calls.push(['password', label]),
    screenshot: async label => calls.push(['screenshot', label]),
    log: message => calls.push(['log', message]),
  };
  return { input, calls };
}
test('real orchestration checks the ordinary and both short viewports', async () => {
  const {input, calls} = fixture();
  await runKeycloakDesktopChecks(input);
  assert.deepEqual(calls.filter(c => c[0] === 'viewport'), [['viewport',1280,860],['viewport',1366,600],['viewport',1024,550]]);
  assert.deepEqual(calls.filter(c => c[0] === 'password').map(c=>c[1]), ['desktop-1280','desktop-1366x600','desktop-1024x550']);
  assert.equal(calls.filter(c => c[0] === 'screenshot').length, 3);
  assert.match(calls.at(-1)[1], /PASS/);
});
test('subsequent login still checks the normal desktop', async () => {
  const {input, calls} = fixture({}, false);
  await runKeycloakDesktopChecks(input);
  assert.deepEqual(calls.filter(c => c[0] === 'viewport'), [['viewport',1280,860]]);
  assert.equal(calls.filter(c => c[0] === 'log').length, 0);
});
test('rejects compressed layout, clipped controls and overflow before screenshots', async () => {
  for (const bad of [{form:379},{container:840},{left:0},{brandWidth:10},
    {containerHeight:850},{scrollHeight:900},{submitBottom:859},{overflow:3},
    {containerTop:-1},{containerBottom:900}]) {
    const {input,calls} = fixture(bad);
    await assert.rejects(runKeycloakDesktopChecks(input), /must fit without vertical scrolling/);
    assert.ok(!calls.some(c=>c[0]==='screenshot'));
  }
});
