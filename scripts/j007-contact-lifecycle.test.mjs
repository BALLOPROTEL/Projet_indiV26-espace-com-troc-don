import assert from 'node:assert/strict';
import test from 'node:test';
import {runJ007Contact} from './j007-contact-lifecycle.mjs';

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
