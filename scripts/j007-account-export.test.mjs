import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, rmSync, truncateSync, symlinkSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {runJ007Export,verifyAccountExport,createExportBrowserActions,readAccountExportFile,expectedExportIdentity} from './j007-account-export.mjs';

const actors=[
  {sub:'one',username:'demo-user',roles:['USER'],exportIdentity:{subject:'one',username:'Demo User',firstName:'Demo',lastName:'User',email:'user@example.invalid',emailVerified:true,roles:['USER']}},
  {sub:'two',username:'demo-requester',roles:['USER'],exportIdentity:{subject:'two',username:'demo-requester',firstName:null,lastName:null,email:null,emailVerified:null,roles:['USER']}},
];
const paths=['/api/listings/me','/api/favorites','/api/proposals/me','/api/proposals/received','/api/transactions/me','/api/notifications/me','/api/orders','/api/cart','/api/conversations'];
function expected(actor){
  return {catalog:{listings:[{id:actor.sub}],favorites:[]},marketplace:{proposalsSent:[],proposalsReceived:[],transactions:[],conversations:[{id:'shared',messages:[{id:'message',body:'synthetic'}]}]},notifications:[],commerce:{cart:{items:[]},orders:[{id:'order-'+actor.sub}]}};
}
function exported(actor){
  const generatedAt=new Date().toISOString();
  return {filename:'petite-maison-mes-donnees-'+generatedAt.slice(0,10)+'.json',payload:{schema:'petite-maison-account-export/v1',generatedAt,identity:structuredClone(actor.exportIdentity),...expected(actor),notes:['synthetic']}};
}
function input(){
  return {projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',gateway:'http://127.0.0.1:13000',actors,
    read:async(actor,path)=>{
      const s=expected(actor);
      const values=[s.catalog.listings,s.catalog.favorites,s.marketplace.proposalsSent,s.marketplace.proposalsReceived,s.marketplace.transactions,s.notifications,s.commerce.orders,s.commerce.cart,[{id:'shared'}]];
      return structuredClone(path.includes('/messages?')?s.marketplace.conversations[0].messages:values[paths.indexOf(path)]);
    },
    switchUser:async()=>{},download:async username=>exported(actors.find(a=>a.username===username)),screenshot:async()=>{},
  };
}
test('two exports match isolated snapshots',async()=>{
  const calls=[];
  await runJ007Export({...input(),switchUser:async u=>calls.push(u)});
  assert.deepEqual(calls,actors.map(a=>a.username));
});
test('rejects unsafe target and duplicate actor',async()=>{
  await assert.rejects(runJ007Export({...input(),gateway:'https://example.com'}));
  await assert.rejects(runJ007Export({...input(),actors:[actors[0],actors[0]]}));
});
test('rejects another identity, altered data, and secret fields',()=>{
  const actor=actors[0],check=file=>verifyAccountExport({...file,actor,expected:expected(actor),started:0,finished:Date.now()+1000});
  assert.throws(()=>check(exported(actors[1])));
  const wrong=exported(actor);wrong.payload.catalog.listings=[];assert.throws(()=>check(wrong),/Export mismatch/);
  const secret=exported(actor);secret.payload.notes.push({accessToken:'synthetic'});assert.throws(()=>check(secret),/Forbidden export field/);
  const jwt=exported(actor);jwt.payload.notes.push('eyJabc.def.ghi');assert.throws(()=>check(jwt),/JWT in export/);
});
test('browser action verifies real download and all fresh responses',async()=>{
  const responses=[],calls=[];
  const file=exported(actors[0]);
  const action=createExportBrowserActions({base:'http://localhost:13001',apiResponses:responses,journeyOpen:async(...a)=>calls.push(a),waitUntil:async(...a)=>calls.push(a),prepareDownload:async u=>calls.push(u),evaluate:async e=>{assert.ok(e.includes('.click()'));responses.push(...[...paths,'/api/conversations/shared/messages'].map(path=>({path,status:200})));return true;},readDownload:async()=>file});
  assert.deepEqual(await action('demo-user',['shared']),file);
  assert.ok(calls.some(c=>Array.isArray(c)&&c[0]==='/parametres'));
});
test('browser action rejects stale responses and unsuccessful click',async()=>{
  const responses=paths.map(path=>({path,status:200}));
  const args={base:'http://localhost:13001',apiResponses:responses,journeyOpen:async()=>{},waitUntil:async()=>{},prepareDownload:async()=>{},evaluate:async()=>true,readDownload:async()=>{throw Error('must not read');}};
  await assert.rejects(createExportBrowserActions(args)('demo-user',[]),/Missing fresh export/);
  await assert.rejects(createExportBrowserActions({...args,evaluate:async()=>false})('demo-user',[]));
});

test('actual file reader accepts a completed Chrome export and rejects incomplete or ambiguous names',()=>{
  const directory=mkdtempSync(join(tmpdir(),'j007-export-test-'));
  const file=exported(actors[0]);
  try{
    assert.equal(readAccountExportFile(directory),null);
    const pending=join(directory,file.filename+'.crdownload');
    writeFileSync(pending,JSON.stringify(file.payload));
    assert.equal(readAccountExportFile(directory),null);
    rmSync(pending);
    const completed=join(directory,file.filename);
    writeFileSync(completed,JSON.stringify(file.payload));
    assert.deepEqual(readAccountExportFile(directory),file);
    const extra=join(directory,'extra.json');
    writeFileSync(extra,'{}');
    assert.equal(readAccountExportFile(directory),null);
    rmSync(extra);
    truncateSync(completed,10*1024*1024+1);
    assert.throws(()=>readAccountExportFile(directory),/Unexpected export file type or size/);
  }finally{
    rmSync(directory,{recursive:true,force:true});
  }
});
test('actual file reader rejects a symbolic link to an export',()=>{
  const root=mkdtempSync(join(tmpdir(),'j007-export-link-'));
  const directory=join(root,'downloads');
  const file=exported(actors[0]);
  try{
    mkdirSync(directory);
    const target=join(root,'target.json');
    writeFileSync(target,JSON.stringify(file.payload));
    symlinkSync(target,join(directory,file.filename));
    assert.throws(()=>readAccountExportFile(directory));
  }finally{
    rmSync(root,{recursive:true,force:true});
  }
});

test('expected identity separates display name from login and filters technical roles',()=>{
  assert.deepEqual(expectedExportIdentity({sub:'one',name:'Demo User',preferred_username:'demo-user',given_name:'Demo',family_name:'User',email:'user@example.invalid',email_verified:true,realm_access:{roles:['offline_access','USER','uma_authorization']}}),actors[0].exportIdentity);
  assert.deepEqual(expectedExportIdentity({sub:'two',preferred_username:'demo-requester',realm_access:{roles:['USER']}}),actors[1].exportIdentity);
});
test('rejects altered export identity even when subject is correct',()=>{
  const actor=actors[0],file=exported(actor);
  file.payload.identity.username=actor.username;
  assert.throws(()=>verifyAccountExport({...file,actor,expected:expected(actor),started:0,finished:Date.now()+1000}),/Export identity mismatch/);
  file.payload.identity=structuredClone(actor.exportIdentity);
  file.payload.identity.email='other@example.invalid';
  assert.throws(()=>verifyAccountExport({...file,actor,expected:expected(actor),started:0,finished:Date.now()+1000}),/Export identity mismatch/);
});
