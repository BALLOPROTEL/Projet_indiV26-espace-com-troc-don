import assert from 'node:assert/strict';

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

export async function runProfileUpdate({
  projectName, base, issuer, journeyOpen, evaluate, waitUntil, journeyScreenshot, command,
}) {
  assert.equal(projectName, 'projet-indiv26-m6-ci', 'Profile update requires isolated CI');
  for (const origin of [base, issuer]) {
    const url = new URL(origin);
    assert.ok(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname) &&
      !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
    'Profile update requires local origins');
  }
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
