import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { accountMenuReady } from './m9-session-state.mjs';

// Dependencies are explicit so the same orchestration and persistence
// assertions are exercised in unit tests and the real Chrome CI journey.
export function createJ00ModerationJourneys({
  projectName, browserGateway, base, browserApi, evaluate, waitUntil,
  journeyOpen, journeyScreenshot, journeySwitchUser, enrichedModerate,
  browserToken, apiResponses, fetchImpl = fetch,
}) {
  assert.equal(projectName, 'projet-indiv26-m6-ci', 'Moderation requires isolated CI');
  for (const origin of [base, browserGateway]) {
    const url = new URL(origin);
    assert.ok(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname) &&
      !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
      'Moderation requires local origins');
  }
  // J00.3 reuses synthetic enriched fixtures and real Chrome actions.
  // Direct API requests are restricted to isolated negative contract checks.
  async function j00ListingRecord(listing) {
    const records = await browserApi(listing.token, '/api/listings/me');
    const record = records.find(item => item.id === listing.id);
    assert.ok(record, 'Owner must retain the exact listing');
    return record;
  }

  async function j00AssertPrivate(listing) {
    const response = await fetchImpl(browserGateway + '/api/listings/' + encodeURIComponent(listing.id), {
      redirect: 'manual', signal: AbortSignal.timeout(12000),
    });
    assert.equal(response.status, 404, 'Unapproved listing must be absent from public detail');
  }

  async function j00AssertPublic(listing) {
    const response = await fetchImpl(browserGateway + '/api/listings/' + encodeURIComponent(listing.id), {
      redirect: 'manual', signal: AbortSignal.timeout(12000),
    });
    assert.equal(response.status, 200, 'Reviewed or dismissed listing must remain publicly accessible');
    const published = await response.json();
    assert.equal(published.id, listing.id);
    assert.equal(published.status, 'APPROVED');
  }

  async function runJ00SelfReportBlock(listing) {
    const before = await j00ListingRecord(listing);
    assert.equal(before.ownerId, listing.token.sub);
    assert.equal(before.status, 'APPROVED');
    assert.equal(before.availabilityStatus, 'AVAILABLE');
    await journeyOpen('/annonces/'+encodeURIComponent(listing.id), '.listing-detail__proposal-target', 'J00.3 owner public detail', listing.title);
    await waitUntil('J00.3 owner identity confirmed', accountMenuReady(new URL(base).origin)+'&&document.querySelector(".listing-detail__proposal-target")?.textContent.includes("C’est votre annonce.")', 120);
    assert.equal(await evaluate('!document.querySelector(".listing-detail__report")'), true, 'Owner must not see the report section');
    const response = await fetchImpl(browserGateway+'/api/listings/'+encodeURIComponent(listing.id)+'/reports', {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(12000),
      headers: { authorization: 'Bearer '+listing.token.value, 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'OTHER', details: 'Synthetic self-report must be refused' }),
    });
    assert.equal(response.status, 403, 'Self-report must receive HTTP 403');
    const error = await response.json();
    assert.equal(error.message, 'You cannot report your own listing');
    assert.deepEqual(await j00ListingRecord(listing), before, 'Self-report must not mutate listing');
    await journeyScreenshot('j00-self-report-blocked');
    await journeySwitchUser('demo-admin');
    const admin = await browserToken('demo-admin');
    const reports = await browserApi(admin, '/api/moderation/reports?status=OPEN');
    assert.ok(!reports.some(r=>r.listingId===listing.id&&r.reporterId===listing.token.sub), 'No self-report may persist in open queue');
    await journeySwitchUser('demo-user');
    console.log('[J00.3 Chrome/API] Owner report control absent, self-report HTTP 403, no persisted open report: PASS');
  }

  async function j00SetField(selector, value) {
    assert.equal(await evaluate('(() => {const e=document.querySelector('+JSON.stringify(selector)+');' +
      'if(!e||e.disabled||e.readOnly)return false;const proto=e.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;' +
      'Object.getOwnPropertyDescriptor(proto,"value").set.call(e,'+JSON.stringify(value)+');' +
      'e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()'), true, 'Missing editable field');
    await waitUntil('J00.3 controlled field retained', 'document.querySelector('+JSON.stringify(selector)+')?.value==='+JSON.stringify(value), 60);
  }

  async function j00ClickButton(selector, label) {
    assert.equal(await evaluate('(() => {const b=[...document.querySelectorAll('+JSON.stringify(selector)+')].find(x=>x.textContent.trim()==='+JSON.stringify(label)+');' +
      'if(!b||b.disabled)return false;b.click();return true;})()'), true, 'Missing action: '+label);
  }

  async function runJ00ListingCorrection(listing, moderator) {
    assert.equal(projectName, 'projet-indiv26-m6-ci');
    const before = await j00ListingRecord(listing);
    assert.equal(before.status, 'PENDING');
    assert.equal(before.images.length, 5);
    await j00AssertPrivate(listing);
    await journeyOpen('/moderation', '.moderation-list', 'J00.3 pending listing refusal');
    const row = '[...document.querySelectorAll(".moderation-list .moderation-item")].find(c=>c.querySelector("summary")?.textContent.includes('+JSON.stringify(listing.title)+'))';
    await waitUntil('J00.3 exact pending row', '!!('+row+')', 120);
    assert.equal(await evaluate('(() => {const r='+row+';if(!r)return false;if(!r.open)r.querySelector("summary").click();return r.open;})()'), true);
    const reject = '(() => {const r='+row+';const b=[...r.querySelectorAll("button")].find(x=>x.textContent.trim()==="Refuser avec motif");if(!b||b.disabled)return false;b.click();return true;})()';
    assert.equal(await evaluate(reject), true);
    await waitUntil('J00.3 empty rejection reason blocked', 'document.querySelector(".notice--error[role=alert]")?.textContent.includes("au moins 3 caractères")', 80);
    assert.equal((await j00ListingRecord(listing)).status, 'PENDING');
    const reason = 'Recette J00 : préciser la description de la fiche.';
    assert.equal(await evaluate('(() => {const r='+row+';const e=r?.querySelector(".moderation-actions textarea");if(!e)return false;' +
      'Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(e,'+JSON.stringify(reason)+');' +
      'e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()'), true);
    await waitUntil('J00.3 exact rejection reason', '('+row+')?.querySelector("textarea")?.value==='+JSON.stringify(reason), 60);
    assert.equal(await evaluate(reject), true);
    await waitUntil('J00.3 refused listing leaves moderation queue', '!('+row+')', 120);
    const refused = await j00ListingRecord(listing);
    assert.equal(refused.status, 'REJECTED');
    assert.equal(refused.moderationReason, reason);
    await j00AssertPrivate(listing);

    await journeySwitchUser('demo-user');
    await journeyOpen('/mes-annonces', '.shelf-panel', 'J00.3 owner sees refused listing');
    const personal = '[...document.querySelectorAll(".personal-row")].find(c=>c.querySelector("h3")?.textContent.trim()==='+JSON.stringify(listing.title)+')';
    await waitUntil('J00.3 refused row with reason', '('+personal+')?.querySelector(".personal-row__status--rejected")&&('+personal+')?.querySelector(".personal-row__reason")?.textContent.includes('+JSON.stringify(reason)+')', 120);
    await journeyScreenshot('j00-listing-rejected');
    assert.equal(await evaluate('(() => {const r='+personal+';const b=[...r.querySelectorAll("button")].find(x=>x.textContent.trim()==="Corriger");if(!b)return false;b.click();return true;})()'), true);
    await waitUntil('J00.3 correction dialog', '!!document.querySelector(".edit-dialog form.listing-form")', 80);
    const revised = before.description + ' Correction synthétique J00.';
    await j00SetField('.edit-dialog form.listing-form textarea', revised);
    await j00ClickButton('.edit-dialog form.listing-form button[type=submit]', 'Enregistrer la correction');
    await waitUntil('J00.3 corrected listing returns to pending', '!document.querySelector(".edit-dialog")&&!!('+personal+')?.querySelector(".personal-row__status--pending")', 120);
    const corrected = await j00ListingRecord(listing);
    assert.equal(corrected.status, 'PENDING');
    assert.equal(corrected.description, revised);
    assert.equal(corrected.moderationReason, null);
    assert.deepEqual(corrected.images.map(x=>x.id), before.images.map(x=>x.id), 'Correction without new photos must preserve existing images');
    await j00AssertPrivate(listing);
    await journeyScreenshot('j00-listing-corrected-pending');
    await journeySwitchUser('demo-moderator');
    await enrichedModerate(listing, moderator);
    console.log('[J00.3 Chrome] Empty reason rejected, listing refused, owner corrected, same images, private until approved: PASS');
  }

  async function submitJ00Report(listing) {
    assert.equal(projectName, 'projet-indiv26-m6-ci');
    const details = 'Signalement synthétique J00 '+randomUUID();
    await journeyOpen('/annonces/'+encodeURIComponent(listing.id), '.listing-detail__report', 'J00.3 report listing', listing.title);
    // Public detail can be server-rendered before Keycloak hydration.
    await waitUntil('J00.3 authenticated report page', accountMenuReady(new URL(base).origin), 120);
    const reportPath = '/api/listings/'+listing.id+'/reports';
    const start = apiResponses.length;
    await j00ClickButton('.listing-detail__report button', 'Signaler cette annonce');
    await waitUntil('J00.3 report form opened', '!!document.querySelector(".listing-detail__report-form textarea")', 80);
    await j00SetField('.listing-detail__report-form textarea', details);
    await j00ClickButton('.listing-detail__report-form button', 'Envoyer le signalement');
    await waitUntil('J00.3 report receipt', 'document.querySelector(".listing-detail__report .notice--success")?.textContent.includes("Signalement enregistré")', 120);
    assert.ok(apiResponses.slice(start).some(r=>r.path===reportPath&&r.status===201), 'Report must receive real HTTP 201');
    await journeyScreenshot('j00-report-receipt');
    const duplicateStart = apiResponses.length;
    await j00ClickButton('.listing-detail__report button', 'Signaler cette annonce');
    await waitUntil('J00.3 report form opened', '!!document.querySelector(".listing-detail__report-form textarea")', 80);
    await j00ClickButton('.listing-detail__report-form button', 'Envoyer le signalement');
    await waitUntil('J00.3 duplicate report blocked', '!!document.querySelector(".listing-detail__report .notice--error")', 120);
    assert.ok(apiResponses.slice(duplicateStart).some(r=>r.path===reportPath&&r.status===409), 'Duplicate report must receive HTTP 409');
    return details;
  }

  async function runJ00ReportReview(listing, reporter, disposition = 'REVIEWED') {
    const action = { REVIEWED: 'Marquer examiné', DISMISSED: 'Classer sans suite', ACTIONED: 'Retirer l’annonce' }[disposition];
    assert.ok(action, 'Unsupported report disposition');
    const details = await submitJ00Report(listing);
    await journeySwitchUser('demo-admin');
    const admin = await browserToken('demo-admin');
    const records = await browserApi(admin, '/api/moderation/reports?status=OPEN');
    const matches = records.filter(r=>r.listingId===listing.id&&r.reporterId===reporter.sub);
    assert.equal(matches.length, 1, 'Only one persisted report for reporter and listing');
    const report = matches[0];
    assert.equal(report.details, details);
    assert.equal(report.reason, 'OTHER');
    await journeyOpen('/moderation', '.management-v2__reports', 'J00.3 moderator reviews report');
    const card = '[...document.querySelectorAll(".management-v2__report-card")].find(c=>c.querySelector("p")?.textContent==='+JSON.stringify(details)+')';
    await waitUntil('J00.3 exact persisted report displayed', '!!('+card+')', 120);
    assert.equal(await evaluate('(() => {const r='+card+';const b=[...r.querySelectorAll("button")].find(x=>x.textContent.trim()==='+JSON.stringify(action)+');if(!b||b.disabled)return false;b.click();return true;})()'), true);
    await waitUntil('J00.3 reviewed report leaves open queue', '!('+card+')', 120);
    const reviewed = (await browserApi(admin, '/api/moderation/reports?status='+disposition)).find(r=>r.id===report.id);
    assert.ok(reviewed, 'Reviewed report must persist');
    assert.equal(reviewed.reviewerId, admin.sub);
    assert.equal(reviewed.status, disposition);
    assert.equal(reviewed.listing.status, disposition === 'ACTIONED' ? 'REJECTED' : 'APPROVED');
    if (disposition === 'ACTIONED') {
      const removed = await j00ListingRecord(listing);
      assert.equal(removed.status, 'REJECTED');
      assert.equal(removed.moderationReason, 'Retirée après signalement: OTHER');
      await j00AssertPrivate(listing);
    } else {
      await j00AssertPublic(listing);
    }
    await journeyScreenshot('j00-report-'+disposition.toLowerCase());
    await journeySwitchUser('demo-user');
    console.log('[J00.3 Chrome] Report submitted, duplicate rejected, disposition '+disposition+' persisted: PASS');
  }
  // Reuse the already persisted report; its disposition must remain unchanged.
  async function runJ00ProtectedWithdrawal(listing, reporter, availability, priorDisposition, openReport = null) {
    const expectedTransaction = { RESERVED: 'IN_PROGRESS', COMPLETED: 'COMPLETED' }[availability];
    assert.ok(expectedTransaction, 'Unsupported protected availability');
    const before = await j00ListingRecord(listing);
    assert.equal(before.status, 'APPROVED');
    assert.equal(before.availabilityStatus, availability);
    const readTransaction = async () => {
      const transactions = await browserApi(reporter, '/api/transactions/me');
      const transaction = transactions.find(item => item.targetListingId === listing.id);
      assert.ok(transaction, 'Protected transaction must exist');
      assert.equal(transaction.status, expectedTransaction);
      return transaction;
    };
    const transaction = await readTransaction();
    await journeySwitchUser('demo-admin');
    const admin = await browserToken('demo-admin');
    const reportAuthor = openReport?.author ?? reporter;
    const report = (await browserApi(admin, '/api/moderation/reports?status='+priorDisposition))
      .find(item => item.listingId === listing.id && item.reporterId === reportAuthor.sub);
    assert.ok(report, 'Protected listing report must exist');
    const path = '/api/moderation/reports/'+encodeURIComponent(report.id);
    if (openReport) {
      assert.equal(priorDisposition, 'OPEN');
      assert.equal(report.status, 'OPEN');
      assert.equal(report.details, openReport.details);
      await journeyOpen('/moderation', '.management-v2__reports', 'J00.3 protected open report');
      const card = '[...document.querySelectorAll(".management-v2__report-card")].find(c=>c.querySelector("p")?.textContent==='+JSON.stringify(openReport.details)+'&&c.querySelector("h3")?.textContent==='+JSON.stringify(listing.title)+')';
      await waitUntil('J00.3 protected exact report displayed', '!!('+card+')', 120);
      const start = apiResponses.length;
      assert.equal(await evaluate('(() => {const r='+card+';const b=[...r.querySelectorAll("button")].find(x=>x.textContent.trim()==="Retirer l’annonce");if(!b||b.disabled)return false;b.click();return true;})()'), true, 'Missing protected withdrawal button');
      await waitUntil('J00.3 protected withdrawal visible error', '[...document.querySelectorAll(".notice--error[role=alert]")].some(e=>e.textContent.includes("A reserved or completed listing cannot be removed through report moderation"))&&!!('+card+')', 120);
      assert.ok(apiResponses.slice(start).some(r=>r.path===path&&r.status===409), 'Protected UI withdrawal must receive HTTP 409');
    } else {
      // Reviewed reports are not exposed in the open-only UI.
      const response = await fetchImpl(browserGateway+path, {
        method: 'PATCH', redirect: 'manual', signal: AbortSignal.timeout(12000),
        headers: { authorization: 'Bearer '+admin.value, 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'ACTIONED' }),
      });
      assert.equal(response.status, 409, 'Protected withdrawal must receive HTTP 409');
    }
    const persisted = (await browserApi(admin, '/api/moderation/reports?status='+priorDisposition))
      .find(item => item.id === report.id);
    assert.deepEqual(persisted, report, 'Rejected withdrawal must not mutate report');
    assert.deepEqual(await j00ListingRecord(listing), before, 'Rejected withdrawal must not mutate listing');
    assert.deepEqual(await readTransaction(), transaction, 'Rejected withdrawal must not mutate transaction');
    if (openReport) await journeyScreenshot('j00-protected-'+availability.toLowerCase());
    await journeySwitchUser('demo-user');
    console.log('[J00.3 '+(openReport?'Chrome':'API')+'] Protected withdrawal '+availability+' HTTP 409, report/listing/transaction unchanged: PASS');
  }
  return { runJ00ListingCorrection, runJ00ReportReview, runJ00ProtectedWithdrawal, submitJ00Report, runJ00SelfReportBlock };
}

// Dedicated disposable listing: never withdraw a fixture used by DON/TROC.
export async function prepareJ00WithdrawalFixture({ journeySwitchUser, enrichedCreateListing, enrichedModerate, ownerToken }) {
  await journeySwitchUser('demo-moderator');
  const withdrawn = await enrichedCreateListing('demo-moderator', 'DONATION', 'j00-withdrawn');
  await enrichedModerate(withdrawn, ownerToken);
  await journeySwitchUser('demo-user');
  return withdrawn;
}
