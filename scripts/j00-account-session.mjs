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

function assertLocalAccountTarget(projectName, base, issuer) {
  assert.equal(projectName, 'projet-indiv26-m6-ci', 'Account mutation requires isolated CI');
  for (const origin of [base, issuer]) {
    const url = new URL(origin);
    assert.ok(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname) &&
      !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
    'Account mutation requires local origins');
  }
}

export async function runProfileUpdate({
  projectName, base, issuer, journeyOpen, evaluate, waitUntil, journeyScreenshot, command,
}) {
  assertLocalAccountTarget(projectName, base, issuer);
  const keycloakOrigin = new URL(issuer).origin;
  const appOrigin = new URL(base).origin;
  await journeyOpen('/parametres', '.pm-settings-form', 'J00.2 profile before editing');
  verifyUserProfile(await evaluate(readProfile));

  async function updateFirstName(previous, next) {
    assert.equal(await evaluate('(() => {const button=[...document.querySelectorAll(".pm-settings-actions button")].find(b=>b.textContent.trim()==="Modifier mon profil");if(!button||button.disabled)return false;button.click();return true;})()'), true,
      'Missing profile update action');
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

export async function runPasswordUpdate({
  projectName, base, issuer, originalPassword, journeyOpen, evaluate, waitUntil, journeyScreenshot,
}) {
  assertLocalAccountTarget(projectName, base, issuer);
  assert.ok(typeof originalPassword === 'string' && originalPassword.length >= 14, 'Missing disposable demo credential');
  const temporaryPassword = 'J00!' + randomUUID() + 'a9';
  const keycloakOrigin = new URL(issuer).origin;
  const appOrigin = new URL(base).origin;
  const localRealm = 'location.origin===' + JSON.stringify(keycloakOrigin) +
    '&&location.pathname.startsWith("/realms/projet-indiv26/")';
  const onApp = 'location.origin===' + JSON.stringify(appOrigin);
  const settings = onApp + '&&location.pathname==="/parametres"&&!!document.querySelector(".pm-settings-form")';
  await journeyOpen('/parametres', '.pm-settings-form', 'J00.2 password change entry');
  verifyUserProfile(await evaluate(readProfile));

  // Never capture password forms or log submitted values. Convert any CDP
  // exception during credential entry into a fixed, non-sensitive message.
  async function submitCredentialForm(expression) {
    let submitted = false;
    try {
      submitted = await evaluate(expression);
    } catch {
      throw new Error('J00.2 credential form could not be submitted');
    }
    assert.equal(submitted, true, 'Expected local credential form was not submitted');
  }

  async function changePassword(next) {
    assert.equal(await evaluate('(() => {const button=[...document.querySelectorAll(".pm-settings-actions button")].find(b=>b.textContent.trim()==="Changer mon mot de passe");if(!button||button.disabled)return false;button.click();return true;})()'), true,
      'Missing password change action');
    await waitUntil('J00.2 Keycloak update password form',
      localRealm + '&&!!document.querySelector("input[name=password-new]")&&!!document.querySelector("input[name=password-confirm]")', 120);
    await submitCredentialForm('(() => {const p=document.querySelector("input[name=password-new]");const c=document.querySelector("input[name=password-confirm]");const f=p?.form;' +
      'if(!(' + localRealm + ')||!f||!c||c.form!==f||p.disabled||c.disabled||p.readOnly||c.readOnly||p.type!=="password"||c.type!=="password"||new URL(f.action,location.href).origin!==location.origin)return false;' +
      'p.value=' + JSON.stringify(next) + ';c.value=p.value;' +
      'for(const field of [p,c])field.dispatchEvent(new Event("input",{bubbles:true}));' +
      'const submit=f.querySelector("button[type=submit]:not([name=cancel-aia]),input[type=submit]:not([name=cancel-aia])");' +
      'if(!submit||submit.disabled)return false;f.requestSubmit(submit);return true;})()');
    await waitUntil('J00.2 password action returned to application', settings, 120);
    verifyUserProfile(await evaluate(readProfile));
  }

  async function signInAgain(password) {
    assert.equal(await evaluate('(() => {const root=document.querySelector(".pm-account-menu");if(!root)return false;if(!root.open)root.querySelector("summary")?.click();const b=root.querySelector("[data-account-action=logout]");if(!b)return false;b.click();return true;})()'), true,
      'Missing logout action');
    await waitUntil('J00.2 logout returned to public application',
      onApp + '&&document.querySelector(".pm-header__login")?.textContent.trim()==="Se connecter"&&!document.querySelector(".pm-account-menu")', 120);
    await runAnonymousAccountGate({ journeyOpen, evaluate, waitUntil, journeyScreenshot: async () => {} });
    assert.equal(await evaluate('(() => {const b=document.querySelector(".pm-private-state button");if(!b||b.disabled)return false;b.click();return true;})()'), true);
    await waitUntil('J00.2 fresh Keycloak sign-in form',
      localRealm + '&&!!document.querySelector("#username")&&!!document.querySelector("#password")', 120);
    await submitCredentialForm('(() => {const u=document.querySelector("#username"),p=document.querySelector("#password");const f=u?.form;' +
      'if(!(' + localRealm + ')||!f||!p||p.form!==f||p.type!=="password"||new URL(f.action,location.href).origin!==location.origin)return false;' +
      'u.value="demo-user";p.value=' + JSON.stringify(password) + ';' +
      'for(const field of [u,p])field.dispatchEvent(new Event("input",{bubbles:true}));f.requestSubmit();return true;})()');
    await waitUntil('J00.2 fresh authenticated profile', settings, 120);
    verifyUserProfile(await evaluate(readProfile));
  }

  await changePassword(temporaryPassword);
  await signInAgain(temporaryPassword);
  await journeyScreenshot('j00-account-password-relogin');
  await changePassword(originalPassword);
  await signInAgain(originalPassword);
  await journeyScreenshot('j00-account-password-restored');
  console.log('[J00.2 Chrome] Keycloak password changed, fresh login and original password restored: PASS');
  await journeyOpen('/espace', '.marketplace-dashboard', 'J00.2 resume member journeys after password test');
}
