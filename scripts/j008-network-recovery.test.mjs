import assert from 'node:assert/strict';
import test from 'node:test';
import {Script,runInNewContext} from 'node:vm';
import {runJ008Recovery,createRecoveryActions} from './j008-network-recovery.mjs';

const admin={sub:'admin',username:'demo-admin',roles:['ADMIN']};
const member={sub:'member',username:'demo-user',roles:['USER'],exportIdentity:{subject:'member',username:'Demo User',roles:['USER']}};
const feedTitles={fanzines:'Recette accessibilité J008 fanzine',festival:'Recette accessibilité J008 festival'};
const expected={catalog:{listings:[],favorites:[]},marketplace:{proposalsSent:[],proposalsReceived:[],transactions:[],conversations:[]},notifications:[],commerce:{cart:{items:[]},orders:[]}};
const base='http://localhost:13001',gateway='http://127.0.0.1:13000';
function setup(){
  let rows=[{id:'unchanged'}],draft;
  const calls=[];
  const args={projectName:'projet-indiv26-m6-ci',base,gateway,admin,member,feedTitles,
    read:async(actor,path)=>path==='/api/admin/contact'?structuredClone(rows):path==='/api/cart'?{items:[]}:[],
    readPublic:async path=>[{title:feedTitles[path.split('/').at(-1)]}],
    switchUser:async user=>calls.push(user),
    network:{start:async()=>calls.push('start'),block:async path=>calls.push(path),clear:async()=>calls.push('clear'),stop:async()=>calls.push('stop')},
    feed:{fail:async config=>calls.push(config.id+' fail'),recover:async(config,titles)=>assert.deepEqual(titles,[feedTitles[config.id]])},
    contact:{prepare:async value=>{draft=value;},fail:async value=>assert.deepEqual(value,draft),recover:async()=>{rows.unshift({...draft,id:'synthetic-contact-id',status:'NEW',userId:null});return 'Référence synthetic-co · statut NEW';}},
    accountExport:{prepare:async()=>{},fail:async()=>{},recover:async()=>{const generatedAt=new Date().toISOString();return {filename:'petite-maison-mes-donnees-'+generatedAt.slice(0,10)+'.json',payload:{schema:'petite-maison-account-export/v1',generatedAt,identity:member.exportIdentity,...expected,notes:['synthetic']}};}},
    screenshot:async label=>calls.push(label),
  };
  return {args,calls,mutate:()=>rows.push({id:'wrong'})};
}
test('four outage and recovery scenarios preserve data, cleanup and restore ADMIN',async()=>{
  const {args,calls}=setup();
  const report=await runJ008Recovery(args);
  assert.deepEqual(report.map(r=>r.scenario),['fanzines','festival','contact','export']);
  assert.ok(report.every(r=>r.result==='PASS'));
  assert.equal(report[2].persisted,1);
  assert.equal(report[3].partialFiles,0);
  assert.deepEqual(calls.filter(v=>v.startsWith('/api/')),['/api/fanzines','/api/festival','/api/contact','/api/orders']);
  assert.deepEqual(calls.slice(-2),['stop','demo-admin']);
});
test('refuses remote origins or wrong actors before network changes',async()=>{
  const {args,calls}=setup();
  await assert.rejects(runJ008Recovery({...args,gateway:'https://example.com'}));
  await assert.rejects(runJ008Recovery({...args,member:{...member,roles:['USER','ADMIN']}}));
  assert.deepEqual(calls,[]);
});
test('blocked contact must not mutate backend, even on failure network is restored',async()=>{
  const {args,calls,mutate}=setup();
  args.contact.fail=async()=>mutate();
  await assert.rejects(runJ008Recovery(args),/must not persist/);
  assert.deepEqual(calls.slice(-2),['stop','demo-admin']);
});
test('rejects a partial or incorrect recovered export',async()=>{
  const {args,calls}=setup();
  const recover=args.accountExport.recover;
  args.accountExport.recover=async()=>{const file=await recover();file.payload.catalog.listings=[{id:'unexpected'}];return file;};
  await assert.rejects(runJ008Recovery(args),/Export mismatch/);
  assert.deepEqual(calls.slice(-2),['stop','demo-admin']);
});
function browser(){
  const calls=[],apiResponses=[];
  let phase='',api='',files=[];
  const config={base,apiResponses,
    command:async(method,params)=>{calls.push([method,params]);if(method==='Page.reload')apiResponses.push({path:api,status:200});},
    evaluate:async expression=>{
      assert.doesNotThrow(()=>new Script(expression));calls.push(expression);
      if(expression==='performance.timeOrigin')return 123;
      if(expression.endsWith('?.textContent??""'))return 'receipt';
      if(expression.includes('b.click()')&&phase==='contact-recover')apiResponses.push({path:'/api/contact',status:201});
      if(expression.includes('b.click()')&&phase==='export-recover')apiResponses.push({path:'/api/orders',status:200});
      return true;
    },
    waitUntil:async(label,predicate)=>{assert.doesNotThrow(()=>new Script(predicate));calls.push([label,predicate]);},
    journeyOpen:async(...a)=>calls.push(a),
    prepareDownload:async()=>{files=[];},
    downloadFiles:async()=>files,
    readDownload:async()=>({filename:'file',payload:{}}),
  };
  return {actions:createRecoveryActions(config),calls,apiResponses,config,setPhase:p=>{phase=p;},setApi:p=>{api=p;},setFiles:v=>{files=v;}};
}
test('browser adapter scopes network to same-origin APIs, validates errors and uses real reload and retry',async()=>{
  const b=browser(),a=b.actions;
  await a.network.start();
  await a.network.block('/api/fanzines');
  assert.ok(b.calls.some(c=>Array.isArray(c)&&c[0]==='Network.setBlockedURLs'&&c[1].urls[0]===base+'/api/fanzines'));
  await assert.rejects(a.network.block('/api/unknown'));
  const config={id:'fanzines',route:'/fanzines',api:'/api/fanzines',root:'section[aria-labelledby="fanzines-title"]'};
  await a.feed.fail(config);
  await a.network.clear();b.setApi(config.api);
  await a.feed.recover(config,['exact']);
  const draft={name:'Name',email:'test@example.invalid',message:'synthetic draft',subject:'SHOP'};
  await a.contact.prepare(draft);
  await a.network.block('/api/contact');await a.contact.fail(draft);
  await a.network.clear();b.setPhase('contact-recover');
  assert.equal(await a.contact.recover(),'receipt');
  await a.accountExport.prepare();
  await a.network.block('/api/orders');b.setPhase('export-fail');await a.accountExport.fail();
  await a.network.clear();b.setPhase('export-recover');
  assert.deepEqual(await a.accountExport.recover(),{filename:'file',payload:{}});
  await a.network.stop();
  assert.ok(b.calls.some(c=>Array.isArray(c)&&c[0]==='J00.8-B contact failed with draft retained'&&c[1].includes('synthetic draft')));
  assert.deepEqual(b.calls.at(-1),['Network.disable',undefined]);
});
test('browser failure rejects partial download and stale success evidence',async()=>{
  const b=browser(),a=b.actions;
  await a.accountExport.prepare();b.setFiles(['partial.crdownload']);
  await assert.rejects(a.accountExport.fail(),/Partial export/);
  b.setFiles([]);b.apiResponses.push({path:'/api/orders',status:200});
  await assert.rejects(a.accountExport.recover(),/Missing fresh Orders/);
  await assert.rejects(a.contact.recover());
  await assert.rejects(a.feed.recover({id:'festival',route:'/festival',api:'/api/festival',root:'#root'},['exact']),/Missing fresh editorial/);
});

