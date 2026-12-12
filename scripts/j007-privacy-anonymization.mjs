import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { assertShopTarget } from './j00-shop-catalog.mjs';
import { accountMenuReady } from './m9-session-state.mjs';

const path='/api/admin/contact';
const redacted='[contenu retiré après anonymisation du compte]';
const same=(a,b,label)=>assert.ok(isDeepStrictEqual(a,b),label);

export function verifyPrivacyResult(before,after,member,admin,contactId){
  const {catalog:c,marketplace:m,commerce:o,notification:n}=after;
  const ledger=c.ledger;
  assert.equal(ledger.status,'COMPLETED');
  assert.equal(ledger.originalUserId,null);
  assert.equal(ledger.contactMessageId,contactId);
  assert.equal(ledger.reviewerId,admin.sub);
  assert.ok(ledger.completedAt&&ledger.lastError===null);
  for(const [domain,id] of [['catalog',ledger.catalogReplacementId],['marketplace',ledger.marketplaceReplacementId],['commerce',ledger.commerceReplacementId]]){
    assert.match(id,new RegExp('^anon-'+domain+'-[a-f0-9-]{36}$'));
  }
  assert.equal(new Set([ledger.catalogReplacementId,ledger.marketplaceReplacementId,ledger.commerceReplacementId]).size,3);
  assert.equal(c.listing.id,before.catalog.listing.id);
  assert.equal(c.listing.ownerId,ledger.catalogReplacementId);
  assert.equal(c.listing.status,'REJECTED');
  assert.equal(c.listing.title,'Annonce retirée');
  assert.equal(c.listing.description,'Contenu retiré après anonymisation du compte.');
  for(const key of ['category','city','condition'])assert.equal(c.listing[key],null);
  same(c.listing.images,[],'Image metadata remains');
  same(c.listing.tradeWishes,[],'Trade wishes remain');
  same(c.favorites,[],'Favorites remain');
  assert.equal(c.objectExists,false);
  same(c.control,before.catalog.control,'Unrelated listing changed');
  assert.equal(before.catalog.decisions.length,3,'Expected three synthetic audit decisions');
  assert.equal(c.decisions.length,3,'Audit history must survive anonymization');
  for(const previous of before.catalog.decisions){
    const affectedActor=previous.actorId===member.sub;
    const affectedListing=previous.listingId===before.catalog.listing.id;
    const expected={...previous,actorId:affectedActor?ledger.catalogReplacementId:previous.actorId,reasonText:affectedActor||affectedListing?null:previous.reasonText};
    same(c.decisions.find(row=>row.id===previous.id),expected,'Audit redaction or unrelated history mismatch: '+previous.id);
  }
  assert.equal(m.proposal.requesterId,ledger.marketplaceReplacementId);
  assert.equal(m.proposal.message,null);
  assert.equal(m.transaction.requesterId,ledger.marketplaceReplacementId);
  assert.equal(m.transaction.status,before.marketplace.transaction.status);
  assert.equal(m.transaction.ownerId,before.marketplace.transaction.ownerId);
  assert.equal(m.transaction.id,before.marketplace.transaction.id);
  assert.equal(m.conversation.requesterId,ledger.marketplaceReplacementId);
  assert.equal(m.conversation.ownerId,before.marketplace.conversation.ownerId);
  for(const previous of before.marketplace.conversation.messages){
    const current=m.conversation.messages.find(v=>v.id===previous.id);
    assert.ok(current);
    if(previous.senderId===member.sub){
      assert.equal(current.senderId,ledger.marketplaceReplacementId);
      assert.equal(current.body,'[message anonymisé à la demande du compte]');
    }else same(current,previous,'Counterparty message changed');
  }
  assert.equal(m.conversation.messages.length,before.marketplace.conversation.messages.length);
  assert.equal(o.cart,null);
  assert.equal(o.order.userId,ledger.commerceReplacementId);
  for(const [key,value] of Object.entries({recipientFirstName:'Compte',recipientLastName:'Anonymisé',email:ledger.commerceReplacementId+'@invalid.local',addressLine1:'Supprimée',postalCode:'00000',city:'Supprimée',countryCode:'ZZ',paymentSessionId:null,paymentIntentId:null}))assert.equal(o.order[key],value);
  for(const key of ['id','status','subtotalCents','currency','createdAt','items'])same(o.order[key],before.commerce.order[key],'Order history changed: '+key);
  assert.equal(n.target,null);
  same(n.control,before.notification.control,'Unrelated notification changed');
}

