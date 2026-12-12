import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createJ00ModerationJourneys, prepareJ00WithdrawalFixture } from './j00-listing-moderation.mjs';

const listing = {id:'listing-1',title:'Synthetic listing',token:{sub:'owner'}};
const moderator = {sub:'moderator'};
const reporter = {sub:'reporter'};
const reason = 'Recette J00 : préciser la description de la fiche.';
const initial = {id:listing.id,status:'PENDING',description:'Original description',
  moderationReason:null,images:Array.from({length:5},(_,i)=>({id:'image-'+i}))};

function harness(options={}) {
  let record=structuredClone(initial);
  let details, reportStatus='OPEN';
  const calls=[], apiResponses=[];
  const deps={
    projectName:'projet-indiv26-m6-ci',base:'http://localhost:13001',browserGateway:'http://127.0.0.1:13000',
    apiResponses,
    browserApi:async (token,path)=>{
      calls.push(['api',token.sub,path]);
      if(path==='/api/listings/me')return options.missingListing?[]:[structuredClone(record)];
      const report={id:'report-1',listingId:listing.id,reporterId:reporter.sub,
        reason:'OTHER',details,reviewerId:'admin',status:reportStatus,
        listing:{status:reportStatus==='ACTIONED'&&!options.notRemoved?'REJECTED':'APPROVED'}};
      if(path==='/api/moderation/reports?status=OPEN')return options.duplicateRecords?[report,report]:[report];
      if(path==='/api/moderation/reports?status='+reportStatus)return options.missingReview?[]:[report];
      throw Error('Unexpected API read');
    },
    fetchImpl:async(url,request)=>{
      calls.push(['public',url]);
      assert.equal(url,'http://127.0.0.1:13000/api/listings/listing-1');
      assert.equal(request.redirect,'manual');
      return {status:options.publicStatus??(['REVIEWED','DISMISSED'].includes(reportStatus)?200:404),json:async()=>({id:options.wrongPublicId?'wrong':listing.id,status:'APPROVED'})};
    },
    journeyOpen:async(...args)=>calls.push(['open',...args]),
    journeyScreenshot:async name=>calls.push(['shot',name]),
    journeySwitchUser:async user=>calls.push(['switch',user]),
    browserToken:async user=>{assert.equal(user,'demo-admin');return {sub:'admin'};},
    enrichedModerate:async (entry,token)=>{
      assert.equal(entry.id,listing.id);
      assert.equal(token,moderator);
      calls.push(['approve']);
      record.status='APPROVED';
    },
    evaluate:async expression=>{
      calls.push(['evaluate',expression]);
      if(expression.includes('Signalement synthétique J00 ')){
        details=expression.match(/Signalement synthétique J00 [a-f0-9-]+/)[0];
      }
      return !options.missingAction;
    },
    waitUntil:async (label,predicate)=>{
      calls.push(['wait',label,predicate]);
      if(label==='J00.3 empty rejection reason blocked'&&options.emptyReasonMutates)record.status='REJECTED';
      if(label==='J00.3 refused listing leaves moderation queue'){
        record.status='REJECTED';record.moderationReason=reason;
      }
      if(label==='J00.3 corrected listing returns to pending'){
        record.status='PENDING';record.description=initial.description+' Correction synthétique J00.';
        record.moderationReason=null;
        if(options.lostImage)record.images.pop();
      }
      if(label==='J00.3 report receipt')apiResponses.push({path:'/api/listings/listing-1/reports',status:201});
      if(label==='J00.3 duplicate report blocked')apiResponses.push({path:'/api/listings/listing-1/reports',status:options.duplicateStatus??409});
      if(label==='J00.3 reviewed report leaves open queue'){
        reportStatus=options.disposition??'REVIEWED';
        if(reportStatus==='ACTIONED'){
          record.status='REJECTED';
          record.moderationReason='Retirée après signalement: OTHER';
        }
      }
    },
  };
  return {deps,calls,record:()=>record};
}

