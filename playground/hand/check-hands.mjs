// Independent commands never change the opposite side's controller targets.
// Its measured angles may change under gravity or load.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import init from '../../web/blog/roboui/hand/media/mujoco.js'
import {Rig} from '../../web/blog/roboui/hand/engine.js'
import {fixture} from '../../web/blog/roboui/hand/revo-fixtures.js'
import {promptText} from '../../web/blog/roboui/hand/tasks.js'

const base=new URL('../../web/blog/roboui/hand/media/',import.meta.url)
const file=name=>gunzipSync(readFileSync(new URL(name+'.gz',base)))
const read=id=>JSON.parse(file(id+'.json'))
const wasmBinary=file('mujoco.wasm')
const layout=read('revo-layout')
const wait={type:'wait'}
const grip=(percent,hand)=>({type:'grip',percent,...(hand?{hand}:{})})
const wrist=(x,y,z,turn=0,hand)=>({type:'wrist',mm:[x,y,z],deg:[0,0,turn],...(hand?{hand}:{})})
let count=0,passed=0
for(const robot of ['sharpa','revo'])for(const task of ['tray_carry','lift_carton','carry_dutch_oven','rotate_knob']){
  const mj=await init({wasmBinary})
  const rig=new Rig(mj,fixture(read(robot+'-cups'),task),layout)
  const {cfg}=rig
  const first=robot==='revo'?0:5, span=robot==='revo'?27:29
  const side=hand=>rig.target.slice(first+span*Number(hand==='left'),first+span*(1+Number(hand==='left')))
  const execute=a=>{
    const other=a.hand==='left'?'right':'left'
    const saved=side(other)
    rig.plan(a)
    if(a.hand)assert.deepEqual(side(other),saved)
    while(rig.busy)rig.advance(100)
    const f=rig.frame()
    assert.ok(rig.d.qpos.every(Number.isFinite))
    assert.ok(f.left.wrist_mm.every(Number.isFinite))
    assert.ok(f.left.measured.every(Number.isFinite))
    count++
    return f
  }
  const reject=a=>{
    const old=rig.frame(),target=rig.target.slice()
    assert.throws(()=>rig.plan(a),/hand|vector|range|reach/)
    assert.deepEqual(rig.target,target)
    assert.deepEqual(rig.frame(),old)
  }
  try{
    const start=rig.reset(task,'vision','MT')
    if(!cfg.pair){
      assert.equal(start.left,undefined)
      reject(grip(10,'left'))
      reject(wrist(0,0,10,0,'right'))
      continue
    }
    const details={joints:cfg.joints,ranges:rig.ranges,bounds:rig.bounds,fixture:cfg.fixture,freeKind:cfg.free.kind}
    for(const zh of [true,false]){
      const prompt=promptText({robot,task,zh,mode:'touch',variant:'MT',wrist:'dock'},details)
      assert.ok(prompt.includes(zh?'左手':'Select Left or Right'))
    }
    assert.deepEqual(start.target,start.left.target)
    reject(grip(50,'invalid'))
    reject({...wait,hand:'left'})
    reject({...grip(0),leftDeg:[1]})
    reject({type:'angles',deg:start.target,leftDeg:[1]})
    reject(wrist(10000,0,0,0,'left'))
    const left=execute(wrist(0,1,5,1,'left'))
    assert.deepEqual(left.offset,start.offset)
    assert.deepEqual(left.left.offset,[0,1,5])
    const right=execute(wrist(0,0,2,0,'right'))
    assert.deepEqual(right.left.rotation,[0,0,1])
    assert.deepEqual(right.left.offset,left.left.offset)
    const linked=execute(wrist(3,0,8))
    assert.deepEqual(linked.left.offset,[3,1,11])
    assert.deepEqual(linked.offset,[3,0,8])
    assert.deepEqual(linked.left.rotation,[0,0,1])
    reject(wrist(0,0,rig.bounds[2][1]))
    const closed=execute(grip(28,'left'))
    assert.notDeepEqual(closed.left.target,closed.target)
    const tighter=execute(grip(49,'right'))
    assert.deepEqual(tighter.left.target,closed.left.target)
    assert.notDeepEqual(tighter.target,tighter.left.target)
    execute({type:'angles',hand:'right',deg:start.target})
    const release=execute({type:'angles',hand:'left',deg:start.left.target})
    assert.deepEqual(release.target,release.left.target)
    const split=execute({type:'angles',deg:tighter.target,leftDeg:tighter.left.target})
    assert.deepEqual(split.target,tighter.target)
    assert.deepEqual(split.left.target,tighter.left.target)
    assert.equal(split.touch,undefined)
    for(const mode of ['touch','vision'])for(const variant of robot==='sharpa'?['MT']:['MT','MX']){
      const init=rig.reset(task,mode,variant)
      assert.deepEqual(init.offset,init.left.offset)
      assert.deepEqual(init.rotation,init.left.rotation)
      assert.deepEqual(init.target,init.left.target)
      const p=task==='lift_carton'?(robot==='sharpa'?50:43):80
      const plan=[grip(p,'left'),grip(p,'right'),wait,wrist(0,0,98),wait,wrist(140,0,98),
        wrist(140,0,12),wrist(140,0,0),wait,grip(0,'right'),grip(0,'left'),wait,wait]
      let end
      for(const a of plan){
        end=execute(a)
        assert.equal(!!end.touch?.leftLoad,mode==='touch')
        if(end.score.outcome!=='running')break
      }
      console.log(robot,task,mode,variant,end.score.outcome,end.score.phase,end.score.offset)
      if(end.score.outcome==='success')passed++
    }
  }finally{rig.dispose()}
}
console.log({count,passed})
assert.equal(passed,18)
