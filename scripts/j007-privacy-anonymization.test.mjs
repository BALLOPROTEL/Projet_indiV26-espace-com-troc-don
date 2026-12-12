import assert from 'node:assert/strict';
import test from 'node:test';
import {runJ007Privacy,verifyPrivacyResult,createPrivacyBrowserActions} from './j007-privacy-anonymization.mjs';

const member={sub:'target-sub',username:'demo-privacy-j007',roles:['USER']},admin={sub:'admin-sub',roles:['ADMIN']},other={sub:'control-sub',username:'demo-user',roles:['USER']};
const replacements={catalogReplacementId:'anon-catalog-00000000-0000-4000-8000-000000000001',marketplaceReplacementId:'anon-marketplace-00000000-0000-4000-8000-000000000002',commerceReplacementId:'anon-commerce-00000000-0000-4000-8000-000000000003'};
function initial(){
  return {catalog:{ledger:null,listing:{id:'listing',ownerId:member.sub,title:'Synthetic',description:'Synthetic',status:'APPROVED',category:'Livres',city:'Paris',condition:'GOOD',images:[{id:'image'}],tradeWishes:[{id:'wish'}]},control:{id:'control'},decisions:[{id:'owner-audit',listingId:'listing',actorId:other.sub,reasonText:'owned',action:'REJECT'},{id:'actor-audit',listingId:'control',actorId:member.sub,reasonText:'actor',action:'REJECT'},{id:'control-audit',listingId:'control',actorId:other.sub,reasonText:'keep',action:'REJECT'}],favorites:[{id:'1'},{id:'2'}],objectExists:true},marketplace:{proposal:{requesterId:member.sub,message:'private'},transaction:{id:'transaction',ownerId:other.sub,requesterId:member.sub,status:'COMPLETED'},conversation:{ownerId:other.sub,requesterId:member.sub,messages:[{id:'message',senderId:member.sub,body:'private'},{id:'other-message',senderId:other.sub,body:'preserve'}]}},commerce:{cart:{id:'cart'},order:{id:'order',userId:member.sub,status:'CANCELLED',subtotalCents:1000,currency:'EUR',createdAt:'date',items:[{id:'item'}]}},notification:{target:{id:'event',event:{eventId:'event'}},control:{id:'control-event'}}};
}
function completed(before,contactId='contact'){
  const a=structuredClone(before);
  a.catalog.ledger={...replacements,status:'COMPLETED',originalUserId:null,contactMessageId:contactId,reviewerId:admin.sub,completedAt:'date',lastError:null};
  Object.assign(a.catalog.listing,{ownerId:replacements.catalogReplacementId,status:'REJECTED',title:'Annonce retirée',description:'Contenu retiré après anonymisation du compte.',category:null,city:null,condition:null,images:[],tradeWishes:[]});
  a.catalog.decisions[0].reasonText=null;
  Object.assign(a.catalog.decisions[1],{actorId:replacements.catalogReplacementId,reasonText:null});
  a.catalog.favorites=[];a.catalog.objectExists=false;
  a.marketplace.proposal.requesterId=replacements.marketplaceReplacementId;a.marketplace.proposal.message=null;
  a.marketplace.transaction.requesterId=replacements.marketplaceReplacementId;
  a.marketplace.conversation.requesterId=replacements.marketplaceReplacementId;
  Object.assign(a.marketplace.conversation.messages[0],{senderId:replacements.marketplaceReplacementId,body:'[message anonymisé à la demande du compte]'});
  a.commerce.cart=null;
  Object.assign(a.commerce.order,{userId:replacements.commerceReplacementId,recipientFirstName:'Compte',recipientLastName:'Anonymisé',email:replacements.commerceReplacementId+'@invalid.local',addressLine1:'Supprimée',postalCode:'00000',city:'Supprimée',countryCode:'ZZ',paymentSessionId:null,paymentIntentId:null});
  a.notification.target=null;
  return a;
}
function setup(){
  let state=initial(),rows=[{id:'unrelated',message:'keep'}],stage=0;
  const calls=[];
  const errors=['Reserved listings','Active marketplace transaction','Order awaiting payment'];
  const fixture={seed:()=>calls.push('seed'),snapshot:()=>structuredClone(state),guard:s=>{calls.push(s);stage++;},replayAfterPurge:async event=>{assert.equal(event.eventId,'event');calls.push('historical-replay');},bindContact:id=>calls.push(id),listing:'listing',image:'image'};
  const args={projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',gateway:'http://127.0.0.1:13000',member,admin,other,fixture,read:async()=>structuredClone(rows),
    submit:async message=>rows.unshift({id:'contact',message,userId:member.sub,subject:'PRIVACY',privacyAction:'ANONYMIZE',status:'NEW',name:'fixture',email:null}),
    execute:async row=>{state=completed(state,row.id);rows[0]={...rows[0],status:'CLOSED',userId:null,name:null,email:null,message:'[contenu retiré après anonymisation du compte]'};},
    request:async(actor,path,method,status)=>{calls.push(status);return status===409?{message:errors[stage]}:status===201?{alreadyCompleted:true,identityDeletionRequired:false,execution:structuredClone(state.catalog.ledger)}:{};},
    screenshot:async label=>calls.push(label),
  };
  return {args,calls,mutate:fn=>fn(state)};
}
test('real orchestration contract checks three refusals, final anonymization and replay',async()=>{
  const {args,calls}=setup();
  await runJ007Privacy(args);
  assert.deepEqual(calls.filter(v=>typeof v==='number'),[200,200,401,403,409,409,409,404,404,201]);
  assert.deepEqual(calls.filter(v=>['marketplace','commerce','ready'].includes(v)),['marketplace','commerce','ready']);
  assert.ok(calls.includes('historical-replay'));
});
test('refuses nonlocal target and non-disposable actor before seeding',async()=>{
  const {args,calls}=setup();
  await assert.rejects(runJ007Privacy({...args,gateway:'https://example.com'}));
  await assert.rejects(runJ007Privacy({...args,member:{...member,username:'demo-user'}}));
  assert.deepEqual(calls,[]);
});
test('denied guard must not mutate any domain',async()=>{
  const {args,mutate}=setup();
  const request=args.request;
  args.request=async(...values)=>{if(values[3]===409)mutate(s=>s.catalog.favorites=[]);return request(...values);};
  await assert.rejects(runJ007Privacy(args),/Denied execution mutated fixtures/);
});
test('verification rejects missing cleanup and changes to counterparty data',()=>{
  const before=initial(),after=completed(before);
  verifyPrivacyResult(before,after,member,admin,'contact');
  after.catalog.objectExists=true;
  assert.throws(()=>verifyPrivacyResult(before,after,member,admin,'contact'));
  after.catalog.objectExists=false;after.marketplace.conversation.messages[1].body='lost';
  assert.throws(()=>verifyPrivacyResult(before,after,member,admin,'contact'),/Counterparty message changed/);
});
test('audit verification refuses missing rows, retained identity or text, and unrelated changes',()=>{
  const before=initial();
  for(const corrupt of [
    a=>a.catalog.decisions.pop(),
    a=>a.catalog.decisions[0].reasonText='owned',
    a=>a.catalog.decisions[1].actorId=member.sub,
    a=>a.catalog.decisions[2].reasonText=null,
  ]){
    const after=completed(before);
    corrupt(after);
    assert.throws(()=>verifyPrivacyResult(before,after,member,admin,'contact'),/Audit/);
  }
});
test('browser actions exercise receipt, cancellation and confirmed execution',async()=>{
  const responses=[],calls=[];
  const args={base:'http://localhost:13001',apiResponses:responses,journeyOpen:async(...a)=>calls.push(a),journeySwitchUser:async u=>calls.push(u),waitUntil:async(...a)=>calls.push(a),evaluate:async e=>{
    calls.push(e);
    if(e.includes('button.pm-button--teal'))responses.push({path:'/api/contact/privacy',status:201});
    if(e.includes('Exécuter l’anonymisation'))responses.push({path:'/api/admin/contact/contact/anonymize',status:201},{path:'/api/admin/contact',status:200});
    return true;
  }};
  const actions=createPrivacyBrowserActions(args);
  await actions.submit('synthetic request');
  await actions.execute({id:'contact',message:'synthetic request'});
  assert.ok(calls.includes('demo-privacy-j007')&&calls.includes('demo-admin'));
  assert.ok(calls.some(v=>typeof v==='string'&&v.includes('Annuler')));
  assert.ok(calls.some(v=>typeof v==='string'&&v.includes('Exécuter l’anonymisation')));
  const bad=createPrivacyBrowserActions({...args,evaluate:async()=>true});
  await assert.rejects(bad.submit('synthetic'),/Missing browser HTTP/);
});
