// Node loads the same versioned WASM bundle as the page. Run with
// node scripts/roboui_qa/compo_compare.mjs TRACES [FIXTURES.json] > results.json
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {mj, manifest, pack} from './wasm.mjs';
import {installModel} from '../../playground/mujoco/physics.mjs';

const [, , dir, fixturePath] = process.argv;
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const conditions = fixturePath && read(fixturePath);
const rows = [];
const maxDelta = (a,b) => Math.max(...b.map((v,i) => Math.abs(a[i]-v)));
for(const {id, family, assets} of manifest.tasks){
  if(family !== 'compo')continue;
  const common=new Map(pack(family));
  for(const key of assets)for(const [name, value] of pack(key)){
    assert(!common.has(name));
    common.set(name,value);
  }
  const sim=installModel(mj,common,pack(id));
  const {d,cfg}=sim;
  try{
    assert.equal(cfg.maxSteps,500);
    const expected=read(join(dir,id+'.json'));
    const out={id,steps:0,q:0,tcp:0,actuator:0,tests:0,positive:0};
    for(const row of expected){
      if(row.action){
        sim.step(row.action);
        out.steps++;
        assert.equal(sim.lastReward,row.reward,id);
        assert.equal(sim.out,row.done,id);
      }
      assert.equal(sim.evaluate().success,row.hit,id);
      assert(Math.abs(d.time-row.time)<1e-8);
      out.q=Math.max(out.q,maxDelta(d.qpos,row.q));
      out.tcp=Math.max(out.tcp,maxDelta(sim.tcp(),row.xyz));
      out.actuator=Math.max(out.actuator,maxDelta(d.ctrl,row.u));
    }
    assert(Number.isFinite(out.q+out.tcp+out.actuator));
    assert(out.tcp<0.00025 && out.q<0.002, 'Motion divergence in '+id);
    sim.reset();
    assert(!sim.firstHit&&!sim.out&&maxDelta(d.qpos,expected[0].q)<1e-7);
    if(conditions){
      // Isolated predicate tests, never used for a playable scene or episode.
      for(const v of conditions[id]){
        d.xpos.set(v.obj,3*cfg.rule.body);
        d.site_xpos.set(v.hand,3*sim.index(6,cfg.tcp));
        assert.equal(sim.evaluate().success,v.hit,id+' '+v.label);
        out.tests++;
        out.positive+=Number(v.hit);
      }
      assert(out.positive>0&&out.tests>out.positive);
    }
    rows.push(out);
  }finally{sim.dispose()}
}
assert.equal(rows.length,256);
console.log(JSON.stringify(rows,null,2));
