import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import { assertShopTarget } from './j00-shop-catalog.mjs';
import { accountMenuReady } from './m9-session-state.mjs';

export function contrastRatio(foreground,background){
  const luminance=rgb=>{
    assert.ok(Array.isArray(rgb)&&rgb.length===3&&rgb.every(v=>Number.isFinite(v)&&v>=0&&v<=255));
    const channels=rgb.map(v=>{const s=v/255;return s<=0.04045?s/12.92:((s+0.055)/1.055)**2.4;});
    return 0.2126*channels[0]+0.7152*channels[1]+0.0722*channels[2];
  };
  const a=luminance(foreground),b=luminance(background);
  return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
}

const screens=[
  {id:'fanzines',route:'/fanzines',root:'section[aria-labelledby="fanzines-title"]',samples:['#fanzines-title']},
  {id:'festival',route:'/festival',root:'section[aria-labelledby="festival-feed-title"]',samples:['#festival-feed-title']},
  {id:'contact',route:'/contact',root:'.pm-contact-form',samples:['.pm-contact-form label span','.pm-contact-form input[type=text]','.pm-contact-form textarea'],keys:['.pm-contact-form input[type=text]','.pm-contact-form input[type=email]','.pm-contact-form select','.pm-contact-form textarea']},
  {id:'privacy',route:'/contact?subject=privacy&request=anonymize',root:'.pm-contact-form',samples:['.pm-contact-form label span','.pm-contact-form select','.pm-contact-form textarea'],keys:['.pm-contact-form select','.pm-contact-form textarea']},
  {id:'settings',route:'/parametres',root:'.pm-privacy-rights',samples:['#privacy-rights-title','.pm-privacy-rights p'],keys:['.pm-privacy-rights__actions button.pm-button--navy','.pm-privacy-rights__actions a[href*=anonymize]','.pm-privacy-rights__actions a[href*=erase]']},
  {id:'admin',route:'/admin/contenus',root:'.pm-admin-content',samples:['#admin-fanzines-title','input[aria-label="Slug fanzine"]','.pm-admin-contact-list select'],keys:['input[aria-label="Slug fanzine"]','input[aria-label="Titre fanzine"]','input[aria-label="Numéro ou édition"]']},
];
const widths=[320,390,640];

export function verifyLayout(value,width,id){
  assert.ok(value&&value.viewport===width&&value.client>0&&value.client<=width&&value.scroll<=value.client+2,'Horizontal overflow or wrong viewport: '+id+' / '+width+' '+JSON.stringify({viewport:value?.viewport,client:value?.client,scroll:value?.scroll,overflow:value?.overflow}));
  assert.ok(value.rootWidth>0&&value.rootWidth<=value.client+2,'Invalid visible content width: '+id);
  assert.ok(value.heading&&value.samples.length>0,'Missing representative content: '+id);
  for(const sample of value.samples){
    assert.ok(sample.visible&&sample.label,'Missing visible contrast sample: '+id);
    assert.ok(contrastRatio(sample.foreground,sample.background)>=4.5,'Insufficient text contrast: '+id+' / '+sample.label);
  }
  for(const field of value.fields){
    assert.ok(field.width>0&&field.height>=44&&field.fontSize>=16,'Unusable form control: '+id+' / '+field.label);
  }
}
export function verifyFocus(value,id){
  assert.ok(value&&value.matches&&value.focusVisible&&value.width>=2&&value.style!=='none','Keyboard focus not visible: '+id);
  assert.ok(contrastRatio(value.foreground,value.background)>=3,'Insufficient focus-ring contrast: '+id);
}

