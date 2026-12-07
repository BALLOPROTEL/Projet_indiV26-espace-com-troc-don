import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function runJ00PublicNavigation({
  command, journeyOpen, evaluate, waitUntil, journeyScreenshot, apiResponses,
  projectName = process.env.COMPOSE_PROJECT_NAME,
}) {
  // Executed on the disposable M6 CI stack, before any browser login.
  assert.equal(projectName, 'projet-indiv26-m6-ci');
  await command('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false,
  });
  await journeyOpen('/', '.pm-footer', 'J00.1 public home');
  const pages = [
    ['/notre-histoire', 'La Petite Maison de l’Épouvante', '.pm-prototype-title h1'],
    ['/faq', 'Comment peut-on vous aider ?', '.pm-prototype-title h1'],
    ['/confidentialite', 'Politique de confidentialité', '.pm-legal-hero h1'],
    ['/conditions', 'Conditions d’utilisation', '.pm-legal-hero h1'],
    ['/mentions-legales', 'Mentions légales', '.pm-legal-hero h1'],
    ['/contact', 'Nous contacter', '.pm-prototype-title h1'],
  ];
  for (const [route, heading, selector] of pages) {
    const linkSelector = '.pm-footer a[href="' + route + '"]';
    assert.equal(await evaluate('(() => {const a=document.querySelector(' +
      JSON.stringify(linkSelector) + ');if(!a)return false;a.click();return true;})()'),
      true, 'J00.1 missing footer link: ' + route);
    await waitUntil('J00.1 footer navigation ' + route,
      'location.pathname===' + JSON.stringify(route) +
      '&&document.querySelector(' + JSON.stringify(selector) +
      ')?.textContent.trim()===' + JSON.stringify(heading), 120);
    if (['/confidentialite', '/conditions', '/mentions-legales'].includes(route)) {
      assert.equal(await evaluate('document.querySelector(".pm-legal-page [role=note]")?.textContent.includes("projet pédagogique CESI")'), true,
        'J00.1 legal notice must identify the educational scope');
    }
    await journeyScreenshot('j00-public-' + route.slice(1));
    console.log('[J00.1 Chrome] Footer navigation ' + route + ': PASS');
  }

  const submit = '.pm-contact-form button.pm-button--teal';
  await waitUntil('J00.1 contact blank form disabled',
    'document.querySelector(' + JSON.stringify(submit) + ')?.disabled===true', 60);
  const fields = [
    ['.pm-contact-form input[type=text]', 'Recette J00'],
    ['.pm-contact-form input[type=email]', 'recette-j00@example.invalid'],
    ['.pm-contact-form textarea', 'Message synthétique de recette navigateur J00 ' + randomUUID()],
  ];
  for (const [selector, value] of fields) {
    assert.equal(await evaluate('(() => {const el=document.querySelector(' +
      JSON.stringify(selector) + ');if(!el)return false;' +
      'const proto=el.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;' +
      'Object.getOwnPropertyDescriptor(proto,"value").set.call(el,' +
      JSON.stringify(value) + ');el.dispatchEvent(new Event("input",{bubbles:true}));return true;})()'),
      true, 'J00.1 contact field missing: ' + selector);
  }
  await waitUntil('J00.1 contact valid form enabled',
    'document.querySelector(' + JSON.stringify(submit) + ')?.disabled===false', 60);
  const responseStart = apiResponses.length;
  assert.equal(await evaluate('(() => {const b=document.querySelector(' +
    JSON.stringify(submit) + ');if(!b||b.disabled)return false;b.click();return true;})()'), true);
  await waitUntil('J00.1 real contact receipt',
    'document.querySelector(".pm-contact-form .notice--success")?.textContent.includes("Demande enregistrée.")' +
    '&&document.querySelector(".pm-contact-form .notice--success")?.textContent.includes("Référence")', 120);
  assert.ok(apiResponses.slice(responseStart).some(r => r.path === '/api/contact' && r.status >= 200 && r.status < 300),
    'J00.1 contact submission must receive a real successful API response');
  await journeyScreenshot('j00-contact-receipt');
  console.log('[J00.1 Chrome] Contact validation, submission and reference: PASS');

  await journeyOpen('/contact?subject=privacy&request=export', '.pm-contact-form',
    'J00.1 anonymous privacy entry');
  await waitUntil('J00.1 anonymous privacy gate',
    'document.querySelector(".pm-contact-form .pm-info-notice")?.textContent.includes("compte authentifié")' +
    '&&document.querySelector(' + JSON.stringify(submit) + ')?.disabled===true', 120);
  await journeyScreenshot('j00-privacy-anonymous');
  console.log('[J00.1 Chrome] Anonymous privacy request requires authentication: PASS');

  await journeyOpen('/j00-page-inexistante-' + randomUUID(), '#not-found-title', 'J00.1 unknown page');
  assert.equal(await evaluate('document.querySelector("#not-found-title")?.textContent.trim()'),
    'Cette page s’est égarée.');
  await journeyScreenshot('j00-not-found');
  assert.equal(await evaluate('(() => {const a=document.querySelector("section[aria-labelledby=not-found-title] a[href=\'/\']");if(!a)return false;a.click();return true;})()'), true,
    'J00.1 404 must offer a return to home');
  await waitUntil('J00.1 return from not-found',
    'location.pathname==="/"&&!!document.querySelector(".home-v2__welcome h1")', 120);
  console.log('[J00.1 Chrome] Unknown page UI and return home: PASS');
}