test('moderation is limited to disposable local CI origins',()=>{
  const {deps}=harness();
  for(const override of [{projectName:'production'},{base:'https://remote.invalid'},
    {browserGateway:'http://user@localhost:13000'},{browserGateway:'http://localhost:13000/other'}]){
    assert.throws(()=>createJ00ModerationJourneys({...deps,...override}),/isolated CI|local origins/);
  }
});

test('refusal and correction preserve the exact listing and private images before reapproval',async()=>{
  const {deps,calls,record}=harness();
  await createJ00ModerationJourneys(deps).runJ00ListingCorrection(listing,moderator);
  assert.equal(record().status,'APPROVED');
  assert.equal(record().images.length,5);
  assert.equal(calls.filter(c=>c[0]==='public').length,3);
  assert.deepEqual(calls.filter(c=>c[0]==='switch').map(c=>c[1]),['demo-user','demo-moderator']);
  assert.deepEqual(calls.filter(c=>c[0]==='shot').map(c=>c[1]),['j00-listing-rejected','j00-listing-corrected-pending']);
  assert.equal(calls.at(-1)[0],'approve');
});

test('correction fails closed on missing record, public exposure, invalid refusal or image loss',async()=>{
  for(const [options,pattern] of [
    [{missingListing:true},/retain the exact listing/],
    [{publicStatus:200},/absent from public detail/],
    [{emptyReasonMutates:true},/PENDING/],
    [{lostImage:true},/preserve existing images/],
  ]){
    const {deps,calls}=harness(options);
    await assert.rejects(createJ00ModerationJourneys(deps).runJ00ListingCorrection(listing,moderator),pattern);
    assert.equal(calls.some(c=>c[0]==='approve'),false);
  }
});

test('report receipt, conflict and independent admin review are required',async()=>{
  const {deps,calls}=harness();
  await createJ00ModerationJourneys(deps).runJ00ReportReview(listing,reporter);
  assert.deepEqual(calls.filter(c=>c[0]==='api').map(c=>c.slice(1)),[
    ['admin','/api/moderation/reports?status=OPEN'],['admin','/api/moderation/reports?status=REVIEWED'],
  ]);
  assert.deepEqual(calls.filter(c=>c[0]==='switch').map(c=>c[1]),['demo-admin','demo-user']);
  assert.deepEqual(calls.filter(c=>c[0]==='shot').map(c=>c[1]),['j00-report-receipt','j00-report-reviewed']);
});

test('report review cannot pass with missing click, incorrect conflict, duplicate records or missing review',async()=>{
  for(const [options,pattern] of [
    [{missingAction:true},/Missing action/],
    [{duplicateStatus:200},/HTTP 409/],
    [{duplicateRecords:true},/Only one persisted report/],
    [{missingReview:true},/Reviewed report must persist/],
  ]){
    const {deps,calls}=harness(options);
    await assert.rejects(createJ00ModerationJourneys(deps).runJ00ReportReview(listing,reporter),pattern);
    assert.equal(calls.some(c=>c[0]==='shot'&&c[1]==='j00-report-reviewed'),false);
  }
});

test('dismissal preserves publication and actioned withdrawal verifies owner record and public privacy',async()=>{
  for(const disposition of ['DISMISSED','ACTIONED']){
    const {deps,calls}=harness({disposition});
    await createJ00ModerationJourneys(deps).runJ00ReportReview(listing,reporter,disposition);
    assert.ok(calls.some(c=>c[0]==='api'&&c[2]==='/api/moderation/reports?status='+disposition));
    assert.equal(calls.filter(c=>c[0]==='public').length,1);
    assert.ok(calls.some(c=>c[0]==='shot'&&c[1]==='j00-report-'+disposition.toLowerCase()));
  }
});

