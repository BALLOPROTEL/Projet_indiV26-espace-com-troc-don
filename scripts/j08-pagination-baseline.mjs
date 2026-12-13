import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.match(process.env.GITHUB_SHA ?? '', /^[0-9a-f]{40}$/);
assert.equal(process.env.J08_RUN_PAGINATION_BASELINE, 'true');
assert.equal(process.env.COMPOSE_PROJECT_NAME, 'projet-indiv26-m6-ci');
assert.equal(process.env.GATEWAY_HOST_PORT, '13000');
const output = 'reports/j08-pagination';
mkdirSync(output, { recursive: true });
const report = { revision: process.env.GITHUB_SHA, environment: 'disposable GitHub-hosted Compose', sizes: [], limitations: [
  'Synthetic listings: no media objects; half contain five trade wishes.',
  'Prisma wall time includes driver and relation materialization, not pure SQL server execution time.',
  'Docker stats are point-in-time memory snapshots, not peak memory.',
  'No Kubernetes HPA, browser filtering or production SLA claim.',
] };
const save = () => writeFileSync(output + '/baseline.json', JSON.stringify(report, null, 2) + '\n');

function docker(args, input) {
  const x = spawnSync('docker', args, { input, encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(x.status, 0, 'Docker command failed: ' + args[0]);
  return x.stdout.trim();
}
function percentile(values, p) {
  assert.ok(values.length);
  const a = [...values].sort((a,b) => a-b);
  return a[Math.max(0, Math.ceil(a.length * p / 100) - 1)];
}
function summarize(values) {
  return { samples: values.length, p50_ms: percentile(values, 50), p95_ms: percentile(values, 95), max_ms: Math.max(...values) };
}

// Executed only in the verified catalog-service container in the fresh CI stack.
async function seedAndMeasure(n) {
  const assert = require('node:assert/strict');
  const { performance } = require('node:perf_hooks');
  const { PrismaClient } = require('./generated/prisma');
  const url = new URL(process.env.CATALOG_DATABASE_URL);
  assert.equal(url.hostname, 'postgres');
  assert.equal(url.pathname, '/projet_indiv26');
  assert.equal(url.searchParams.get('schema'), 'catalog');
  const p = new PrismaClient();
  try {
    const prev = { 100: 0, 1000: 100, 10000: 1000 }[n];
    assert.notEqual(prev, undefined);
    const approved = await p.listing.count({ where: { status: 'APPROVED' } });
    assert.equal(approved, prev, 'Unexpected approved fixtures; refuse to modify');
    assert.equal(await p.listing.count(), prev ? prev + 1 : 0, 'Unexpected existing data; refuse to modify');
    assert.equal(await p.listing.count({ where: { ownerId: 'j08-synthetic-owner' } }), prev ? prev + 1 : 0);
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
    const include={images:{orderBy:{position:'asc'}},tradeWishes:{orderBy:{position:'asc'}}};
    const measures=[];
    for(const filtered of [false,true]) {
      const times=[];
      const where={status:'APPROVED',...(filtered?{category:{equals:'J08 Target',mode:'insensitive'}}:{})};
      const query=()=>p.listing.findMany({where,include,orderBy:{createdAt:'desc'}});
      await query(); // warm-up excluded, recorded separately from measurement
      for(let i=0;i<5;i++){
        const start=performance.now(), rows=await query();
        times.push(performance.now()-start);
        assert.equal(rows.length,filtered?n/10:n);
      }
      measures.push({filtered,wall_ms:times});
    }
    console.log(JSON.stringify({n,measures}));
  } finally { await p.$disconnect(); }
}

function snapshots() {
  const ids=docker(['compose','-f','compose.yaml','ps','-q','gateway','catalog-service','postgres']).split(/\s+/);
  assert.equal(ids.length,3);
  assert.ok(ids.every(id=>/^[a-f0-9]{12,64}$/.test(id)));
  return docker(['stats','--no-stream','--format','{{.Name}} {{.MemUsage}}',...ids]).split('\n');
}
async function request(path, expected) {
  const begin=performance.now();
  const response=await fetch('http://127.0.0.1:13000'+path,{signal:AbortSignal.timeout(30000),redirect:'error',headers:{connection:'close'}});
  const body=await response.text();
  const elapsed=performance.now()-begin;
  assert.equal(response.status,200,'Unexpected public listing HTTP status');
  const parseStart=performance.now(), rows=JSON.parse(body), parseMs=performance.now()-parseStart;
  assert.ok(Array.isArray(rows));
  assert.equal(rows.length,expected);
  assert.equal(new Set(rows.map(x=>x.id)).size,expected);
  assert.ok(rows.every(x=>typeof x.id==='string' && /^j08-listing-\d{5}$/.test(x.id)),'Non-fixture or pending data leaked');
  assert.ok(rows.every((x,i)=>i===0||rows[i-1].id>x.id),'Descending stable fixture order changed');
  return {elapsed,parse_ms:parseMs,bytes:Buffer.byteLength(body)};
}
try {
  save();
  for(const n of [100,1000,10000]){
    const row={n,status:'running',measurements:[]};report.sizes.push(row);save();
    const result=JSON.parse(docker(['compose','-f','compose.yaml','exec','-T','catalog-service','node','-'], '('+seedAndMeasure.toString()+')('+n+').catch(()=>{console.error("Synthetic catalog operation failed");process.exit(1);});'));
    assert.equal(result.n,n);
    row.prisma=result.measures.map(x=>({filtered:x.filtered,...summarize(x.wall_ms)}));
    row.memory_before=snapshots();
    for(const filtered of [false,true]){
      const path='/api/listings'+(filtered?'?category=J08%20Target':'');
      const count=filtered?n/10:n;
      const warmup=await request(path,count);
      const samples=[];
      for(let i=0;i<10;i++)samples.push(await request(path,count));
      row.measurements.push({filtered,path,expected_count:count,warmup,latency:summarize(samples.map(x=>x.elapsed)),json_parse:summarize(samples.map(x=>x.parse_ms)),response_bytes:samples.map(x=>x.bytes)});
      save();
    }
    row.memory_after=snapshots();row.status='PASS';save();
    console.log('J08 pagination cardinality '+n+' measurements: PASS');
  }
  console.log('J08 pagination synthetic baseline: PASS');
} catch (error) {
  report.failure={name:error?.name??'Error',message:String(error?.message??'Unknown error').slice(0,200)};
  save();throw error;
}
