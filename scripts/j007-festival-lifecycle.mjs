import assert from 'node:assert/strict';
import { assertShopTarget } from './j00-shop-catalog.mjs';
import { accountMenuReady } from './m9-session-state.mjs';

const adminPath='/api/admin/festival';
const publicPath='/api/festival';
const fields={slug:'Slug publication festival',title:'Titre publication festival',location:'Lieu festival',startsAt:'Début festival',endsAt:'Fin festival',summary:'Résumé publication festival',body:'Contenu publication festival'};
const rangeError='endsAt must be after or equal to startsAt';

export async function runJ007Festival({projectName,base,gateway,fixture,admin,member,read,request,openAdmin,invalid,create,action,openList,expand,reload,switchUser,screenshot}){
  for(const origin of [base,gateway])assertShopTarget(projectName,origin);
  assert.match(fixture.slug,/^j007-festival-[a-f0-9]{8}$/);
  assert.ok(admin.sub&&member.sub&&admin.sub!==member.sub&&admin.roles.includes('ADMIN')&&!member.roles.includes('ADMIN'));
  assert.ok(Number.isFinite(Date.parse(fixture.startsAt))&&Date.parse(fixture.endsAt)>Date.parse(fixture.startsAt));
  const all=()=>read(admin,adminPath);
  const own=async()=>{const rows=(await all()).filter(r=>r.slug===fixture.slug);assert.equal(rows.length,1);return rows[0];};
  const baseline=await all();
  const baselinePublic=await request(null,publicPath,'GET',200);
  assert.ok(![...baseline,...baselinePublic].some(r=>r.slug===fixture.slug||r.title===fixture.title));
  const detail=publicPath+'/'+encodeURIComponent(fixture.slug);
  async function hidden(item){
    assert.deepEqual(await request(null,publicPath,'GET',200),baselinePublic);
    await request(null,detail,'GET',404);
    await openList(item,false);
  }
  function sameFields(row,expected){for(const key of Object.keys(fields))assert.equal(row[key],expected[key]);}
  await openAdmin();
  await invalid();
  assert.deepEqual(await all(),baseline);
  await create({...fixture,startsAt:fixture.endsAt,endsAt:fixture.startsAt},false);
  assert.deepEqual(await all(),baseline,'Invalid date range must not persist');
  await create(fixture,true);
  const draft=await own();
  assert.ok(draft.id);
  sameFields(draft,fixture);
  assert.equal(draft.status,'DRAFT');
  assert.equal(draft.publishedAt,null);
  await request(admin,adminPath,'POST',409,fixture);
  const path=adminPath+'/'+encodeURIComponent(draft.id);
  // PATCH is an existing API-only operation; reject a partial update that reverses the range.
  await request(admin,path,'PATCH',400,{endsAt:new Date(Date.parse(fixture.startsAt)-60000).toISOString()});
  assert.deepEqual(await own(),draft);
  await switchUser(member);
  await hidden(draft);
  await switchUser(admin);
  const changes={title:fixture.title+' modifié',location:fixture.location+' - salle B',endsAt:new Date(Date.parse(fixture.endsAt)+3600000).toISOString()};
  const edited=await request(admin,path,'PATCH',200,changes);
  assert.deepEqual(await own(),edited);
  sameFields(edited,{...fixture,...changes});
  assert.equal(edited.id,draft.id);
  assert.equal(edited.status,'DRAFT');
  assert.equal(edited.publishedAt,null);
  await request(null,detail,'GET',404);
  await openAdmin(edited,'DRAFT');
  await action(edited,'publish');
  const published=await own();
  sameFields(published,edited);
  assert.equal(published.id,draft.id);
  assert.equal(published.status,'PUBLISHED');
  assert.ok(Number.isFinite(Date.parse(published.publishedAt)));
  assert.deepEqual(await request(null,detail,'GET',200),published);
  const visible=await request(null,publicPath,'GET',200);
  assert.deepEqual(visible.filter(r=>r.slug===fixture.slug),[published]);
  assert.deepEqual(visible.filter(r=>r.slug!==fixture.slug),baselinePublic);
  await switchUser(member);
  await openList(published,true);
  await expand(published);
  await screenshot('j007-festival-expanded');
  await reload(published);
  await expand(published);
  await switchUser(admin);
  await openAdmin(published,'PUBLISHED');
  await action(published,'archive');
  const archived=await own();
  sameFields(archived,published);
  assert.equal(archived.id,draft.id);
  assert.equal(archived.status,'ARCHIVED');
  assert.equal(archived.publishedAt,published.publishedAt);
  await request(admin,path+'/publish','POST',409);
  await request(admin,path,'PATCH',409,{title:'Modification interdite'});
  assert.deepEqual(await own(),archived);
  await switchUser(member);
  await hidden(archived);
  await screenshot('j007-festival-archived-public');
  await switchUser(admin);
  await openAdmin(archived,'ARCHIVED');
  assert.deepEqual((await all()).filter(r=>r.slug!==fixture.slug),baseline);
  await screenshot('j007-festival-archived-admin');
  console.log('[J00.7 Chrome] Festival reversed dates 400, draft 201, API partial date guard/edit, publish, public metadata/expanded body/reload and archive/404: PASS');
}

