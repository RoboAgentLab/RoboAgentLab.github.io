// Test actual Hand Console commands separately from Skydive and author scores.
// An optional directory of wrist trajectories tests immediate or combined axis jogs.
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
import {consoleRig} from '../../web/blog/roboui/hand/console-rig.js'
import {jogs,jog,grasps,consoleAction} from '../../web/blog/roboui/hand/console-poses.js'
const base=new URL('../../web/blog/roboui/hand/media/',import.meta.url)
const file=name=>gunzipSync(readFileSync(new URL(name+'.gz',base)))
const read=id=>JSON.parse(file(id+'.json'))
const wasmBinary=file('mujoco.wasm'),layout=read('revo-layout')
const [archive,filter]=process.argv.slice(2)
const check=(a,b)=>assert.ok(a.length===b.length&&a.every((v,i)=>Math.abs(v-b[i])<1e-4),JSON.stringify({a,b}))
const failures=[]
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
          const p=promptText({task,robot,zh,mode,variant,leftOnly,team,wrist:'workbench'},details)
          assert.ok(p.includes('Hand Console')&&p.includes('RevoBench')&&p.includes('I/K'))
          assert.equal(p.includes(zh?'各指的模拟':'each digit’s simulated'),mode==='touch')
          assert.ok(!/GraspDock|TacDive|Grip drives|Whole-degree|finger sliders|整手滑杆|整度输入|undefined/.test(p))
          prompts++
        }
        const tree=consoleRig(r)
        assert.equal(Object.keys(tree).length,cfg.pair?2:1)
        const catalog=grasps(details)
        assert.equal(new Set(catalog.map(row=>row.id)).size,39)
        assert.deepEqual(['basic','power','precision','hybrid'].map(group=>catalog.filter(p=>p.category===group).length),[6,15,12,6])
        for(const {deg} of catalog){
          assert.equal(deg.length,r.ranges.length)
          assert.ok(deg.every((x,n)=>x>=r.ranges[n][0]&&x<=r.ranges[n][1]))
        }
        for(const hand of cfg.pair?['left','right','both']:['both']){
          for(const [,,letter,i,sign] of jogs){
            const frame=hand==='left'?s.left:s
            const start=[...frame.offset,...frame.rotation]
            const run=()=>jog(letter,1,1,s,details,hand)
            if(i<3&&Math.abs(start[i]+sign-Math.min(r.bounds[i][1],Math.max(r.bounds[i][0],start[i]+sign)))>1e-4){
              assert.throws(run,/reach/)
              continue
            }
            const command=run()
            assert.equal(command.type,'wrist')
            if(start.slice(3).every(x=>x===0)||i<3){
              check([...command.mm,...command.deg],start.map((v,k)=>v+(k===i?sign:0)))
            }
          }
        }
        assert.throws(()=>jog('!',1,1,s,details,'both'))
        assert.throws(()=>jog('I',1,0,s,details,'both'))
        const dispatch=(a,hand='both')=>act(consoleAction(a,hand,!!cfg.pair))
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
        if(!list){
          const first=cfg.pair?'left':'both'
          dispatch({type:'angles',deg:catalog[1].deg},first)
          check((cfg.pair?s.left:s).target,catalog[1].deg)
          if(s.score.outcome==='running')dispatch(jog('Q',1,1,s,details,first),first)
          assert.equal(r.finish().score,0)
        }else{
          for(const raw of list){
            if(s.score.outcome!=='running')break
            const hand=raw.hand||'both'
            if(raw.type==='wrist'){
              const goal=[...raw.mm,...raw.deg]
              let pending=null
              const now=()=>{const v=hand==='left'?s.left:s;return pending?[...pending.mm,...pending.deg]:[...v.offset,...v.rotation]}
              for(const i of goal[2]>now()[2]?[2,0,1,3,4,5]:[0,1,3,4,5,2]){
                let distance=goal[i]-now()[i]
                while(Math.abs(distance)>.0001&&s.score.outcome==='running'){
                  const k=jogs.find(j=>j[3]===i&&j[4]===Math.sign(distance))
                  const amount=Math.min(180,Math.abs(distance))
                  pending=jog(k[2],amount,amount,s,details,hand,pending)
                  const next=goal[i]-now()[i]
                  assert.ok(Math.abs(next)<Math.abs(distance))
                  distance=next
                }
              }
              check(now(),goal)
              assert.ok(pending)
              dispatch(pending,hand)
            }else{
              assert.ok(['grip','wait'].includes(raw.type))
              dispatch(raw,hand)
            }
          }
          const score=r.finish().score
          if(score===100)passes++
          else failures.push([robot,tag+task,variant,mode,s.score.outcome])
        }
        combos++
      }
      console.log(robot,tag+task,combos,prompts,controls,passes)
    }finally{r.dispose()}
  }
}
assert.equal(combos,profiles.length*(filter?filter==='revo'?4:2:6))
assert.equal(prompts,2*combos)
console.log('Hand Console',JSON.stringify({combos,prompts,controls,passes,failures}))
if(archive)assert.deepEqual(failures,[])