test('withdrawal fails when listing remains approved or public',async()=>{
  for(const [options,pattern] of [[{notRemoved:true},/REJECTED/],[{publicStatus:200},/absent from public detail/]]){
    const {deps,calls}=harness({disposition:'ACTIONED',...options});
    await assert.rejects(createJ00ModerationJourneys(deps).runJ00ReportReview(listing,reporter,'ACTIONED'),pattern);
    assert.equal(calls.some(c=>c[0]==='shot'&&c[1]==='j00-report-actioned'),false);
  }
});

test('unknown report disposition fails before browser interaction',async()=>{
  const {deps,calls}=harness();
  await assert.rejects(createJ00ModerationJourneys(deps).runJ00ReportReview(listing,reporter,'UNKNOWN'),/Unsupported report disposition/);
  assert.equal(calls.length,0);
});

test('withdrawal fixture is independently created and approved before switching to reporter',async()=>{
  const calls=[], withdrawn={id:'dedicated-withdrawal'}, ownerToken={sub:'moderator'};
  const actual=await prepareJ00WithdrawalFixture({ownerToken,
    journeySwitchUser:async user=>calls.push(['switch',user]),
    enrichedCreateListing:async (...args)=>{calls.push(['create',...args]);return withdrawn;},
    enrichedModerate:async (...args)=>calls.push(['approve',...args]),
  });
  assert.equal(actual,withdrawn);
  assert.deepEqual(calls,[['switch','demo-moderator'],['create','demo-moderator','DONATION','j00-withdrawn'],['approve',withdrawn,ownerToken],['switch','demo-user']]);
});

test('report form opening must complete before entry or duplicate submission',async()=>{
  const {deps,calls}=harness();
  await createJ00ModerationJourneys(deps).runJ00ReportReview(listing,reporter);
  const opens=calls.flatMap((c,i)=>c[0]==='wait'&&c[1]==='J00.3 report form opened'?[i]:[]);
  assert.equal(opens.length,2);
  assert.ok(calls[opens[0]+1][1].includes('Signalement synthétique J00 '));
  assert.ok(calls[opens[1]+1][1].includes('Envoyer le signalement'));
});

test('protected withdrawal preserves listing, report and transaction in both states',async()=>{
  for(const availability of ['RESERVED','COMPLETED']){
    const {deps,calls}=protectedHarness(availability);
    await createJ00ModerationJourneys(deps).runJ00ProtectedWithdrawal(listing,reporter,availability,'REVIEWED');
    assert.deepEqual(calls.filter(c=>c[0]==='switch').map(c=>c[1]),['demo-admin','demo-user']);
    assert.equal(calls.filter(c=>c[0]==='patch').length,1);
  }
});

function protectedHarness(availability,options={}){
  const {deps,calls}=harness();
  const entry={id:listing.id,status:'APPROVED',availabilityStatus:availability};
  const report={id:'protected-report',listingId:listing.id,reporterId:reporter.sub,status:'REVIEWED'};
  const transaction={id:'tx',targetListingId:listing.id,status:availability==='RESERVED'?'IN_PROGRESS':'COMPLETED',ownerConfirmedAt:null};
  let attempted=false;
  deps.browserToken=async()=>({sub:'admin',value:'synthetic-admin-token'});
  deps.browserApi=async(token,path)=>{
    if(path==='/api/listings/me')return [attempted&&options.changedListing?{...entry,status:'REJECTED'}:entry];
    if(path==='/api/transactions/me')return options.missingTransaction?[]:[attempted&&options.changedTransaction?{...transaction,ownerConfirmedAt:'changed'}:transaction];
    if(path==='/api/moderation/reports?status=REVIEWED')return options.missingReport?[]:[attempted&&options.changedReport?{...report,status:'ACTIONED'}:report];
    throw Error('Unexpected read');
  };
  deps.fetchImpl=async(url,request)=>{
    assert.equal(url,'http://127.0.0.1:13000/api/moderation/reports/protected-report');
    assert.equal(request.method,'PATCH');
    assert.equal(request.redirect,'manual');
    assert.equal(request.headers.authorization,'Bearer synthetic-admin-token');
    assert.deepEqual(JSON.parse(request.body),{status:'ACTIONED'});
    calls.push(['patch']);attempted=true;
    return {status:options.httpStatus??409};
  };
  return {deps,calls};
}

