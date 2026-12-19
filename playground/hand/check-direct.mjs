// Validate every direct-control profile with one active hand per edit.
// An optional trace directory exercises full tasks with grouped and individual
// axis drags. No test in this file invokes Skydive.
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
import {geometry} from '../../web/blog/roboui/hand/tacdive-motion.js'
import {axes,digits,digitIndices,jogAmount,jog,directRect} from '../../web/blog/roboui/hand/direct-motion.js'
const base=new URL('../../web/blog/roboui/hand/media/',import.meta.url)
const file=name=>gunzipSync(readFileSync(new URL(name+'.gz',base)))
const read=id=>JSON.parse(file(id+'.json'))
const wasmBinary=file('mujoco.wasm'),layout=read('revo-layout')
assert.equal(jogAmount('X',0,1),2)
assert.equal(jogAmount('Rx',0,-1),-1)
assert.equal(jogAmount('Thumb',-30,1),-15)
assert.equal(jogAmount('Z',110,-1),55)
assert.equal(jogAmount('Y',-1,1),2)
assert.equal(jogAmount('Rz',4,-1),1)
assert.throws(()=>jogAmount('fake',0,-1))
for(const w of [310,358,932,1250,1423]){
  const h=337
  const rect=[0,1,2,3].map(i=>directRect(i,w,h,false,false))
  assert.ok(rect.every(([x,y,d,b])=>x>=0&&y>=0&&d>0&&b>0&&x+d<=w&&y+b<=h))
  for(const [j,[x,y,d,b]] of rect.entries())for(const [i,[a,c,e,f]] of rect.entries())if(i<j)
    assert.ok(x>=a+e||a>=x+d||y>=c+f||c>=y+b)
  assert.equal(directRect(2,w,h,false,true),null)
  assert.deepEqual(directRect(1,w,h,true,false),[0,0,w,h])
}
const dz=(s,i)=>[...s.offset,...s.rotation][i]
const check=(a,b)=>assert.ok(a.length===b.length&&a.every((v,i)=>Math.abs(v-b[i])<1e-4),JSON.stringify({a,b}))
const errors=[]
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
          const p=promptText({task,robot,zh,mode,variant,leftOnly,team,wrist:'direct'},details)
          assert.ok(p.includes('Direct Control')&&p.includes('RevoBench')&&p.includes('0.25°'))
          assert.equal(p.includes(zh?'查看每指对物体':'Select Tactile for each'),mode==='touch')
          assert.ok(!/GraspDock|TacDive|Grip drives|Whole-degree|finger sliders|整手滑杆|整度输入|undefined/.test(p))
          if(!zh)assert.doesNotMatch(p,/[\u4E00-\u9FFF]/)
          prompts++
        }
        for(const hand of cfg.pair?['left','right','both']:['both']){
          for(const key of [...axes,...digits]){
            const a=jog(s,details,hand,key,jogAmount(key,0,1))
            assert.equal(a.hand??'both',hand)
            if(a.type==='angles'){
              const ids=digitIndices(cfg.joints,key)
              const face=hand==='left'?s.left:s
              const changed=face.target.flatMap((v,i)=>Math.abs(a.deg[i]-v)>1e-5?[i]:[])
              assert.ok(changed.length&&changed.every(i=>ids.includes(i)))
              assert.equal(!!a.leftDeg,!!s.left&&hand==='both')
            }else{
              assert.equal(a.type,'wrist')
              const i=axes.indexOf(key)
              assert.equal(dz({offset:a.mm,rotation:a.deg},i),dz(hand==='left'?s.left:s,i)+(i<3?2:1))
            }
          }
        }
        const pending=jog(s,details,'both','X',2)
        const together=jog(s,details,'both','Y',-2,pending)
        assert.deepEqual(together.adjustments,[['X',2],['Y',-2]])
        check(together.mm,[s.offset[0]+2,s.offset[1]-2,s.offset[2]])
        check(pending.mm,[s.offset[0]+2,s.offset[1],s.offset[2]])
        assert.throws(()=>jog(s,details,'both','Thumb',2,pending),/incompatible/)
        if(cfg.pair)assert.throws(()=>jog(s,details,'left','Z',2,pending),/incompatible/)
        assert.throws(()=>jog(s,details,'both','Z',2000),/reach/)
        assert.throws(()=>jog(s,details,'both','Z',NaN),/range/)
        assert.throws(()=>jog(s,details,'both','Z',0),/range/)
        assert.equal(r.finish().score,0)
        s=r.reset(task,mode,variant)
        const act=a=>{
          const initial=a.hand==='left'?s.left:s
          r.plan(a)
          while(r.busy)r.advance(20)
          const f=r.frame()
          if(a.hand==='left')check(f.target,s.target)
          if(a.hand==='right')check(f.left.target,s.left.target)
          if(a.type==='wrist')check((a.hand==='left'?f.left:f).target,initial.target)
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
        const steps=list||[
          ...['Thumb','Index','X','Rx'].map(key=>({type:'check',key,hand:cfg.pair?(key==='X'||key==='Thumb'?'left':'right'):'both'})),
          {type:'wait'}]
        for(const raw of steps){
          if(s.score.outcome!=='running')break
          const hand=raw.hand||'both',side=hand==='left'
          if(raw.type==='check')act(jog(s,details,hand,raw.key,jogAmount(raw.key,0,1)))
          else if(raw.type==='wrist'){
            const goal=[...raw.mm,...raw.deg]
            const order=(goal[2]>dz(side?s.left:s,2)?[2,0,1,3,4,5]:[0,1,3,4,5,2])
            let next=null
            for(const i of order){
              const dx=goal[i]-dz(side?s.left:s,i)
              if(Math.abs(dx)>1e-5)next=jog(s,details,hand,axes[i],dx,next)
            }
            assert.ok(next,JSON.stringify({task,raw}))
            check(next.mm,raw.mm)
            check(next.deg,raw.deg)
            act(next)
          }else{
            assert.ok(['grip','wait'].includes(raw.type))
            act({type:raw.type,...(raw.type==='grip'?{percent:raw.percent}:{}),...(raw.hand?{hand:raw.hand}:{}),via:'direct'})
          }
        }
        const score=r.finish().score
        if(list){
          if(score===100)passes++
          else errors.push([task,tag,robot,variant,mode,s.steps,s.score.outcome])
        }else assert.equal(score,0)
        combos++
      }
      console.log(robot,tag+task,combos,prompts,controls,passes)
    }finally{r.dispose()}
  }
}
assert.equal(combos,profiles.length*(filter?filter==='revo'?4:2:6))
assert.equal(prompts,2*combos)
console.log('Direct Control',JSON.stringify({combos,prompts,controls,passes,errors}))
assert.deepEqual(errors,[])
