import assert from 'node:assert/strict';
import test from 'node:test';
import {runJ007Fanzine,createFanzineBrowserActions} from './j007-fanzine-lifecycle.mjs';

function fixture(options={}){
  const fixture={slug:'j007-fanzine-1234abcd',title:'Synthetic fanzine',issueLabel:'Recette 1',excerpt:'Résumé synthétique de recette.',body:'Premier paragraphe de recette.\n\nSecond paragraphe de recette.'};
  const admin={sub:'admin',roles:['ADMIN'],username:'demo-admin'},member={sub:'member',roles:['USER'],username:'demo-user'};
  const old={id:'old',slug:'old',status:'PUBLISHED'};
  let row;
  const calls=[];
  const publishedAt='2026-01-01T10:00:00.000Z';
  const input={projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',gateway:'http://127.0.0.1:13000',fixture,admin,member,
    read:async()=>structuredClone(row?[row,old]:[old]),
    request:async(actor,path,method,status,body)=>{
      calls.push(['request',path,method,status]);
      if(!actor){
        const visible=row&&(row.status==='PUBLISHED'||options.leak);
        if(path==='/api/fanzines')return structuredClone(visible?[row,old]:[old]);
        assert.equal(status,visible?200:404);
        return visible?structuredClone(row):null;
      }
      if(method==='PATCH'&&status===200){row={...row,...body};if(options.badEdit)row.title='Wrong title';return structuredClone(row);}
      if(status===409&&options.badGuard)throw Error('Missing conflict');
      return null;
    },
    openAdmin:async(item,status)=>{if(item){assert.equal(row.status,status);assert.equal(item.id,row.id);}calls.push(['admin',status]);},
    invalid:async()=>{if(options.invalidCreates)row={...fixture,id:'bad'};},
    create:async item=>{row={...item,id:'f1',status:'DRAFT',publishedAt:null};if(options.badDraft)row.status='PUBLISHED';},
    action:async(item,action)=>{row={...row,status:action==='publish'?'PUBLISHED':'ARCHIVED',publishedAt};if(options.badArchive&&action==='archive')row.status='PUBLISHED';},
    openList:async(item,visible)=>assert.equal(row.status==='PUBLISHED',visible),
    reader:async item=>{assert.deepEqual(row,item);if(options.badReader)throw Error('Reader mismatch');},
    missing:async()=>assert.notEqual(row.status,'PUBLISHED'),
    reload:async item=>{assert.deepEqual(row,item);if(options.lost)throw Error('Lost on reload');},
    switchUser:async actor=>calls.push(['switch',actor.username]),
    screenshot:async label=>calls.push(['shot',label]),
  };
  return {input,calls,row:()=>row};
}
test('real lifecycle orchestration requires private draft, API edit, published content and final archive',async()=>{
  const {input,calls,row}=fixture();
  await runJ007Fanzine(input);
  assert.equal(row().status,'ARCHIVED');
  assert.match(row().title,/modifié$/);
  assert.equal(calls.filter(c=>c[0]==='request'&&c[3]===409).length,3);
  assert.deepEqual(calls.filter(c=>c[0]==='switch').map(c=>c[1]),['demo-user','demo-admin','demo-user','demo-admin','demo-user','demo-admin']);
});
test('rejects invalid writes, private data leaks, wrong edit, missing conflicts and inconsistent publication/reader/archive',async()=>{
  for(const options of [{invalidCreates:true},{badDraft:true},{leak:true},{badEdit:true},{badGuard:true},{badReader:true},{lost:true},{badArchive:true}]){
    await assert.rejects(runJ007Fanzine(fixture(options).input));
  }
});
test('requires isolated CI and synthetic fixture before mutations',async()=>{
  for(const mutate of [i=>i.projectName='production',i=>i.gateway='https://example.invalid',i=>i.fixture.slug='real',i=>i.member=i.admin]){
    const {input,calls}=fixture();mutate(input);await assert.rejects(runJ007Fanzine(input));assert.deepEqual(calls,[]);
  }
});
function browserFixture(options={}){
  const {input}=fixture();
  const item={...input.fixture,id:'f1',status:'DRAFT',publishedAt:'2026-01-01T10:00:00.000Z'};
  const calls=[],apiResponses=[];
  const record=()=>{if(!options.noResponse)apiResponses.push(...[['/api/admin/fanzines',200],['/api/admin/fanzines',201],['/api/admin/fanzines/f1/publish',200],['/api/admin/fanzines/f1/archive',200],['/api/fanzines',200],['/api/fanzines/'+item.slug,200],['/api/fanzines/'+item.slug,404]].map(([path,status])=>({path,status})));};
  const actions=createFanzineBrowserActions({base:input.base,apiResponses,
    evaluate:async expression=>{calls.push(['eval',expression]);if(expression==='performance.timeOrigin')return options.badOrigin?0:1000;record();return !options.disabled;},
    waitUntil:async(...args)=>calls.push(['wait',...args]),
    command:async(...args)=>{calls.push(['command',...args]);record();},
    journeyOpen:async(...args)=>{calls.push(['open',...args]);record();},
    journeySwitchUser:async name=>calls.push(['switch',name]),
    journeyScreenshot:async name=>calls.push(['shot',name]),
  });
  return {actions,calls,item};
}
test('browser binding verifies exact controls, public content, 404 and fresh reload',async()=>{
  const {actions,calls,item}=browserFixture();
  await actions.switchUser({username:'demo-admin'});
  await actions.openAdmin();await actions.invalid();await actions.create(item);
  await actions.openAdmin(item,'DRAFT');await actions.action(item,'publish');
  await actions.openList(item,false);await actions.openList(item,true);
  await actions.reader(item);await actions.reload(item);await actions.missing(item);
  await actions.action({...item,status:'PUBLISHED'},'archive');await actions.screenshot('evidence');
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('Second paragraphe de recette.')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('Fanzine not found')));
  assert.deepEqual(calls.filter(c=>c[0]==='command'),[['command','Page.reload',{ignoreCache:true}]]);
});
test('browser binding rejects missing responses, disabled controls and stale identity',async()=>{
  const {actions,item}=browserFixture({noResponse:true});
  for(const op of [()=>actions.openAdmin(),()=>actions.create(item),()=>actions.action(item,'publish'),()=>actions.openList(item,true),()=>actions.reader(item),()=>actions.reload(item),()=>actions.missing(item)])await assert.rejects(op(),/Missing browser HTTP/);
  const disabled=browserFixture({disabled:true}).actions;
  await assert.rejects(disabled.invalid());await assert.rejects(disabled.create(item));await assert.rejects(disabled.action(item,'publish'));
  await assert.rejects(browserFixture({badOrigin:true}).actions.reload(item));
  await assert.rejects(actions.action(item,'delete'));
});
