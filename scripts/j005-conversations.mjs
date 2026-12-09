import assert from 'node:assert/strict';
import { accountMenuReady } from './m9-session-state.mjs';

export async function runJ005Conversations({projectName,listing,owner,member,other,read,openThread,send,switchUser,reload,openOutside,screenshot}){
  assert.equal(projectName,'projet-indiv26-m6-ci','Conversation recipe requires isolated CI');
  assert.ok(listing.id&&listing.title&&[owner,member,other].every(actor=>actor.sub));
  assert.equal(new Set([owner.sub,member.sub,other.sub]).size,3);
  const target=(await read(member,'/api/proposals/me')).filter(p=>p.targetListingId===listing.id);
  assert.equal(target.length,1);
  assert.equal(target[0].status,'PENDING');
  assert.equal(target[0].type,'DONATION_REQUEST');
  const proposalId=target[0].id;
  async function find(actor){
    const rows=(await read(actor,'/api/conversations')).filter(c=>c.proposalId===proposalId);
    assert.equal(rows.length,1,'Exactly one conversation for proposal');
    const c=rows[0];
    assert.ok(c.id);
    assert.equal(c.ownerId,owner.sub);
    assert.equal(c.requesterId,member.sub);
    assert.equal(c.proposal.id,proposalId);
    assert.equal(c.proposal.targetListingId,listing.id);
    return c;
  }
  const conversation=await find(member);
  assert.equal((await find(owner)).id,conversation.id);
  const path='/api/conversations/'+encodeURIComponent(conversation.id)+'/messages';
  async function messages(actor,expected){
    const rows=await read(actor,path);
    assert.equal(rows.length,expected.length);
    assert.equal(new Set(rows.map(m=>m.id)).size,rows.length);
    for(const entry of expected){
      const matches=rows.filter(m=>m.body===entry.body);
      assert.equal(matches.length,1);
      const m=matches[0];
      assert.ok(m.id&&Number.isFinite(Date.parse(m.createdAt)));
      assert.equal(m.conversationId,conversation.id);
      assert.equal(m.senderId,entry.senderId);
      assert.equal(m.readAt===null,!entry.read);
      if(entry.read)assert.ok(Number.isFinite(Date.parse(m.readAt)));
    }
    return rows;
  }
  const first={body:'Recette Chrome M9 : 9bf-don',senderId:member.sub,read:false};
  const question={body:'Recette J005 : disponibilité du don ?',senderId:member.sub,read:false};
  const reply={body:'Recette J005 : oui, remise à convenir.',senderId:owner.sub,read:false};
  await messages(member,[first]);
  await openThread(conversation,member,[first]);
  await send(conversation,member,[first,question]);
  await messages(member,[first,question]);

  await switchUser(owner);
  first.read=true;
  question.read=true;
  await openThread(conversation,owner,[first,question]);
  await messages(owner,[first,question]);
  await send(conversation,owner,[first,question,reply]);
  await messages(owner,[first,question,reply]);
  await screenshot('j005-conversation-owner-reply');

  await switchUser(member);
  reply.read=true;
  const expected=[first,question,reply];
  await openThread(conversation,member,expected);
  const before=await messages(member,expected);
  await reload(conversation,member,expected);
  assert.deepEqual(await messages(member,expected),before,'Messages and receipts unchanged after reload');
  assert.deepEqual(await messages(owner,expected),before);
  await screenshot('j005-conversation-member-reload');

  await switchUser(other);
  assert.equal((await read(other,'/api/conversations')).filter(c=>c.id===conversation.id||c.proposalId===proposalId).length,0);
  await openOutside(listing,expected);
  await screenshot('j005-conversation-isolation');
  await switchUser(member);
  await openThread(conversation,member,expected);
  assert.deepEqual(await messages(member,expected),before);
  console.log('[J00.5 Chrome] Private DON conversation, two real sends, persisted read receipts, reload and third account isolation: PASS');
}

