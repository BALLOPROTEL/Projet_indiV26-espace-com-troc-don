import assert from 'node:assert/strict';
import test from 'node:test';
import {expiryOrigins,withExpiryFixture,restorationAttributes,restoredAttributesMatch,parseAccessToken,createTokenObserver,runExpiryRefresh,runRefreshOutage,outagePassed,createCartRequestCounter,createRefreshOutageActions,runRevokedSession,revocationPassed,createRevocationActions} from './j242-expiry-refresh.mjs';

import {refreshExpiredSession} from '../apps/web/lib/session-refresh.ts';

const projectName='projet-indiv26-m6-ci',base='http://localhost:13001',gateway='http://127.0.0.1:13000',issuer='http://localhost:18081';
const origins={projectName,base,gateway,issuer};
const fixture={username:'demo-session-j242-unit',sub:'fixture-sub'};
const token=(iat,overrides={})=>'header.'+Buffer.from(JSON.stringify({iat,exp:iat+60,sub:fixture.sub,preferred_username:fixture.username,realm_access:{roles:['USER']},...overrides})).toString('base64url')+'.signature';

test('expiry target refuses remote origins, other project and ports',()=>{
  assert.equal(expiryOrigins(projectName,base,gateway,issuer),issuer+'/realms/projet-indiv26/protocol/openid-connect/token');
  assert.throws(()=>expiryOrigins('production',base,gateway,issuer));
  assert.throws(()=>expiryOrigins(projectName,base,gateway,'https://remote.example'));
  assert.throws(()=>expiryOrigins(projectName,base,gateway,'http://localhost:8081'));
});

test('accepts expected subject and duration only, no privileged role',()=>{
  assert.deepEqual(parseAccessToken(token(100),fixture),{iat:100,exp:160});
  assert.throws(()=>parseAccessToken('not-a-token',fixture));
  assert.throws(()=>parseAccessToken(token(100,{sub:'other'}),fixture));
  assert.throws(()=>parseAccessToken(token(100,{exp:159}),fixture));
  assert.throws(()=>parseAccessToken(token(100,{realm_access:{roles:['USER','ADMIN']}}),fixture));
});

test('observer reads only complete matching endpoint responses',async()=>{
  const endpoint=expiryOrigins(projectName,base,gateway,issuer),calls=[];
  const observer=createTokenObserver(endpoint,async(method,params)=>{calls.push({method,params});return {body:Buffer.from(JSON.stringify({access_token:token(100)})).toString('base64'),base64Encoded:true};});
  const response=(id,url,status=200)=>observer.observe({method:'Network.responseReceived',params:{requestId:id,response:{url,status}}});
  const complete=id=>observer.observe({method:'Network.loadingFinished',params:{requestId:id}});
  response('other',issuer+'/unrelated');complete('other');
  observer.observe({method:'Network.requestWillBeSent',params:{requestId:'expected',request:{url:endpoint,method:'POST',postData:'grant_type=authorization_code'}}});
  response('expected',endpoint);complete('expected');
  assert.equal(await observer.next('authorization_code'),token(100));
  assert.deepEqual(calls,[{method:'Network.getResponseBody',params:{requestId:'expected'}}]);
  response('refused',endpoint,400);complete('refused');
  await assert.rejects(observer.next('refresh_token'),/Unexpected token endpoint status/);
  assert.equal(calls.length,1);
});

function actions({refreshed=token(160),oldStatus=401}={}){
  const events=[],times=[100,161,161],tokens=[token(100),refreshed];
  return {events,args:{fixture,login:async()=>events.push('login'),nextToken:async()=>tokens.shift(),apiStatus:async value=>{events.push('api');return events.filter(x=>x==='api').length===3?oldStatus:200;},assertAuthenticated:async()=>events.push('ui'),now:()=>times.shift()??161}};
}
test('real expiry orchestration requires new token, live API and expired 401',async()=>{
  const {args,events}=actions();
  const report=await runExpiryRefresh(args);
  assert.equal(report.verdict,'PASS');
  assert.equal(report.expiredApi,401);
  assert.deepEqual(events,['login','api','ui','api','api','ui']);
  assert.ok(!JSON.stringify(report).includes(token(100)));
});
test('rejects premature renewal, same token and accepted expired JWT',async()=>{
  await assert.rejects(runExpiryRefresh(actions({refreshed:token(140)}).args),/natural expiry/);
  await assert.rejects(runExpiryRefresh(actions({refreshed:token(100)}).args),/natural expiry/);
  await assert.rejects(runExpiryRefresh(actions({oldStatus:200}).args),/Expired access token/);
});

