// Unit-test the actual ExchangeSpace render tree and event callbacks.
// React hooks are driven by a deterministic state harness; real Chrome remains
// the independent browser/DOM proof in Integration & E2E.
jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useState: jest.fn(), useEffect: jest.fn(), useMemo: jest.fn(),
}));
jest.mock('../lib/api', () => ({ listingsApi: { public: jest.fn() } }));
jest.mock('next/link', () => ({ __esModule: true, default: () => null }));
jest.mock('../components/exchange-listing-card', () => ({ ExchangeListingCard: () => null }));
const React = jest.requireMock('react');
const { ExchangeSpace } = jest.requireActual('../components/exchange-space');
const { listingsApi } = jest.requireMock('../lib/api');

const fixtures = Array.from({length:13}, (_,i)=>({
  id: String(i+1), title: 'Objet '+(i+1), description: 'fixture',
  operationType: i%2===0?'DONATION':'TRADE', status:'APPROVED',
  category: i<7?'Livres':'Jeux', city: i<8?'Paris':'Lyon',
  condition:i<10?'GOOD':'NEW', tradeWishes: [], images: [],
}));
function harness(overrides={}) {
  const state=[fixtures,'ALL','',1,'','','',false,null];
  for(const [index,value] of Object.entries(overrides)) state[Number(index)]=value;
  let index=0, effect;
  React.useState.mockImplementation(initial=>{
    const i=index++;
    if(i>=state.length) throw new Error('Unexpected hook: '+String(initial));
    return [state[i], value=>{state[i]=typeof value==='function'?value(state[i]):value;}];
  });
  React.useMemo.mockImplementation(fn=>fn());
  React.useEffect.mockImplementation(fn=>{effect=fn;});
  return {state,render:()=>{index=0;return ExchangeSpace();},startEffect:()=>effect()};
}
function walk(tree, predicate) {
  if(Array.isArray(tree)) return tree.flatMap(item=>walk(item,predicate));
  if(!React.isValidElement(tree)) return [];
  return [...(predicate(tree)?[tree]:[]),...walk(tree.props.children,predicate)];
}
function one(tree,predicate) {
  const found=walk(tree,predicate); expect(found).toHaveLength(1);return found[0];
}
function cards(tree) {return walk(tree,x=>x.props.listing).map(x=>x.props.listing.id);}
function status(tree) {return one(tree,x=>x.props.role==='status').props.children;}
function button(tree,name) {
  return one(tree,x=>x.type==='button'&&(x.props['aria-label']===name||x.props.children===name));
}
function current(tree) {return one(tree,x=>x.props['aria-current']==='page').props.children;}
beforeEach(()=>jest.clearAllMocks());

test('six real approved cards per page, next/previous, page number and clamping',()=>{
  const h=harness({0:[...fixtures,{...fixtures[0],id:'pending',status:'PENDING'}]});
  let tree=h.render();expect(cards(tree)).toEqual(['1','2','3','4','5','6']);
  expect(status(tree)).toBe('Annonces 1–6 sur 13');expect(current(tree)).toBe(1);
  expect(button(tree,'Précédent').props.disabled).toBe(true);
  button(tree,'Suivant').props.onClick();tree=h.render();
  expect(cards(tree)).toEqual(['7','8','9','10','11','12']);expect(current(tree)).toBe(2);
  expect(status(tree)).toBe('Annonces 7–12 sur 13');
  button(tree,'Page 3').props.onClick();tree=h.render();
  expect(cards(tree)).toEqual(['13']);expect(status(tree)).toBe('Annonces 13–13 sur 13');
  expect(button(tree,'Suivant').props.disabled).toBe(true);
  button(tree,'Précédent').props.onClick();expect(current(h.render())).toBe(2);
  h.state[3]=999;expect(current(h.render())).toBe(3);
  const large=harness({0:Array.from({length:60},(_,i)=>({...fixtures[0],id:String(i)})),3:5});
  expect(walk(large.render(),x=>String(x.props['aria-hidden'])==='true'&&x.props.children==='…').length).toBe(2);
});

