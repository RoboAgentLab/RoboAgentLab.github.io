/** Compare the actual WASM bindings to locally generated upstream reference traces.
 * Run: node scripts/check_roboui_dynamics.mjs /path/to/python-traces [/path/to/desk-traces]
 * No state overrides are part of the browser controller. In this offline test
 * a second MjData object is used to compare the predicates at identical states.
 */
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {installModel,distance} from '../playground/mujoco/physics.mjs';
import {mj,pack,manifest} from './roboui_qa/wasm.mjs';

let total=0, passes=0, exact=0, aligned=0, predicateCases=0;
for(const {id,family} of manifest.tasks){
  if(family==='og')continue; // separate feedback and termination checks in check_roboui_ogbench.mjs
  const desk=family==='desk',folder=desk?process.argv[3]:process.argv[2];
  if(!folder||folder==='-')continue;
  const initWorld=()=>installModel(mj,pack(family),pack(id));
  const sim=initWorld(), oracle=initWorld();
  const actions=JSON.parse(readFileSync(folder+'/'+id+'.json'));
  const orig=sim.tcp();
  assert(sim.object().every(Number.isFinite),id+' missing focus');
  if(desk){
    const cases=JSON.parse(readFileSync(join(folder,id+'.states.json')));
    assert.deepEqual(cases.map(ref=>ref.ok),[false,true]);
    for(const ref of cases){
      oracle.d.qpos.set(ref.q);oracle.d.qvel.set(ref.v);
      mj.mj_forward(oracle.m,oracle.d);
      assert.equal(oracle.evaluate().success,ref.ok,id+' predicate check');
      predicateCases++;
    }
    oracle.reset();
  }
  assert(!sim.evaluate().success, id+' succeeds at reset');
  let peak=0, accepted=-1, source=-1, delta=0;
  for(const [i,ref] of actions.entries()){
    sim.step(ref.action);
    const v=sim.evaluate();
    const drift=distance(sim.tcp(),ref.xyz);
    assert(Number.isFinite(drift) && drift<.01, id+' exceeds 10 mm of drift at step '+i);
    peak=Math.max(peak,drift);
    delta+=Number(v.success!==ref.ok);
    if(accepted<0&&v.success)accepted=i;
    if(source<0&&ref.ok)source=i;
    if(oracle){
      oracle.d.qpos.set(ref.q);oracle.d.qvel.set(ref.v);
      mj.mj_forward(oracle.m,oracle.d);
      assert.equal(oracle.evaluate().success,ref.ok,id+' same-state mismatch at '+i);
      aligned++;
    }
  }
  if(!desk||id.startsWith('desk-push-'))assert(source>=0 && accepted>=0,id+' no successful outcome');
  if(desk){
    assert.equal(accepted,source,id+' unexpected first-hit time');
    assert.equal(sim.firstHit?.step??0,source+1);
  }
  assert.equal(sim.evaluate().success,actions.at(-1).ok,id+' wrong final verdict');
  assert(peak>=0 && actions.length>0);
  if(!delta)exact++;
  total+=actions.length;passes+=Number(accepted>=0);
  console.log([id,actions.length,source+1,accepted+1,delta,(1000*peak).toPrecision(5)].join('\t'));
  sim.reset();
  assert(distance(sim.tcp(),orig)<1e-9&&!sim.evaluate().success&&!sim.firstHit,id+' reset failed');
  sim.dispose();oracle?.dispose();
}
console.log({engine:mj.mj_versionString(),total,passes,exact,aligned,predicateCases});
