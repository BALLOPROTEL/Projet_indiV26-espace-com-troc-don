import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { assertShopTarget } from './j00-shop-catalog.mjs';

export async function verifyHistoricalNotificationReplay(p,x,load){
  const assert=load('node:assert/strict');
  const {NotificationStore}=load('./dist/notifications/notification.store');
  const {PrivacyService}=load('./dist/privacy/privacy.service');
  const {privacySubjectKey}=load('./dist/privacy/privacy-subject-lock');
  const {connect}=load('amqplib');
  const store=new NotificationStore(p);
  const privacy=new PrivacyService(p);
  const cutoff=await p.notificationPrivacyCutoff.findUniqueOrThrow({where:{subjectKey:privacySubjectKey(x.user)}});
  assert.ok(new Date(x.oldEvent.occurredAt)<=cutoff.cutoff);
  assert.equal(await store.record(x.oldEvent),false);
  const unseen={...x.oldEvent,eventId:x.event+'-unseen',data:{...x.oldEvent.data,ownerId:x.other,requesterId:x.user}};
  assert.equal(await store.record(unseen),false);
  assert.equal(await p.notificationEvent.count({where:{eventId:{in:[x.event,unseen.eventId]}}}),0);

  // Anonymization permits legitimate new activity after the historical cutoff.
  const freshTime=new Date(cutoff.cutoff.getTime()+1).toISOString();
  const fresh={...unseen,eventId:x.event+'-new',occurredAt:freshTime};
  assert.equal(await store.record(fresh),true);
  assert.equal(await store.record(fresh),false);
  const raceSubject=x.event+'-race-subject';
  const race={...unseen,eventId:x.event+'-race',data:{...unseen.data,requesterId:raceSubject}};
  await Promise.all([store.record(race),privacy.anonymize(raceSubject)]);
  assert.equal(await p.notificationEvent.findUnique({where:{eventId:race.eventId}}),null);
  assert.equal(await store.record(race),false);

  // Real broker replay of the exact old envelope. The host checks consumer
  // acknowledgement logs and reads PostgreSQL again after consumption.
  const connection=await connect(process.env.RABBITMQ_URL);
  try{
    const channel=await connection.createConfirmChannel();
    try{
      channel.publish('marketplace.events',x.oldEvent.type,Buffer.from(JSON.stringify(x.oldEvent)),{persistent:true});
      await channel.waitForConfirms();
    }finally{await channel.close();}
  }finally{await connection.close();}
  return true;
}

// Synthetic historical decisions: the subject may have had a former
// moderation role. No real account history is created or inferred.
export async function seedAuditPrivacy(p,x){
  const revision=new Date('2026-01-01T00:00:00.000Z');
  const common={action:'REJECT',beforeState:'PENDING',afterState:'REJECTED',reasonCode:'MODERATOR_REJECTION',reviewedUpdatedAt:revision};
  await p.moderationDecision.createMany({data:[
    {...common,id:x.listing+'-audit-owner',listingId:x.listing,actorId:x.other,reasonText:'Synthetic owned listing reason'},
    {...common,id:x.listing+'-audit-actor',listingId:x.control,actorId:x.user,reasonText:'Synthetic former actor reason'},
    {...common,id:x.listing+'-audit-control',listingId:x.control,actorId:x.other,reasonText:'Preserve unrelated audit reason'},
  ]});
  return true;
}

export async function readAuditPrivacy(p,x){
  return p.moderationDecision.findMany({where:{id:{in:[x.listing+'-audit-owner',x.listing+'-audit-actor',x.listing+'-audit-control']}},orderBy:{id:'asc'}});
}

