// Node 22.18+ runs the same WASM, models and referee as the public page.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import init from '../../web/blog/roboui/hand/media/mujoco.js'
import { Rig } from '../../web/blog/roboui/hand/engine.js'
import { Sweep, duration, phases } from '../../web/blog/roboui/hand/sweep.js'
import { promptText } from '../../web/blog/roboui/hand/tasks.js'
import { sampleStroke } from '../../web/blog/roboui/hand/curve.js'

// Pointer frequency must not change a line drawn through the same targets.
function stroke(...points) {
  const values={}, pen={}
  for(const [x,y] of points)sampleStroke(pen,x,y,(i,v)=>{values[i]=Math.round(v*10000)})
  return values
}
for(const count of [1,2,7,13,80,169]) {
  const line=Array.from({length:count+1},(_,k)=>[16.5+4*k/count,.1+.8*k/count])
  const expected={16:1000,17:3000,18:5000,19:7000,20:9000}
  assert.deepEqual(stroke(...line),expected)
  assert.deepEqual(stroke(...line.reverse()),expected)
}
assert.deepEqual(stroke([2.35,.8],[2.35,.1],[2.35,.2]),{2:2000})
assert.deepEqual(stroke([.5,0],[1.5,1],[2.5,0],[1.5,.6],[.5,0]),{0:0,1:6000,2:0})
assert.deepEqual(stroke([3.7,.3],[4.2,.9]),{3:3000,4:9000})
assert.deepEqual(stroke([0,.1],[NaN,1]),{0:1000})

