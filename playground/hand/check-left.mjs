// Replay the same pad, grip and wait commands available to users. Only the
// script knows the dimensions in advance. These runs do not measure an agent.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import init from '../../web/blog/roboui/hand/media/mujoco.js'
import {Rig} from '../../web/blog/roboui/hand/engine.js'
import {fixture,fixtureIds} from '../../web/blog/roboui/hand/revo-fixtures.js'
import {promptText} from '../../web/blog/roboui/hand/tasks.js'
import {leftTasks} from '../../web/blog/roboui/hand/revo-stations.js'
import {moveWrist,stepMM,stepDeg,pad} from '../../web/blog/roboui/hand/dock-motion.js'
import {writeFileSync} from 'node:fs'

const base=new URL('../../web/blog/roboui/hand/media/',import.meta.url)
const file=name=>gunzipSync(readFileSync(new URL(name+'.gz',base)))
const read=id=>JSON.parse(file(id+'.json'))
const wasmBinary=file('mujoco.wasm')
const layout=read('revo-layout')
const wrist=(z,yaw=0)=>({type:'wrist',mm:[0,0,z],deg:[0,0,yaw]})
const grip=percent=>({type:'grip',percent})
const wait={type:'wait'}
const place=(x,y,z)=>({...wrist(z),mm:[x,y,z]})
function moves(task,robot){
  // Pre-rotate before grasping to keep the left forearm clear of its limit.
  const yaw=robot==='sharpa'?25:34
  if(task==='rotate_knob')return [...(robot==='sharpa'?[wrist(0,-10)]:[]),grip(80),wait,wrist(0,yaw),wait,grip(0),wrist(90,yaw),wait]
  if(task==='insert_peg'||task==='plug_charger'){
    const z=robot==='sharpa'?62:56,y=task==='insert_peg'?115:robot==='sharpa'?78:80
    return [grip(80),wait,place(0,0,z),...[25,50,70,y].map(j=>place(robot==='sharpa'?-2:-4,-j,z)),wait,grip(0),place(robot==='sharpa'?-2:-4,10-y,z+10),...Array(6).fill(wait)]
  }
  const pipette=task==='insert_pipette',sharpa=robot==='sharpa'
  const x=pipette?10:(sharpa?155:137)
  const roll=(x,y,z,rx)=>({...place(x,y,z),deg:[rx,0,0]})
  if(pipette){
    const y=sharpa?-122:-123
    return [grip(80),wait,wrist(90),roll(0,0,90,-25),roll(x,-60,90,-25),roll(x,y,90,-25),roll(x,y,21,-25),wait]
  }
  const approach=[place(70,-20,70),place(x,-70,90),roll(x,-75,85,50)]
  return [grip(80),wait,...approach,roll(x,sharpa?-78:-74,105,90),wait,...approach.reverse(),
    wrist(12),wrist(0),wait,grip(0),{...place(-45,30,0),axis:[1,0]},wait,wait]
}
function* jog(r,actions){
  for(const a of actions){
    if(a.type!=='wrist'){yield a;continue}
    const dirs=a.axis??[2,0,1,3,4,5]
    for(const i of dirs){
      const rot=i>2,k=i%3
      const steps=rot?stepDeg:stepMM
      for(let retries=0;retries<=60;retries++){
        const frame=r.frame(),d=rot?a.deg[k]-frame.rotation[k]:a.mm[k]-frame.offset[k]
        if(Math.abs(d)<.01)break
        assert.ok(retries<60)
        const n=steps.filter(x=>x<=Math.abs(d)+.001).at(-1)
        assert.ok(n!==undefined)
        const index=pad[Number(rot)].findIndex(([j,s])=>j===k&&s===Math.sign(d))
        yield moveWrist(frame,rot,index,n,r.bounds)
      }
    }
  }
}

