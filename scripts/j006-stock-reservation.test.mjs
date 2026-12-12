import assert from 'node:assert/strict';
import test from 'node:test';
import {runJ006StockReservation,createStockReservationBrowserActions} from './j006-stock-reservation.mjs';

function fixture(options={}){
  const fixture={slug:'j00-1234abcd-a',name:'Synthetic'};
  const variant={id:'v1',label:'Standard',active:true,stock:3,priceCents:2599};
  const product={...fixture,id:'p1',availableStock:3,variants:[variant]};
  const member={sub:'member'},other={sub:'other'};
  const draft={id:'o1',status:'DRAFT',subtotalCents:5198,paidAt:null,reservationExpiresAt:null,items:[{productId:'p1',variantId:'v1',quantity:2,unitPriceCents:2599,lineTotalCents:5198}]};
  const rows={o1:structuredClone(draft)};
  let time=Date.parse('2026-01-01T10:00:00Z'),stock=3,q=0;
  const calls=[];
  function transition(o,status){
    const row=rows[o.id];
    row.status=status;
    if(status==='AWAITING_PAYMENT'){
      row.reservationExpiresAt=new Date(time+(options.wrongTtl?900000:60000)).toISOString();
      stock-=2;
    }else if(!options.noRestore)stock+=2;
  }
  const input={projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',fixture,member,other,draft,
    readProduct:async()=>({...structuredClone(product),availableStock:stock,variants:[{...variant,stock}]}),
    read:async(actor,path)=>{
      if(path==='/api/cart')return {items:q?[{quantity:q}]:[]};
      if(path==='/api/orders')return actor===other&&options.leak?[rows.o1]:[];
      return structuredClone(rows[path.split('/').at(-1)]);
    },
    requestAction:async(actor,path,status)=>{
      calls.push(['request',actor.sub,path,status]);
      const [, , ,id,action]=path.split('/');
      if(actor===other){assert.equal(status,404);if(options.outsiderMutation)transition(rows[id],'AWAITING_PAYMENT');return null;}
      const row=rows[id];
      if(status===409){assert.equal(action,'reserve');if(options.reopen)transition(row,'AWAITING_PAYMENT');return null;}
      if(options.doubleRestore&&action==='cancel')stock+=2;
      if(options.doubleReserve&&action==='reserve')stock-=2;
      return structuredClone(row);
    },
    cart:{openProduct:async()=>{},add:async n=>{q=n;},openCart:async(p,v,n)=>assert.equal(q,n),remove:async()=>{q=0;}},
    checkout:{openCheckout:async()=>{},submit:async values=>{assert.equal(values.recipientLastName,'Expiration');rows.o2={...structuredClone(draft),id:'o2'};return 'o2';}},
    reserve:async o=>{calls.push(['reserve',o.id]);transition(o,'AWAITING_PAYMENT');},
    cancel:async o=>{calls.push(['cancel',o.id]);transition(o,'CANCELLED');},
    reload:async(o,status)=>{calls.push(['reload',o.id,status]);if(status==='EXPIRED'&&rows[o.id].status==='AWAITING_PAYMENT'&&!options.noExpiry)transition(o,'EXPIRED');},
    history:async(o,status)=>calls.push(['history',o.id,status]),
    openDetail:async(o,status)=>calls.push(['detail',o.id,status]),
    screenshot:async label=>calls.push(['shot',label]),
    now:()=>time,delay:async ms=>{calls.push(['delay',ms]);if(!options.noClock)time+=ms;},
  };
  return {input,calls,rows,stock:()=>stock};
}
test('real cancellation and natural expiry restore exactly two units once and preserve snapshots',async()=>{
  const {input,calls,rows,stock}=fixture();
  await runJ006StockReservation(input);
  assert.equal(rows.o1.status,'CANCELLED');
  assert.equal(rows.o2.status,'EXPIRED');
  assert.equal(stock(),3);
  assert.deepEqual(calls.filter(c=>c[0]==='reserve'),[['reserve','o1'],['reserve','o2']]);
  assert.ok(calls.some(c=>c[0]==='delay'&&c[1]===61000));
  assert.equal(calls.filter(c=>c[0]==='request'&&c[3]===404).length,4);
});
test('rejects incorrect TTL, double debit/restitution, outsider mutations, terminal reopen and missing expiry',async()=>{
  for(const options of [{wrongTtl:true},{doubleReserve:true},{doubleRestore:true},{noRestore:true},{outsiderMutation:true},{reopen:true},{noExpiry:true},{noClock:true}]){
    await assert.rejects(runJ006StockReservation(fixture(options).input));
  }
});
test('requires isolated CI and exact synthetic fixture before mutations',async()=>{
  for(const mutate of [i=>i.projectName='production',i=>i.base='https://example.invalid',i=>i.fixture.slug='real',i=>i.other=i.member]){
    const {input,calls}=fixture();mutate(input);await assert.rejects(runJ006StockReservation(input));assert.deepEqual(calls,[]);
  }
});
function browserFixture(options={}){
  const calls=[],apiResponses=[];
  const record=()=>{if(!options.noResponse)apiResponses.push(...[['/api/orders/o1/reserve',201],['/api/orders/o1/cancel',201],['/api/orders/o1',200],['/api/orders',200]].map(([path,status])=>({path,status})));};
  const actions=createStockReservationBrowserActions({base:'http://localhost:13001',apiResponses,
    evaluate:async expression=>{calls.push(['eval',expression]);if(expression==='performance.timeOrigin')return options.badOrigin?0:1000;record();return !options.disabled;},
    waitUntil:async(...args)=>calls.push(['wait',...args]),
    command:async(...args)=>{calls.push(['command',...args]);record();},
    journeyOpen:async(...args)=>{calls.push(['open',...args]);record();},
    journeyScreenshot:async name=>calls.push(['shot',name]),
  });
  return {actions,calls,o:{id:'o1'}};
}
test('browser binding verifies exact statuses, enabled controls, terminal history and fresh reload',async()=>{
  const {actions,calls,o}=browserFixture();
  await actions.reserve(o);await actions.cancel(o);
  await actions.reload(o,'AWAITING_PAYMENT');
  await actions.history(o,'CANCELLED');
  await actions.openDetail(o,'EXPIRED');
  await actions.screenshot('evidence');
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('Réservation expirée')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('performance.timeOrigin>1000')));
  assert.deepEqual(calls.filter(c=>c[0]==='command'),[['command','Page.reload',{ignoreCache:true}]]);
});
test('browser binding rejects missing responses, disabled controls and stale document identity',async()=>{
  const {actions,o}=browserFixture({noResponse:true});
  for(const op of [()=>actions.reserve(o),()=>actions.cancel(o),()=>actions.reload(o,'EXPIRED'),()=>actions.history(o,'EXPIRED'),()=>actions.openDetail(o,'DRAFT')])await assert.rejects(op(),/Missing browser HTTP/);
  const disabled=browserFixture({disabled:true}).actions;
  await assert.rejects(disabled.reserve(o));await assert.rejects(disabled.cancel(o));
  await assert.rejects(browserFixture({badOrigin:true}).actions.reload(o,'EXPIRED'));
});
