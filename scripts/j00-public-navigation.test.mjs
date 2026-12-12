import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runJ00PublicNavigation, verifyPersistedContact, verifyPublicHttpNotFound, runJ00ExchangeSearch, runJ00AdvancedExchangeFilters, runExchangePagination } from './j00-public-navigation.mjs';

// Test the orchestration contract, not the real browser or the application.
// The separate Integration & E2E run remains the authoritative browser proof.
function harness({ failClick = false, responseStatus = 201, failReceipt = false } = {}) {
  const calls = [];
  const apiResponses = [];
  return {
    calls,
    deps: {
      projectName: 'projet-indiv26-m6-ci',
      apiResponses,
      verifyContact: async (message, receipt) => { calls.push(['persisted', message, receipt]); },
      verifyHttpNotFound: async route => { calls.push(['http404', route]); },
      command: async (method, params) => { calls.push(['command', method, params]); },
      journeyOpen: async (route, selector, label) => { calls.push(['open', route, selector, label]); },
      evaluate: async expression => {
        calls.push(['evaluate', expression]);
        if (failClick && expression.includes('notre-histoire')) return false;
        if (expression.includes('b.click()')) apiResponses.push({ path: '/api/contact', status: responseStatus });
        if (expression.includes('not-found-title') && expression.includes('textContent.trim()')) return 'Cette page s’est égarée.';
        return true;
      },
      waitUntil: async (label, predicate) => {
        calls.push(['wait', label, predicate]);
        if (failReceipt && label === 'J00.1 real contact receipt') throw new Error('receipt missing');
      },
      journeyScreenshot: async name => { calls.push(['screenshot', name]); },
    },
  };
}

test('orchestration requires footer destinations, a receipt, anonymous privacy gate and home recovery', async () => {
  const { calls, deps } = harness();
  await runJ00PublicNavigation(deps);
  assert.deepEqual(calls.filter(c => c[0] === 'screenshot').map(c => c[1]), [
    'j00-public-notre-histoire', 'j00-public-faq', 'j00-public-confidentialite',
    'j00-public-conditions', 'j00-public-mentions-legales', 'j00-public-contact',
    'j00-contact-receipt', 'j00-privacy-anonymous', 'j00-not-found',
  ]);
  assert.ok(calls.some(c => c[0] === 'wait' && c[1] === 'J00.1 real contact receipt' && c[2].includes('Référence')));
  assert.ok(calls.some(c => c[0] === 'wait' && c[1] === 'J00.1 anonymous privacy gate' && c[2].includes('disabled===true')));
  assert.equal(calls.at(-1)[1], 'J00.1 return from not-found');
  assert.equal(calls.filter(c=>c[0]==='persisted').length,1);
  assert.equal(calls.filter(c=>c[0]==='http404').length,2);
});

test('rejects a non-isolated project before any browser action', async () => {
  const { calls, deps } = harness();
  await assert.rejects(runJ00PublicNavigation({ ...deps, projectName: 'production' }), /projet-indiv26-m6-ci/);
  assert.deepEqual(calls, []);
});

test('stops when a footer link is missing', async () => {
  const { calls, deps } = harness({ failClick: true });
  await assert.rejects(runJ00PublicNavigation(deps), /missing footer link/);
  assert.equal(calls.some(c => c[0] === 'screenshot'), false);
});

test('a contact UI receipt cannot certify a failed API request', async () => {
  for (const responseStatus of [199, 300, 500]) {
    const { calls, deps } = harness({ responseStatus });
    await assert.rejects(runJ00PublicNavigation(deps), /real successful API response/);
    assert.equal(calls.some(c => c[1] === 'j00-contact-receipt'), false);
  }
});

test('a successful API response cannot replace a missing UI receipt', async () => {
  const { calls, deps } = harness({ failReceipt: true });
  await assert.rejects(runJ00PublicNavigation(deps), /receipt missing/);
  assert.equal(calls.some(c => c[1] === 'j00-contact-receipt'), false);
});

