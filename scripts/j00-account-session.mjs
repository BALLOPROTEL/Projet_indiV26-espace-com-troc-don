import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function runAnonymousAccountGate({ journeyOpen, evaluate, waitUntil, journeyScreenshot }) {
  await journeyOpen('/parametres', '.pm-private-state', 'J00.2 anonymous settings');
  await waitUntil('J00.2 anonymous settings gate',
    'document.querySelector(".pm-private-state button")?.textContent.trim()==="Se connecter"', 120);
  assert.equal(await evaluate('!!document.querySelector(".pm-settings-form")'), false,
    'Anonymous users must not see the profile');
  await journeyScreenshot('j00-account-anonymous');
  console.log('[J00.2 Chrome] Anonymous settings gate: PASS');
}

const readProfile = '(() => ({fields:[...document.querySelectorAll(".pm-settings-form label input:not([type=checkbox])")].map(e=>({value:e.value,readOnly:e.readOnly})),preferences:[...document.querySelectorAll(".pm-settings-toggle input")].map(e=>e.disabled),actions:[...document.querySelectorAll(".pm-settings-actions button")].map(e=>({label:e.textContent.trim(),disabled:e.disabled})),restrictedLinks:[...document.querySelectorAll(".pm-account-nav a")].filter(a=>["/admin","/moderation"].includes(a.getAttribute("href"))).length}))()';

export function verifyUserProfile(profile, expectedName = 'Demo User') {
  assert.deepEqual(profile.fields.map(x=>x.value), [
    expectedName, 'demo-user@example.invalid', 'Adresse vérifiée', 'USER', '',
  ]);
  assert.ok(profile.fields.every(x=>x.readOnly), 'Identity must be managed by Keycloak');
  assert.deepEqual(profile.preferences, [true,true], 'Unpersisted preferences must remain disabled');
  assert.deepEqual(profile.actions, [
    {label:'Modifier mon profil',disabled:false},
    {label:'Changer mon mot de passe',disabled:false},
  ]);
  assert.equal(profile.restrictedLinks, 0, 'USER must not see privileged navigation');
}

export async function reloadVerifiedProfile({ evaluate, command, waitUntil }, expectedName) {
  const previous = await evaluate('performance.timeOrigin');
  assert.ok(Number.isFinite(previous) && previous > 0, 'Valid previous browser document required');
  await command('Page.reload', { ignoreCache: true });
  await waitUntil('J00.2 new document and restored authenticated profile',
    'performance.timeOrigin>' + previous + '&&location.pathname==="/parametres"&&!!document.querySelector(".pm-settings-form")', 120);
  const current = await evaluate('performance.timeOrigin');
  assert.ok(Number.isFinite(current) && current > previous, 'Profile verification requires a new browser document');
  verifyUserProfile(await evaluate(readProfile), expectedName);
}

export async function runAccountSession({ journeyOpen, evaluate, waitUntil, journeyScreenshot, command }) {
  await journeyOpen('/parametres', '.pm-settings-form', 'J00.2 authenticated profile');
  verifyUserProfile(await evaluate(readProfile));
  await journeyScreenshot('j00-account-profile');

  await reloadVerifiedProfile({ evaluate, command, waitUntil }, 'Demo User');
  await journeyScreenshot('j00-account-profile-reload');
  console.log('[J00.2 Chrome] USER profile, disabled preferences and session after real reload: PASS');

  await journeyOpen('/admin', '.gate-card--denied', 'J00.2 USER direct admin refusal');
  assert.equal(await evaluate('!!document.querySelector(".admin-v2__stats")'), false);
  await journeyScreenshot('j00-account-user-admin-denied');
  console.log('[J00.2 Chrome] USER direct ADMIN access denied: PASS');
  await journeyOpen('/espace', '.marketplace-dashboard', 'J00.2 restore member dashboard');
}

function isolatedAccountOrigins(projectName, base, issuer) {
  assert.equal(projectName, 'projet-indiv26-m6-ci', 'Account update requires isolated CI');
  const localOrigins = [base, issuer].map(origin => {
    const url = new URL(origin);
    assert.ok(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname) &&
      !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
      'Account update requires local origins');
    return url.origin;
  });
  return { appOrigin: localOrigins[0], keycloakOrigin: localOrigins[1] };
}

