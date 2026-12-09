import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { assertShopTarget } from './j00-shop-catalog.mjs';
import { accountMenuReady } from './m9-session-state.mjs';
import { delivery } from './j006-order-history.mjs';

export async function runJ006StockReservation({projectName,base,fixture,member,other,draft,read,readProduct,requestAction,cart,checkout,reserve,cancel,reload,history,openDetail,screenshot,now=Date.now,delay=sleep}){
  assertShopTarget(projectName,base);
  assert.match(fixture.slug,/^j00-[a-f0-9]{8}-a$/);
  assert.ok(member.sub&&other.sub&&member.sub!==other.sub);
  const product=await readProduct(fixture.slug);
  const variant=product.variants.find(v=>v.label==='Standard');
  assert.ok(variant?.id&&variant.active);
  assert.equal(variant.stock,3);
  assert.equal(product.availableStock,3);
  assert.equal(variant.priceCents,2599);
  const path=o=>'/api/orders/'+encodeURIComponent(o.id);
  const load=o=>read(member,path(o));
  const baselineOther=await read(other,'/api/orders');
  function immutable(o){
    const {status,reservationExpiresAt,updatedAt,...rest}=o;
    return rest;
  }
  async function stock(q){
    const current=await readProduct(fixture.slug);
    assert.deepEqual(current,{...product,availableStock:q,variants:product.variants.map(v=>v.id===variant.id?{...v,stock:q}:v)});
  }
  function checkDraft(o){
    assert.ok(o.id);
    assert.equal(o.status,'DRAFT');
    assert.equal(o.paidAt,null);
    assert.equal(o.reservationExpiresAt,null);
    assert.equal(o.subtotalCents,5198);
    assert.equal(o.items.length,1);
    assert.equal(o.items[0].productId,product.id);
    assert.equal(o.items[0].variantId,variant.id);
    assert.equal(o.items[0].quantity,2);
    assert.equal(o.items[0].unitPriceCents,2599);
    assert.equal(o.items[0].lineTotalCents,5198);
  }
  async function start(o){
    checkDraft(o);
    assert.deepEqual(await load(o),o);
    await stock(3);
    await requestAction(other,path(o)+'/reserve',404);
    await requestAction(other,path(o)+'/cancel',404);
    assert.deepEqual(await load(o),o);
    await stock(3);
    const started=now();
    await reserve(o);
    const active=await load(o);
    const deadline=Date.parse(active.reservationExpiresAt);
    assert.equal(active.status,'AWAITING_PAYMENT');
    assert.ok(Number.isFinite(deadline)&&deadline>=started+55000&&deadline<=now()+65000,'Expected real isolated CI TTL of 60 seconds');
    assert.deepEqual(immutable(active),immutable(o));
    await stock(1);
    return active;
  }
  async function terminal(active,status){
    const result=await load(active);
    assert.equal(result.status,status);
    assert.equal(result.reservationExpiresAt,active.reservationExpiresAt);
    assert.deepEqual(immutable(result),immutable(active));
    await stock(3);
    await reload(result,status);
    assert.deepEqual(await load(result),result);
    await history(result,status);
    await openDetail(result,status);
    await requestAction(member,path(result)+'/cancel',201);
    await requestAction(member,path(result)+'/reserve',409);
    assert.deepEqual(await load(result),result);
    await stock(3);
    assert.deepEqual(await read(other,'/api/orders'),baselineOther);
    return result;
  }

  checkDraft(draft);
  const active=await start(draft);
  await screenshot('j006-order-stock-reserved');
  await reload(active,'AWAITING_PAYMENT');
  const replay=await requestAction(member,path(active)+'/reserve',201);
  assert.deepEqual(replay,active,'Reservation replay must preserve expiry and order');
  await stock(1);
  await cancel(active);
  await terminal(active,'CANCELLED');
  await screenshot('j006-order-stock-restored-cancel');

  // A second real browser-created draft is needed; terminal orders cannot be reused.
  assert.equal((await read(member,'/api/cart')).items.length,0);
  await cart.openProduct(product,variant);
  await cart.add(2);
  await cart.openCart(product,variant,2);
  await checkout.openCheckout(product,variant);
  const newId=await checkout.submit({...delivery,recipientLastName:'Expiration'});
  assert.ok(newId&&newId!==draft.id);
  const next=await read(member,'/api/orders/'+encodeURIComponent(newId));
  checkDraft(next);
  await cart.openCart(product,variant,2);
  await cart.remove(product,variant);
  await openDetail(next,'DRAFT');
  const expiring=await start(next);
  const deadline=Date.parse(expiring.reservationExpiresAt);
  // No DB time manipulation. Wait for the actual server-issued deadline,
  // with a bounded delay, then trigger normal reconciliation by browser reload.
  const remaining=deadline-now()+1000;
  assert.ok(remaining>0&&remaining<=66000,'Unexpected expiry wait');
  await delay(remaining);
  assert.ok(now()>=deadline,'Clock did not reach actual reservation deadline');
  await reload(expiring,'EXPIRED');
  await terminal(expiring,'EXPIRED');
  await screenshot('j006-order-stock-restored-expiry');
  assert.equal((await read(member,'/api/cart')).items.length,0);
  console.log('[J00.6 Chrome] Real reservation, idempotent replay, cancel and natural 60s expiry, outsider 404 and exact stock restitution: PASS');
}

