import assert from 'node:assert/strict';
import test from 'node:test';
import {runJ006Cart,createCartBrowserActions} from './j006-cart-browser.mjs';

function fixture(options={}){
  const fixture={slug:'j00-1234abcd-a',name:'Synthetic cart product'};
  const variant={id:'v1',sku:'J00-1234ABCD-A-A',label:'Standard',priceCents:2599,stock:3,active:true};
  const product={...fixture,id:'p1',availableStock:3,variants:[variant]};
  const member={sub:'member',username:'demo-user'},other={sub:'other',username:'demo-requester'};
  let actor=member;
  const quantities={member:options.dirty?1:0,other:0};
  const calls=[];
  const input={projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',fixture,member,other,
    readProduct:async()=>({...structuredClone(product),availableStock:options.reserved&&quantities.member?1:3}),
    read:async(who,path)=>{
      assert.equal(path,'/api/cart');
      const q=who===other&&options.leak?quantities.member:quantities[who.sub];
      const item={productId:product.id,variantId:variant.id,productSlug:product.slug,productName:product.name,variantLabel:variant.label,quantity:q,unitPriceCents:2599,lineTotalCents:q*2599,stock:3,available:true,unavailableReason:null};
      return {currency:'EUR',hasUnavailableItems:false,subtotalCents:q*2599+(q&&options.wrongTotal?1:0),items:q?(options.duplicate?[item,item]:[item]):[]};
    },
    switchUser:async who=>{actor=who;calls.push(['switch',who.sub]);},
    openProduct:async()=>calls.push(['product']),
    add:async q=>{calls.push(['add',q]);if(!options.failedAdd)quantities[actor.sub]=q;},
    openCart:async(p,v,q)=>{calls.push(['cart',q]);assert.equal(quantities[actor.sub],q);},
    change:async(p,v,q)=>{calls.push(['change',q]);if(!options.failedChange)quantities[actor.sub]=q;},
    reload:async(p,v,q)=>{calls.push(['reload',q]);if(options.lost)quantities[actor.sub]=0;assert.equal(quantities[actor.sub],q);},
    remove:async()=>{calls.push(['remove']);if(!options.failedRemove)quantities[actor.sub]=0;},
    clearCancel:async()=>{calls.push(['cancel']);if(options.badCancel)quantities[actor.sub]=0;},
    clear:async()=>{calls.push(['clear']);if(!options.failedClear)quantities[actor.sub]=0;},
    screenshot:async label=>calls.push(['shot',label]),
  };
  return {input,calls,quantities,product,variant};
}

test('two users add, adjust, reload and clean their own cart without changing stock',async()=>{
  const {input,calls,quantities}=fixture();
  await runJ006Cart(input);
  assert.deepEqual(calls.filter(c=>c[0]==='switch').map(c=>c[1]),['member','other','member']);
  assert.deepEqual(calls.filter(c=>c[0]==='add'),[['add',2],['add',1]]);
  assert.deepEqual(quantities,{member:0,other:0});
  assert.ok(calls.some(c=>c[0]==='cancel'));
});

test('rejects dirty fixtures, duplicate items, leaked carts, invalid totals and unexpected stock changes',async()=>{
  for(const options of [{dirty:true},{duplicate:true},{leak:true},{wrongTotal:true},{reserved:true},{failedAdd:true},{failedChange:true},{lost:true},{badCancel:true},{failedClear:true},{failedRemove:true}]){
    await assert.rejects(runJ006Cart(fixture(options).input));
  }
});

test('isolated local scope and two distinct accounts required',async()=>{
  for(const mutate of [i=>i.projectName='production',i=>i.base='https://example.invalid',i=>i.fixture.slug='real',i=>i.other=i.member]){
    const {input,calls}=fixture();mutate(input);
    await assert.rejects(runJ006Cart(input));
    assert.deepEqual(calls,[]);
  }
});

function browserFixture(options={}){
  const {product,variant,input}=fixture();
  const calls=[],apiResponses=[];
  const record=()=>{if(!options.noResponse)apiResponses.push(...[
    ['/api/products/'+product.slug,200],['/api/cart/items',201],['/api/cart/items/v1',200],['/api/cart',200],
  ].map(([path,status])=>({path,status})));};
  const actions=createCartBrowserActions({base:input.base,fixture:input.fixture,apiResponses,
    evaluate:async expression=>{calls.push(['eval',expression]);if(expression==='performance.timeOrigin')return options.badOrigin?0:1000;record();return !options.disabled;},
    waitUntil:async(...args)=>calls.push(['wait',...args]),
    command:async(...args)=>{calls.push(['command',...args]);record();},
    journeyOpen:async(...args)=>{calls.push(['open',...args]);record();},
    journeySwitchUser:async name=>calls.push(['switch',name]),
    journeyScreenshot:async name=>calls.push(['shot',name]),
  });
  return {actions,calls,p:product,v:variant};
}

test('real browser bindings require exact product, quantity, totals, fresh response and new document',async()=>{
  const {actions,calls,p,v}=browserFixture();
  await actions.switchUser({username:'demo-user'});
  await actions.openProduct(p,v);
  await actions.add(2);
  await actions.openCart(p,v,2);
  await actions.change(p,v,3);
  await actions.reload(p,v,3);
  await actions.clearCancel(p,v,3);
  await actions.clear();
  await actions.openCart(p,v,0);
  await actions.remove(p,v);
  await actions.screenshot('evidence');
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('77,97')&&c[2].includes(p.slug)));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('Votre panier est vide')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('performance.timeOrigin>1000')));
  assert.deepEqual(calls.filter(c=>c[0]==='command'),[['command','Page.reload',{ignoreCache:true}]]);
});

test('browser binding rejects missing responses, disabled controls and invalid document identity',async()=>{
  const {actions,p,v}=browserFixture({noResponse:true});
  for(const op of [()=>actions.openProduct(p,v),()=>actions.add(2),()=>actions.openCart(p,v,2),()=>actions.change(p,v,3),()=>actions.reload(p,v,3),()=>actions.remove(p,v),()=>actions.clear()]){
    await assert.rejects(op(),/Missing browser HTTP/);
  }
  const disabled=browserFixture({disabled:true}).actions;
  await assert.rejects(disabled.add(2));
  await assert.rejects(disabled.remove(p,v));
  await assert.rejects(disabled.clearCancel(p,v,3));
  await assert.rejects(browserFixture({badOrigin:true}).actions.reload(p,v,0));
});