test('matches only the unique persisted contact and its actual receipt', () => {
  const record = { id:'abcdefghijkl123', name:'Recette J00', email:'recette-j00@example.invalid',
    subject:'SHOP', status:'NEW', message:'synthetic unique message' };
  const receipt = 'Référence abcdefghijkl · statut NEW';
  assert.doesNotThrow(()=>verifyPersistedContact([record],record.message,receipt));
  for (const records of [null, [], [record,record], [{...record,id:''}],
    [{...record,status:'CLOSED'}], [{...record,email:'other@example.invalid'}]]) {
    assert.throws(()=>verifyPersistedContact(records,record.message,receipt));
  }
  assert.throws(()=>verifyPersistedContact([record],record.message,'wrong receipt'));
});

test('real HTTP 404 requires local isolated target, status and custom page', async () => {
  const route='/annonces/j00-missing-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const deps={projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',route,
    fetchImpl:async (url,options)=>{
      assert.equal(url.pathname,route);
      assert.equal(options.redirect,'manual');
      return {status:404,text:async()=>'<h1 id="not-found-title">Cette page s’est égarée.</h1>'};
    }};
  await assert.doesNotReject(verifyPublicHttpNotFound(deps));
  for(const override of [{projectName:'production'},{base:'https://example.com'},{route:'/admin'},
    {fetchImpl:async()=>({status:200})},{fetchImpl:async()=>({status:404,text:async()=>'<h1>Other</h1>'})}]) {
    await assert.rejects(verifyPublicHttpNotFound({...deps,...override}));
  }
});

test('exchange orchestration requires real trade IDs, search result, empty and reset', async () => {
  const publicListings=[{id:'a',title:'Unique trade',description:'test',tradeWishes:[],operationType:'TRADE'},
    {id:'b',title:'Donation',description:'test',tradeWishes:[],operationType:'DONATION'}];
  const states=[['/annonces/a'],['/annonces/a'],[],['/annonces/a'],['/annonces/a','/annonces/b']];
  const waits=[], captures=[];
  let displayed = [];
  const deps={publicListings,evaluate:async code=>{
    if (code.startsWith('[...')) { displayed = states.shift(); return displayed; }
    if (code.includes('.pm-exchange-pagination__status')) {
      return displayed.length ? 'Annonces 1–' + displayed.length + ' sur ' + displayed.length : '0 annonce';
    }
    return true;
  },
    waitUntil:async (label,predicate)=>{waits.push([label,predicate]);},
    journeyScreenshot:async name=>captures.push(name)};
  await runJ00ExchangeSearch(deps);
  assert.equal(states.length,0);
  assert.equal(waits.length,5);
  assert.deepEqual(captures,['j00-exchange-search']);
  await assert.rejects(runJ00ExchangeSearch({...deps,publicListings:publicListings.slice(1)}),/both trade/);
  await assert.rejects(runJ00ExchangeSearch({...deps,evaluate:async()=>false}),/Missing operation filter/);
});

test('advanced exchange filters independently narrow real fixture IDs and intersect them', async () => {
  const publicListings=[
    {id:'a',category:'Books',city:'Paris',condition:'GOOD'},
    {id:'b',category:'Books',city:'Paris',condition:'FAIR'},
    {id:'c',category:'Books',city:'Lyon',condition:'GOOD'},
    {id:'d',category:'Games',city:'Paris',condition:'GOOD'},
  ];
  const all=['a','b','c','d'];
  const expected=[['a','b','c'],all,['a','b','d'],all,['a','c','d'],all,
    ['a','b','c'],['a','b'],['a'],['a','b'],['a','b','c'],all];
  const states=expected.map(ids=>ids.map(id=>'/annonces/'+id));
  const waits=[], captures=[];
  let displayed = [];
  const deps={publicListings,fixtureIds:all,evaluate:async code=>{
    if (code.startsWith('[...')) { displayed = states.shift(); return displayed; }
    if (code.includes('.pm-exchange-pagination__status')) {
      return displayed.length ? 'Annonces 1–' + displayed.length + ' sur ' + displayed.length : '0 annonce';
    }
    return true;
  },
    waitUntil:async (label,predicate)=>{waits.push([label,predicate]);},
    journeyScreenshot:async name=>captures.push(name)};
  await runJ00AdvancedExchangeFilters(deps);
  assert.equal(states.length,0);
  assert.equal(waits.length,12);
  assert.deepEqual(captures,['j00-exchange-advanced-filters']);
  await assert.rejects(runJ00AdvancedExchangeFilters({...deps,fixtureIds:['a','b','c','missing']}),/must be public/);
  await assert.rejects(runJ00AdvancedExchangeFilters({...deps,evaluate:async()=>false}),/Missing advanced filter/);
});


