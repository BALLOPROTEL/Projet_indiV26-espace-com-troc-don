import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {assertShopTarget} from './j00-shop-catalog.mjs';
import {snapshotAccountExport,verifyAccountExport} from './j007-account-export.mjs';
import {accountMenuReady} from './m9-session-state.mjs';

const feeds=[
  {id:'fanzines',route:'/fanzines',api:'/api/fanzines',root:'section[aria-labelledby="fanzines-title"]'},
  {id:'festival',route:'/festival',api:'/api/festival',root:'section[aria-labelledby="festival-feed-title"]'},
];
const contactPath='/api/contact';
const exportPath='/api/orders';
const contactButton='.pm-contact-form button.pm-button--teal';
const exportButton='.pm-privacy-rights button.pm-button--navy';
const same=(a,b,message)=>assert.ok(isDeepStrictEqual(a,b),message);
const allowedPaths=[...feeds.map(f=>f.api),contactPath,exportPath];

export async function runJ008Recovery({projectName,base,gateway,admin,member,feedTitles,read,readPublic,switchUser,network,feed,contact,accountExport,screenshot}){
  for(const origin of [base,gateway])assertShopTarget(projectName,origin);
  assert.equal(admin.username,'demo-admin');
  assert.equal(member.username,'demo-user');
  assert.ok(admin.sub&&member.sub&&admin.sub!==member.sub&&admin.roles.includes('ADMIN')&&member.roles.includes('USER')&&!member.roles.includes('ADMIN'));
  assert.ok(feeds.every(f=>typeof feedTitles[f.id]==='string'&&feedTitles[f.id].startsWith('Recette accessibilité J008 ')));
  const report=[];
  try{
    await network.start();
    for(const config of feeds){
      const expected=await readPublic(config.api);
      assert.ok(expected.some(row=>row.title===feedTitles[config.id]),'Missing populated editorial fixture');
      const titles=expected.map(row=>row.title);
      await network.block(config.api);
      await feed.fail(config);
      await screenshot('j008b-'+config.id+'-error');
      same(await readPublic(config.api),expected,'Browser outage must not change editorial data');
      await network.clear();
      await feed.recover(config,titles);
      await screenshot('j008b-'+config.id+'-recovered');
      same(await readPublic(config.api),expected,'Recovery must preserve editorial data');
      report.push({scenario:config.id,result:'PASS',recovery:'reload',publications:titles.length});
    }
    await switchUser(member.username);
    const suffix=randomUUID();
    const draft={name:'Recette réseau J008',email:'j008-'+suffix+'@example.invalid',message:'Message synthétique de récupération J008 '+suffix,subject:'SHOP'};
    const before=await read(admin,'/api/admin/contact');
    assert.ok(!before.some(row=>row.message===draft.message));
    await contact.prepare(draft);
    await network.block(contactPath);
    await contact.fail(draft);
    same(await read(admin,'/api/admin/contact'),before,'Blocked Contact POST must not persist');
    await screenshot('j008b-contact-error');
    await network.clear();
    const receipt=await contact.recover();
    const rows=await read(admin,'/api/admin/contact');
    const matches=rows.filter(row=>row.message===draft.message);
    assert.equal(matches.length,1);
    const row=matches[0];
    assert.equal(row.name,draft.name);
    assert.equal(row.email,draft.email);
    assert.equal(row.subject,draft.subject);
    assert.equal(row.status,'NEW');
    assert.equal(row.userId,null);
    assert.ok(row.id.length>=12&&receipt.includes('Référence '+row.id.slice(0,12))&&receipt.includes('statut NEW'));
    same(rows.filter(r=>r.id!==row.id),before,'Contact recovery changed unrelated requests');
    await screenshot('j008b-contact-recovered');
    report.push({scenario:'contact',result:'PASS',recovery:'same draft, one explicit retry',persisted:1});
    const expected=await snapshotAccountExport(member,read);
    await accountExport.prepare();
    await network.block(exportPath);
    await accountExport.fail();
    same(await snapshotAccountExport(member,read),expected,'Failed export mutated account data');
    await screenshot('j008b-export-error');
    await network.clear();
    const started=Date.now();
    const file=await accountExport.recover();
    verifyAccountExport({...file,actor:member,expected,started,finished:Date.now()});
    same(await snapshotAccountExport(member,read),expected,'Recovered export mutated account data');
    await screenshot('j008b-export-recovered');
    report.push({scenario:'export',result:'PASS',recovery:'explicit retry',partialFiles:0,completedFiles:1});
    return report;
  }finally{
    try{await network.stop();}finally{await switchUser(admin.username);}
  }
}

