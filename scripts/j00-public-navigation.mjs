import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function runJ00PublicNavigation({
  command, journeyOpen, evaluate, waitUntil, journeyScreenshot, apiResponses,
  verifyContact, verifyHttpNotFound,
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
  const message = 'Message synthétique de recette navigateur J00 ' + randomUUID();
  const fields = [
    ['.pm-contact-form input[type=text]', 'Recette J00'],
    ['.pm-contact-form input[type=email]', 'recette-j00@example.invalid'],
    ['.pm-contact-form textarea', message],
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
  const receipt = await evaluate('document.querySelector(".pm-contact-form .notice--success")?.textContent ?? ""');
  await verifyContact(message, receipt);
  await journeyScreenshot('j00-contact-receipt');
  console.log('[J00.1 Chrome] Contact validation, submission and reference: PASS');

  await journeyOpen('/contact?subject=privacy&request=export', '.pm-contact-form',
    'J00.1 anonymous privacy entry');
  await waitUntil('J00.1 anonymous privacy gate',
    'document.querySelector(".pm-contact-form .pm-info-notice")?.textContent.includes("compte authentifié")' +
    '&&document.querySelector(' + JSON.stringify(submit) + ')?.disabled===true', 120);
  await journeyScreenshot('j00-privacy-anonymous');
  console.log('[J00.1 Chrome] Anonymous privacy request requires authentication: PASS');

  const missingRoute = '/j00-page-inexistante-' + randomUUID();
  await verifyHttpNotFound(missingRoute);
  await verifyHttpNotFound('/annonces/j00-missing-' + randomUUID());
  await journeyOpen(missingRoute, '#not-found-title', 'J00.1 unknown page');
  assert.equal(await evaluate('document.querySelector("#not-found-title")?.textContent.trim()'),
    'Cette page s’est égarée.');
  await journeyScreenshot('j00-not-found');
  assert.equal(await evaluate('(() => {const a=document.querySelector("section[aria-labelledby=not-found-title] a[href=\'/\']");if(!a)return false;a.click();return true;})()'), true,
    'J00.1 404 must offer a return to home');
  await waitUntil('J00.1 return from not-found',
    'location.pathname==="/"&&!!document.querySelector(".home-v2__welcome h1")', 120);
  console.log('[J00.1 Chrome] Unknown page UI and return home: PASS');
}

// Check the browser receipt against exactly one independently read admin record.
export function verifyPersistedContact(records, message, receipt) {
  assert.ok(Array.isArray(records), 'Expected admin contact records');
  const matches = records.filter(record => record.message === message);
  assert.equal(matches.length, 1, 'Expected exactly one persisted synthetic contact');
  const record = matches[0];
  assert.ok(typeof record.id === 'string' && record.id.length >= 12, 'Missing persisted contact ID');
  assert.equal(record.name, 'Recette J00');
  assert.equal(record.email, 'recette-j00@example.invalid');
  assert.equal(record.subject, 'SHOP');
  assert.equal(record.status, 'NEW');
  assert.ok(typeof receipt === 'string' && receipt.includes('Référence ' + record.id.slice(0, 12)) &&
    receipt.includes('statut ' + record.status), 'Browser receipt must match persisted contact');
}

// Read-only HTTP check, deliberately restricted to the disposable local CI origin.
export async function verifyPublicHttpNotFound({ projectName, base, route, fetchImpl = fetch }) {
  assert.equal(projectName, 'projet-indiv26-m6-ci');
  const origin = new URL(base);
  assert.ok(origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname) &&
    !origin.username && !origin.password && origin.pathname === '/' && !origin.search && !origin.hash,
  'Expected isolated local HTTP origin');
  assert.match(route, /^\/(?:j00-page-inexistante-|annonces\/j00-missing-)[a-f0-9-]{36}$/);
  const response = await fetchImpl(new URL(route, origin), {
    redirect: 'manual', signal: AbortSignal.timeout(12000),
    headers: { accept: 'text/html' },
  });
  assert.equal(response.status, 404, 'Expected real missing resource HTTP 404');
  const html = await response.text();
  assert.ok(html.includes('not-found-title') && html.includes('Cette page s’est égarée.'),
    'Expected custom not-found page in HTTP response');
}

// Reuse the already loaded approved catalogue; no extra fixtures or mutations.
export async function runJ00ExchangeSearch({ publicListings, evaluate, waitUntil, journeyScreenshot }) {
  const links = '[...document.querySelectorAll(".pm-exchange-grid .pm-exchange-card__link")].map(a=>a.getAttribute("href"))';
  const trade = publicListings.filter(item => item.operationType === 'TRADE');
  assert.ok(trade.length > 0 && trade.length < publicListings.length, 'Expected both trade and donation fixtures');
  const target = trade.find(item => typeof item.title === 'string' && item.title.trim().length > 0 &&
    !trade.some(other => other.id !== item.id && [other.title, other.description, ...other.tradeWishes.map(w => w.label)]
      .join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr')
      .includes(item.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr'))));
  assert.ok(target, 'Expected a distinguishable trade fixture');
  const clickType = async label => {
    assert.equal(await evaluate('(() => {const b=[...document.querySelectorAll(".pm-filter-pills button")].find(x=>x.textContent.includes('+
      JSON.stringify(label)+'));if(!b)return false;b.click();return true;})()'), true, 'Missing operation filter');
  };
  const waitLinks = async (label, expected) => {
    await waitUntil(label, 'JSON.stringify('+links+')==='+JSON.stringify(JSON.stringify(expected)), 120);
    assert.deepEqual(await evaluate(links), expected);
  };
  const search = async value => {
    assert.equal(await evaluate('(() => {const el=document.querySelector(".pm-exchange-advanced-filters input[type=search]");'+
      'if(!el)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,'+
      JSON.stringify(value)+');el.dispatchEvent(new Event("input",{bubbles:true}));return true;})()'), true, 'Missing listing search');
  };
  await clickType('Échanges');
  await waitLinks('J00.1 TROC filter exact IDs', trade.map(item => '/annonces/'+item.id));
  await search(target.title.toLocaleUpperCase('fr'));
  await waitLinks('J00.1 combined TROC and case insensitive search', ['/annonces/'+target.id]);
  await journeyScreenshot('j00-exchange-search');
  await search('j00-absent-'+randomUUID());
  await waitUntil('J00.1 no matching listing', 'document.querySelector(".pm-exchange-catalog")?.innerText.includes("Aucune annonce dans ce filtre.")&&'+links+'.length===0', 120);
  assert.deepEqual(await evaluate(links), []);
  await search('');
  await waitLinks('J00.1 reset search restores trades', trade.map(item => '/annonces/'+item.id));
  await clickType('Toutes');
  await waitLinks('J00.1 reset type restores catalogue', publicListings.map(item => '/annonces/'+item.id));
  console.log('[J00.1 Chrome] TROC filter, combined search, empty state and reset: PASS');
}
