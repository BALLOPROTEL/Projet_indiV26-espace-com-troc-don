import assert from 'node:assert/strict';
import test from 'node:test';
import { Script, runInNewContext } from 'node:vm';
import {contrastRatio,verifyLayout,verifyFocus,runJ008EditorialA11y,createEditorialA11yActions,sampleLayout,sampleFocus,serializeA11yReport} from './j008-editorial-a11y.mjs';

const white=[255,255,255],ink=[51,65,85],green=[11,104,66];
const layout=width=>({viewport:width,client:width,scroll:width,rootWidth:width-20,heading:true,samples:[{label:'field',visible:true,foreground:ink,background:white}],fields:[{label:'input',width:200,height:44,fontSize:16}]});
const focusValue={matches:true,focusVisible:true,width:3,style:'solid',foreground:green,background:white};
test('WCAG luminance calculation and invalid color input',()=>{
  assert.equal(contrastRatio(white,white),1);
  assert.equal(contrastRatio([0,0,0],white),21);
  assert.ok(contrastRatio([140,151,164],[248,250,251])<4.5);
  assert.ok(contrastRatio(ink,[248,250,251])>=4.5);
  assert.throws(()=>contrastRatio([256,0,0],white));
});
test('layout rejects overflow, insufficient contrast and small controls',()=>{
  verifyLayout(layout(320),320,'contact');
  verifyLayout({...layout(320),client:305,scroll:305,rootWidth:285},320,'contact');
  assert.throws(()=>verifyLayout({...layout(320),client:305,scroll:320,rootWidth:285},320,'contact'),/overflow/);
  assert.throws(()=>verifyLayout({...layout(320),viewport:390},320,'contact'),/viewport/);
  assert.throws(()=>verifyLayout({...layout(320),scroll:330},320,'contact'),/overflow/);
  const low=layout(320);low.samples[0].foreground=white;
  assert.throws(()=>verifyLayout(low,320,'contact'),/contrast/);
  const small=layout(320);small.fields[0].height=30;
  assert.throws(()=>verifyLayout(small,320,'contact'),/Unusable/);
});
test('focus must be on expected control and visibly contrasted',()=>{
  verifyFocus(focusValue,'contact');
  assert.throws(()=>verifyFocus({...focusValue,matches:false},'contact'),/focus/);
  assert.throws(()=>verifyFocus({...focusValue,foreground:white},'contact'),/contrast/);
});
function fixture(){
  let width=0,restored=false;
  const calls=[];
  return {calls,restored:()=>restored,args:{projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',viewport:async w=>{width=w;calls.push(w);},open:async s=>calls.push(s.id),inspect:async()=>layout(width),focus:async s=>calls.push(s),tab:async reverse=>calls.push(reverse?'shift-tab':'tab'),focused:async()=>focusValue,screenshot:async s=>calls.push(s),restore:async()=>{restored=true;}}};
}
test('all six screens on three viewports and reverse tab, with restoration',async()=>{
  const f=fixture();
  const report=await runJ008EditorialA11y(f.args);
  assert.equal(report.length,18);
  assert.ok(report.every(r=>r.result==='PASS'&&r.contrastSamples[0].ratio>=4.5));
  assert.equal(f.calls.filter(v=>v==='shift-tab').length,12);
  assert.ok(f.restored());
});
test('unsafe origins fail before mutation; errors still restore viewport',async()=>{
  const f=fixture();
  await assert.rejects(runJ008EditorialA11y({...f.args,base:'https://example.com'}));
  assert.equal(f.calls.length,0);
  await assert.rejects(runJ008EditorialA11y({...f.args,inspect:async()=>null}));
  assert.ok(f.restored());
});
test('CDP adapter uses actual Tab and Shift+Tab, compiles browser expressions and restores viewport',async()=>{
  const calls=[];
  const actions=createEditorialA11yActions({base:'http://localhost:13001',command:async(...a)=>calls.push(a),evaluate:async e=>{assert.doesNotThrow(()=>new Script(e));calls.push(e);return true;},waitUntil:async(...a)=>calls.push(a),journeyOpen:async(...a)=>calls.push(a),journeyScreenshot:async s=>calls.push(s)});
  await actions.viewport(320);
  await actions.open({id:'admin',route:'/admin/contenus',root:'.pm-admin-content'});
  await actions.inspect({root:'.pm-admin-content',samples:['input']});
  await actions.focus('input');
  await actions.tab();
  await actions.tab(true);
  await actions.focused('input');
  await actions.screenshot('test');
  await actions.restore();
  assert.ok(calls.some(c=>Array.isArray(c)&&c[0]==='Input.dispatchKeyEvent'&&c[1].modifiers===8));
  assert.ok(calls.some(c=>Array.isArray(c)&&c[0]==='Input.dispatchKeyEvent'&&c[1].modifiers===0));
  assert.ok(calls.some(c=>Array.isArray(c)&&c[0]==='Emulation.setDeviceMetricsOverride'&&c[1].width===1440));
});

test('browser CSS inspection reads actual computed styles, ancestor backgrounds and focus',async()=>{
  const root={getBoundingClientRect:()=>({width:300,height:200}),parentElement:null};
  const field={tagName:'INPUT',parentElement:root,getBoundingClientRect:()=>({width:240,height:46}),getAttribute:()=>null,matches:()=>true};
  root.querySelectorAll=()=>[field];
  const document={defaultView:{innerWidth:320},documentElement:{clientWidth:320,scrollWidth:320},querySelectorAll:()=>[field],activeElement:field,querySelector:s=>s==='.root'?root:s==='input'?field:s==='h1,h2'?root:null};
  const getComputedStyle=e=>e===root?{backgroundColor:'rgb(255, 255, 255)',backgroundImage:'none'}:{color:'rgb(51, 65, 85)',backgroundColor:'rgba(0, 0, 0, 0)',backgroundImage:'none',fontSize:'16px',outlineWidth:'3px',outlineStyle:'solid',outlineColor:'rgb(11, 104, 66)'};
  const actions=createEditorialA11yActions({base:'http://localhost:13001',evaluate:async e=>runInNewContext(e,{document,getComputedStyle})});
  const direct=sampleLayout('.root',['input'],document,getComputedStyle);
  verifyLayout(direct,320,'sample');
  verifyFocus(sampleFocus('input',document,getComputedStyle),'sample');
  assert.equal(sampleFocus('missing',document,getComputedStyle),null);
  assert.equal(sampleLayout('.root',['missing'],document,getComputedStyle).samples[0].visible,false);
  const result=await actions.inspect({root:'.root',samples:['input']});
  verifyLayout(result,320,'sample');
  verifyFocus(await actions.focused('input'),'sample');
  assert.equal(await actions.focused('missing'),null);
  const missing=await actions.inspect({root:'.root',samples:['missing']});
  assert.equal(missing.samples[0].visible,false);
});

test('report is valid JSON with an actual trailing newline',()=>{
  const report=[{screen:'contact',result:'PASS'}];
  const text=serializeA11yReport('sha',report);
  assert.equal(text.at(-1),'\n');
  assert.deepEqual(JSON.parse(text),{sha:'sha',viewportProxy:true,report});
});
test('editorial feed waits for settled content and excludes API errors',async()=>{
  const calls=[];
  const actions=createEditorialA11yActions({base:'http://localhost:13001',journeyOpen:async()=>{},waitUntil:async(...a)=>calls.push(a)});
  await actions.open({id:'fanzines',route:'/fanzines',root:'section[aria-labelledby="fanzines-title"]'});
  await actions.open({id:'festival',route:'/festival',root:'section[aria-labelledby="festival-feed-title"]'});
  assert.equal(calls.length,2);
  for(const [,predicate] of calls){
    assert.doesNotThrow(()=>new Script(predicate));
    for(const state of ['loading','error','blank','cards','empty']){
      const root={querySelector:s=>s==='[aria-busy=true]'?(state==='loading'?{}:null):s==='[role=alert]'?(state==='error'?{}:null):['cards','empty'].includes(state)?{}:null};
      assert.equal(Boolean(runInNewContext(predicate,{document:{querySelector:()=>root}})),['cards','empty'].includes(state));
    }
  }
});