function adminMock({deleteFails=false,restoreFails=false,sessions=1,staleSession=false,wrongIdentity=false}={}){
  const client={id:'11111111-1111-1111-1111-111111111111',clientId:'web',publicClient:true,attributes:{'pkce.code.challenge.method':'S256'}};
  const userId='22222222-2222-2222-2222-222222222222';
  const role={name:'USER',id:'role-user'};
  let current=structuredClone(client),user=null,userReads=0;
  const events=[];
  const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
  const empty=status=>new Response(null,{status});
  const fetchImpl=async(url,options)=>{
    const path=new URL(url).pathname,method=options.method;
    if(path.includes('/realms/master/'))return json({access_token:'synthetic-admin-token'});
    const p=path.replace('/admin/realms/projet-indiv26','');
    if(p==='/clients')return json([client]);
    if(p==='/clients/'+client.id){
      if(method==='GET')return json(current);
      const update=JSON.parse(options.body);
      if(restoreFails&&update.attributes['access.token.lifespan']==='')return empty(500);
      current={...current,...update,attributes:{...current.attributes,...update.attributes}};
      events.push('client-put');return empty(204);
    }
    if(p==='/users'&&method==='POST'){
      user={...JSON.parse(options.body),id:userId};events.push('user-created');
      return new Response(null,{status:201,headers:{location:issuer+'/admin/realms/projet-indiv26/users/'+userId}});
    }
    if(p==='/users/'+userId&&method==='GET'){
      userReads++;
      return json(wrongIdentity&&userReads>1?{...user,username:'other-user'}:user);
    }
    if(p==='/users/'+userId+'/sessions'&&method==='GET')return json(Array.from({length:sessions},(_,i)=>({id:'session-'+i})));
    if(p==='/users/'+userId+'/logout'&&method==='POST'){events.push('dedicated-logout');if(!staleSession)sessions=0;return empty(204);}
    if(p==='/roles/USER')return json(role);
    if(p.endsWith('/role-mappings/realm')){assert.deepEqual(JSON.parse(options.body),[role]);return empty(204);}
    if(p==='/users/'+userId&&method==='DELETE'){if(deleteFails)return empty(500);user=null;events.push('user-deleted');return empty(204);}
    throw Error('Unexpected mocked admin operation');
  };
  return {fetchImpl,exec:()=>({status:0,stdout:'synthetic-credential\n'}),events,get current(){return current;},get user(){return user;},original:client};
}
test('temporary fixture restores web client and deletes only dedicated user',async()=>{
  const m=adminMock();
  const result=await withExpiryFixture({...origins,fetchImpl:m.fetchImpl,exec:m.exec,run:async f=>{
    assert.equal(m.current.attributes['access.token.lifespan'],'60');
    assert.match(f.username,/^demo-session-j242-/);
    assert.ok(f.credential.length>14);
    return 'done';
  }});
  assert.equal(result,'done');
  assert.ok(restoredAttributesMatch(m.original.attributes,m.current.attributes));
  assert.equal(m.current.attributes['access.token.lifespan'],'');
  assert.equal(m.user,null);
  assert.deepEqual(m.events,['client-put','user-created','user-deleted','client-put']);
});
test('restores isolated fixture even after test failure',async()=>{
  const m=adminMock();
  await assert.rejects(withExpiryFixture({...origins,fetchImpl:m.fetchImpl,exec:m.exec,run:async()=>{throw Error('test failed');}}),/test failed/);
  assert.ok(restoredAttributesMatch(m.original.attributes,m.current.attributes));
  assert.equal(m.current.attributes['access.token.lifespan'],'');
  assert.equal(m.user,null);
});