test('protected withdrawal cannot pass on wrong HTTP status or altered persisted records',async()=>{
  for(const [options,pattern] of [
    [{httpStatus:200},/HTTP 409/],
    [{changedListing:true},/must not mutate listing/],
    [{changedReport:true},/must not mutate report/],
    [{changedTransaction:true},/must not mutate transaction/],
    [{missingTransaction:true},/transaction must exist/],
    [{missingReport:true},/report must exist/],
  ]){
    const {deps}=protectedHarness('RESERVED',options);
    await assert.rejects(createJ00ModerationJourneys(deps).runJ00ProtectedWithdrawal(listing,reporter,'RESERVED','REVIEWED'),pattern);
  }
});

test('protected withdrawal rejects unsupported state before network interaction',async()=>{
  const {deps,calls}=protectedHarness('AVAILABLE');
  await assert.rejects(createJ00ModerationJourneys(deps).runJ00ProtectedWithdrawal(listing,reporter,'AVAILABLE','REVIEWED'),/Unsupported protected availability/);
  assert.equal(calls.length,0);
});

test('report click waits for authenticated header on the new detail page',async()=>{
  const {deps,calls}=harness();
  await createJ00ModerationJourneys(deps).runJ00ReportReview(listing,reporter);
  const open=calls.findIndex(c=>c[0]==='open'&&c[1]==='/annonces/listing-1');
  const ready=calls.findIndex(c=>c[0]==='wait'&&c[1]==='J00.3 authenticated report page');
  const click=calls.findIndex(c=>c[0]==='evaluate'&&c[1].includes('Signaler cette annonce'));
  assert.ok(open>=0&&ready>open&&click>ready);
  assert.ok(calls[ready][2].includes('.pm-account-menu'));
  assert.ok(calls[ready][2].includes('data-account-action=logout'));
  assert.ok(calls[ready][2].includes('http://localhost:13001'));
});

function openProtectedHarness(availability,options={}){
  const {deps,calls}=protectedHarness(availability,options);
  const author={sub:'independent-reporter'};
  const openReport={author,details:'Independent report'};
  const report={id:'open-report',listingId:listing.id,reporterId:author.sub,status:'OPEN',details:openReport.details};
  let attempted=false;
  const read=deps.browserApi;
  deps.browserApi=async(token,path)=>{
    if(path==='/api/moderation/reports?status=OPEN'){
      return [{...report,...(attempted&&options.changedOpenReport?{status:'ACTIONED'}:{})}];
    }
    return read(token,path);
  };
  deps.fetchImpl=async()=>{throw Error('Open report must be acted on through Chrome');};
  deps.waitUntil=async(label,predicate)=>{
    calls.push(['wait',label,predicate]);
    if(label==='J00.3 protected withdrawal visible error'){
      if(options.noVisibleError)throw Error('Missing visible error');
      attempted=true;
      deps.apiResponses.push({path:'/api/moderation/reports/open-report',status:options.httpStatus??409});
    }
  };
  return {deps,calls,openReport};
}

test('open report withdrawal uses exact browser card and observes 409 in both protected states',async()=>{
  for(const availability of ['RESERVED','COMPLETED']){
    const {deps,calls,openReport}=openProtectedHarness(availability);
    await createJ00ModerationJourneys(deps).runJ00ProtectedWithdrawal(listing,reporter,availability,'OPEN',openReport);
    assert.ok(calls.some(c=>c[0]==='evaluate'&&c[1].includes('Independent report')&&c[1].includes('Synthetic listing')&&c[1].includes('Retirer l’annonce')));
    assert.ok(calls.some(c=>c[0]==='wait'&&c[1]==='J00.3 protected withdrawal visible error'));
    assert.ok(calls.some(c=>c[0]==='shot'&&c[1]==='j00-protected-'+availability.toLowerCase()));
  }
});