export async function runJ007Privacy({projectName,base,gateway,member,admin,other,fixture,read,request,submit,execute,screenshot}){
  for(const origin of [base,gateway])assertShopTarget(projectName,origin);
  assert.equal(member.username,'demo-privacy-j007');
  assert.ok(member.sub&&admin.sub&&other.sub&&new Set([member.sub,admin.sub,other.sub]).size===3);
  assert.ok(member.roles.includes('USER')&&!member.roles.includes('ADMIN')&&!member.roles.includes('MODERATOR')&&admin.roles.includes('ADMIN'));
  fixture.seed();
  const message='Demande synthétique anonymisation J007 '+randomUUID();
  await submit(message);
  const contacts=await read(admin,path);
  const matches=contacts.filter(c=>c.message===message);
  assert.equal(matches.length,1);
  const row=matches[0];
  assert.match(row.id,/^[a-z0-9-]+$/i);
  assert.equal(row.userId,member.sub);
  assert.equal(row.subject,'PRIVACY');
  assert.equal(row.privacyAction,'ANONYMIZE');
  assert.equal(row.status,'NEW');
  fixture.bindContact(row.id);
  const endpoint=path+'/'+row.id+'/anonymize';
  const unchangedContacts=async()=>same(await read(admin,path),contacts,'Denied execution changed contacts');
  const first=fixture.snapshot();
  assert.ok(first.catalog.objectExists&&first.catalog.listing.images.length===1&&first.catalog.favorites.length===2&&first.marketplace.conversation.messages.length===2&&first.commerce.cart&&first.commerce.order&&first.notification.target);
  assert.equal(first.catalog.ledger,null);
  await request(null,'/api/listings/'+fixture.listing,'GET',200);
  await request(null,'/api/listings/'+fixture.listing+'/images/'+fixture.image+'/content','GET',200);
  await request(null,endpoint,'POST',401);
  await request(member,endpoint,'POST',403);
  same(fixture.snapshot(),first,'Unauthorized execution mutated fixtures');
  await unchangedContacts();
  for(const [stage,error] of [['marketplace','Reserved listings'],['commerce','Active marketplace transaction'],['ready','Order awaiting payment']]){
    const before=fixture.snapshot();
    const response=await request(admin,endpoint,'POST',409);
    assert.ok(String(response.message).includes(error),'Wrong business guard: '+stage);
    same(fixture.snapshot(),before,'Denied execution mutated fixtures: '+stage);
    await unchangedContacts();
    fixture.guard(stage);
  }
  const before=fixture.snapshot();
  await execute(row);
  const after=fixture.snapshot();
  verifyPrivacyResult(before,after,member,admin,row.id);
  console.log('[J05.3] Real privacy execution redacts audit actor and owned listing reasons, preserves decision history and unrelated audit: PASS');
  console.log('[J00.7 privacy] Replay historical notification after purge');
  await fixture.replayAfterPurge(before.notification.target.event);
  console.log('[J00.7 privacy] Read final ADMIN contact list');
  const finalContacts=await read(admin,path);
  const closed=finalContacts.find(c=>c.id===row.id);
  assert.equal(closed.status,'CLOSED');
  assert.equal(closed.userId,null);
  assert.equal(closed.name,null);
  assert.equal(closed.email,null);
  assert.equal(closed.message,redacted);
  same(finalContacts.filter(c=>c.id!==row.id),contacts.filter(c=>c.id!==row.id),'Unrelated contact changed');
  console.log('[J00.7 privacy] Verify removed listing returns 404');
  await request(null,'/api/listings/'+fixture.listing,'GET',404);
  console.log('[J00.7 privacy] Verify removed media returns 404');
  await request(null,'/api/listings/'+fixture.listing+'/images/'+fixture.image+'/content','GET',404);
  console.log('[J00.7 privacy] Verify idempotent ADMIN replay');
  const replay=await request(admin,endpoint,'POST',201);
  assert.equal(replay.alreadyCompleted,true);
  assert.equal(replay.identityDeletionRequired,false);
  same(replay.execution,after.catalog.ledger,'Replay ledger changed');
  same(fixture.snapshot(),after,'Replay mutated fixtures');
  console.log('[J00.7 privacy] Verify final contacts unchanged');
  same(await read(admin,path),finalContacts,'Replay mutated contacts');
  await screenshot('j007-privacy-closed');
  console.log('[J00.7 Chrome] Dedicated privacy USER, three preflight refusals without mutation, ADMIN confirmation, four domains and MinIO cleanup, stable replay and unrelated controls: PASS');
}

