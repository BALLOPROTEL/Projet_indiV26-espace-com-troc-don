import assert from 'node:assert/strict';
import { assertShopTarget } from './j00-shop-catalog.mjs';
import { accountMenuReady } from './m9-session-state.mjs';

export async function runJ006Cart({projectName,base,fixture,member,other,read,readProduct,switchUser,openProduct,add,openCart,change,reload,remove,clearCancel,clear,screenshot}){
  assertShopTarget(projectName,base);
  assert.match(fixture.slug,/^j00-[a-f0-9]{8}-a$/);
  assert.ok(member.sub&&other.sub&&member.sub!==other.sub);
  const product=await readProduct(fixture.slug);
  assert.equal(product.slug,fixture.slug);
  assert.equal(product.name,fixture.name);
  assert.equal(product.availableStock,3);
  const variant=product.variants.find(v=>v.label==='Standard');
  assert.ok(variant?.id&&product.id);
  assert.equal(variant.priceCents,2599);
  assert.equal(variant.stock,3);
  assert.equal(variant.active,true);
  async function check(actor,quantity){
    const cart=await read(actor,'/api/cart');
    assert.equal(cart.currency,'EUR');
    assert.equal(cart.hasUnavailableItems,false);
    assert.equal(cart.items.length,quantity?1:0);
    assert.equal(cart.subtotalCents,quantity*variant.priceCents);
    if(quantity){
      const item=cart.items[0];
      assert.deepEqual({
        productId:item.productId,variantId:item.variantId,productSlug:item.productSlug,productName:item.productName,
        variantLabel:item.variantLabel,quantity:item.quantity,unitPriceCents:item.unitPriceCents,
        lineTotalCents:item.lineTotalCents,stock:item.stock,available:item.available,unavailableReason:item.unavailableReason,
      },{
        productId:product.id,variantId:variant.id,productSlug:product.slug,productName:product.name,
        variantLabel:variant.label,quantity,unitPriceCents:2599,lineTotalCents:quantity*2599,stock:3,available:true,unavailableReason:null,
      });
    }
    const current=await readProduct(fixture.slug);
    assert.deepEqual(current,product,'Cart actions must not change catalog product or stock');
    return cart;
  }
  await check(member,0);
  await check(other,0);
  await switchUser(member);
  await openProduct(product,variant);
  await add(2);
  await check(member,2);
  await openCart(product,variant,2);
  await change(product,variant,3);
  const before=await check(member,3);
  await reload(product,variant,3);
  assert.deepEqual(await check(member,3),before);
  await screenshot('j006-cart-member-persisted');
  await switchUser(other);
  await openCart(product,variant,0);
  await check(other,0);
  await openProduct(product,variant);
  await add(1);
  await check(other,1);
  assert.deepEqual(await check(member,3),before);
  await openCart(product,variant,1);
  await clearCancel(product,variant,1);
  await check(other,1);
  await clear();
  await check(other,0);
  await reload(product,variant,0);
  await screenshot('j006-cart-other-cleared');
  await switchUser(member);
  await openCart(product,variant,3);
  assert.deepEqual(await check(member,3),before);
  await remove(product,variant);
  await check(member,0);
  await reload(product,variant,0);
  await check(other,0);
  await screenshot('j006-cart-member-removed');
  console.log('[J00.6 Chrome] Cart add/update/reload, two USER isolation, cancel/confirm clear, remove and unchanged catalog stock: PASS');
}

