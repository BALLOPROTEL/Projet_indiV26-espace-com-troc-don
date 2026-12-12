import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Only the disposable CI stack may receive synthetic commercial fixtures.
export function assertShopTarget(projectName, origin) {
  assert.equal(projectName, 'projet-indiv26-m6-ci');
  const url = new URL(origin);
  assert.ok(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname) &&
    !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
  'J00 shop fixture target must be an explicit local HTTP origin');
}

export async function prepareShopSeed({ projectName, base, gateway, issuer, browserToken, png, fetchImpl = fetch }) {
  for (const origin of [base, gateway, issuer]) assertShopTarget(projectName, origin);
  const admin = await browserToken('demo-admin');
  assert.ok(admin.roles.includes('ADMIN'), 'J00 requires a real demo ADMIN');
  const request = async (path, status, options) => {
    const response = await fetchImpl(gateway + path, {
      ...options,
      headers: { ...options.headers, authorization: 'Bearer ' + admin.value },
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    assert.equal(response.status, status, 'J00 fixture API ' + path);
    return response.json();
  };
  return input => seedShopProduct({ ...input, request, png });
}

export async function seedShopProduct({ request, png, suffix, category, stock }) {
  const product = await request('/api/admin/products', 201, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      slug: 'j00-' + suffix, name: 'Recette J00 ' + suffix,
      description: 'Produit synthétique réservé à la recette navigateur.',
      category,
      variants: [
        { sku: 'J00-' + suffix.toUpperCase() + '-A', label: 'Standard', priceCents: 2599, stock },
        { sku: 'J00-' + suffix.toUpperCase() + '-B', label: 'Épuisée', priceCents: 2999, stock: 0 },
      ],
    }),
  });
  assert.equal(product.status, 'DRAFT');
  const images = new FormData();
  images.append('images', new Blob([png], { type: 'image/png' }), 'j00.png');
  await request('/api/admin/products/' + product.id + '/images', 200, { method: 'PUT', body: images });
  const published = await request('/api/admin/products/' + product.id + '/publish', 200, { method: 'POST' });
  assert.equal(published.status, 'PUBLISHED');
  return { slug: 'j00-' + suffix, name: 'Recette J00 ' + suffix, category, stock };
}

export async function runJ00ShopCatalog({
  projectName, base, gateway, seed, command, journeyOpen, evaluate, waitUntil, journeyScreenshot,
}) {
  assertShopTarget(projectName, base);
  assertShopTarget(projectName, gateway);
  const suffix = randomUUID().slice(0, 8);
  const a = await seed({ suffix: suffix + '-a', category: 'J00 A ' + suffix, stock: 3 });
  const b = await seed({ suffix: suffix + '-b', category: 'J00 B ' + suffix, stock: 2 });
  await command('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false,
  });
  await journeyOpen('/boutique', '.pm-shop-layout', 'J00 shop catalogue');
  const links = 'Array.from(document.querySelectorAll(".pm-real-product-card h2 a"), a=>a.getAttribute("href"))';
  const routeA = '/boutique/produit/' + a.slug;
  const routeB = '/boutique/produit/' + b.slug;
  await waitUntil('J00 both published fixtures loaded',
    links + '.includes(' + JSON.stringify(routeA) + ')&&' +
    links + '.includes(' + JSON.stringify(routeB) + ')', 120);

  assert.equal(await evaluate('(() => {const l=[...document.querySelectorAll(".pm-shop-filters label")]' +
    '.find(l=>l.textContent.trim()===' + JSON.stringify(a.category) +
    ');const input=l?.querySelector("input");if(!input)return false;input.click();return true;})()'), true);
  await waitUntil('J00 category filter selects only fixture A',
    'JSON.stringify(' + links + ')===' + JSON.stringify(JSON.stringify([routeA])), 120);
  await journeyScreenshot('j00-shop-category');

  const reset = '(() => {const b=document.querySelector(".pm-shop-reset");if(!b||b.disabled)return false;b.click();return true;})()';
  assert.equal(await evaluate(reset), true);
  await waitUntil('J00 category reset restores both fixtures',
    links + '.includes(' + JSON.stringify(routeA) + ')&&' + links + '.includes(' + JSON.stringify(routeB) + ')', 120);

  async function search(value) {
    assert.equal(await evaluate('(() => {const input=document.querySelector(".pm-shop-toolbar input[type=search]");' +
      'if(!input)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,' +
      JSON.stringify(value) + ');input.dispatchEvent(new Event("input",{bubbles:true}));return true;})()'), true);
  }
  await search(a.name.toUpperCase());
  await waitUntil('J00 case insensitive product search',
    'JSON.stringify(' + links + ')===' + JSON.stringify(JSON.stringify([routeA])), 120);
  await journeyScreenshot('j00-shop-search');
  await search('no-match-' + suffix);
  await waitUntil('J00 no results state', 'document.querySelector(".pm-shop-content .pm-prototype-empty h2")?.textContent.includes("Aucun produit ne correspond")', 120);
  await journeyScreenshot('j00-shop-no-results');
  assert.equal(await evaluate(reset), true);
  await waitUntil('J00 search reset restores both fixtures',
    links + '.includes(' + JSON.stringify(routeA) + ')&&' + links + '.includes(' + JSON.stringify(routeB) + ')', 120);

  assert.equal(await evaluate('(() => {const a=document.querySelector(' +
    JSON.stringify('.pm-real-product-card h2 a[href="' + routeA + '"]') +
    ');if(!a)return false;a.click();return true;})()'), true);
  await waitUntil('J00 real product detail title',
    'location.pathname===' + JSON.stringify(routeA) +
    '&&document.querySelector(".pm-real-product-detail h1")?.textContent.trim()===' + JSON.stringify(a.name), 120);
  await waitUntil('J00 product image actually loaded',
    '(() => {const img=document.querySelector(".pm-real-product-gallery__stage img");return !!img&&img.complete&&img.naturalWidth>0;})()', 120);
  const variant = await evaluate('(() => ({labels:[...document.querySelectorAll(".pm-product-variant")].map(l=>({text:l.textContent,disabled:l.querySelector("input")?.disabled,checked:l.querySelector("input")?.checked})),quantities:[...document.querySelectorAll(".pm-product-cart-action select option")].map(o=>Number(o.value)),action:document.querySelector(".pm-product-cart-action button")?.textContent.trim()}))()');
  assert.equal(variant.labels.length, 2);
  assert.ok(variant.labels.some(v => v.text.includes('Standard') && v.text.includes('3 en stock') && v.checked && !v.disabled));
  assert.ok(variant.labels.some(v => v.text.includes('Épuisée') && v.text.includes('Indisponible') && v.disabled));
  assert.deepEqual(variant.quantities, [1, 2, 3]);
  assert.equal(variant.action, 'Se connecter pour ajouter');
  await journeyScreenshot('j00-shop-product-detail');
  console.log('[J00.1 Chrome] Real catalogue category, search, empty state, detail, image, variant and anonymous purchase gate: PASS');
  return a;
}
