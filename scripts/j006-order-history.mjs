import assert from 'node:assert/strict';
import { assertShopTarget } from './j00-shop-catalog.mjs';
import { accountMenuReady } from './m9-session-state.mjs';

export const delivery={
  recipientFirstName:'Recette',recipientLastName:'J006',
  email:'j006-order@example.invalid',addressLine1:'12 rue de Recette',
  postalCode:'75001',city:'Paris',countryCode:'FR',
};

export async function runJ006OrderHistory({projectName,base,fixture,member,other,read,readProduct,cart,openCheckout,invalid,submit,confirmation,history,detailFromHistory,reload,denied,screenshot}){
  assertShopTarget(projectName,base);
  assert.match(fixture.slug,/^j00-[a-f0-9]{8}-a$/);
  assert.ok(member.sub&&other.sub&&member.sub!==other.sub);
  const p=await readProduct(fixture.slug);
  assert.equal(p.slug,fixture.slug);
  assert.equal(p.name,fixture.name);
  const v=p.variants.find(x=>x.label==='Standard');
  assert.ok(p.id&&v?.id&&v.active);
  assert.equal(v.stock,3);
  assert.equal(v.priceCents,2599);
  const mine=()=>read(member,'/api/orders');
  const theirs=()=>read(other,'/api/orders');
  const before=await mine(),otherBefore=await theirs();
  assert.ok(Array.isArray(before)&&Array.isArray(otherBefore));
  assert.equal(new Set(before.map(o=>o.id)).size,before.length);
  assert.equal((await read(member,'/api/cart')).items.length,0);
  assert.equal((await read(other,'/api/cart')).items.length,0);
  // Caller is already the member after the completed cart recipe.
  await cart.openProduct(p,v);
  await cart.add(2);
  await cart.openCart(p,v,2);
  const cartBefore=await read(member,'/api/cart');
  assert.equal(cartBefore.items.length,1);
  assert.equal(cartBefore.items[0].variantId,v.id);
  assert.equal(cartBefore.items[0].quantity,2);
  assert.equal(cartBefore.subtotalCents,5198);
  await openCheckout(p,v);
  await invalid();
  assert.deepEqual(await mine(),before,'Invalid checkout created an order');
  const id=await submit(delivery);
  assert.ok(typeof id==='string'&&id&&!before.some(o=>o.id===id));
  const order=await read(member,'/api/orders/'+encodeURIComponent(id));
  assert.equal(order.id,id);
  assert.equal(order.status,'DRAFT');
  assert.equal(order.currency,'EUR');
  assert.equal(order.subtotalCents,5198);
  assert.equal(order.reservationExpiresAt,null);
  assert.equal(order.paidAt,null);
  for(const [key,value] of Object.entries(delivery))assert.equal(order[key],value);
  assert.equal(order.items.length,1);
  const item=order.items[0];
  assert.ok(item.id);
  assert.deepEqual({
    orderId:item.orderId,productId:item.productId,variantId:item.variantId,
    productSlug:item.productSlug,productName:item.productName,variantLabel:item.variantLabel,
    unitPriceCents:item.unitPriceCents,quantity:item.quantity,lineTotalCents:item.lineTotalCents,
  },{
    orderId:id,productId:p.id,variantId:v.id,productSlug:p.slug,productName:p.name,
    variantLabel:v.label,unitPriceCents:2599,quantity:2,lineTotalCents:5198,
  });
  async function stable(){
    assert.deepEqual(await read(member,'/api/orders/'+encodeURIComponent(id)),order);
    const rows=await mine();
    assert.equal(rows.length,before.length+1);
    assert.deepEqual(rows.filter(o=>o.id===id),[order]);
    assert.deepEqual(rows.filter(o=>o.id!==id),before);
    assert.deepEqual(await theirs(),otherBefore);
    assert.deepEqual(await readProduct(fixture.slug),p,'Draft must not change catalog stock or price');
  }
  await stable();
  assert.deepEqual(await read(member,'/api/cart'),cartBefore,'Preparing draft must keep cart');
  await confirmation(order);
  await screenshot('j006-order-draft');
  await history(order,before.length+1);
  await screenshot('j006-order-history');
  await detailFromHistory(order);
  await reload(order);
  await stable();
  // Change cart after order creation; prove the order line is a frozen snapshot.
  await cart.openCart(p,v,2);
  await cart.change(p,v,1);
  assert.equal((await read(member,'/api/cart')).subtotalCents,2599);
  await stable();
  await cart.remove(p,v);
  assert.equal((await read(member,'/api/cart')).items.length,0);
  await cart.switchUser(other);
  await history(null,otherBefore.length);
  await denied(order);
  await screenshot('j006-order-outsider-denied');
  await cart.switchUser(member);
  await history(order,before.length+1);
  await detailFromHistory(order);
  await stable();
  assert.equal((await read(other,'/api/cart')).items.length,0);
  console.log('[J00.6 Chrome] Draft order form/201, exact delivery and frozen totals, history/reload, outsider 404 and unchanged stock: PASS');
  return order;
}

