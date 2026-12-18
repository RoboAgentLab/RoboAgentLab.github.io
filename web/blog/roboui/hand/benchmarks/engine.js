import { clip, digits, inv, mat, RAD, smooth } from '../math.js'
import { DexHand } from './dex.js?v=2'
import { adroit, shadow, Melody } from './judge.js'

const round=x=>Math.round(x*1e4)/1e4
const deg=x=>round(x/RAD)
const format=(v,s)=>Array.from(v,x=>x*s)
const zeros=n=>Array(n).fill(0)
function checked(values,ranges) {
  if(!Array.isArray(values)||values.length!==ranges.length||
    values.some((x,i)=>!Number.isFinite(x)||x<ranges[i][0]-1e-6||x>ranges[i][1]+1e-6))throw Error('bounds')
  return values
}
export function rangeDegrees([a,b]) {
  return [Math.ceil(a/RAD*100-1e-7)/100,Math.floor(b/RAD*100+1e-7)/100]
}
export function loadModel(mj,bytes) {
  const path='/session.mjb', vfs=new mj.MjVFS()
  mj.FS.writeFile(path,bytes)
  try {
    return mj.MjModel.from_binary_path(path,vfs)
  } finally {
    vfs.delete()
    mj.FS.unlink(path)
  }
}

class Keys {
  constructor(mj,m,d,cfg) {
    Object.assign(this,{mj,m,d,cfg})
    this.wrench=new mj.DoubleBuffer(6)
    this.check=new Melody(cfg)
    this.traceKeys=[...new Set(cfg.tracks.flat())].map(id=>cfg.keys[id])
    this.target=Array.from(d.qpos.subarray(0,54))
    this.hands=cfg.hands.map((h,i)=>({
      ...h, start:i*27, grip:0,
      ranges:cfg.ranges.map(rangeDegrees)
    }))
    this.segments=cfg.bodies.map(b=>{
      const match=/^([LR])_right_(thumb|index|middle|ring|little)_/.exec(b)
      if(!match)return null
      return [match[1]==='R'?1:0,digits.indexOf(match[2])]
    })
  }
  read(){return this.check.read(this.d.qpos)}
  sense() {
    const {m,mj,d}=this
    const sides=this.hands.map(()=>({loads:zeros(5),nonTip:zeros(5),vectors:digits.map(()=>zeros(3))}))
    const cs=d.contact
    for(let i=0;i<d.ncon;i++) {
      const c=cs.get(i)
      try {
        const a=m.geom_bodyid[c.geom1], b=m.geom_bodyid[c.geom2]
        const arm=this.segments[a]||this.segments[b]
        if(!arm|| (a>0&&a<115&&b>0&&b<115))continue
        const [side,index]=arm, sensor=sides[side],tip=this.hands[side].tips[index]
        mj.mj_contactForce(m,d,i,this.wrench)
        const w=this.wrench.GetView()
        if(w[0]<1e-5)continue
        if(a!==tip&&b!==tip) {
          sensor.nonTip[index]+=w[0]
          continue
        }
        sensor.loads[index]+=w[0]
        const f=inv(mat(d,tip),inv(c.frame,w))
        f.forEach((x,j)=>sensor.vectors[index][j]+=a===tip?-x:x)
      } finally {c.delete()}
    }
    cs.delete()
    return sides
  }
  state(tactile) {
    const sensors=tactile?this.sense():[]
    return this.hands.map(({order,start,grip},s)=>({
      target:order.map(i=>deg(this.target[i])), measured:order.map(i=>deg(this.d.qpos[i])),
      grip, touch:sensors[s], offset:format(this.target.slice(start,start+3),1000),
      rotation:this.target.slice(start+3,start+6).reverse().map(deg),
      wrist_mm:format(this.d.qpos.subarray(start,start+3),1000)
    }))
  }
  plan(action) {
    const {type,side,mm,deg:v,percent}=action
    const initial=this.target.slice()
    if(![0,1,2].includes(side))throw Error('hand')
    this.hands.forEach((h,i)=>{
      if(side!==2&&i!==side)return
      if(type==='wrist') {
        checked([...mm,...v],h.bounds)
        this.target.splice(h.start,6,...mm.map(n=>n/1000),...v.slice().reverse().map(n=>n*RAD))
      } else if(type==='grip'||type==='angles') {
        let angles=v
        if(type==='grip') {
          checked([percent],[[0,100]])
          angles=this.cfg.home.slice()
          angles[1]+=percent*.2
        }
        checked(angles,h.ranges)
        h.order.forEach((j,k)=>this.target[j]=angles[k]*RAD)
        h.grip=type==='angles'?null:percent
      } else if(type!=='hold')throw Error('input')
    })
    this.initial=initial
    this.frames=type==='hold'?500:470
    return this.frames
  }
  step(i) {
    const {mj,m,d,cfg,target,initial}=this
    const f=smooth(Math.min(1,(i+1)/(this.frames*.52)))
    const u=d.ctrl, bias=d.qfrc_bias, q=d.qpos
    for(let j=0;j<54;j++)u[j]=bias[j]+cfg.kp[j]*(initial[j]+(target[j]-initial[j])*f-q[j])
    mj.mj_step(m,d)
    this.check.step(d.qpos)
  }
  dispose(){this.wrench.delete()}
}