test('restore explicit override and compare attributes independent of key order',()=>{
  const original={'pkce.code.challenge.method':'S256','access.token.lifespan':'300'};
  assert.deepEqual(restorationAttributes(original),original);
  assert.ok(restoredAttributesMatch(original,{'access.token.lifespan':'300','pkce.code.challenge.method':'S256'}));
  assert.ok(restoredAttributesMatch({'pkce.code.challenge.method':'S256'},{'access.token.lifespan':'','pkce.code.challenge.method':'S256'}));
  assert.ok(!restoredAttributesMatch(original,{'access.token.lifespan':'60','pkce.code.challenge.method':'S256'}));
  assert.ok(!restoredAttributesMatch(original,{'access.token.lifespan':'300','pkce.code.challenge.method':'plain'}));
});

test('attempts client restoration even when user deletion fails',async()=>{
  const m=adminMock({deleteFails:true});
  await assert.rejects(withExpiryFixture({...origins,fetchImpl:m.fetchImpl,exec:m.exec,run:async()=> 'done'}),/Isolated Keycloak admin operation DELETE/);
  assert.ok(restoredAttributesMatch(m.original.attributes,m.current.attributes));
});
test('preserves original failure and both independent cleanup failures',async()=>{
  const m=adminMock({deleteFails:true,restoreFails:true});
  const original=new Error('original scenario failure');
  await assert.rejects(withExpiryFixture({...origins,fetchImpl:m.fetchImpl,exec:m.exec,run:async()=>{throw original;}}),error=>{
    assert.ok(error instanceof AggregateError);
    assert.equal(error.errors.length,3);
    assert.equal(error.errors[0],original);
    assert.match(error.errors[1].message,/DELETE/);
    assert.match(error.errors[2].message,/PUT/);
    return true;
  });
});

test('observer recognizes a blocked refresh grant and ignores unrelated failures',async()=>{
  const endpoint=expiryOrigins(projectName,base,gateway,issuer);
  const observer=createTokenObserver(endpoint,async()=>{throw Error('No response body expected');});
  observer.observe({method:'Network.loadingFailed',params:{requestId:'unrelated',blockedReason:'inspector'}});
  observer.observe({method:'Network.requestWillBeSent',params:{requestId:'refresh',request:{url:endpoint,method:'POST',postData:'grant_type=refresh_token'}}});
  observer.observe({method:'Network.loadingFailed',params:{requestId:'refresh',blockedReason:'inspector'}});
  await observer.nextBlockedRefresh();
  observer.observe({method:'Network.requestWillBeSent',params:{requestId:'other',request:{url:endpoint,method:'POST',postData:'grant_type=authorization_code'}}});
  observer.observe({method:'Network.loadingFailed',params:{requestId:'other',blockedReason:'inspector'}});
  await assert.rejects(observer.nextBlockedRefresh(),/Expected targeted blocked refresh grant/);
});

function outageActions({unhandled=0,cartRequests=0,safe=true,recovered=true,cart200=true,sameDocument=true,blockedFails=false,oldStatus=401}={}){
  const events=[];
  let clock=101;
  return {events,args:{
    fixture,old:token(100),now:()=>clock,pause:async()=>{},
    apiStatus:async value=>{events.push('api');return events.filter(e=>e==='api').length===2?oldStatus:200;},
    network:{block:async()=>events.push('block'),clear:async()=>events.push('clear')},
    waitBlocked:async()=>{events.push('blocked');if(blockedFails)throw Error('no blocked refresh');clock=161;},
    inspectFailure:async()=>({unhandledRejections:unhandled}),
    readDuringOutage:async()=>({cartRequests,safe}),
    recover:async()=>events.push('recover'),
    nextToken:async grant=>{assert.equal(grant,'refresh_token');return token(161);},
    inspectAfter:async()=>({recovered,cart200,sameDocument,unhandledRejections:unhandled}),
  }};
}
test('outage requires expired 401, actual renewed access, safe UI and same-document recovery',async()=>{
  const {args,events}=outageActions();
  const report=await runRefreshOutage(args);
  assert.equal(report.verdict,'PASS');
  assert.ok(outagePassed(report));
  assert.deepEqual(events,['api','block','blocked','api','clear','recover','api']);
  assert.ok(!JSON.stringify(report).includes(token(100)));
});
test('recovery cannot hide unhandled rejection, protected request, false success or new document',async()=>{
  for(const options of [{unhandled:1},{cartRequests:1},{safe:false},{recovered:false},{cart200:false},{sameDocument:false}]){
    const report=await runRefreshOutage(outageActions(options).args);
    assert.equal(report.verdict,'FAIL');
    assert.ok(!outagePassed(report));
  }
});
test('outage cleanup is mandatory if blocked refresh or expired JWT check fails',async()=>{
  for(const options of [{blockedFails:true},{oldStatus:200}]){
    const {args,events}=outageActions(options);
    await assert.rejects(runRefreshOutage(args));
    assert.equal(events.at(-1),'clear');
    assert.ok(!events.includes('recover'));
  }
});

