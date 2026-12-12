import assert from 'node:assert/strict';
import test from 'node:test';
import {projectNotificationCards,runJ005Notifications,createNotificationBrowserActions} from './j005-notifications.mjs';

function fixture(options={}){
  const owner={sub:'owner'},member={sub:'member'},other={sub:'other'};
  const targets=[
    {id:'proposal-don',targetListingId:'don',type:'DONATION_REQUEST',status:'ACCEPTED',offeredListingId:null,transactionId:'transaction-don'},
    {id:'proposal-refused',targetListingId:'refused',type:'DONATION_REQUEST',status:'REJECTED',offeredListingId:null},
    {id:'proposal-troc',targetListingId:'troc',type:'TRADE_OFFER',status:'ACCEPTED',offeredListingId:'offer',transactionId:'transaction-troc'},
  ];
  const event=(t,type)=>({receivedAt:'2026-01-01T10:00:00Z',event:{
    eventId:t.id+'-'+type,type,data:{proposalId:t.id,targetListingId:t.targetListingId,ownerId:owner.sub,requesterId:member.sub,
      ...(type==='proposal.created'?{proposalType:t.type,offeredListingId:t.offeredListingId}:type==='proposal.rejected'?{}:{transactionId:t.transactionId,offeredListingId:t.offeredListingId})}
  }});
  const ownerItems=[],memberItems=[];
  for(const t of targets){
    ownerItems.push(event(t,'proposal.created'));
    if(t.status==='ACCEPTED'){
      const completed=event(t,'transaction.completed');
      ownerItems.push(completed);
      memberItems.push(event(t,'proposal.accepted'),completed);
    }else memberItems.push(event(t,'proposal.rejected'));
  }
  const calls=[];
  let delayed=Boolean(options.delayed),changed=false;
  const read=async(actor,path)=>{
    assert.equal(path,'/api/notifications/me');
    let items=structuredClone(actor===owner?ownerItems:actor===member?memberItems:[]);
    if(actor===member&&(options.missing||delayed))items.pop();
    if(actor===other&&options.leak)items.push(structuredClone(ownerItems[0]));
    if(actor===owner&&options.duplicate)items.push(structuredClone(ownerItems[0]));
    if(actor===owner&&options.duplicateType)items.push({...structuredClone(ownerItems[0]),event:{...ownerItems[0].event,eventId:'duplicate-type'}});
    if(actor===owner&&options.wrongProposal)items[0].event.data.proposalId='wrong';
    if(actor===owner&&options.wrongOffer)items[0].event.data.offeredListingId='wrong';
    if(actor===member&&options.wrongTransaction)items[0].event.data.transactionId='wrong';
    if(actor===owner&&options.differentCompletion)items[1].event.eventId='wrong-completion';
    if(actor===member&&changed)items[0].receivedAt='2026-01-02T10:00:00Z';
    return items;
  };
  return {ownerItems,memberItems,calls,input:{projectName:'projet-indiv26-m6-ci',owner,member,other,targets,read,
    open:async cards=>calls.push(['open',cards.length]),
    reload:async cards=>{calls.push(['reload',cards.length]);if(options.changed)changed=true;},
    switchUser:async actor=>calls.push(['switch',actor.sub]),
    screenshot:async label=>calls.push(['shot',label]),
    delay:async ms=>{calls.push(['delay',ms]);delayed=false;},
  }};
}

test('notification card projection uses event-specific references and timestamps',()=>{
  const {ownerItems,memberItems}=fixture();
  const result=projectNotificationCards([...ownerItems.slice(0,1),...memberItems]);
  assert.deepEqual(result.map(c=>c.label),['Nouvelle demande reçue','Proposition acceptée','Échange terminé','Proposition non retenue','Proposition acceptée','Échange terminé']);
  assert.deepEqual(result.map(c=>c.reference),['Réf. don','Réf. transaction-','Réf. transaction-','Réf. proposal-ref','Réf. transaction-','Réf. transaction-']);
  assert.ok(result.every(c=>c.receivedAt==='2026-01-01T10:00:00Z'));
  assert.throws(()=>projectNotificationCards([ownerItems[0],ownerItems[0]]));
  assert.throws(()=>projectNotificationCards([{...ownerItems[0],receivedAt:'bad'}]));
  assert.throws(()=>projectNotificationCards([{...ownerItems[0],event:{...ownerItems[0].event,type:'unknown'}}]));
});

test('three accounts receive exactly their events, reload stable records and restore requester',async()=>{
  const {input,calls}=fixture({delayed:true});
  await runJ005Notifications(input);
  assert.deepEqual(calls.filter(c=>c[0]==='open'),[['open',5],['open',5],['open',0]]);
  assert.deepEqual(calls.filter(c=>c[0]==='reload'),[['reload',5],['reload',5],['reload',0]]);
  assert.deepEqual(calls.filter(c=>c[0]==='switch').map(c=>c[1]),['owner','other','member']);
  assert.ok(calls.some(c=>c[0]==='delay'));
});

test('fails on missing, duplicate, inconsistent or leaked events and changed records',async()=>{
  for(const options of [{missing:true},{duplicate:true},{duplicateType:true},{leak:true},{wrongProposal:true},{wrongOffer:true},{wrongTransaction:true},{differentCompletion:true},{changed:true}]){
    await assert.rejects(runJ005Notifications(fixture(options).input));
  }
});

test('isolated scope, distinct actors and expected proposal fixtures required',async()=>{
  for(const mutate of [i=>i.projectName='production',i=>i.other=i.owner,i=>i.targets[1]=i.targets[0],i=>i.targets[0].status='PENDING',i=>i.targets[0].type='TRADE_OFFER']){
    const {input,calls}=fixture();mutate(input);
    await assert.rejects(runJ005Notifications(input));
    assert.deepEqual(calls,[]);
  }
});

function browserFixture(options={}){
  const calls=[],apiResponses=[];
  const record=()=>{if(!options.noResponse)apiResponses.push({path:'/api/notifications/me',status:200});};
  const actions=createNotificationBrowserActions({
    base:'http://localhost:13001',apiResponses,
    journeyOpen:async(...args)=>{calls.push(['open',...args]);record();},
    waitUntil:async(...args)=>calls.push(['wait',...args]),
    evaluate:async()=>options.badOrigin?0:1000,
    command:async(...args)=>{calls.push(['command',...args]);record();},
    journeySwitchUser:async name=>calls.push(['switch',name]),
    journeyScreenshot:async name=>calls.push(['shot',name]),
  });
  return {actions,calls};
}

test('browser binding verifies exact cards, empty inbox, fresh HTTP and new document',async()=>{
  const {actions,calls}=browserFixture();
  const cards=projectNotificationCards(fixture().ownerItems);
  await actions.open(cards);
  await actions.reload(cards);
  await actions.switchUser({username:'demo-requester'});
  await actions.open([]);
  await actions.reload([]);
  await actions.screenshot('evidence');
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('Nouvelle demande reçue')&&c[2].includes('datetime')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('Aucune notification pour votre compte')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('performance.timeOrigin>1000')));
  assert.equal(calls.filter(c=>c[0]==='command'&&c[1]==='Page.reload').length,2);
});

test('browser binding rejects absent HTTP evidence or invalid document identity',async()=>{
  const {actions}=browserFixture({noResponse:true});
  await assert.rejects(actions.open([]),/Missing fresh notification inbox/);
  await assert.rejects(actions.reload([]),/Missing fresh notification inbox/);
  await assert.rejects(browserFixture({badOrigin:true}).actions.reload([]));
});