const base=new URL('../../web/blog/roboui/hand/media/',import.meta.url)
const unpack=name=>gunzipSync(readFileSync(new URL(name+'.gz',base)))
const read=id=>JSON.parse(unpack(id+'.json'))
const mj=await init({wasmBinary:unpack('mujoco.wasm')})
const layout=read('revo-layout')
const models=['revo','mx','sharpa']
const tasks=['pose','lift','gentle','nest','insert']
const wait={type:'wait'}
const pose={
  revo:[2,46,45,31, 2,8,6,4, -3,8,6,4, -9,8,6,4, 70,56,33,21,15],
  sharpa:[1,32,58,40, 0,8,6,4, 0,8,6,4, 0,0,8,6,4, 89,9,29,0,20]
}
const grip=percent=>({type:'grip',percent})
const move=(x,y,z)=>({type:'move',mm:[x,y,z]})
const y=move(0,40,0),z=move(0,0,40)
function controls(robot,task) {
  if(task==='pose')return [{type:'angles',deg:pose[robot]},wait]
  const list=[grip(80),z,z]
  if(task==='nest')list.push(z,move(0,0,20),y,y,y,y,move(40,0,0),move(20,0,0),move(10,0,0),move(0,0,-40),grip(0))
  if(task==='insert')list.push(y,y,y,move(0,0,-20),move(0,0,-5),move(0,0,-5),grip(0))
  if(task==='gentle'&&robot==='sharpa')list.push(grip(50))
  return list.concat(Array(6).fill(wait))
}
const sum=v=>v.reduce((a,b)=>a+b,0)
function samples(touch,n) {
  const {raw_pressure:raw,pressure:response}=touch
  assert.equal(raw.length,n)
  assert.equal(response.length,n)
  assert.ok(raw.every(x=>x>=0 && x<=1))
  assert.ok(response.every(x=>Number.isFinite(x)&&x>=0))
  assert.ok(Math.abs(sum(raw)-sum(response))<1e-4)
}
function execute(sim,cmd) {
  sim.plan(cmd)
  assert.throws(()=>sim.plan(wait),/closed/)
  assert.throws(()=>sim.finish(),/closed/)
  while(sim.busy)sim.advance(20)
  return sim.frame()
}
function prompts(settings,cfg) {
  const zh=promptText({...settings,zh:true},cfg)
  const en=promptText({...settings,zh:false},cfg)
  assert.ok(!/[\u3400-\u9fff]/u.test(en))
  if(settings.task==='probes'){
    assert.ok(en.includes('unscored')&&zh.includes('不计分'))
  } else {
    assert.ok(en.includes('Skydive')&&zh.includes('Skydive'))
    assert.ok(zh.includes('结束并验收')&&en.includes('Finish'))
    assert.ok(en.includes(cfg.joints.length+' angles'))
    assert.equal(zh.includes('仅视觉'),settings.mode==='vision')
    assert.equal(en.includes('Vision only'),settings.mode==='vision')
  }
}
let passes=0, idle=0
const signatures=new Map()
function checkDesk(sim,model,task,mode) {
  const robot=sim.cfg.robot, variant=model==='mx'?'MX':'MT'
  const {cfg,ranges}=sim
  const key=[model,task,mode].join('/')
  const first=sim.reset(task,mode,variant)
  assert.ok(!first.score.achieved)
  assert.equal(sim.finish().score,0)
  idle++
  assert.throws(()=>sim.plan(wait),/closed/)
  assert.throws(()=>sim.finish(),/closed/)
  const initial=sim.reset(task,mode,variant)
  assert.deepEqual(initial.measured,first.measured)
  assert.equal(initial.target.length,robot==='revo'?21:22)
  assert.ok(initial.target.every((v,i)=>v>=ranges[i][0]&&v<=ranges[i][1]))
  assert.throws(()=>sim.plan({type:'angles',deg:[1,2]}),/vector/)
  assert.throws(()=>sim.plan({type:'angles',deg:ranges.map(r=>r[1]+1)}),/range/)
  if(task!=='pose')assert.throws(()=>sim.plan(move(0,0,50)),/range/)
  prompts({robot,variant,task,mode},{...cfg,ranges})
  const frames=[]
  for(const cmd of controls(robot,task)){
    const frame=execute(sim,cmd)
    if(mode==='vision')assert.ok(!('touch' in frame))
    else {
      assert.equal(frame.touch.force.length,5)
      assert.ok(frame.touch.axes.every(v=>v.length===6&&v.every(Number.isFinite)))
      if(robot==='revo')samples(frame.touch,variant==='MT'?519:387)
      else assert.ok(frame.touch.fingers.every(f=>f.map.length===900 && f.depth>=0 && f.speed>=0))
    }
    frames.push([frame.ms,frame.distance,frame.measured,frame.score])
    if(frame.score.achieved||frame.score.outcome!=='running')break
  }
  // Vision and tactile feedback must yield the same dynamics. MT and MX
  // share the same mechanism. Only their sampling layouts change.
  const tag=robot+'/'+task
  if(signatures.has(tag))assert.deepEqual(frames,signatures.get(tag),key)
  else signatures.set(tag,frames)
  assert.equal(sim.finish().score,100,key)
  assert.throws(()=>sim.plan(wait),/closed/)
  passes++
  console.log(key,sim.steps+' actions',sim.ms+' ms','100/100')
}
for (const robot of ['revo','sharpa']) {
  for(const peg of [false,true]){
    const sim=new Rig(mj,read(robot+(peg?'-peg':'-cups')),layout)
    try {
      for (const model of models.filter(id=>(id==='sharpa')===(robot==='sharpa')))
        for (const task of tasks.filter(t=>(t==='insert')===peg))
          for(const mode of ['touch','vision'])checkDesk(sim,model,task,mode)
      if(!peg) {
        // A lifted cup alone cannot pass the force-limited exercise.
        sim.reset('gentle')
        const start=robot==='revo'?100:80
        for(const cmd of [grip(start),z,z,wait,wait,wait])execute(sim,cmd)
        const high=sim.frame()
        assert.ok(high.score.height>=60)
        assert.ok(Math.max(...high.touch.force)>6)
        assert.equal(sim.finish().score,0)
        sim.reset('lift')
        for(const cmd of [z,z,wait,wait])execute(sim,cmd)
        assert.equal(sim.finish().score,0)
      }
    } finally {sim.dispose()}
  }
}
assert.equal(passes,30)
assert.equal(idle,30)
assert.equal(duration,41)
assert.equal(Math.round((1.8+sum(phases.map(([,a,b])=>a+b)))*10),410)
for(const [variant,n] of [['MT',519],['MX',387]]) {
  const s=new Sweep(mj,read('revo-probes'),layout[variant])
  try {
    prompts({robot:'revo',variant,mode:'touch',task:'probes'},{})
    for(const regions of s.projection){
      const ids=regions.flatMap(r=>r.ids)
      assert.equal(new Set(ids).size,n)
      assert.equal(ids.length,n)
      assert.equal(regions.length,16)
      assert.ok(regions.every(r=>r.ids.length===r.stop-r.start&&r.xy.flat().every(Number.isFinite)))
    }
    const expected=s.frame(2.93)
    for (const time of [0,2.93,7.7,12.6,17,21,24.6,32.6,41]) {
      const {hands}=s.frame(time)
      assert.equal(hands.length,2)
      for(const [i,h] of hands.entries()){
        samples(h,n)
        assert.ok(h.applied.every(v=>Math.hypot(...v)<=3.00001))
        assert.ok(h.axes.flat().every(Number.isFinite))
        assert.equal(h.loads.length,5)
        if(time===0||time===41){
          assert.equal(sum(h.loads),0)
          assert.equal(sum(h.pressure),0)
        }
        if(time===2.93){
          assert.ok(h.loads.every(x=>x>.01)&&h.force.every(x=>x>.01))
          assert.ok(h.axes.every(x=>Math.hypot(...x.slice(0,3))>.01))
          assert.ok(h.patches.every(p=>p.length>0))
        }
        if(time===32.6){
          const palm=s.projection[i].find(r=>r.region==='palm')
          assert.ok(sum(h.pressure.subarray(palm.start,palm.stop))>0)
          assert.equal(sum(h.force),0)
        }
      }
    }
    assert.deepEqual(s.frame(2.93),expected)
    console.log(variant,n,'samples per hand, ten probes, sweep and seek OK')
  } finally {s.dispose()}
}
console.log('Verified',passes,'scored combinations and',idle,'idle controls')