test('automatic refresh settles both success and transient rejection without clearing session',async()=>{
  for(const outcome of [true,false,'reject']){
    const calls=[];
    const adapter={updateToken:async min=>{calls.push(min);if(outcome==='reject')throw Error('network unavailable');return outcome;}};
    await refreshExpiredSession(adapter,()=>calls.push('sync'));
    assert.deepEqual(calls,[30,'sync']);
  }
});
test('automatic refresh synchronizes identity after SDK clears an invalid session',async()=>{
  const adapter={authenticated:true,updateToken:async()=>{adapter.authenticated=false;throw Error('invalid grant');}};
  let observed=true;
  await refreshExpiredSession(adapter,()=>{observed=adapter.authenticated;});
  assert.equal(observed,false);
});
test('cart request counter observes only exact protected GETs during its active window',()=>{
  const counter=createCartRequestCounter(base,gateway);
  const event=(url,method='GET')=>({method:'Network.requestWillBeSent',params:{request:{url,method}}});
  counter.observe(event(base+'/api/cart'));assert.equal(counter.value(),null);
  counter.start();
  for(const message of [event(base+'/api/cart'),event(gateway+'/api/cart'),event(base+'/api/cart','POST'),event(base+'/api/cart/items'),event(issuer+'/api/cart'),{method:'Other'}])counter.observe(message);
  assert.equal(counter.value(),2);
  counter.stop();counter.observe(event(base+'/api/cart'));assert.equal(counter.value(),null);
});
test('outage adapters enforce exact endpoint, same-document navigation and authenticated cart evidence',async()=>{
  const counter=createCartRequestCounter(base,gateway),endpoint=expiryOrigins(projectName,base,gateway,issuer);
  const commands=[],waits=[],expressions=[],apiResponses=[{path:'/api/cart',status:200}];
  let safe=true,count=0,clicked=true,document=12345;
  const evaluate=async expression=>{
    expressions.push(expression);
    if(expression==='performance.timeOrigin')return document;
    if(expression==='window.__j242Unhandled')return count;
    if(expression.includes('const a=document.querySelector'))return clicked;
    if(expression.includes('Panier indisponible')&&expression.includes('&&!'))return safe;
    return true;
  };
  const make=()=>createRefreshOutageActions({base,endpoint,counter,apiResponses,evaluate,command:async(method,params)=>commands.push([method,params]),waitUntil:async(label,predicate,attempts)=>waits.push({label,predicate,attempts}),pause:async()=>{}});
  const actions=await make();
  assert.ok(expressions.some(e=>e.includes('addEventListener("unhandledrejection"')));
  await actions.network.block();assert.equal(counter.value(),0);
  assert.deepEqual(await actions.inspectFailure(),{unhandledRejections:0});
  assert.deepEqual(await actions.readDuringOutage(),{safe:true,cartRequests:0});
  await actions.network.clear();
  assert.deepEqual(commands,[['Network.setBlockedURLs',{urls:[endpoint]}],['Network.setBlockedURLs',{urls:[]}]]);
  await actions.recover();assert.equal(counter.value(),null);
  assert.deepEqual(await actions.inspectAfter(),{recovered:true,cart200:false,sameDocument:true,unhandledRejections:0});
  apiResponses.push({path:'/api/cart',status:401},{path:'/api/cart',status:200});
  assert.equal((await actions.inspectAfter()).cart200,true);
  assert.ok(waits.every(w=>w.predicate.includes('performance.timeOrigin===12345')&&w.attempts===120));
  assert.ok(expressions.some(e=>e.includes('.pm-header .pm-brand')));
  assert.ok(expressions.some(e=>e.includes('.pm-account-menu summary')));
  safe=false;assert.equal((await actions.readDuringOutage()).safe,false);
  count=-1;await assert.rejects(actions.inspectFailure(),/Missing J242 rejection counter/);
  clicked=false;await assert.rejects(actions.recover(),/expected header link/);
  document=0;await assert.rejects(make(),/Expected current browser document/);
});