export function createFestivalBrowserActions({base,evaluate,waitUntil,command,journeyOpen,journeySwitchUser,journeyScreenshot,apiResponses}){
  const auth=accountMenuReady(new URL(base).origin);
  const panel='document.querySelector(\'section[aria-labelledby="admin-festival-title"]\')';
  const form=panel+'?.querySelector(".pm-admin-content__form")';
  const observe=(start,path,status)=>assert.ok(apiResponses.slice(start).some(r=>r.path===path&&r.status===status),'Missing browser HTTP '+status+' '+path);
  const adminReady=auth+'&&location.pathname==="/admin/contenus"&&document.querySelector(".pm-admin-content__toolbar button")?.textContent.trim()==="Actualiser"&&!document.querySelector(".pm-admin-content__toolbar button")?.disabled&&!document.querySelector(".pm-admin-content [role=alert]")';
  const adminCards='[...'+panel+'.querySelectorAll(".pm-admin-content__list article")]';
  function cardReady(item,status){
    const labels=status==='DRAFT'?['Publier','Archiver']:status==='PUBLISHED'?['Archiver']:[];
    return adminReady+'&&(()=>{const cards='+adminCards+'.filter(c=>c.querySelector("small")?.textContent.trim()==='+JSON.stringify(status+' · /'+item.slug)+');if(cards.length!==1)return false;const c=cards[0];return c.querySelector("strong")?.textContent.trim()==='+JSON.stringify(item.title)+'&&JSON.stringify([...c.querySelectorAll("button")].filter(b=>!b.disabled).map(b=>b.textContent.trim()))==='+JSON.stringify(JSON.stringify(labels))+';})()';
  }
  const publicCards=item=>'[...document.querySelectorAll("#festival-feed-title ~ .pm-news-grid .pm-editorial-real-card")].filter(c=>c.querySelector("h3")?.textContent==='+JSON.stringify(item.title)+')';
  function listReady(item,visible,expanded=false){
    const cards=publicCards(item);
    const ready=auth+'&&location.pathname==="/festival"&&!document.querySelector(".pm-prototype-page [aria-busy=true],.pm-prototype-page [role=alert]")&&';
    if(!visible)return ready+cards+'.length===0';
    return ready+'(()=>{const cards='+cards+';if(cards.length!==1)return false;const c=cards[0];const d=c.querySelector("details");const meta=Object.fromEntries([...c.querySelectorAll("dl > div")].map(r=>[r.querySelector("dt")?.textContent,r.querySelector("dd")?.textContent]));return c.querySelector(":scope > p")?.textContent==='+JSON.stringify(item.summary)+'&&meta.Lieu==='+JSON.stringify(item.location)+'&&c.querySelector("time")?.getAttribute("datetime")==='+JSON.stringify(item.startsAt)+'&&c.querySelector("time")?.textContent===new Intl.DateTimeFormat("fr-FR",{dateStyle:"long"}).format(new Date('+JSON.stringify(item.startsAt)+'))&&d?.querySelector("summary")?.textContent.trim()==="Lire la publication"&&d.open==='+expanded+(expanded?'&&JSON.stringify([...d.querySelectorAll(".pm-editorial-real-card__body p")].map(p=>p.textContent))==='+JSON.stringify(JSON.stringify(item.body.split(/\n{2,}/))):'')+';})()';
  }
  async function click(expression){
    assert.equal(await evaluate('(()=>{const b='+expression+';if(!b||b.disabled)return false;b.click();return true;})()'),true,'Missing enabled festival control');
  }
  return {
    switchUser:actor=>journeySwitchUser(actor.username),
    openAdmin:async(item,status)=>{
      const start=apiResponses.length;
      await journeyOpen('/admin/contenus','.pm-admin-content','J00.7 festival administration');
      await waitUntil('J00.7 loaded festival admin',item?cardReady(item,status):adminReady,120);
      observe(start,adminPath,200);
    },
    invalid:async()=>assert.equal(await evaluate(form+'?.querySelector("button")?.disabled===true'),true),
    create:async(item,valid)=>{
      const values=Object.fromEntries(Object.entries(fields).map(([key,label])=>[label,item[key]]));
      assert.equal(await evaluate('(()=>{const f='+form+';if(!f)return false;for(const [label,value] of Object.entries('+JSON.stringify(values)+')){const el=[...f.querySelectorAll("input,textarea")].find(e=>e.getAttribute("aria-label")===label);if(!el)return false;const proto=el.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;let input=value;if(el.type==="datetime-local"){const d=new Date(value);const local=new Date(d.getTime()-d.getTimezoneOffset()*60000);input=local.toISOString().slice(0,16);}Object.getOwnPropertyDescriptor(proto,"value").set.call(el,input);el.dispatchEvent(new Event("input",{bubbles:true}));if(el.value!==input)return false;}return true;})()'),true);
      await waitUntil('J00.7 filled festival form',form+'?.querySelector("button")?.disabled===false',120);
      const start=apiResponses.length;
      await click(form+'?.querySelector("button")');
      await waitUntil('J00.7 festival submit '+valid,valid?cardReady(item,'DRAFT')+'&&document.querySelector(".pm-admin-content [role=status]")?.textContent.trim()==="Publication créée en brouillon."':auth+'&&document.querySelector(".pm-admin-content [role=alert]")?.textContent.includes('+JSON.stringify(rangeError)+')&&'+form+'?.querySelector("button")?.disabled===false',120);
      observe(start,adminPath,valid?201:400);
    },
    action:async(item,action)=>{
      assert.ok(['publish','archive'].includes(action));
      const label=action==='publish'?'Publier':'Archiver';
      const status=action==='publish'?'PUBLISHED':'ARCHIVED';
      const start=apiResponses.length;
      await click('(()=>{const c='+adminCards+'.find(c=>c.querySelector("small")?.textContent.trim()==='+JSON.stringify(item.status+' · /'+item.slug)+');return [...(c?.querySelectorAll("button")??[])].find(b=>b.textContent.trim()==='+JSON.stringify(label)+');})()');
      await waitUntil('J00.7 festival '+label,cardReady(item,status),120);
      observe(start,adminPath+'/'+encodeURIComponent(item.id)+'/'+action,200);
    },
    openList:async(item,visible)=>{
      const start=apiResponses.length;
      await journeyOpen('/festival','#festival-feed-title','J00.7 public festival');
      await waitUntil('J00.7 festival visibility',listReady(item,visible),120);
      observe(start,publicPath,200);
    },
    expand:async item=>{
      await click(publicCards(item)+'[0]?.querySelector("details:not([open]) summary")');
      await waitUntil('J00.7 exact expanded festival body',listReady(item,true,true),120);
    },
    reload:async item=>{
      const before=await evaluate('performance.timeOrigin');
      assert.ok(Number.isFinite(before)&&before>0);
      const start=apiResponses.length;
      await command('Page.reload',{ignoreCache:true});
      await waitUntil('J00.7 new festival document','performance.timeOrigin>'+before+'&&performance.getEntriesByType("navigation")[0]?.type==="reload"&&'+listReady(item,true),120);
      observe(start,publicPath,200);
    },
    screenshot:journeyScreenshot,
  };
}