export async function runJ008EditorialA11y({projectName,base,open,viewport,inspect,focus,tab,focused,screenshot,restore,feedTitles={}}){
  assertShopTarget(projectName,base);
  const report=[];
  try{
    for(const width of widths){
      await viewport(width);
      for(const config of screens){
        const screen={...config,expectedTitle:feedTitles[config.id]};
        await open(screen);
        const layout=await inspect(screen);
        verifyLayout(layout,width,screen.id);
        const keys=screen.keys??[];
        if(keys.length){
          await focus(keys[0]);
          for(const selector of keys.slice(1)){
            await tab();
            verifyFocus(await focused(selector),screen.id+' '+selector);
          }
          await tab(true);
          verifyFocus(await focused(keys.at(-2)),screen.id+' reverse');
        }
        report.push({screen:screen.id,width,clientWidth:layout.client,scrollWidth:layout.scroll,result:'PASS',...(screen.expectedTitle?{fixtureTitle:screen.expectedTitle}:{}),contrastSamples:layout.samples.map(s=>({label:s.label,ratio:contrastRatio(s.foreground,s.background)}))});
        await screenshot('j008-'+screen.id+'-'+width);
      }
    }
    return report;
  }finally{await restore();}
}

// Read computed CSS, including ancestor backgrounds for transparent controls.
// Solid-color samples only; no claim about gradients, images or whole-page WCAG.
export function sampleLayout(rootSelector,sampleSelectors,doc,styleOf){
  const parse=value=>{
    const match=value.match(/^rgba?\(([^)]+)\)$/);
    if(!match)return null;
    const values=match[1].split(',').map(Number);
    return {rgb:values.slice(0,3),alpha:values[3]??1};
  };
  const background=element=>{
    for(let node=element;node;node=node.parentElement){
      const style=styleOf(node);
      const color=parse(style.backgroundColor);
      if(style.backgroundImage!=='none')return null;
      if(color?.alpha===1)return color.rgb;
      if(color?.alpha>0)return null;
    }
    return [255,255,255];
  };
  const root=doc.querySelector(rootSelector);
  const samples=sampleSelectors.map(selector=>{
    const element=doc.querySelector(selector);
    if(!element)return {label:selector,visible:false};
    const r=element.getBoundingClientRect();
    return {label:selector,visible:r.width>0&&r.height>0,foreground:parse(styleOf(element).color)?.rgb,background:background(element)};
  });
  const fields=root?[...root.querySelectorAll('input:not([type=checkbox]):not([type=hidden]),select,textarea')].filter(e=>e.getBoundingClientRect().width>0).map(e=>({label:e.getAttribute('aria-label')??e.tagName,width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height,fontSize:Number.parseFloat(styleOf(e).fontSize)})):[];
  const client=doc.documentElement.clientWidth;
  const overflow=[...doc.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right>client+2;}).slice(0,8).map(e=>({tag:e.tagName,className:typeof e.className==='string'?e.className:'',right:Math.round(e.getBoundingClientRect().right)}));
  return {viewport:doc.defaultView.innerWidth,client,scroll:doc.documentElement.scrollWidth,overflow,rootWidth:root?.getBoundingClientRect().width??0,heading:!!doc.querySelector('h1,h2'),samples,fields};
}
export function sampleFocus(selector,doc,styleOf){
  const element=doc.querySelector(selector);
  if(!element)return null;
  const css=styleOf(element);
  const rgb=value=>value.match(/^rgb\(([^)]+)\)$/)?.[1].split(',').map(Number);
  let background=null;
  for(let node=element.parentElement;node;node=node.parentElement){
    const value=styleOf(node).backgroundColor;
    if(value==='rgba(0, 0, 0, 0)')continue;
    background=rgb(value);break;
  }
  return {matches:doc.activeElement===element,focusVisible:element.matches(':focus-visible'),width:Number.parseFloat(css.outlineWidth),style:css.outlineStyle,foreground:rgb(css.outlineColor),background:background??[255,255,255]};
}
// The previous lifecycle tests archive their publications. Exercise populated
// feeds using new synthetic rows, then archive only the rows created here.
export async function withEditorialA11yFixtures({projectName,base,gateway,admin,request,run}){
  for(const origin of [base,gateway])assertShopTarget(projectName,origin);
  assert.equal(admin.username,'demo-admin');
  assert.ok(admin.sub&&admin.roles.includes('ADMIN'));
  const suffix=randomUUID().slice(0,8);
  const title='Recette accessibilité J008 '+suffix;
  const long='Texte synthétique de recette '+('motlong'.repeat(12));
  const fixtures=[
    {kind:'fanzines',body:{slug:'j008-fanzine-'+suffix,title:title+' fanzine',issueLabel:'Numéro J008',excerpt:long,body:long}},
    {kind:'festival',body:{slug:'j008-festival-'+suffix,title:title+' festival',location:'Salle J008',startsAt:'2027-06-01T10:00:00.000Z',endsAt:'2027-06-01T12:00:00.000Z',summary:long,body:long}},
  ];
  const created=[];
  const titles={};
  try{
    for(const fixture of fixtures){
      const path='/api/admin/'+fixture.kind;
      const row=await request(admin,path,201,fixture.body);
      assert.match(row.id,/^[a-z0-9-]+$/i);
      assert.equal(row.slug,fixture.body.slug);
      created.push({path,id:row.id});
      assert.equal(row.status,'DRAFT');
      const published=await request(admin,path+'/'+row.id+'/publish',200);
      assert.equal(published.id,row.id);
      assert.equal(published.status,'PUBLISHED');
      assert.equal(published.title,fixture.body.title);
      titles[fixture.kind]=published.title;
    }
    return await run(titles);
  }finally{
    for(const row of created.reverse()){
      const archived=await request(admin,row.path+'/'+row.id+'/archive',200);
      assert.equal(archived.id,row.id);
      assert.equal(archived.status,'ARCHIVED');
    }
  }
}

