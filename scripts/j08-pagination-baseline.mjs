import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const stages = ['database-target', 'existing-data', 'seed', 'prisma-query', 'startup'];
const sizes = [100, 1000, 10000];

export function assertEnvironment(env) {
  assert.equal(env.GITHUB_ACTIONS, 'true');
  assert.equal(env.RUNNER_ENVIRONMENT, 'github-hosted');
  assert.match(env.GITHUB_SHA ?? '', /^[0-9a-f]{40}$/);
  assert.equal(env.J08_RUN_PAGINATION_BASELINE, 'true');
  assert.equal(env.COMPOSE_PROJECT_NAME, 'projet-indiv26-m6-ci');
  assert.equal(env.GATEWAY_HOST_PORT, '13000');
}

export function dockerDiagnostic(result) {
  const details = {
    status: Number.isInteger(result.status) ? result.status : null,
    signal: ['SIGTERM','SIGKILL','SIGINT'].includes(result.signal) ? result.signal : null,
    code: ['ETIMEDOUT','ENOENT','EACCES','ENOBUFS','EPIPE'].includes(result.error?.code) ? result.error.code : null,
  };
  // Only accept the fixed diagnostic envelope; never emit arbitrary stderr or DB URLs.
  for (const line of String(result.stderr ?? '').split('\n')) {
    if (!line.startsWith('J08_DIAGNOSTIC ')) continue;
    try {
      const d = JSON.parse(line.slice('J08_DIAGNOSTIC '.length));
      if (stages.includes(d.stage)) {
        details.containerStage = d.stage;
        details.prismaCode = typeof d.prismaCode === 'string' && /^P\d{4}$/.test(d.prismaCode) ? d.prismaCode : null;
      }
    } catch { /* malformed diagnostic is not trusted */ }
  }
  return details;
}

export function docker(args, input, spawn = spawnSync) {
  const result = spawn('/usr/bin/docker', args, {
    input, encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, PATH: '/usr/bin:/bin' },
  });
  if (result.status !== 0 || result.error) {
    const error = new Error('Isolated Docker subprocess failed');
    error.diagnostic = dockerDiagnostic(result);
    throw error;
  }
  return result.stdout.trim();
}

export function summarize(values) {
  assert.ok(values.length);
  const a = [...values].sort((x,y) => x-y);
  const at = p => a[Math.max(0, Math.ceil(a.length * p / 100) - 1)];
  return { samples: a.length, p50_ms: at(50), p95_ms: at(95), max_ms: a.at(-1) };
}

export function validateRows(rows, n, filtered) {
  assert.ok(Array.isArray(rows), 'Expected listing array');
  assert.equal(rows.length, filtered ? n/10 : n, 'Unexpected listing count');
  const step = filtered ? 10 : 1;
  for (let i=0; i<rows.length; i++) {
    const index = n-step-i*step;
    const expected = 'j08-listing-'+String(index).padStart(5,'0');
    assert.ok(rows[i]?.id === expected, 'Unexpected fixture ID or order at index '+i);
  }
}

// Executed only in the verified catalog-service container in the fresh CI stack.
export async function seedAndMeasure(n, { PrismaClient, databaseUrl, clock, markStage, log }) {
  markStage('database-target');
  const url = new URL(databaseUrl);
  assert.equal(url.hostname, 'postgres');
  assert.equal(url.pathname, '/projet_indiv26');
  assert.equal(url.searchParams.get('schema'), 'catalog');
  const p = new PrismaClient();
  try {
    markStage('existing-data');
    const prev = { 100: 0, 1000: 100, 10000: 1000 }[n];
    assert.notEqual(prev, undefined);
    const approved = await p.listing.count({ where: { status: 'APPROVED' } });
    assert.equal(approved, prev, 'Unexpected approved fixtures; refuse to modify');
    assert.equal(await p.listing.count(), prev ? prev + 1 : 0, 'Unexpected existing data; refuse to modify');
    assert.equal(await p.listing.count({ where: { ownerId: 'j08-synthetic-owner' } }), prev ? prev + 1 : 0);
    markStage('seed');
    if (!prev) await p.listing.create({ data: {
      id: 'j08-pending-control', ownerId: 'j08-synthetic-owner', title: 'J08 pending control',
      description: 'Synthetic pending control', operationType: 'DONATION', status: 'PENDING'
    }});
    for (let start=prev; start<n; start+=500) {
      const listings=[], wishes=[];
      for(let i=start; i<Math.min(n,start+500); i++) {
        const id='j08-listing-'+String(i).padStart(5,'0'), createdAt=new Date(1577836800000+i*1000);
        const trade=i%2===0;
        listings.push({id, ownerId:'j08-synthetic-owner', title:'J08 fixture '+i,
          description:'Synthetic performance fixture', operationType:trade?'TRADE':'DONATION',
          status:'APPROVED', availabilityStatus:'AVAILABLE', category:i%10===0?'J08 Target':'J08 Other',
          city:'J08 Test', condition:'GOOD', createdAt, updatedAt:createdAt});
        if(trade) for(let j=0;j<5;j++) wishes.push({listingId:id,label:'Synthetic wish '+j,position:j});
      }
      await p.$transaction([p.listing.createMany({data:listings}),p.listingTradeWish.createMany({data:wishes})]);
    }
    markStage('prisma-query');
    const include={images:{orderBy:{position:'asc'}},tradeWishes:{orderBy:{position:'asc'}}};
    const measures=[];
    for(const filtered of [false,true]) {
      const times=[];
      const where={status:'APPROVED',...(filtered?{category:{equals:'J08 Target',mode:'insensitive'}}:{})};
      const query=()=>p.listing.findMany({where,include,orderBy:{createdAt:'desc'}});
      validateRows(await query(), n, filtered); // warm-up excluded from timing
      for(let i=0;i<5;i++){
        const start=clock(), rows=await query();
        times.push(clock()-start);
        validateRows(rows,n,filtered);
      }
      measures.push({filtered,wall_ms:times});
    }
    log(JSON.stringify({n,measures}));
  } finally { await p.$disconnect(); }
}


