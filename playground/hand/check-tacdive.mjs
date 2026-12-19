// UI math, hand isolation, and optional full replays of recorded fixture
// actions through the numeric pose editor. No agent scores come from this.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import init from '../../web/blog/roboui/hand/media/mujoco.js'
import {Rig} from '../../web/blog/roboui/hand/engine.js'
import {fixture,fixtureIds} from '../../web/blog/roboui/hand/revo-fixtures.js'
import {teamTasks,leftTasks} from '../../web/blog/roboui/hand/revo-stations.js'
import {promptText} from '../../web/blog/roboui/hand/tasks.js'
import {mountViews} from '../../web/blog/roboui/hand/dock-views.js'
import {calibrate} from '../../web/blog/roboui/hand/dock-motion.js'
import {quat,angles,nudge,delta,command,readPose,targetPose,hover,geometry,nextClosure} from '../../web/blog/roboui/hand/tacdive-motion.js'

const side=(hand,percent,contact=false)=>({hand,percent,contact})
assert.deepEqual(nextClosure([side('both',96)],10), {hand:'both',percent:100})
assert.deepEqual(nextClosure([side('right',10),side('left',10)],5), {hand:'both',percent:15})
assert.deepEqual(nextClosure([side('right',10),side('left',80)],5), {hand:'right',percent:15})
assert.deepEqual(nextClosure([side('right',10,true),side('left',10)],5), {hand:'left',percent:15})
assert.equal(nextClosure([side('right',80,true),side('left',100)],5),null)
const base=new URL('../../web/blog/roboui/hand/media/',import.meta.url)
const file=name=>gunzipSync(readFileSync(new URL(name+'.gz',base)))
const read=id=>JSON.parse(file(id+'.json'))
const wasmBinary=file('mujoco.wasm'),layout=read('revo-layout')
const zero={offset:[0,0,0],rotation:[0,0,0]}
const yaw={offset:[1,0,0],rotation:[0,0,90]}
const check=(a,b)=>assert.ok(a.length===b.length&&a.every((v,i)=>Math.abs(v-b[i])<1e-5),JSON.stringify({a,b}))
for(const rx of [-115,-50,0,17,55,115])for(const ry of [-55,0,55])for(const rz of [-135,-31,0,120]){
  const q=quat([rx,ry,rz])
  check(angles(q),[rx,ry,rz])
  check(angles(q.map(x=>-x)),[rx,ry,rz])
}
check(nudge(yaw,0,2).mm,[3,0,0])
check(nudge(yaw,3,15).deg,[15,0,90])
check(delta(yaw,[2,0,0,0,0,0],'tool').mm,[1,2,0])
check(delta(yaw,[0,0,0,0,0,.5],'world').mm,[Math.cos(.5),Math.sin(.5),0])
assert.throws(()=>delta(zero,[1,0,0,0,0,.01],'tool'),/small/)
assert.throws(()=>delta(zero,[101,0,0,0,0,0],'tool'),/range/)
assert.throws(()=>delta(zero,[0,0,0,.501,0,0],'world'),/range/)
assert.throws(()=>delta(zero,[NaN,0,0,0,0,0],'world'),/range/)
assert.throws(()=>angles([0,0,0,0]),/quaternion/)
assert.throws(()=>angles([1,0,0]),/range/)
const pad=Array.from({length:6},()=>[-100,100])
const pair={...zero,left:{...zero,offset:[99,0,0]}}
assert.throws(()=>command(nudge(zero,0,2),pair,pad,'both','quick'),/reach/)
assert.throws(()=>command(nudge(zero,0,2),zero,pad,'left','quick'),/hand/)
assert.throws(()=>hover({},pair,[0,0,0],'both'),/single/)
const [archive,filter]=process.argv.slice(2)
let combos=0,prompts=0,controls=0,passes=0
const profiles=[...fixtureIds.map(v=>[v,'']),...leftTasks.map(v=>[v,'left_']),...teamTasks.map(v=>[v,'team_'])]
for(const robot of ['sharpa','revo']){
  if(filter&&robot!==filter)continue
  for(const [task,tag] of profiles){
    const leftOnly=tag==='left_',team=tag==='team_'
    const mj=await init({wasmBinary})
    const r=new Rig(mj,fixture(read(robot+'-cups'),task,team,leftOnly),layout)
    const {cfg}=r,tool=geometry(cfg)
    const list=archive?JSON.parse(readFileSync(join(archive,task+'_'+tag+robot+'.json'),'utf8')).controls:null
    try{
      for(const variant of robot==='sharpa'?['MT']:['MT','MX'])for(const mode of ['touch','vision']){
        let s=r.reset(task,mode,variant)
        const dock={...calibrate(cfg),views:mountViews(s,cfg),tool}
        const details={joints:cfg.joints,ranges:r.ranges,bounds:r.bounds,dock,fixture:task,freeKind:cfg.free?.kind,leftOnly,team}
        for(const zh of [false,true]){
          const p=promptText({task,robot,zh,mode,variant,leftOnly,team,wrist:'tacdive'},details)
          assert.ok(p.includes('TacDive')&&p.includes('RevoBench')&&p.includes('WXYZ'))
          assert.equal(p.includes(zh?'自动闭合':'Auto close'),mode==='touch')
          assert.ok(!/GraspDock|Grip drives|Whole-degree|finger sliders|整手滑杆|整度输入|undefined/.test(p))
          if(!zh)assert.doesNotMatch(p,/[\u4E00-\u9FFF]/)
          prompts++
        }
        for(const left of cfg.pair?[false,true]:[false]){
          const state=left?s.left:s
          for(const ref of ['control','guide','wrist'])for(const rotation of [[0,0,0],[16,-12,35]]){
            const a={...state,rotation}
            const p=readPose(tool,a,ref,left)
            const back=targetPose(tool,p,ref,left)
            check(back.mm,state.offset)
            check(back.deg,rotation)
          }
          const point=readPose(tool,state,'guide',left).slice(0,3)
          const path=hover(tool,s,[point[0]+2,point[1],point[2]],left?'left':cfg.pair?'right':'both')
          assert.equal(path.length,2)
          check(path.at(-1).mm,state.offset.map((v,i)=>v+[2,0,40][i]))
        }
        assert.equal(r.finish().score,0)
        s=r.reset(task,mode,variant)
        // Without an external trace, exercise Grip, Pose and Hold on every profile.
        const steps=list||[{type:'grip',percent:5,...(cfg.pair?{hand:'left'}:{})},
          {type:'wrist',mm:s.offset.map((v,i)=>v+(i===0?2:0)),deg:s.rotation},{type:'wait'}]
        for(const raw of steps){
          const hand=raw.hand||'both',side=hand==='left',initial=side?s.left:s
          let a={...raw,via:'tacdive'}
          if(a.type==='wrist'){
            const input=[...a.mm,...quat(a.deg)].map(v=>Number(v.toFixed(9)))
            a=command(targetPose(tool,input,'control',side),s,r.bounds,hand,'pose')
            check(a.mm,raw.mm);check(a.deg,raw.deg)
          }else if(a.type==='grip')assert.ok(a.percent>=0&&a.percent<=100)
          else assert.equal(a.type,'wait')
          r.plan(a)
          while(r.busy)r.advance(20)
          const f=r.frame()
          if(side)check(f.target,s.target)
          if(hand==='right')check(f.left.target,s.left.target)
          if(a.type==='wrist')check((side?f.left:f).target,initial.target)
          assert.equal(!!f.touch,mode==='touch')
          if(f.touch){
            assert.deepEqual(f.touch.digitLoad,r.contact.objectLoad)
            if(cfg.pair)assert.deepEqual(f.touch.leftLoad,r.contact.leftLoad)
          }
          assert.equal(f.steps,s.steps+1)
          assert.ok(r.d.qpos.every(Number.isFinite))
          controls++
          s=f
        }
        const score=r.finish().score
        if(list){assert.equal(score,100,task+' '+robot+' '+mode+' '+variant);passes++}
        else assert.equal(score,0)
        combos++
      }
      console.log(robot,tag+task,combos,prompts,controls,passes)
    }finally{r.dispose()}
  }
}
assert.equal(combos,profiles.length*(filter?filter==='revo'?4:2:6))
assert.equal(prompts,2*combos)
console.log('TacDive',JSON.stringify({combos,prompts,controls,passes}))
