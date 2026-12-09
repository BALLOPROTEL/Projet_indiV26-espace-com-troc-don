import assert from 'node:assert/strict';
import test from 'node:test';
import {runJ007Contact,createContactBrowserActions} from './j007-contact-lifecycle.mjs';

function setup(){
  const message='Message synthétique de recette navigateur J00 12345678-1234-1234-1234-123456789abc';
  const record={id:'synthetic-contact',name:'Recette J00',email:'recette-j00@example.invalid',subject:'SHOP',message,userId:null,status:'NEW',updatedAt:'initial'};
  const other={id:'other',status:'CLOSED',message:'Unrelated'};
  let rows=[record,other];
  const calls=[];
  const input={projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',gateway:'http://127.0.0.1:13000',admin:{sub:'admin',roles:['ADMIN']},message,
    read:async(actor,path)=>structuredClone(path.includes('?')?rows.filter(r=>r.status===path.split('=')[1]):rows),
    request:async(actor,path,method,status,body)=>calls.push([path,method,status,body]),
    open:async(row,status)=>calls.push(['open',status]),
    change:async(row,status)=>{calls.push(['change',status]);rows=rows.map(r=>r.id===row.id?{...r,status,updatedAt:status}:r);},
    reload:async(row,status)=>calls.push(['reload',status]),
    screenshot:async label=>calls.push(['shot',label]),
  };
  return {input,calls,mutate:fn=>{rows=fn(rows);}};
}
test('contact lifecycle includes reopen and final close',async()=>{
  const {input,calls}=setup();
  await runJ007Contact(input);
  assert.deepEqual(calls.filter(c=>c[0]==='change').map(c=>c[1]),['IN_PROGRESS','CLOSED','NEW','IN_PROGRESS','CLOSED']);
  assert.deepEqual(calls.filter(c=>c[0]==='reload').map(c=>c[1]),['IN_PROGRESS','CLOSED','NEW','IN_PROGRESS','CLOSED']);
  assert.deepEqual(calls.filter(c=>c[1]==='PATCH').map(c=>c[2]),[400,404]);
});
test('rejects non-isolated origin, wrong actor and fixture',async()=>{
  for(const override of [{gateway:'https://example.com'},{admin:{sub:'user',roles:['USER']}},{message:'real contact'}]){
    const {input}=setup();
    await assert.rejects(runJ007Contact({...input,...override}));
  }
});
test('rejects missing persistence',async()=>{
  const {input}=setup();
  input.change=async()=>{};
  await assert.rejects(runJ007Contact(input));
});
test('rejects changes to unrelated contacts',async()=>{
  const {input,mutate}=setup();
  const change=input.change;
  input.change=async(...args)=>{await change(...args);mutate(rows=>rows.map(r=>r.id==='other'?{...r,updatedAt:'changed'}:r));};
  await assert.rejects(runJ007Contact(input));
});
test('rejects incorrect status filter',async()=>{
  const {input}=setup();
  const read=input.read;
  input.read=(actor,path)=>read(actor,path.split('?')[0]);
  await assert.rejects(runJ007Contact(input));
});

function browserFixture(){
  const row={id:'synthetic-contact',name:'Recette J00',subject:'SHOP',message:'Synthetic message'};
  const list='/api/admin/contact';
  const update=list+'/'+row.id+'/status';
  const apiResponses=[];
  const calls=[];
  const input={
    base:'http://localhost:13001',apiResponses,
    journeyOpen:async(...args)=>{calls.push(['open',...args]);apiResponses.push({path:list,status:200});},
    evaluate:async expression=>{
      calls.push(['evaluate',expression]);
      if(expression==='performance.timeOrigin')return 123;
      apiResponses.push({path:update,status:200},{path:list,status:200});
      return true;
    },
    waitUntil:async(...args)=>calls.push(['wait',...args]),
    command:async(...args)=>{calls.push(['command',...args]);apiResponses.push({path:list,status:200});},
    journeyScreenshot:async label=>calls.push(['shot',label]),
  };
  return {input,row,list,update,calls};
}
test('browser adapter targets exact contact and verifies fresh evidence',async()=>{
  const {input,row,calls}=browserFixture();
  const actions=createContactBrowserActions(input);
  await actions.open(row,'NEW');
  await actions.change(row,'IN_PROGRESS');
  await actions.reload(row,'IN_PROGRESS');
  await actions.screenshot('contact');
  assert.deepEqual(calls.find(c=>c[0]==='open').slice(1,3),['/admin/contenus','.pm-admin-contact-list']);
  const selection=calls.find(c=>c[0]==='evaluate'&&c[1].includes('HTMLSelectElement'))[1];
  assert.ok(selection.includes(row.id)&&selection.includes('IN_PROGRESS')&&selection.includes('new Event("change"'));
  const waits=calls.filter(c=>c[0]==='wait');
  assert.ok(waits.some(c=>c[2].includes(row.message)&&c[2].includes(row.name)&&c[2].includes('NEW')));
  assert.ok(waits.some(c=>c[2].includes('Statut de la demande mis à jour.')));
  assert.ok(waits.some(c=>c[2].includes('performance.timeOrigin>123')&&c[2].includes('reload')));
  assert.deepEqual(calls.find(c=>c[0]==='command'),['command','Page.reload',{ignoreCache:true}]);
  assert.deepEqual(calls.at(-1),['shot','contact']);
});
test('browser adapter rejects stale or unsuccessful list responses',async()=>{
  const {input,row,list}=browserFixture();
  input.apiResponses.push({path:list,status:200});
  input.journeyOpen=async()=>input.apiResponses.push({path:list,status:403});
  await assert.rejects(createContactBrowserActions(input).open(row,'NEW'),/Missing fresh HTTP 200/);
});
test('browser adapter rejects failed selection and missing mutation evidence',async()=>{
  const {input,row,list}=browserFixture();
  input.evaluate=async()=>false;
  await assert.rejects(createContactBrowserActions(input).change(row,'CLOSED'));
  input.evaluate=async()=>{input.apiResponses.push({path:list,status:200});return true;};
  await assert.rejects(createContactBrowserActions(input).change(row,'CLOSED'),/Missing fresh HTTP 200.*status/);
});
test('browser adapter requires refreshed list after mutation and reload',async()=>{
  const {input,row,update}=browserFixture();
  input.evaluate=async expression=>{
    if(expression==='performance.timeOrigin')return 123;
    input.apiResponses.push({path:update,status:200});
    return true;
  };
  input.command=async()=>{};
  const actions=createContactBrowserActions(input);
  await assert.rejects(actions.change(row,'CLOSED'),/Missing fresh HTTP 200/);
  await assert.rejects(actions.reload(row,'CLOSED'),/Missing fresh HTTP 200/);
});
