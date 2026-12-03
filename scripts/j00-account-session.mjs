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

export function verifyUserProfile(profile) {
  assert.deepEqual(profile.fields.map(x=>x.value), [
    'Demo User', 'demo-user@example.invalid', 'Adresse vérifiée', 'USER', '',
  ]);
  assert.ok(profile.fields.every(x=>x.readOnly), 'Identity must be managed by Keycloak');
  assert.deepEqual(profile.preferences, [true,true], 'Unpersisted preferences must remain disabled');
  assert.deepEqual(profile.actions, [
    {label:'Modifier mon profil',disabled:false},
    {label:'Changer mon mot de passe',disabled:false},
  ]);
  assert.equal(profile.restrictedLinks, 0, 'USER must not see privileged navigation');
}

export async function runAccountSession({ journeyOpen, evaluate, waitUntil, journeyScreenshot, command }) {
  await journeyOpen('/parametres', '.pm-settings-form', 'J00.2 authenticated profile');
  verifyUserProfile(await evaluate(readProfile));
  await journeyScreenshot('j00-account-profile');

  const previous = await evaluate('performance.timeOrigin');
  assert.ok(Number.isFinite(previous) && previous > 0);
  await command('Page.reload', { ignoreCache: true });
  await waitUntil('J00.2 new document and restored authenticated profile',
    'performance.timeOrigin>' + previous + '&&location.pathname==="/parametres"&&!!document.querySelector(".pm-settings-form")', 120);
  verifyUserProfile(await evaluate(readProfile));
  await journeyScreenshot('j00-account-profile-reload');
  console.log('[J00.2 Chrome] USER profile, disabled preferences and session after real reload: PASS');

  await journeyOpen('/admin', '.gate-card--denied', 'J00.2 USER direct admin refusal');
  assert.equal(await evaluate('!!document.querySelector(".admin-v2__stats")'), false);
  await journeyScreenshot('j00-account-user-admin-denied');
  console.log('[J00.2 Chrome] USER direct ADMIN access denied: PASS');
  await journeyOpen('/espace', '.marketplace-dashboard', 'J00.2 restore member dashboard');
}