export function createCartBrowserActions({base,fixture,evaluate,waitUntil,command,journeyOpen,journeySwitchUser,journeyScreenshot,apiResponses}){
  const auth=accountMenuReady(new URL(base).origin);
  const route='/boutique/produit/'+encodeURIComponent(fixture.slug);
  const detailApi='/api/products/'+encodeURIComponent(fixture.slug);
  const select='.pm-product-cart-action select';
  const observed=(start,path,status)=>assert.ok(apiResponses.slice(start).some(r=>r.path===path&&r.status===status),'Missing browser HTTP '+status+' '+path);
  const readyEmpty=auth+'&&location.pathname==="/panier"&&document.querySelector(".pm-cart-empty h2")?.textContent.trim()==="Votre panier est vide"&&!document.querySelector(".pm-cart-real__item, [role=alert]")';
  function ready(p,v,q){
    if(q===0)return readyEmpty;
    const money=new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(v.priceCents/100).replace(/\s/g,'');
    const total=new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(v.priceCents*q/100).replace(/\s/g,'');
    return auth+'&&location.pathname==="/panier"&&(()=>{const cards=[...document.querySelectorAll(".pm-cart-real__item")];if(cards.length!==1||document.querySelector("[role=alert]"))return false;const c=cards[0];const normalize=s=>s?.replace(/\\s/g,"");'+
      'return c.querySelector("h2 a")?.getAttribute("href")==='+JSON.stringify(route)+'&&c.querySelector("h2 a")?.textContent.trim()==='+JSON.stringify(p.name)+
      '&&c.querySelector(".pm-cart-real__item-info small")?.textContent.trim()==='+JSON.stringify(v.label)+
      '&&normalize(c.querySelector(".pm-cart-real__item-info span")?.textContent).includes('+JSON.stringify(money)+')'+
      '&&c.querySelector("select")?.value==='+JSON.stringify(String(q))+'&&!c.querySelector("select")?.disabled&&JSON.stringify([...c.querySelectorAll("select option")].map(o=>Number(o.value)))==="[1,2,3]"'+
      '&&normalize(c.querySelector(".pm-cart-real__line-total strong")?.textContent)==='+JSON.stringify(total)+
      '&&normalize(document.querySelector(".pm-cart-real__summary div strong")?.textContent)==='+JSON.stringify(total)+
      '&&!!document.querySelector(".pm-cart-real__summary a[href=\'/commande\']")&&!c.classList.contains("pm-cart-real__item--unavailable");})()';
  }
  async function waitCart(p,v,q){await waitUntil('J00.6 exact cart quantity '+q,ready(p,v,q),120);}
  async function click(selector,label){
    assert.equal(await evaluate('(()=>{const b=[...document.querySelectorAll('+JSON.stringify(selector)+')].find(x=>x.textContent.trim()==='+JSON.stringify(label)+');if(!b||b.disabled)return false;b.click();return true;})()'),true,'Missing enabled '+label);
  }
  async function quantity(selector,q){
    assert.equal(await evaluate('(()=>{const s=document.querySelector('+JSON.stringify(selector)+');if(!s||s.disabled||![...s.options].some(o=>o.value==='+JSON.stringify(String(q))+'&&!o.disabled))return false;s.value='+JSON.stringify(String(q))+';s.dispatchEvent(new Event("change",{bubbles:true}));return true;})()'),true,'Missing available quantity');
  }
  return {
    switchUser:actor=>journeySwitchUser(actor.username),
    openProduct:async(p,v)=>{
      const start=apiResponses.length;
      await journeyOpen(route,'.pm-real-product-detail','J00.6 cart product',p.name);
      await waitUntil('J00.6 real available product',auth+'&&document.querySelector(".pm-product-variant--selected small")?.textContent.trim()==='+JSON.stringify('Réf. '+v.sku)+'&&!!document.querySelector(".pm-product-cart-action button")&&!document.querySelector(".pm-product-cart-action button").disabled&&JSON.stringify([...document.querySelectorAll(".pm-product-cart-action select option")].map(o=>Number(o.value)))==="[1,2,3]"',120);
      observed(start,detailApi,200);
    },
    add:async q=>{
      await quantity(select,q);
      await waitUntil('J00.6 product quantity selected','document.querySelector('+JSON.stringify(select)+')?.value==='+JSON.stringify(String(q)),120);
      const start=apiResponses.length;
      await click('.pm-product-cart-action button','Ajouter au panier');
      await waitUntil('J00.6 product added','document.querySelector(".pm-real-product-detail [role=status]")?.textContent.includes("Produit ajouté à votre panier.")',120);
      observed(start,'/api/cart/items',201);
    },
    openCart:async(p,v,q)=>{
      const start=apiResponses.length;
      await journeyOpen('/panier','.pm-cart-real__heading','J00.6 personal cart');
      await waitCart(p,v,q);
      observed(start,'/api/cart',200);
    },
    change:async(p,v,q)=>{
      const start=apiResponses.length;
      await quantity('.pm-cart-real__item select',q);
      await waitCart(p,v,q);
      observed(start,'/api/cart/items/'+encodeURIComponent(v.id),200);
    },
    reload:async(p,v,q)=>{
      const before=await evaluate('performance.timeOrigin');
      assert.ok(Number.isFinite(before)&&before>0);
      const start=apiResponses.length;
      await command('Page.reload',{ignoreCache:true});
      await waitUntil('J00.6 new cart document','performance.timeOrigin>'+before+'&&performance.getEntriesByType("navigation")[0]?.type==="reload"&&location.pathname==="/panier"',120);
      await waitCart(p,v,q);
      observed(start,'/api/cart',200);
    },
    remove:async(p,v)=>{
      const start=apiResponses.length;
      await click('.pm-cart-real__item button','Retirer');
      await waitCart(p,v,0);
      observed(start,'/api/cart/items/'+encodeURIComponent(v.id),200);
    },
    clearCancel:async(p,v,q)=>{
      await click('.pm-cart-real__heading button','Vider le panier');
      await waitUntil('J00.6 clear confirmation','!!document.querySelector(".pm-cart-real__clear-confirm")',120);
      await click('.pm-cart-real__clear-confirm button','Annuler');
      await waitUntil('J00.6 clear cancelled','!document.querySelector(".pm-cart-real__clear-confirm")',120);
      await waitCart(p,v,q);
    },
    clear:async()=>{
      await click('.pm-cart-real__heading button','Vider le panier');
      await waitUntil('J00.6 clear confirmation','!!document.querySelector(".pm-cart-real__clear-confirm")',120);
      const start=apiResponses.length;
      await click('.pm-cart-real__clear-confirm button','Confirmer');
      await waitUntil('J00.6 cleared cart',readyEmpty,120);
      observed(start,'/api/cart',200);
    },
    screenshot:journeyScreenshot,
  };
}
