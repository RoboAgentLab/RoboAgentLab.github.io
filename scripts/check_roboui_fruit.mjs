// Compare the two official Fruit Gym environments against the browser port.
// Run with an out-of-tree fixture directory. Controller and traces are QA
// inputs only. They are never copied into the public simulator.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {load,pack,manifest} from './roboui_qa/wasm.mjs';
import {installModel} from '../playground/mujoco/physics.mjs';
import {timedServo} from '../playground/timeline.mjs';

const dir=process.argv[2];
assert(dir,'Pass the path of the exported fixtures directory.');
const emit=process.argv.includes('--emit-actions');
const mj=await load('3.17.0');
const tasks=manifest.tasks.filter(t=>t.family==='fruit');
assert.equal(tasks.length,2);
const read=(id,what)=>JSON.parse(readFileSync(join(dir,id+'.'+what+'.json'),'utf8'));
const maxError=(a,b)=>Math.max(...a.map((x,i)=>Math.abs(x-b[i])));

// Feedback policy for a positive integration fixture. It can see the
// current model. No joint, qpos, gripper, plant or contact state is set.
function policy(s){
  const c=s.cfg,multi=c.kind==='multi',sensor=s.m.sensor_adr[s.index(20,'pinch_quat')];
  const inv=([w,x,y,z])=>[w,-x,-y,-z];
  function product([w,x,y,z],[a,b,h,k]){
    return [w*a-x*b-y*h-z*k,w*b+x*a+y*k-z*h,w*h+y*a+z*b-x*k,w*k+z*a+x*h-y*b];
  }
  function euler([w,x,y,z]){
    return [Math.atan2(2*(w*x+y*z),1-2*(x*x+y*y)),Math.asin(Math.max(-1,Math.min(1,2*(w*y-z*x)))),
            Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z))];
  }
  let phase=0,prior,wait=0,ret;
  const actions=[];
  for(let i=0;i<c.maxSteps;i++){
    const id=s.remaining.sort((a,b)=>c.origin[a][0]-c.origin[b][0])[0];
    const tcp=s.tcp(),q=Array.from(s.d.sensordata.subarray(sensor,sensor+4));
    let a=Array(7).fill(0);
    if(id!==undefined){
      if(prior!==id){
        phase=0;
        if(prior){wait=16;ret=tcp.slice();ret[0]-=.083}
        prior=id;
      }
      let goal;
      if(wait){goal=ret;wait--}
      else{
        const g=s.index(5,'stem'+id)*3;
        goal=Array.from(s.d.geom_xpos.subarray(g,g+3));
        goal[0]+=phase?-.002:multi?-.061:-.070;
        goal[2]+=multi?(id===1?.014:.005):.006;
        const gap=Math.hypot(...goal.map((x,j)=>x-tcp[j]));
        if(phase===0&&gap<(multi?.007:.006))phase=1;
        else if(phase===1&&gap<(multi?(id===1?.00345:.0025):.00175))phase=2;
      }
      const local=product(product(inv(q),[0,...goal.map((x,j)=>x-tcp[j])]),q).slice(1);
      const angles=euler(product(c.q0,inv(q)));
      a=[...local.reverse().map(x=>x/c.posScale),...angles.map(x=>x/c.rotScale),
          phase===2?1:multi?-1:0].map(x=>Math.fround(Math.max(-1,Math.min(1,x))));
    }
    actions.push(a);
    if(s.step(a).success)return actions;
  }
  throw Error('No success within the native limit.');
}

for(const task of tasks){
  const id=task.id,s=installModel(mj,pack(task.family),pack(id));
  try{
    const initial=s.tcp(),g0=Array.from(s.m.geom_group),ct=Array.from(s.m.geom_contype),ca=Array.from(s.m.geom_conaffinity);
    assert.equal(s.cfg.native,task.native);
    assert.equal(s.cfg.maxSteps,task.maxSteps);
    assert.equal(s.cfg.seed,task.seed);
    if(emit){
      const a=policy(s);
      mkdirSync(dir,{recursive:true});
      writeFileSync(join(dir,id+'.actions.json'),JSON.stringify(a));
      console.log('wrote',id,a.length);
      continue;
    }
    function reset(){
      s.reset();
      assert.equal(s.firstHit,null);
      assert.equal(s.horizon,false);
      assert.deepEqual(s.remaining,s.cfg.ripe);
      assert.deepEqual(Array.from(s.m.geom_group),g0);
      assert.deepEqual(Array.from(s.m.geom_contype),ct);
      assert.deepEqual(Array.from(s.m.geom_conaffinity),ca);
      assert.ok(maxError(s.tcp(),initial)<1e-9);
    }
    for(const kind of ['negative','paired']){
      reset();
      const rows=read(id,kind);
      let tip=0,joints=0,fruit=0;
      const won=kind==='paired';
      assert.equal(rows.at(-1).success,won);
      assert(rows.length>10);
      for(const [i,row] of rows.entries()){
        const r=i?s.step(row.action):s.evaluate();
        assert.equal(r.success,row.success,id+' '+kind+' verdict at '+i);
        assert.equal(s.gripCommand,1-row.grip);
        assert.equal(r.step,i);
        assert.deepEqual(s.remaining,row.ripe);
        assert(Math.abs(row.time-s.d.time)<1e-9);
        if(s.cfg.kind==='multi')assert.equal(r.picked,row.picked);
        tip=Math.max(tip,maxError(s.tcp(),row.tip));
        joints=Math.max(joints,maxError(row.q.slice(0,9),s.d.qpos));
        fruit=Math.max(fruit,maxError(row.target,s.object()));
      }
      // The flexible plant can swing differently under compound contact.
      // Check the tool and the actual native verdict at every step. Do
      // not change the displacement bound or contact predicate to compensate.
      console.log(id,kind,rows.length-1,{tip,joints,fruit});
      assert(tip<(won?.002:1e-6)&&joints<(won?.004:1e-5));
      assert(Number.isFinite(fruit)&&fruit<.05);
      if(won){
        assert.equal(s.firstHit.step,rows.length-1);
        assert.throws(()=>s.step(Array(7).fill(0)),/ended/);
      }
    }
    reset();
    const t=s.tcp();t[0]+=.012;
    const move=s.plan(t,[.01,0,0],1);
    for(let i=0;i<14;i++)s.step(move.action());
    assert(s.tcp()[0]>initial[0]+.003);
    const step=timedServo(s,1);
    for(let i=0;i<10;i++){
      const {action}=step({xyz:t,opening:0});
      assert.equal(action.length,7);
      assert(action.every(v=>Number.isFinite(v)&&Math.abs(v)<=1));
    }
    assert.equal(s.gripCommand,0);
    assert.equal(s.evaluate().success,false);
    reset();
    s.step([0,0,0,0,0,0,0]);
    assert.throws(()=>s.step([1,2,3]));
    assert.throws(()=>s.step([NaN,0,0,0,0,0,0]),/seven-axis/);
    if(process.argv.includes('--limit')){
      reset();
      const idle=Array(7).fill(0);
      for(let i=1;i<=s.cfg.maxSteps;i++){
        assert.equal(s.step(idle).success,false);
        assert.equal(s.horizon,i===s.cfg.maxSteps);
      }
      assert.throws(()=>s.step(idle),/ended/);
      const after=s.d.time;
      assert.equal(s.evaluate().step,s.cfg.maxSteps);
      assert.equal(s.d.time,after);
      reset();
      assert.equal(s.step(idle).step,1);
      console.log(id,'limit and retry passed',s.cfg.maxSteps);
    }
  }finally{s.dispose()}
}