test('revocation targets only the dedicated fixture and verifies server session removal',async()=>{
  const m=adminMock();
  const report=await withExpiryFixture({...origins,fetchImpl:m.fetchImpl,exec:m.exec,run:f=>f.revoke()});
  assert.deepEqual(report,{sessionsBefore:1,sessionsAfter:0});
  assert.deepEqual(m.events,['client-put','user-created','dedicated-logout','user-deleted','client-put']);
});
test('revocation refuses unexpected session count or identity and verifies cleanup',async()=>{
  for(const options of [{sessions:2},{wrongIdentity:true},{staleSession:true}]){
    const m=adminMock(options);
    const expected=options.wrongIdentity?/Revocation must target the dedicated fixture/:options.staleSession?/Dedicated session still active/:/Expected one dedicated active session/;
    await assert.rejects(withExpiryFixture({...origins,fetchImpl:m.fetchImpl,exec:m.exec,run:f=>f.revoke()}),expected);
    assert.equal(m.events.includes('dedicated-logout'),Boolean(options.staleSession));
    assert.equal(m.user,null);
    assert.ok(restoredAttributesMatch(m.original.attributes,m.current.attributes));
  }
});
test('response-stage capture verifies actual invalid_grant and resumes every original response unchanged',async()=>{
  const endpoint=expiryOrigins(projectName,base,gateway,issuer);
  const calls=[];
  let body={error:'invalid_grant',error_description:'synthetic only'};
  const observer=createTokenObserver(endpoint,async(method,params)=>{
    calls.push({method,params});
    if(method==='Fetch.getResponseBody')return {body:JSON.stringify(body)};
    return {};
  },{pause:()=>new Promise(setImmediate),maxPolls:4});
  const queue=(id,status=400,grant='refresh_token')=>{
    observer.observe({method:'Fetch.requestPaused',params:{requestId:id,responseStatusCode:status,request:{url:endpoint,method:'POST',postData:'grant_type='+grant}}});
  };
  await observer.beginRefusalObservation();
  assert.deepEqual(calls[0],{method:'Fetch.enable',params:{patterns:[{urlPattern:endpoint,requestStage:'Response'}]}});
  queue('refused');
  assert.deepEqual(await observer.nextRefusedRefresh(),{status:400,error:'invalid_grant'});
  await observer.endRefusalObservation();
  assert.deepEqual(calls.slice(1).map(c=>c.method),['Fetch.getResponseBody','Fetch.continueResponse','Fetch.disable']);
  assert.deepEqual(calls[2].params,{requestId:'refused'});
  for(const entry of [{id:'wrong-status',status:200,match:/Unexpected refused refresh status/},{id:'wrong-grant',grant:'authorization_code',match:/Timed out/},{id:'temporary',body:{error:'temporarily_unavailable'},match:/Expected invalid_grant/},{id:'issued',body:{error:'invalid_grant',access_token:'unexpected'},match:/Expected invalid_grant/}]){
    body=entry.body??{error:'invalid_grant'};
    await observer.beginRefusalObservation();
    queue(entry.id,entry.status??400,entry.grant??'refresh_token');
    await assert.rejects(observer.nextRefusedRefresh(),entry.match);
    await observer.endRefusalObservation();
    assert.ok(calls.some(c=>c.method==='Fetch.continueResponse'&&c.params.requestId===entry.id));
  }
  assert.ok(calls.every(c=>!['Fetch.fulfillRequest','Fetch.failRequest'].includes(c.method)));
});
function revokedActions({sessionsBefore=1,sessionsAfter=0,refreshStatus=400,refreshError='invalid_grant',expiredApi=401,anonymousApi=401,adminApi=403,reloginApi=200,anonymousHeader=true,protectedUiDenied=true,staleIdentityHidden=true,unhandledRejections=0,recovered=true,cart200=true,freshToken=token(161)}={}){
  const events=[];
  let clock=101;
  let calls=0;
  return {events,args:{
    fixture:{...fixture,revoke:async()=>{events.push('revoke');return {sessionsBefore,sessionsAfter};}},
    old:token(100),now:()=>clock,pause:async()=>{},
    apiStatus:async()=>{events.push('api');return [200,expiredApi,reloginApi][calls++];},
    anonymousApiStatus:async()=>anonymousApi,
    adminApiStatus:async()=>adminApi,
    waitRefusal:async()=>{events.push('refused');clock=161;return {status:refreshStatus,error:refreshError};},
    inspectRevoked:async()=>({anonymousHeader,protectedUiDenied,staleIdentityHidden,unhandledRejections}),
    relogin:async()=>events.push('interactive-login'),
    nextToken:async grant=>{assert.equal(grant,'authorization_code');return freshToken;},
    inspectRelogin:async()=>({recovered,cart200}),
  }};
}
test('real revocation orchestration requires server refusal, API denial and a new interactive login',async()=>{
  const {args,events}=revokedActions();
  const report=await runRevokedSession(args);
  assert.equal(report.verdict,'PASS');
  assert.ok(revocationPassed(report));
  assert.deepEqual(events,['api','revoke','refused','api','interactive-login','api']);
  assert.ok(!JSON.stringify(report).includes(token(100)));
});
test('revocation rejects missing server revocation, invalid denial or privilege escalation',async()=>{
  for(const options of [{sessionsBefore:2},{sessionsAfter:1},{refreshStatus:200},{refreshError:'temporarily_unavailable'},{expiredApi:200},{anonymousApi:200},{adminApi:200},{reloginApi:401},{freshToken:token(100)}]){
    await assert.rejects(runRevokedSession(revokedActions(options).args));
  }
});
test('revocation verdict rejects stale identity, unsafe UI, unhandled rejection or missing cart recovery',async()=>{
  for(const options of [{anonymousHeader:false},{protectedUiDenied:false},{staleIdentityHidden:false},{unhandledRejections:1},{recovered:false},{cart200:false}]){
    const report=await runRevokedSession(revokedActions(options).args);
    assert.equal(report.verdict,'FAIL');
    assert.ok(!revocationPassed(report));
  }
});
test('revocation browser adapter checks same-document anonymous gate and fresh authenticated cart response',async()=>{
  const expressions=[],waits=[],apiResponses=[{path:'/api/cart',status:200}];
  let doc=12345,logins=0;
  const make=()=>createRevocationActions({base,apiResponses,evaluate:async expression=>{
    expressions.push(expression);
    if(expression==='performance.timeOrigin')return doc;
    if(expression==='window.__j242Unhandled')return 0;
    return true;
  },waitUntil:async(label,predicate,attempts)=>waits.push({label,predicate,attempts}),login:async()=>logins++});
  const actions=await make();
  assert.deepEqual(await actions.inspectRevoked(),{anonymousHeader:true,protectedUiDenied:true,staleIdentityHidden:true,unhandledRejections:0});
  assert.ok(waits[0].predicate.includes('performance.timeOrigin===12345'));
  assert.ok(waits[0].predicate.includes('.pm-header__login'));
  assert.ok(expressions.some(e=>e.includes('!document.body.innerText.includes("Session Fixture")')));
  await actions.relogin();assert.equal(logins,1);
  assert.deepEqual(await actions.inspectRelogin(),{recovered:true,cart200:false});
  apiResponses.push({path:'/api/cart',status:200});assert.equal((await actions.inspectRelogin()).cart200,true);
  doc=0;await assert.rejects(make(),/Expected current document before revocation/);
});

