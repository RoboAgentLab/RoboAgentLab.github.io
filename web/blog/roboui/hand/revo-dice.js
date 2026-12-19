// Independent free bodies. Use the published 2 / 5 targets and the two
// distal contact checks on each die. Both pieces start with 3 facing up.
// A shared roll command is mirrored so the two wrists can turn symmetrically.
import { RAD, mat, pos } from './math.js'
import {ink,bright,orange,steelDark,aqua,disc,box} from './revo-parts.js?v=8'

const edge=.028, half=edge/2
const mass=.025, inertia=Array(3).fill(mass*edge**2/6)
const dots=[[[0,0]],[[-1,-1],[1,1]],[[-1,-1],[0,0],[1,1]],
  [[-1,-1],[-1,1],[1,-1],[1,1]],[[-1,-1],[-1,1],[0,0],[1,-1],[1,1]],
  [[-1,-1],[-1,0],[-1,1],[1,-1],[1,0],[1,1]]]

function die(left){
  const parts=[box(0,0,0,edge,edge,edge,left?aqua:ink)]
  dots.forEach((face,i)=>{
    const axis=Math.min(i,5-i),sign=i<3?1:-1
    for(const [u,v] of face){
      const p=[0,0,0]
      p[axis]=sign*(half-.0016)
      p[(axis+1)%3]=u*half*.54
      p[(axis+2)%3]=v*half*.54
      parts.push({shape:'sphere',p,size:[half*.2],color:(!left&&i===4)||(left&&i===1)?orange:bright,hit:false,rx:0,rz:0})
    }
  })
  return parts
}
// Static pinch postures in the same joint order as the sliders. Calibrated
// once per hand. No object poses or contacts enter these targets.
const pinch={
  sharpa:[8.09,10.58,73.43,30.48,20,13.82,75.4,60.47,7.84,-10,12.58,19.91,5.58,13.64,-1.61,0,5.59,73.59,-20,64.98,-2.52,49.59],
  revo:[-8,52.22,14.29,26.41,-17.25,33.64,50.31,52.53,-15.76,-5,22.73,31.93,0.63,2,21.21,23.84,51.25,44.97,39.77,44.29,34.22]
}
export function diceGrasps(cfg){
  const home=cfg.grasps[0], first=Math.min(...cfg.order)
  return [0,.63,1,1.04].map(t=>{
    const row=home.slice()
    cfg.order.forEach((j,i)=>{
      const [min,max]=cfg.ranges[j]
      const x=home[j-first]
      row[j-first]=Math.min(max,Math.max(min,x+(pinch[cfg.robot][i]*RAD-x)*t))
    })
    return row
  })
}
export function dice(){
  const rise=.012, standHeight=.061+rise-half, spacing=.17
  const fixed=[]
  for(const s of [-spacing,spacing]){
    fixed.push(disc(0,s,-half-standHeight/2,.008,standHeight,steelDark),
      disc(0,s,-half-standHeight+.003,.048,.006,ink),
      disc(0,s,-half-.003,.012,.006,bright))
  }
  return {moving:die(false),fixed,rise,mass,inertia,com:[0,0,0],at:[0,-spacing,0],
    extra:[{key:'left_die',parts:die(true),at:[0,spacing,0],mass,inertia}],
    free:{kind:'pair',dice:true,spacing,pivot:true,roll:110}}
}
export function checkDice(s,cfg,d,c){
  const b=cfg.item
  const heights=[b+2,b].map(i=>1000*(pos(d,i)[2]-cfg.origin[2]))
  s.height=Math.min(...heights)
  const z=[mat(d,b+2)[7],-mat(d,b)[7]]
  s.tilt=z.map(v=>Math.acos(Math.max(-1,Math.min(1,v)))/RAD)
  s.angle=Math.max(...s.tilt)
  s.pads=c.diceLoad.map(row=>row.filter(load=>load>.05).length)
  const grasp=s.pads.every(n=>n>=2)
  const target=z.every(v=>v>=.985)
  const k=cfg.kp.length
  const steady=[k,k+6].every(j=>Math.hypot(...d.qvel.slice(j,j+3))<.012&&Math.hypot(...d.qvel.slice(j+3,j+6))<.14)
  if(s.height< -15){s.outcome='dropped';return}
  s.phase=!grasp?'grasp':!target?'turn':'hold'
  s.held=grasp&&target&&steady?s.held+5:0
  s.required=250
  if(s.held>=s.required)s.outcome='success'
}