test.each([
  ['search',2,'Objet 1',tree=>one(tree,x=>x.type==='input'&&x.props.type==='search')],
  ['category',4,'Livres',tree=>walk(tree,x=>x.type==='select')[0]],
  ['city',5,'Paris',tree=>walk(tree,x=>x.type==='select')[1]],
  ['condition',6,'GOOD',tree=>walk(tree,x=>x.type==='select')[2]],
])('changing %s resets page and filters before slicing',(_label,index,value,find)=>{
  const h=harness({3:2});find(h.render()).props.onChange({target:{value}});
  expect(h.state[index]).toBe(value);expect(h.state[3]).toBe(1);
  const tree=h.render();expect(cards(tree).length).toBeLessThanOrEqual(6);
  expect(status(tree)).toMatch(/^Annonces 1–/);
});
test('operation filter and reset do not leave the requested page stale',()=>{
  const h=harness({3:2});button(h.render(),'🎁 Dons').props.onClick();
  expect(h.state[1]).toBe('DONATION');expect(h.state[3]).toBe(1);
  expect(cards(h.render())).toEqual(['1','3','5','7','9','11']);
  button(h.render(),'Suivant').props.onClick();
  expect(cards(h.render())).toEqual(['13']);
  button(h.render(),'Toutes les annonces').props.onClick();
  expect(h.state[3]).toBe(1);expect(cards(h.render())).toEqual(['1','2','3','4','5','6']);
});
test('empty, single-page, loading and error states do not expose stale navigation',()=>{
  let h=harness({0:[],3:9});let tree=h.render();
  expect(cards(tree)).toEqual([]);expect(status(tree)).toBe('0 annonce');
  expect(walk(tree,x=>x.props['aria-label']==='Pagination des annonces')).toHaveLength(0);
  h=harness({0:fixtures.slice(0,6),3:9});tree=h.render();
  expect(cards(tree)).toHaveLength(6);expect(status(tree)).toBe('Annonces 1–6 sur 6');
  expect(walk(tree,x=>x.props['aria-label']==='Pagination des annonces')).toHaveLength(0);
  tree=harness({7:true}).render();expect(cards(tree)).toEqual([]);
  expect(walk(tree,x=>x.props.role==='status')).toHaveLength(0);
  expect(walk(tree,x=>x.props.className==='pm-skeleton')).toHaveLength(6);
  tree=harness({8:'network failure'}).render();expect(cards(tree)).toEqual([]);
  expect(walk(tree,x=>x.props.role==='status')).toHaveLength(0);
  expect(walk(tree,x=>x.props.role==='alert')).toHaveLength(1);
});
test('approved API response, failures and cleanup retain public-only state',async()=>{
  let h=harness({0:[],7:true});h.render();
  listingsApi.public.mockResolvedValue([...fixtures,{...fixtures[0],status:'PENDING'}]);
  h.startEffect();await new Promise(setImmediate);expect(h.state[0]).toEqual(fixtures);
  expect(h.state[7]).toBe(false);expect(h.state[8]).toBeNull();
  h=harness({0:[],7:true});h.render();listingsApi.public.mockRejectedValue(new Error('offline'));
  h.startEffect();await new Promise(setImmediate);expect(h.state[8]).toBe('offline');expect(h.state[7]).toBe(false);
  h=harness({0:[],7:true});h.render();listingsApi.public.mockRejectedValue('unexpected');
  h.startEffect();await new Promise(setImmediate);expect(h.state[8]).toBe('Impossible de charger les annonces.');
  h=harness({0:[],7:true});h.render();listingsApi.public.mockResolvedValue(fixtures);
  h.startEffect()();await new Promise(setImmediate);expect(h.state[0]).toEqual([]);expect(h.state[7]).toBe(true);
  h=harness({0:[],7:true});h.render();listingsApi.public.mockRejectedValue(new Error('offline'));
  h.startEffect()();await new Promise(setImmediate);expect(h.state[8]).toBeNull();expect(h.state[7]).toBe(true);
});
