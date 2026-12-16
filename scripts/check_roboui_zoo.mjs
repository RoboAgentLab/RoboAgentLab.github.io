// Differential tests for the 12 Task Zoo exports. See roboui_qa/README.md.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {mj,pack,manifest} from './roboui_qa/wasm.mjs';
import {installModel} from '../playground/mujoco/physics.mjs';

assert.equal(mj.mj_versionString(),'3.3.8');
const dir=process.argv[2];
if(!dir)throw Error('Supply the directory containing the Task Zoo traces.');
const tasks=manifest.tasks.filter(t=>t.family==='zoo');
assert.equal(tasks.length,12);
const text=which=>JSON.parse(readFileSync(join(dir,which+'.json'),'utf8'));
const maxErr=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])));
const rows=tasks.map(t=>{
  const files=new Map(pack(t.family));
  for(const name of t.assets)for(const [key,bytes] of pack(name))files.set(key,bytes);
  const s=installModel(mj,files,pack(t.id)),{m,d,cfg}=s;
  const row={id:t.id,steps:0,checks:0,tcp:0,joint:0,u:0,full:0,arena:0};
  // The drawer variants use six control intervals on the first action.
  const offset=cfg.armOffset;
  for(const f of text(t.id)){
    if(f.action){s.step(f.action);row.steps++}
    assert.equal(s.evaluate().success,f.hit,t.id+' step '+row.steps);
    assert.ok(Math.abs(d.time-f.time)<1e-8, t.id+' step duration');
    row.tcp=Math.max(row.tcp,maxErr(f.xyz,s.tcp()));
    row.joint=Math.max(row.joint,maxErr(f.q.slice(offset,offset+9),d.qpos.subarray(offset)));
    row.u=Math.max(row.u,maxErr(f.u,d.ctrl));
    row.full=Math.max(row.full,maxErr(f.q,d.qpos));
  }
  row.arena=Number(d.maxuse_arena);
  assert.equal(row.steps,24);
  assert.ok(row.tcp<1e-5&&row.joint<1e-4&&row.u<1e-3&&row.full<1e-3,t.id+' drift');
  const tests=text(t.id+'.checks');
  assert.ok(tests.some(x=>x.hit)&&tests.some(x=>!x.hit));
  for(const f of tests){
    s.reset();
    assert.equal(s.stoveOn,false);
    // Establish the necessary switch history before placing the fixtures.
    if(f.on||f.used){
      const toggle=x=>{
        d.qpos[cfg.rule.button]=x;
        d.qvel[cfg.rule.button]=0;
        s.step([0,0,0,0,0,0,-1]);
      };
      toggle(.20);
      assert.equal(s.stoveOn,true);
      if(!f.on)toggle(-.20);
      assert.equal(s.stoveOn,f.on);
    }
    d.qpos.set(f.q);
    mj.mj_forward(m,d);
    assert.equal(s.evaluate().success,f.hit,t.id+' '+f.label);
    row.checks++;
  }
  s.reset();
  assert.ok(!s.evaluate().success&&!s.firstHit);
  s.dispose();
  return row;
});
const maximum=key=>Math.max(...rows.map(r=>r[key]));
console.log(JSON.stringify({tested:rows.length,steps:rows.reduce((n,r)=>n+r.steps,0),checks:rows.reduce((n,r)=>n+r.checks,0),
  maxTcp:maximum('tcp'),maxArm:maximum('joint'),maxActuator:maximum('u'),maxFullState:maximum('full'),
  maxArena:maximum('arena'),rows},null,2));
