import assert from 'node:assert/strict';
import test from 'node:test';
import {delivery,runJ006OrderHistory,createOrderHistoryBrowserActions} from './j006-order-history.mjs';

function fixture(options={}){
  const fixture={slug:'j00-1234abcd-a',name:'Synthetic order product'};
  const v={id:'v1',label:'Standard',sku:'J00-1234ABCD-A-A',priceCents:2599,stock:3,active:true};
  const p={...fixture,id:'p1',variants:[v],availableStock:3};
  const member={sub:'member'},other={sub:'other'};
  const order={...delivery,id:'o1',status:'DRAFT',currency:'EUR',subtotalCents:5198,reservationExpiresAt:null,paidAt:null,items:[{id:'i1',orderId:'o1',productId:'p1',variantId:'v1',productSlug:p.slug,productName:p.name,variantLabel:v.label,unitPriceCents:2599,quantity:2,lineTotalCents:5198}]};
  const baseline={id:'older',status:'CANCELLED'};
  let created=false,q=0,changed=false;
  const calls=[];
  const persisted=()=>({...structuredClone(order),...(options.wrongStatus?{status:'AWAITING_PAYMENT'}:{}),...(options.wrongTotal?{subtotalCents:5199}:{}),...(options.wrongDelivery?{city:'Wrong'}:{}),...(changed&&options.mutable?{subtotalCents:2599}:{})});
  const input={projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',fixture,member,other,
    readProduct:async()=>({...structuredClone(p),availableStock:created&&options.reserved?1:3}),
    read:async(actor,path)=>{
      if(path==='/api/cart')return {items:actor===member&&q?[{variantId:v.id,quantity:q}]:[],subtotalCents:actor===member?q*2599:0};
      if(path==='/api/orders')return actor===other?(created&&options.leak?[persisted()]:[]):created?[persisted(),...(options.duplicate?[persisted()]:[]),baseline]:[baseline];
      assert.equal(actor,member);assert.equal(path,'/api/orders/o1');return persisted();
    },
    cart:{
      openProduct:async()=>calls.push(['product']),
      add:async n=>{calls.push(['add',n]);q=n;},
      openCart:async(p,v,n)=>assert.equal(q,n),
      change:async(p,v,n)=>{q=n;changed=true;},
      remove:async()=>{q=0;},
      switchUser:async who=>calls.push(['switch',who.sub]),
    },
    openCheckout:async()=>calls.push(['checkout']),
    invalid:async()=>{calls.push(['invalid']);if(options.invalidCreates)created=true;},
    submit:async values=>{assert.deepEqual(values,delivery);created=true;if(options.clearsCart)q=0;return options.replay?'older':'o1';},
    confirmation:async()=>calls.push(['confirmation']),
    history:async(o,count)=>calls.push(['history',o?.id,count]),
    detailFromHistory:async()=>calls.push(['detail']),
    reload:async()=>calls.push(['reload']),
    denied:async()=>{if(options.denialFailed)throw Error('leak');calls.push(['denied']);},
    screenshot:async label=>calls.push(['shot',label]),
  };
  return {input,calls,order,p,v};
}
test('real draft orchestration preserves old orders, frozen lines, stock and privacy',async()=>{
  const {input,calls}=fixture();
  assert.equal((await runJ006OrderHistory(input)).id,'o1');
  assert.deepEqual(calls.filter(c=>c[0]==='history'),[['history','o1',2],['history',undefined,0],['history','o1',2]]);
  assert.deepEqual(calls.filter(c=>c[0]==='switch').map(c=>c[1]),['other','member']);
  assert.ok(calls.some(c=>c[0]==='reload'));
});
test('rejects invalid writes, duplicates, wrong snapshots, cart clearing, reservation and leaks',async()=>{
  for(const options of [{invalidCreates:true},{replay:true},{wrongStatus:true},{wrongTotal:true},{wrongDelivery:true},{duplicate:true},{clearsCart:true},{reserved:true},{mutable:true},{leak:true},{denialFailed:true}]){
    await assert.rejects(runJ006OrderHistory(fixture(options).input));
  }
});
test('isolated local stack and synthetic fixture required before UI mutation',async()=>{
  for(const mutate of [i=>i.projectName='production',i=>i.base='https://example.invalid',i=>i.fixture.slug='real',i=>i.other=i.member]){
    const {input,calls}=fixture();mutate(input);
    await assert.rejects(runJ006OrderHistory(input));
    assert.deepEqual(calls,[]);
  }
});

function browserFixture(options={}){
  const {order,p,v,input}=fixture();
  const calls=[],apiResponses=[];
  const record=()=>{if(!options.noResponse)apiResponses.push(...[['/api/cart',200],['/api/orders',200],['/api/orders/o1',200],['/api/orders/o1',404],...(options.submit?[['/api/orders',201]]:[])].map(([path,status])=>({path,status})));};
  const actions=createOrderHistoryBrowserActions({base:input.base,apiResponses,
    evaluate:async expression=>{calls.push(['eval',expression]);if(expression==='performance.timeOrigin')return options.badOrigin?0:1000;if(expression==='new URLSearchParams(location.search).get("id")')return 'o1';record();return !options.disabled;},
    waitUntil:async(...args)=>calls.push(['wait',...args]),
    command:async(...args)=>{calls.push(['command',...args]);record();},
    journeyOpen:async(...args)=>{calls.push(['open',...args]);record();},
    journeyScreenshot:async name=>calls.push(['shot',name]),
  });
  return {actions,calls,order,p,v};
}
test('browser binding requires native form validation, exact order identity and fresh history/detail evidence',async()=>{
  const {actions,calls,order,p,v}=browserFixture();
  await actions.openCheckout(p,v);
  await actions.invalid();
  await actions.confirmation(order);
  await actions.history(order,2);
  await actions.history(null,0);
  await actions.detailFromHistory(order);
  await actions.reload(order);
  await actions.denied(order);
  await actions.screenshot('evidence');
  assert.equal(await browserFixture({submit:true}).actions.submit(delivery),'o1');
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('51,98')&&c[2].includes('Brouillon')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('Commande inaccessible')));
  assert.deepEqual(calls.filter(c=>c[0]==='command'),[['command','Page.reload',{ignoreCache:true}]]);
});
test('browser binding rejects missing responses, invalid controls or document identity',async()=>{
  const {actions,order,p,v}=browserFixture({noResponse:true});
  for(const op of [()=>actions.openCheckout(p,v),()=>actions.submit(delivery),()=>actions.history(order,2),()=>actions.detailFromHistory(order),()=>actions.reload(order),()=>actions.denied(order)])await assert.rejects(op(),/Missing browser HTTP/);
  const disabled=browserFixture({disabled:true}).actions;
  await assert.rejects(disabled.invalid());
  await assert.rejects(disabled.submit(delivery));
  await assert.rejects(disabled.denied(order));
  await assert.rejects(browserFixture({submit:true}).actions.invalid());
  await assert.rejects(browserFixture({badOrigin:true}).actions.reload(order));
});
