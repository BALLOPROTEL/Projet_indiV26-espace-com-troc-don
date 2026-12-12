import assert from 'node:assert/strict';
import test from 'node:test';
import { runJ005Favorites, createFavoriteBrowserActions } from './j005-favorites.mjs';

function fixture(options={}){
  const listing={id:'listing-1',title:'Synthetic favorite',status:'APPROVED'};
  const member={sub:'member'},other={sub:'other'};
  const calls=[];
  let current=member,favorited=Boolean(options.alreadyPresent),removed=false;
  const read=async(actor,path)=>{
    const state=actor===member?favorited:options.leak&&favorited;
    if(path==='/api/favorites/listing-1')
      return {listingId:options.wrongId?'wrong':listing.id,favorited:Boolean(state)};
    assert.equal(path,'/api/favorites');
    return state?Array.from({length:options.duplicate?2:1},()=>({...listing,title:options.wrongTitle?'Wrong':listing.title,status:options.privateListing?'PENDING':'APPROVED'})):[];
  };
  const expectedState=expected=>assert.equal(current===member&&favorited,expected);
  const input={
    projectName:'projet-indiv26-m6-ci',listing,member,other,read,
    openDetail:async expected=>{calls.push(['detail',expected]);expectedState(expected);},
    openFavorites:async expected=>{calls.push(['favorites',expected]);expectedState(expected);},
    clickDetail:async expected=>{calls.push(['add',expected]);assert.equal(current,member);favorited=expected&&!options.failedAdd;},
    switchUser:async actor=>{current=actor;calls.push(['switch',actor.sub]);},
    clickRemove:async()=>{calls.push(['remove']);assert.equal(current,member);favorited=Boolean(options.failedRemove);removed=true;},
    reload:async expected=>{calls.push(['reload',expected]);if(options.lostOnReload&&!removed)favorited=false;expectedState(expected);},
    screenshot:async label=>calls.push(['shot',label]),
  };
  return {input,calls};
}

test('favorite round trip keeps actor isolation and restores the initial state',async()=>{
  const {input,calls}=fixture();
  await runJ005Favorites(input);
  assert.deepEqual(calls,[
    ['detail',false],['add',true],['favorites',true],['reload',true],['shot','j005-favorite-persisted'],
    ['switch','other'],['favorites',false],['detail',false],['shot','j005-favorite-isolation'],
    ['switch','member'],['favorites',true],['remove'],['reload',false],['detail',false],['shot','j005-favorite-removed'],
  ]);
});

test('rejects invalid persistence, duplicate records, wrong identity and cross-account leak',async()=>{
  for(const options of [
    {alreadyPresent:true},{wrongId:true},{wrongTitle:true},{privateListing:true},
    {duplicate:true},{leak:true},{failedAdd:true},{failedRemove:true},{lostOnReload:true},
  ]){
    const {input}=fixture(options);
    await assert.rejects(runJ005Favorites(input));
  }
});

test('rejects non-disposable project and invalid actor or listing before UI activity',async()=>{
  for(const mutate of [
    input=>{input.projectName='production';},
    input=>{input.other=input.member;},
    input=>{input.listing.title='';},
  ]){
    const {input,calls}=fixture();
    mutate(input);
    await assert.rejects(runJ005Favorites(input));
    assert.equal(calls.length,0);
  }
});

function browserFixture(options={}){
  const member={sub:'member',username:'demo-user'},other={sub:'other',username:'demo-requester'};
  const apiResponses=[],calls=[];
  const path='/api/favorites/listing-1';
  const record=(path,status)=>{if(!options.noResponse)apiResponses.push({path,status});};
  const deps={
    base:'http://localhost:13001',listing:{id:'listing-1',title:'Synthetic favorite'},member,other,apiResponses,
    journeyOpen:async(route,...args)=>{
      calls.push(['open',route,...args]);
      record(route==='/favoris'?'/api/favorites':path,200);
    },
    waitUntil:async(label,predicate,attempts)=>calls.push(['wait',label,predicate,attempts]),
    evaluate:async expression=>{
      calls.push(['eval',expression]);
      if(expression==='performance.timeOrigin')return options.badOrigin?0:1000;
      record(path,expression.includes('const b=')?200:201);
      return !options.disabled;
    },
    command:async (...args)=>{calls.push(['command',...args]);record('/api/favorites',200);},
    journeySwitchUser:async name=>calls.push(['switch',name]),
    journeyScreenshot:async name=>calls.push(['shot',name]),
  };
  return {actions:createFavoriteBrowserActions(deps),calls,member,other};
}

test('real browser bindings require exact links, authenticated controls and fresh responses',async()=>{
  const {actions,calls,member,other}=browserFixture();
  await actions.openDetail(false);
  await actions.clickDetail(true);
  await actions.openFavorites(true);
  await actions.reload(true);
  await actions.switchUser(other);
  await actions.openFavorites(false);
  await actions.switchUser(member);
  await actions.openFavorites(true);
  await actions.clickRemove();
  await actions.reload(false);
  await actions.screenshot('evidence');
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('performance.timeOrigin>1000')&&c[2].includes('==="reload"')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('Synthetic favorite')&&c[2].includes('listing-1')));
  assert.ok(calls.some(c=>c[0]==='eval'&&c[1].includes('Retirer des favoris')&&c[1].includes('listing-1')));
  assert.deepEqual(calls.filter(c=>c[0]==='switch').map(c=>c[1]),['demo-requester','demo-user']);
  assert.deepEqual(calls.filter(c=>c[0]==='command'),[
    ['command','Page.reload',{ignoreCache:true}],['command','Page.reload',{ignoreCache:true}],
  ]);
});

test('browser bindings fail closed when fresh response or enabled control is absent',async()=>{
  const {actions}=browserFixture({noResponse:true});
  for(const operation of [
    ()=>actions.openDetail(false),()=>actions.openFavorites(true),
    ()=>actions.clickDetail(true),()=>actions.clickRemove(),()=>actions.reload(true),
  ])await assert.rejects(operation(),/Missing fresh browser HTTP/);
  const disabled=browserFixture({disabled:true}).actions;
  await assert.rejects(disabled.clickDetail(true),/Missing enabled/);
  await assert.rejects(disabled.clickRemove(),/Missing exact/);
  await assert.rejects(actions.clickDetail(false));
  await assert.rejects(actions.switchUser({sub:'unexpected'}));
  await assert.rejects(browserFixture({badOrigin:true}).actions.reload(true));
});
