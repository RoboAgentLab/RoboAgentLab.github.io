// Node 22.18+ runs the same WASM, models and referee as the public page.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import init from '../../web/blog/roboui/hand/media/mujoco.js'
import { Rig } from '../../web/blog/roboui/hand/engine.js'
import { Sweep, duration, phases } from '../../web/blog/roboui/hand/sweep.js'
import { promptText } from '../../web/blog/roboui/hand/tasks.js'

const base=new URL('../../web/blog/roboui/hand/media/',import.meta.url)
const unpack=name=>gunzipSync(readFileSync(new URL(name+'.gz',base)))
const read=id=>JSON.parse(unpack(id+'.json'))
const mj=await init({wasmBinary:unpack('mujoco.wasm')})
const layout=read('revo-layout')
import { rotatedFrame } from '../../web/blog/roboui/hand/mount.js'
import { mat } from '../../web/blog/roboui/hand/math.js'

for(const robot of ['revo','sharpa']) {
  const rig=new Rig(mj,read(robot+'-cups'),layout)
  rig.reset('lift','touch')
  const act=(mm,deg)=>rig.plan({type:'wrist',mm,deg})
  assert.throws(()=>act([0,0,0],[0,0,0]),/unchanged/)
  assert.throws(()=>act([0,0,0],[0,0,176]),/reach/)
  assert.throws(()=>act([0,0,0],[0,NaN,0]),/range/)
  assert.throws(()=>act([-500,0,0],[0,0,0]),/reach/)
  assert.equal(rig.frame().steps,0)
  for(const [i,[mm,deg]] of [
    [[0,0,80],[0,0,0]], [[0,0,100],[0,0,0]], [[0,0,100],[10,0,0]], [[0,0,100],[0,-10,0]],
    [[0,0,100],[0,0,10]], [[5,10,95],[-8,-4,6]], [[0,0,105],[0,0,0]]
  ].entries()){
    act(mm,deg)
    while(rig.busy)rig.advance(20)
    const state=rig.frame()
    const R=mat(state,rig.cfg.palm),desired=rotatedFrame(deg)
    const err=Math.max(...desired.flatMap((axis,k)=>axis.map((x,j)=>Math.abs(x-R[3*j+k]))))
    console.log(robot,i+1,state.wrist_mm,err.toFixed(4),state.score.outcome)
    assert.equal(state.steps,i+1)
    assert.deepEqual(state.rotation,deg)
    assert.ok(err<.02)
    assert.ok(mm.every((v,k)=>Math.abs(state.wrist_mm[k]-v)<1))
  }
  if(robot==='sharpa'){
    // Pitching down here presses the little finger against the cup.
    // The wrist command must remain distinct from the measured position.
    rig.reset("lift","touch")
    for(const rot of [[0,0,0],[10,0,0],[0,10,0]]){
      act([0,0,100],rot)
      while(rig.busy)rig.advance(20)
    }
    const blocked=rig.frame()
    console.log('contact test',blocked.wrist_mm,blocked.touch.nonTip)
    assert.equal(blocked.offset[2],100)
    assert.ok(blocked.wrist_mm[2]>101&&blocked.touch.nonTip[4]>.1 && blocked.touch.force[4]===0)
  }
  assert.equal(rig.finish().score,0)
  rig.dispose()
}
