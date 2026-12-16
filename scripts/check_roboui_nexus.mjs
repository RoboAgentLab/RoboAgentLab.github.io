// Compare the unmodified Python trajectory samples, then re-execute full
// native actions from the browser fixture. No direct writes to object state.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {load,manifest,pack} from './roboui_qa/wasm.mjs';
import {installModel} from '../playground/mujoco/physics.mjs';

const [root,file]=process.argv.slice(2);
if(!root||!file)throw Error('Supply Python trace directory and browser trials JSON.');
const mj=await load('3.17.0');
assert.equal(mj.mj_versionString(),'3.17.0');
const tasks=manifest.tasks.filter(t=>t.family==='nexus');
const trials=JSON.parse(readFileSync(file));
assert.equal(tasks.length,6);
assert.equal(tasks.length,trials.length);
const metrics={tested:0,motionSteps:0,successSteps:0,q:0,v:0,ctrl:0,xyz:0};
function compare(key,got,want,tolerance){
  assert.equal(got.length,want.length);
  const err=Math.max(...want.map((v,i)=>Math.abs(v-got[i])));
  assert(err<tolerance,key+' error '+err);
  metrics[key]=Math.max(err,metrics[key]);
}
for(const task of tasks){
  const frames=JSON.parse(readFileSync(join(root,task.id+'.json')));
  const attempt=trials.find(run=>run.native===task.native);
  const s=installModel(mj,pack('nexus'),pack(task.id));
  try{
    assert.equal(frames.length,41);
    assert(!s.evaluate().success);
    for(const f of frames){
      if(f.action){
        const v=s.step(f.action);
        assert(!v.success&&!s.firstHit);
        metrics.motionSteps++;
      }
      assert(Math.abs(s.d.time-f.time)<1e-8);
      compare('q',s.d.qpos,f.q,1e-6);
      compare('v',s.d.qvel,f.v,1e-4);
      compare('ctrl',s.d.ctrl,f.ctrl,1e-9);
      compare('xyz',s.tcp(),f.xyz,1e-6);
    }
    s.reset();
    for(const a of [[0,0,1],[0,0,0,0,NaN,0]])assert.throws(()=>s.step(a),/Invalid SO-101/);
    assert(!s.horizon&&!s.firstHit&&!s.evaluate().success);
    let grasped=false;
    const actions=attempt.inputs.flatMap(x=>x.actions);
    assert.equal(actions.length,attempt.environmentSteps);
    for(const a of actions){
      const result=s.step(a);
      if(result.grasped)grasped=true;
      if(result.step<actions.length)assert(!result.success);
      metrics.successSteps++;
    }
    assert.equal(s.firstHit.step,actions.length);
    assert(s.firstHit.success&&!s.horizon);
    if(task.id!=='nexus-touch')assert(grasped);
    if(task.id==='nexus-stack'||task.id.includes('place'))assert(!s.firstHit.grasped);
    if(task.id==='nexus-place-v2')assert(s.firstHit.qualified&&s.firstHit.dwell>=.2);
    assert.throws(()=>s.step(actions[0]),/ended/);
    s.reset();
    compare('q',s.d.qpos,frames[0].q,1e-10);
    assert(!s.firstHit&&!s.evaluate().success);
    metrics.tested++;
  }finally{s.dispose()}
}
console.log(JSON.stringify(metrics));
