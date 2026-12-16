// Endpoints are from the original task evaluators, with distances in metres.
// A GUI submit never supplies success or changes a physical state.
import { clip, dot, length, scale, sub } from '../math.js'
export const xyz=(v,i)=>Array.from(v.subarray(3*i,3*i+3))

// Gymnasium Robotics uses intrinsic XYZ and the signed quaternion product.
// In particular simply taking abs(dot(a,b)) changes some native outcomes.
function euler(q) {
  const [w,x,y,z]=q, s=2/q.reduce((v,x)=>v+x*x,0)
  const m02=s*(x*z+w*y), m12=s*(y*z-w*x), m22=1-s*(x*x+y*y)
  const cy=Math.hypot(m22,m12), singular=cy<=4*Number.EPSILON
  return [singular?0:-Math.atan2(m12,m22),-Math.atan2(-m02,cy),
    singular?-Math.atan2(-s*(x*y+w*z),1-s*(x*x+z*z)):-Math.atan2(s*(x*y-w*z),1-s*(y*y+z*z))]
}
function quaternion([rx,ry,rz]) {
  const [x,y,z]=[rx,ry,rz].map(v=>Math.sin(v/2))
  const [a,b,c]=[rx,ry,rz].map(v=>Math.cos(v/2))
  return [a*b*c-x*y*z,x*b*c+a*y*z,a*y*c-x*b*z,a*b*z+x*y*c]
}

export function shadow(cfg,d) {
  if(cfg.tips) {
    const points=cfg.tips.flatMap(i=>xyz(d.site_xpos,i))
    const distance=length(sub(points,cfg.goal))
    return {success:distance<cfg.distance,distance}
  }
  const pose=Array.from(d.qpos.subarray(cfg.object,cfg.object+7))
  let q=pose.slice(3)
  const goal=cfg.goal.slice(3)
  if(cfg.ignoreZ) {
    const [x,y]=euler(q)
    q=quaternion([x,y,euler(goal)[2]])
  }
  const angle=2*Math.acos(clip(q.reduce((s,v,i)=>s+goal[i]*v,0),-1,1))
  const distance=cfg.position?length(sub(pose.slice(0,3),cfg.goal)):0
  return {success:distance<cfg.distance&&angle<cfg.rotation,angle,distance}
}

export function adroit({id,ref:r},d) {
  const site=i=>xyz(d.site_xpos,i)
  if(id==='adroit-door') {
    const hinge=d.qpos[r.door_hinge_addrs]
    return {hinge,success:hinge>=1.35}
  }
  if(id==='adroit-hammer') {
    const distance=length(sub(site(r.target_obj_site_id),site(r.goal_site_id)))
    return {distance,success:distance<.01}
  }
  const object=xyz(d.xpos,r.obj_body_id)
  if(id==='adroit-relocate') {
    const distance=length(sub(object,site(r.target_obj_site_id)))
    return {distance,success:distance<.1}
  }
  if(id!=='adroit-pen')throw Error(id)
  const direction=(a,b,l)=>scale(sub(site(a),site(b)),1/l)
  const distance=length(sub(object,site(r.eps_ball_site_id)))
  const alignment=dot(direction(r.obj_t_site_id,r.obj_b_site_id,r.pen_length),
    direction(r.tar_t_site_id,r.tar_b_site_id,r.tar_length))
  return {distance,alignment,success:distance<.075&&alignment>.95}
}

export class Melody {
  constructor(cfg) {
    this.cfg=cfg
    this.cursor=[0,0]
    this.armed=[true,true]
    this.dwell=0
  }
  step(q) {
    const {tracks,keys}=this.cfg
    for(let i=0;i<2;i++) {
      const key=tracks[i][this.cursor[i]]
      if(key===undefined)continue
      const depth=q[keys[key]]
      if(depth<.002)this.armed[i]=true
      if(this.armed[i]&&depth>.004) {
        this.cursor[i]++
        this.armed[i]=false
      }
    }
    if(this.cursor[0]===7&&this.cursor[1]===7)this.dwell++
  }
  read(q) {
    const depth=this.cfg.tracks.map(s=>[s[0],s[2],s[4]].map(k=>q[this.cfg.keys[k]]))
    return {depth,notes:this.cursor.slice(),armed:this.armed.slice(),dwell:this.dwell,
      success:this.dwell*this.cfg.timestep>=.5}
  }
}
