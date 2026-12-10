import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {spawnSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {accountMenuReady,anonymousHeaderReady} from './m9-session-state.mjs';
import {assertShopTarget} from './j00-shop-catalog.mjs';

export const lifespan=60;
const lifespanKey='access.token.lifespan';

// Keycloak updates attributes by key. Empty lifespan means inheritance from
// the realm, so explicitly reset it when there was no original override.
export function restorationAttributes(original={}){
  return {...original,[lifespanKey]:original[lifespanKey]??''};
}

export function restoredAttributesMatch(original={},actual={}){
  const normalize=attributes=>{
    const copy={...attributes};
    if(copy[lifespanKey]==null||copy[lifespanKey]==='')delete copy[lifespanKey];
    return copy;
  };
  return isDeepStrictEqual(normalize(original),normalize(actual));
}

export function expiryOrigins(projectName,base,gateway,issuer){
  for(const origin of [base,gateway,issuer])assertShopTarget(projectName,origin);
  const ports=[base,gateway,issuer].map(origin=>new URL(origin).port);
  assert.deepEqual(ports,['13001','13000','18081'],'Expiry fixture requires isolated CI ports');
  return new URL('/realms/projet-indiv26/protocol/openid-connect/token',issuer).href;
}

// Only the disposable realm's public web client is modified. Credentials and
// tokens stay in memory; failure messages never include response bodies.
export async function withExpiryFixture({projectName,base,gateway,issuer,run,fetchImpl=fetch,exec=spawnSync}){
  expiryOrigins(projectName,base,gateway,issuer);
  const result=exec('/usr/bin/docker',['--host','unix:///var/run/docker.sock','compose','--project-name',projectName,'-f','compose.yaml','exec','-T','keycloak','printenv','KC_BOOTSTRAP_ADMIN_PASSWORD'],{encoding:'utf8',timeout:15000,env:{...process.env,DOCKER_HOST:'unix:///var/run/docker.sock',DOCKER_CONTEXT:''}});
  assert.equal(result.status,0,'Isolated Keycloak admin credential unavailable');
  const password=result.stdout.trim();
  assert.ok(password.length>0,'Missing isolated admin credential');
  async function adminToken(){
    const login=await fetchImpl(issuer+'/realms/master/protocol/openid-connect/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'password',client_id:'admin-cli',username:'admin',password})});
    assert.equal(login.status,200,'Isolated realm admin login');
    const admin=(await login.json()).access_token;
    assert.ok(typeof admin==='string'&&admin.length>0,'Missing isolated admin token');
    return admin;
  }
  async function request(path,status,method='GET',body){
    const admin=await adminToken();
    const response=await fetchImpl(issuer+'/admin/realms/projet-indiv26'+path,{method,redirect:'error',signal:AbortSignal.timeout(12000),headers:{authorization:'Bearer '+admin,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    assert.equal(response.status,status,'Isolated Keycloak admin operation '+method+' '+path);
    return response;
  }
  const clients=await (await request('/clients?clientId=web',200)).json();
  assert.ok(clients.length===1&&clients[0].clientId==='web'&&clients[0].publicClient===true,'Expected one public web client');
  const clientId=clients[0].id;
  assert.match(clientId,/^[a-f0-9-]{36}$/i);
  const path='/clients/'+clientId;
  const original=await (await request(path,200)).json();
  const attributes={...original.attributes,'access.token.lifespan':String(lifespan)};
  const username='demo-session-j242-'+randomUUID();
  const credential='J242a!'+randomUUID();
  let userPath;
  let report;
  const errors=[];
  try{
    await request(path,204,'PUT',{...original,attributes});
    const updated=await (await request(path,200)).json();
    assert.equal(updated.attributes?.['access.token.lifespan'],String(lifespan),'Client test duration not applied');
    const created=await request('/users',201,'POST',{username,enabled:true,emailVerified:true,email:username+'@example.invalid',firstName:'Session',lastName:'Fixture',credentials:[{type:'password',value:credential,temporary:false}]});
    const id=new URL(created.headers.get('location'),issuer).pathname.split('/').at(-1);
    assert.match(id,/^[a-f0-9-]{36}$/i);
    userPath='/users/'+id;
    const user=await (await request(userPath,200)).json();
    assert.ok(user.username===username&&user.id===id,'Unexpected synthetic identity');
    const role=await (await request('/roles/USER',200)).json();
    assert.equal(role.name,'USER');
    await request(userPath+'/role-mappings/realm',204,'POST',[role]);
    const revoke=async()=>{
      const current=await (await request(userPath,200)).json();
      assert.ok(current.id===id&&current.username===username,'Revocation must target the dedicated fixture');
      const before=await (await request(userPath+'/sessions',200)).json();
      assert.ok(Array.isArray(before)&&before.length===1,'Expected one dedicated active session');
      await request(userPath+'/logout',204,'POST');
      const after=await (await request(userPath+'/sessions',200)).json();
      assert.ok(Array.isArray(after)&&after.length===0,'Dedicated session still active after revocation');
      return {sessionsBefore:before.length,sessionsAfter:after.length};
    };
    report=await run({username,credential,sub:id,revoke});
  }catch(error){
    errors.push(error);
  }
  // Always attempt both cleanup operations, even when the scenario or the
  // first cleanup fails. Propagate failures only after all attempts.
  try{
    if(userPath)await request(userPath,204,'DELETE');
  }catch(error){
    errors.push(error);
  }
  try{
    await request(path,204,'PUT',{...original,attributes:restorationAttributes(original.attributes)});
    const restored=await (await request(path,200)).json();
    assert.ok(restoredAttributesMatch(original.attributes,restored.attributes),'Original effective client attributes not restored');
  }catch(error){
    errors.push(error);
  }
  if(errors.length>1)throw new AggregateError(errors,'Keycloak scenario or cleanup operations failed');
  if(errors.length===1)throw errors[0];
  return report;
}

export function parseAccessToken(token,fixture){
  assert.ok(typeof token==='string'&&token.split('.').length===3,'Missing real access JWT');
  const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));
  assert.ok(claims.sub===fixture.sub&&claims.preferred_username===fixture.username,'Unexpected access token subject');
  assert.ok(claims.realm_access?.roles?.includes('USER')&&!claims.realm_access.roles.includes('ADMIN')&&!claims.realm_access.roles.includes('MODERATOR'),'Unexpected fixture privileges');
  assert.ok(Number.isInteger(claims.iat)&&Number.isInteger(claims.exp)&&claims.exp-claims.iat===lifespan,'Unexpected access token lifespan');
  return {exp:claims.exp,iat:claims.iat};
}

// Read only the grant_type from the matching request in memory; never retain
// credentials or raw request bodies. Response tokens are never serialized.
export function createTokenObserver(endpoint,command,{pause=sleep,maxPolls=240}={}){
  const grants=new Map();
  const responses=new Map();
  const ready=[];
  const failed=[];
  let refusalWindow=null;
  const refusalIds=new Set();
  const pausedTasks=new Set();
  let capturedRefusal;
  let captureError;
  let captureEnabled=false;
  async function beginRefusalObservation(){
    refusalIds.clear();
    capturedRefusal=undefined;
    captureError=undefined;
    refusalWindow={attempts:0,httpStatus:null,failed:false,cors:false};
    await command('Fetch.enable',{patterns:[{urlPattern:endpoint,requestStage:'Response'}]});
    captureEnabled=true;
  }
  async function capturePausedResponse(params){
    const requestId=params.requestId;
    let result;
    let error;
    try{
      const request=params.request;
      const grant=new URLSearchParams(request?.postData??'').get('grant_type');
      if(request?.url===endpoint&&request.method==='POST'&&(grant==='refresh_token'||(!grant&&refusalIds.has(params.networkId)))){
        if(params.networkId)refusalIds.add(params.networkId);
        assert.equal(params.responseStatusCode,400,'Unexpected refused refresh status');
        const body=await command('Fetch.getResponseBody',{requestId});
        const data=JSON.parse(body.base64Encoded?Buffer.from(body.body,'base64').toString('utf8'):body.body);
        assert.ok(data.error==='invalid_grant'&&!data.access_token&&!data.refresh_token,'Expected invalid_grant without issued tokens');
        result={status:400,error:'invalid_grant'};
      }
    }catch(cause){
      error=cause instanceof assert.AssertionError?cause.message:'Unable to read actual refused refresh response';
    }
    try{
      // Do not fulfill or rewrite the response. Resume the original bytes.
      await command(params.responseStatusCode?'Fetch.continueResponse':'Fetch.continueRequest',{requestId});
    }catch{
      error='Unable to resume original token response';
    }
    if(error)captureError=error;
    else if(result)capturedRefusal=result;
  }
  async function endRefusalObservation(){
    await Promise.all(pausedTasks);
    if(captureEnabled){
      await command('Fetch.disable');
      captureEnabled=false;
    }
    refusalWindow=null;
  }
  function observe(message){
    if(message.method==='Fetch.requestPaused'&&refusalWindow){
      const task=capturePausedResponse(message.params);
      pausedTasks.add(task);
      void task.then(()=>pausedTasks.delete(task));
      return;
    }
    if(message.method==='Network.requestWillBeSent'&&message.params?.request?.url===endpoint&&message.params.request.method==='POST'){
      const grant=new URLSearchParams(message.params.request.postData??'').get('grant_type');
      grants.set(message.params.requestId,grant==='authorization_code'||grant==='refresh_token'?grant:null);
      if(refusalWindow&&grant==='refresh_token'){
        refusalIds.add(message.params.requestId);
        refusalWindow.attempts++;
      }
    }
    if(message.method==='Network.responseReceived'&&message.params?.response?.url===endpoint){
      responses.set(message.params.requestId,message.params.response.status);
      if(refusalWindow&&refusalIds.has(message.params.requestId))refusalWindow.httpStatus=message.params.response.status;
    }
    if(message.method==='Network.responseReceivedExtraInfo'&&refusalWindow&&refusalIds.has(message.params.requestId)){
      refusalWindow.httpStatus=message.params.statusCode;
    }
    if(message.method==='Network.loadingFailed'&&grants.has(message.params.requestId)){
      const id=message.params.requestId;
      failed.push({grant:grants.get(id),blocked:Boolean(message.params.blockedReason)});
      if(refusalWindow&&refusalIds.has(id)){
        refusalWindow.failed=true;
        refusalWindow.cors=Boolean(message.params.corsErrorStatus);
      }
      grants.delete(id);
      responses.delete(id);
    }
    if(message.method==='Network.loadingFinished'&&responses.has(message.params.requestId)){
      const id=message.params.requestId;
      if(!refusalIds.has(id))ready.push({id,status:responses.get(id),grant:grants.get(id)});
      grants.delete(id);
      responses.delete(id);
    }
  }
  async function nextResponse(expectedGrant,expectedStatus){
    for(let i=0;i<maxPolls;i++){
      const item=ready.shift();
      if(item){
        assert.equal(item.status,expectedStatus,'Unexpected token endpoint status');
        assert.ok(item.grant===expectedGrant,'Unexpected Keycloak token grant type');
        const result=await command('Network.getResponseBody',{requestId:item.id});
        return JSON.parse(result.base64Encoded?Buffer.from(result.body,'base64').toString('utf8'):result.body);
      }
      await pause(500);
    }
    const diagnostic=refusalWindow?JSON.stringify(refusalWindow):'not observing revocation';
    throw new Error('Timed out waiting for real Keycloak token response; '+diagnostic);
  }
  async function next(expectedGrant){
    const data=await nextResponse(expectedGrant,200);
    assert.ok(typeof data.access_token==='string','Missing access token in real response');
    return data.access_token;
  }
  async function nextRefusedRefresh(){
    assert.ok(captureEnabled,'Refusal capture must be armed');
    for(let i=0;i<maxPolls;i++){
      if(captureError)throw new Error(captureError);
      if(capturedRefusal)return capturedRefusal;
      await pause(500);
    }
    const diagnostic=JSON.stringify(refusalWindow);
    throw new Error('Timed out waiting for real Keycloak refusal body; '+diagnostic);
  }
  async function nextBlockedRefresh(){
    for(let i=0;i<maxPolls;i++){
      const item=failed.shift();
      if(item){
        assert.ok(item.grant==='refresh_token'&&item.blocked,'Expected targeted blocked refresh grant');
        return;
      }
      await pause(500);
    }
    throw new Error('Timed out waiting for blocked Keycloak refresh');
  }
  return {observe,next,nextBlockedRefresh,nextRefusedRefresh,beginRefusalObservation,endRefusalObservation};
}

export async function runExpiryRefresh({fixture,login,nextToken,apiStatus,assertAuthenticated,now=()=>Math.floor(Date.now()/1000)}){
  await login(fixture);
  const old=await nextToken('authorization_code');
  const initial=parseAccessToken(old,fixture);
  assert.ok(initial.exp>now(),'Initial token already expired');
  assert.equal(await apiStatus(old),200,'Initial authenticated API access');
  await assertAuthenticated();
  // No getToken call or navigation here: wait for Keycloak's natural timer.
  const refreshed=await nextToken('refresh_token');
  const renewed=parseAccessToken(refreshed,fixture);
  assert.ok(refreshed!==old&&renewed.exp>initial.exp&&renewed.iat>=initial.exp-2,'Expected natural expiry and a new access token');
  assert.ok(now()>=initial.exp-2,'Refresh happened before natural expiry');
  assert.equal(await apiStatus(refreshed),200,'Refreshed authenticated API access');
  for(let i=0;i<8&&now()<=initial.exp;i++)await sleep(500);
  assert.ok(now()>initial.exp,'Expired-token check must be after expiration');
  assert.equal(await apiStatus(old),401,'Expired access token must be rejected');
  await assertAuthenticated();
  console.log('[J242-A] Token expiry and renewal assertions passed; fixture cleanup pending');
  return {initialLifespan:initial.exp-initial.iat,renewedLifespan:renewed.exp-renewed.iat,expiryReached:true,identityPreserved:true,initialApi:200,refreshedApi:200,expiredApi:401,verdict:'PASS'};
}

/** A temporary endpoint outage is not an invalid_grant response. Observe
 * the automatic rejection first, then a protected read and a real retry.
 * Return observations before enforcing the regression gate in the caller. */
export async function runRefreshOutage({fixture,old,apiStatus,network,waitBlocked,inspectFailure,readDuringOutage,recover,nextToken,inspectAfter,now=()=>Math.floor(Date.now()/1000),pause=sleep}){
  const initial=parseAccessToken(old,fixture);
  assert.ok(initial.exp>now(),'B requires a still-valid renewed access token');
  assert.equal(await apiStatus(old),200,'B initial protected API access');
  let during;
  let failure;
  await network.block();
  try{
    await waitBlocked();
    for(let i=0;i<8&&now()<=initial.exp;i++)await pause(500);
    assert.ok(now()>initial.exp,'B must observe actual expiry');
    assert.equal(await apiStatus(old),401,'B expired access token must be rejected');
    failure=await inspectFailure();
    during=await readDuringOutage();
  }finally{
    await network.clear();
  }
  await recover();
  const renewed=await nextToken('refresh_token');
  const claims=parseAccessToken(renewed,fixture);
  assert.ok(renewed!==old&&claims.exp>initial.exp,'B recovery requires real renewed token');
  assert.equal(await apiStatus(renewed),200,'B renewed protected API access');
  const after=await inspectAfter();
  const report={blockedRefresh:true,expiredApi:401,recoveredApi:200,identityPreserved:true,unhandledRejections:failure.unhandledRejections,blockedCartRequests:during.cartRequests,blockedUiSafe:during.safe,recoveredUi:after.recovered,recoveredCart200:after.cart200,sameDocument:after.sameDocument,totalUnhandledRejections:after.unhandledRejections};
  return {...report,verdict:outagePassed(report)?'PASS':'FAIL'};
}

export function outagePassed(report){
  return report.unhandledRejections===0&&report.totalUnhandledRejections===0&&report.blockedCartRequests===0&&report.blockedUiSafe===true&&report.recoveredUi===true&&report.recoveredCart200===true&&report.sameDocument===true;
}

// CDP requests are inspected only by method and exact known local URL.
export function createCartRequestCounter(base,gateway){
  const paths=[base,gateway].map(origin=>new URL('/api/cart',origin).href);
  let count=null;
  return {
    start:()=>{count=0;},
    stop:()=>{count=null;},
    value:()=>count,
    observe(message){
      const request=message.params?.request;
      if(count!==null&&message.method==='Network.requestWillBeSent'&&request?.method==='GET'&&paths.includes(request.url))count++;
    },
  };
}

export async function createRefreshOutageActions({base,endpoint,command,evaluate,waitUntil,apiResponses,counter,pause=sleep}){
  const documentOrigin=await evaluate('performance.timeOrigin');
  assert.ok(Number.isFinite(documentOrigin)&&documentOrigin>0,'Expected current browser document');
  await evaluate('(()=>{window.__j242Unhandled=0;window.addEventListener("unhandledrejection",()=>{window.__j242Unhandled++;});return true;})()');
  const sameDocument='performance.timeOrigin==='+documentOrigin;
  const clickHeader=async selector=>{
    assert.ok(await evaluate('(()=>{const a=document.querySelector('+JSON.stringify(selector)+');if(!a)return false;a.click();return true;})()'),'J242 expected header link');
  };
  const empty='document.querySelector(".pm-cart-empty h2")?.textContent.trim()==="Votre panier est vide"';
  const blockedSafe='document.querySelector("[role=alert] h2")?.textContent.trim()==="Panier indisponible"||document.querySelector(".pm-cart-empty h1")?.textContent.includes("Connectez-vous")';
  const settled=sameDocument+'&&location.pathname==="/panier"&&('+blockedSafe+'||'+empty+')';
  let recoveryResponseStart;
  return {
    network:{
      block:async()=>{counter.start();await command('Network.setBlockedURLs',{urls:[endpoint]});},
      clear:async()=>{await command('Network.setBlockedURLs',{urls:[]});},
    },
    inspectFailure:async()=>{
      await pause(500);
      const count=await evaluate('window.__j242Unhandled');
      assert.ok(Number.isInteger(count)&&count>=0,'Missing J242 rejection counter');
      console.log('[J242-B] Natural blocked refresh, unhandled rejection count: '+count);
      return {unhandledRejections:count};
    },
    readDuringOutage:async()=>{
      await clickHeader('.pm-header a[href="/panier"]');
      await waitUntil('J242 blocked cart settles',settled,120);
      const safe=await evaluate('('+blockedSafe+')&&!('+empty+')');
      const cartRequests=counter.value();
      console.log('[J242-B] Outage cart safe='+safe+'; browser cart requests='+cartRequests);
      return {safe,cartRequests};
    },
    recover:async()=>{
      counter.stop();
      await clickHeader('.pm-header .pm-brand');
      await waitUntil('J242 home same document',sameDocument+'&&location.pathname==="/"',120);
      recoveryResponseStart=apiResponses.length;
      await clickHeader('.pm-header a[href="/panier"]');
      await waitUntil('J242 recovered cart',settled,120);
    },
    inspectAfter:async()=>{
      await waitUntil('J242 recovery UI settled',settled,120);
      return {
        recovered:await evaluate('('+empty+')&&'+accountMenuReady(new URL(base).origin)),
        cart200:apiResponses.slice(recoveryResponseStart).some(r=>r.path==='/api/cart'&&r.status===200),
        sameDocument:await evaluate(sameDocument),
        unhandledRejections:await evaluate('window.__j242Unhandled'),
      };
    },
  };
}

/** Server-side revocation is distinct from a network failure. The old JWT
 * is checked only after actual expiration, not at revocation time. */
export async function runRevokedSession({fixture,old,apiStatus,anonymousApiStatus,adminApiStatus,waitRefusal,inspectRevoked,relogin,nextToken,inspectRelogin,now=()=>Math.floor(Date.now()/1000),pause=sleep}){
  const initial=parseAccessToken(old,fixture);
  assert.ok(initial.exp>now(),'C requires a valid initial access token');
  assert.equal(await apiStatus(old),200,'C initial protected API access');
  const revoked=await fixture.revoke();
  console.log('[J242-C] Dedicated server session removed: '+JSON.stringify(revoked));
  assert.equal(revoked.sessionsBefore,1,'Expected dedicated active session');
  assert.equal(revoked.sessionsAfter,0,'Expected server-side session removal');
  const refusal=await waitRefusal();
  assert.equal(refusal.status,400,'Expected actual refused refresh');
  assert.equal(refusal.error,'invalid_grant','Expected server-side invalid_grant');
  console.log('[J242-C] Actual refused refresh: HTTP 400 invalid_grant, no issued tokens');
  for(let i=0;i<8&&now()<=initial.exp;i++)await pause(500);
  assert.ok(now()>initial.exp,'C must observe actual expiry');
  assert.equal(await apiStatus(old),401,'C expired access token must be rejected');
  assert.equal(await anonymousApiStatus(),401,'C anonymous API must be rejected');
  const denied=await inspectRevoked();
  await relogin();
  const renewed=await nextToken('authorization_code');
  const claims=parseAccessToken(renewed,fixture);
  assert.ok(renewed!==old&&claims.exp>initial.exp,'C requires a new token from interactive login');
  assert.equal(await apiStatus(renewed),200,'C reauthenticated protected API');
  assert.equal(await adminApiStatus(renewed),403,'C USER must not acquire ADMIN privileges');
  const after=await inspectRelogin();
  const report={...revoked,refreshStatus:refusal.status,refreshError:refusal.error,expiredApi:401,anonymousApi:401,adminApi:403,reloginApi:200,identityPreserved:true,anonymousHeader:denied.anonymousHeader,protectedUiDenied:denied.protectedUiDenied,staleIdentityHidden:denied.staleIdentityHidden,unhandledRejections:denied.unhandledRejections,reloginUi:after.recovered,reloginCart200:after.cart200};
  return {...report,verdict:revocationPassed(report)?'PASS':'FAIL'};
}

export function revocationPassed(report){
  return report.anonymousHeader===true&&report.protectedUiDenied===true&&report.staleIdentityHidden===true&&report.unhandledRejections===0&&report.reloginUi===true&&report.reloginCart200===true;
}

export async function createRevocationActions({base,evaluate,waitUntil,apiResponses,login}){
  const origin=new URL(base).origin;
  const timeOrigin=await evaluate('performance.timeOrigin');
  assert.ok(Number.isFinite(timeOrigin)&&timeOrigin>0,'Expected current document before revocation');
  const sameDocument='performance.timeOrigin==='+timeOrigin;
  const anonymous=anonymousHeaderReady(origin);
  const gate='document.querySelector(".pm-cart-empty h1")?.textContent.includes("Connectez-vous")&&!!document.querySelector(".pm-cart-empty button")&&!document.querySelector(".pm-cart-empty h2")';
  const empty='document.querySelector(".pm-cart-empty h2")?.textContent.trim()==="Votre panier est vide"';
  let responseStart;
  return {
    inspectRevoked:async()=>{
      await waitUntil('J242-C revoked session removed from current UI',sameDocument+'&&location.pathname==="/panier"&&'+anonymous+'&&'+gate,120);
      return {
        anonymousHeader:await evaluate(anonymous),
        protectedUiDenied:await evaluate(gate),
        staleIdentityHidden:await evaluate('!document.body.innerText.includes("Session Fixture")'),
        unhandledRejections:await evaluate('window.__j242Unhandled'),
      };
    },
    relogin:async()=>{
      responseStart=apiResponses.length;
      await login();
    },
    inspectRelogin:async()=>{
      await waitUntil('J242-C fresh authenticated cart',accountMenuReady(origin)+'&&location.pathname==="/panier"&&'+empty,120);
      return {
        recovered:await evaluate('('+empty+')&&'+accountMenuReady(origin)),
        cart200:apiResponses.slice(responseStart).some(r=>r.path==='/api/cart'&&r.status===200),
      };
    },
  };
}
