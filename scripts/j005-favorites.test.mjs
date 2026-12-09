import assert from 'node:assert/strict';
import test from 'node:test';
import { runJ005Favorites } from './j005-favorites.mjs';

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
