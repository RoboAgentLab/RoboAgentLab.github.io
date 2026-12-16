// Replay Python controls and isolated sparse-reward fixtures in Play's WASM.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {load,manifest,pack} from './roboui_qa/wasm.mjs';
import {installModel} from '../playground/mujoco/physics.mjs';

const [root]=process.argv.slice(2);
if(!root)throw Error('Supply the gym-hil traces and predicate fixtures directory.');
const mj=await load('3.9.0');
const tasks=manifest.tasks.filter(t=>t.family==='hil');
assert.equal(tasks.length,2);
const metrics={tested:0,steps:0,checks:0,q:0,xyz:0,ctrl:0,target:0};
function compare(key,got,want,limit){
  assert.equal(got.length,want.length);
  const err=Math.max(...want.map((v,i)=>Math.abs(v-got[i])));
  assert(err<limit,key+' error '+err);
  metrics[key]=Math.max(err,metrics[key]);
}
for(const task of tasks){
  const read=ext=>JSON.parse(readFileSync(join(root,task.id+ext+'.json')));
  const s=installModel(mj,pack('hil'),pack(task.id));
  const {m,d}=s;
  try{
    assert.equal(task.runtime,'runtime-390');
    const frames=read(''),checks=read('.checks');
    assert.equal(frames.length,17);
    assert(checks.some(c=>c.success)&&checks.some(c=>!c.success));
    for(const f of frames){
      if(f.action){
        const v=s.step(f.action);
        assert(!v.success&&!s.firstHit&&!s.out);
        assert.equal(s.penalty,f.penalty);
        assert.equal(s.lastReward,f.reward);
        metrics.steps++;
      }
      assert(Math.abs(d.time-f.time)<1e-7);
      compare('q',d.qpos,f.q,1e-6);
      compare('ctrl',d.ctrl,f.ctrl,1e-6);
      compare('xyz',s.tcp(),f.xyz,1e-6);
      compare('target',d.mocap_pos,f.target,1e-8);
    }
    for(const c of checks){
      d.qpos.set(c.q);
      mj.mj_forward(m,d);
      assert.equal(s.evaluate().success,c.success,task.native);
      metrics.checks++;
    }
    s.reset();
    assert(!s.horizon&&!s.out&&!s.firstHit&&!s.evaluate().success);
    assert.equal(s.lastReward,null);
    compare('q',d.qpos,frames[0].q,1e-8);
    for(const a of [[0,0,1],[0,0,0,-1],[0,0,0,2.2],[NaN,0,0,0],[0,-1.2,0,1]]){
      assert.throws(()=>s.step(a),/Invalid gym-hil command/);
    }
    // No contact on these idle actions. Expose the upstream time limit
    // without letting extended practice become a within-budget success.
    for(let i=1;i<=101;i++){
      s.step([0,0,0,1]);
      assert.equal(s.horizon,i>=100);
    }
    s.reset();
    d.qpos[15]=s.cfg.area[1][0]+.1;
    s.step([0,0,0,1]);
    assert(s.out&&!s.firstHit);
    assert.throws(()=>s.step([0,0,0,1]),/Episode ended/);
    s.reset();
    assert(!s.horizon&&!s.out&&!s.firstHit);
    metrics.tested++;
  }finally{s.dispose()}
}
console.log(JSON.stringify(metrics,null,2));