test('exchange orchestration rejects a wrong result count even with correct visible IDs', async () => {
  const publicListings=[
    {id:'a',title:'Unique trade',description:'test',tradeWishes:[],operationType:'TRADE'},
    {id:'b',title:'Donation',description:'test',tradeWishes:[],operationType:'DONATION'},
  ];
  await assert.rejects(runJ00ExchangeSearch({
    publicListings,
    evaluate:async code=>code.startsWith('[...')?['/annonces/a']:
      code.includes('.pm-exchange-pagination__status')?'Annonces 1–1 sur 99':true,
    waitUntil:async()=>{},
    journeyScreenshot:async()=>{throw new Error('must not capture success');},
  }), /Annonces 1–1 sur 1/);
});

test('pagination orchestration compares all pages and resets operation filter', async () => {
  const publicListings = Array.from({length:13}, (_,index)=>({
    id:String(index), operationType:index%2===0?'DONATION':'TRADE',
  }));
  let page=1, active=publicListings;
  const visited=[], captures=[];
  const evaluate=async code=>{
    const pages=Math.max(1,Math.ceil(active.length/6));
    if(code.includes('getAttribute("href")')) return active.slice((page-1)*6,page*6).map(item=>'/annonces/'+item.id);
    if(code.includes('pagination__status')) return active.length
      ? 'Annonces '+((page-1)*6+1)+'–'+Math.min(page*6,active.length)+' sur '+active.length : '0 annonce';
    if(code.includes('[aria-current=page]')) return String(page);
    if(code.includes('?.disabled===true')) return code.includes('Précédent')?page===1:page===pages;
    if(code.includes('pm-filter-pills')&&code.startsWith('[...')) return ['Toutes','Échanges','Dons'];
    if(code.includes('pm-filter-pills')&&code.includes('Dons')) {active=publicListings.filter(x=>x.operationType==='DONATION');page=1;return true;}
    if(code.includes('pm-filter-pills')&&code.includes('Toutes')) {active=publicListings;page=1;return true;}
    if(code.includes('pagination__nav button')) {
      if(code.includes('Suivant')) page++;
      else if(code.includes('Précédent')) page--;
      else { const match=code.match(/"Page (\d+)"/); assert.ok(match); page=Number(match[1]); }
      assert.ok(page>=1&&page<=pages); return true;
    }
    throw new Error('Unexpected browser expression: '+code);
  };
  const result=await runExchangePagination({
    publicListings,evaluate,
    waitUntil:async label=>{visited.push([label,page]);},
    journeyScreenshot:async name=>captures.push(name),
  });
  assert.equal(page,1);
  assert.deepEqual(visited.map(x=>x[1]),[1,2,3,2,1,2,1,1]);
  assert.deepEqual(captures,['j02-exchange-last-page']);
  assert.equal(result.allLinks.length,13);
  await result.pageButton('Page 3');
  await result.waitPage('last fixture',result.allLinks,3);
  assert.equal(page,3);
  await assert.rejects(runExchangePagination({publicListings:publicListings.slice(0,6)}),/at least seven/);
});
