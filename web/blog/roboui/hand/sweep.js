// Browser adaptation of the MIT RevoSim sweep (BrainCo, 2026).
// Both prescribed trajectories use their own release data. Left-hand points
// are reflected into the right-hand rig for contact solves, then reflected back.
import { add, clip, cross, digits, length, mat, mix, pos, rot, scale, smooth, sub, unit, world } from './math.js'
import { Contacts, buildDiffusion } from './contacts.js'

export const phases = [
  ['tip',1.2,4], ['pip',1.4,3], ['mcp',1.4,4], ['pip_side_A',1.4,2.5],
  ['pip_side_B',1.4,2.5], ['mcp_side',1.4,3], ['palm',2,10]
]
export const duration = 41
const radius = .004
const reflect = ([x,y,z])=>[x,-y,z]
const body = (cfg,name)=>{
  const id=cfg.bodies.indexOf(name.replace('left_','right_').replace('plam','palm'))
  if (id<1) throw Error('No link for '+name)
  return id
}

function spread(mj,m,d,cfg,sweep) {
  mj.mj_resetData(m,d)
  if(cfg.probes){mj.mj_forward(m,d);return}
  d.qpos[2]=.18
  cfg.joints.forEach((joint,i)=>{d.qpos[cfg.order[i]]=sweep.splay[joint]||0})
  d.ctrl.set(d.qpos.subarray(0,m.nu))
  mj.mj_forward(m,d)
}

// Stable map in the open-hand pose; values remain attached to original IDs
// even when the hand closes, fingers cross or the camera moves.
export function projection(mj,m,cfg,layout) {
  const d=new mj.MjData(m)
  try {
    spread(mj,m,d,cfg,layout.right.sweep)
    return ['left','right'].map(side=>{
      const left=side==='left'
      const wrist=pos(d,cfg.palm)
      return layout[side].regions.map(({region,body:name,start,stop,ids,points})=>{
        const id=body(cfg,name)
        return {region,start,stop,ids,xy:points.map(p=>{
          const v=world(d,id,left?reflect(p):p)
          return [(left?-1:1)*(v[2]-wrist[2])*1000,(v[0]-wrist[0])*1000]
        })}
      })
    })
  } finally { d.delete() }
}

// Arc-length parameterization prevents the probes from stalling at dense samples.
function path(cfg,d,src,left) {
  const id=body(cfg,src.link)
  const points=src.points.map(p=>world(d,id,left?reflect(p):p))
  const normals=src.normals.map(v=>rot(mat(d,id),left?reflect(v):v))
  const dist=[0]
  for(let i=1;i<points.length;i++) dist.push(dist[i-1]+length(sub(points[i],points[i-1])))
  const total=dist.at(-1)
  return (u,offset)=>{
    if(total<1e-9) {
      let tangent=cross(normals[0],[1,0,0])
      if (length(tangent)<.1) tangent=cross(normals[0],[0,0,1])
      return add(add(points[0],scale(normals[0],offset)),scale(unit(tangent),.0004*Math.sin(u*2*Math.PI)))
    }
    const s=total*u
    let k=1
    while(k<dist.length-1 && s>=dist[k]) ++k
    const a=(s-dist[k-1])/(dist[k]-dist[k-1]||1)
    return add(mix(points[k-1],points[k],a),scale(unit(mix(normals[k-1],normals[k],a)),offset))
  }
}

function trajectory(cfg,d,plan,left) {
  const segments=[]
  let last, start=0
  for(const [key,travel,press] of phases) {
    const routes=digits.map(f=>path(cfg,d,plan.phases[key][f],left))
    const hover=key.includes('side')?.0055:.012
    const gap=key==='tip'?.0008:key==='palm'?-.0018:.0002
    const entry=routes.map(p=>p(0,hover))
    const from=last||routes.map(p=>add(p(0,0),[0,.045,0]))
    segments.push({key,from,entry,routes,hover,gap,travel,press,start})
    last=routes.map(p=>p(0,gap))
    start+=travel+press
  }
  return t=>{
    const s=segments.find(e=>t<e.start+e.travel+e.press)
    if(!s) return {key:'release',down:false,xyz:last.map(p=>add(p,[0,.045*smooth(clip((t-start)/1.8,0,1)),0]))}
    const {key,from,entry,routes,hover,gap,travel,press}=s
    const tau=t-s.start-travel
    if (tau<0) {
      const k=(t-s.start)/travel
      return {key,down:false,xyz:from.map((a,i)=>{
        const b=entry[i], h=Math.max(a[1],b[1])+.045+i*.012
        const A=[a[0],h,a[2]], B=[b[0],h,b[2]]
        if(k<.25) return mix(a,A,smooth(k*4))
        if(k<.75) return mix(A,B,smooth((k-.25)*2))
        return mix(B,b,smooth((k-.75)*4))
      })}
    }
    const u=.5-.5*Math.cos((key==='palm'?4:2)*Math.PI*clip((tau-.6)/(press-.6),0,1))
    const dr=hover+(gap-hover)*smooth(clip(tau/.6,0,1))
    return {key,down:true,xyz:routes.map(p=>p(u,dr))}
  }
}