export function createPrivacyBrowserActions({base,evaluate,waitUntil,journeyOpen,journeySwitchUser,apiResponses}){
  const auth=accountMenuReady(new URL(base).origin);
  const observed=(start,p,status)=>assert.ok(apiResponses.slice(start).some(r=>r.path===p&&r.status===status),'Missing browser HTTP '+status+' '+p);
  const click=async expression=>assert.equal(await evaluate(expression),true);
  const rowExpr=row=>'document.querySelector('+JSON.stringify('[aria-label="Statut de la demande '+row.id+'"]')+')?.closest("article")';
  const button=(row,label)=>'(()=>{const a='+rowExpr(row)+';const b=[...(a?.querySelectorAll("button")??[])].find(b=>b.textContent.trim()==='+JSON.stringify(label)+');if(!b||b.disabled)return false;b.click();return true;})()';
  return {
    submit:async message=>{
      await journeySwitchUser('demo-privacy-j007');
      await journeyOpen('/parametres','.pm-privacy-rights','J00.7 privacy settings');
      await waitUntil('J00.7 privacy link',auth+'&&!!document.querySelector(".pm-privacy-rights a[href*=anonymize]")',120);
      await click('(()=>{const a=document.querySelector(".pm-privacy-rights a[href*=anonymize]");if(!a)return false;a.click();return true;})()');
      await waitUntil('J00.7 privacy form',auth+'&&location.pathname==="/contact"&&document.querySelector(".pm-contact-form select")?.value==="ANONYMIZE"',120);
      await click('(()=>{const t=document.querySelector(".pm-contact-form textarea");if(!t)return false;Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(t,'+JSON.stringify(message)+');t.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
      await waitUntil('J00.7 privacy message','document.querySelector(".pm-contact-form textarea")?.value==='+JSON.stringify(message)+'&&!document.querySelector(".pm-contact-form button.pm-button--teal")?.disabled',120);
      const start=apiResponses.length;
      await click('(()=>{const b=document.querySelector(".pm-contact-form button.pm-button--teal");if(!b||b.disabled)return false;b.click();return true;})()');
      await waitUntil('J00.7 privacy receipt','document.querySelector(".pm-contact-form .notice--success")?.textContent.includes("statut NEW")',120);
      observed(start,'/api/contact/privacy',201);
      await journeySwitchUser('demo-admin');
    },
    execute:async row=>{
      await journeyOpen('/admin/contenus','.pm-admin-contact-list','J00.7 privacy admin');
      await waitUntil('J00.7 exact privacy row',auth+'&&(()=>{const a='+rowExpr(row)+';return a?.querySelector("p")?.textContent==='+JSON.stringify(row.message)+';})()',120);
      await click(button(row,'Traiter anonymisation'));
      await waitUntil('J00.7 privacy confirmation','!!('+rowExpr(row)+')?.querySelector(".pm-admin-contact-list__privacy-confirm")',120);
      const cancelStart=apiResponses.length;
      await click(button(row,'Annuler'));
      await waitUntil('J00.7 privacy confirmation cancelled','!('+rowExpr(row)+')?.querySelector(".pm-admin-contact-list__privacy-confirm")',120);
      assert.ok(!apiResponses.slice(cancelStart).some(r=>r.path===path+'/'+row.id+'/anonymize'),'Cancellation must not execute anonymization');
      await click(button(row,'Traiter anonymisation'));
      await waitUntil('J00.7 privacy confirmation reopened','!!('+rowExpr(row)+')?.querySelector(".pm-admin-contact-list__privacy-confirm")',120);
      const start=apiResponses.length;
      await click(button(row,'Exécuter l’anonymisation'));
      await waitUntil('J00.7 anonymization completed','document.querySelector(".pm-admin-content .notice--success")?.textContent==="Données applicatives anonymisées."&&(()=>{const a='+rowExpr(row)+';return a?.querySelector("select")?.value==="CLOSED"&&a?.querySelector("p")?.textContent==='+JSON.stringify(redacted)+';})()',120);
      observed(start,path+'/'+row.id+'/anonymize',201);
      observed(start,path,200);
    },
  };
}