class GymHand {
  constructor(mj,m,d,cfg) {
    Object.assign(this,{mj,m,d,cfg})
    this.target=Array.from(d.actuator_length,(v,i)=>clip(v,...cfg.control[i]))
    this.hand=cfg.hands[0]
    this.ranges=this.hand.order.map(i=>rangeDegrees(cfg.control[i]))
    this.axes=this.hand.wrist.map(({id,linear})=>cfg.control[id].map((v,j)=>
      (j?Math.floor:Math.ceil)(v*(linear?1000:1/RAD)*100+(j?1e-7:-1e-7))/100))
    this.groups=cfg.sensors.map(({name})=>['th','ff','mf','rf','lf','pa'].indexOf(name.slice(0,2)))
  }
  read(){return (this.cfg.suite==='adroit'?adroit:shadow)(this.cfg,this.d)}
  sense() {
    const loads=zeros(6)
    const values=this.cfg.sensors.map(({at},i)=>{
      const val=this.d.sensordata[at]
      if(this.groups[i]>=0)loads[this.groups[i]]+=val
      return val
    })
    return {loads,values}
  }
  state(tactile) {
    const {order,wrist}=this.hand
    const actual=this.d.actuator_length
    return [{
      target:order.map((i,j)=>clip(deg(this.target[i]),...this.ranges[j])),
      measured:order.map(i=>deg(actual[i])),
      base:wrist.map(({id,linear},j)=>clip(round(this.target[id]*(linear?1000:1/RAD)),...this.axes[j])),
      current:wrist.map(({id,linear})=>round(actual[id]*(linear?1000:1/RAD))),
      touch:tactile?this.sense():undefined
    }]
  }
  plan(action) {
    const {type,deg:v,base,steps}=action
    if(!Number.isInteger(steps)||steps<1||steps>this.cfg.budget)throw Error('steps')
    if(type==='angles') {
      checked(v,this.ranges)
      this.hand.order.forEach((id,i)=>this.target[id]=v[i]*RAD)
    } else if(type==='native') {
      checked(base,this.axes)
      this.hand.wrist.forEach(({id,linear},i)=>this.target[id]=base[i]*(linear?.001:RAD))
    } else if(type!=='hold')throw Error('input')
    this.d.ctrl.set(this.target)
    return steps
  }
  step(){for(let j=0;j<this.cfg.frames;j++)this.mj.mj_step(this.m,this.d)}
}

export class Session {
  constructor(mj,model,cfg,tactile) {
    if(mj.mj_versionString()!==cfg.version)throw Error('MuJoCo version mismatch')
    this.mj=mj
    this.m=model
    this.cfg=cfg
    this.tactile=tactile
    this.d=new mj.MjData(model)
    this.reset()
  }
  reset() {
    const {mj,m,d,cfg}=this
    this.driver?.dispose?.()
    mj.mj_resetData(m,d)
    const {time,qacc_warmstart,...other}=cfg.start
    for(const [k,v] of Object.entries(other))if(v.length)d[k].set(v.flat())
    d.time=time
    mj.mj_forward(m,d)
    d.qacc_warmstart.set(qacc_warmstart)
    const Driver=cfg.suite==='bench2dex'?Keys:cfg.family==='dexjoco'?DexHand:GymHand
    this.driver=new Driver(mj,m,d,cfg,rangeDegrees)
    this.steps=0
    this.commands=0
    this.motion=false
    this.ended=false
    this.metrics=this.driver.read()
    if(this.metrics.success)throw Error('initial state already solved')
  }
  snapshot() {
    const {d,steps,commands,metrics,ended,motion,cfg}=this
    return {steps,commands,metrics,ended,motion,time:d.time-cfg.start.time,
      hands:this.driver.state(this.tactile),xpos:d.xpos.slice(),xmat:d.xmat.slice()}
  }
  *execute(action) {
    if(this.ended)throw Error('episode closed')
    const {d,cfg,driver}=this
    const steps=driver.plan(action)
    const keys=driver.traceKeys?[]:undefined
    const native=cfg.family==='dexjoco'?[]:undefined
    const every=Math.max(1,Math.round(.032/(cfg.timestep*cfg.frames)))
    this.commands++
    this.motion||=action.type!=='hold'
    for(let i=0;i<steps;i++) {
      driver.step(i)
      if(native)native.push(driver.lastAction)
      this.steps++
      if(keys)keys.push(driver.traceKeys.map(j=>d.qpos[j]))
      this.metrics=driver.read()
      this.ended=!!this.metrics.success||!!this.metrics.failure||this.steps>=cfg.budget
      const last=i===steps-1||this.ended
      if(last||((i+1)%every)===0) {
        if(!d.qpos.every(Number.isFinite)||d.time<=cfg.start.time)throw Error('solver reset')
        yield {last,state:this.snapshot(),qpos:Array.from(d.qpos),keys:keys?.splice(0),native:native?.splice(0)}
      }
      if(this.ended)break
    }
  }
  dispose() {
    this.driver.dispose?.()
    this.d.delete()
    this.m.delete()
  }
}
