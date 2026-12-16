// Node regression for the public controls. This fixture is a list of hand
// commands, independent of the native action sequences in the dataset.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {suites} from '../../../web/blog/roboui/hand/benchmarks/catalog.js'
import {kernel} from '../../../web/blog/roboui/hand/benchmarks/dex-kernel.js'
import {Session} from '../../../web/blog/roboui/hand/benchmarks/engine.js'
const dir=new URL('../../../web/blog/roboui/hand/media/benchmarks/',import.meta.url)
const file=name=>gunzipSync(readFileSync(new URL(name+'.gz',dir)))
const wasm=file('dex340.wasm')
const plan=JSON.parse(readFileSync(new URL('fixtures/tablet.json',import.meta.url)))
const check=(x,msg)=>assert.ok(x,msg)
const tasks=Object.keys(suites.dexjoco.tasks)
assert.equal(tasks.length,11)

for(const name of tasks) {
  const cfg=JSON.parse(file('dexjoco-'+name+'.json'))
  const {mj,model}=await kernel(wasm,file('dexjoco-'+name+'.mjb'))
  const s=new Session(mj,model,cfg,true)
  try {
    assert.equal(cfg.native,name)
    assert.equal(cfg.hands.length,name.startsWith('bimanual_')?2:1)
    const count=cfg.hands.length, side=count-1, zero=s.snapshot()
    assert.equal(zero.steps,0)
    assert.equal(zero.metrics.success,false)
    assert.equal(zero.metrics.failure||false,false)
    for(const h of zero.hands) {
      assert.equal(h.target.length,16)
      assert.equal(h.touch.loads.length,4)
    }
    const execute=cmd=>[...s.execute(cmd)]
    const wrist={type:'wrist',steps:4,side,mm:[3,0,0],deg:[0,0,1]}
    assert.throws(()=>execute({...wrist,mm:[1e6,0,0]}),/bounds/)
    assert.throws(()=>execute({...wrist,deg:[NaN,0,0]}),/bounds/)
    assert.throws(()=>execute({...wrist,side:3}),/hand/)
    assert.throws(()=>execute({...wrist,steps:0}),/steps/)
    assert.equal(s.commands,0)
    const first=execute(wrist)
    const actions=first.flatMap(x=>x.native)
    assert.equal(actions.length,4)
    check(actions.every(v=>v.length===23*count&&v.every(Number.isFinite)),name)
    // Native serialization always writes right first regardless of panel order.
    const right=cfg.hands[side], v=actions.at(-1)
    assert.equal(right.slot,0)
    check(Math.abs(v[0]-right.mount[0]-.003)<1e-10,name)
    if(count===2)assert.deepEqual(v.slice(23,26),cfg.hands[0].mount)
    s.tactile=false
    check(s.snapshot().hands.every(h=>h.touch===undefined),name)
    s.reset()
    const second=execute(wrist)
    assert.deepEqual(second.flatMap(x=>x.native),actions)
    assert.deepEqual(second.at(-1).qpos,first.at(-1).qpos)
    check(!s.ended,name)
    s.reset()
    s.tactile=true
    if(count===2) {
      const linked=execute({...wrist,side:2}).at(-1).state
      for(const h of linked.hands)assert.deepEqual(h.offset,[3,0,0])
      s.reset()
    }
    if(name==='bimanual_unlock_ipad') {
      const idle=execute({type:'hold',steps:234,side}).at(-1).state
      check(!idle.metrics.success&&!idle.ended,'idle is not a solution')
      s.reset()
      let contact=false
      for(const [steps,arm,v] of plan) {
        const cmd=!v?{type:'hold'}:v.length===6?
          {type:'wrist',mm:v.slice(0,3),deg:v.slice(3)}:{type:'angles',deg:v}
        const frames=execute({...cmd,steps,side:arm})
        if(frames.some(f=>f.state.hands[1].touch.loads[cfg.hands[1].fingers[0]]>.1))contact=true
        for(const f of frames)check(f.native.length>0&&f.native.length<=2,name)
      }
      assert.deepEqual(s.metrics.entered,[1,2,3])
      check(s.ended&&s.metrics.success&&contact,name)
      assert.equal(s.steps,234)
      assert.throws(()=>execute(wrist),/closed/)
      s.reset()
      assert.equal(s.steps,0)
      assert.equal(s.commands,0)
      check(!s.ended&&s.metrics.entered.length===0,name)
    }
  } finally {
    s.dispose()
  }
}
console.log('Checked',tasks.length,'DexJoCo resets, bounds, touch, native action order, tablet entry and idle control')
