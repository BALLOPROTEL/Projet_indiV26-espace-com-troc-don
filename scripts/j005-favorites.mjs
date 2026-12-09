import assert from 'node:assert/strict';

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
