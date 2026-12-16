import { gunzipSync } from 'node:zlib'
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import init from '../../../web/blog/roboui/hand/media/mujoco.js'
import { Session,loadModel } from '../../../web/blog/roboui/hand/benchmarks/engine.js'

const media=new URL('../../../web/blog/roboui/hand/media/',import.meta.url)
const fixtures=new URL('./fixtures/',import.meta.url)
const file=(f,dir=media)=>gunzipSync(readFileSync(new URL(f,dir)))
const json=(f,dir=media)=>JSON.parse(file(f+'.json.gz',dir))
const mj=await init({wasmBinary:file('mujoco.wasm.gz')})
const create=id=>{
  const cfg=json('benchmarks/'+id)
  return new Session(mj,loadModel(mj,file('benchmarks/'+cfg.model+'.mjb.gz')),cfg,true)
}
const execute=(s,cmd)=>[...s.execute(cmd)].at(-1).state
let checks=0
for(const fileName of readdirSync(fixtures).filter(n=>/^(shadow|adroit).+json.gz$/.test(n))) {
  const id=fileName.split('.')[0], s=create(id)
  const {cfg,m,d}=s
  let worst=0
  for(const ref of json(id,fixtures)) {
    s.driver.target=cfg.control.map(([lo,hi])=>(lo+hi)/2+ref.angle*(hi-lo)/2)
    const {metrics,steps,hands}=execute(s,{type:'hold',steps:1})
    const drift=Math.max(...ref.qpos.map((x,i)=>Math.abs(x-d.qpos[i])))
    worst=Math.max(worst,drift)
    assert.ok(drift<1e-7,id+' Qpos '+drift+' at step '+steps)
    assert.equal(metrics.success,ref.success,id)
    if(ref.measure) {
      assert.ok(Math.abs(metrics.distance-ref.measure[0])<1e-8)
      if(ref.measure.length>1)assert.ok(Math.abs(metrics.angle-ref.measure[1])<1e-7,id+' angle')
    }
    assert.ok(hands[0].touch.loads.every(Number.isFinite))
    checks++
  }
  s.reset()
  const start=s.snapshot().hands[0]
  execute(s,{type:'angles',deg:start.target,steps:1})
  execute(s,{type:'native',base:start.base,steps:1})
  s.reset()
  const end=execute(s,{type:'hold',steps:cfg.budget})
  assert.equal(end.metrics.success,false,'idle '+id)
  assert.equal(end.steps,cfg.budget)
  assert.throws(()=>execute(s,{type:'hold',steps:1}))
  console.log(id,worst.toExponential(2),m.nu,'motors',cfg.sensors.length,'touch')
  if(id==='shadow-reach'){
    s.reset()
    const result=execute(s,{type:'angles',deg:[9.13,34.67,25.27,-0.11,34.37,28.43,-0.1,37.46,24.81,43.31,-9.75,42.71,57.78,-10.39,70.01,11.95,-29.69,-63.04],steps:10})
    assert.ok(result.metrics.success)
    assert.equal(result.steps,7)
    assert.ok(result.metrics.distance<.01)
  }
  s.dispose()
}
console.log(checks,'native comparisons, idle + time limits passed')
const s=create('bench2dex-79')
const play=(c)=>execute(s,{side:2,...c})
const go=(x,z=0)=>play({type:'wrist',mm:[x,0,z],deg:[0,0,0]})
for(const byWrist of [false,true]) {
  s.reset()
  const dummy=play({type:'hold'})
  assert.deepEqual(dummy.metrics.notes,[0,0])
  const first=play({type:'grip',percent:100,side:1})
  assert.deepEqual(first.metrics.notes,[0,1])
  assert.ok(first.hands[1].touch.loads[1]>.05)
  assert.deepEqual(play({type:'hold'}).metrics.notes,[0,1])
  s.reset()
  let current=0, i=0, frame
  for(const x of [0,0,125,125,156,156,125]) {
    if(current!==x)go(current=x)
    frame=byWrist?go(x,-20):play({type:'grip',percent:100})
    assert.deepEqual(frame.metrics.notes,[i+1,i+1])
    assert.ok(frame.hands.every(h=>h.touch.loads[1]>.05))
    i++
    if(i!==7)byWrist?go(x):play({type:'grip',percent:0})
  }
  frame=play({type:'hold'})
  assert.ok(frame.metrics.success)
  console.log('bench2dex-79',byWrist?'wrist':'index',frame.steps,frame.metrics.notes)
  assert.throws(()=>play({type:'hold'}))
}
s.dispose()