function sample(points,xyz) {
  const values=new Float32Array(points.length)
  for(let i=0;i<points.length;i++) {
    const p=points[i]
    for(const ball of xyz) {
      const distance=Math.hypot(p[0]-ball[0],p[1]-ball[1],p[2]-ball[2])
      values[i]=Math.max(values[i],clip((radius-distance)*500,0,1))
    }
  }
  return values
}

const hz=240, block=24
// RevoSim's ten 20 g spheres are driven by damped springs. The target path
// is prescribed, but a sphere can deflect, roll, lose contact or lag behind.
function drive(d,route) {
  const forces=[]
  const k=route.key==='tip'?180:360
  for(let i=0;i<5;i++) {
    const target=route.xyz[i]
    const force=target.map((x,j)=>k*(x-d.qpos[7*i+j])-3.8*d.qvel[6*i+j]+(j===2?.1962:0))
    const clipped=scale(force,Math.min(1,3/(length(force)||1)))
    d.qfrc_applied.set(clipped,6*i)
    forces.push(clipped)
  }
  return forces
}

function snapshot(d) {
  return {q:d.qpos.slice(),v:d.qvel.slice(),a:d.qacc_warmstart.slice()}
}

function advance(mj,m,{d,trace,cache},tick) {
  // Save every 100 ms so arbitrary seek and normal playback solve the same
  // initial-value problem. Display frame rate never changes the simulation dt.
  const start=Math.min(Math.floor(tick/block),cache.length-1)
  const {q,v,a}=cache[start]
  d.qpos.set(q); d.qvel.set(v); d.qacc_warmstart.set(a)
  d.time=start*block/hz
  for(let i=start*block;i<tick;i++){
    drive(d,trace(i/hz))
    mj.mj_step(m,d)
    if((i+1)%block===0 && i+1===cache.length*block)cache.push(snapshot(d))
  }
}

export class Sweep {
  constructor(mj,cfg,layout) {
    this.cfg=cfg
    this.mj=mj
    if (mj.mj_versionString()!==cfg.version)throw Error('MuJoCo version mismatch')
    const spec=mj.parseXMLString(cfg.xml)
    try { this.m=mj.mj_compile(spec) } finally { spec.delete() }
    const m=this.m
    if(!cfg.probes||m.nbody!==cfg.bodies.length+5||m.nq!==35||m.nv!==30)throw Error('probe geometry')
    this.contact=new Contacts(mj,m,cfg)
    this.projection=projection(mj,m,cfg,layout)
    this.hands=['left','right'].map((side,i)=>{
      const d=new mj.MjData(m)
      spread(mj,m,d,cfg,layout.right.sweep)
      const points=[]
      for (const region of layout[side].regions) {
        const id=body(cfg,region.body)
        region.points.forEach((p,k)=>points[region.start+k]=world(d,id,i?p:reflect(p)))
      }
      const trace=trajectory(cfg,d,layout[side].sweep,!i)
      trace(0).xyz.forEach((p,k)=>d.qpos.set(p,k*7))
      return {points,trace,d,cache:[snapshot(d)],diffuse:buildDiffusion(layout[side].regions)}
    })
  }
  frame(time) {
    const {mj,m,contact:c}=this
    if(!Number.isFinite(time))throw Error('time')
    const tick=Math.round(clip(time,0,duration)*hz), t=tick/hz
    const hands=this.hands.map((hand,side)=>{
      const {points,trace,d}=hand
      advance(mj,m,hand,tick)
      const route=trace(t),applied=drive(d,route)
      mj.mj_forward(m,d)
      c.read(d)
      const xyz=digits.map((_,i)=>Array.from(d.qpos.subarray(7*i,7*i+3)))
      const axes=side?c.axes:c.axes.map(([x,y,z,a,b,h])=>[x,-y,z,-a,b,-h])
      // Export link-local samples in the same frames as the fingertip
      // wrenches, and probe positions and spring loads in the displayed world.
      const patches=side?c.patches:c.patches.map(group=>group.map(patch=>({
        ...patch,p:reflect(patch.p),f:reflect(patch.f)
      })))
      const shift=side?.135:2*pos(d,this.cfg.palm)[2]-.135
      const global=([x,y,z])=>[x,y,(side?z:-z)+shift]
      return {key:route.key,down:route.down,xyz:xyz.map(global),target:route.xyz.map(global),
        applied:side?applied:applied.map(([x,y,z])=>[x,y,-z]),loads:c.probeLoads,force:c.force,
        axes,patches,...hand.diffuse(sample(points,xyz))}
    })
    const d=this.hands[1].d
    return {time:t,hands,xpos:d.xpos.slice(),xmat:d.xmat.slice()}
  }
  dispose() {
    this.contact.wrench.delete()
    this.hands.forEach(({d})=>d.delete())
    this.m.delete()
  }
}
