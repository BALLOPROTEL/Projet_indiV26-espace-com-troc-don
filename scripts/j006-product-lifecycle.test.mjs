import assert from 'node:assert/strict';
import test from 'node:test';
import {runJ006ProductLifecycle,createProductLifecycleBrowserActions} from './j006-product-lifecycle.mjs';

function fixture(options={}){
  const draft={id:'p1',slug:'j006-1234abcd',name:'Synthetic product',category:'Tests',description:'Synthetic disposable product',status:'DRAFT',variants:[{id:'v1',sku:'J006-1234ABCD',label:'Standard',priceCents:2599,stock:3,active:true}],images:[]};
  const imageBytes=Buffer.from('fixture');
  const state=structuredClone(draft);
  const calls=[];
  const image={id:'i1',mimeType:'image/png',sizeBytes:imageBytes.length,position:0};
  const input={projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',admin:{roles:['ADMIN']},draft,imageBytes,
    read:async()=>options.duplicate?[structuredClone(state),structuredClone(state)]:[structuredClone(state)],
    readPublic:async(slug,status)=>{
      assert.equal(slug,draft.slug);
      if(status===404)return options.leak?state:null;
      const p=structuredClone(state);
      return {...p,fromPriceCents:p.variants[0].priceCents,availableStock:options.wrongStock?99:p.variants[0].stock,images:p.images.map(i=>({...i,contentUrl:'/api/products/p1/images/i1/content'}))};
    },
    readImage:async()=>options.wrongBytes?Buffer.from('other'):imageBytes,
    editMetadata:async fields=>{calls.push(['metadata']);if(!options.failedEdit)Object.assign(state,fields);},
    editVariant:async v=>{calls.push(['variant',v.stock,v.active]);state.variants=[structuredClone(v)];},
    blocked:async reason=>calls.push(['blocked',reason]),
    upload:async()=>{calls.push(['upload']);state.images=[{...image,...(options.wrongImage?{mimeType:'image/jpeg'}:{})}];},
    publish:async()=>{calls.push(['publish']);if(!options.failedPublish)state.status='PUBLISHED';},
    openPublic:async(p,v)=>calls.push(['public',v.stock]),
    openAdmin:async status=>calls.push(['admin',status]),
    archiveCancel:async()=>{calls.push(['cancel']);if(options.badCancel)state.status='ARCHIVED';},
    archive:async()=>{calls.push(['archive']);if(!options.failedArchive)state.status='ARCHIVED';},
    openMissing:async()=>calls.push(['missing']),
    screenshot:async label=>calls.push(['shot',label]),
  };
  return {input,calls,state};
}

test('product lifecycle preserves exact metadata, variant, image and archive state',async()=>{
  const {input,calls,state}=fixture();
  await runJ006ProductLifecycle(input);
  assert.deepEqual(calls.filter(c=>c[0]==='blocked'),[['blocked','image'],['blocked','variant']]);
  assert.deepEqual(calls.filter(c=>c[0]==='variant'),[['variant',5,false],['variant',5,true],['variant',0,true]]);
  assert.deepEqual(calls.filter(c=>c[0]==='public'),[['public',5],['public',0]]);
  assert.equal(state.status,'ARCHIVED');
  assert.ok(calls.some(c=>c[0]==='missing'));
});

test('rejects duplicate records, failed edits, publication, leaks, image mismatch, stock and archive defects',async()=>{
  for(const options of [{duplicate:true},{failedEdit:true},{wrongImage:true},{failedPublish:true},{leak:true},{wrongBytes:true},{wrongStock:true},{badCancel:true},{failedArchive:true}]){
    await assert.rejects(runJ006ProductLifecycle(fixture(options).input));
  }
});

test('requires isolated CI and synthetic draft before mutation',async()=>{
  for(const mutate of [i=>i.projectName='production',i=>i.base='https://example.invalid',i=>i.admin.roles=[],i=>i.draft.slug='real',i=>i.draft.status='PUBLISHED',i=>i.draft.variants=[],i=>i.draft.images=[{}],i=>i.imageBytes=Buffer.alloc(0)]){
    const {input,calls}=fixture();mutate(input);
    await assert.rejects(runJ006ProductLifecycle(input));
    assert.deepEqual(calls,[]);
  }
});

function browserFixture(options={}){
  const calls=[],apiResponses=[];
  const draft=fixture().input.draft;
  const record=()=>{if(!options.noResponse)apiResponses.push(...[
    ['/api/admin/products/p1',200],['/api/admin/products/p1/variants/v1',200],
    ['/api/admin/products/p1/images',200],['/api/admin/products/p1/publish',200],
    ['/api/admin/products',200],['/api/products/j006-1234abcd',200],['/api/products/j006-1234abcd',404],
  ].map(([path,status])=>({path,status})));};
  const actions=createProductLifecycleBrowserActions({draft,imagePath:'/tmp/synthetic.png',apiResponses,
    evaluate:async expression=>{calls.push(['eval',expression]);record();if(expression.includes('Confirmer l’archivage')||options.badCancel)apiResponses.push({path:'/api/admin/products/p1/archive',status:200});return !options.disabled;},
    waitUntil:async(...args)=>calls.push(['wait',...args]),
    command:async(...args)=>{calls.push(['command',...args]);if(args[0]==='DOM.getDocument')return {root:{nodeId:1}};if(args[0]==='DOM.querySelector')return {nodeId:options.missingInput?0:2};record();},
    journeyOpen:async(...args)=>{calls.push(['open',...args]);record();},
    journeyScreenshot:async name=>calls.push(['shot',name]),
  });
  return {actions,calls,draft};
}

test('browser binding uses exact fields and file input, transition buttons, public and archived views',async()=>{
  const {actions,calls,draft}=browserFixture();
  const v={...draft.variants[0],stock:5};
  await actions.blocked('image');
  await actions.editMetadata({name:'Changed'});
  await actions.editVariant(v);
  await actions.upload();
  await actions.blocked('variant');
  await actions.publish();
  await actions.openPublic(draft,v);
  await actions.openPublic(draft,{...v,stock:0});
  await actions.openAdmin();
  await actions.archiveCancel();
  await actions.archive();
  await actions.openMissing();
  await actions.openAdmin('ARCHIVED');
  await actions.screenshot('evidence');
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes(draft.slug)&&c[2].includes('1 image(s)')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('Ce produit n’est pas publié.')));
  assert.deepEqual(calls.find(c=>c[0]==='command'&&c[1]==='DOM.setFileInputFiles'),['command','DOM.setFileInputFiles',{nodeId:2,files:['/tmp/synthetic.png']}]);
});

test('browser binding fails on absent response, disabled controls and accidental archive',async()=>{
  const {actions,draft}=browserFixture({noResponse:true});
  for(const op of [()=>actions.editMetadata({name:'Changed'}),()=>actions.editVariant(draft.variants[0]),()=>actions.upload(),()=>actions.publish(),()=>actions.openPublic(draft,draft.variants[0]),()=>actions.openAdmin(),()=>actions.openMissing()]){
    await assert.rejects(op(),/Missing browser HTTP/);
  }
  await assert.rejects(browserFixture({disabled:true}).actions.editMetadata({name:'Changed'}));
  await assert.rejects(browserFixture({disabled:true}).actions.publish());
  await assert.rejects(browserFixture({missingInput:true}).actions.upload());
  await assert.rejects(browserFixture({badCancel:true}).actions.archiveCancel());
});
