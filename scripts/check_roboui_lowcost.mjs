// Native replay and threshold checks. No fixture action is an agent trial.
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {load} from './roboui_qa/wasm.mjs';
import {installModel,unpackBytes} from '../playground/mujoco/physics.mjs';

const ref=process.argv[2];
if(!ref)throw Error('Supply a directory of native gym-lowcostrobot traces.');
const root=process.argv[3] || fileURLToPath(new URL('../playground/mujoco/packs/',import.meta.url));
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const pack=key=>unpackBytes(gunzipSync(readFileSync(join(root,key+'.pack'))));
const entries=read(join(root,'index.json')).tasks.filter(t=>t.family==='lowcost');
const delta=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])));
const mj=await load('3.17.0');
assert.equal(entries.length,4);
let errors=[];
for(const task of entries){
  const trace=read(join(ref,task.id+'.json'));
  const sim=installModel(mj,pack(task.family),pack(task.id));
  const {d,cfg}=sim;
  try{
    let tcp=0,q=0,ctrl=0,obj=0,flags=0;
    for(const row of trace.frames){
      sim.step(row.action);
      tcp=Math.max(tcp,delta(sim.tcp(),row.tcp));
      q=Math.max(q,delta(Array.from(d.qpos),row.q));
      ctrl=Math.max(ctrl,delta(Array.from(d.ctrl),row.ctrl));
      obj=Math.max(obj,delta(sim.object(),cfg.kind==='reach'?row.b:row.a));
      if(sim.evaluate().success!==row.ok||!!sim.firstHit!==row.ok||sim.horizon!==row.truncated)flags++;
      assert.ok(Math.abs(row.time-d.time)<1e-10);
    }
    for(const {a,b,ok} of trace.cases)assert.equal(sim.predicate(a,b).success,ok);
    console.log(JSON.stringify({id:task.id,tcp,q,ctrl,obj,flags,steps:trace.frames.length,cases:trace.cases.length}));
    if(!(flags===0&&tcp<1e-5&&q<1e-4&&ctrl<1e-4&&obj<1e-5))errors.push(task.id);
    sim.reset();
    assert.equal(sim.firstHit,null);
    assert.equal(sim.horizon,false);
  }finally{sim.dispose()}
}
assert.deepEqual(errors,[]);