async function clickAccountAction(evaluate, label, failure) {
  const expression = '(() => {const button=[...document.querySelectorAll(".pm-settings-actions button")].find(b=>b.textContent.trim()==='+
    JSON.stringify(label)+');if(!button||button.disabled)return false;button.click();return true;})()';
  assert.equal(await evaluate(expression), true, failure);
}

export async function runProfileUpdate({
  projectName, base, issuer, journeyOpen, evaluate, waitUntil, journeyScreenshot, command,
}) {
  const { keycloakOrigin, appOrigin } = isolatedAccountOrigins(projectName, base, issuer);
  await journeyOpen('/parametres', '.pm-settings-form', 'J00.2 profile before editing');
  verifyUserProfile(await evaluate(readProfile));

  async function updateFirstName(previous, next) {
    await clickAccountAction(evaluate, 'Modifier mon profil', 'Missing profile update action');
    await waitUntil('J00.2 Keycloak update profile form',
      'location.origin===' + JSON.stringify(keycloakOrigin) +
      '&&location.pathname.startsWith("/realms/projet-indiv26/")' +
      '&&!!document.querySelector("form input[name=firstName]")&&!!document.querySelector("form input[name=lastName]")', 120);
    const changed = await evaluate('(() => {const first=document.querySelector("form input[name=firstName]");' +
      'const form=first?.form;const last=form?.querySelector("input[name=lastName]");' +
      'if(!form||!last||location.origin!==' + JSON.stringify(keycloakOrigin) +
      '||new URL(form.action,location.href).origin!==location.origin' +
      '||first.value!==' + JSON.stringify(previous) + '||last.value!=="User"||first.readOnly||first.disabled)return false;' +
      'first.value=' + JSON.stringify(next) + ';first.dispatchEvent(new Event("input",{bubbles:true}));' +
      'const submit=form.querySelector("button[type=submit]:not([name=cancel-aia]),input[type=submit]:not([name=cancel-aia])");' +
      'if(!submit||submit.disabled)return false;form.requestSubmit(submit);return true;})()');
    assert.equal(changed, true, 'Profile form must belong to the expected demo identity and local Keycloak');
    await waitUntil('J00.2 changed identity returned to app',
      'location.origin===' + JSON.stringify(appOrigin) +
      '&&location.pathname==="/parametres"&&document.querySelector(".pm-settings-form label input")?.value===' +
      JSON.stringify(next + ' User'), 120);
    verifyUserProfile(await evaluate(readProfile), next + ' User');
  }

  await updateFirstName('Demo', 'RecetteJ00');
  await journeyScreenshot('j00-account-profile-updated');
  await reloadVerifiedProfile({ evaluate, command, waitUntil }, 'RecetteJ00 User');
  await updateFirstName('RecetteJ00', 'Demo');
  await reloadVerifiedProfile({ evaluate, command, waitUntil }, 'Demo User');
  await journeyScreenshot('j00-account-profile-restored');
  console.log('[J00.2 Chrome] Keycloak profile edited, persisted and restored: PASS');
  await journeyOpen('/espace', '.marketplace-dashboard', 'J00.2 resume member journeys');
}

