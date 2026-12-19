import { RAD, add, clip, cross, length, leastSquares, mat, mix, pos, scale, smooth, sub } from './math.js'
import { Contacts, Score, centers, revoSamples, buildDiffusion } from './contacts.js?v=34'
import {panelPath,panelPose} from './revo-panel.js?v=34'
import { FixtureScore, toolPath } from './revo-fixtures.js?v=34'

import { mountRevo, mountBounds, rotatedFrame } from './mount.js?v=28'
const finite = Number.isFinite
const rounded = x => Math.round(x*1e4)/1e4

function compile(mj, cfg) {
  if (mj.mj_versionString()!==cfg.version) throw Error('MuJoCo version mismatch')
  const spec=mj.parseXMLString(cfg.xml)
  try {
    for (const name of cfg.sdf) {
      const el=mj.mjs_findElement(spec,mj.mjtObj.mjOBJ_MESH,name)
      const mesh=mj.mjs_asMesh(el)
      mesh.needsdf=true
      mesh.delete()
      el.delete()
    }
    const m=mj.mj_compile(spec)
    if(m.nu!==cfg.kp.length || m.nbody!==cfg.bodies.length || m.nq!==m.nu+(cfg.passive??14) ||
       m.nsensor!==(cfg.robot==='revo'?0:5)) throw Error('Robot model mismatch')
    m.dof_armature.set(cfg.inertia)
    m.dof_damping.set(cfg.damping)
    return m
  } finally { spec.delete() }
}

