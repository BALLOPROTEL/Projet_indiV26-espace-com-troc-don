import assert from 'node:assert/strict';
import { assertShopTarget } from './j00-shop-catalog.mjs';
import { accountMenuReady } from './m9-session-state.mjs';

const path='/api/admin/contact';
export async function runJ007Contact({projectName,base,gateway,admin,message,read,request,open,change,reload,screenshot}){
  for(const origin of [base,gateway])assertShopTarget(projectName,origin);
  assert.ok(admin.sub&&admin.roles.includes('ADMIN'));
  assert.match(message,/^Message synthétique de recette navigateur J00 [a-f0-9-]{36}$/);
  const before=await read(admin,path);
  const matches=before.filter(row=>row.message===message);
  assert.equal(matches.length,1);
  const row=matches[0];
  assert.ok(/^[a-z0-9-]+$/i.test(row.id));
  assert.equal(row.email,'recette-j00@example.invalid');
  assert.equal(row.name,'Recette J00');
  assert.equal(row.subject,'SHOP');
  assert.equal(row.status,'NEW');
  assert.equal(row.userId,null);
  const endpoint=path+'/'+row.id+'/status';
  const verify=async status=>{
    const current=await read(admin,path);
    assert.deepEqual(current.map(({updatedAt,...r})=>r),before.map(({updatedAt,...r})=>r.id===row.id?{...r,status}:r));
    assert.deepEqual(current.filter(r=>r.id!==row.id),before.filter(r=>r.id!==row.id));
    const filtered=await read(admin,path+'?status='+status);
    assert.deepEqual(filtered,current.filter(r=>r.status===status));
  };
  await open(row,'NEW');
  await request(admin,endpoint,'PATCH',400,{status:'INVALID'});
  await request(admin,path+'/j007-missing-contact/status','PATCH',404,{status:'CLOSED'});
  await verify('NEW');
  for(const status of ['IN_PROGRESS','CLOSED','NEW','IN_PROGRESS','CLOSED']){
    await change(row,status);
    await verify(status);
    await reload(row,status);
    await verify(status);
  }
  await screenshot('j007-contact-closed');
  console.log('[J00.7 Chrome] Contact receipt fixture, ADMIN status changes and reopen, fresh reload, filtered API, invalid status and missing ID, unrelated rows unchanged: PASS');
}

export function createContactBrowserActions({base,evaluate,waitUntil,command,journeyOpen,journeyScreenshot,apiResponses}){
  const auth=accountMenuReady(new URL(base).origin);
  const selector=row=>'[aria-label='+JSON.stringify('Statut de la demande '+row.id)+']';
  const ready=(row,status)=>auth+'&&location.pathname==="/admin/contenus"&&(()=>{const s=document.querySelector('+JSON.stringify(selector(row))+');const c=s?.closest("article");return !!c&&!s.disabled&&s.value==='+JSON.stringify(status)+'&&c.querySelector("strong")?.textContent.trim()==='+JSON.stringify(row.subject)+'&&c.querySelector("p")?.textContent==='+JSON.stringify(row.message)+'&&c.querySelector("small")?.textContent.startsWith('+JSON.stringify(row.name+' · ')+')&&!document.querySelector(".pm-admin-content .notice--error")&&document.querySelector(".pm-admin-content__toolbar button")?.disabled===false;})()';
  const observed=(start,p)=>assert.ok(apiResponses.slice(start).some(r=>r.path===p&&r.status===200),'Missing fresh HTTP 200 '+p);
  const wait=(row,status)=>waitUntil('J00.7 Contact '+status,ready(row,status),120);
  return {
    open:async(row,status)=>{
      const start=apiResponses.length;
      await journeyOpen('/admin/contenus','.pm-admin-contact-list','J00.7 Contact inbox');
      await wait(row,status);
      observed(start,path);
    },
    change:async(row,status)=>{
      const start=apiResponses.length;
      assert.equal(await evaluate('(()=>{const s=document.querySelector('+JSON.stringify(selector(row))+');if(!s||s.disabled||s.value==='+JSON.stringify(status)+')return false;Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(s,'+JSON.stringify(status)+');s.dispatchEvent(new Event("change",{bubbles:true}));return true;})()'),true);
      await waitUntil('J00.7 Contact update notice','document.querySelector(".pm-admin-content .notice--success")?.textContent==="Statut de la demande mis à jour."',120);
      await wait(row,status);
      observed(start,path+'/'+row.id+'/status');
      observed(start,path);
    },
    reload:async(row,status)=>{
      const before=await evaluate('performance.timeOrigin');
      const start=apiResponses.length;
      await command('Page.reload',{ignoreCache:true});
      await waitUntil('J00.7 Contact reload','performance.timeOrigin>'+before+'&&performance.getEntriesByType("navigation")[0]?.type==="reload"',120);
      await wait(row,status);
      observed(start,path);
    },
    screenshot:journeyScreenshot,
  };
}
