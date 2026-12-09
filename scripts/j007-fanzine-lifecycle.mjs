import assert from 'node:assert/strict';
import { assertShopTarget } from './j00-shop-catalog.mjs';
import { accountMenuReady } from './m9-session-state.mjs';

const adminPath='/api/admin/fanzines';
const publicPath='/api/fanzines';
const adminRoute='/admin/contenus';
const readerRoute=slug=>'/fanzines/lecteur?slug='+encodeURIComponent(slug);
const fields={slug:'Slug fanzine',title:'Titre fanzine',issueLabel:'Numéro ou édition',excerpt:'Résumé fanzine',body:'Contenu fanzine'};

export async function runJ007Fanzine({projectName,base,gateway,fixture,admin,member,read,request,openAdmin,invalid,create,action,openList,reader,missing,reload,switchUser,screenshot}){
  for(const origin of [base,gateway])assertShopTarget(projectName,origin);
  assert.match(fixture.slug,/^j007-fanzine-[a-f0-9]{8}$/);
  assert.ok(admin.sub&&member.sub&&admin.sub!==member.sub&&admin.roles.includes('ADMIN')&&!member.roles.includes('ADMIN'));
  const all=()=>read(admin,adminPath);
  const own=async()=>{const rows=(await all()).filter(r=>r.slug===fixture.slug);assert.equal(rows.length,1);return rows[0];};
  const publicDetail=publicPath+'/'+encodeURIComponent(fixture.slug);
  const baseline=await all();
  assert.ok(!baseline.some(r=>r.slug===fixture.slug));
  const baselinePublic=await request(null,publicPath,'GET',200);
  assert.ok(!baselinePublic.some(r=>r.slug===fixture.slug));
  async function hidden(){
    assert.deepEqual(await request(null,publicPath,'GET',200),baselinePublic);
    await request(null,publicDetail,'GET',404);
    await openList(fixture,false);
    await missing(fixture);
  }
  await openAdmin();
  await invalid();
  assert.deepEqual(await all(),baseline);
  await create(fixture);
  const draft=await own();
  assert.ok(draft.id);
  for(const key of Object.keys(fields))assert.equal(draft[key],fixture[key]);
  assert.equal(draft.status,'DRAFT');
  assert.equal(draft.publishedAt,null);
  await request(admin,adminPath,'POST',409,fixture);
  assert.deepEqual(await own(),draft);
  await switchUser(member);
  await hidden();
  await switchUser(admin);
  // PATCH is implemented in the backend but there is no UI edit form.
  const changes={title:fixture.title+' modifié',body:fixture.body+'\n\nDernier paragraphe de recette.'};
  const edited=await request(admin,adminPath+'/'+encodeURIComponent(draft.id),'PATCH',200,changes);
  assert.deepEqual(await own(),edited);
  assert.equal(edited.status,'DRAFT');
  assert.equal(edited.publishedAt,null);
  for(const key of Object.keys(fields))assert.equal(edited[key],changes[key]??fixture[key]);
  assert.equal(edited.id,draft.id);
  await request(null,publicDetail,'GET',404);
  await openAdmin(edited,'DRAFT');
  await action(edited,'publish');
  const published=await own();
  assert.equal(published.id,draft.id);
  assert.equal(published.status,'PUBLISHED');
  assert.ok(Number.isFinite(Date.parse(published.publishedAt)));
  for(const key of Object.keys(fields))assert.equal(published[key],edited[key]);
  assert.deepEqual(await request(null,publicDetail,'GET',200),published);
  const visible=await request(null,publicPath,'GET',200);
  assert.deepEqual(visible.filter(r=>r.slug===fixture.slug),[published]);
  assert.deepEqual(visible.filter(r=>r.slug!==fixture.slug),baselinePublic);
  await switchUser(member);
  await openList(published,true);
  await reader(published);
  await reload(published);
  await screenshot('j007-fanzine-reader');
  await switchUser(admin);
  await openAdmin(published,'PUBLISHED');
  await action(published,'archive');
  const archived=await own();
  assert.equal(archived.id,draft.id);
  assert.equal(archived.status,'ARCHIVED');
  assert.equal(archived.publishedAt,published.publishedAt);
  for(const key of Object.keys(fields))assert.equal(archived[key],published[key]);
  await request(admin,adminPath+'/'+encodeURIComponent(draft.id)+'/publish','POST',409);
  await request(admin,adminPath+'/'+encodeURIComponent(draft.id),'PATCH',409,{title:'Modification interdite'});
  assert.deepEqual(await own(),archived);
  await switchUser(member);
  await hidden();
  await screenshot('j007-fanzine-archived-public');
  await switchUser(admin);
  await openAdmin(archived,'ARCHIVED');
  assert.deepEqual((await all()).filter(r=>r.slug!==fixture.slug),baseline);
  await screenshot('j007-fanzine-archived-admin');
  console.log('[J00.7 Chrome] Fanzine draft/201, API-only edit and duplicate 409, public list/reader/reload, archive/404 and terminal guards: PASS');
}

