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
    const visible = expected.slice(0, 6);
    await waitUntil(label, 'JSON.stringify('+links+')==='+JSON.stringify(JSON.stringify(visible)), 120);
    assert.deepEqual(await evaluate(links), visible);
    assert.equal(await evaluate('document.querySelector(".pm-exchange-pagination__status")?.textContent.trim()'),
      expected.length ? 'Annonces 1–' + visible.length + ' sur ' + expected.length : '0 annonce');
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

// Exercise each advanced filter with a meaningful proper subset, then
// intersect all three. Expected IDs come from the already loaded real API.
export async function runJ00AdvancedExchangeFilters({ publicListings, fixtureIds, evaluate, waitUntil, journeyScreenshot }) {
  const fixtures = fixtureIds.map(id => publicListings.find(item => item.id === id));
  assert.equal(fixtures.length, 4);
  assert.ok(fixtures.every(Boolean), 'All four existing J00 filter fixtures must be public');
  assert.equal(new Set(fixtureIds).size, 4);
  const target = fixtures[0];
  const fields = ['category', 'city', 'condition'];
  const links = '[...document.querySelectorAll(".pm-exchange-grid .pm-exchange-card__link")].map(a=>a.getAttribute("href"))';
  const expected = items => items.map(item => '/annonces/' + item.id);
  const waitLinks = async (label, items) => {
    const ids = expected(items).slice(0, 6);
    await waitUntil(label, 'JSON.stringify('+links+')==='+JSON.stringify(JSON.stringify(ids)), 120);
    assert.deepEqual(await evaluate(links), ids);
    assert.equal(await evaluate('document.querySelector(".pm-exchange-pagination__status")?.textContent.trim()'),
      items.length ? 'Annonces 1–' + ids.length + ' sur ' + items.length : '0 annonce');
  };
  const subset = (items, field) => items.filter(item => item[field] === target[field]);
  const select = async (index, value) => {
    assert.equal(await evaluate('(() => {const el=document.querySelectorAll(".pm-exchange-advanced-filters select")['+index+'];'+
      'const value='+JSON.stringify(value)+';if(!el||![...el.options].some(o=>o.value===value))return false;'+
      'Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(el,value);'+
      'el.dispatchEvent(new Event("change",{bubbles:true}));return true;})()'), true, 'Missing advanced filter option');
  };
  for (const [index, field] of fields.entries()) {
    assert.ok(typeof target[field] === 'string' && target[field].length > 0, 'Fixture metadata required: '+field);
    const matches = subset(publicListings, field);
    assert.ok(matches.length > 0 && matches.length < publicListings.length, 'Filter must narrow results: '+field);
    assert.ok(fixtures.some(item => item[field] !== target[field]), 'Fixture contrast required: '+field);
    await select(index, target[field]);
    await waitLinks('J00.1 advanced '+field, matches);
    await select(index, '');
    await waitLinks('J00.1 reset '+field, publicListings);
  }
  let intersection = publicListings;
  for (const [index, field] of fields.entries()) {
    const next = subset(intersection, field);
    assert.ok(next.length < intersection.length, 'Each combined filter must narrow the preceding result: '+field);
    await select(index, target[field]);
    await waitLinks('J00.1 combined '+field, next);
    intersection = next;
  }
  assert.deepEqual(intersection.map(item=>item.id), [target.id]);
  await journeyScreenshot('j00-exchange-advanced-filters');
  for (const index of [2,1,0]) {
    await select(index, '');
    const active = fields.slice(0,index);
    await waitLinks('J00.1 combined reset '+index, publicListings.filter(item=>active.every(field=>item[field]===target[field])));
  }
  console.log('[J00.1 Chrome] Category, city, condition, combined filters and reset: PASS');
}

