// Run each scene in a fresh WASM instance as the page does. The browser
// adapter and these tests import precisely the same controller and predicates.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

const [dir,key]=process.argv.slice(2);
if(!dir)throw Error('Supply a directory of native LIBERO test traces.');
const text=path=>JSON.parse(readFileSync(path,'utf8'));
const delta=(a,b)=>a.reduce((d,v,i)=>Math.max(d,Math.abs(v-b[i])),0);
if(!key||key==='--variants'||key==='--suites'){
  const variants=!!key;
  const works={lpro:'libero-pro',boss:'boss',lgap:'langgap',lcf:'libero-cf',l10r:'libero-10-r',locc:'libero-occ',lx:'libero-x',soma:'libero-roboharness',lood:'libero-ood',lplus:'libero-plus',pro2:'libero-pro2-0',perm:'libero-perm',vpro:'libero-vpro'};
  const subset=key==='--suites'?process.argv.slice(4):key?['lpro','boss','lgap']:[undefined];
  const tasks=text(new URL('../playground/mujoco/packs/index.json',import.meta.url)).tasks.filter(t=>t.family==='lib'&&subset.includes(t.variant));
  assert.ok(subset.length && subset.every(s=>tasks.some(t=>t.variant===s)));
  if(key!=='--suites')assert.equal(tasks.length,variants?436:130);
  const rows=tasks.map(t=>{
    const folder=variants?join(dir,works[t.variant],'traces'):dir;
    return JSON.parse(execFileSync(process.execPath,[fileURLToPath(import.meta.url),folder,t.id],{encoding:'utf8'}));
  });
  console.log(JSON.stringify({tested:rows.length,steps:rows.reduce((n,r)=>n+r.steps,0),checks:rows.reduce((n,r)=>n+r.checks,0),
    maxTcp:Math.max(...rows.map(r=>r.tcp)),maxJoint:Math.max(...rows.map(r=>r.arm)),maxActuator:Math.max(...rows.map(r=>r.u)),
    maxArena:Math.max(...rows.map(r=>r.arena)),rows},null,2));
}else{
  const {mj,pack,manifest}=await import('./roboui_qa/wasm.mjs');
  const {installModel}=await import('../playground/mujoco/physics.mjs');
  const meta=manifest.tasks.find(x=>x.id===key);
  const files=new Map(pack('lib'));
  for(const part of meta.assets)for(const [k,v] of pack(part))files.set(k,v);
  const s=installModel(mj,files,pack(key));
  for(const name of ['id','suite','native','sourceVersion','seed','resetIndex'])assert.equal(s.cfg[name],meta[name],key+' '+name);
  const out={id:key,tcp:0,q:0,arm:0,u:0,steps:0,checks:0};
  function check(r,where){
    const v=s.evaluate();
    assert.deepEqual(v.terms.map(x=>x.met),r.rules,key+' predicate mismatch at '+where);
    assert.equal(v.success,r.hit,key+' goal mismatch at '+where);
  }
  for(const r of text(join(dir,key+'.json'))){
    if(r.action){s.step(r.action);out.steps++}
    check(r,'step '+out.steps);
    out.tcp=Math.max(out.tcp,delta(r.xyz,s.tcp()));
    out.arm=Math.max(out.arm,delta(r.q.slice(0,9),s.d.qpos));
    out.u=Math.max(out.u,delta(r.u,s.d.ctrl));
    out.q=Math.max(out.q,delta(r.q,s.d.qpos));
  }
  out.arena=Number(s.d.maxuse_arena);
  assert.ok(out.tcp<1e-5&&out.arm<1e-4&&out.u<1e-3&&out.q<1e-4,key+' trajectory drift');
  // Isolated tests of goal evaluation, never played as successful trajectories.
  const checks=text(join(dir,key+'.checks.json'));
  if(meta.variant==='vpro'){
    const d1=meta.condition.startsWith('D1.');
    assert.equal(meta.stabilization,d1?18:0);
    assert.equal(s.cfg.stabilization,meta.stabilization);
    assert.equal(s.cfg.grip0,d1?1:0);
    assert.equal(!!s.cfg.cachedOSC,!d1);
  }
  assert.ok(checks.some(t=>t.hit)&&checks.some(t=>!t.hit),key+' needs both cases');
  for(const [i,r] of checks.entries()){
    s.reset();
    s.d.qpos.set(r.q);
    mj.mj_forward(s.m,s.d);
    check(r,'fixture '+i);
    out.checks++;
  }
  s.reset();
  assert.ok(!s.evaluate().success&&!s.firstHit);
  if(s.cfg.cachedOSC || ['vpro','lcf','locc','lx','soma','lplus','pro2','perm'].includes(meta.variant)){
    assert.ok(['vpro','lgap','lcf','locc','lx','soma','lplus','pro2','perm'].includes(meta.variant));
    const extra=text(join(meta.variant==='lgap'?join(dir,'..','initial'):dir,key+'.diag.json'));
    assert.equal(extra.length,3);
    for(const r of extra){
      s.step(r.action);
      check(r,'nonzero initial motion');
      assert.ok(delta(r.q,s.d.qpos)<1e-4&&delta(r.xyz,s.tcp())<1e-5&&delta(r.u,s.d.ctrl)<1e-3,key+' cached reset drift');
    }
    out.firstControlChecks=extra.length;
  }
  s.dispose();
  console.log(JSON.stringify(out));
}