export function createPrivacyFixture({projectName,base,gateway,issuer,member,other,png,runCommand=spawnSync}){
  for(const origin of [base,gateway,issuer])assertShopTarget(projectName,origin);
  assert.equal(member.username,'demo-privacy-j007');
  assert.match(member.sub,/^[0-9a-f-]{36}$/i);
  assert.equal(new URL(base).port,'13001');
  assert.equal(new URL(gateway).port,'13000');
  assert.equal(new URL(issuer).port,'18081');
  assert.ok(member.sub&&other.sub&&member.sub!==other.sub&&member.roles.includes('USER')&&!member.roles.includes('ADMIN')&&!member.roles.includes('MODERATOR'));
  assert.equal(other.username,'demo-user');
  const prefix='j007-privacy-'+randomUUID();
  const x={user:member.sub,other:other.sub,listing:prefix+'-listing',control:prefix+'-control',image:prefix+'-image',key:'listings/'+prefix+'/fixture.png',proposal:prefix+'-proposal',transaction:prefix+'-transaction',conversation:prefix+'-conversation',message:prefix+'-message',otherMessage:prefix+'-other-message',cart:prefix+'-cart',order:prefix+'-order',event:prefix+'-event',controlEvent:prefix+'-control-event',png:png.toString('base64')};
  function exec(service,operation){
    assert.ok(['catalog-service','marketplace-service','commerce-service','notification-service'].includes(service));
    const source='const {PrismaClient}=require("./generated/prisma");const x='+JSON.stringify(x)+';const p=new PrismaClient();'+
      '(async()=>{try{const result=await ('+operation.toString()+')(p,x,require);process.stdout.write(JSON.stringify(result??null));}finally{await p.$disconnect();}})().catch(()=>{process.exitCode=1;});';
    const result=runCommand('/usr/bin/docker',['--host','unix:///var/run/docker.sock','compose','--project-name',projectName,'-f','compose.yaml','exec','-T',service,'node','-'],{input:source,encoding:'utf8',timeout:60000,env:{...process.env,DOCKER_HOST:'unix:///var/run/docker.sock',DOCKER_CONTEXT:''}});
    assert.equal(result.status,0,'Isolated privacy fixture operation failed: '+service);
    return JSON.parse(result.stdout);
  }
  function seed(){
    exec('catalog-service',async(p,x)=>{
      const {S3Client,PutObjectCommand}=require('@aws-sdk/client-s3');
      const s3=new S3Client({endpoint:process.env.S3_ENDPOINT,region:process.env.S3_REGION||'us-east-1',forcePathStyle:true,credentials:{accessKeyId:process.env.S3_ACCESS_KEY,secretAccessKey:process.env.S3_SECRET_KEY}});
      await s3.send(new PutObjectCommand({Bucket:process.env.S3_BUCKET,Key:x.key,Body:Buffer.from(x.png,'base64'),ContentType:'image/png'}));
      await p.listing.create({data:{id:x.listing,ownerId:x.user,title:'Synthetic privacy listing',description:'Synthetic privacy content',operationType:'TRADE',status:'APPROVED',availabilityStatus:'RESERVED',category:'Livres',city:'Paris',condition:'GOOD',images:{create:{id:x.image,objectKey:x.key,mimeType:'image/png',sizeBytes:Buffer.from(x.png,'base64').length,position:0}},tradeWishes:{create:{label:'Synthetic wish',position:0}}}});
      await p.listing.create({data:{id:x.control,ownerId:x.other,title:'Synthetic unrelated listing',description:'Preserve control listing',operationType:'DONATION',status:'APPROVED'}});
      await p.listingFavorite.createMany({data:[{userId:x.user,listingId:x.control},{userId:x.other,listingId:x.listing}]});
      return true;
    });
    exec('catalog-service',seedAuditPrivacy);
    exec('marketplace-service',async(p,x)=>{
      await p.proposal.create({data:{id:x.proposal,targetListingId:x.control,requesterId:x.user,type:'DONATION_REQUEST',status:'ACCEPTED',message:'Synthetic private proposal'}});
      await p.marketplaceTransaction.create({data:{id:x.transaction,proposalId:x.proposal,targetListingId:x.control,ownerId:x.other,requesterId:x.user,status:'COMPLETED'}});
      await p.conversation.create({data:{id:x.conversation,proposalId:x.proposal,ownerId:x.other,requesterId:x.user,messages:{create:[{id:x.message,senderId:x.user,body:'Synthetic private message'},{id:x.otherMessage,senderId:x.other,body:'Preserve counterparty message'}]}}});
      return true;
    });
    exec('commerce-service',async(p,x)=>{
      await p.cart.create({data:{id:x.cart,userId:x.user,items:{create:{productId:x.listing,variantId:x.listing+'-variant',quantity:1}}}});
      await p.order.create({data:{id:x.order,userId:x.user,status:'DRAFT',subtotalCents:1000,idempotencyKey:x.order,recipientFirstName:'Synthetic',recipientLastName:'Privacy',email:'privacy@example.invalid',addressLine1:'Synthetic address',postalCode:'75001',city:'Paris',countryCode:'FR',items:{create:{productId:x.listing,variantId:x.listing+'-variant',productSlug:x.listing,productName:'Synthetic item',variantLabel:'Standard',unitPriceCents:1000,quantity:1,lineTotalCents:1000}}}});
      return true;
    });
    exec('notification-service',async(p,x)=>{
      const event=(id,recipient)=>({eventId:id,type:'proposal.created',version:1,occurredAt:new Date().toISOString(),source:'marketplace-service',data:{proposalId:x.proposal,targetListingId:x.control,requesterId:x.other,ownerId:recipient,proposalType:'DONATION_REQUEST',offeredListingId:null}});
      await p.notificationEvent.createMany({data:[{eventId:x.event,event:event(x.event,x.user),recipientIds:[x.user]},{eventId:x.controlEvent,event:event(x.controlEvent,x.other),recipientIds:[x.other]}]});
      return true;
    });
  }
  function snapshot(){
    const catalog=exec('catalog-service',async(p,x)=>{
      const {S3Client,HeadObjectCommand}=require('@aws-sdk/client-s3');
      const s3=new S3Client({endpoint:process.env.S3_ENDPOINT,region:process.env.S3_REGION||'us-east-1',forcePathStyle:true,credentials:{accessKeyId:process.env.S3_ACCESS_KEY,secretAccessKey:process.env.S3_SECRET_KEY}});
      let objectExists=true;
      try{await s3.send(new HeadObjectCommand({Bucket:process.env.S3_BUCKET,Key:x.key}));}catch(e){if(e.$metadata?.httpStatusCode!==404)throw e;objectExists=false;}
      return {listing:await p.listing.findUnique({where:{id:x.listing},include:{images:true,tradeWishes:true}}),control:await p.listing.findUnique({where:{id:x.control}}),favorites:await p.listingFavorite.findMany({where:{OR:[{userId:x.user},{listingId:x.listing}]},orderBy:[{userId:'asc'},{listingId:'asc'}]}),ledger:await p.privacyExecution.findUnique({where:{contactMessageId:x.contactId}}),objectExists};
    });
    const marketplace=exec('marketplace-service',async(p,x)=>({proposal:await p.proposal.findUnique({where:{id:x.proposal}}),transaction:await p.marketplaceTransaction.findUnique({where:{id:x.transaction}}),conversation:await p.conversation.findUnique({where:{id:x.conversation},include:{messages:{orderBy:{id:'asc'}}}})}));
    const commerce=exec('commerce-service',async(p,x)=>({cart:await p.cart.findUnique({where:{id:x.cart},include:{items:true}}),order:await p.order.findUnique({where:{id:x.order},include:{items:true}})}));
    const notification=exec('notification-service',async(p,x)=>({target:await p.notificationEvent.findUnique({where:{eventId:x.event}}),control:await p.notificationEvent.findUnique({where:{eventId:x.controlEvent}})}));
    const decisions=exec('catalog-service',readAuditPrivacy);
    return {catalog:{...catalog,decisions},marketplace,commerce,notification};
  }
  function guard(stage){
    if(stage==='marketplace'){
      exec('catalog-service',async(p,x)=>p.listing.update({where:{id:x.listing},data:{availabilityStatus:'AVAILABLE'}}));
      exec('marketplace-service',async(p,x)=>p.marketplaceTransaction.update({where:{id:x.transaction},data:{status:'IN_PROGRESS'}}));
    }else if(stage==='commerce'){
      exec('marketplace-service',async(p,x)=>p.marketplaceTransaction.update({where:{id:x.transaction},data:{status:'COMPLETED'}}));
      exec('commerce-service',async(p,x)=>p.order.update({where:{id:x.order},data:{status:'AWAITING_PAYMENT'}}));
    }else if(stage==='ready'){
      exec('commerce-service',async(p,x)=>p.order.update({where:{id:x.order},data:{status:'CANCELLED'}}));
    }else assert.fail('Unexpected privacy guard fixture stage');
  }
  async function replayAfterPurge(oldEvent){
    assert.equal(oldEvent.eventId,x.event);
    assert.equal(oldEvent.data.ownerId,x.user);
    x.oldEvent=oldEvent;
    exec('notification-service',verifyHistoricalNotificationReplay);
    const deadline=Date.now()+20000;
    let consumed=false;
    do{
      const logs=runCommand('/usr/bin/docker',['--host','unix:///var/run/docker.sock','compose','--project-name',projectName,'-f','compose.yaml','logs','--no-color','--tail','500','notification-service'],{encoding:'utf8',timeout:10000,env:{...process.env,DOCKER_HOST:'unix:///var/run/docker.sock',DOCKER_CONTEXT:''}});
      assert.equal(logs.status,0,'Isolated notification log read failed');
      consumed=logs.stdout.includes('Duplicate RabbitMQ event ignored: '+x.event);
      if(!consumed)await new Promise(resolve=>setTimeout(resolve,200));
    }while(!consumed&&Date.now()<deadline);
    assert.ok(consumed,'Historical broker replay was not acknowledged');
    const target=exec('notification-service',async(p,x)=>p.notificationEvent.findUnique({where:{eventId:x.event}}));
    assert.equal(target,null,'Purged notification returned after broker replay');
  }
  return {seed,snapshot,guard,replayAfterPurge,bindContact:id=>{assert.match(id,/^[a-z0-9-]+$/i);x.contactId=id;},listing:x.listing,image:x.image};
}
