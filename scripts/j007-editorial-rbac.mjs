import assert from 'node:assert/strict';
import { assertShopTarget } from './j00-shop-catalog.mjs';
import { accountMenuReady, anonymousHeaderReady } from './m9-session-state.mjs';

const route='/admin/contenus';
const lists=['/api/admin/fanzines','/api/admin/festival','/api/admin/contact'];
const absent='j007-nonexistent-editorial-fixture';
const endpoints=[
  ...lists.map(path=>({path,method:'GET'})),
  ...lists.slice(0,2).flatMap(path=>[
    {path,method:'POST',body:{}},
    {path:path+'/'+absent,method:'PATCH',body:{}},
    ...['publish','archive'].map(action=>({path:path+'/'+absent+'/'+action,method:'POST'})),
  ]),
  {path:lists[2]+'/'+absent+'/status',method:'PATCH',body:{status:'CLOSED'}},
  {path:lists[2]+'/'+absent+'/anonymize',method:'POST'},
];

function projectRows([fanzines,festival,contacts]){
  const editorial=rows=>rows.map(row=>({title:row.title,marker:row.status+' · /'+row.slug,
    actions:row.status==='DRAFT'?['Publier','Archiver']:row.status==='PUBLISHED'?['Archiver']:[]}));
  return {
    fanzines:editorial(fanzines),festival:editorial(festival),
    contacts:contacts.map(row=>({label:row.subject+(row.privacyAction?' · '+row.privacyAction:''),
      message:row.message,id:row.id,status:row.status})),
  };
}

export async function runJ007EditorialRbac({projectName,base,gateway,admin,member,moderator,request,read,switchUser,deny,open,refresh,reload,screenshot}){
  for(const origin of [base,gateway])assertShopTarget(projectName,origin);
  assert.ok([admin,member,moderator].every(actor=>actor.sub&&actor.value));
  assert.equal(new Set([admin.sub,member.sub,moderator.sub]).size,3);
  assert.ok(admin.roles.includes('ADMIN')&&member.roles.includes('USER')&&moderator.roles.includes('MODERATOR'));
  assert.ok(!member.roles.includes('ADMIN')&&!moderator.roles.includes('ADMIN'));
  const load=()=>Promise.all(lists.map(path=>read(admin,path)));
  const before=await load();
  assert.ok(before.every(Array.isArray));
  for(const rows of before)assert.equal(new Set(rows.map(row=>row.id)).size,rows.length);
  assert.ok(before[2].length>0,'Expected existing synthetic J00.1 Contact receipt');
  for(const actor of [null,member,moderator]){
    for(const endpoint of endpoints)await request(actor,endpoint,actor?403:401);
    if(actor){
      await switchUser(actor);
      await deny();
      await screenshot('j007-editorial-denied-'+actor.username);
    }
  }
  assert.deepEqual(await load(),before,'Denied requests must not modify editorial records');
  await switchUser(admin);
  const expected=projectRows(before);
  await open(expected);
  await refresh(expected);
  await reload(expected);
  assert.deepEqual(await load(),before,'Read-only administration must not modify records');
  await screenshot('j007-editorial-admin-lists');
  console.log('[J00.7 Chrome] Editorial ADMIN lists/refresh/reload match API, USER/MODERATOR denied, anonymous 401 and non-ADMIN 403 across all editorial admin routes: PASS');
}

export function createEditorialRbacBrowserActions({base,evaluate,waitUntil,command,journeyOpen,journeySwitchUser,journeyScreenshot,apiResponses}){
  const origin=new URL(base).origin;
  const auth=accountMenuReady(origin);
  const root='document.querySelector(".pm-admin-content")';
  const page='location.pathname==='+JSON.stringify(route);
  function noPrivateData(start){
    assert.equal(apiResponses.slice(start).some(r=>lists.includes(r.path)&&r.status===200),false,'Private editorial API data loaded for denied actor');
  }
  function observed(start){
    for(const path of lists)assert.ok(apiResponses.slice(start).some(r=>r.path===path&&r.status===200),'Missing fresh ADMIN GET '+path);
  }
  function ready(expected){
    return auth+'&&'+page+'&&(()=>{const root='+root+';if(!root||root.querySelector("[role=alert]"))return false;'+
      'const toolbar=root.querySelector(".pm-admin-content__toolbar button");if(!toolbar||toolbar.disabled||toolbar.textContent.trim()!=="Actualiser")return false;'+
      'const editorial=id=>[...root.querySelectorAll("section[aria-labelledby="+id+"] .pm-admin-content__list article")].map(c=>({title:c.querySelector("strong")?.textContent.trim(),marker:c.querySelector("small")?.textContent.trim(),actions:[...c.querySelectorAll("button")].filter(b=>!b.disabled).map(b=>b.textContent.trim())}));'+
      'const contacts=[...root.querySelectorAll(".pm-admin-contact-list article")].map(c=>{const s=c.querySelector("select");return {label:c.querySelector("strong")?.textContent.trim(),message:c.querySelector("p")?.textContent,id:s?.getAttribute("aria-label")?.replace("Statut de la demande ",""),status:s?.value};});'+
      'const actual={fanzines:editorial("admin-fanzines-title"),festival:editorial("admin-festival-title"),contacts};return JSON.stringify(actual)==='+JSON.stringify(JSON.stringify(expected))+';})()';
  }
  async function waitLists(expected){await waitUntil('J00.7 exact ADMIN lists',ready(expected),120);}
  return {
    anonymous:async()=>{
      const start=apiResponses.length;
      await journeyOpen(route,'.pm-private-state h1','J00.7 anonymous editorial gate');
      await waitUntil('J00.7 anonymous login gate',anonymousHeaderReady(origin)+'&&'+page+'&&document.querySelector(".pm-private-state h1")?.textContent.trim()==="Administration éditoriale"&&document.querySelector(".pm-private-state button")?.textContent.trim()==="Se connecter"&&!'+root,120);
      noPrivateData(start);
      await journeyScreenshot('j007-editorial-anonymous-gate');
    },
    switchUser:actor=>journeySwitchUser(actor.username),
    deny:async()=>{
      const start=apiResponses.length;
      await journeyOpen(route,'.pm-private-state[role=alert]','J00.7 non-ADMIN editorial gate');
      await waitUntil('J00.7 denied role',auth+'&&'+page+'&&document.querySelector(".pm-private-state h1")?.textContent.trim()==="Accès refusé"&&!'+root,120);
      noPrivateData(start);
    },
    open:async expected=>{
      const start=apiResponses.length;
      await journeyOpen(route,'.pm-admin-content','J00.7 ADMIN editorial management');
      await waitLists(expected);
      observed(start);
    },
    refresh:async expected=>{
      const start=apiResponses.length;
      assert.equal(await evaluate('(()=>{const b=document.querySelector(".pm-admin-content__toolbar button");if(!b||b.disabled)return false;b.click();return true;})()'),true);
      await waitLists(expected);
      observed(start);
    },
    reload:async expected=>{
      const before=await evaluate('performance.timeOrigin');
      assert.ok(Number.isFinite(before)&&before>0);
      const start=apiResponses.length;
      await command('Page.reload',{ignoreCache:true});
      await waitUntil('J00.7 new editorial document','performance.timeOrigin>'+before+'&&performance.getEntriesByType("navigation")[0]?.type==="reload"&&'+page,120);
      await waitLists(expected);
      observed(start);
    },
    screenshot:journeyScreenshot,
  };
}
