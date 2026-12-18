// Regression checks for the browser reconstructions. Do not mix with agent trials.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import init from '../../web/blog/roboui/hand/media/mujoco.js'
import {Rig} from '../../web/blog/roboui/hand/engine.js'
import {fixture,fixtureIds} from '../../web/blog/roboui/hand/revo-fixtures.js'
import {promptText} from '../../web/blog/roboui/hand/tasks.js'

const base=new URL('../../web/blog/roboui/hand/media/',import.meta.url)
const file=name=>gunzipSync(readFileSync(new URL(name+'.gz',base)))
const read=id=>JSON.parse(file(id+'.json'))
const mj=await init({wasmBinary:file('mujoco.wasm')})
const layout=read('revo-layout')
const wrist=(z,yaw=0)=>({type:'wrist',mm:[0,0,z],deg:[0,0,yaw]})
const grip=percent=>({type:'grip',percent})
const wait={type:'wait'}
const place=(x,y,z)=>({...wrist(z),mm:[x,y,z]})
function insert(task,robot){
  const z=robot==='sharpa'?60:56,y=task==='insert_peg'?115:78
  const path=task==='insert_pen'?
    [place(0,0,80),place(10,30,80),place(10,100,80),place(10,100,10)]:
    [place(0,0,z),...[25,50,70,y].map(j=>place(-4,j,z))]
  const depart=task==='insert_pen'?place(10,90,20):place(-4,y-10,z+10)
  return [grip(80),wait,...path,wait,grip(0),depart,...Array(6).fill(wait)]
}
const done=[]
let prompts=0
for(const robot of ['sharpa','revo'])for(const task of fixtureIds){
  const cfg=fixture(read(robot+'-cups'),task)
  const dial=task==='rotate_knob',stapler=task==='open_stapler',hinge=!!cfg.pivot
  const turn=stapler?{...wrist(0),deg:[-27,0,0]}:wrist(0,30)
  const r=new Rig(mj,cfg,layout)
  const yaw=robot==='sharpa'?35:37
  const reps=robot==='sharpa'?['MT']:['MT','MX']
  const move=(action,run)=>{
    r.plan(action)
    while(r.busy) {
      r.advance(20)
      if(run) {
        run.high=Math.max(run.high,r.score.height)
        run.peak=Math.max(run.peak,r.score.peak)
      }
    }
    return r.frame()
  }
  try{
    for(const variant of reps)for(const mode of ['touch','vision']){
      const state=r.reset(task,mode,variant)
      assert.deepEqual(r.contact.objectLoad,[0,0,0,0,0])
      assert.ok(!r.contact.touching)
      assert.equal(r.finish().score,0)
      assert.throws(()=>r.plan(wait),/closed/)
      for(const zh of [false,true])for(const ui of ['jog','keys','drag','gizmo','point','path','pose','sliders']){
        const prompt=promptText({task,robot,zh,mode,variant,wrist:ui},
          {joints:cfg.joints,ranges:r.ranges,bounds:r.bounds})
        assert.ok(prompt.includes('RevoBench')&&prompt.includes(cfg.free?Math.round(cfg.free.depth*1000)+' mm':hinge?(stapler?'23°':'30°'):dial?'35°':'60 mm')&&!prompt.includes('undefined'))
        prompts++
      }
      const run={task,robot,variant,mode,peak:0,high:0}
      r.reset(task,mode,variant)
      const steps=cfg.free?insert(task,robot):hinge?[grip(80),wait,turn,wait,wrist(0),wait]:dial?[grip(80),wait,wrist(0,yaw),wait,grip(0),wrist(90,yaw),wait]:
        [grip(80),wrist(80),wait,wrist(0),wait,grip(0),wait]
      for(const step of steps){
        const s=move(step,run)
        assert.equal(!!s.touch,mode==='touch')
        assert.equal('turnContact' in s.score || 'peak' in s.score,false)
        if(s.touch) assert.deepEqual(s.touch.digitLoad,r.contact.objectLoad)
        assert.ok(r.d.qpos.every(Number.isFinite))
        if(s.score.achieved)break
      }
      if(cfg.free){
        run.depth=r.score.depth
        run.max_load=r.score.load
        assert.ok(r.score.depth>=cfg.free.depth*1000 && !r.contact.touching && r.contact.nested)
        assert.ok(r.score.load<=20&&r.score.bump<=.1&&r.score.held>=300)
      }else if(hinge){
        run.opened=r.score.heldAngle
        run.closed=r.score.angle
        assert.ok(stapler?run.opened>=23:Math.abs(run.opened-30)<=3)
        assert.ok(Math.abs(run.closed)<=2.5)
      }else if(dial){
        run.held=r.score.heldAngle
        run.released=r.score.releaseAngle
        run.returned=r.score.angle
        run.load=r.score.turnContact.map(n=>n/r.score.turnSamples)
        assert.ok(Math.abs(run.held-35)<=2 && run.released>=29)
        assert.ok(run.load.every(v=>v>=.8))
        assert.ok(Math.abs(run.returned)<1 && r.score.clearance>=50)
      }else{
        assert.ok(run.high>=60 && r.contact.nested && r.score.height<2)
      }
      assert.ok(run.peak>0&&run.peak<10)
      assert.equal(r.finish().score,100)
      console.log(JSON.stringify(run))
      done.push(run)
    }
    const reset=()=>r.reset(task,'vision')
    reset()
    if(cfg.free){
      const steps=insert(task,robot)
      const j=steps.findIndex(a=>a.percent===0)
      for (const command of steps.slice(0,j))move(command)
      assert.equal(r.score.phase,'release')
      assert.equal(r.finish().score,0) // still in hand
      reset()
      for(const command of steps.slice(0,j-3))move(command)
      assert.equal(r.finish().score,0) // shallow or not inserted
      reset()
      for(const command of [steps[0],wait,steps[2],grip(0),wait])move(command)
      assert.equal(r.finish().score,0) // dropped on desk
      reset()
      for(const command of [steps[2],wait,wrist(0),wait])move(command)
      assert.equal(r.finish().score,0) // no grip
    }else if(hinge){
      for(const command of [turn,wait,wrist(0),wait])move(command)
      assert.equal(r.finish().score,0) // wrist movement alone
      reset()
      for(const command of [grip(80),wait,turn,wait])move(command)
      assert.equal(r.score.phase,stapler?'close':'return')
      assert.equal(r.finish().score,0) // second phase required
      reset()
      for(const command of [grip(80),wait,wait])move(command)
      assert.equal(r.finish().score,0) // stationary grip
    }else if(dial){
      move(wrist(0,yaw))
      assert.equal(r.finish().score,0) // reporting the nominal angle with open fingers
      reset()
      for(const command of [grip(80),wait,wrist(0,yaw),wait])move(command)
      assert.equal(r.score.phase,'release')
      assert.equal(r.score.achieved,false)
      move(wrist(0,0))
      move(grip(0))
      move(wrist(90))
      assert.equal(r.finish().score,0) // turning the mechanism back by hand
      reset()
      move(grip(80))
      move(wrist(0,-10))
      move(grip(0))
      assert.equal(r.finish().score,0)
    }else {
      move(wrist(80))
      move(wrist(0))
      assert.equal(r.finish().score,0)
      reset()
      for(const command of [grip(80),wrist(80),wait,grip(0),wait])move(command)
      assert.equal(r.finish().score,0) // dropped before seating
    }
  }finally{r.dispose()}
}
console.log('Reconstructed fixtures:',done.length,'passes, rejection checks passed,',prompts,'localized prompts')
