#!/usr/bin/env node
// Compare controllers on the same waypoint schedule and check the scoring
// predicate independently on states from the Python reference environment.
// No joint state from the reference trace is written to the moving robot.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {installModel, distance} from '../playground/mujoco/physics.mjs';
import {mj, pack, manifest} from './roboui_qa/wasm.mjs';

const folder=process.argv[2];
assert(folder,'node scripts/check_roboui_ogbench.mjs <OGBench trace directory>');
let fixtures=0, steps=0, passed=0, worst=0;
for(const {id,family,maxSteps} of manifest.tasks.filter(t=>t.family==='og')){
  const init=()=>installModel(mj,pack(family),pack(id));
  const sim=init(),oracle=init(),refs=JSON.parse(readFileSync(join(folder,id+'.json')));
  const check=ref=>{
    oracle.d.qpos.set(ref.q);oracle.d.qvel.set(ref.v);
    oracle.buttons.splice(0,oracle.buttons.length,...ref.buttons);
    mj.mj_forward(oracle.m,oracle.d);
    assert.equal(oracle.evaluate().success,ref.ok,id+' disagrees at the reference state');
  };
  const cases=JSON.parse(readFileSync(join(folder,id+'.states.json')));
  assert.deepEqual([...new Set(cases.map(r=>r.ok))],[false,true]);
  for(const r of cases){check(r);fixtures++}
  assert(refs.length<=maxSteps && refs.at(-1).accepted,id+' did not pass the reference');
  assert(!sim.evaluate().success && !sim.firstHit,id+' already successful');
  const start=sim.tcp();
  let peak=0;
  for(const [i,ref] of refs.entries()){
    check(ref);
    sim.step(sim.action(ref.goal,ref.theta,1-ref.grip));
    peak=Math.max(peak,distance(sim.tcp(),ref.xyz));
    assert.deepEqual(sim.buttons,ref.buttons,id+' button state at '+i);
    assert.equal(!!sim.firstHit,ref.accepted,id+' pre-step acceptance at '+i);
    steps++;
  }
  assert(peak<.01,id+' control drift > 10 mm');
  assert.equal(sim.firstHit.step,refs.length);
  assert.throws(()=>sim.step([0,0,0,0,0]),/ended/);
  sim.reset();
  assert(!sim.firstHit && !sim.evaluate().success && distance(start,sim.tcp())<1e-7);
  assert.deepEqual(sim.buttons,sim.cfg.initialButtons);
  worst=Math.max(worst,peak);
  passed++;
  sim.dispose();oracle.dispose();
}
assert.equal(passed,50);
console.log({passed,steps,fixtures,maxPinchDriftMm:worst*1000});
