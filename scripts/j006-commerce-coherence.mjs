import assert from 'node:assert/strict';
import { assertShopTarget } from './j00-shop-catalog.mjs';

export async function verifyCommerceCoherence({projectName,gateway,catalog,product,requester,owner,internalToken,call,readReservations}){
  for(const origin of [gateway,catalog])assertShopTarget(projectName,origin);
  assert.match(product.slug,/^m8-product-[a-f0-9]{8}$/);
  assert.ok(requester.subject&&owner.subject&&requester.subject!==owner.subject);
  assert.ok(internalToken);
  assert.equal(product.variants.length,1);
  const variant=product.variants[0];
  assert.ok(product.id&&variant.id&&variant.active);
  assert.equal(variant.stock,5);
  assert.equal(variant.priceCents,3499);
  const publicPath='/api/products/'+encodeURIComponent(product.slug);
  const variantPath='/internal/products/'+encodeURIComponent(product.id)+'/variants/'+encodeURIComponent(variant.id);
  const reservationPath='/internal/product-stock-reservations';
  const auth=actor=>({authorization:'Bearer '+actor.value});
  const json=body=>({'content-type':'application/json',...body});
  async function expect(origin,path,options,status){
    const response=await call(origin,path,options);
    assert.equal(response.status,status,(options.method??'GET')+' '+path+' unexpected HTTP status');
    return response.body;
  }
  const get=(actor,path)=>expect(gateway,path,{headers:auth(actor)},200);
  async function stock(quantity){
    const current=await expect(gateway,publicPath,{},200);
    assert.deepEqual(current,{...product,availableStock:quantity,variants:[{...variant,stock:quantity}]});
  }
  async function internalSnapshot(quantity){
    const snapshot=await expect(catalog,variantPath,{headers:{'x-internal-service-token':internalToken}},200);
    assert.deepEqual(snapshot,{
      productId:product.id,slug:product.slug,name:product.name,currency:'EUR',status:'PUBLISHED',
      variantId:variant.id,variantLabel:variant.label,priceCents:3499,stock:quantity,active:true,primaryImageId:product.images[0].id,
    });
  }
  const selection={productId:product.id,variantId:variant.id,quantity:3};
  const firstCart=await get(requester,'/api/cart');
  assert.equal(firstCart.items.length,1);
  assert.equal(firstCart.items[0].variantId,variant.id);
  assert.equal(firstCart.items[0].quantity,3);
  assert.equal(firstCart.subtotalCents,10497);
  assert.deepEqual((await get(owner,'/api/cart')).items,[]);
  await expect(gateway,'/api/cart/items',{method:'POST',headers:json(auth(owner)),body:JSON.stringify(selection)},201);
  async function draft(actor,tag){
    const row=await expect(gateway,'/api/orders',{
      method:'POST',headers:json({...auth(actor),'idempotency-key':'j006-race-'+product.slug+'-'+tag}),
      body:JSON.stringify({recipientFirstName:'Recette',recipientLastName:tag,email:'j006-race@example.invalid',addressLine1:'12 rue de Recette',postalCode:'75001',city:'Paris',countryCode:'FR'}),
    },201);
    assert.ok(row.id);
    assert.equal(row.status,'DRAFT');
    assert.equal(row.reservationExpiresAt,null);
    assert.equal(row.paidAt,null);
    assert.equal(row.subtotalCents,10497);
    assert.equal(row.items.length,1);
    const item=row.items[0];
    assert.deepEqual({productId:item.productId,variantId:item.variantId,quantity:item.quantity,unitPriceCents:item.unitPriceCents,lineTotalCents:item.lineTotalCents},{...selection,unitPriceCents:3499,lineTotalCents:10497});
    return row;
  }
  const orders=await Promise.all([draft(requester,'Premier'),draft(owner,'Second')]);
  const actors=[requester,owner];
  assert.notEqual(orders[0].id,orders[1].id);
  const ids=orders.map(o=>o.id);
  const orderPath=o=>'/api/orders/'+encodeURIComponent(o.id);
  const body=JSON.stringify({orderId:ids[0],items:[selection]});
  const endpoints=[
    [variantPath,{}],
    [reservationPath,{method:'POST',body}],
    ...['extend','release','commit'].map(action=>[reservationPath+'/'+encodeURIComponent(ids[0])+'/'+action,{method:'POST'}]),
  ];
  for(const [path,options] of endpoints){
    // No internal token, a deliberately wrong token and a real end-user JWT.
    for(const headers of [{},{'x-internal-service-token':'j006-invalid-token'},auth(requester)]){
      await expect(catalog,path,{...options,headers:json(headers)},401);
    }
    await expect(gateway,'/api'+path,{...options,headers:json(auth(requester))},404);
  }
  await internalSnapshot(5);
  await expect(catalog,variantPath+'-missing',{headers:{'x-internal-service-token':internalToken}},404);
  assert.deepEqual(await readReservations(ids),[]);
  for(let i=0;i<2;i++){
    assert.deepEqual(await get(actors[i],orderPath(orders[i])),orders[i]);
    await expect(gateway,orderPath(orders[i])+'/reserve',{method:'POST',headers:auth(actors[1-i])},404);
  }
  await stock(5);
  const reserve=(actor,o)=>call(gateway,orderPath(o)+'/reserve',{method:'POST',headers:auth(actor)});
  const responses=await Promise.all(orders.map((o,i)=>reserve(actors[i],o)));
  assert.deepEqual(responses.map(r=>r.status).sort((a,b)=>a-b),[201,409],'Exactly one competing reservation must succeed');
  const winner=responses.findIndex(r=>r.status===201),loser=1-winner;
  const won=await get(actors[winner],orderPath(orders[winner]));
  assert.equal(won.status,'AWAITING_PAYMENT');
  assert.equal(won.id,orders[winner].id);
  assert.ok(Date.parse(won.reservationExpiresAt)>Date.now());
  assert.deepEqual(responses[winner].body,won);
  assert.deepEqual(won.items,orders[winner].items);
  assert.equal(won.subtotalCents,10497);
  assert.deepEqual(await get(actors[loser],orderPath(orders[loser])),orders[loser]);
  await stock(2);
  await internalSnapshot(2);
  const active=await readReservations(ids);
  assert.equal(active.length,1);
  const record=active[0];
  assert.ok(record.id);
  assert.equal(record.orderId,won.id);
  assert.equal(record.status,'ACTIVE');
  assert.equal(record.expiresAt,won.reservationExpiresAt);
  assert.deepEqual(record.items,[selection]);
  await expect(gateway,orderPath(orders[loser])+'/reserve',{method:'POST',headers:auth(actors[loser])},409);
  assert.deepEqual(await readReservations(ids),active);
  const cancel=(actor,o)=>call(gateway,orderPath(o)+'/cancel',{method:'POST',headers:auth(actor)});
  const cancelled=await Promise.all([cancel(actors[winner],won),cancel(actors[winner],won)]);
  assert.deepEqual(cancelled.map(r=>r.status),[201,201]);
  assert.ok(cancelled.every(r=>r.body.id===won.id&&r.body.status==='CANCELLED'));
  const terminal=await get(actors[winner],orderPath(won));
  assert.equal(terminal.status,'CANCELLED');
  assert.deepEqual(terminal.items,won.items);
  assert.equal(terminal.reservationExpiresAt,won.reservationExpiresAt);
  const released=[{...record,status:'RELEASED'}];
  assert.deepEqual(await readReservations(ids),released);
  await stock(5);
  await internalSnapshot(5);
  assert.deepEqual(await expect(gateway,orderPath(won)+'/cancel',{method:'POST',headers:auth(actors[winner])},201),terminal);
  await expect(gateway,orderPath(won)+'/reserve',{method:'POST',headers:auth(actors[winner])},409);
  await expect(gateway,orderPath(orders[loser])+'/cancel',{method:'POST',headers:auth(actors[loser])},201);
  assert.equal((await get(actors[loser],orderPath(orders[loser]))).status,'CANCELLED');
  assert.deepEqual(await readReservations(ids),released);
  await stock(5);
  await expect(gateway,'/api/cart/items/'+encodeURIComponent(variant.id),{method:'DELETE',headers:auth(owner)},200);
  assert.deepEqual((await get(owner,'/api/cart')).items,[]);
  assert.deepEqual(await get(requester,'/api/cart'),firstCart);
  console.log('[J00.6-F] Internal token and Gateway isolation, competing reservations 201/409, one persisted ACTIVE, concurrent cancel and exact RELEASED stock restitution: PASS');
}
