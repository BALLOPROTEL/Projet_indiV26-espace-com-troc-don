import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertShopTarget, prepareShopSeed, seedShopProduct, runJ00ShopCatalog } from './j00-shop-catalog.mjs';

test('shop fixtures are restricted to local disposable CI', () => {
  assert.doesNotThrow(() => assertShopTarget('projet-indiv26-m6-ci', 'http://127.0.0.1:13000'));
  for (const origin of ['https://localhost:13000','http://example.invalid','http://localhost:13000/path','http://u@localhost:13000','http://localhost:13000/?x=1']) {
    assert.throws(() => assertShopTarget('projet-indiv26-m6-ci', origin));
  }
  assert.throws(() => assertShopTarget('production','http://localhost:13000'));
});

test('synthetic product creation requires draft, upload and published status', async () => {
  const calls = [];
  const product = await seedShopProduct({
    suffix:'abc-a', category:'Test', stock:3, png: new Uint8Array([1,2,3]),
    request: async (path,status,options) => {
      calls.push({path,status,options});
      return calls.length === 1 ? {id:'fixture',status:'DRAFT'} :
        calls.length === 3 ? {status:'PUBLISHED'} : [];
    },
  });
  assert.deepEqual(calls.map(x=>[x.path,x.status,x.options.method]), [
    ['/api/admin/products',201,'POST'], ['/api/admin/products/fixture/images',200,'PUT'],
    ['/api/admin/products/fixture/publish',200,'POST'],
  ]);
  const payload = JSON.parse(calls[0].options.body);
  assert.equal(payload.slug, 'j00-abc-a');
  assert.match(payload.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.deepEqual(payload.variants.map(v => v.sku), ['J00-ABC-A-A', 'J00-ABC-A-B']);
  for (const variant of payload.variants) assert.match(variant.sku, /^[A-Z0-9][A-Z0-9._-]*$/);
  assert.equal(payload.variants[1].stock, 0);
  assert.ok(calls[1].options.body.get('images'));
  assert.equal(product.slug,'j00-abc-a');
  await assert.rejects(seedShopProduct({suffix:'abc',category:'Test',stock:3,png:new Uint8Array(),request:async()=>({status:'ARCHIVED'})}), /DRAFT/);
});

function harness({failClick=false,stock=3}={}) {
  const calls=[];
  return {calls,deps:{
    projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',gateway:'http://127.0.0.1:13000',
    seed:async x=>{calls.push(['seed',x]);return {...x,slug:'j00-'+x.suffix,name:'Recette J00 '+x.suffix};},
    command:async (...x)=>calls.push(['command',...x]),
    journeyOpen:async (...x)=>calls.push(['open',...x]),
    evaluate:async expression=>{
      calls.push(['evaluate',expression]);
      if(expression.includes('quantities:'))return {labels:[{text:'Standard 3 en stock',checked:true,disabled:false},{text:'Épuisée Indisponible',checked:false,disabled:true}],quantities:Array.from({length:stock},(_,i)=>i+1),action:'Se connecter pour ajouter'};
      return !failClick;
    },
    waitUntil:async (...x)=>calls.push(['wait',...x]),
    journeyScreenshot:async name=>calls.push(['screenshot',name]),
  }};
}

test('orchestration requires two real fixtures and all shop evidence',async()=>{
  const {calls,deps}=harness();
  await runJ00ShopCatalog(deps);
  assert.equal(calls.filter(x=>x[0]==='seed').length,2);
  assert.deepEqual(calls.filter(x=>x[0]==='screenshot').map(x=>x[1]),['j00-shop-category','j00-shop-search','j00-shop-no-results','j00-shop-product-detail']);
  assert.ok(calls.some(x=>x[0]==='wait'&&x[1]==='J00 product image actually loaded'&&x[2].includes('naturalWidth>0')));
});

test('wrong environment fails before fixture writes; missing controls and stock mismatch fail closed',async()=>{
  const a=harness();
  await assert.rejects(runJ00ShopCatalog({...a.deps,projectName:'production'}));
  assert.deepEqual(a.calls,[]);
  await assert.rejects(runJ00ShopCatalog(harness({failClick:true}).deps));
  await assert.rejects(runJ00ShopCatalog(harness({stock:4}).deps));
});

test('fixture adapter checks local origins and admin rights before using authenticated API', async () => {
  const calls = [];
  const deps = {
    projectName:'projet-indiv26-m6-ci', base:'http://localhost:13001',
    gateway:'http://127.0.0.1:13000', issuer:'http://localhost:18081',
    png:new Uint8Array([1,2,3]),
    browserToken:async name=>{assert.equal(name,'demo-admin');return {roles:['ADMIN'],value:'test-only'};},
    fetchImpl:async (url,options)=>{
      calls.push({url,options});
      return {status:calls.length===1?201:200,json:async()=>calls.length===1?{id:'p',status:'DRAFT'}:calls.length===3?{status:'PUBLISHED'}:[]};
    },
  };
  const seed = await prepareShopSeed(deps);
  await seed({suffix:'abc',category:'Test',stock:3});
  assert.equal(calls.length,3);
  assert.ok(calls.every(c=>c.options.headers.authorization==='Bearer test-only'&&c.options.redirect==='error'));
  await assert.rejects(prepareShopSeed({...deps,issuer:'https://example.invalid'}));
  await assert.rejects(prepareShopSeed({...deps,browserToken:async()=>({roles:['USER']})}), /demo ADMIN/);
  const broken = await prepareShopSeed({...deps,fetchImpl:async()=>({status:403})});
  await assert.rejects(broken({suffix:'abc',category:'Test',stock:3}), /fixture API/);
});
