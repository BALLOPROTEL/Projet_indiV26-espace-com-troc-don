import assert from 'node:assert/strict';

// Drive the same Chrome assertions in real recipes and measured unit tests.
export async function runKeycloakDesktopChecks({ command, evaluate, waitUntil, assertPasswordLayout, screenshot, includeShort, log = console.log }) {
  const checkDesktopLogin = async (width, height) => {
    await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await evaluate('window.scrollTo(0,0)');
    await waitUntil('desktop Keycloak page laid out', '!!document.querySelector(".pf-v5-c-login__main")', 60);
    const desktopLogin = await evaluate('(() => {' +
      'const form=document.querySelector(".pf-v5-c-login__main"),' +
      'brand=document.querySelector("#kc-header")||document.querySelector(".pf-v5-c-login__header"),' +
      'container=document.querySelector(".pf-v5-c-login__container");' +
      'if(!form||!brand||!container)return null;' +
      'return {form:form.getBoundingClientRect().width,' +
      'left:form.getBoundingClientRect().left,' +
      'brandRight:brand.getBoundingClientRect().right,' +
      'brandWidth:brand.getBoundingClientRect().width,containerHeight:container.getBoundingClientRect().height,' +
      'viewportHeight:innerHeight,scrollHeight:document.documentElement.scrollHeight,' +
      'overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,' +
      'containerTop:container.getBoundingClientRect().top,containerBottom:container.getBoundingClientRect().bottom,' +
      'submitBottom:document.querySelector("#kc-login")?.getBoundingClientRect().bottom,' +
      'container:container.getBoundingClientRect().width};})()');
    assert.ok(desktopLogin && desktopLogin.form >= 380 &&
      desktopLogin.container >= Math.min(850, width - 80) && desktopLogin.left >= desktopLogin.brandRight - 14 &&
      desktopLogin.brandWidth >= desktopLogin.container * .4 &&
      desktopLogin.containerHeight <= desktopLogin.viewportHeight - 32 &&
      desktopLogin.scrollHeight <= desktopLogin.viewportHeight + 2 &&
      desktopLogin.submitBottom <= desktopLogin.viewportHeight - 12 &&
      desktopLogin.overflow <= 2 && desktopLogin.containerTop >= 0 && desktopLogin.containerBottom <= desktopLogin.viewportHeight,
      'Keycloak desktop '+width+'x'+height+' must fit without vertical scrolling: ' + JSON.stringify(desktopLogin));
  };
  await checkDesktopLogin(1280, 860);
  await assertPasswordLayout('desktop-1280');
  await screenshot('uxv3-keycloak-desktop-1280');
  if (includeShort) {
    await checkDesktopLogin(1366, 600);
    await assertPasswordLayout('desktop-1366x600');
    await screenshot('uxv3-keycloak-laptop-1366x600');
    await checkDesktopLogin(1024, 550);
    await assertPasswordLayout('desktop-1024x550');
    await screenshot('uxv3-keycloak-laptop-1024x550');
    log('[M9 Journey] Keycloak laptop 1366x600 and 1024x550 without scrolling: PASS');
  }
}
