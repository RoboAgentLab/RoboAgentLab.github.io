// Cartesian controls for the RevoBench fixtures. No access to object transforms,
// the judge, or sensor state. Positions in mm, controller angles in degrees.
// Quaternions are scalar-first. The tool frame is world-aligned at home.
import {RAD, add, sub, scale, length, clip, dot, cross} from './math.js'

function check(v,n=3) {
  if(!Array.isArray(v)||v.length!==n||!v.every(Number.isFinite))throw Error('range')
}
function unit(q){
  check(q,4)
  const n=length(q)
  if(n<1e-7||!Number.isFinite(n))throw Error('quaternion')
  return scale(q,1/n)
}
function mul([w,...a],[v,...b]){
  return [w*v-dot(a,b),...add(add(scale(b,w),scale(a,v)),cross(a,b))]
}
const turn=([w,...a],vector)=>add(vector,scale(cross(a,add(scale(vector,w),cross(a,vector))),2))
const clean=v=>Math.round(v*1e6)/1e6
const zero=[0,0,0]
export function quat(angles) {
  check(angles)
  const [a,b,c]=angles.map(x=>Math.cos(x*RAD*.5)),[x,y,z]=angles.map(x=>Math.sin(x*RAD*.5))
  return [a*b*c+x*y*z,x*b*c-a*y*z,a*y*c+x*b*z,a*b*z-x*y*c]
}
export function angles(q) {
  const [w,x,y,z]=unit(q)
  return [Math.atan2(2*(w*x+y*z),1-2*(x*x+y*y)),
    Math.asin(clip(2*(w*y-z*x),-1,1)),Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z))].map(v=>clean(v/RAD))
}

// The wrist moves around a physical fixture pivot on some stands. Keep
// this transform identical to the controller's arc. The guide is a fixed
// offset from the palm. It is not a prediction of fingertip contact.
export function geometry(cfg) {
  const mount=scale(cfg.mount,1000), origin=scale(cfg.origin,1000)
  if(cfg.wrists)return {origin,mode:'none',hinge:origin,
    mount:scale(cfg.wrists[0],1000),mountL:scale(cfg.wrists[1],1000),
    guide:scale(cfg.guides[0],1000),guideL:scale(cfg.guides[1],1000)}
  const hinge=cfg.pivot?scale(cfg.pivot,1000):origin
  const mode=cfg.pivot?(cfg.axis[0]?'x':'z'):cfg.free?.pivot||cfg.pair?'xyz':
    cfg.fixture==='rotate_knob'?'z':'none'
  const guide=cfg.pair?[origin[0],-170,origin[2]]:origin
  return {mount,origin,hinge,mode,guide,separate:!!cfg.free?.dice}
}
export function reference(g,deg,ref,left=false){
  if(ref==='control')return zero
  const mirror=([x,y,z])=>[x,-y,z]
  const mount=left?g.mountL||mirror(g.mount):g.mount
  const guide=left?g.guideL||mirror(g.guide):g.guide
  const a=g.mode==='x'?[deg[0],0,0]:g.mode==='z'?[0,0,deg[2]]:deg
  const pivot=g.separate?guide:g.hinge
  const wrist=g.mode==='none'?mount:add(pivot,turn(quat(a),sub(mount,pivot)))
  if(ref==='wrist')return sub(wrist,g.origin)
  if(ref==='guide')return sub(add(wrist,turn(quat(deg),sub(guide,mount))),g.origin)
  throw Error('reference')
}
export function readPose(g,frame,ref,left=false) {
  return [...add(frame.offset,reference(g,frame.rotation,ref,left)),...quat(frame.rotation)]
}
export function targetPose(g,p,ref,left=false){
  check(p,7)
  const deg=angles(p.slice(3))
  return {mm:sub(p.slice(0,3),reference(g,deg,ref,left)).map(clean),deg}
}

export function delta(frame,values,space){
  check(values,6)
  const shift=values.slice(0,3),r=values.slice(3)
  if(shift.some(x=>Math.abs(x)>100)||r.some(x=>Math.abs(x)>.5))throw Error('range')
  if(shift.every(x=>Math.abs(x)<2)&&r.every(x=>Math.abs(x)<.02))throw Error('small')
  const q=quat(frame.rotation),d=quat(scale(r,1/RAD))
  // World increments act on the left about the task frame origin.
  // Tool increments act on the right about the current control point.
  if(space==='world')return {mm:add(turn(d,frame.offset),shift).map(clean),deg:angles(mul(d,q))}
  if(space==='tool')return {mm:add(frame.offset,turn(q,shift)).map(clean),deg:angles(mul(q,d))}
  throw Error('space')
}
export function nudge(frame,index,amount){
  const v=[...zero,...zero]
  v[index]=index<3?amount:amount*RAD
  return delta(frame,v,index<3?'world':'tool')
}
export function command({mm,deg},frame,bounds,hand,control) {
  check(mm);check(deg)
  const checkLimits=(m,d)=>{
    if([...m,...d].some((v,j)=>v<bounds[j][0]||v>bounds[j][1]))throw Error('reach')
  }
  checkLimits(mm,deg)
  const left=frame.left
  if(!['left','right','both'].includes(hand)||!left&&hand!=='both')throw Error('hand')
  if(left&&hand==='both')checkLimits(add(mm,sub(left.offset,frame.offset)),add(deg,sub(left.rotation,frame.rotation)))
  const start=hand==='left'?left:frame
  if(length(sub(mm,start.offset))+length(sub(deg,start.rotation))<1e-7)throw Error('unchanged')
  return {type:'wrist',mm,deg,via:'tacdive',control,...(hand==='both'?{}:{hand})}
}
// Use only the visible surface point. Never include an object identity,
// ground truth pose or grasp recommendation. The approach is a sequence
// of ordinary wrist commands, not a teleport or a collision planner.
export function hover(g,frame,point,hand) {
  check(point)
  if(frame.left&&hand==='both')throw Error('single')
  const s=hand==='left'?frame.left:frame
  const goal=sub(add(point,[0,0,40]),reference(g,s.rotation,'guide',hand==='left')).map(clean)
  const [x,y,z]=s.offset,h=Math.max(z,goal[2])
  const goals=[[x,y,h],[goal[0],goal[1],h],goal]
  let from=s.offset
  const out=[]
  for(const mm of goals){
    if(length(sub(mm,from))<.01)continue
    out.push({mm,deg:s.rotation.slice()})
    from=mm
  }
  if(!out.length)throw Error('unchanged')
  return out
}

// Each side keeps its own target. A shared increment is only safe when
// the two hands start together and both still need to make contact.
export function nextClosure(sides, step) {
  const open=sides.filter(s=>!s.contact&&s.percent<100).sort((a,b)=>a.percent-b.percent)
  if(!open.length)return null
  const {hand,percent}=open[0]
  const together=open.length===2&&open[1].percent===percent
  return {hand:together?'both':hand,percent:Math.min(100,percent+step)}
}
