import assert from 'node:assert/strict';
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
  {id:'fanzines',route:'/fanzines',root:'#fanzines-title',samples:['#fanzines-title']},
  {id:'festival',route:'/festival',root:'#festival-feed-title',samples:['#festival-feed-title']},
  {id:'contact',route:'/contact',root:'.pm-contact-form',samples:['.pm-contact-form label span','.pm-contact-form input[type=text]','.pm-contact-form textarea'],keys:['.pm-contact-form input[type=text]','.pm-contact-form input[type=email]','.pm-contact-form select','.pm-contact-form textarea']},
  {id:'privacy',route:'/contact?subject=privacy&request=anonymize',root:'.pm-contact-form',samples:['.pm-contact-form label span','.pm-contact-form select','.pm-contact-form textarea'],keys:['.pm-contact-form select','.pm-contact-form textarea']},
  {id:'settings',route:'/parametres',root:'.pm-privacy-rights',samples:['#privacy-rights-title','.pm-privacy-rights p'],keys:['.pm-privacy-rights__actions button.pm-button--navy','.pm-privacy-rights__actions a[href*=anonymize]','.pm-privacy-rights__actions a[href*=erase]']},
  {id:'admin',route:'/admin/contenus',root:'.pm-admin-content',samples:['#admin-fanzines-title','input[aria-label="Slug fanzine"]','.pm-admin-contact-list select'],keys:['input[aria-label="Slug fanzine"]','input[aria-label="Titre fanzine"]','input[aria-label="Numéro ou édition"]']},
];
const widths=[320,390,640];

export function verifyLayout(value,width,id){
  assert.ok(value&&value.client===width&&value.scroll<=width+2,'Horizontal overflow or wrong viewport: '+id+' / '+width);
  assert.ok(value.rootWidth>0&&value.rootWidth<=width+2,'Invalid visible content width: '+id);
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

export async function runJ008EditorialA11y({projectName,base,open,viewport,inspect,focus,tab,focused,screenshot,restore}){
  assertShopTarget(projectName,base);
  const report=[];
  try{
    for(const width of widths){
      await viewport(width);
      for(const screen of screens){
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
        report.push({screen:screen.id,width,result:'PASS',contrastSamples:layout.samples.map(s=>({label:s.label,ratio:contrastRatio(s.foreground,s.background)}))});
        await screenshot('j008-'+screen.id+'-'+width);
      }
    }
    return report;
  }finally{await restore();}
}

// Read computed CSS, including ancestor backgrounds for transparent controls.
// Solid-color samples only; no claim about gradients, images or whole-page WCAG.
function sampleLayout(rootSelector,sampleSelectors){
  const parse=value=>{
    const match=value.match(/^rgba?\(([^)]+)\)$/);
    if(!match)return null;
    const values=match[1].split(',').map(Number);
    return {rgb:values.slice(0,3),alpha:values[3]??1};
  };
  const background=element=>{
    for(let node=element;node;node=node.parentElement){
      const style=getComputedStyle(node);
      const color=parse(style.backgroundColor);
      if(style.backgroundImage!=='none')return null;
      if(color?.alpha===1)return color.rgb;
      if(color?.alpha>0)return null;
    }
    return [255,255,255];
  };
  const root=document.querySelector(rootSelector);
  const samples=sampleSelectors.map(selector=>{
    const element=document.querySelector(selector);
    if(!element)return {label:selector,visible:false};
    const r=element.getBoundingClientRect();
    return {label:selector,visible:r.width>0&&r.height>0,foreground:parse(getComputedStyle(element).color)?.rgb,background:background(element)};
  });
  const fields=root?[...root.querySelectorAll('input:not([type=checkbox]):not([type=hidden]),select,textarea')].filter(e=>e.getBoundingClientRect().width>0).map(e=>({label:e.getAttribute('aria-label')??e.tagName,width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height,fontSize:parseFloat(getComputedStyle(e).fontSize)})):[];
  return {client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,rootWidth:root?.getBoundingClientRect().width??0,heading:!!document.querySelector('h1,h2'),samples,fields};
}
function sampleFocus(selector){
  const element=document.querySelector(selector);
  if(!element)return null;
  const css=getComputedStyle(element);
  const rgb=value=>value.match(/^rgb\(([^)]+)\)$/)?.[1].split(',').map(Number);
  let background=null;
  for(let node=element.parentElement;node;node=node.parentElement){
    const value=getComputedStyle(node).backgroundColor;
    if(value==='rgba(0, 0, 0, 0)')continue;
    background=rgb(value);break;
  }
  return {matches:document.activeElement===element,focusVisible:element.matches(':focus-visible'),width:parseFloat(css.outlineWidth),style:css.outlineStyle,foreground:rgb(css.outlineColor),background:background??[255,255,255]};
}
export function createEditorialA11yActions({base,command,evaluate,waitUntil,journeyOpen,journeyScreenshot}){
  const auth=accountMenuReady(new URL(base).origin);
  return {
    viewport:width=>command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false}),
    open:async screen=>{
      await journeyOpen(screen.route,screen.root,'J00.8-A '+screen.id);
      if(['privacy','settings','admin'].includes(screen.id))await waitUntil('J00.8 session '+screen.id,auth,120);
      if(screen.id==='admin')await waitUntil('J00.8 loaded inbox','!!document.querySelector(".pm-admin-contact-list select")&&!document.querySelector(".pm-admin-content .notice--error")',120);
    },
    inspect:screen=>evaluate('('+sampleLayout.toString()+')('+JSON.stringify(screen.root)+','+JSON.stringify(screen.samples)+')'),
    focus:async selector=>assert.equal(await evaluate('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');e?.focus();return document.activeElement===e;})()'),true),
    tab:async(reverse=false)=>{
      for(const type of ['keyDown','keyUp'])await command('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9,modifiers:reverse?8:0});
    },
    focused:selector=>evaluate('('+sampleFocus.toString()+')('+JSON.stringify(selector)+')'),
    screenshot:journeyScreenshot,
    restore:()=>command('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false}),
  };
}
