import {clip, inv, mat, mix, RAD, smooth} from '../math.js'
import {DexJudge} from './dex-judge.js'

const zeros=()=>[0,0,0,0]
const degrees=n=>Math.round(n/RAD*1e4)/1e4
function validate(v,limits) {
  if(!Array.isArray(v)||v.length!==limits.length||
      v.some((x,i)=>!Number.isFinite(x)||x<limits[i][0]-1e-6||x>limits[i][1]+1e-6))throw Error('bounds')
}

function multiply([w,x,y,z],[a,b,c,d]) {
  return [w*a-x*b-y*c-z*d, w*b+x*a+y*d-z*c, w*c+y*a+z*b-x*d, w*d+z*a+x*c-y*b]
}
function orientation(deg,initial) {
  let q=initial
  for(let i=0;i<3;i++) {
    const angle=deg[i]*RAD/2
    const axis=[Math.cos(angle),0,0,0]
    axis[i+1]=Math.sin(angle)
    q=multiply(axis,q)
  }
  return q
}

const unit=q=>q.map(x=>x/Math.hypot(...q))
const conjugate=([w,x,y,z])=>[w,-x,-y,-z]
function fromMatrix(m) {
  // Largest component first, including wrists close to a half turn.
  const t=[m[0]+m[4]+m[8],m[0]-m[4]-m[8],m[4]-m[0]-m[8],m[8]-m[0]-m[4]]
  const k=t.indexOf(Math.max(...t))
  const x=m[7]-m[5], y=m[2]-m[6], z=m[3]-m[1]
  const a=m[1]+m[3], b=m[2]+m[6], c=m[5]+m[7], s=1+t[k]
  return unit([[s,x,y,z],[x,s,a,b],[y,a,s,c],[z,b,c,s]][k])
}
function angles([w,x,y,z]) {
  const p=clip(2*(w*y-x*z),-1,1)
  if(Math.abs(p)>1-1e-12)return [0,Math.sign(p)*90,Math.atan2(2*(w*z-x*y),1-2*(x*x+z*z))/RAD]
  return [Math.atan2(2*(w*x+y*z),1-2*(x*x+y*y)),Math.asin(p),
    Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z))].map(r=>r/RAD)
}
function blend(a,b,t) {
  const dot=b.reduce((sum,x,j)=>sum+x*a[j],0)
  if(dot<0)b=b.map(x=>-x)
  if(Math.abs(dot)>.9999)return unit(mix(a,b,t))
  const theta=Math.acos(Math.abs(dot))
  return a.map((x,j)=>(x*Math.sin((1-t)*theta)+b[j]*Math.sin(t*theta))/Math.sin(theta))
}

export function shiftWrist(hand,state,axis,value,local,measured) {
  const mm=measured?state.wrist_mm.slice():state.offset.slice()
  let q=measured?fromMatrix(state.flange):orientation(state.rotation,hand.quat)
  if(axis<3){
    let dir=[0,0,0,0]
    dir[axis+1]=value
    if(local)dir=multiply(multiply(q,dir),conjugate(q))
    for(let i=0;i<3;i++)mm[i]+=dir[i+1]
  }else{
    const d=[Math.cos(value*RAD/2),0,0,0]
    d[axis-2]=Math.sin(value*RAD/2)
    q=local?multiply(q,d):multiply(d,q)
  }
  return [...mm,...angles(unit(multiply(q,conjugate(hand.quat))))]
}

// Native order is right, left. Left actuator ids are not in qpos order.
// Both the offline replay and GUI controls enter the simulator here.
export function advance(cfg,mj,d,judge,v) {
  for(const h of cfg.hands) {
    const j=h.slot*23
    d.mocap_pos.set(v.slice(j,j+3),3*h.mocap)
    d.mocap_quat.set(v.slice(j+3,j+7),4*h.mocap)
    h.native.forEach((a,k)=>d.ctrl[a]=v[j+7+k])
  }
  for(let j=0;j<cfg.frames;j++) {
    mj.step(cfg.hands)
    judge.substep()
  }
  return judge.update(mj)
}