export function seedSource(n) {
  assert.ok(sizes.includes(n));
  const declarations = [validateRows, seedAndMeasure].map(fn => fn.toString()).join('\n');
  return "const assert=require('node:assert/strict');\n"+declarations+"\n"+
    "let stage='startup';(async()=>{const {PrismaClient}=require('./generated/prisma');"+
    "await seedAndMeasure("+n+",{PrismaClient,databaseUrl:process.env.CATALOG_DATABASE_URL,clock:()=>performance.now(),markStage:s=>{stage=s},log:s=>console.log(s)});"+
    "})().catch(e=>{console.error('J08_DIAGNOSTIC '+JSON.stringify({stage,prismaCode:typeof e?.code==='string'&&/^P[0-9]{4}$/.test(e.code)?e.code:null}));process.exitCode=1;});";
}

export function snapshots(callDocker) {
  const ids=callDocker(['compose','-f','compose.yaml','ps','-q','gateway','catalog-service','postgres']).split(/\s+/);
  assert.equal(ids.length,3);
  assert.ok(ids.every(id=>/^[a-f0-9]{12,64}$/.test(id)));
  return callDocker(['stats','--no-stream','--format','{{.Name}} {{.MemUsage}}',...ids]).split('\n');
}

export async function request(n, filtered, fetcher = fetch, clock = () => performance.now()) {
  const path='/api/listings'+(filtered?'?category=J08%20Target':'');
  const begin=clock();
  const response=await fetcher('http://127.0.0.1:13000'+path,{signal:AbortSignal.timeout(30000),redirect:'error',headers:{connection:'close'}});
  const body=await response.text();
  const elapsed=clock()-begin;
  assert.equal(response.status,200,'Unexpected public listing HTTP status');
  const parseStart=clock(), rows=JSON.parse(body), parseMs=clock()-parseStart;
  validateRows(rows,n,filtered);
  return {elapsed,parse_ms:parseMs,bytes:Buffer.byteLength(body)};
}

export async function runBenchmark({ env=process.env, callDocker=docker, measure=request,
  saveReport=report=>{mkdirSync('reports/j08-pagination',{recursive:true});writeFileSync('reports/j08-pagination/baseline.json',JSON.stringify(report,null,2)+'\n');},
  log=console.log }={}) {
  assertEnvironment(env);
  const report={revision:env.GITHUB_SHA,environment:'disposable GitHub-hosted Compose',sizes:[],limitations:[
    'Synthetic listings: no media objects; half contain five trade wishes.',
    'Prisma wall time includes driver and relation materialization, not pure SQL server execution time.',
    'Docker stats are point-in-time memory snapshots, not peak memory.',
    'No Kubernetes HPA, browser filtering or production SLA claim.',
  ]};
  let phase='initial';
  try {
    saveReport(report);
    for(const n of sizes){
      const row={n,status:'running',measurements:[]};report.sizes.push(row);saveReport(report);
      phase='seed-and-prisma';
      const result=JSON.parse(callDocker(['compose','-f','compose.yaml','exec','-T','catalog-service','node','-'],seedSource(n)));
      assert.equal(result.n,n);
      assert.equal(result.measures.length,2);
      assert.deepEqual(result.measures.map(x=>x.filtered),[false,true]);
      row.prisma=result.measures.map(x=>({filtered:x.filtered,...summarize(x.wall_ms)}));
      phase='memory-before';
      row.memory_before=snapshots(callDocker);
      for(const filtered of [false,true]){
        phase=filtered?'http-filtered':'http-complete';
        const path='/api/listings'+(filtered?'?category=J08%20Target':'');
        const count=filtered?n/10:n;
        const warmup=await measure(n,filtered);
        const samples=[];
        for(let i=0;i<10;i++)samples.push(await measure(n,filtered));
        row.measurements.push({filtered,path,expected_count:count,warmup,latency:summarize(samples.map(x=>x.elapsed)),json_parse:summarize(samples.map(x=>x.parse_ms)),response_bytes:samples.map(x=>x.bytes)});
        saveReport(report);
      }
      phase='memory-after';
      row.memory_after=snapshots(callDocker);row.status='PASS';saveReport(report);
      log('J08 pagination cardinality '+n+' measurements: PASS');
    }
    log('J08 pagination synthetic baseline: PASS');
    return report;
  } catch (error) {
    report.failure={phase,...(error?.diagnostic?{docker:error.diagnostic}:{})};
    saveReport(report);
    // Do not dump an exception containing a raw response or connection string.
    throw new Error('J08 benchmark failed at '+phase);
  }
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  await runBenchmark();
}
