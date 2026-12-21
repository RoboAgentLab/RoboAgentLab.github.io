// Offline simulator checks. Native traces come from export_roboui_geomotion.py.
// These checks contain no GUI inputs or agent evaluation data.
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {load,manifest,pack} from './roboui_qa/wasm.mjs';
import {installModel} from '../playground/mujoco/physics.mjs';
import {geoEvaluator} from '../playground/mujoco/geomotion.mjs';

const root=process.argv[2];
assert(root,'Pass the offline fixtures directory.');
const mj=await load('3.7.0');
assert.equal(mj.mj_versionString(),'3.7.0');
const inputs=manifest.tasks.filter(t=>t.family==='geomotion');
assert.equal(inputs.length,36);
const referenceIDs=new Set([0,4,8,26,28,34]);
const totals={scenes:0,steps:0,referenceSteps:0,successes:0,limits:0,unitCases:0,unitStates:0};
function error(a,b){
  assert.equal(a.length,b.length);
  const result=Math.max(...Array.from(a,(v,i)=>Math.abs(v-b[i])));
  assert(Number.isFinite(result));
  return result;
}

// These are isolated unit cases, not trajectories or agent scores.
function compareRules(cfg){
  const judge=geoEvaluator(cfg);
  const groups=JSON.parse(readFileSync(join(root,'pred',cfg.id+'.json')));
  assert(groups.length>=6);
  for(const group of groups){
    judge.reset();
    for(const {t,bodies,q,v,contacts,ok,terms} of group.states){
      const label=cfg.id+' '+group.label+' '+t;
      const result=judge.update(t,bodies,q,v,contacts);
      assert.equal(result.success,ok,label);
      assert.deepEqual(result.terms.map(r=>r.met),terms,label);
      assert.equal(judge.update(t,bodies,q,v,contacts),result,label);
      totals.unitStates++;
    }
    totals.unitCases++;
  }
}

function compareTrace(sim,meta){
  const d=sim.d;
  const trace=JSON.parse(readFileSync(join(root,'traces',meta.id+'.json')));
  assert.equal(trace.length,25);
  for(const p of trace){
    const r=p.action?sim.step(p.action):sim.evaluate();
    assert.deepEqual(r.terms.map(x=>x.met),p.rules);
    assert.equal(r.success,p.hit);
    assert(error(d.qpos,p.q)<1e-6,meta.id+' qpos');
    assert(error(sim.tcp(),p.xyz)<1e-6,meta.id+' TCP');
    assert(error(d.ctrl,p.u)<1e-5,meta.id+' control');
    const again=sim.evaluate();
    assert.deepEqual(again,r,'An observation changed the task state');
    if(p.action)totals.steps++;
  }
  sim.reset();
  assert(error(d.qpos,trace[0].q)<1e-9);
  assert(!sim.evaluate().success&&!sim.firstHit&&!sim.horizon);
}

function compareReference(sim,i){
  const file=join(root,'ref',String(i).padStart(2,'0')+'.json.gz');
  const {id,frames,actions}=JSON.parse(gunzipSync(readFileSync(file)));
  assert.equal(id,i);
  assert.equal(frames.length,actions.length+1);
  const nativeWin=frames.findIndex(p=>p.ok);
  assert(nativeWin>0&&nativeWin<=sim.cfg.maxSteps);
  const judge=geoEvaluator(sim.cfg);
  let peakTCP=0,peakJoint=0;
  for(let j=0;j<=nativeWin;j++){
    const p=frames[j];
    const poses=Object.fromEntries(Object.entries(p.bodies).map(([k,x])=>[k,{p:x.slice(0,3),m:x.slice(3)}]));
    // Compare the predicate state machine on common saved observations.
    const r=judge.update(p.t,poses,p.q,p.v,p.contacts);
    assert.deepEqual(r.terms.map(x=>x.met),p.terms,sim.cfg.id+' terms '+j);
    assert.equal(r.success,p.ok,sim.cfg.id+' saved status '+j);
    // Then replay controls without correcting accumulating contact differences.
    const z=j?sim.step(actions[j-1]):sim.evaluate();
    assert.equal(z.success,p.ok,sim.cfg.id+' action replay at '+j);
    peakTCP=Math.max(peakTCP,error(sim.tcp(),p.xyz));
    peakJoint=Math.max(peakJoint,error(sim.d.qpos.slice(0,9),p.q.slice(0,9)));
  }
  assert(peakTCP<.002&&peakJoint<.04,sim.cfg.id+' replay left tolerance');
  assert(sim.firstHit&&!sim.horizon);
  assert.throws(()=>sim.step(actions[0]),/complete/);
  console.log(sim.cfg.id,{nativeWin,peakTCP,peakJoint});
  totals.successes++;
  totals.referenceSteps+=nativeWin;
  sim.reset();
  assert(!sim.evaluate().success&&!sim.firstHit&&!sim.horizon);
}

function compareLimit(sim){
  const idle=[0,0,0,0,0,0,-1];
  for(let j=0;j<4000;j++){
    assert(!sim.horizon);
    assert(!sim.step(idle).success);
  }
  assert(sim.horizon&&!sim.firstHit);
  const t=sim.d.time;
  assert.throws(()=>sim.step(idle),/ended/);
  assert.equal(t,sim.d.time);
  sim.reset();
  assert(!sim.horizon&&!sim.evaluate().success);
  totals.limits++;
}

for(const [i,meta] of inputs.entries()){
  assert.equal(meta.id,'geo-'+String(i).padStart(2,'0'));
  const files=new Map(pack(meta.family));
  for(const key of meta.assets)for(const [name,bytes] of pack(key))files.set(name,bytes);
  const sim=installModel(mj,files,pack(meta.id));
  try{
    assert.equal(sim.cfg.maxSteps,4000);
    assert.equal(sim.cfg.id,meta.id);
    assert.equal(sim.cfg.native,meta.native);
    compareRules(sim.cfg);
    compareTrace(sim,meta);
    if(referenceIDs.has(i))compareReference(sim,i);
    if(process.argv.includes('--limits')||i===12)compareLimit(sim);
    totals.scenes++;
  }finally{sim.dispose()}
}
assert.equal(totals.successes,6);
console.log(totals);