test('open report conflict cannot pass without observed 409, visible error or unchanged report',async()=>{
  for(const [options,pattern] of [
    [{httpStatus:200},/UI withdrawal must receive HTTP 409/],
    [{noVisibleError:true},/Missing visible error/],
    [{changedOpenReport:true},/must not mutate report/],
  ]){
    const {deps,calls,openReport}=openProtectedHarness('RESERVED',options);
    await assert.rejects(createJ00ModerationJourneys(deps).runJ00ProtectedWithdrawal(listing,reporter,'RESERVED','OPEN',openReport),pattern);
    assert.equal(calls.some(c=>c[0]==='shot'),false);
  }
});

test('review and dismissal fail if exact listing is no longer public',async()=>{
  for(const disposition of ['REVIEWED','DISMISSED']){
    for(const [options,pattern] of [[{publicStatus:404},/remain publicly accessible/],[{wrongPublicId:true},/wrong/]]){
      const {deps,calls}=harness({disposition,...options});
      await assert.rejects(createJ00ModerationJourneys(deps).runJ00ReportReview(listing,reporter,disposition),pattern);
      assert.equal(calls.some(c=>c[0]==='shot'&&c[1]==='j00-report-'+disposition.toLowerCase()),false);
    }
  }
});

function selfReportHarness(options={}){
  const {deps,calls}=harness();
  const owned={...listing,token:{sub:'owner',value:'synthetic-owner-token'}};
  const record={id:listing.id,ownerId:'owner',status:'APPROVED',availabilityStatus:'AVAILABLE'};
  let attempted=false;
  deps.browserApi=async(token,path)=>{
    if(path==='/api/listings/me'){
      assert.equal(token,owned.token);
      return [{...record,...(attempted&&options.changedListing?{status:'REJECTED'}:{})}];
    }
    assert.equal(token.sub,'admin');
    assert.equal(path,'/api/moderation/reports?status=OPEN');
    return options.persistedReport?[{listingId:listing.id,reporterId:'owner'}]:[];
  };
  deps.evaluate=async expression=>{
    calls.push(['evaluate',expression]);
    assert.equal(expression,'!document.querySelector(".listing-detail__report")');
    return !options.visibleControl;
  };
  deps.fetchImpl=async(url,request)=>{
    assert.equal(url,'http://127.0.0.1:13000/api/listings/listing-1/reports');
    assert.equal(request.method,'POST');
    assert.equal(request.redirect,'manual');
    assert.equal(request.headers.authorization,'Bearer synthetic-owner-token');
    assert.equal(JSON.parse(request.body).reason,'OTHER');
    attempted=true;
    calls.push(['self-report']);
    return {status:options.httpStatus??403,json:async()=>({message:options.wrongReason?'Wrong error':'You cannot report your own listing'})};
  };
  return {deps,calls,owned};
}

test('self-report must be hidden in owner UI and rejected by API without persisting',async()=>{
  const {deps,calls,owned}=selfReportHarness();
  await createJ00ModerationJourneys(deps).runJ00SelfReportBlock(owned);
  assert.ok(calls.some(c=>c[0]==='wait'&&c[1]==='J00.3 owner identity confirmed'&&c[2].includes('C’est votre annonce.')));
  assert.equal(calls.filter(c=>c[0]==='self-report').length,1);
  assert.deepEqual(calls.filter(c=>c[0]==='switch').map(c=>c[1]),['demo-admin','demo-user']);
});

test('self-report evidence fails closed on visible control, wrong conflict or mutation',async()=>{
  for(const [options,pattern] of [
    [{visibleControl:true},/must not see the report section/],
    [{httpStatus:201},/HTTP 403/],
    [{wrongReason:true},/Wrong error/],
    [{changedListing:true},/must not mutate listing/],
    [{persistedReport:true},/No self-report may persist/],
  ]){
    const {deps,owned}=selfReportHarness(options);
    await assert.rejects(createJ00ModerationJourneys(deps).runJ00SelfReportBlock(owned),pattern);
  }
});