// Real browser checks; injected CDP actions permit unit tests of the orchestration.
export async function runExchangePagination({ publicListings, evaluate, waitUntil, journeyScreenshot }) {
  assert.ok(publicListings.length >= 7, 'Pagination requires at least seven real approved listings');
  const exchangeLinkExpression = '[...document.querySelectorAll(".pm-exchange-grid .pm-exchange-card__link")].map(a=>a.getAttribute("href"))';
  const pageSelector = '.pm-exchange-pagination__nav';
  const allLinks = publicListings.map(item => '/annonces/' + item.id);
  const waitPage = async (label, links, page = 1) => {
    const total = links.length;
    const expected = links.slice((page - 1) * 6, page * 6);
    await waitUntil(label,
      'JSON.stringify(' + exchangeLinkExpression + ')===' + JSON.stringify(JSON.stringify(expected)), 120);
    assert.deepEqual(await evaluate(exchangeLinkExpression), expected);
    const status = total ? 'Annonces ' + ((page - 1) * 6 + 1) + '–' + Math.min(page * 6, total) + ' sur ' + total : '0 annonce';
    assert.equal(await evaluate('document.querySelector(".pm-exchange-pagination__status")?.textContent.trim()'), status);
    if (total > 6) {
      assert.equal(await evaluate('document.querySelector(".pm-exchange-pagination__nav [aria-current=page]")?.textContent.trim()'), String(page));
    }
  };
  const pageButton = async label => {
    assert.equal(await evaluate('(() => {const button=[...document.querySelectorAll(' +
      JSON.stringify(pageSelector + ' button') + ')].find(el=>(el.getAttribute("aria-label")||el.textContent.trim())===' +
      JSON.stringify(label) + ');if(!button||button.disabled)return false;button.click();return true;})()'), true,
      'Expected enabled pagination button: ' + label);
  };
  const isDisabled = label => evaluate('([...document.querySelectorAll(' +
    JSON.stringify(pageSelector + ' button') + ')].find(el=>el.textContent.trim()===' +
    JSON.stringify(label) + '))?.disabled===true');
  await waitPage('Prototype 07 first page exact approved IDs', allLinks);
  assert.equal(await isDisabled('Précédent'), true);
  const totalPages = Math.ceil(allLinks.length / 6);
  for (let page = 2; page <= totalPages; page++) {
    await pageButton('Suivant');
    await waitPage('Prototype 07 exact approved page ' + page, allLinks, page);
  }
  assert.equal(await isDisabled('Suivant'), true);
  await journeyScreenshot('j02-exchange-last-page');
  await pageButton('Précédent');
  await waitPage('Prototype 07 previous page', allLinks, totalPages - 1);
  await pageButton('Page 1');
  await waitPage('Prototype 07 numbered first page', allLinks);
  await pageButton('Page 2');
  await waitPage('Prototype 07 second page before filter', allLinks, 2);
  console.log('[J02.3 Chrome] Six listings/page, exact IDs across all pages, bounds and numbered navigation: PASS');

  const filters = await evaluate(
    '[...document.querySelectorAll(".pm-filter-pills button")].map(b=>b.textContent.trim())',
  );
  assert.equal(filters.length, 3,
    'Prototype 07 must expose All / Trades / Donations filters');

  // Real DON filter.
  assert.equal(await evaluate('(() => {' +
    'const button=[...document.querySelectorAll(".pm-filter-pills button")]' +
    '.find(el=>el.textContent.includes("Dons"));if(!button)return false;button.click();return true;})()'),
    true, 'Prototype 07 must expose a Donations filter');
  const donationLinks = publicListings
    .filter(item => item.operationType === 'DONATION')
    .map(item => '/annonces/' + item.id);
  await waitPage('Prototype 07 DON filter resets to page one', donationLinks);

  // Return to All before visual/accessibility checks.
  assert.equal(await evaluate('(() => {' +
    'const button=[...document.querySelectorAll(".pm-filter-pills button")]' +
    '.find(el=>el.textContent.includes("Toutes"));if(!button)return false;button.click();return true;})()'),
    true, 'Prototype 07 must expose an All filter');
  await waitPage('Prototype 07 all listings restored', allLinks);

  return { waitPage, pageButton, allLinks };
}
