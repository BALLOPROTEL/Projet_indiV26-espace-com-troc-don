import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { accountMenuReady } from './m9-session-state.mjs';

const labels={
  'proposal.created':'Nouvelle demande reçue',
  'proposal.accepted':'Proposition acceptée',
  'proposal.rejected':'Proposition non retenue',
  'transaction.completed':'Échange terminé',
};

export function projectNotificationCards(items){
  assert.ok(Array.isArray(items));
  assert.equal(new Set(items.map(n=>n.event.eventId)).size,items.length,'Duplicate notification event ID');
  return items.map(({event,receivedAt})=>{
    const {type,data}=event;
    assert.ok(event.eventId&&Object.hasOwn(labels,type)&&Number.isFinite(Date.parse(receivedAt)));
    const ref=type==='proposal.created'?data.targetListingId:
      type==='proposal.rejected'?data.proposalId:data.transactionId;
    assert.ok(typeof ref==='string'&&ref.length);
    return {label:labels[type],reference:'Réf. '+ref.slice(0,12),receivedAt};
  });
}

function isRecipient(actor,event){
  switch(event.type){
    case 'proposal.created':return event.data.ownerId===actor.sub;
    case 'proposal.accepted':
    case 'proposal.rejected':return event.data.requesterId===actor.sub;
    case 'transaction.completed':return [event.data.ownerId,event.data.requesterId].includes(actor.sub);
    default:assert.fail('Unexpected notification type');
  }
}

export async function runJ005Notifications({projectName,owner,member,other,targets,read,open,reload,switchUser,screenshot,delay=sleep}){
  assert.equal(projectName,'projet-indiv26-m6-ci','Notification recipe requires isolated CI');
  assert.ok([owner,member,other].every(actor=>actor.sub));
  assert.equal(new Set([owner.sub,member.sub,other.sub]).size,3);
  assert.equal(targets.length,3);
  assert.equal(new Set(targets.map(t=>t.targetListingId)).size,3);
  assert.equal(new Set(targets.map(t=>t.id)).size,3);
  assert.deepEqual(targets.map(t=>t.status),['ACCEPTED','REJECTED','ACCEPTED']);
  assert.deepEqual(targets.map(t=>t.type),['DONATION_REQUEST','DONATION_REQUEST','TRADE_OFFER']);
  const actors=[owner,member,other];
  const relevant=items=>items.filter(n=>targets.some(t=>t.targetListingId===n.event.data.targetListingId));
  const types=(role,t)=>role===0?['proposal.created',...(t.status==='ACCEPTED'?['transaction.completed']:[])]:
    role===1?(t.status==='ACCEPTED'?['proposal.accepted','transaction.completed']:['proposal.rejected']):[];
  function verify(items,role,complete){
    projectNotificationCards(items);
    assert.ok(items.every(n=>isRecipient(actors[role],n.event)),'Inbox contains an event for another user');
    let ready=true;
    for(const t of targets){
      const rows=relevant(items).filter(n=>n.event.data.targetListingId===t.targetListingId);
      const expected=types(role,t);
      assert.ok(rows.every(n=>expected.includes(n.event.type)),'Unexpected targeted event');
      assert.equal(new Set(rows.map(n=>n.event.type)).size,rows.length,'Duplicate targeted event type');
      for(const {event} of rows){
        const d=event.data;
        assert.equal(d.proposalId,t.id);
        assert.equal(d.ownerId,owner.sub);
        assert.equal(d.requesterId,member.sub);
        if(event.type==='proposal.created'){
          assert.equal(d.proposalType,t.type);
          assert.equal(d.offeredListingId,t.offeredListingId);
        }else if(event.type!=='proposal.rejected'){
          assert.equal(d.transactionId,t.transactionId);
          assert.equal(d.offeredListingId,t.offeredListingId);
        }
      }
      if(rows.length!==expected.length)ready=false;
    }
    if(complete)assert.ok(ready,'Missing targeted notification');
    return ready;
  }
  async function inbox(role){
    return read(actors[role],'/api/notifications/me');
  }
  let snapshots;
  for(let attempt=0;attempt<35;attempt++){
    const current=await Promise.all(actors.map((_,role)=>inbox(role)));
    const ready=current.map((items,role)=>verify(items,role,false));
    if(ready.every(Boolean)){snapshots=current;break;}
    if(attempt<34)await delay(400);
  }
  assert.ok(snapshots,'Expected RabbitMQ notifications did not reach inboxes');
  const shared=items=>relevant(items).filter(n=>n.event.type==='transaction.completed').sort((a,b)=>a.event.eventId.localeCompare(b.event.eventId));
  assert.deepEqual(shared(snapshots[0]),shared(snapshots[1]),'Both participants must receive identical completion events');
  // Caller begins as the requester. Verify every rendered card, not only a
  // truncated reference, and compare the targeted persisted records on reload.
  for(const role of [1,0,2]){
    if(role!==1)await switchUser(actors[role]);
    const before=await inbox(role);
    verify(before,role,true);
    assert.deepEqual(relevant(before),relevant(snapshots[role]));
    await open(projectNotificationCards(before));
    await screenshot('j005-notifications-'+['owner','requester','outsider'][role]);
    const after=await inbox(role);
    verify(after,role,true);
    assert.deepEqual(relevant(after),relevant(before));
    await reload(projectNotificationCards(after));
    const persisted=await inbox(role);
    verify(persisted,role,true);
    assert.deepEqual(relevant(persisted),relevant(before),'Targeted notification records changed after reload');
  }
  await switchUser(member);
  console.log('[J00.5 Chrome] DON/TROC notifications: created/accepted/rejected/completed, exact account inbox cards, reload and outsider isolation: PASS');
}

