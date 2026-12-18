// One seeded Gymnasium episode per hand task. Replay every control frame
// through the actual browser solver, including native failures and timeouts.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import init from '../../../web/blog/roboui/hand/media/mujoco.js'
import {loadModel} from '../../../web/blog/roboui/hand/benchmarks/engine.js'
import {Myo,activate} from '../../../web/blog/roboui/hand/benchmarks/myo/kernel.js'
const dir=new URL('../../../web/blog/roboui/hand/media/',import.meta.url)
const base=process.env.MYO_TEST_ROOT
const file=(name,root=dir)=>gunzipSync(readFileSync(new URL(name+'.gz',root)))
const bytes=name=>file(base?'build/myo-'+name:'benchmarks/myo-'+name,base?new URL('file://'+base+'/'):dir)
const read=id=>JSON.parse(bytes(id+'.json'))
const gold=JSON.parse(file(base?'ref/myo-native.json':'fixtures/myo-native.json',base?new URL('file://'+base+'/'):import.meta.url))
const index=read('catalog')
const visuals=read('visuals')
const excitations=read('excitation')
const mj=await init({wasmBinary:file('mujoco.wasm')})
let worst=[0,0,0,0],hits=0,frames=0
const bounds=(a,b)=>Math.max(...Array.from(a,(v,i)=>Math.abs(v-b[i])))
assert.equal(Object.keys(index).length,24)
assert.ok(activate(-1)>0&&activate(1)<1)
for(const [id,item] of Object.entries(index)){
  const cfg=read(id),trace=gold[id]
  assert.equal(cfg.native,item.native)
  assert.equal(cfg.model,'myo-'+id)
  assert.equal(cfg.controls.length,39)
  for(const p of cfg.shapes)if(p.mesh)assert.ok(visuals[p.mesh])
  const e=new Myo(mj,loadModel(mj,bytes(id+'.mjb')),cfg,excitations,cfg.contact)
  try{
    const initial=e.snapshot()
    assert.equal(initial.paths.length,39)
    assert.ok(initial.paths.every(p=>p.length>=6&&p.every(Number.isFinite)))
    assert.equal(initial.loads!==undefined,cfg.contact)
    for(const invalid of [[1],new Array(39).fill(NaN),new Array(39).fill(1.01),new Array(39).fill(-1.2)]){
      assert.throws(()=>e.frame(invalid),/39 controls/)
      assert.equal(e.count,0)
    }
    let max=0
    for(const [i,t] of trace.entries()){
      const v=Array.from({length:39},(_,j)=>((i*37+j*71+i*j*13)%501-200)/1000)
      const p=e.frame(v)
      assert.equal(p.solved,t.solved,id+' solved '+i)
      assert.equal(p.done,t.done,id+' termination '+i)
      assert.equal(p.truncated,t.truncated,id+' time limit '+i)
      const err=[Math.abs(p.reward-t.reward),Math.abs(p.sparse-t.sparse),bounds(e.d.qpos,t.q),bounds(e.d.act,t.a)]
      assert.ok(err.every(Number.isFinite))
      worst=err.map((v,i)=>Math.max(v,worst[i]))
      max=Math.max(max,...err)
      if(cfg.contact)assert.ok(e.sense().every(x=>x>=0&&Number.isFinite(x)))
      frames++
      hits+=Number(p.solved)
    }
    assert.equal(e.count,trace.length)
    assert.equal(e.stopped,true)
    assert.throws(()=>e.frame(new Array(39).fill(0)),/ended/)
    assert.equal(e.ever,trace.filter(x=>x.solved).length)
    assert.equal(e.first,trace.findIndex(x=>x.solved)+1||null)
    e.reset()
    assert.deepEqual(e.snapshot().qpos,initial.qpos)
    assert.equal(e.stopped,false)
    assert.equal(e.first,null)
    // Finger joints and key angle are radians. Small contact drift accumulates
    // over 200 KeyTurn frames. Keep all solved/termination checks exact.
    assert.ok(max<(cfg.family==='KeyTurn'?5e-4:1e-4),id+' numeric error '+max)
    console.log(id,trace.length,max)
  }finally{e.dispose()}
}
console.log({worst,hits,frames})
assert.ok(worst[3]<1e-8)
const positive=JSON.parse(file(base?'ref/myo-positive.json':'fixtures/myo-positive.json',base?new URL('file://'+base+'/'):import.meta.url))
assert.deepEqual(Object.keys(positive).sort(),Object.keys(index).sort())
let n=0,matched=0
for(const [id,{controls,trace}] of Object.entries(positive)){
  const cfg=read(id)
  const e=new Myo(mj,loadModel(mj,bytes(id+'.mjb')),cfg,excitations)
  let err=0,bad=0
  try{
    assert.equal(trace.length,controls.length)
    assert.ok(trace.some(v=>v.solved))
    for(const [i,x] of controls.entries()){
      if(e.stopped){bad++;break}
      assert.ok(x.every(v=>Math.abs(v-Math.round(v*100)/100)<1e-12))
      const state=e.frame(x)
      const t=trace[i]
      if(state.solved!==t.solved||state.done!==t.done||state.truncated!==t.truncated)bad++
      err=Math.max(err,Math.abs(state.reward-t.reward),bounds(e.d.qpos,t.q))
      n++
    }
    assert.ok(err<1e-4,id+' trajectory mismatch')
    assert.equal(e.ever,trace.filter(v=>v.solved).length)
    assert.equal(e.first,trace.findIndex(v=>v.solved)+1)
    if(!bad&&e.ever)matched++
    console.log('positive',id,e.count,e.ever,err,bad)
  }finally{e.dispose()}
}
console.log({n,matched})
assert.equal(matched,Object.keys(positive).length)
import {muscles,sections,groups,edit,level,choose,title,goal,prompt,modes} from '../../../web/blog/roboui/hand/benchmarks/myo/controls.js'
assert.equal(groups.length,16)
const channels=Array.from({length:39},(_,i)=>i)
assert.deepEqual(groups.flatMap(x=>[...x[2],...x[3]]).sort((a,b)=>a-b),channels)
assert.deepEqual(sections.flatMap(x=>x[2]).sort((a,b)=>a-b),channels)
for(const i of groups.keys()){
  const a=Array(39).fill(0)
  const b=edit(a,i,-.38)
  assert.notEqual(a,b)
  assert.ok(a.every(x=>!x))
  assert.deepEqual(level(b,i),{n:-.38,mixed:false})
  for(const [j,g] of groups.entries()){
    const y=j===i?-.38:0
    for(const p of g[2])assert.ok(b[p]===-y)
    for(const p of g[3])assert.ok(b[p]===y)
  }
  for(const bad of [-2,1.001,NaN,Infinity])assert.throws(()=>edit(a,i,bad))
}
const mixed=Array(39).fill(0);mixed[1]=.2
assert.equal(level(mixed,0).mixed,true)
assert.deepEqual(choose(new URLSearchParams('task=bad&wrist=bad&mode=touch'),index),
  {task:'reach-fixed',zh:false,wrist:'synergy',mode:'vision'})
let copies=0
for(const [id,item] of Object.entries(index)){
  const cfg=read(id)
  assert.deepEqual(cfg.controls.map(k=>k.replace(/_r$/,'')),muscles)
  for(const wrist of Object.keys(modes))for(const zh of [true,false])for(const mode of ['touch','vision']){
    const answer=choose(new URLSearchParams({task:id,wrist,lang:zh?'zh':'en',mode}),index)
    if(mode==='touch'&&!cfg.contact){
      assert.equal(answer.mode,'vision')
      continue
    }
    assert.deepEqual(answer,{task:id,wrist,zh,mode})
    const text=prompt(cfg,answer)
    assert.ok(!text.includes('undefined')&&text.includes(cfg.native))
    assert.ok(title(item,zh).length>3&&text.includes(goal(cfg,zh)))
    assert.equal(/[\u3400-\u9fff]/.test(text),zh)
    assert.ok(text.includes(modes[wrist][+zh]))
    assert.equal(text.includes(zh?'法向接触力':'normal contact'),mode==='touch')
    copies++
  }
}
assert.equal(copies,136)
console.log('Verified',copies,'localized prompts and 39 direct inputs in 16 groups')
