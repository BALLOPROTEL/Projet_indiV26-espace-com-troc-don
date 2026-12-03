import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runAnonymousAccountGate, verifyUserProfile, runAccountSession, runProfileUpdate } from './j00-account-session.mjs';

const profile = {
  fields:['Demo User','demo-user@example.invalid','Adresse vérifiée','USER',''].map(value=>({value,readOnly:true})),
  preferences:[true,true],
  actions:[{label:'Modifier mon profil',disabled:false},{label:'Changer mon mot de passe',disabled:false}],
  restrictedLinks:0,
};

function harness() {
  const calls=[];
  return {calls,deps:{
    journeyOpen:async (...args)=>calls.push(['open',...args]),
    waitUntil:async (...args)=>calls.push(['wait',...args]),
    journeyScreenshot:async name=>calls.push(['shot',name]),
    command:async (...args)=>calls.push(['command',...args]),
    evaluate:async expression=>expression==='performance.timeOrigin'?1000:expression.includes('fields:')?profile:false,
  }};
}

test('anonymous gate never certifies a visible profile',async()=>{
  const {calls,deps}=harness();
  await runAnonymousAccountGate(deps);
  assert.equal(calls.filter(c=>c[0]==='shot').at(-1)[1],'j00-account-anonymous');
  await assert.rejects(runAnonymousAccountGate({...deps,evaluate:async()=>true}),/Anonymous users/);
});

test('profile is checked against the real demo realm contract',()=>{
  verifyUserProfile(profile);
  assert.throws(()=>verifyUserProfile({...profile,restrictedLinks:1}));
  assert.throws(()=>verifyUserProfile({...profile,preferences:[false,true]}));
  assert.throws(()=>verifyUserProfile({...profile,fields:profile.fields.map(x=>({...x,readOnly:false}))}));
  assert.throws(()=>verifyUserProfile({...profile,fields:profile.fields.map((x,i)=>i===3?{...x,value:'ADMIN'}:x)}));
});

test('reload must observe a new document and restored identity before privileged route denial',async()=>{
  const {calls,deps}=harness();
  await runAccountSession(deps);
  assert.ok(calls.some(c=>c[0]==='command'&&c[1]==='Page.reload'));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('performance.timeOrigin>1000')));
  assert.deepEqual(calls.filter(c=>c[0]==='shot').map(c=>c[1]),['j00-account-profile','j00-account-profile-reload','j00-account-user-admin-denied']);
  assert.equal(calls.at(-1)[1],'/espace');
});

test('profile update is limited to disposable local CI and restores the original identity', async()=>{
  const calls=[];
  let name='Demo User';
  const deps={
    projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',issuer:'http://localhost:18081',
    journeyOpen:async (...args)=>calls.push(['open',...args]),
    waitUntil:async (...args)=>calls.push(['wait',...args]),
    journeyScreenshot:async value=>calls.push(['shot',value]),
    evaluate:async expression=>{
      calls.push(['evaluate',expression]);
      if(expression.includes('fields:'))return {...profile,fields:profile.fields.map((x,i)=>i===0?{...x,value:name}:x)};
      if(expression.includes('first.value='))name=expression.includes('first.value="RecetteJ00"')?'RecetteJ00 User':'Demo User';
      return true;
    },
  };
  await assert.rejects(runProfileUpdate({...deps,projectName:'production'}),/isolated CI/);
  await assert.rejects(runProfileUpdate({...deps,issuer:'https://remote.invalid'}),/local origins/);
  assert.deepEqual(calls,[]);
  await runProfileUpdate(deps);
  assert.equal(name,'Demo User');
  assert.equal(calls.filter(c=>c[0]==='evaluate'&&c[1].includes('form.requestSubmit')).length,2);
  assert.deepEqual(calls.filter(c=>c[0]==='shot').map(c=>c[1]),['j00-account-profile-updated','j00-account-profile-restored']);
  assert.ok(calls.some(c=>c[0]==='open'&&c[3]==='J00.2 persisted profile in a new page'));
  await assert.rejects(runProfileUpdate({...deps,evaluate:async expression=>expression.includes('fields:')?profile:false}),/Missing profile update action/);
});
