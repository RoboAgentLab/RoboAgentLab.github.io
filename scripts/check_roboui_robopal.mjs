// Compare the bundled driver with upstream RoboPal. These traces never enter agent metrics.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {mj,pack,manifest} from './roboui_qa/wasm.mjs';
import {installModel} from '../playground/mujoco/physics.mjs';
import {timedServo} from '../playground/timeline.mjs';

const reference=process.argv[2];
if(!reference)throw Error('Supply a directory of upstream RoboPal traces.');
const tasks=manifest.tasks.filter(t=>t.family==='robopal');
assert.equal(tasks.length,5);
const diff=(a,b)=>{
  assert.equal(a.length,b.length);
  return Math.max(...Array.from(a,(x,i)=>Math.abs(x-b[i])));
};
for(const t of tasks){
  const trace=JSON.parse(readFileSync(join(reference,t.id+'.json'),'utf8'));
  const sim=installModel(mj,pack(t.family),pack(t.id));
  const {cfg,d}=sim;
  try{
    assert.equal(cfg.seed,42);
    assert.equal(cfg.native,t.native);
    assert.equal(trace.steps.length,t.maxSteps);
    assert.equal(sim.fingerIds.length,2);
    const max={tcp:0,objects:0,q:0,v:0,ctrl:0};
    for(const [i,row] of [trace.initial,...trace.steps].entries()){
      if(i)sim.step(row.action);
      const test=sim.evaluate();
      assert.deepEqual(test.flags,row.flags);
      assert.equal(test.success,row.success);
      assert.equal(test.step,i);
      assert.equal(sim.horizon,Boolean(row.truncated));
      assert(Math.abs(d.time-row.time)<1e-10);
      for(const [key,a,b] of [
        ['tcp',sim.tcp(),row.tcp],['objects',sim.points().flat(2),row.points.flat(2)],
        ['q',d.qpos,row.q],['v',d.qvel,row.v],['ctrl',d.ctrl,row.ctrl]
      ])max[key]=Math.max(max[key],diff(a,b));
    }
    assert(max.tcp<1e-5&&max.objects<1e-5&&max.q<1e-5&&max.v<1e-4&&max.ctrl<1e-4,JSON.stringify(max));
    // Check strict distances and conjunctions, including a single missed subgoal.
    let tested=0;
    for(const edge of trace.edge)for(let i=0;i<cfg.goals.length;i++){
      const pairs=cfg.goals.map((_,j)=>[[i===j?edge.delta:0,0,0],[0,0,0]]);
      assert.equal(sim.predicate(pairs).success,edge.expected[i]);
      tested++;
    }
    sim.reset();
    assert(diff(sim.tcp(),trace.initial.tcp)<1e-6);
    const drive=timedServo(sim,sim.gripCommand);
    const xyz=sim.tcp();xyz[2]-=.035;
    for(let j=0;j<12;j++){
      const {action}=drive({xyz,opening:1});
      assert.equal(action.length,4);
      assert(action.every(x=>Number.isFinite(x)&&Math.abs(x)<=1));
    }
    assert(sim.tcp()[2]<trace.initial.tcp[2]-.015&&sim.opening()>.6);
    console.log(JSON.stringify({id:t.id,steps:trace.steps.length,thresholds:tested,max}));
  }finally{sim.dispose()}
}
