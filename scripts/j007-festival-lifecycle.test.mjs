import assert from 'node:assert/strict';
import test from 'node:test';
import {runJ007Festival,createFestivalBrowserActions} from './j007-festival-lifecycle.mjs';

function fixture(options={}){
  const fixture={slug:'j007-festival-1234abcd',title:'Synthetic festival',location:'Salle de recette',startsAt:'2027-06-01T10:00:00.000Z',endsAt:'2027-06-01T12:00:00.000Z',summary:'Résumé synthétique de recette.',body:'Premier paragraphe de recette.\n\nSecond paragraphe de recette.'};
  const admin={sub:'admin',roles:['ADMIN'],username:'demo-admin'},member={sub:'member',roles:['USER'],username:'demo-user'};
  const old={id:'old',slug:'old',title:'Existing',status:'PUBLISHED'};
  let row;
  const calls=[];
  const publishedAt='2026-01-01T10:00:00.000Z';
  const input={projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',gateway:'http://127.0.0.1:13000',fixture,admin,member,
    read:async()=>structuredClone(row?[row,old]:[old]),
    request:async(actor,path,method,status,body)=>{
      calls.push(['request',path,method,status]);
      if(!actor){
        const visible=row&&(row.status==='PUBLISHED'||options.leak);
        if(path==='/api/festival')return structuredClone(visible?[row,old]:[old]);
        assert.equal(status,visible?200:404);
        return visible?structuredClone(row):null;
      }
      if(method==='PATCH'&&status===200){row={...row,...body};if(options.badEdit)row.endsAt=fixture.endsAt;return structuredClone(row);}
      if(method==='PATCH'&&status===400&&options.badRange)row={...row,...body};
      if(status===409&&options.badGuard)throw Error('Missing conflict');
      return null;
    },
    openAdmin:async(item,status)=>{if(item){assert.equal(row.status,status);assert.equal(item.id,row.id);}calls.push(['admin',status]);},
    invalid:async()=>{if(options.invalidCreates)row={...fixture,id:'bad'};},
    create:async(item,valid)=>{
      calls.push(['create',valid]);
      assert.equal(Date.parse(item.startsAt)<Date.parse(item.endsAt),valid);
      if(valid||options.badDate){row={...item,id:'e1',status:'DRAFT',publishedAt:null};if(options.badDraft)row.status='PUBLISHED';}
    },
    action:async(item,action)=>{row={...row,status:action==='publish'?'PUBLISHED':'ARCHIVED',publishedAt};if(options.badArchive&&action==='archive')row.status='PUBLISHED';},
    openList:async(item,visible)=>assert.equal(row.status==='PUBLISHED',visible),
    expand:async item=>{assert.deepEqual(row,item);if(options.badBody)throw Error('Wrong body');calls.push(['expand']);},
    reload:async item=>{assert.deepEqual(row,item);if(options.lost)throw Error('Lost on reload');},
    switchUser:async actor=>calls.push(['switch',actor.username]),
    screenshot:async label=>calls.push(['shot',label]),
  };
  return {input,calls,row:()=>row};
}
test('real lifecycle requires reversed dates rejection, exact partial edit, public details and final archive',async()=>{
  const {input,calls,row}=fixture();
  await runJ007Festival(input);
  assert.equal(row().status,'ARCHIVED');
  assert.match(row().location,/salle B$/);
  assert.deepEqual(calls.filter(c=>c[0]==='create'),[['create',false],['create',true]]);
  assert.equal(calls.filter(c=>c[0]==='expand').length,2);
  assert.equal(calls.filter(c=>c[0]==='request'&&c[3]===409).length,3);
  assert.equal(calls.filter(c=>c[0]==='request'&&c[3]===400).length,1);
});
test('rejects invalid writes, date validation regressions, private leaks, missing conflicts and inconsistent content',async()=>{
  for(const options of [{invalidCreates:true},{badDate:true},{badDraft:true},{leak:true},{badRange:true},{badEdit:true},{badGuard:true},{badBody:true},{lost:true},{badArchive:true}]){
    await assert.rejects(runJ007Festival(fixture(options).input));
  }
});
test('requires isolated CI, synthetic fixture, distinct roles and valid input dates before mutations',async()=>{
  for(const mutate of [i=>i.projectName='production',i=>i.gateway='https://example.invalid',i=>i.fixture.slug='real',i=>i.member=i.admin,i=>i.fixture.endsAt=i.fixture.startsAt]){
    const {input,calls}=fixture();mutate(input);await assert.rejects(runJ007Festival(input));assert.deepEqual(calls,[]);
  }
});
function browserFixture(options={}){
  const {input}=fixture();
  const item={...input.fixture,id:'e1',status:'DRAFT',publishedAt:'2026-01-01T10:00:00.000Z'};
  const calls=[],apiResponses=[];
  const record=()=>{if(!options.noResponse)apiResponses.push(...[['/api/admin/festival',200],['/api/admin/festival',201],['/api/admin/festival',400],['/api/admin/festival/e1/publish',200],['/api/admin/festival/e1/archive',200],['/api/festival',200]].map(([path,status])=>({path,status})));};
  const actions=createFestivalBrowserActions({base:input.base,apiResponses,
    evaluate:async expression=>{calls.push(['eval',expression]);if(expression==='performance.timeOrigin')return options.badOrigin?0:1000;record();return !options.disabled;},
    waitUntil:async(...args)=>calls.push(['wait',...args]),
    command:async(...args)=>{calls.push(['command',...args]);record();},
    journeyOpen:async(...args)=>{calls.push(['open',...args]);record();},
    journeySwitchUser:async name=>calls.push(['switch',name]),
    journeyScreenshot:async name=>calls.push(['shot',name]),
  });
  return {actions,calls,item};
}
test('browser binding verifies real form dates, exact public metadata, expanded paragraphs and fresh reload',async()=>{
  const {actions,calls,item}=browserFixture();
  await actions.switchUser({username:'demo-admin'});
  await actions.openAdmin();await actions.invalid();await actions.create(item,false);await actions.create(item,true);
  await actions.openAdmin(item,'DRAFT');await actions.action(item,'publish');
  await actions.openList(item,false);await actions.openList(item,true);
  await actions.expand(item);await actions.reload(item);await actions.expand(item);
  await actions.action({...item,status:'PUBLISHED'},'archive');await actions.screenshot('evidence');
  assert.ok(calls.some(c=>c[0]==='eval'&&c[1].includes('getTimezoneOffset')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('endsAt must be after or equal to startsAt')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('Second paragraphe de recette.')));
  assert.deepEqual(calls.filter(c=>c[0]==='command'),[['command','Page.reload',{ignoreCache:true}]]);
});
test('browser binding rejects missing responses, disabled controls and stale identity',async()=>{
  const {actions,item}=browserFixture({noResponse:true});
  for(const op of [()=>actions.openAdmin(),()=>actions.create(item,false),()=>actions.create(item,true),()=>actions.action(item,'publish'),()=>actions.openList(item,true),()=>actions.reload(item)])await assert.rejects(op(),/Missing browser HTTP/);
  const disabled=browserFixture({disabled:true}).actions;
  await assert.rejects(disabled.invalid());await assert.rejects(disabled.create(item,true));await assert.rejects(disabled.action(item,'publish'));await assert.rejects(disabled.expand(item));
  await assert.rejects(browserFixture({badOrigin:true}).actions.reload(item));
  await assert.rejects(actions.action(item,'delete'));
});