const filter=process.argv.slice(2)
assert.equal(leftTasks.length,5)
let cases=0, prompts=0
for(const robot of ['sharpa','revo']){
  if(filter.length&&!filter.includes(robot))continue
  for(const task of leftTasks){
    assert.ok(fixtureIds.includes(task))
    const source=read(robot+'-cups')
    const original=fixture(source,task)
    assert.ok(!original.leftOnly&&!original.pair)
    assert.throws(()=>fixture(source,'tray_carry',false,true),/Unsupported/)
    assert.throws(()=>fixture(source,task,true,true),/Unsupported/)
    const mj=await init({wasmBinary})
    const r=new Rig(mj,fixture(source,task,false,true),layout)
    const {cfg}=r
    assert.ok(cfg.leftOnly&&!cfg.pair)
    assert.ok([cfg.palm,...cfg.tips].every(i=>cfg.bodies[i].startsWith('left_')))
    assert.ok(cfg.joints.every(n=>n.startsWith('left_')))
    assert.ok(cfg.origin[1]===-original.origin[1])
    const drive=(a,snap)=>{
      r.plan(a)
      while(r.busy){
        r.advance(Math.min(20,40-r.ms%40))
        if(snap&&r.ms%40===0)snap()
      }
    }
    try{
      for(const variant of robot==='sharpa'?['MT']:['MT','MX'])for(const mode of ['touch','vision']){
        const initial=r.reset(task,mode,variant)
        assert.ok(!initial.left)
        assert.equal(r.finish().score,0)
        const settings={robot,variant,mode,task,wrist:'dock',leftOnly:true}
        for(const zh of [false,true]){
          const p=promptText({...settings,zh},{joints:cfg.joints,ranges:r.ranges,bounds:r.bounds,fixture:task})
          assert.ok(p.includes('RevoBench')&&p.includes('GraspDock')&&!p.includes('undefined'),p.slice(0,130))
          assert.ok(p.includes(zh?'左手':'left hand'))
          if(task==='power_drill')assert.ok(p.includes(zh?'Rx 正向转动':'Positive Rx turns'))
          if(task==='insert_pipette')assert.ok(p.includes(zh?'沿 Rx 负向':'Use negative Rx'))
          if(cfg.free?.kind==='slot')assert.ok(p.includes('−Y')&&!p.includes('along +Y'))
          prompts++
        }
        const dest=process.env.TRACES&&variant==='MT'&&mode==='touch'?process.env.TRACES+'/'+task+'_left_'+robot:null
        const video=[],labels=[],controls=[],sequence=[]
        let high=0,peak=0
        const snap=()=>{
          high=Math.max(high,r.score.height)
          peak=Math.max(peak,r.score.peak||0)
          if(!dest||labels.at(-1)?.t===r.ms)return
          video.push(Buffer.from(Float32Array.from([...r.d.xpos,...r.d.xmat]).buffer))
          const round=a=>Array.from(a,v=>Math.round(v*1e2)/1e2)
          labels.push({t:r.ms,p:r.score.phase,outcome:r.score.outcome,load:round(r.contact.objectLoad),
            xyz:round(r.score.offset||[]),degrees:r.score.angle,z:r.score.height,
            item:task,hand:'left'})
        }
        r.reset(task,mode,variant)
        snap()
        for(const step of jog(r,moves(task,robot))){
          if(r.score.outcome!=='running')break
          controls.push({...step,t:r.ms})
          const f=r.frame()
          assert.equal(!!f.touch,mode==='touch')
          if(f.touch){
            assert.equal(f.touch.digitLoad.length,5)
            assert.ok(!f.touch.fingers&&!f.touch.pressure)
          }
          drive(step,snap)
          if(sequence.at(-1)!==r.score.phase)sequence.push(r.score.phase)
        }
        const result=r.finish()
        assert.equal(result.score,100,JSON.stringify({robot,task,variant,mode,result,step:controls.at(-1)}))
        if(task==='rotate_knob'){
          assert.ok(Math.abs(r.score.heldAngle-35)<=2&&r.score.returned)
          assert.ok(r.score.turnContact.every(n=>n>=.8*r.score.turnSamples))
        }
        if(cfg.free?.kind==='slot')assert.ok(r.score.depth>=1000*cfg.free.depth)
        if(robot==='sharpa')assert.deepEqual(r.target.slice(5,34),cfg.start.slice(5,34))
        assert.throws(()=>r.plan(wait),/closed/)
        snap()
        if(dest){
          const {bodies,tips,palm,version,fixture}=cfg
          const meta={...settings,protocol:'roboui-left-v1',bodies,tips,palm,version,fixture,
            freeKind:cfg.free?.kind,controls,labels,duration:r.ms,high,peak,sequence,
            origin:'RoboUI scripted replay',source:process.env.SOURCE||'workspace',score:result.score,official:false}
          writeFileSync(dest+'.bin',Buffer.concat(video))
          writeFileSync(dest+'.json',JSON.stringify(meta))
        }
        console.log('passed',robot,task,variant,mode,controls.length,r.ms)
        cases++
      }
      r.reset(task,'touch','MT')
      // Trying to select a second hand, submitting before the goal or
      // commanding only the wrist must not yield credit.
      assert.throws(()=>r.plan({...grip(80),hand:'right'}),/hand/)
      for(const a of [wrist(50),wait])if(r.score.outcome==='running')drive(a)
      assert.equal(r.finish().score,0)
      r.reset(task,'touch','MT')
      for(const a of [grip(80),wait,grip(0)])if(r.score.outcome==='running')drive(a)
      assert.equal(r.finish().score,0)
    }finally{r.dispose()}
  }
}
assert.ok(cases>0&&prompts===cases*2)
if(!filter.length)assert.equal(cases,30)
console.log('Left hand controls',cases,'prompts',prompts)