export function createRecoveryActions({base,command,evaluate,waitUntil,journeyOpen,apiResponses,prepareDownload,downloadFiles,readDownload}){
  const auth=accountMenuReady(new URL(base).origin);
  const selector=value=>'document.querySelector('+JSON.stringify(value)+')';
  const successful=(start,path)=>apiResponses.slice(start).some(r=>r.path===path&&r.status>=200&&r.status<300);
  const errorReady=(root,message)=>{
    const notice=selector(root+' .notice--error');
    return notice+'?.getAttribute("role")==="alert"&&'+notice+'?.textContent.trim()==='+JSON.stringify(message)+'&&getComputedStyle('+notice+').borderLeftColor==="rgb(190, 18, 60)"&&getComputedStyle('+notice+').color==="rgb(136, 19, 55)"&&!'+selector(root+' .notice--success');
  };
  const enabled=button=>selector(button)+'?.disabled===false';
  const click=async button=>assert.equal(await evaluate('(()=>{const b='+selector(button)+';if(!b||b.disabled)return false;b.click();return true;})()'),true);
  const fields={name:'.pm-contact-form input[type=text]',email:'.pm-contact-form input[type=email]',message:'.pm-contact-form textarea'};
  const preserved=draft=>Object.entries(fields).map(([key,field])=>selector(field)+'?.value==='+JSON.stringify(draft[key])).join('&&')+'&&'+selector('.pm-contact-form select')+'?.value==='+JSON.stringify(draft.subject);
  const network={
    start:async()=>{await command('Network.enable');await command('Network.setCacheDisabled',{cacheDisabled:true});},
    block:async path=>{
      assert.ok(allowedPaths.includes(path),'Unexpected outage target');
      await command('Network.setBlockedURLs',{urls:[new URL(path,base).href]});
    },
    clear:()=>command('Network.setBlockedURLs',{urls:[]}),
    stop:async()=>{
      try{await command('Network.setBlockedURLs',{urls:[]});}
      finally{try{await command('Network.setCacheDisabled',{cacheDisabled:false});}finally{await command('Network.disable');}}
    },
  };
  return {
    network,
    feed:{
      fail:async config=>{
        const start=apiResponses.length;
        await journeyOpen(config.route,config.root,'J00.8-B editorial outage');
        await waitUntil('J00.8-B editorial error '+config.id,errorReady(config.root,config.id==='fanzines'?'Impossible de charger les fanzines. Vérifiez votre connexion, puis rechargez la page.':'Impossible de charger le festival et les actualités. Vérifiez votre connexion, puis rechargez la page.')+'&&!'+selector(config.root+' [aria-busy=true]')+'&&!'+selector(config.root+' .pm-editorial-real-card')+'&&!'+selector(config.root+' .pm-prototype-empty'),120);
        assert.ok(!successful(start,config.api),'Unexpected successful blocked editorial request');
      },
      recover:async(config,titles)=>{
        const start=apiResponses.length;
        const previous=await evaluate('performance.timeOrigin');
        await command('Page.reload',{ignoreCache:true});
        await waitUntil('J00.8-B editorial reload '+config.id,'performance.timeOrigin>'+previous+'&&performance.getEntriesByType("navigation")[0]?.type==="reload"&&location.pathname==='+JSON.stringify(config.route)+'&&!'+selector(config.root+' [role=alert]')+'&&!'+selector(config.root+' [aria-busy=true]')+'&&JSON.stringify([...document.querySelectorAll('+JSON.stringify(config.root+' .pm-editorial-real-card h3')+')].map(e=>e.textContent))==='+JSON.stringify(JSON.stringify(titles)),120);
        assert.ok(successful(start,config.api),'Missing fresh editorial HTTP success');
      },
    },
    contact:{
      prepare:async draft=>{
        await journeyOpen('/contact','.pm-contact-form','J00.8-B contact draft');
        await waitUntil('J00.8-B contact session',auth,120);
        for(const [key,field] of Object.entries(fields)){
          assert.equal(await evaluate('(()=>{const e='+selector(field)+';if(!e)return false;const p=e.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,"value").set.call(e,'+JSON.stringify(draft[key])+');e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()'),true);
        }
        await waitUntil('J00.8-B contact valid',preserved(draft)+'&&'+enabled(contactButton),120);
      },
      fail:async draft=>{
        const start=apiResponses.length;
        await click(contactButton);
        await waitUntil('J00.8-B contact failed with draft retained',errorReady('.pm-contact-form','Impossible de confirmer l’envoi de votre demande. Votre message est conservé. Vérifiez votre connexion avant de réessayer.')+'&&'+preserved(draft)+'&&'+enabled(contactButton),120);
        assert.ok(!successful(start,contactPath),'Unexpected successful blocked Contact POST');
      },
      recover:async()=>{
        const start=apiResponses.length;
        await click(contactButton);
        await waitUntil('J00.8-B contact retry receipt',selector('.pm-contact-form .notice--success')+'?.textContent.includes("Demande enregistrée.")&&!'+selector('.pm-contact-form .notice--error')+'&&'+selector(fields.message)+'?.value===""',120);
        assert.equal(apiResponses.slice(start).filter(r=>r.path===contactPath&&r.status===201).length,1);
        return evaluate(selector('.pm-contact-form .notice--success')+'?.textContent??""');
      },
    },
    accountExport:{
      prepare:async()=>{
        await journeyOpen('/parametres','.pm-privacy-rights','J00.8-B export');
        await waitUntil('J00.8-B export ready',auth+'&&'+enabled(exportButton),120);
        await prepareDownload();
        assert.deepEqual(await downloadFiles(),[]);
      },
      fail:async()=>{
        const start=apiResponses.length;
        await click(exportButton);
        await waitUntil('J00.8-B export failed',errorReady('.pm-privacy-rights','Impossible de préparer votre export. Vérifiez votre connexion, puis réessayez.')+'&&'+enabled(exportButton),120);
        assert.ok(!successful(start,exportPath),'Unexpected successful blocked Orders request');
        assert.deepEqual(await downloadFiles(),[],'Partial export must not be downloaded');
      },
      recover:async()=>{
        const start=apiResponses.length;
        await click(exportButton);
        await waitUntil('J00.8-B export recovered',selector('.pm-privacy-rights .notice--success')+'?.textContent.includes("Export généré le")&&!'+selector('.pm-privacy-rights .notice--error')+'&&'+enabled(exportButton),120);
        assert.ok(successful(start,exportPath),'Missing fresh Orders HTTP success');
        return readDownload();
      },
    },
  };
}