export class DexHand {
  constructor(mj,model,d,cfg,rangeDegrees) {
    Object.assign(this,{mj,d,cfg})
    this.judge=new DexJudge(cfg,d)
    // Initial readout is a dry evaluation, without incrementing the live counters.
    this.metrics=new DexJudge(cfg,d).update(mj)
    this.map=[]
    this.hands=cfg.hands.map((h,side)=>{
      h.bones.forEach((bones,f)=>bones.forEach(b=>this.map[b]={side,f,tip:h.tips[f]===b}))
      const ranges=h.order.map(i=>rangeDegrees(cfg.control[i]))
      const angles=h.joints.map((i,j)=>clip(degrees(d.qpos[i]),...ranges[j]))
      return {...h,ranges,target:[0,0,0,0,0,0,...angles],nativeOrder:h.native.map(i=>h.order.indexOf(i))}
    })
  }
  read(){return this.metrics}
  sense() {
    const {d,cfg}=this
    const sides=this.hands.map(()=>({loads:zeros(),nonTip:zeros(),vectors:zeros().map(()=>[0,0,0])}))
    for(const [a,b,,normal,x,y,z] of d.contacts) {
      if(normal<1e-5)continue
      const pair=[cfg.geomBody[a],cfg.geomBody[b]]
      for(const [k,id] of pair.entries()) {
        const hit=this.map[id]
        if(!hit)continue
        const {side,f,tip}=hit
        // Omit contacts between phalanges of the same hand.
        if(side===this.map[pair[1-k]]?.side)continue
        const touch=sides[side]
        if(!tip){touch.nonTip[f]+=normal;continue}
        touch.loads[f]+=normal
        inv(mat(d,id),[x,y,z]).forEach((v,i)=>touch.vectors[f][i]+=k?v:-v)
      }
    }
    return sides
  }
  state(tactile) {
    const senses=tactile?this.sense():[]
    return this.hands.map(({target,joints,mount,site},side)=>({
      target:target.slice(6),measured:joints.map(i=>degrees(this.d.qpos[i])),
      flange:Array.from(this.d.site_xmat.subarray(9*site,9*site+9)),
      touch:senses[side],offset:target.slice(0,3),rotation:target.slice(3,6),
      wrist_mm:mount.map((x,i)=>(this.d.site_xpos[3*site+i]-x)*1000)
    }))
  }
  plan(action) {
    const {type,deg,mm,steps,side}=action
    if(!Number.isInteger(steps)||steps<1||steps>this.cfg.budget)throw Error('steps')
    if(!(this.hands.length===2?[0,1,2]:[0]).includes(side))throw Error('hand')
    if(type==='deck'&&(!Array.isArray(action.targets)||action.targets.length!==this.hands.length))throw Error('targets')
    const targets=this.hands.map((h,i)=>{
      if((side!==i&&side!==2)||type==='hold')return h.target
      if(type==='deck') {
        const q=action.targets[i]
        validate(q,[...h.bounds,...h.ranges])
        return q.slice()
      }
      if(type==='wrist') {
        validate(mm,h.bounds.slice(0,3))
        validate(deg,h.bounds.slice(3))
        return [...mm,...deg,...h.target.slice(6)]
      }
      if(type!=='angles')throw Error('action')
      validate(deg,h.ranges)
      return [...h.target.slice(0,6),...deg]
    })
    this.spherical=type==='deck'
    this.initial=this.hands.map(h=>h.target)
    this.hands.forEach((h,i)=>h.target=targets[i])
    this.duration=steps
    return steps
  }
  step(i) {
    const action=[]
    const t=smooth(Math.min(1,(i+1)/Math.ceil(this.duration*.65)))
    for(const [index,h] of this.hands.entries()) {
      const target=mix(this.initial[index],h.target,t)
      // Respect the shortest angular path when a jog crosses the Euler seam.
      const rotation=this.spherical?blend(orientation(this.initial[index].slice(3,6),h.quat),
        orientation(h.target.slice(3,6),h.quat),t):orientation(target.slice(3,6),h.quat)
      const values=[...h.mount.map((p,j)=>p+target[j]*.001),
        ...rotation,...h.nativeOrder.map(j=>target[j+6]*RAD)]
      values.forEach((x,j)=>action[23*h.slot+j]=x)
    }
    this.lastAction=action
    this.metrics=advance(this.cfg,this.mj,this.d,this.judge,action)
  }
}
