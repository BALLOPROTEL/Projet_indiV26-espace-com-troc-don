import assert from 'node:assert/strict';
import test from 'node:test';
import { Script } from 'node:vm';
import { createPrivacyFixture } from './j007-privacy-fixture.mjs';

const member={sub:'00000000-0000-4000-8000-000000000001',username:'demo-privacy-j007',roles:['USER']};
const other={sub:'00000000-0000-4000-8000-000000000002',username:'demo-user',roles:['USER']};
const config={projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',gateway:'http://127.0.0.1:13000',issuer:'http://localhost:18081',member,other,png:Buffer.from('synthetic')};

test('fixture refuses wrong project, remote or alternate ports and non-disposable identities',()=>{
  let called=false;
  const runCommand=()=>{called=true;return {status:0,stdout:'null'};};
  for(const override of [
    {projectName:'production'},{base:'https://example.com'},{gateway:'http://127.0.0.1:13009'},
    {issuer:'http://localhost:8080'},{member:{...member,username:'demo-user'}},
    {member:{...member,sub:'invalid'}},{member:{...member,roles:['USER','ADMIN']}},
    {other:{...other,sub:member.sub}},{other:{...other,username:'demo-admin'}},
  ])assert.throws(()=>createPrivacyFixture({...config,...override,runCommand}));
  assert.equal(called,false);
});

test('fixture commands remain local, isolated and scoped to their generated identifiers',()=>{
  const calls=[];
  const runCommand=(command,args,options)=>{
    assert.equal(command,'/usr/bin/docker');
    assert.deepEqual(args.slice(0,8),['--host','unix:///var/run/docker.sock','compose','--project-name','projet-indiv26-m6-ci','-f','compose.yaml','exec']);
    assert.equal(options.env.DOCKER_HOST,'unix:///var/run/docker.sock');
    assert.equal(options.env.DOCKER_CONTEXT,'');
    assert.equal(options.timeout,60000);
    assert.ok(options.input.includes(member.sub)&&options.input.includes(other.sub));
    assert.doesNotThrow(()=>new Script(options.input));
    calls.push({service:args[9],source:options.input});
    return {status:0,stdout:JSON.stringify({service:args[9]})};
  };
  const fixture=createPrivacyFixture({...config,runCommand});
  assert.match(fixture.listing,/^j007-privacy-[0-9a-f-]+-listing$/);
  assert.throws(()=>fixture.bindContact('bad/id'));
  fixture.bindContact('synthetic-contact');
  fixture.seed();
  assert.deepEqual(calls.map(c=>c.service),['catalog-service','marketplace-service','commerce-service','notification-service']);
  assert.ok(calls.every(c=>c.source.includes(fixture.listing)&&c.source.includes(fixture.image)));
  assert.ok(calls[0].source.includes('PutObjectCommand'));
  const snapshot=fixture.snapshot();
  assert.deepEqual(snapshot,{catalog:{service:'catalog-service'},marketplace:{service:'marketplace-service'},commerce:{service:'commerce-service'},notification:{service:'notification-service'}});
  assert.ok(calls[4].source.includes('HeadObjectCommand')&&calls[4].source.includes('synthetic-contact'));
  fixture.guard('marketplace');
  fixture.guard('commerce');
  fixture.guard('ready');
  assert.deepEqual(calls.slice(8).map(c=>c.service),['catalog-service','marketplace-service','marketplace-service','commerce-service','commerce-service']);
  assert.ok(calls[9].source.includes('IN_PROGRESS')&&calls[11].source.includes('AWAITING_PAYMENT')&&calls[12].source.includes('CANCELLED'));
  assert.throws(()=>fixture.guard('unknown'));
});
test('failed local command is fatal and prevents subsequent mutations',()=>{
  let count=0;
  const fixture=createPrivacyFixture({...config,runCommand:()=>{count++;return {status:1,stdout:''};}});
  assert.throws(()=>fixture.seed(),/Isolated privacy fixture operation failed: catalog-service/);
  assert.equal(count,1);
});


test('historical replay uses only the isolated event and requires consumer acknowledgement and an absent row',async()=>{
  let eventId;
  let mode='ok';
  let calls=0;
  const runCommand=(command,args,options)=>{
    assert.equal(command,'/usr/bin/docker');
    assert.equal(args[4],config.projectName);
    assert.equal(options.env.DOCKER_HOST,'unix:///var/run/docker.sock');
    calls++;
    if(args[7]==='logs'){
      assert.equal(args.at(-1),'notification-service');
      return {status:0,stdout:'Duplicate RabbitMQ event ignored: '+eventId};
    }
    assert.equal(args[9],'notification-service');
    assert.doesNotThrow(()=>new Script(options.input));
    if(options.input.includes('createConfirmChannel'))return {status:0,stdout:'true'};
    return {status:0,stdout:mode==='ok'?'null':'{"eventId":"unexpected"}'};
  };
  const fixture=createPrivacyFixture({...config,runCommand});
  eventId=fixture.listing.replace(/-listing$/,'-event');
  const event={eventId,data:{ownerId:member.sub}};
  await assert.rejects(fixture.replayAfterPurge({...event,eventId:'unrelated'}));
  await assert.rejects(fixture.replayAfterPurge({...event,data:{ownerId:other.sub}}));
  assert.equal(calls,0);
  await fixture.replayAfterPurge(event);
  assert.equal(calls,3);
  mode='bad';
  await assert.rejects(fixture.replayAfterPurge(event),/Purged notification returned/);
});
