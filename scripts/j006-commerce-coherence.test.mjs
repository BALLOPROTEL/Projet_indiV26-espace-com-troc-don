import assert from 'node:assert/strict';
import test from 'node:test';
import {verifyCommerceCoherence} from './j006-commerce-coherence.mjs';

function fixture(options={}){
  const gateway='http://127.0.0.1:13000',catalog='http://127.0.0.1:13101';
  const requester={subject:'member',value:'member'},owner={subject:'owner',value:'owner'};
  const product={id:'p1',slug:'m8-product-1234abcd',name:'Synthetic',availableStock:5,variants:[{id:'v1',label:'Standard',active:true,stock:5,priceCents:3499}],images:[{id:'i1'}]};
  const selection={productId:'p1',variantId:'v1',quantity:3};
  const rows={},reservations=[],calls=[];
  let stock=5;
  const quantities={member:3,owner:0};
  const result=(status,body={})=>({status,body:structuredClone(body)});
  const cart=who=>({items:quantities[who]?[{variantId:'v1',quantity:quantities[who]}]:[],subtotalCents:quantities[who]*3499});
  async function call(origin,path,opts){
    calls.push({origin,path,method:opts.method??'GET'});
    const who=opts.headers?.authorization?.replace('Bearer ','');
    if(origin===catalog){
      if(opts.headers?.['x-internal-service-token']!=='fixture-token')return result(options.guardLeak?200:401);
      if(path.endsWith('-missing'))return result(404);
      return result(200,{productId:'p1',slug:product.slug,name:product.name,currency:'EUR',status:'PUBLISHED',variantId:'v1',variantLabel:'Standard',priceCents:3499,stock:options.wrongSnapshot?99:stock,active:true,primaryImageId:'i1'});
    }
    assert.equal(origin,gateway);
    if(path.startsWith('/api/internal/'))return result(options.gatewayLeak?200:404);
    if(path.startsWith('/api/products/'))return result(200,{...product,availableStock:stock,variants:[{...product.variants[0],stock}]});
    if(path==='/api/cart')return result(200,cart(who));
    if(path==='/api/cart/items'){quantities[who]=3;return result(201,cart(who));}
    if(path==='/api/cart/items/v1'){quantities[who]=0;return result(200,cart(who));}
    if(path==='/api/orders'){
      const id=who==='member'?'o1':'o2';
      rows[id]={id,status:'DRAFT',reservationExpiresAt:null,paidAt:null,subtotalCents:10497,items:[{...selection,unitPriceCents:3499,lineTotalCents:10497}]};
      return result(201,rows[id]);
    }
    const [, , ,id,action]=path.split('/');
    const row=rows[id];
    if(!row||who!==(id==='o1'?'member':'owner'))return result(options.outsiderLeak?200:404);
    if(!action)return result(200,row);
    if(action==='reserve'){
      if(row.status!=='DRAFT'||(stock<3&&!options.doubleWin))return result(409);
      row.status='AWAITING_PAYMENT';
      row.reservationExpiresAt=new Date(Date.now()+60000).toISOString();
      stock-=3;
      reservations.push({id:'r-'+id,orderId:id,status:'ACTIVE',expiresAt:row.reservationExpiresAt,items:[selection]});
      return result(201,row);
    }
    assert.equal(action,'cancel');
    if(row.status==='AWAITING_PAYMENT'){
      row.status='CANCELLED';stock+=options.noRestore?0:3;
      reservations.find(r=>r.orderId===id).status='RELEASED';
    }else if(row.status==='DRAFT')row.status='CANCELLED';
    else if(options.doubleRestore)stock+=3;
    return result(201,row);
  }
  const input={projectName:'projet-indiv26-m6-ci',gateway,catalog,product,requester,owner,internalToken:'fixture-token',call,
    readReservations:async()=>structuredClone(options.fakeRecord&&reservations.length?[...reservations,reservations[0]]:reservations)};
  return {input,calls,rows,reservations,stock:()=>stock,quantities};
}
test('real contract orchestration requires one winner and exact persisted release',async()=>{
  const {input,calls,rows,reservations,stock,quantities}=fixture();
  await verifyCommerceCoherence(input);
  assert.equal(stock(),5);
  assert.deepEqual(Object.values(rows).map(r=>r.status),['CANCELLED','CANCELLED']);
  assert.equal(reservations.length,1);
  assert.equal(reservations[0].status,'RELEASED');
  assert.deepEqual(quantities,{member:3,owner:0});
  assert.equal(calls.filter(c=>c.origin===input.catalog).length,19);
  assert.equal(calls.filter(c=>c.path.startsWith('/api/internal/')).length,5);
});
test('rejects unauthorized routing, wrong snapshot, competing winners, duplicate records and bad restitution',async()=>{
  for(const options of [{guardLeak:true},{gatewayLeak:true},{wrongSnapshot:true},{outsiderLeak:true},{doubleWin:true},{fakeRecord:true},{noRestore:true},{doubleRestore:true}]){
    await assert.rejects(verifyCommerceCoherence(fixture(options).input));
  }
});
test('requires isolated local origins, synthetic product, distinct identities and expected stock',async()=>{
  for(const mutate of [i=>i.projectName='production',i=>i.catalog='https://example.invalid',i=>i.product.slug='real',i=>i.owner=i.requester,i=>i.product.variants[0].stock=4,i=>i.internalToken='']){
    const {input,calls}=fixture();mutate(input);
    await assert.rejects(verifyCommerceCoherence(input));
    assert.deepEqual(calls,[]);
  }
});
