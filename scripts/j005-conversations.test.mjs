import assert from 'node:assert/strict';
import test from 'node:test';
import { runJ005Conversations, createConversationBrowserActions } from './j005-conversations.mjs';

function fixture(options={}){
  const listing={id:'don',title:'Donation'};
  const owner={sub:'owner'},member={sub:'member'},other={sub:'other'};
  const proposal={id:'proposal',targetListingId:listing.id,status:'PENDING',type:'DONATION_REQUEST'};
  const conversation={id:'conversation',proposalId:proposal.id,proposal,ownerId:owner.sub,requesterId:member.sub};
  let actor=member;
  const calls=[];
  const message=(body,senderId,id)=>({id,conversationId:conversation.id,body,senderId,readAt:null,createdAt:'2026-01-01T10:00:00Z'});
  const rows=[message('Recette Chrome M9 : 9bf-don',member.sub,'first')];
  const mark=()=>{if(!options.noReceipt)for(const row of rows)if(row.senderId!==actor.sub)row.readAt??='2026-01-01T10:01:00Z';};
  const read=async(who,path)=>{
    if(path==='/api/proposals/me')return [proposal];
    if(path==='/api/conversations')return who===other&&!options.leak?[]:options.duplicate?[conversation,conversation]:[conversation];
    assert.equal(path,'/api/conversations/conversation/messages');
    return structuredClone([...rows].reverse());
  };
  const input={projectName:'projet-indiv26-m6-ci',listing,owner,member,other,read,
    openThread:async(c,who)=>{assert.equal(c.id,conversation.id);assert.equal(who,actor);calls.push(['open',who.sub]);mark();},
    send:async(c,who,expected)=>{assert.equal(who,actor);calls.push(['send',who.sub]);if(!options.failedSend)rows.push(message(expected.at(-1).body,who.sub,'message-'+rows.length));},
    switchUser:async who=>{actor=who;calls.push(['switch',who.sub]);},
    reload:async()=>{calls.push(['reload']);if(options.changedReceipt)rows[0].readAt='2026-01-02T10:00:00Z';},
    openOutside:async()=>calls.push(['outside']),
    screenshot:async label=>calls.push(['shot',label]),
  };
  return {input,calls};
}

test('two participants send and read, reload, third account has no private thread',async()=>{
  const {input,calls}=fixture();
  await runJ005Conversations(input);
  assert.deepEqual(calls.filter(c=>c[0]==='send'),[['send','member'],['send','owner']]);
  assert.deepEqual(calls.filter(c=>c[0]==='switch').map(c=>c[1]),['owner','member','other','member']);
  assert.ok(calls.some(c=>c[0]==='reload'));
  assert.ok(calls.some(c=>c[0]==='outside'));
});

test('rejects duplicate thread, missing sends/receipts, changed persisted data and leaks',async()=>{
  for(const options of [{duplicate:true},{noReceipt:true},{failedSend:true},{changedReceipt:true},{leak:true}]){
    await assert.rejects(runJ005Conversations(fixture(options).input));
  }
});

test('isolated scope and three distinct actors required before UI action',async()=>{
  for(const mutate of [i=>{i.projectName='production';},i=>{i.other=i.owner;},i=>{i.listing.title='';}]){
    const {input,calls}=fixture();mutate(input);
    await assert.rejects(runJ005Conversations(input));
    assert.deepEqual(calls,[]);
  }
});

function browserFixture(options={}){
  const calls=[],apiResponses=[];
  const path='/api/conversations/conversation';
  const record=()=>{if(!options.noResponse)apiResponses.push(
    {path:'/api/conversations',status:200},{path:path+'/messages',status:200},{path:path+'/read',status:201},{path:path+'/messages',status:201});};
  const deps={base:'http://localhost:13001',listing:{id:'don',title:'Donation'},apiResponses,
    journeyOpen:async(...args)=>{calls.push(['open',...args]);record();},
    waitUntil:async(...args)=>calls.push(['wait',...args]),
    evaluate:async expression=>{calls.push(['eval',expression]);if(expression==='performance.timeOrigin')return options.badOrigin?0:1000;if(expression.includes('const forbidden')||expression.includes('.some(x=>text.includes(x))'))return Boolean(options.visibleLeak);record();return !options.disabled;},
    command:async(...args)=>{calls.push(['command',...args]);record();},
    journeySwitchUser:async name=>calls.push(['switch',name]),
    journeyScreenshot:async name=>calls.push(['shot',name]),
  };
  return {actions:createConversationBrowserActions(deps),calls,conversation:{id:'conversation'},actor:{sub:'member',username:'demo-user'},expected:[{body:'hello',senderId:'member'}]};
}

test('browser bindings select exact preview and thread, send and reload with fresh HTTP evidence',async()=>{
  const {actions,calls,conversation,actor,expected}=browserFixture();
  await actions.openThread(conversation,actor,expected);
  await actions.send(conversation,actor,expected);
  await actions.reload(conversation,actor,expected);
  await actions.switchUser(actor);
  await actions.openOutside({title:'Donation'},expected);
  await actions.screenshot('evidence');
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('/annonces/don')&&c[2].includes('hello')));
  assert.ok(calls.some(c=>c[0]==='wait'&&c[2].includes('performance.timeOrigin>1000')));
  assert.ok(calls.some(c=>c[0]==='eval'&&c[1].includes('HTMLTextAreaElement.prototype')));
  assert.deepEqual(calls.filter(c=>c[0]==='command'),[['command','Page.reload',{ignoreCache:true}]]);
});

test('browser bindings reject missing HTTP, disabled controls and outsider leak',async()=>{
  const {actions,conversation,actor,expected}=browserFixture({noResponse:true});
  await assert.rejects(actions.openThread(conversation,actor,expected),/Missing browser HTTP/);
  await assert.rejects(actions.send(conversation,actor,expected),/Missing browser HTTP/);
  await assert.rejects(actions.reload(conversation,actor,expected),/Missing browser HTTP/);
  await assert.rejects(actions.openOutside({title:'Donation'},expected),/Missing browser HTTP/);
  const disabled=browserFixture({disabled:true}).actions;
  await assert.rejects(disabled.openThread(conversation,actor,expected));
  await assert.rejects(disabled.send(conversation,actor,expected));
  await assert.rejects(browserFixture({badOrigin:true}).actions.reload(conversation,actor,expected));
  await assert.rejects(browserFixture({visibleLeak:true}).actions.openOutside({title:'Donation'},expected),/Private content/);
});
