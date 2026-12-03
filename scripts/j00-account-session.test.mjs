import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runAnonymousAccountGate, verifyUserProfile, reloadVerifiedProfile, runAccountSession, runProfileUpdate, runPasswordUpdate } from './j00-account-session.mjs';

const profile = {
  fields:['Demo User','demo-user@example.invalid','Adresse vérifiée','USER',''].map(value=>({value,readOnly:true})),
  preferences:[true,true],
  actions:[{label:'Modifier mon profil',disabled:false},{label:'Changer mon mot de passe',disabled:false}],
  restrictedLinks:0,
};

function harness() {
  const calls=[];
  let timeOrigin=1000;
  return {calls,deps:{
    journeyOpen:async (...args)=>calls.push(['open',...args]),
    waitUntil:async (...args)=>calls.push(['wait',...args]),
    journeyScreenshot:async name=>calls.push(['shot',name]),
    command:async (...args)=>{calls.push(['command',...args]);if(args[0]==='Page.reload')timeOrigin+=1;},
    evaluate:async expression=>expression==='performance.timeOrigin'?timeOrigin:expression.includes('fields:')?profile:false,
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
  let timeOrigin=1000;
  const deps={
    projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',issuer:'http://localhost:18081',
    journeyOpen:async (...args)=>calls.push(['open',...args]),
    waitUntil:async (...args)=>calls.push(['wait',...args]),
    journeyScreenshot:async value=>calls.push(['shot',value]),
    command:async (...args)=>{calls.push(['command',...args]);if(args[0]==='Page.reload')timeOrigin+=1;},
    evaluate:async expression=>{
      calls.push(['evaluate',expression]);
      if(expression==='performance.timeOrigin')return timeOrigin;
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
  assert.equal(calls.filter(c=>c[0]==='command'&&c[1]==='Page.reload').length,2);
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('performance.timeOrigin>1000')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('performance.timeOrigin>1001')));
  await assert.rejects(runProfileUpdate({...deps,evaluate:async expression=>expression.includes('fields:')?profile:false}),/Missing profile update action/);
});

test('profile persistence refuses the previous document even if the wait helper returns', async()=>{
  const {deps}=harness();
  await assert.rejects(reloadVerifiedProfile({
    ...deps,
    evaluate:async expression=>expression==='performance.timeOrigin'?1000:profile,
  }, 'Demo User'), /new browser document/);
  await assert.rejects(reloadVerifiedProfile({
    ...deps,evaluate:async()=>NaN,
  }, 'Demo User'), /Valid previous browser document/);
});

test('password journey changes and restores only the demo credential and requires fresh login twice', async()=>{
  const calls=[];
  const submitted=[];
  const originalPassword='synthetic-original-password';
  const deps={
    projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',issuer:'http://localhost:18081',
    originalPassword,
    journeyOpen:async (...args)=>calls.push(['open',...args]),
    waitUntil:async (...args)=>calls.push(['wait',...args]),
    journeyScreenshot:async value=>calls.push(['shot',value]),
    evaluate:async expression=>{
      if(expression.includes('fields:'))return profile;
      if(expression==='!!document.querySelector(".pm-settings-form")')return false;
      if(expression.includes('f.requestSubmit'))submitted.push(expression);
      return true;
    },
  };
  await assert.rejects(runPasswordUpdate({...deps,projectName:'production'}),/isolated CI/);
  await assert.rejects(runPasswordUpdate({...deps,issuer:'https://remote.invalid'}),/local origins/);
  await assert.rejects(runPasswordUpdate({...deps,originalPassword:''}),/Missing disposable/);
  assert.deepEqual(calls,[]);
  await runPasswordUpdate(deps);
  assert.equal(submitted.length,4);
  const temporary=submitted[0].match(/p.value=("[^"]+");c.value/)[1];
  assert.ok(temporary!==JSON.stringify(originalPassword));
  assert.ok(submitted[1].includes('p.value='+temporary+';'));
  assert.ok(submitted[2].includes('p.value='+JSON.stringify(originalPassword)+';'));
  assert.ok(submitted[3].includes('p.value='+JSON.stringify(originalPassword)+';'));
  assert.deepEqual(calls.filter(c=>c[0]==='shot').map(c=>c[1]),['j00-account-password-relogin','j00-account-password-restored']);
  assert.equal(calls.filter(c=>c[0]==='wait'&&c[1]==='J00.2 fresh Keycloak sign-in form').length,2);
  await assert.rejects(runPasswordUpdate({...deps,evaluate:async expression=>{
    if(expression.includes('fields:'))return profile;
    if(expression.includes('f.requestSubmit'))throw new Error('sensitive browser diagnostic');
    return true;
  }}), /^J00.2 credential form could not be submitted$/);
});
