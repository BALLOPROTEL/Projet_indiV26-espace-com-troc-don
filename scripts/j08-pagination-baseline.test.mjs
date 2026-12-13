import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertEnvironment, docker, dockerDiagnostic, summarize, validateRows, seedAndMeasure, seedSource, snapshots, request, runBenchmark } from './j08-pagination-baseline.mjs';

const env={GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',GITHUB_SHA:'a'.repeat(40),J08_RUN_PAGINATION_BASELINE:'true',COMPOSE_PROJECT_NAME:'projet-indiv26-m6-ci',GATEWAY_HOST_PORT:'13000'};
const rows=(n,filtered)=>Array.from({length:filtered?n/10:n},(_,i)=>({id:'j08-listing-'+String(n-(filtered?10:1)*(i+1)).padStart(5,'0')}));
const clock=()=>{let t=0;return ()=>++t;};

test('hosted runner and exact project required',()=>{
  assert.doesNotThrow(()=>assertEnvironment(env));
  for(const key of Object.keys(env))assert.throws(()=>assertEnvironment({...env,[key]:'bad'}));
});

test('Docker executable, environment and expurgated failure cause',()=>{
  assert.equal(docker(['stats'],undefined,(exe,args,opts)=>{
    assert.equal(exe,'/usr/bin/docker');
    assert.deepEqual(args,['stats']);assert.equal(opts.env.PATH,'/usr/bin:/bin');assert.equal(opts.timeout,180000);
    return {status:0,stdout:'ok\n'};
  }),'ok');
  assert.throws(()=>docker(['compose'],'source',()=>({status:1,stderr:'password=secret\nJ08_DIAGNOSTIC {"stage":"existing-data","prismaCode":"P2002"}'})),e=>{
    assert.deepEqual(e.diagnostic,{status:1,signal:null,code:null,containerStage:'existing-data',prismaCode:'P2002'});
    assert.ok(!JSON.stringify(e).includes('secret'));return true;
  });
  assert.deepEqual(dockerDiagnostic({status:null,signal:'SIGTERM',error:{code:'ETIMEDOUT'},stderr:'J08_DIAGNOSTIC bad json\nJ08_DIAGNOSTIC {"stage":"unknown"}\nJ08_DIAGNOSTIC {"stage":"seed","prismaCode":"secret"}'}),{status:null,signal:'SIGTERM',code:'ETIMEDOUT',containerStage:'seed',prismaCode:null});
});

test('exact ordered expected IDs for complete and filtered corpus',()=>{
  validateRows(rows(100,false),100,false);validateRows(rows(100,true),100,true);
  assert.throws(()=>validateRows(rows(100,false).slice(0,10),100,true),/Unexpected fixture ID/);
  assert.throws(()=>validateRows(rows(100,true).reverse(),100,true),/Unexpected fixture ID/);
  assert.throws(()=>validateRows([{id:'j08-pending-control'},...rows(100,true).slice(1)],100,true));
  assert.throws(()=>validateRows({},100,true));assert.throws(()=>validateRows([],100,true));
  assert.deepEqual(summarize([5,1,3,2,4]),{samples:5,p50_ms:3,p95_ms:5,max_ms:5});
  assert.throws(()=>summarize([]));
});

test('fixed loopback GET and body contract',async()=>{
  const body=JSON.stringify(rows(100,true));
  const x=await request(100,true,async(url,options)=>{
    assert.equal(url,'http://127.0.0.1:13000/api/listings?category=J08%20Target');
    assert.equal(options.redirect,'error');assert.equal(options.headers.connection,'close');
    return {status:200,text:async()=>body};
  },clock());
  assert.deepEqual(x,{elapsed:1,parse_ms:1,bytes:Buffer.byteLength(body)});
  await assert.rejects(request(100,false,async()=>({status:403,text:async()=>''}),clock()),/HTTP status/);
  await assert.rejects(request(100,true,async()=>({status:200,text:async()=>JSON.stringify(rows(100,false).slice(0,10))}),clock()));
});

test('fresh synthetic corpus seed, Prisma filters and exact row IDs',async()=>{
  const state=[];let wishes=0,disconnected=0;
  class PrismaClient {
    listing={
      count:async({where}={})=>state.filter(x=>!where||Object.entries(where).every(([k,v])=>x[k]===v)).length,
      create:async({data})=>state.push(data),
      createMany:async({data})=>state.push(...data),
      findMany:async({where,include,orderBy})=>{
        assert.deepEqual(orderBy,{createdAt:'desc'});assert.ok(include.images&&include.tradeWishes);
        return state.filter(x=>x.status===where.status&&(!where.category||x.category===where.category.equals)).sort((a,b)=>b.createdAt-a.createdAt);
      }
    };
    listingTradeWish={createMany:async({data})=>{wishes+=data.length;}};
    $transaction=async a=>Promise.all(a);
    $disconnect=async()=>{disconnected++};
  }
  const stages=[],logs=[];
  const deps={PrismaClient,databaseUrl:'postgresql://app@postgres:5432/projet_indiv26?schema=catalog',clock:clock(),markStage:s=>stages.push(s),log:s=>logs.push(JSON.parse(s))};
  await seedAndMeasure(100,deps);await seedAndMeasure(1000,deps);
  assert.equal(state.length,1001);assert.equal(wishes,2500);assert.equal(disconnected,2);
  assert.deepEqual(logs.map(x=>x.n),[100,1000]);assert.deepEqual(stages.slice(0,4),['database-target','existing-data','seed','prisma-query']);
  await assert.rejects(seedAndMeasure(100,deps),/Unexpected approved fixtures/);
  assert.equal(state.length,1001);assert.equal(disconnected,3);
  await assert.rejects(seedAndMeasure(100,{...deps,databaseUrl:'postgresql://app@wrong/projet_indiv26?schema=catalog'}));
  const source=seedSource(100);
  assert.equal(spawnSync(process.execPath,['--check','-'],{input:source,encoding:'utf8'}).status,0);
  assert.throws(()=>seedSource(999));
});

test('memory snapshot requires exact three container IDs',()=>{
  const ids=['a','b','c'].map(x=>x.repeat(12));
  assert.deepEqual(snapshots(args=>args[0]==='compose'?ids.join('\n'):'gateway 10MiB\ncatalog 20MiB'),['gateway 10MiB','catalog 20MiB']);
  assert.throws(()=>snapshots(()=>''));assert.throws(()=>snapshots(()=> 'bad bad bad'));
});

test('whole experiment collects exact sizes and preserves failure phase without raw errors',async()=>{
  let idx=0;const saved=[];const logs=[];
  const callDocker=(args,source)=>{
    if(args.includes('exec')){const n=[100,1000,10000][idx++];assert.ok(source.includes('seedAndMeasure('+n+','));return JSON.stringify({n,measures:[false,true].map(filtered=>({filtered,wall_ms:[1,2,3,4,5]}))});}
    return args[0]==='compose'?['a','b','c'].map(x=>x.repeat(12)).join('\n'):'stats';
  };
  const report=await runBenchmark({env,callDocker,measure:async(n,filtered)=>({elapsed:3,parse_ms:1,bytes:filtered?n:n*10}),saveReport:r=>saved.push(structuredClone(r)),log:m=>logs.push(m)});
  assert.deepEqual(report.sizes.map(x=>[x.n,x.status]),[[100,'PASS'],[1000,'PASS'],[10000,'PASS']]);
  assert.equal(report.sizes[2].measurements[1].latency.samples,10);
  assert.equal(logs.length,4);assert.deepEqual(saved.at(-1),report);
  const err=new Error('sensitive raw data');err.diagnostic={status:1,containerStage:'seed',prismaCode:'P2002'};
  await assert.rejects(runBenchmark({env,callDocker:()=>{throw err},saveReport:r=>saved.push(structuredClone(r)),log:()=>{}}),/seed-and-prisma/);
  assert.deepEqual(saved.at(-1).failure,{phase:'seed-and-prisma',docker:err.diagnostic});
  assert.ok(!JSON.stringify(saved.at(-1)).includes('sensitive raw data'));
  await assert.rejects(runBenchmark({env:{},callDocker:()=>assert.fail('must not run'),saveReport:()=>assert.fail('must not write')}));
});

test('smoke guard stops before trap on either inspection failure or pre-existing resource',()=>{
  const dir=mkdtempSync(join(tmpdir(),'j08-guard-'));
  try{
    const script=readFileSync(new URL('./m6-compose-smoke.sh',import.meta.url),'utf8').split('export POSTGRES_HOST_PORT=')[0]+'\necho GUARD_PASSED\n';
    for(const [fixture,expected] of [
      ['if [ "$1" = ps ]; then return 1; fi; return 0','could not inspect containers'],
      ['if [ "$1" = volume ]; then return 1; fi; return 0','could not inspect volumes'],
      ['if [ "$1" = ps ]; then echo existing; fi; return 0','refuses an existing Compose project or volume'],
      ['if [ "$1" = volume ]; then echo existing; fi; return 0','refuses an existing Compose project or volume'],
    ]){
      const path=join(dir,'guard.sh');writeFileSync(path,'docker(){ '+fixture+'; }\n'+script);
      const run=spawnSync('/bin/bash',[path],{env:{...process.env,...env},encoding:'utf8'});
      assert.equal(run.status,1);assert.ok(run.stderr.includes(expected));assert.ok(!run.stdout.includes('GUARD_PASSED'));
    }
    const path=join(dir,'guard.sh');writeFileSync(path,'docker(){ return 0; }\n'+script);
    const run=spawnSync('/bin/bash',[path],{env:{...process.env,...env},encoding:'utf8'});
    assert.equal(run.status,0);assert.ok(run.stdout.includes('GUARD_PASSED'));
  }finally{rmSync(dir,{recursive:true,force:true});}
});
