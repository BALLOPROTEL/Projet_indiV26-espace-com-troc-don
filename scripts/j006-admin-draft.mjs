import assert from 'node:assert/strict';
import { assertShopTarget } from './j00-shop-catalog.mjs';
import { accountMenuReady } from './m9-session-state.mjs';

export async function runJ006AdminDraft({projectName,base,admin,member,moderator,fixture,read,deny,switchUser,open,invalid,create,reload,screenshot}){
  assertShopTarget(projectName,base);
  assert.ok([admin,member,moderator].every(actor=>actor.sub));
  assert.equal(new Set([admin.sub,member.sub,moderator.sub]).size,3);
  assert.ok(admin.roles.includes('ADMIN')&&!member.roles.includes('ADMIN')&&!moderator.roles.includes('ADMIN'));
  assert.ok(/^j006-[a-f0-9]{8}$/.test(fixture.slug));
  const matches=rows=>rows.filter(p=>p.slug===fixture.slug);
  async function catalog(){return read(admin,'/api/admin/products');}
  async function assertPrivate(){
    assert.equal(matches(await read(member,'/api/products')).length,0,'Draft must not appear in public catalog');
  }
  assert.equal(matches(await catalog()).length,0);
  for(const actor of [member,moderator]){
    await switchUser(actor);
    await deny();
    await screenshot('j006-shop-denied-'+actor.username);
  }
  await switchUser(admin);
  await open();
  await invalid();
  assert.equal(matches(await catalog()).length,0);
  await create(fixture);
  const rows=matches(await catalog());
  assert.equal(rows.length,1);
  const product=rows[0];
  assert.ok(product.id);
  for(const key of ['slug','name','category','description'])assert.equal(product[key],fixture[key]);
  assert.equal(product.currency,'EUR');
  assert.equal(product.status,'DRAFT');
  assert.deepEqual(product.images,[]);
  assert.equal(product.variants.length,1);
  const variant=product.variants[0];
  assert.ok(variant.id);
  assert.deepEqual({sku:variant.sku,label:variant.label,priceCents:variant.priceCents,stock:variant.stock,active:variant.active},
    {sku:fixture.sku,label:'Standard',priceCents:2599,stock:3,active:true});
  await assertPrivate();
  await reload(fixture);
  assert.deepEqual(matches(await catalog()),[product],'Draft changed after reload');
  await assertPrivate();
  await screenshot('j006-admin-draft-persisted');
  console.log('[J00.6 Chrome] USER/MODERATOR denied, ADMIN invalid form rejected, real draft 201, exact variant and private persistence after reload: PASS');
  return product;
}

export function createAdminDraftBrowserActions({base,evaluate,waitUntil,command,journeyOpen,journeySwitchUser,journeyScreenshot,apiResponses}){
  const auth=accountMenuReady(new URL(base).origin);
  const route='/admin/boutique';
  const form='document.querySelector(".admin-products__create form")';
  const submit=form+'?.querySelector("button[type=submit]")';
  const root='document.querySelector(".admin-products")';
  const api='/api/admin/products';
  const observe=(start,status)=>assert.ok(apiResponses.slice(start).some(r=>r.path===api&&r.status===status),'Missing browser admin products HTTP '+status);
  async function clickSubmit(){
    assert.equal(await evaluate('(()=>{const b='+submit+';if(!b||b.disabled)return false;b.click();return true;})()'),true,'Missing enabled draft submit');
  }
  function cardReady(f){
    return auth+'&&location.pathname==='+JSON.stringify(route)+'&&(()=>{'+
      'const cards=[...document.querySelectorAll(".admin-products__card")].filter(c=>c.querySelector(".admin-products__metadata input[name=slug]")?.value==='+JSON.stringify(f.slug)+');'+
      'if(cards.length!==1)return false;const c=cards[0];'+
      'return c.querySelector("header h2")?.textContent.trim()==='+JSON.stringify(f.name)+
      '&&c.querySelector(".admin-products__status--draft")?.textContent.trim()==="Brouillon"&&c.querySelector(".admin-products__existing-variants strong")?.textContent.trim()==='+JSON.stringify(f.sku)+
      '&&c.querySelector(".admin-products__existing-variants input[name=stock]")?.value==="3"&&!c.querySelector("header a[href]");})()';
  }
  return {
    switchUser:actor=>journeySwitchUser(actor.username),
    deny:async()=>{
      const start=apiResponses.length;
      await journeyOpen(route,'.gate-card--denied','J00.6 non-ADMIN direct access');
      assert.equal(await evaluate('document.querySelector(".gate-card--denied h1")?.textContent.trim()==="Catalogue réservé aux administrateurs."&&!'+root),true);
      assert.equal(apiResponses.slice(start).some(r=>r.path===api&&r.status===200),false,'Non-ADMIN loaded private product data');
    },
    open:async()=>{
      const start=apiResponses.length;
      await journeyOpen(route,'.admin-products__create form','J00.6 ADMIN product catalog');
      await waitUntil('J00.6 loaded ADMIN catalog',auth+'&&!!document.querySelector(".admin-products__list")&&!'+root+'.querySelector("[role=alert]")',120);
      observe(start,200);
    },
    invalid:async()=>{
      const start=apiResponses.length;
      await clickSubmit();
      await waitUntil('J00.6 empty form validation','document.querySelector(".admin-products__create [role=alert]")?.textContent.includes("au moins 3 caractères")',120);
      assert.equal(apiResponses.slice(start).some(r=>r.path===api&&r.status===201),false);
    },
    create:async f=>{
      const fields={name:f.name,slug:f.slug,category:f.category,description:f.description};
      const fill='(()=>{const f='+form+';if(!f)return false;const set=(el,value)=>{if(!el)return false;const proto=el.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,"value").set.call(el,value);el.dispatchEvent(new Event("input",{bubbles:true}));return true;};'+
        'const fields='+JSON.stringify(fields)+';if(!Object.entries(fields).every(([name,value])=>set(f.elements.namedItem(name),value)))return false;'+
        'const v=f.querySelector(".admin-products__variant-draft");if(!v)return false;const inputs=[...v.querySelectorAll("input:not([type=checkbox])")];const values='+JSON.stringify([f.sku,'Standard','25,99','3'])+';return inputs.length===values.length&&inputs.every((el,i)=>set(el,values[i]));})()';
      assert.equal(await evaluate(fill),true,'Missing exact draft fields');
      const start=apiResponses.length;
      await clickSubmit();
      await waitUntil('J00.6 exact new draft card',cardReady(f)+'&&document.querySelector(".admin-products__create [role=status]")?.textContent.includes('+JSON.stringify(f.name)+')',120);
      observe(start,201);
    },
    reload:async f=>{
      const before=await evaluate('performance.timeOrigin');
      assert.ok(Number.isFinite(before)&&before>0);
      const start=apiResponses.length;
      await command('Page.reload',{ignoreCache:true});
      await waitUntil('J00.6 new administration document','performance.timeOrigin>'+before+'&&performance.getEntriesByType("navigation")[0]?.type==="reload"&&location.pathname==='+JSON.stringify(route),120);
      await waitUntil('J00.6 exact draft restored',cardReady(f),120);
      observe(start,200);
    },
    screenshot:journeyScreenshot,
  };
}
