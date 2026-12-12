import assert from 'node:assert/strict';
import test from 'node:test';
import {runJ006AdminDraft,createAdminDraftBrowserActions} from './j006-admin-draft.mjs';

function fixture(options={}){
  const admin={sub:'admin',username:'demo-admin',roles:['ADMIN']};
  const member={sub:'member',username:'demo-user',roles:['USER']};
  const moderator={sub:'moderator',username:'demo-moderator',roles:['MODERATOR']};
  const fixture={slug:'j006-1234abcd',name:'Synthetic J006 product',category:'J006',description:'Synthetic product for disposable CI',sku:'J006-1234ABCD'};
  const product={...fixture,id:'p1',currency:'EUR',status:'DRAFT',images:[],variants:[{id:'v1',sku:fixture.sku,label:'Standard',priceCents:2599,stock:3,active:true}]};
  const calls=[];
  let created=Boolean(options.alreadyPresent),changed=false;
  const input={projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',admin,member,moderator,fixture,
    read:async(actor,path)=>{
      if(path==='/api/products')return created&&options.publicLeak?[structuredClone(product)]:[];
      assert.equal(actor,admin);assert.equal(path,'/api/admin/products');
      if(!created)return [];
      const row=structuredClone(product);
      if(options.wrongStatus)row.status='PUBLISHED';
      if(options.wrongVariant)row.variants[0].stock=4;
      if(options.wrongMetadata)row.name='Wrong';
      if(changed)row.description='Changed';
      return options.duplicate?[row,row]:[row];
    },
    switchUser:async actor=>calls.push(['switch',actor.username]),
    deny:async()=>{calls.push(['deny']);if(options.denialFailed)throw Error('denial failed');},
    open:async()=>calls.push(['open']),
    invalid:async()=>{calls.push(['invalid']);if(options.invalidCreates)created=true;},
    create:async()=>{calls.push(['create']);created=!options.failedCreate;},
    reload:async()=>{calls.push(['reload']);changed=Boolean(options.changed);},
    screenshot:async label=>calls.push(['shot',label]),
  };
  return {input,calls};
}

test('admin draft round trip rejects other roles and preserves the exact private draft',async()=>{
  const {input,calls}=fixture();
  const product=await runJ006AdminDraft(input);
  assert.equal(product.id,'p1');
  assert.deepEqual(calls.filter(c=>c[0]==='switch').map(c=>c[1]),['demo-user','demo-moderator','demo-admin']);
  assert.deepEqual(calls.filter(c=>['deny','invalid','create','reload'].includes(c[0])).map(c=>c[0]),['deny','deny','invalid','create','reload']);
});

test('rejects duplicate or public drafts, invalid writes, incorrect variants and changed persistence',async()=>{
  for(const options of [{alreadyPresent:true},{duplicate:true},{publicLeak:true},{invalidCreates:true},{failedCreate:true},{wrongStatus:true},{wrongVariant:true},{wrongMetadata:true},{changed:true},{denialFailed:true}]){
    await assert.rejects(runJ006AdminDraft(fixture(options).input));
  }
});

test('requires local isolated project, distinct authorized actors and synthetic slug',async()=>{
  for(const mutate of [i=>i.projectName='production',i=>i.base='https://example.invalid',i=>i.member=i.admin,i=>i.admin.roles=[],i=>i.fixture.slug='real-product']){
    const {input,calls}=fixture();mutate(input);
    await assert.rejects(runJ006AdminDraft(input));
    assert.deepEqual(calls,[]);
  }
});

function browserFixture(options={}){
  const calls=[],apiResponses=[];
  const record=status=>{if(!options.noResponse)apiResponses.push({path:'/api/admin/products',status});};
  const actions=createAdminDraftBrowserActions({
    base:'http://localhost:13001',apiResponses,
    journeyOpen:async(route,selector)=>{calls.push(['open',route,selector]);if(selector.includes('create')||options.deniedFetch)record(200);},
    evaluate:async expression=>{
      calls.push(['eval',expression]);
      if(expression==='performance.timeOrigin')return options.badOrigin?0:1000;
      if(expression.includes('const fields='))return !options.disabled;
      if(expression.includes('b.click()')&&options.valid)record(201);
      return !options.disabled;
    },
    waitUntil:async(...args)=>calls.push(['wait',...args]),
    command:async(...args)=>{calls.push(['command',...args]);record(200);},
    journeySwitchUser:async name=>calls.push(['switch',name]),
    journeyScreenshot:async name=>calls.push(['shot',name]),
  });
  return {actions,calls,f:fixture().input.fixture};
}

test('browser binding uses exact draft fields, enabled submit, new document and private catalog evidence',async()=>{
  const {actions,calls,f}=browserFixture();
  await actions.switchUser({username:'demo-user'});
  await actions.deny();
  await actions.open();
  await actions.invalid();
  await actions.reload(f);
  await actions.screenshot('evidence');
  const valid=browserFixture({valid:true});
  await valid.actions.create(f);
  assert.ok(valid.calls.some(c=>c[0]==='eval'&&c[1].includes('25,99')&&c[1].includes(f.sku)));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('performance.timeOrigin>1000')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes(f.slug)&&c[2].includes('Brouillon')));
  assert.deepEqual(calls.filter(c=>c[0]==='command'),[['command','Page.reload',{ignoreCache:true}]]);
});

test('browser binding fails closed on missing response, blocked controls or private data load for denied role',async()=>{
  const {actions,f}=browserFixture({noResponse:true});
  await assert.rejects(actions.open(),/Missing browser admin products/);
  await assert.rejects(actions.create(f),/Missing browser admin products/);
  await assert.rejects(actions.reload(f),/Missing browser admin products/);
  await assert.rejects(browserFixture({deniedFetch:true}).actions.deny(),/Non-ADMIN loaded/);
  await assert.rejects(browserFixture({disabled:true}).actions.deny());
  await assert.rejects(browserFixture({disabled:true}).actions.create(f));
  await assert.rejects(browserFixture({disabled:true}).actions.invalid());
  await assert.rejects(browserFixture({valid:true}).actions.invalid());
  await assert.rejects(browserFixture({badOrigin:true}).actions.reload(f));
});
