import assert from 'node:assert/strict';
import { accountMenuReady } from './m9-session-state.mjs';

/** Isolated browser journey; all mutations use real UI controls. */
export async function runJ005Favorites({
  projectName, listing, member, other, read, openDetail, openFavorites,
  switchUser, clickDetail, clickRemove, reload, screenshot,
}) {
  assert.equal(projectName,'projet-indiv26-m6-ci','Favorites recipe requires isolated CI');
  assert.ok(listing.id && listing.title && member.sub && other.sub);
  assert.notEqual(member.sub,other.sub);
  const route='/api/favorites/'+encodeURIComponent(listing.id);
  async function check(actor,expected){
    const [state,items]=await Promise.all([read(actor,route),read(actor,'/api/favorites')]);
    assert.deepEqual(state,{listingId:listing.id,favorited:expected});
    const matches=items.filter(item=>item.id===listing.id);
    assert.equal(matches.length,expected?1:0,'Exact favorite count for actor');
    if(expected){
      assert.equal(matches[0].title,listing.title);
      assert.equal(matches[0].status,'APPROVED');
    }
  }
  await check(member,false);
  await check(other,false);
  await openDetail(false);
  await clickDetail(true);
  await check(member,true);
  await check(other,false);
  await openFavorites(true);
  await reload(true);
  await check(member,true);
  await screenshot('j005-favorite-persisted');

  await switchUser(other);
  await openFavorites(false);
  await openDetail(false);
  await check(other,false);
  await check(member,true);
  await screenshot('j005-favorite-isolation');

  await switchUser(member);
  await openFavorites(true);
  await clickRemove();
  await check(member,false);
  await reload(false);
  await openDetail(false);
  await check(member,false);
  await check(other,false);
  await screenshot('j005-favorite-removed');
  console.log('[J00.5 Chrome] Favorite add/list/reload, second account isolation, remove/reload and detail state: PASS');
}

/** Bind the recipe to CDP and exact existing UI selectors. */
export function createFavoriteBrowserActions({
  base, listing, member, other, evaluate, waitUntil, command,
  journeyOpen, journeySwitchUser, journeyScreenshot, apiResponses,
}){
  const origin=new URL(base).origin;
  const detail='/annonces/'+encodeURIComponent(listing.id);
  const api='/api/favorites/'+encodeURIComponent(listing.id);
  const auth=accountMenuReady(origin);
  const button='document.querySelector(".listing-detail__favorite")';
  const label=expected=>expected?'Retirer des favoris':'Ajouter aux favoris';
  const detailReady=expected=>auth+'&&location.pathname==='+JSON.stringify(detail)+
    '&&!!'+button+'&&!'+button+'.disabled&&'+button+'.textContent.trim().endsWith('+JSON.stringify(label(expected))+')';
  const cards='[...document.querySelectorAll(".pm-account-placeholder .listing-card")].filter(c=>c.querySelector("a.listing-card__link")?.getAttribute("href")==='+JSON.stringify(detail)+')';
  const listReady=expected=>auth+'&&location.pathname==="/favoris"&&(()=>{'+
    'const root=document.querySelector(".pm-account-placeholder");if(!root||root.querySelector("[role=alert], [aria-busy=true]"))return false;'+
    'if(!root.querySelector(".pm-listing-grid")&&root.querySelector(".pm-empty-table strong")?.textContent.trim()!=="Aucun favori enregistré")return false;'+
    'const cards='+cards+';return cards.length==='+Number(expected)+
    (expected?'&&cards[0].querySelector("h3")?.textContent.trim()==='+JSON.stringify(listing.title):'')+';})()';
  const waitDetail=expected=>waitUntil('J00.5 exact favorite detail '+expected,detailReady(expected),120);
  const waitList=expected=>waitUntil('J00.5 exact favorite list '+expected,listReady(expected),120);
  function observed(start,path,status){
    assert.ok(apiResponses.slice(start).some(item=>item.path===path&&item.status===status),
      'Missing fresh browser HTTP '+status+' '+path);
  }
  return {
    openDetail:async expected=>{
      const start=apiResponses.length;
      await journeyOpen(detail,'.listing-detail__favorite','J00.5 favorite detail',listing.title);
      await waitDetail(expected);
      observed(start,api,200);
    },
    clickDetail:async expected=>{
      assert.equal(expected,true);
      const start=apiResponses.length;
      assert.equal(await evaluate('(()=>{if(!('+detailReady(false)+'))return false;'+button+'.click();return true;})()'),true,'Missing enabled add favorite button');
      await waitDetail(true);
      observed(start,api,201);
    },
    openFavorites:async expected=>{
      const start=apiResponses.length;
      await journeyOpen('/favoris','.pm-account-placeholder','J00.5 favorites page');
      await waitList(expected);
      observed(start,'/api/favorites',200);
    },
    reload:async expected=>{
      const oldOrigin=await evaluate('performance.timeOrigin');
      assert.ok(Number.isFinite(oldOrigin)&&oldOrigin>0);
      const start=apiResponses.length;
      await command('Page.reload',{ignoreCache:true});
      await waitUntil('J00.5 new favorites document',
        'performance.timeOrigin>'+oldOrigin+'&&performance.getEntriesByType("navigation")[0]?.type==="reload"&&location.pathname==="/favoris"&&document.readyState!=="loading"',120);
      await waitList(expected);
      observed(start,'/api/favorites',200);
    },
    switchUser:async actor=>{
      assert.ok(actor===member||actor===other,'Unexpected favorite actor');
      await journeySwitchUser(actor.username);
    },
    clickRemove:async()=>{
      const start=apiResponses.length;
      const click='(()=>{if(!('+listReady(true)+'))return false;const cards='+cards+';'+
        'const b=[...cards[0].querySelectorAll("button")].find(x=>x.textContent.trim()==="Retirer des favoris");'+
        'if(!b||b.disabled)return false;b.click();return true;})()';
      assert.equal(await evaluate(click),true,'Missing exact remove favorite button');
      await waitList(false);
      observed(start,api,200);
    },
    screenshot:journeyScreenshot,
  };
}