export function createNotificationBrowserActions({base,evaluate,waitUntil,command,journeyOpen,journeySwitchUser,journeyScreenshot,apiResponses}){
  const auth=accountMenuReady(new URL(base).origin);
  function ready(expected){
    return auth+'&&location.pathname==="/notifications"&&(()=>{'+
      'const root=document.querySelector(".pm-account-placeholder");if(!root||root.querySelector("[role=alert], [aria-busy=true]"))return false;'+
      'const cards=[...root.querySelectorAll(".pm-notification-item")].map(c=>({label:c.querySelector("strong")?.textContent.trim(),reference:c.querySelector("small")?.textContent.trim(),receivedAt:c.querySelector("time")?.getAttribute("datetime")}));'+
      'return JSON.stringify(cards)==='+JSON.stringify(JSON.stringify(expected))+
      (expected.length?'': '&&root.querySelector(".pm-empty-table strong")?.textContent.trim()==="Aucune notification pour votre compte"')+';})()';
  }
  async function verify(expected,start){
    await waitUntil('J00.5 exact personal notification cards',ready(expected),120);
    assert.ok(apiResponses.slice(start).some(r=>r.path==='/api/notifications/me'&&r.status===200),'Missing fresh notification inbox HTTP 200');
  }
  return {
    open:async expected=>{
      const start=apiResponses.length;
      await journeyOpen('/notifications','.pm-account-placeholder','J00.5 notification inbox');
      await verify(expected,start);
    },
    reload:async expected=>{
      const previous=await evaluate('performance.timeOrigin');
      assert.ok(Number.isFinite(previous)&&previous>0);
      const start=apiResponses.length;
      await command('Page.reload',{ignoreCache:true});
      await waitUntil('J00.5 new notification document',
        'performance.timeOrigin>'+previous+'&&performance.getEntriesByType("navigation")[0]?.type==="reload"&&location.pathname==="/notifications"&&document.readyState!=="loading"',120);
      await verify(expected,start);
    },
    switchUser:actor=>journeySwitchUser(actor.username),
    screenshot:journeyScreenshot,
  };
}