test('network error predicate rejects untranslated text, green palette and false success',async()=>{
  let predicate;
  const actions=createRecoveryActions({
    base,apiResponses:[],
    journeyOpen:async()=>{},
    waitUntil:async(_,expression)=>{predicate=expression;},
  });
  const config={id:'fanzines',route:'/fanzines',api:'/api/fanzines',root:'#root'};
  await actions.feed.fail(config);
  const notice={getAttribute:()=> 'alert',textContent:'Impossible de charger les fanzines. Vérifiez votre connexion, puis rechargez la page.'};
  let palette={borderLeftColor:'rgb(190, 18, 60)',color:'rgb(136, 19, 55)'};
  let success=false;
  const context={document:{querySelector:selector=>selector.endsWith('.notice--error')?notice:selector.endsWith('.notice--success')&&success?{}:null},getComputedStyle:()=>palette};
  const check=()=>Boolean(runInNewContext(predicate,context));
  assert.equal(check(),true);
  const french=notice.textContent;
  notice.textContent='Failed to fetch';
  assert.equal(check(),false);
  notice.textContent=french;
  palette={...palette,borderLeftColor:'rgb(22, 130, 90)'};
  assert.equal(check(),false);
  palette={...palette,borderLeftColor:'rgb(190, 18, 60)'};
  success=true;
  assert.equal(check(),false);
});