const labels={DRAFT:'Brouillon',AWAITING_PAYMENT:'Stock réservé · en attente de paiement',CANCELLED:'Annulée',EXPIRED:'Réservation expirée'};
const historyLabels={...labels,AWAITING_PAYMENT:'Stock réservé',EXPIRED:'Expirée'};

export function createStockReservationBrowserActions({base,evaluate,waitUntil,command,journeyOpen,journeyScreenshot,apiResponses}){
  const auth=accountMenuReady(new URL(base).origin);
  const route=o=>'/commande/confirmation?id='+encodeURIComponent(o.id);
  const api=o=>'/api/orders/'+encodeURIComponent(o.id);
  const observed=(start,path,status)=>assert.ok(apiResponses.slice(start).some(r=>r.path===path&&r.status===status),'Missing browser HTTP '+status+' '+path);
  function ready(o,status){
    const actions=status==='DRAFT'?['Réserver mon stock','Annuler la commande']:status==='AWAITING_PAYMENT'?['Payer avec Stripe (test)','Annuler la commande']:[];
    return auth+'&&location.pathname==="/commande/confirmation"&&new URLSearchParams(location.search).get("id")==='+JSON.stringify(o.id)+'&&(()=>{const c=document.querySelector(".pm-order-confirmation");if(!c||c.querySelector("[role=alert]"))return false;const rows=[...c.querySelectorAll(".pm-order-confirmation__details > div")];const values=Object.fromEntries(rows.map(r=>[r.querySelector("span")?.textContent.trim(),r.querySelector("strong")?.textContent.trim()]));const buttons=[...c.querySelectorAll(".pm-confirmation-placeholder__actions button")];'+
      'return c.querySelector("h1")?.textContent.trim()==='+JSON.stringify(labels[status])+'&&c.querySelector("p strong")?.textContent.trim()==='+JSON.stringify('#'+o.id.slice(-8).toUpperCase())+'&&values["Statut"]==='+JSON.stringify(labels[status])+
      '&&values["Sous-total articles"]?.replace(/\\s/g,"")==="51,98€"&&JSON.stringify(buttons.map(b=>b.textContent.trim()))==='+JSON.stringify(JSON.stringify(actions))+'&&buttons.every(b=>!b.disabled)'+
      (status==='AWAITING_PAYMENT'?'&&!!values["Stock réservé jusqu’au"]':'&&!values["Stock réservé jusqu’au"]')+';})()';
  }
  const waitDetail=(o,status)=>waitUntil('J00.6 order '+status,ready(o,status),120);
  async function click(label){
    assert.equal(await evaluate('(()=>{const b=[...document.querySelectorAll(".pm-order-confirmation .pm-confirmation-placeholder__actions button")].find(b=>b.textContent.trim()==='+JSON.stringify(label)+');if(!b||b.disabled)return false;b.click();return true;})()'),true,'Missing enabled '+label);
  }
  return {
    reserve:async o=>{
      await waitDetail(o,'DRAFT');
      const start=apiResponses.length;
      await click('Réserver mon stock');
      await waitDetail(o,'AWAITING_PAYMENT');
      observed(start,api(o)+'/reserve',201);
    },
    cancel:async o=>{
      await waitDetail(o,'AWAITING_PAYMENT');
      const start=apiResponses.length;
      await click('Annuler la commande');
      await waitDetail(o,'CANCELLED');
      observed(start,api(o)+'/cancel',201);
    },
    reload:async(o,status)=>{
      const before=await evaluate('performance.timeOrigin');
      assert.ok(Number.isFinite(before)&&before>0);
      const start=apiResponses.length;
      await command('Page.reload',{ignoreCache:true});
      await waitUntil('J00.6 new stock confirmation document','performance.timeOrigin>'+before+'&&performance.getEntriesByType("navigation")[0]?.type==="reload"',120);
      await waitDetail(o,status);
      observed(start,api(o),200);
    },
    history:async(o,status)=>{
      const start=apiResponses.length;
      await journeyOpen('/mes-commandes','.pm-order-heading','J00.6 stock history');
      await waitUntil('J00.6 exact history '+status,auth+'&&location.pathname==="/mes-commandes"&&(()=>{const cards=[...document.querySelectorAll(".pm-order-card")].filter(c=>c.querySelector("a[href]")?.getAttribute("href")==='+JSON.stringify(route(o))+');return cards.length===1&&cards[0].querySelector(".pm-order-status")?.textContent.trim()==='+JSON.stringify(historyLabels[status])+';})()',120);
      observed(start,'/api/orders',200);
    },
    openDetail:async(o,status)=>{
      const start=apiResponses.length;
      await journeyOpen(route(o),'.pm-order-confirmation','J00.6 stock order detail');
      await waitDetail(o,status);
      observed(start,api(o),200);
    },
    screenshot:journeyScreenshot,
  };
}