export function createConversationBrowserActions({base,listing,evaluate,waitUntil,command,journeyOpen,journeySwitchUser,journeyScreenshot,apiResponses}){
  const auth=accountMenuReady(new URL(base).origin);
  const root='document.querySelector(".pm-conversations")';
  const selector='[...document.querySelectorAll(".pm-conversation-preview")].filter(b=>b.querySelector("strong")?.textContent.trim()==='+JSON.stringify(listing.title)+')';
  const composer='document.querySelector(".pm-conversations__composer")';
  function ready(actor,expected){
    const rows=expected.map(m=>({body:m.body,mine:m.senderId===actor.sub}));
    return auth+'&&location.pathname==="/messages"&&(()=>{'+
      'const root='+root+';if(!root||root.querySelector("[role=alert]"))return false;'+
      'const link=root.querySelector(".pm-conversations__thread-head a");'+
      'if(link?.getAttribute("href")!=='+JSON.stringify('/annonces/'+encodeURIComponent(listing.id))+'||root.querySelector(".pm-conversations__thread-head h2")?.textContent.trim()!=='+JSON.stringify(listing.title)+')return false;'+
      'const rows=[...root.querySelectorAll(".pm-conversations__messages .pm-message")].map(c=>({body:c.querySelector("p")?.textContent,mine:c.classList.contains("is-mine")}));'+
      'return JSON.stringify(rows)==='+JSON.stringify(JSON.stringify(rows))+'&&!!'+composer+';})()';
  }
  async function observed(start,path,status){
    assert.ok(apiResponses.slice(start).some(r=>r.path===path&&r.status===status),'Missing browser HTTP '+status+' '+path);
  }
  async function select(conversation,actor,expected,start){
    await waitUntil('J00.5 exact conversation preview',auth+'&&location.pathname==="/messages"&&'+selector+'.length===1',120);
    assert.equal(await evaluate('(()=>{const buttons='+selector+';if(buttons.length!==1)return false;buttons[0].click();return true;})()'),true);
    await waitUntil('J00.5 exact private message thread',ready(actor,expected),120);
    await observed(start,'/api/conversations/'+conversation.id+'/messages',200);
    await observed(start,'/api/conversations/'+conversation.id+'/read',201);
  }
  return {
    openThread:async(conversation,actor,expected)=>{
      const start=apiResponses.length;
      await journeyOpen('/messages','.pm-conversations','J00.5 conversations');
      await select(conversation,actor,expected,start);
      await observed(start,'/api/conversations',200);
    },
    send:async(conversation,actor,expected)=>{
      const last=expected.at(-1);
      const start=apiResponses.length;
      const fill='(()=>{const f='+composer+';const input=f?.querySelector("textarea");if(!input)return false;'+
        'Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(input,'+JSON.stringify(last.body)+');'+
        'input.dispatchEvent(new Event("input",{bubbles:true}));return true;})()';
      assert.equal(await evaluate(fill),true,'Missing real message composer');
      const button=composer+'?.querySelector("button[type=submit]")';
      await waitUntil('J00.5 send enabled','!!'+button+'&&!'+button+'.disabled',120);
      assert.equal(await evaluate('(()=>{const b='+button+';if(!b||b.disabled)return false;b.click();return true;})()'),true);
      await waitUntil('J00.5 sent message visible',ready(actor,expected)+'&&'+composer+'?.querySelector("textarea")?.value===""',120);
      await observed(start,'/api/conversations/'+conversation.id+'/messages',201);
    },
    switchUser:actor=>journeySwitchUser(actor.username),
    reload:async(conversation,actor,expected)=>{
      const before=await evaluate('performance.timeOrigin');
      assert.ok(Number.isFinite(before)&&before>0);
      const start=apiResponses.length;
      await command('Page.reload',{ignoreCache:true});
      await waitUntil('J00.5 new messages document','performance.timeOrigin>'+before+'&&performance.getEntriesByType("navigation")[0]?.type==="reload"&&location.pathname==="/messages"&&document.readyState!=="loading"',120);
      await select(conversation,actor,expected,start);
      await observed(start,'/api/conversations',200);
    },
    openOutside:async(target,expected)=>{
      const start=apiResponses.length;
      await journeyOpen('/messages','.pm-conversations','J00.5 outside participant');
      await waitUntil('J00.5 outside conversation list loaded',auth+'&&!!'+root+'&&!'+root+'.querySelector(".pm-conversations__list [role=status], .pm-conversations__messages [role=status], [role=alert]")&&[...document.querySelectorAll(".pm-conversation-preview strong")].every(e=>e.textContent.trim()!=="Annonce")',120);
      await observed(start,'/api/conversations',200);
      const forbidden=[target.title,...expected.map(m=>m.body)];
      assert.equal(await evaluate('(()=>{const text='+root+'?.innerText??"";return '+JSON.stringify(forbidden)+'.some(x=>text.includes(x));})()'),false,'Private content visible to third account');
    },
    screenshot:journeyScreenshot,
  };
}