export function serializeA11yReport(sha,report){
  return JSON.stringify({sha,viewportProxy:true,report},null,2)+'\n';
}
export function createEditorialA11yActions({base,command,evaluate,waitUntil,journeyOpen,journeyScreenshot}){
  const auth=accountMenuReady(new URL(base).origin);
  return {
    viewport:width=>command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false}),
    open:async screen=>{
      await journeyOpen(screen.route,screen.root,'J00.8-A '+screen.id);
      if(['privacy','settings','admin'].includes(screen.id))await waitUntil('J00.8 session '+screen.id,auth,120);
      if(['fanzines','festival'].includes(screen.id)){
        const root='document.querySelector('+JSON.stringify(screen.root)+')';
        const settled=root+'&&!'+root+'.querySelector("[aria-busy=true]")&&!'+root+'.querySelector("[role=alert]")';
        const content=screen.expectedTitle
          ? '[...'+root+'.querySelectorAll(".pm-editorial-real-card h3")].some(h=>h.textContent==='+JSON.stringify(screen.expectedTitle)+')'
          : '!!'+root+'.querySelector(".pm-editorial-real-card, .pm-prototype-empty[role=status]")';
        await waitUntil('J00.8 editorial feed settled '+screen.id,settled+'&&'+content,120);
      }
      if(screen.id==='admin')await waitUntil('J00.8 loaded inbox','!!document.querySelector(".pm-admin-contact-list select")&&!document.querySelector(".pm-admin-content .notice--error")',120);
    },
    inspect:screen=>evaluate('('+sampleLayout.toString()+')('+JSON.stringify(screen.root)+','+JSON.stringify(screen.samples)+',document,getComputedStyle)'),
    focus:async selector=>assert.equal(await evaluate('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');e?.focus();return document.activeElement===e;})()'),true),
    tab:async(reverse=false)=>{
      for(const type of ['keyDown','keyUp'])await command('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9,modifiers:reverse?8:0});
    },
    focused:selector=>evaluate('('+sampleFocus.toString()+')('+JSON.stringify(selector)+',document,getComputedStyle)'),
    screenshot:journeyScreenshot,
    restore:()=>command('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false}),
  };
}
