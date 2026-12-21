// Native / WebAssembly parity test. Produce the initial fixtures with
// export_roboui_aloha.py. Run this file with <fixtures> --emit-actions,
// rerun the exporter with --paired, then run this file without the flag.
// Use check_roboui_aloha_predicates.py <fixtures> for 18 additional
// native reward tests on synthetic states. No agent episodes are scored.
// Offline solver checks are isolated from the public UI and agent results.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {load,pack,manifest} from './roboui_qa/wasm.mjs';
import {installModel} from '../playground/mujoco/physics.mjs';

const dir=process.argv[2],emit=process.argv.includes('--emit-actions');
assert(dir,'Pass the exported fixtures directory.');
const standard=await load('3.17.0'), cable=await load('4.1.0');
const records=manifest.tasks.filter(t=>t.family==='aloha');
assert.equal(records.length,20);
const rotation=(yaw,pitch,roll)=>{
  const a=Math.cos(yaw),b=Math.sin(yaw),c=Math.cos(pitch),d=Math.sin(pitch),e=Math.cos(roll),f=Math.sin(roll);
  return [a*c,a*d*f-b*e,a*d*e+b*f,b*c,b*d*f+a*e,b*d*e-a*f,-d,c*f,c*e];
};

// Generate joint controls from the fixed reset, never from edited state.
// The Python reference receives exactly the 14 float32 follower commands.
function positive(s){
  const right=s.cfg.native==='DrawerOpen',i=right?1:0,k=7*i,actions=[];
  function move(p,r,grip,n,hold=8){
    if(s.firstHit)return;
    const a=s.last,b=a.slice();
    if(p)b.splice(k,6,...s.solve(i,p,r?rotation(...r):null));
    if(grip!=null)b[k+6]=s.cfg.lo[k+6]+grip*(s.cfg.hi[k+6]-s.cfg.lo[k+6]);
    for(let j=1;j<=n+hold&&!s.firstHit;j++){
      const u=a.map((v,l)=>Math.fround(v+(b[l]-v)*Math.min(j/n,1)));
      s.step(u);actions.push(u);
    }
  }
  if(right){
    const r=[2.8,.76,-1.57];
    move(null,null,null,1,16);
    move([.034,-.11,.163],r,.4,46,12);
    move([.034,-.075,.076],r,.4,23,9);
    move([.034,-.018,.076],r,.4,25,14);
    move(null,null,0,12,6);
    move([.034+.005,-.018-.095,.076],r,0,40,15);
  }else{
    move(null,null,null,10,35);
    for(const args of [
      [[-0.13,0.271,0.316],null,0,49],
      [[-0.132,0.295,0.222],null,0,25],
      [[-0.129,0.183,0.23],[0.21,0.5,0],0,20],
      [[-0.111,0.118,0.206],[0.19,0.46,0],0,18],
      [[-0.107,0.04,0.16],[0.17,0.55,0],0,29],
      [[-0.093,0.02,0.074],[0.12,0.58,0],0,25],
      [[-0.083,-0.01,0.034],[0.15,0.68,0],0,23,45]
    ])move(...args);
  }
  assert(s.firstHit,s.cfg.native);
  // No more browser steps after success. Give the native replay extra
  // hold commands in case contact solver drift delays settling.
  return actions.concat(Array(20).fill(actions.at(-1)));
}

const diff=(a,b)=>{
  assert.equal(a.length,b.length);
  return Math.max(...Array.from(a,(v,i)=>Math.abs(v-b[i])));
};
function replay(s,rows,positive){
  s.reset();
  const err={q:0,v:0,ctrl:0,tip:0};
  let browserHit=0;
  for(const [j,r] of rows.entries()){
    if(j)s.step(r.a);
    assert(Math.abs(s.d.time-r.t)<1e-8);
    const actual={q:s.d.qpos,v:s.d.qvel,ctrl:s.d.ctrl,tip:[...s.tcp(0),...s.tcp(1)]};
    for(const k of Object.keys(err))err[k]=Math.max(err[k],diff(actual[k],r[k].flat()));
    if(s.firstHit){browserHit=j;break}
  }
  const nativeHit=rows.findIndex(r=>r.success);
  console.log(s.cfg.native,positive?'contact':'no grasp',{nativeHit,browserHit,...err});
  assert(err.ctrl<1e-7);
  if(positive){
    assert(browserHit>0&&nativeHit>0&&nativeHit===rows.length-1&&rows.at(-1).last);
    assert(Math.abs(browserHit-nativeHit)<=5);
    assert.throws(()=>s.step(s.last),/ended/);
    assert.equal(s.horizon,false);
  }else{
    assert.equal(rows.length,76);
    assert(!browserHit&&nativeHit<0&&!rows.some(r=>r.last));
    assert(err.tip<1e-7&&err.q<.0002&&err.v<.08);
  }
}

