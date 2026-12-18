import { clip, RAD } from './math.js'

// The four sliders address disjoint sets of joints. Keep the native hand
// calibration, including the extra little-finger joint on Sharpa W01.
export const stepMM=[1,5,10,25]
export const stepDeg=[1,5,10]
export const stepGrip=[1,5,10]
export const pad=[
  [[2,1],[0,1],[2,-1],[1,1],[0,-1],[1,-1]],
  [[0,-1],[1,-1],[0,1],[2,1],[1,1],[2,-1]]
]

export function moveWrist(frame,rotate,index,step,bounds){
  const [axis,sign]=pad[Number(rotate)][index]
  const q=[...frame.offset,...frame.rotation]
  q[axis+(rotate?3:0)]+=sign*step
  if(q.some((v,i)=>!Number.isFinite(v)||v<bounds[i][0]||v>bounds[i][1]))throw Error('reach')
  return {type:'wrist',mm:q.slice(0,3),deg:q.slice(3),via:'dock',pad:index}
}

export function calibrate(cfg){
  const start=cfg.robot==='sharpa'?(cfg.leftOnly?41:12):6
  const stops=cfg.grasps.map(angles=>cfg.order.map(j=>angles[j-start]/RAD))
  if(![21,22].includes(cfg.order.length)||stops.length!==4||!stops.flat().every(Number.isFinite))
    throw Error('Invalid grasp calibration')
  const group=cfg.joints.map((s,i)=>{
    if(i>=cfg.order.length-5)
      return i<cfg.order.length-3||s.endsWith('_AA')?2:3
    return /_(PIP|DIP)(?:_joint)?$/i.test(s)?1:0
  })
  if(new Set(group).size!==4)throw Error('Invalid finger groups')
  return {group,stops}
}

function posture(stops,p,i){
  const a=[0,50,80,100], k=p<=50?0:p<=80?1:2
  const f=(p-a[k])/(a[k+1]-a[k])
  return stops[k][i]+(stops[k+1][i]-stops[k][i])*f
}

// Editing one synergy preserves the other targets, including manual edits.
export function mixCommand(frame,details,index,percent) {
  if(!Number.isInteger(index)||index<0||index>=4||!Number.isFinite(percent)||percent<0||percent>100)throw Error('range')
  const {group,stops}=details.dock
  const deg=frame.target.map((v,j)=>group[j]!==index?v:clip(posture(stops,percent,j),...details.ranges[j]))
  return {type:'angles',deg,group:index,percent,via:'dock'}
}

export function readMix(frame,details){
  const {group,stops}=details.dock
  const total=[Infinity,Infinity,Infinity,Infinity],amount=new Array(4)
  for(let p=0;p<=100;p++){
    const e=[0,0,0,0]
    frame.target.forEach((v,j)=>e[group[j]]+=(clip(posture(stops,p,j),...details.ranges[j])-v)**2)
    for(let i=0;i<4;i++)if(e[i]<total[i]){
      amount[i]=p
      total[i]=e[i]
    }
  }
  return amount.map((p,i)=>({percent:p,manual:total[i]>.04}))
}

export const pinch=loads=>!!loads&&loads[0]>=.05&&loads.slice(1).some(x=>x>=.05)
export const contact=touch=>pinch(touch?.digitLoad)&&(!touch.leftLoad||pinch(touch.leftLoad))