export function createOrderHistoryBrowserActions({base,evaluate,waitUntil,command,journeyOpen,journeyScreenshot,apiResponses}){
  const auth=accountMenuReady(new URL(base).origin);
  const form='document.querySelector(".pm-checkout-form")';
  const route=order=>'/commande/confirmation?id='+encodeURIComponent(order.id);
  const detailApi=order=>'/api/orders/'+encodeURIComponent(order.id);
  const amount=cents=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(cents/100).replace(/\s/g,'');
  const observed=(start,path,status)=>assert.ok(apiResponses.slice(start).some(r=>r.path===path&&r.status===status),'Missing browser HTTP '+status+' '+path);
  async function click(selector,label){
    assert.equal(await evaluate('(()=>{const b=[...document.querySelectorAll('+JSON.stringify(selector)+')].find(x=>x.textContent.trim()==='+JSON.stringify(label)+');if(!b||b.disabled)return false;b.click();return true;})()'),true,'Missing enabled '+label);
  }
  function detailReady(order){
    const address=order.addressLine1+', '+order.postalCode+' '+order.city+' · '+order.countryCode;
    return auth+'&&location.pathname==="/commande/confirmation"&&new URLSearchParams(location.search).get("id")==='+JSON.stringify(order.id)+'&&(()=>{const c=document.querySelector(".pm-order-confirmation");if(!c||c.querySelector("[role=alert]"))return false;const rows=[...c.querySelectorAll(".pm-order-confirmation__details > div")];const values=Object.fromEntries(rows.map(r=>[r.querySelector("span")?.textContent.trim(),r.querySelector("strong")?.textContent.trim().replace(/\\s+/g," ")]));'+
      'return c.querySelector("h1")?.textContent.trim()==="Brouillon"&&c.querySelector("p strong")?.textContent.trim()==='+JSON.stringify('#'+order.id.slice(-8).toUpperCase())+
      '&&values["Statut"]==="Brouillon"&&values["Sous-total articles"]?.replace(/\\s/g,"")==='+JSON.stringify(amount(order.subtotalCents))+
      '&&values["Destinataire"]==='+JSON.stringify(order.recipientFirstName+' '+order.recipientLastName)+'&&values["Livraison"]==='+JSON.stringify(address)+
      '&&c.innerText.includes("PAIEMENT NON EFFECTUÉ")&&[...c.querySelectorAll("button")].some(b=>b.textContent.trim()==="Réserver mon stock"&&!b.disabled)&&![...c.querySelectorAll("button")].some(b=>b.textContent.includes("Payer avec Stripe"));})()';
  }
  async function waitDetail(order){await waitUntil('J00.6 exact draft detail',detailReady(order),120);}
  return {
    openCheckout:async(p,v)=>{
      const start=apiResponses.length;
      await journeyOpen('/commande','.pm-checkout-form','J00.6 real checkout');
      await waitUntil('J00.6 checkout summary',auth+'&&!!'+form+'&&document.querySelector(".pm-checkout-summary .pm-order-line strong")?.textContent.trim()==='+JSON.stringify(p.name)+'&&document.querySelector(".pm-checkout-summary .pm-order-line small")?.textContent.trim()==='+JSON.stringify(v.label+' · Qté 2')+'&&document.querySelector(".pm-checkout-summary .pm-summary-line--total strong")?.textContent.replace(/\\s/g,"")==="51,98€"',120);
      observed(start,'/api/cart',200);
    },
    invalid:async()=>{
      const start=apiResponses.length;
      await click('.pm-checkout-form button[type=submit]','Préparer ma commande');
      assert.equal(await evaluate('location.pathname==="/commande"&&'+form+'?.querySelector("[name=recipientFirstName]:invalid")!==null&&!'+form+'?.checkValidity()'),true,'Required fields did not reject empty checkout');
      assert.equal(apiResponses.slice(start).some(r=>r.path==='/api/orders'&&r.status===201),false);
    },
    submit:async values=>{
      const fill='(()=>{const f='+form+';if(!f)return false;for(const [name,value] of Object.entries('+JSON.stringify(values)+')){const el=f.elements.namedItem(name);if(!el)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,value);el.dispatchEvent(new Event("input",{bubbles:true}));}return f.checkValidity();})()';
      assert.equal(await evaluate(fill),true,'Missing valid delivery fields');
      const start=apiResponses.length;
      await click('.pm-checkout-form button[type=submit]','Préparer ma commande');
      await waitUntil('J00.6 navigated to draft confirmation','location.pathname==="/commande/confirmation"&&!!new URLSearchParams(location.search).get("id")&&document.querySelector(".pm-order-confirmation h1")?.textContent.trim()==="Brouillon"',120);
      observed(start,'/api/orders',201);
      const id=await evaluate('new URLSearchParams(location.search).get("id")');
      observed(start,'/api/orders/'+encodeURIComponent(id),200);
      return id;
    },
    confirmation:waitDetail,
    history:async(order,count)=>{
      const start=apiResponses.length;
      await journeyOpen('/mes-commandes','.pm-order-heading','J00.6 personal order history');
      const expected=order?'const target=cards.filter(c=>c.querySelector("a[href]")?.getAttribute("href")==='+JSON.stringify(route(order))+');if(target.length!==1)return false;const c=target[0];return c.querySelector(".pm-order-status")?.textContent.trim()==="Brouillon"&&c.querySelector(".pm-order-line strong")?.textContent.trim()==='+JSON.stringify(order.items[0].productName)+'&&c.querySelector(".pm-order-line small")?.textContent.trim()==='+JSON.stringify(order.items[0].variantLabel+' · Qté '+order.items[0].quantity)+'&&c.querySelector(".pm-order-card__footer strong")?.textContent.replace(/\\s/g,"")==='+JSON.stringify(amount(order.subtotalCents))+';':'return true;';
      await waitUntil('J00.6 exact personal order history',auth+'&&location.pathname==="/mes-commandes"&&(()=>{const cards=[...document.querySelectorAll(".pm-order-card")];if(cards.length!=='+count+')return false;'+(count===0?'if(document.querySelector(".pm-cart-empty h2")?.textContent.trim()!=="Aucune commande")return false;':'')+expected+'})()',120);
      observed(start,'/api/orders',200);
    },
    detailFromHistory:async order=>{
      const start=apiResponses.length;
      await click('.pm-order-card a[href="'+route(order)+'"]','Voir le détail');
      await waitDetail(order);
      observed(start,detailApi(order),200);
    },
    reload:async order=>{
      const before=await evaluate('performance.timeOrigin');
      assert.ok(Number.isFinite(before)&&before>0);
      const start=apiResponses.length;
      await command('Page.reload',{ignoreCache:true});
      await waitUntil('J00.6 new confirmation document','performance.timeOrigin>'+before+'&&performance.getEntriesByType("navigation")[0]?.type==="reload"',120);
      await waitDetail(order);
      observed(start,detailApi(order),200);
    },
    denied:async order=>{
      assert.equal(await evaluate('!document.querySelector('+JSON.stringify('.pm-order-card a[href="'+route(order)+'"]')+')'),true,'Private order in other history');
      const start=apiResponses.length;
      await journeyOpen(route(order),'.pm-confirmation-placeholder','J00.6 outsider direct order');
      await waitUntil('J00.6 order denied',auth+'&&document.querySelector(".pm-confirmation-placeholder h1")?.textContent.trim()==="Commande inaccessible"&&!document.querySelector(".pm-order-confirmation")',120);
      observed(start,detailApi(order),404);
    },
    screenshot:journeyScreenshot,
  };
}