export function createFanzineBrowserActions({base,evaluate,waitUntil,command,journeyOpen,journeySwitchUser,journeyScreenshot,apiResponses}){
  const origin=new URL(base).origin;
  const auth=accountMenuReady(origin);
  const panel='document.querySelector(\'section[aria-labelledby="admin-fanzines-title"]\')';
  const form=panel+'?.querySelector(".pm-admin-content__form")';
  const path=slug=>publicPath+'/'+encodeURIComponent(slug);
  const observe=(start,p,status)=>assert.ok(apiResponses.slice(start).some(r=>r.path===p&&r.status===status),'Missing browser HTTP '+status+' '+p);
  const adminReady=auth+'&&location.pathname==="/admin/contenus"&&document.querySelector(".pm-admin-content__toolbar button")?.textContent.trim()==="Actualiser"&&!document.querySelector(".pm-admin-content__toolbar button")?.disabled&&!document.querySelector(".pm-admin-content [role=alert]")';
  function cardReady(item,status){
    const labels=status==='DRAFT'?['Publier','Archiver']:status==='PUBLISHED'?['Archiver']:[];
    return adminReady+'&&(()=>{const cards=[...'+panel+'.querySelectorAll(".pm-admin-content__list article")].filter(c=>c.querySelector("small")?.textContent.trim()==='+JSON.stringify(status+' · /'+item.slug)+');if(cards.length!==1)return false;const c=cards[0];return c.querySelector("strong")?.textContent.trim()==='+JSON.stringify(item.title)+'&&JSON.stringify([...c.querySelectorAll("button")].filter(b=>!b.disabled).map(b=>b.textContent.trim()))==='+JSON.stringify(JSON.stringify(labels))+';})()';
  }
  const link=item=>'.pm-editorial-real-card a[href="'+readerRoute(item.slug)+'"]';
  function readerReady(item){
    return auth+'&&location.pathname==="/fanzines/lecteur"&&new URLSearchParams(location.search).get("slug")==='+JSON.stringify(item.slug)+'&&(()=>{const a=document.querySelector(".pm-reader-real__article");if(!a||document.querySelector(".pm-reader-real [role=alert]"))return false;return a.querySelector("h1")?.textContent==='+JSON.stringify(item.title)+'&&a.querySelector(".pm-overline")?.textContent==='+JSON.stringify(item.issueLabel)+'&&a.querySelector(".pm-reader-real__lead")?.textContent==='+JSON.stringify(item.excerpt)+'&&a.querySelector("time")?.getAttribute("datetime")==='+JSON.stringify(item.publishedAt)+'&&JSON.stringify([...a.querySelectorAll(".pm-reader-real__body p")].map(p=>p.textContent))==='+JSON.stringify(JSON.stringify(item.body.split(/\n{2,}/)))+';})()';
  }
  async function click(expression){
    assert.equal(await evaluate('(()=>{const b='+expression+';if(!b||b.disabled)return false;b.click();return true;})()'),true,'Missing enabled fanzine control');
  }
  return {
    switchUser:actor=>journeySwitchUser(actor.username),
    openAdmin:async(item,status)=>{
      const start=apiResponses.length;
      await journeyOpen(adminRoute,'.pm-admin-content','J00.7 fanzine administration');
      await waitUntil('J00.7 loaded fanzine admin',item?cardReady(item,status):adminReady,120);
      observe(start,adminPath,200);
    },
    invalid:async()=>{
      assert.equal(await evaluate(form+'?.querySelector("button")?.disabled===true'),true,'Empty fanzine must not be submittable');
    },
    create:async item=>{
      const values=Object.fromEntries(Object.entries(fields).map(([key,label])=>[label,item[key]]));
      assert.equal(await evaluate('(()=>{const f='+form+';if(!f)return false;for(const [label,value] of Object.entries('+JSON.stringify(values)+')){const el=[...f.querySelectorAll("input,textarea")].find(e=>e.getAttribute("aria-label")===label);if(!el)return false;const proto=el.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,"value").set.call(el,value);el.dispatchEvent(new Event("input",{bubbles:true}));}return true;})()'),true);
      await waitUntil('J00.7 valid fanzine form',form+'?.querySelector("button")?.disabled===false',120);
      const start=apiResponses.length;
      await click(form+'?.querySelector("button")');
      await waitUntil('J00.7 exact fanzine DRAFT',cardReady(item,'DRAFT')+'&&document.querySelector(".pm-admin-content [role=status]")?.textContent.trim()==="Fanzine créé en brouillon."',120);
      observe(start,adminPath,201);
    },
    action:async(item,action)=>{
      assert.ok(['publish','archive'].includes(action));
      const label=action==='publish'?'Publier':'Archiver';
      const status=action==='publish'?'PUBLISHED':'ARCHIVED';
      const start=apiResponses.length;
      await click('[...'+panel+'.querySelectorAll(".pm-admin-content__list article")].find(c=>c.querySelector("small")?.textContent.trim()==='+JSON.stringify(item.status+' · /'+item.slug)+')?.querySelectorAll("button")&&[...'+panel+'.querySelectorAll(".pm-admin-content__list article")].find(c=>c.querySelector("small")?.textContent.trim()==='+JSON.stringify(item.status+' · /'+item.slug)+')?.querySelector("button"+'+JSON.stringify(action==='publish'?':first-child':':last-child')+')');
      await waitUntil('J00.7 fanzine '+label,cardReady(item,status),120);
      observe(start,adminPath+'/'+encodeURIComponent(item.id)+'/'+action,200);
    },
    openList:async(item,visible)=>{
      const start=apiResponses.length;
      await journeyOpen('/fanzines','#fanzines-title','J00.7 public fanzines');
      const target=JSON.stringify(link(item));
      await waitUntil('J00.7 public fanzine visibility',auth+'&&location.pathname==="/fanzines"&&!document.querySelector(".pm-prototype-page [aria-busy=true],.pm-prototype-page [role=alert]")&&'+(visible?'(()=>{const links=[...document.querySelectorAll('+target+')];if(links.length!==1)return false;const c=links[0].closest("article");return c.querySelector("h3")?.textContent==='+JSON.stringify(item.title)+'&&c.querySelector("p")?.textContent==='+JSON.stringify(item.excerpt)+'&&c.querySelector("small")?.textContent==='+JSON.stringify(item.issueLabel)+';})()':'!document.querySelector('+target+')'),120);
      observe(start,publicPath,200);
    },
    reader:async item=>{
      const start=apiResponses.length;
      await click('document.querySelector('+JSON.stringify(link(item))+')');
      await waitUntil('J00.7 exact reader',readerReady(item),120);
      observe(start,path(item.slug),200);
    },
    missing:async item=>{
      const start=apiResponses.length;
      await journeyOpen(readerRoute(item.slug),'.pm-reader-real [role=alert]','J00.7 unavailable fanzine');
      await waitUntil('J00.7 no private reader content',auth+'&&!document.querySelector(".pm-reader-real__article")&&document.querySelector(".pm-reader-real [role=alert]")?.textContent.includes("Fanzine not found")',120);
      observe(start,path(item.slug),404);
    },
    reload:async item=>{
      const before=await evaluate('performance.timeOrigin');
      assert.ok(Number.isFinite(before)&&before>0);
      const start=apiResponses.length;
      await command('Page.reload',{ignoreCache:true});
      await waitUntil('J00.7 new reader document','performance.timeOrigin>'+before+'&&performance.getEntriesByType("navigation")[0]?.type==="reload"&&'+readerReady(item),120);
      observe(start,path(item.slug),200);
    },
    screenshot:journeyScreenshot,
  };
}