// Keep the same absolute generalized-coordinate checks on each native
// action. In uninterrupted cable replay also compare the rigid bodies,
// the wire in world coordinates and the reward at *every* control step.
// B_twist joints describe the twist of a circular cross-section. They
// accumulate different angles across ARM and Wasm after contact.
function wireCheck(s,rows){
  const {body,radius,edges}=s.cfg.judge;
  assert.equal(rows.length,76);
  assert.equal(edges.length,19);
  assert.equal(radius,.0045);
  assert.equal(s.cfg.steps,10);
  const max={};
  let mismatches=0;
  for(const mode of ['continuous','oneStep']){
    s.reset();
    for(const [j,r] of rows.entries()){
      if(j){
        if(mode==='oneStep'){
          s.reset();
          const prev=rows[j-1];
          s.d.time=prev.t;
          for(const [key,value] of Object.entries({qpos:prev.q,qvel:prev.v,ctrl:prev.ctrl,qacc_warmstart:prev.warm,plastic:prev.plastic})){
            s.d[key].set(value);
          }
          cable.mj_forward(s.m,s.d);
        }
        s.step(r.a);
      }
      assert(!s.firstHit&&!s.horizon&&!r.last&&!r.success);
      assert(Math.abs(s.d.time-r.t)<1e-8);
      const measure=(k,x)=>{assert(Number.isFinite(x));const key=mode+'.'+k;max[key]=Math.max(max[key]||0,x)};
      measure('ctrl',diff(s.d.ctrl,r.ctrl));
      measure('grippers',diff([...s.tcp(0),...s.tcp(1)],r.tip.flat()));
      measure('q',diff(s.d.qpos,r.q));measure('v',diff(s.d.qvel,r.v));
      measure('rigidQ',diff(s.d.qpos.subarray(0,31),r.q.slice(0,31)));
      measure('rigidV',diff(s.d.qvel.subarray(0,29),r.v.slice(0,29)));
      measure('headset',Math.hypot(...r.headset.map((x,i)=>s.d.xipos[3*body+i]-x)));
      for(const [v,xyz] of r.wire.entries()){
        measure('cable',Math.hypot(...xyz.map((x,i)=>s.d.flexvert_xpos[3*v+i]-x)));
      }
      if(mode==='oneStep')assert.equal(s.d.ncon,r.contacts);
      else if(s.d.ncon!==r.contacts)mismatches++;
    }
    const err=k=>max[mode+'.'+k];
    assert(err('ctrl')<1e-7&&err('grippers')<1e-7);
    assert(err('rigidQ')<.0002&&err('rigidV')<.08&&err('headset')<.0002);
    if(mode==='oneStep'){
      assert(err('q')<.0002&&err('v')<.08&&err('cable')<.0002);
    }else{
      assert(err('cable')<radius/3);
    }
  }
  console.log('DesktopWrapHeadphone: per-action and continuous errors',max,'contact count differences',mismatches);
}

function interfaceChecks(s){
  s.reset();
  const home=Array.from(s.d.qpos);
  assert.throws(()=>s.step([1,2]),/14/);
  assert.throws(()=>s.step(Array(14).fill(NaN)),/14/);
  assert.equal(s.evaluate().step,0);
  assert.throws(()=>s.plan([{i:1},{i:1}]),/once/);
  assert.throws(()=>s.plan([{i:2}]),/once/);
  for(let j=0;j<35;j++)s.step(s.last);
  const run=targets=>{
    const before=s.evaluate().step,q=s.d.qpos.slice();
    const p=s.plan(targets);
    assert.equal(s.evaluate().step,before);
    assert.deepEqual(q,s.d.qpos);
    for(let j=1;j<=p.n+12;j++)s.step(p.at(j));
  };
  for(const i of [0,1]){
    const k=7*(1-i),other=s.last.slice(k,k+7),p=s.center(i);
    run([{i,xyz:[p[0],p[1],p[2]+.035],opening:.7}]);
    assert(s.center(i)[2]-p[2]>.015);
    assert(Math.abs(s.gripTarget(i)-.7)<1e-5);
    assert(diff(other,s.last.slice(k,k+7))<1e-7);
  }
  const a=s.last;
  run([{i:0,deg:[0,0,5],opening:.1},{i:1,deg:[0,0,-5],opening:.35}]);
  for(let i=0;i<2;i++){
    assert(diff(a.slice(7*i,7*i+6),s.last.slice(7*i,7*i+6))>.001);
    assert(Math.abs(s.gripTarget(i)-[.1,.35][i])<1e-5);
  }
  s.reset();
  assert.deepEqual(Array.from(s.d.qpos),home);
  assert.equal(s.cfg.maxSteps,4000);
  for(let t=0;t<s.cfg.maxSteps;t++)s.step(s.last);
  assert(!s.firstHit&&s.horizon);
  assert.throws(()=>s.step(s.last),/ended/);
  s.reset();
  assert(!s.firstHit&&!s.horizon);
  assert.deepEqual(Array.from(s.d.qpos),home);
}
for(const {id,assets,runtime} of records){
  const mj=runtime==='runtime-410'?cable:standard;
  const file=what=>join(dir,id+'.'+what+'.json');
  const read=what=>JSON.parse(readFileSync(file(what),'utf8'));
  const files=new Map(pack('aloha'));
  for(const k of assets)for(const [key,v] of pack(k))files.set(key,v);
  const s=installModel(mj,files,pack(id));
  try{
    if(emit){
      if(s.cfg.judge.kind==='joint')writeFileSync(file('actions'),JSON.stringify(positive(s)));
    }
    else{
      if(s.cfg.judge.kind==='wrap')wireCheck(s,read('negative'));
      else replay(s,read('negative'),false);
      if(s.cfg.judge.kind==='joint')replay(s,read('paired'),true);
      else{
        const cases=read('predicate');
        assert.deepEqual(new Set(cases.map(r=>r.success)),new Set([false,true]));
        for(const r of cases){
          s.reset();
          s.d.qpos.set(r.q);s.d.qvel.set(r.v);
          mj.mj_forward(s.m,s.d);
          assert.equal(s.assess().success,r.success,id+' '+r.test);
        }
        console.log(id,'reward-only checks',cases.length);
        s.reset();
      }
      interfaceChecks(s);
      console.log(id,'reset, independent and paired control, rejection, timeout OK');
    }
  }finally{s.dispose()}
}