export class Rig {
  constructor(mj,cfg,layout) {
    this.mj=mj
    cfg=mountRevo(cfg)
    this.cfg=cfg
    this.bounds=mountBounds(cfg.leftOnly?[cfg.mount[0],-cfg.mount[1],cfg.mount[2]]:cfg.mount)
    if(cfg.leftOnly)this.bounds[1]=this.bounds[1].reverse().map(x=>-x)
    if(cfg.pair)this.bounds[1][1]=cfg.free?.team&&cfg.free.id==='pack_groceries'?220:-this.bounds[1][0]
    if(cfg.free?.roll)this.bounds[3]=[-cfg.free.roll,cfg.free.roll]
    if(cfg.wrists)this.bounds=cfg.bounds.map(a=>a.slice())
    this.revo=cfg.robot==='revo'
    this.m=compile(mj,cfg)
    const m=this.m
    this.d=new mj.MjData(m)
    this.contact=new Contacts(mj,m,cfg)
    this.ranges=cfg.order.map(id=>cfg.ranges[id].map(v=>Math.round(v/RAD*100)/100))
    if(!this.revo) {
      this.scratch=new mj.MjData(m)
      this.jac=[new mj.DoubleBuffer(3*m.nv),new mj.DoubleBuffer(3*m.nv)]
    } else {
      this.layout=layout
    }
  }
  dispose() {
    this.jac?.forEach(buf=>buf.delete())
    this.scratch?.delete()
    this.contact.wrench.delete()
    this.d.delete()
    this.m.delete()
  }
  reset(task, mode='touch', variant='MT') {
    if ((this.cfg.fixture ? task!==this.cfg.fixture : !['pose','lift','gentle','nest','insert'].includes(task)) ||
        this.cfg.pin!==(task==='insert') || !['vision','touch'].includes(mode) ||
        !['MT','MX'].includes(variant)) throw Error('settings')
    const {mj,m,d,cfg}=this
    this.task=task
    this.mode=mode
    this.variant=variant
    this.score=cfg.fixture?new FixtureScore(task):new Score(task)
    this.path=null
    this.steps=this.ms=0
    this.busy=this.closed=false
    this.offset=[0,0,0]
    this.rotation=[0,0,0]
    if(this.revo&&!cfg.leftOnly) {
      this.regions=this.layout[variant].right.regions.map(r=>({...r,bodyId:cfg.bodies.indexOf(r.body)}))
      this.diffuse=mode==='touch'?buildDiffusion(this.regions):null
      if(this.regions.some(r=>r.bodyId<0)) throw Error('Revo tactile link mismatch')
    }
    mj.mj_resetData(m,d)
    d.qpos.set(task==='pose'?cfg.pose:cfg.start)
    this.target=Array.from(d.qpos.subarray(0,m.nu))
    const startLift=cfg.free?.startLift||0
    if(cfg.wrists){
      this.target=panelPose(this,this.target,this.offset,this.rotation,false)
      this.target=panelPose(this,this.target,this.offset,this.rotation,true)
      d.qpos.set(this.target)
    }else if(cfg.rise||startLift) {
      this.offset[2]=startLift
      if(this.revo)this.target[2]+=(cfg.rise||0)+startLift*.001
      else this.target.splice(cfg.leftOnly?34:5,7,...this.ik(add(cfg.mount,[0,0,startLift*.001]),this.rotation))
      if(cfg.pair){
        if(this.revo)this.target[29]=this.target[2]
        else this.target.splice(34,7,...this.ik(add(cfg.pair.mount,[0,0,cfg.rise+startLift*.001]),this.rotation,undefined,true))
      }
      d.qpos.set(this.target)
    }
    this.leftOffset=this.offset.slice()
    this.leftRotation=this.rotation.slice()
    mj.mj_forward(m,d)
    for(let s=0;s<150;s++) this.step(this.target,this.target,1)
    mj.mj_forward(m,d)
    this.contact.peak.fill(0)
    this.contact.read(d)
    // Initial telemetry is a sample at t=0. It must not advance a hold timer.
    this.score.update(cfg,d,this.contact)
    this.score.held=0
    return this.frame()
  }
  ik(target,rotation,seed,left=false) {
    const homeRotation=rotatedFrame(rotation)
    const {m,mj,cfg,scratch:d}=this, bid=left?cfg.pair.palm:cfg.palm, first=left||cfg.leftOnly?34:5
    if(left||cfg.leftOnly)for(const i of [0,1])homeRotation[i]=scale(homeRotation[i],-1)
    let q=seed||this.target.slice(first,first+7)
    for (let it=0;it<42;it++) {
      d.qpos.set(q,first)
      mj.mj_kinematics(m,d)
      mj.mj_comPos(m,d)
      const delta=sub(target,pos(d,bid)), R=mat(d,bid)
      let omega=[0,0,0]
      for(let j=0;j<3;j++) omega=add(omega,scale(cross([R[j],R[j+3],R[j+6]],homeRotation[j]),.5))
      if(length(delta)<2e-5 && length(omega)<2e-4) return q
      mj.mj_jacBody(m,d,...this.jac,bid)
      const J=this.jac.flatMap(buf=>{
        const a=buf.GetView()
        return [0,1,2].map(r=>Array.from(a.subarray(r*m.nv+first,r*m.nv+first+7)))
      })
      const dq=leastSquares(J,[...delta,...omega])
      const k=Math.max(1,Math.max(...dq.map(Math.abs))/.13)
      q=q.map((x,i)=>clip(x+dq[i]/k,cfg.ranges[i+first][0]+.015,cfg.ranges[i+first][1]-.015))
    }
    throw Error('reach')
  }
  plan(action) {
    if(this.busy || this.closed || this.score.outcome!=='running') throw Error('closed')
    const {cfg,ranges}=this
    let path=null, steps=450, pause=150, offset=this.offset, rotation=this.rotation, goal=this.target.slice()
    const hand=action.hand??'both'
    if(action.hand!==undefined&&(!cfg.pair||!['both','left','right'].includes(hand)||
       !['angles','grip','move','wrist'].includes(action.type)))throw Error('hand')
    if(action.leftDeg!==undefined&&(!cfg.pair||hand!=='both'||action.type!=='angles'))throw Error('hand')
    let {leftOffset,leftRotation}=this
    const span=this.revo?27:29
    const writeAngles=(v,shift)=>{
      if(!Array.isArray(v) || v.length!==ranges.length) throw Error('vector')
      cfg.order.forEach((id,i)=>{
        const [lo,hi]=ranges[i]
        if(!finite(v[i]) || v[i]<lo-1e-6 || v[i]>hi+1e-6) throw Error('range')
        goal[id+shift]=clip(v[i]*RAD,...cfg.ranges[id])
      })
    }
    if(action.type==='angles') {
      if(hand!=='left')writeAngles(action.deg,0)
      if(cfg.pair&&hand!=='right')writeAngles(action.leftDeg===undefined?action.deg:action.leftDeg,span)
    } else if(action.type==='grip' && this.task!=='pose') {
      const p=action.percent
      if(!finite(p)||p<0||p>100) throw Error('range')
      const k=p<=50?0:p<=80?1:2
      const stops=[0,50,80,100]
      const g=mix(cfg.grasps[k],cfg.grasps[k+1],(p-stops[k])/(stops[k+1]-stops[k]))
      const first=this.revo?6:cfg.leftOnly?41:12
      if(hand!=='left')goal.splice(first,g.length,...g)
      if(cfg.pair&&hand!=='right')goal.splice(first+span,g.length,...g)
    } else if((action.type==='move'||action.type==='wrist') && this.task!=='pose') {
      const mm=action.mm, abs=action.type==='wrist'
      if(!Array.isArray(mm)||mm.length!==3||!mm.every(finite)) throw Error('range')
      if(!abs&&!(length(mm)>0&&length(mm)<=40))throw Error('range')
      const from=hand==='left'?this.leftOffset:this.offset
      const start=hand==='left'?this.leftRotation:this.rotation
      offset=abs?mm.slice():add(from,mm)
      rotation=start
      if(abs) {
        if(!Array.isArray(action.deg)||action.deg.length!==3||!action.deg.every(finite))throw Error('range')
        rotation=action.deg.slice()
      }
      if([...offset,...rotation].some((x,i)=>x<this.bounds[i][0]||x>this.bounds[i][1]))throw Error('reach')
      const turn=length(sub(rotation,start))
      const dist=Math.max(length(sub(offset,from)),2*turn)
      if(cfg.pair&&hand!=='right'){
        // Both applies a common delta after a unilateral trim. Keep the
        // previous separation, including any difference in wrist angles.
        leftOffset=hand==='left'?offset:add(offset,sub(this.leftOffset,this.offset))
        leftRotation=hand==='left'?rotation:add(rotation,sub(this.leftRotation,this.rotation))
        if(hand==='both'&&cfg.free?.dice)leftRotation[0]=this.leftRotation[0]-(rotation[0]-this.rotation[0])
        if([...leftOffset,...leftRotation].some((x,i)=>x<this.bounds[i][0]||x>this.bounds[i][1]))throw Error('reach')
        if(hand==='left'){offset=this.offset;rotation=this.rotation}
      }
      if(dist<1e-8)throw Error('unchanged')
      steps=dist<=20?225:Math.max(350,Math.ceil(dist/40*70)*5)
      pause=!this.revo&&abs&&turn>.1?350:dist<=20?125:150
      if(cfg.fixture==='rotate_knob'||cfg.pivot||cfg.free?.pivot||cfg.wrists){
        const plan=(cfg.wrists?panelPath:toolPath)(this,offset,rotation,leftOffset,leftRotation,hand)
        path=plan.path
        steps=Math.max(steps,plan.ticks)
        // Shorter smooth downstroke only for an explicitly commanded vertical hit.
        if(cfg.free?.kind==='hammer'&&this.offset[2]-offset[2]>=25&&
            offset[0]===this.offset[0]&&offset[1]===this.offset[1]&&length(sub(rotation,this.rotation))<1e-6){
          steps=Math.max(180,Math.ceil(steps/15)*5)
        }
        goal=path.at(-1)
        pause=Math.max(350,pause)
      }else if(this.revo)goal.splice(0,6,...add(scale(offset,.001),[0,0,cfg.rise||0]),...scale(rotation,RAD).reverse())
      else goal.splice(cfg.leftOnly?34:5,7,...this.ik(add(cfg.mount,scale(offset,.001)),rotation))
    } else if(action.type==='wait') {
      steps=500; pause=0
    } else throw Error('action')
    this.leftOffset=leftOffset
    this.leftRotation=leftRotation
    this.busy=true
    this.action=action
    this.path=path
    this.prev=this.target
    this.target=goal
    this.offset=offset
    this.rotation=rotation
    this.motion=steps
    this.duration=steps+pause
    this.tick=0
    this.contact.peak.fill(0)
  }
  step(start,end,t) {
    const {cfg,d,mj,m}=this
    const ctrl=d.ctrl,bias=d.qfrc_bias,q=d.qpos,kp=cfg.kp
    for(let k=0;k<kp.length;k++) ctrl[k]=bias[k]+kp[k]*(start[k]+(end[k]-start[k])*t-q[k])
    if(cfg.free?.desktop){
      const i=kp.length+7
      const speed=38*Math.min(1,(this.score.powerMs||0)/800)
      d.qfrc_applied[i]=.00048*(speed-d.qvel[i])
    }
    mj.mj_step(m,d)
  }
  advance(count) {
    if(!this.busy) throw Error('idle')
    const stop=Math.min(this.duration,this.tick+count)
    while(this.tick<stop) {
      const t=smooth(Math.min(++this.tick/this.motion,1))
      if(this.path) {
        const x=t*(this.path.length-1), j=Math.min(this.path.length-2,Math.floor(x))
        this.step(this.path[j],this.path[j+1],x-j)
      } else this.step(this.prev,this.target,t)
      if(++this.ms%5===0) {
        this.mj.mj_forward(this.m,this.d)
        if(Math.abs(1000*this.d.time-150-this.ms)>.05 || !this.d.qpos.every(finite)) throw Error('unstable')
        this.contact.read(this.d)
        this.score.update(this.cfg,this.d,this.contact)
        if(this.score.outcome!=='running') break
      }
    }
    if(this.tick===this.duration || this.score.outcome!=='running') {
      this.busy=false
      this.steps++
    }
  }
  frame() {
    const {d,cfg,score,contact:c}=this
    const tip=centers(cfg,d), distance=1000*length(sub(tip[0],tip[1]))
    const target=cfg.order.map((id,i)=>clip(rounded(this.target[id]/RAD),...this.ranges[i]))
    const measured=cfg.order.map(id=>rounded(d.qpos[id]/RAD))
    const state={
      xpos:d.xpos.slice(),xmat:d.xmat.slice(),tip,distance,measured,target,
      ms:this.ms,steps:this.steps,busy:this.busy,offset:this.offset,rotation:this.rotation,
      wrist_mm:sub(Array.from(pos(d,cfg.palm)),cfg.wrists?.[0]||cfg.mount).map(v=>rounded(v*1000)),
      score:{...score,achieved:score.achieved}
    }
    if(cfg.pair){
      const span=this.revo?27:29
      const mount=add(cfg.pair.mount,[0,0,cfg.rise])
      state.left={offset:this.leftOffset,rotation:this.leftRotation,
        wrist_mm:sub(Array.from(pos(d,cfg.pair.palm)),cfg.wrists?.[1]||mount).map(v=>rounded(v*1000)),
        target:cfg.order.map((id,i)=>clip(rounded(this.target[id+span]/RAD),...this.ranges[i])),
        measured:cfg.order.map(id=>rounded(d.qpos[id+span]/RAD))}
    }
    // Publish goal progress, keeping contact history and the hidden judge out of vision frames.
    if(cfg.fixture) {
      const {task,outcome,phase,height,angle,held,required,achieved}=score
      state.score={task,outcome,phase,height,angle,held,required,achieved}
      if(cfg.free?.panel)Object.assign(state.score,{text:score.text,modifier:score.modifier,beats:score.beats})
      if(cfg.free?.desktop)state.score.speed=score.speed
      if(cfg.free?.dice)state.score.tilt=score.tilt.slice()
      if(cfg.free)Object.assign(state.score,{offset:score.offset?.slice()||[0,0],depth:score.depth||0,clearance:score.clearance,aim:score.aim,travel:score.travel,
        which:score.which,expectedHand:score.expectedHand,slot:score.slot,from:score.from,overall:score.overall,
        drift:score.drift,collected:score.collected,steady:score.steady})
    }
    if (this.mode==='touch') {
      state.touch={force:c.force.slice(),nonTip:c.nonTip.slice(),peak:c.peak.slice(),axes:c.axes}
      if(cfg.pair)state.touch.leftLoad=c.leftLoad.slice()
      if(cfg.fixture)state.touch.digitLoad=c.objectLoad.slice()
      if(cfg.fixture==='dj_turntable')state.touch.strokes=score.signs
      if(c.diceLoad)state.touch.diceLoad=c.diceLoad.map(x=>x.slice())
      if(c.lidLoad)state.touch.lidLoad=c.lidLoad.slice(0,3)
      if(cfg.leftOnly)return state // GraspDock uses measured contact only
      if(this.revo) {
        Object.assign(state.touch,this.diffuse(revoSamples(cfg,this.regions,d)))
        state.touch.patches=c.patches
      } else state.touch.fingers=c.sharpa(d)
    }
    return state
  }
  finish() {
    if(this.busy || this.closed) throw Error('closed')
    this.closed=true
    return {score:this.score.achieved?100:0, outcome:this.score.achieved?'success':
      this.score.outcome==='running'?'incomplete':this.score.outcome}
  }
}
