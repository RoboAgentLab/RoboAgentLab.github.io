import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {mj,pack,manifest} from './roboui_qa/wasm.mjs';
import {timedServo} from '../playground/timeline.mjs';
import {installModel} from '../playground/mujoco/physics.mjs';
const fixture=(task,file)=>JSON.parse(readFileSync(join(process.argv[2],task.id+'.'+file+'.json'),'utf8'));
const delta=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])));
const tasks=manifest.tasks.filter(t=>t.family==='contact4');
assert.equal(tasks.length,4);
for(const task of tasks){
  const common=new Map(pack(task.family));
  for(const key of task.assets)for(const [k,v] of pack(key))common.set(k,v);
  const s=installModel(mj,common,pack(task.id));
  const id=task.id,ctrl=fixture(task,'motion'),rows=fixture(task,'predicate');
  let tcp=0,q=0,u=0,n=0;
  function measure(row){
    const r=s.step(row.action);
    tcp=Math.max(tcp,delta(row.p,s.tcp()));
    q=Math.max(q,delta(row.q,s.d.qpos));
    u=Math.max(u,delta(row.u,s.d.ctrl));
    n+=row.action[7];
    assert.equal(r.success,row.hit);
  }
  for(const row of ctrl)measure(row);
  assert.equal(n,500);
  console.log('control',id,n,tcp,q,u);
  assert.ok(s.firstHit===null&&tcp<1e-5&&q<1e-4&&u<1e-3);
  assert.ok(rows.some(r=>r.hit)&&rows.some(r=>!r.hit));
  s.reset();
  if(s.cfg.kind==='wipe'){
    assert.equal(rows.length,175);
    assert.equal(s.cfg.task.markers.length,100);
    for(const [i,row] of rows.entries()){
      assert.ok(!s.firstHit,id+' early finish at '+i);
      const r=s.step(row.action);
      tcp=Math.max(tcp,delta(row.p,s.tcp()));q=Math.max(q,delta(row.q,s.d.qpos));u=Math.max(u,delta(row.u,s.d.ctrl));
      const bodies=s.cfg.task.markers.filter(([,g])=>s.wiped.has(g)).map(([b])=>b).sort((a,b)=>a-b);
      assert.deepEqual(bodies,row.wiped,id+' markers '+i);
      assert.equal(r.success,row.hit);
    }
    assert.equal(s.wiped.size,100);
    // 45.38 s with frictional contacts. Independently check all marker IDs
    // after every command, in addition to these bounds on trajectory drift.
    assert.ok(s.firstHit&&tcp<5e-5&&q<1e-4&&u<.03);
    console.log(id,s.wiped.size,'marks',tcp,q,u);
  }else{
    for(const row of rows){
      s.reset();s.d.qpos.set(row.q);s.d.qvel.fill(0);
      mj.mj_forward(s.m,s.d);
      const cond=s.conditions();
      const action=[0,0,0,0,0,0,s.gripCommand,10];
      const pivot=s.cfg.kind==='pivot';
      if(pivot){
        let left=Math.round(row.seconds/.002);
        while(left>0&&!s.firstHit){
          action[7]=Math.min(100,left); s.step(action);left-=action[7];
        }
      }else if(row.hit){
        s.step(action);action[7]=500;
        for(let j=0;j<10;j++){
          assert.ok(!s.firstHit);s.step(action);
        }
        if(!s.firstHit){action[7]=10;s.step(action)}
      }else s.step(action);
      assert.equal(s.evaluate().success,row.hit,id+' time or contact mismatch');
      if(!pivot)assert.equal(cond.every(t=>t.met),row.hit);
      if(row.hit)assert.ok(s.firstHit.time>=(pivot?2:10));
      assert.equal(Boolean(s.firstHit),row.hit);
    }
  }
  s.reset();assert.ok(!s.firstHit&&!s.evaluate().success&&!s.wiped.size);
  assert.throws(()=>s.step([.051,0,0,0,0,0,1,10]));
  assert.throws(()=>s.step([0,0,0,0,0,.53,1,10]));
  assert.throws(()=>s.step([0,0,0,0,0,0,1,0]));
  assert.throws(()=>s.step([0,0,0,0,0,0,1,501]));
  assert.throws(()=>s.step([NaN,0,0,0,0,0,1,25]));
  assert.equal(s.ticks,0);
  const p=s.tcp(),initial=s.gripCommand,drive=timedServo(s,initial);
  const xyz=[p[0]+.01,p[1],p[2]+.005];
  const {action,width}=drive({xyz,opening:1-initial});
  assert.equal(width,s.cfg.hasGrip?1-initial:initial);
  assert.equal(action[6],width);
  assert.equal(action[7],25);
  assert.deepEqual(action.slice(3,6),[0,0,0]);
  assert.ok(delta(action.slice(0,3),[.01,0,.005])<1e-8);
  assert.equal(s.ticks,25);
  const far=drive({xyz:[p[0]+.15,p[1],p[2]+.05]});
  assert.equal(far.width,width);
  assert.ok(Math.abs(Math.hypot(...far.action.slice(0,3))-.049)<1e-10);
  assert.equal(s.ticks,50);
  assert.ok(s.d.maxuse_arena<16*1024*1024);
  s.dispose();
}
