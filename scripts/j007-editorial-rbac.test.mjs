import assert from 'node:assert/strict';
import test from 'node:test';
import {runJ007EditorialRbac,createEditorialRbacBrowserActions} from './j007-editorial-rbac.mjs';

function fixture(options={}){
  const admin={sub:'admin',value:'fixture-admin',roles:['ADMIN'],username:'demo-admin'};
  const member={sub:'member',value:'fixture-member',roles:['USER'],username:'demo-user'};
  const moderator={sub:'moderator',value:'fixture-moderator',roles:['MODERATOR'],username:'demo-moderator'};
  const rows={
    '/api/admin/fanzines':[{id:'f1',title:'Fanzine',slug:'fanzine',status:'DRAFT'},{id:'f2',title:'Archive',slug:'archive',status:'ARCHIVED'}],
    '/api/admin/festival':[{id:'e1',title:'Festival',slug:'festival',status:'PUBLISHED'}],
    '/api/admin/contact':options.empty?[]:[{id:'c1',subject:'OTHER',message:'Synthetic message',status:'NEW'},{id:'c2',subject:'PRIVACY',privacyAction:'ACCESS',message:'Synthetic privacy request',status:'CLOSED'}],
  };
  const calls=[];
  const input={projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',gateway:'http://127.0.0.1:13000',admin,member,moderator,
    read:async(actor,path)=>{assert.equal(actor,admin);return structuredClone(rows[path]);},
    request:async(actor,endpoint,status)=>{
      calls.push(['request',actor?.username,endpoint.method,endpoint.path,status]);
      assert.equal(status,actor?403:401);
      if(options.leak)throw Error('HTTP 200');
      if(options.mutation)rows['/api/admin/fanzines'][0].title='Changed';
    },
    switchUser:async actor=>calls.push(['switch',actor.username]),
    deny:async()=>calls.push(['deny']),
    open:async expected=>{calls.push(['open',expected]);if(options.badUi)throw Error('Wrong list');},
    refresh:async expected=>calls.push(['refresh',expected]),
    reload:async expected=>{calls.push(['reload',expected]);if(options.changed)rows['/api/admin/contact'][0].status='CLOSED';},
    screenshot:async label=>calls.push(['shot',label]),
  };
  return {input,calls,rows};
}
test('checks 13 guarded operations for each denied identity and exact ADMIN lists without mutation',async()=>{
  const {input,calls}=fixture();
  await runJ007EditorialRbac(input);
  const requests=calls.filter(c=>c[0]==='request');
  assert.equal(requests.length,39);
  assert.equal(requests.filter(c=>c[4]===401).length,13);
  assert.equal(requests.filter(c=>c[4]===403).length,26);
  assert.deepEqual(calls.filter(c=>c[0]==='switch').map(c=>c[1]),['demo-user','demo-moderator','demo-admin']);
  const expected=calls.find(c=>c[0]==='open')[1];
  assert.deepEqual(expected.fanzines.map(r=>r.actions),[['Publier','Archiver'],[]]);
  assert.deepEqual(expected.festival[0].actions,['Archiver']);
  assert.equal(expected.contacts[1].label,'PRIVACY · ACCESS');
  assert.deepEqual(calls.find(c=>c[0]==='refresh')[1],expected);
  assert.deepEqual(calls.find(c=>c[0]==='reload')[1],expected);
});
test('rejects unauthorized success, data mutation, missing contact evidence and wrong UI',async()=>{
  for(const options of [{leak:true},{mutation:true},{empty:true},{changed:true},{badUi:true}]){
    await assert.rejects(runJ007EditorialRbac(fixture(options).input));
  }
});
test('requires local stack, distinct authenticated roles and ADMIN privileges before requests',async()=>{
  for(const mutate of [i=>i.projectName='production',i=>i.gateway='https://example.invalid',i=>i.member=i.admin,i=>i.admin.roles=[],i=>i.moderator.roles=['ADMIN','MODERATOR'],i=>i.member.value='']){
    const {input,calls}=fixture();mutate(input);
    await assert.rejects(runJ007EditorialRbac(input));assert.deepEqual(calls,[]);
  }
});
function browserFixture(options={}){
  const calls=[],apiResponses=[];
  const record=()=>{if(!options.noResponse)apiResponses.push(...['fanzines','festival','contact'].map(p=>({path:'/api/admin/'+p,status:200})));};
  const actions=createEditorialRbacBrowserActions({base:'http://localhost:13001',apiResponses,
    evaluate:async expression=>{calls.push(['eval',expression]);if(expression==='performance.timeOrigin')return options.badOrigin?0:1000;record();return !options.disabled;},
    waitUntil:async(...args)=>calls.push(['wait',...args]),
    command:async(...args)=>{calls.push(['command',...args]);record();},
    journeyOpen:async(...args)=>{calls.push(['open',...args]);if(options.leak||args[1]==='.pm-admin-content')record();},
    journeySwitchUser:async name=>calls.push(['switch',name]),
    journeyScreenshot:async name=>calls.push(['shot',name]),
  });
  return {actions,calls};
}
test('browser binding verifies anonymous/denied UI, exact lists and fresh reload',async()=>{
  const {actions,calls}=browserFixture();
  const expected={fanzines:[],festival:[],contacts:[{id:'c1',label:'OTHER',message:'Synthetic message',status:'NEW'}]};
  await actions.anonymous();await actions.deny();await actions.switchUser({username:'demo-admin'});
  await actions.open(expected);await actions.refresh(expected);await actions.reload(expected);await actions.screenshot('evidence');
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('Accès refusé')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('Synthetic message')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('performance.timeOrigin>1000')));
  assert.deepEqual(calls.filter(c=>c[0]==='command'),[['command','Page.reload',{ignoreCache:true}]]);
});
test('browser binding rejects leaked data, missing responses, disabled refresh and stale identity',async()=>{
  const leaking=browserFixture({leak:true}).actions;
  await assert.rejects(leaking.anonymous());await assert.rejects(leaking.deny());
  const missing=browserFixture({noResponse:true}).actions;
  for(const op of [()=>missing.open({}),()=>missing.refresh({}),()=>missing.reload({})])await assert.rejects(op(),/Missing fresh ADMIN GET/);
  await assert.rejects(browserFixture({disabled:true}).actions.refresh({}));
  await assert.rejects(browserFixture({badOrigin:true}).actions.reload({}));
});