// A real password change is allowed only on the disposable local CI realm.
// Never log credentials, token bodies, or take screenshots of filled forms.
export async function runPasswordUpdate({
  projectName, base, issuer, journeyOpen, evaluate, waitUntil, journeyScreenshot,
  command, logoutAndRelogin, fetchImpl = fetch,
}) {
  const { keycloakOrigin, appOrigin } = isolatedAccountOrigins(projectName, base, issuer);
  const original = 'demo-user-local';
  const temporary = 'J00a!'+randomUUID();
  const tokenUrl = new URL('/realms/projet-indiv26/protocol/openid-connect/token', issuer);

  async function checkCredential(password, expectedStatus, expectedSub) {
    const response = await fetchImpl(tokenUrl, {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(12000),
      headers:{'content-type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({grant_type:'password',client_id:'cli',username:'demo-user',password}),
    });
    assert.equal(response.status, expectedStatus, 'Demo credential grant status mismatch');
    if (expectedStatus === 400) {
      // Keycloak's OAuth token endpoint rejects an invalid password with
      // HTTP 400 invalid_grant, not a protected-resource HTTP 401.
      const error = await response.json();
      assert.ok(error.error === 'invalid_grant' && !error.access_token && !error.refresh_token,
        'Expected invalid_grant without tokens for obsolete demo password');
      return;
    }
    const result = await response.json();
    assert.ok(typeof result.access_token === 'string', 'Expected real demo access token');
    const claims = JSON.parse(Buffer.from(result.access_token.split('.')[1], 'base64url'));
    // Boolean assertions avoid including token claims or credential values in failure logs.
    assert.ok(claims.preferred_username === 'demo-user' && typeof claims.sub === 'string' &&
      claims.realm_access?.roles?.includes('USER'), 'Expected demo USER identity');
    if (expectedSub !== undefined) assert.ok(claims.sub === expectedSub, 'Demo subject changed');
    return claims.sub;
  }

  await journeyOpen('/parametres', '.pm-settings-form', 'J00.2 before password update');
  verifyUserProfile(await evaluate(readProfile));
  const subject = await checkCredential(original, 200);
  const localRealm = 'location.origin===' + JSON.stringify(keycloakOrigin) +
    '&&location.pathname.startsWith("/realms/projet-indiv26/")';
  const passwordForm = localRealm + '&&!!document.querySelector("form input[name=password-new]")' +
    '&&!!document.querySelector("form input[name=password-confirm]")';
  const loginForm = localRealm + '&&!!document.querySelector("form input[name=username]")' +
    '&&!!document.querySelector("form input[name=password]")';

  async function submitPassword(previous, next) {
    await clickAccountAction(evaluate, 'Changer mon mot de passe', 'Missing password update action');
    await waitUntil('J00.2 local Keycloak password action', '('+passwordForm+')||('+loginForm+')', 120);
    if (await evaluate(loginForm)) {
      // Keycloak may require fresh authentication for this AIA.
      assert.equal(await evaluate('(() => {if(!('+loginForm+'))return false;' +
        'const u=document.querySelector("form input[name=username]"),p=document.querySelector("form input[name=password]"),f=u.form;' +
        'if(!f||p.form!==f||new URL(f.action,location.href).origin!==location.origin||(u.value&&u.value!=="demo-user"))return false;' +
        'u.value="demo-user";p.value='+JSON.stringify(previous)+';f.requestSubmit();return true;})()'), true,
      'Local demo reauthentication form required');
    }
    await waitUntil('J00.2 local Keycloak new password form', passwordForm, 120);
    assert.equal(await evaluate('(() => {if(!('+passwordForm+'))return false;' +
      'const p=document.querySelector("form input[name=password-new]"),c=document.querySelector("form input[name=password-confirm]"),f=p.form;' +
      'if(!f||c.form!==f||new URL(f.action,location.href).origin!==location.origin||p.disabled||c.disabled||p.readOnly||c.readOnly)return false;' +
      'p.value='+JSON.stringify(next)+';c.value='+JSON.stringify(next)+';' +
      'const submit=f.querySelector("button[type=submit]:not([name=cancel-aia]),input[type=submit]:not([name=cancel-aia])");' +
      'if(!submit||submit.disabled)return false;f.requestSubmit(submit);return true;})()'), true,
      'Local Keycloak password form required');
    await waitUntil('J00.2 password action returned to app',
      'location.origin===' + JSON.stringify(appOrigin) +
      '&&location.pathname==="/parametres"&&!!document.querySelector(".pm-settings-form")', 120);
    verifyUserProfile(await evaluate(readProfile));
  }

  await submitPassword(original, temporary);
  await checkCredential(temporary, 200, subject);
  await checkCredential(original, 400);
  await submitPassword(temporary, original);
  await checkCredential(original, 200, subject);
  await checkCredential(temporary, 400);
  await reloadVerifiedProfile({ evaluate, command, waitUntil }, 'Demo User');
  await journeyScreenshot('j00-account-password-restored');
  // Existing real logout/login journey ensures the restored browser identity works.
  await logoutAndRelogin();
  await journeyOpen('/parametres', '.pm-settings-form', 'J00.2 restored account after login');
  verifyUserProfile(await evaluate(readProfile));
  await journeyScreenshot('j00-account-password-relogin');
  await journeyOpen('/espace', '.marketplace-dashboard', 'J00.2 resume member journeys');
  console.log('[J00.2 Chrome] Keycloak password changed, obsolete credential rejected, original restored and real re-login: PASS');
}
