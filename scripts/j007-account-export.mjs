import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { constants, readdirSync, openSync, fstatSync, readFileSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { assertShopTarget } from './j00-shop-catalog.mjs';
import { accountMenuReady } from './m9-session-state.mjs';

const paths=['/api/listings/me','/api/favorites','/api/proposals/me','/api/proposals/received','/api/transactions/me','/api/notifications/me','/api/orders','/api/cart','/api/conversations'];
const schema='petite-maison-account-export/v1';

export async function snapshotAccountExport(actor,read){
  const [listings,favorites,proposalsSent,proposalsReceived,transactions,notifications,orders,cart,conversations]=await Promise.all(paths.map(path=>read(actor,path)));
  const threads=await Promise.all(conversations.map(async conversation=>{
    assert.match(conversation.id,/^[a-z0-9-]+$/i);
    return {...conversation,messages:await read(actor,'/api/conversations/'+encodeURIComponent(conversation.id)+'/messages?limit=50')};
  }));
  return {catalog:{listings,favorites},marketplace:{proposalsSent,proposalsReceived,transactions,conversations:threads},notifications,commerce:{cart,orders}};
}

function noSecrets(value){
  if(typeof value==='string'){
    assert.ok(!/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value),'JWT in export');
  }else if(value&&typeof value==='object'){
    for(const [key,child] of Object.entries(value)){
      assert.ok(!/^(password|passwordHash|accessToken|refreshToken|idToken|clientSecret|authorization|cardNumber|cvv|cvc|secret)$/i.test(key),'Forbidden export field');
      noSecrets(child);
    }
  }
}


export function readAccountExportFile(directory){
  const files=readdirSync(directory);
  if(files.length!==1||!/^petite-maison-mes-donnees-\d{4}-\d{2}-\d{2}\.json$/.test(files[0]))return null;
  const filename=files[0];
  const fd=openSync(join(directory,filename),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const stat=fstatSync(fd);
    assert.ok(stat.isFile()&&stat.size<=10*1024*1024,'Unexpected export file type or size');
    return {filename,payload:JSON.parse(readFileSync(fd,'utf8'))};
  }finally{
    closeSync(fd);
  }
}

// The UI exposes the display name, not necessarily preferred_username.
// Keep the independent token-derived identity separate from the login selector.
export function expectedExportIdentity(claims){
  return {
    subject:claims.sub??null,
    username:claims.name??claims.preferred_username??null,
    firstName:typeof claims.given_name==='string'?claims.given_name:null,
    lastName:typeof claims.family_name==='string'?claims.family_name:null,
    email:typeof claims.email==='string'?claims.email:null,
    emailVerified:typeof claims.email_verified==='boolean'?claims.email_verified:null,
    roles:(claims.realm_access?.roles??[]).filter(role=>['USER','MODERATOR','ADMIN'].includes(role)),
  };
}

export function verifyAccountExport({filename,payload,actor,expected,started,finished}){
  assert.equal(payload.schema,schema);
  assert.deepEqual(new Set(Object.keys(payload)),new Set(['schema','generatedAt','identity','catalog','marketplace','notifications','commerce','notes']));
  assert.equal(payload.identity.subject,actor.sub,'Export subject mismatch');
  assert.ok(actor.exportIdentity?.subject===actor.sub,'Missing independent identity');
  assert.ok(isDeepStrictEqual(payload.identity,actor.exportIdentity),'Export identity mismatch');
  assert.ok(payload.identity.roles.includes('USER')&&!payload.identity.roles.includes('ADMIN'));
  const time=Date.parse(payload.generatedAt);
  assert.ok(Number.isFinite(time)&&time>=started&&time<=finished,'Invalid export timestamp');
  assert.equal(filename,'petite-maison-mes-donnees-'+payload.generatedAt.slice(0,10)+'.json');
  for(const key of Object.keys(expected))assert.ok(isDeepStrictEqual(payload[key],expected[key]),'Export mismatch: '+key);
  assert.ok(Array.isArray(payload.notes)&&payload.notes.length>0);
  noSecrets(payload);
}

export async function runJ007Export({projectName,base,gateway,actors,read,switchUser,download,screenshot}){
  for(const origin of [base,gateway])assertShopTarget(projectName,origin);
  assert.equal(actors.length,2);
  assert.notEqual(actors[0].sub,actors[1].sub);
  assert.ok(actors.every(a=>a.sub&&['demo-user','demo-requester'].includes(a.username)&&a.roles.includes('USER')&&!a.roles.includes('ADMIN')));
  const snapshots=[];
  for(const actor of actors){
    await switchUser(actor.username);
    const expected=await snapshotAccountExport(actor,read);
    snapshots.push(expected);
    const started=Date.now();
    const file=await download(actor.username,expected.marketplace.conversations.map(c=>c.id));
    verifyAccountExport({...file,actor,expected,started,finished:Date.now()});
    const after=await snapshotAccountExport(actor,read);
    assert.ok(isDeepStrictEqual(after,expected),'Export must not change account data');
    await screenshot('j007-export-'+actor.username);
  }
  assert.ok(!isDeepStrictEqual(snapshots[0].catalog.listings,snapshots[1].catalog.listings),'Expected distinct fixture listing data');
  assert.ok(snapshots.some(s=>s.marketplace.conversations.some(c=>c.messages.length>0)),'Expected seeded conversation messages');
  assert.ok(snapshots.some(s=>s.commerce.orders.length>0),'Expected seeded orders');
  console.log('[J00.7 Chrome] Two real account JSON downloads match independent authenticated API snapshots, isolation, secret-field checks and read-only export: PASS');
}

export function createExportBrowserActions({base,evaluate,waitUntil,journeyOpen,apiResponses,prepareDownload,readDownload}){
  const auth=accountMenuReady(new URL(base).origin);
  const button='[aria-labelledby="privacy-rights-title"] button.pm-button--navy';
  return async(username,conversationIds)=>{
    await journeyOpen('/parametres','.pm-privacy-rights','J00.7 account export');
    await waitUntil('J00.7 export button',auth+'&&location.pathname==="/parametres"&&document.querySelector('+JSON.stringify(button)+')?.textContent.trim()==="Exporter mes données"&&!document.querySelector('+JSON.stringify(button)+')?.disabled',120);
    await prepareDownload(username);
    const start=apiResponses.length;
    assert.equal(await evaluate('(()=>{const b=document.querySelector('+JSON.stringify(button)+');if(!b||b.disabled)return false;b.click();return true;})()'),true);
    await waitUntil('J00.7 export success','document.querySelector(".pm-privacy-rights .notice--success")?.textContent.includes("Export généré le")&&!document.querySelector(".pm-privacy-rights .notice--error")',120);
    const observed=apiResponses.slice(start);
    for(const path of [...paths,...conversationIds.map(id=>'/api/conversations/'+encodeURIComponent(id)+'/messages')]){
      assert.ok(observed.some(r=>r.path===path&&r.status===200),'Missing fresh export HTTP 200 '+path);
    }
    return readDownload(username);
  };
}