test('refusal diagnostics distinguish no refresh from a CORS-hidden response and ignore prior failures',async()=>{
  const endpoint=expiryOrigins(projectName,base,gateway,issuer);
  const observer=createTokenObserver(endpoint,async(method)=>{assert.notEqual(method,'Fetch.getResponseBody');return {};},{pause:async()=>{},maxPolls:1});
  await observer.beginRefusalObservation();
  await assert.rejects(observer.nextRefusedRefresh(),/"attempts":0,"httpStatus":null,"failed":false,"cors":false/);
  const request=id=>observer.observe({method:'Network.requestWillBeSent',params:{requestId:id,request:{url:endpoint,method:'POST',postData:'grant_type=refresh_token'}}});
  request('previous');
  await observer.endRefusalObservation();
  await observer.beginRefusalObservation();
  observer.observe({method:'Network.loadingFailed',params:{requestId:'previous',blockedReason:'inspector'}});
  request('current');
  observer.observe({method:'Network.loadingFailed',params:{requestId:'current',corsErrorStatus:{corsError:'MissingAllowOriginHeader'}}});
  observer.observe({method:'Network.responseReceivedExtraInfo',params:{requestId:'current',statusCode:400}});
  await assert.rejects(observer.nextRefusedRefresh(),/"attempts":1,"httpStatus":400,"failed":true,"cors":true/);
  await observer.endRefusalObservation();
});
test('refusal capture requires actual response body and excludes the refused Network response from next login',async()=>{
  const endpoint=expiryOrigins(projectName,base,gateway,issuer);
  const calls=[];
  const observer=createTokenObserver(endpoint,async(method,params)=>{
    calls.push({method,params});
    if(method==='Fetch.getResponseBody')return {base64Encoded:true,body:Buffer.from(JSON.stringify({error:'invalid_grant'})).toString('base64')};
    if(method==='Network.getResponseBody')return {body:JSON.stringify({access_token:'fresh-token'})};
    return {};
  },{pause:()=>new Promise(setImmediate),maxPolls:4});
  await observer.beginRefusalObservation();
  observer.observe({method:'Network.requestWillBeSent',params:{requestId:'current',request:{url:endpoint,method:'POST',postData:'grant_type=refresh_token'}}});
  observer.observe({method:'Network.responseReceivedExtraInfo',params:{requestId:'current',statusCode:400}});
  await assert.rejects(observer.nextRefusedRefresh(),/Timed out/);
  observer.observe({method:'Fetch.requestPaused',params:{requestId:'paused',networkId:'current',responseStatusCode:400,request:{url:endpoint,method:'POST'}}});
  assert.deepEqual(await observer.nextRefusedRefresh(),{status:400,error:'invalid_grant'});
  await observer.endRefusalObservation();
  observer.observe({method:'Network.responseReceived',params:{requestId:'current',response:{url:endpoint,status:400}}});
  observer.observe({method:'Network.loadingFinished',params:{requestId:'current'}});
  observer.observe({method:'Network.requestWillBeSent',params:{requestId:'login',request:{url:endpoint,method:'POST',postData:'grant_type=authorization_code'}}});
  observer.observe({method:'Network.responseReceived',params:{requestId:'login',response:{url:endpoint,status:200}}});
  observer.observe({method:'Network.loadingFinished',params:{requestId:'login'}});
  assert.equal(await observer.next('authorization_code'),'fresh-token');
  assert.equal(calls.find(c=>c.method==='Network.getResponseBody').params.requestId,'login');
  await assert.rejects(observer.nextRefusedRefresh(),/Refusal capture must be armed/);
});
test('capture releases original response when reading fails and never exposes raw response data',async()=>{
  const endpoint=expiryOrigins(projectName,base,gateway,issuer);
  const calls=[];
  const observer=createTokenObserver(endpoint,async(method,params)=>{
    calls.push({method,params});
    if(method==='Fetch.getResponseBody')throw Error('sensitive raw data');
    return {};
  },{pause:()=>new Promise(setImmediate),maxPolls:4});
  await observer.beginRefusalObservation();
  observer.observe({method:'Fetch.requestPaused',params:{requestId:'failed',responseStatusCode:400,request:{url:endpoint,method:'POST',postData:'grant_type=refresh_token'}}});
  await assert.rejects(observer.nextRefusedRefresh(),error=>error.message==='Unable to read actual refused refresh response');
  await observer.endRefusalObservation();
  assert.ok(calls.some(c=>c.method==='Fetch.continueResponse'&&c.params.requestId==='failed'));
  assert.equal(calls.at(-1).method,'Fetch.disable');
});
