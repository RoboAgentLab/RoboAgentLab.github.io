// Controls are generated from the task's actual actuator map. In particular,
// left and right do not have a consistent order across the camera rigs.
export const digits=['thumb','index','middle','ring','pinky']
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const plus=(a,b)=>a.map((x,j)=>x+b[j])
const scale=(a,s)=>a.map(x=>x*s)
const column=(pose,j)=>[pose[3+j],pose[6+j],pose[9+j]]
const orientation=(pose,v)=>[0,1,2].map(i=>dot(pose.slice(3+i*3,6+i*3),v))
const rotate=(p,axis,a)=>plus(plus(scale(p,Math.cos(a)),scale(cross(axis,p),Math.sin(a))),scale(axis,dot(axis,p)*(1-Math.cos(a))))
const identify=n=>/^(?:left|l)_|_L_J\d/i.test(n)?'left':'right'
const finger=n=>digits.findIndex(x=>n.toLowerCase().split('_').includes(x))
export const sliderUnits=n=>/(^|_)wrist_[xyz]$/i.test(n)?'mm':'°'
export const factor=n=>sliderUnits(n)==='mm'?1000:180/Math.PI

export function maps(cfg) {
  const indices=cfg.labels.map((_,i)=>i)
  const result={}
  for(const side of ['left','right']){
    const all=indices.filter(i=>identify(cfg.labels[i])===side)
    if(!all.length)continue
    const arm=all.filter(i=>finger(cfg.labels[i])<0)
    const fingers=digits.map((_,j)=>all.filter(i=>finger(cfg.labels[i])===j))
    const palm=cfg.bodyNames.findIndex(n=>n===side+'_hand_C_MC'||n===side[0]+'_hand_palm')
    if(palm<0 || ![6,7].includes(arm.length) || fingers.some(t=>t.length<4))throw Error('Unexpected hand layout')
    result[side]={all,arm,fingers,palm}
  }
  return result
}

// Small damped least-squares solve. All candidate evaluations use a separate
// MuJoCo data object for forward kinematics. Only motor targets are returned.
function solve(a,y) {
  const b=a.map((r,i)=>[...r,y[i]])
  for(let i=0;i<6;i++){
    let pivot=i
    for(let j=i+1;j<6;j++)if(Math.abs(b[j][i])>Math.abs(b[pivot][i]))pivot=j
    ;[b[pivot],b[i]]=[b[i],b[pivot]]
    const s=b[i][i]
    for(let k=i;k<7;k++)b[i][k]/=s
    for(let j=0;j<6;j++){
      if(j===i)continue
      const f=b[j][i]
      for(let k=i;k<7;k++)b[j][k]-=f*b[i][k]
    }
  }
  return b.map(row=>row[6])
}

function wrist(cfg,engine,map,base,axis,delta,local) {
  if(cfg.locked)throw Error('Wrist locked by the task')
  const first=engine.pose(map.palm,base), vector=[0,0,0]
  vector[axis%3]=1
  const dir=local?orientation(first,vector):vector
  const target=plus(Array.from(first.slice(0,3)),scale(dir,axis<3?delta:0))
  const dirs=[0,1,2].map(j=>rotate(column(first,j),dir,axis<3?0:delta))
  const out=base.slice()
  let best=out.slice(),score=Infinity,initial=0
  for(let iter=0;iter<40;iter++){
    const p=engine.pose(map.palm,out)
    const dp=target.map((x,i)=>x-p[i])
    const rot=scale(dirs.map((a,j)=>cross(column(p,j),a)).reduce(plus),.5)
    const errors=[...dp,...scale(rot,.16)], mag=dot(errors,errors)
    if(iter===0)initial=mag
    if(mag<score){best=out.slice();score=mag}
    if(mag<1e-11)break
    const J=errors.map((_,r)=>map.arm.map(i=>p[12+r*cfg.components+i]*(r<3?1:.16)))
    const A=J.map((row,i)=>J.map((other,j)=>dot(row,other)+(i===j?.0001:0)))
    const correction=solve(A,errors)
    const dq=map.arm.map((_,j)=>dot(correction,J.map(row=>row[j])))
    const w=.14/Math.max(.14,...dq.map(Math.abs))
    map.arm.forEach((i,j)=>{out[i]=clamp(out[i]+w*dq[j],...cfg.control[i])})
  }
  return {out:best,limited:score>initial*.0025}
}

export const rates=[
  {translation:.01,rotation:5*Math.PI/180,curl:.05,trim:.1},
  {translation:.03,rotation:15*Math.PI/180,curl:.2,trim:.3},
  {translation:.1,rotation:30*Math.PI/180,curl:.5,trim:.5}
]
const shapes={
  pinch:[1,1,0,0,0],tripod:[1,1,1,0,0],wrap:[1,1,1,1,1],hook:[0,1,1,1,1]
}
const spread=n=>/_(?:AA|abd)$/i.test(n)
function target(cfg,n,curl,thumb,hook) {
  if(spread(n))return thumb&&cfg.hand==='wuji'?-curl*.54:0
  if(thumb){
    if(/cmc/i.test(n))return curl*(cfg.hand==='wuji'?1.08:1.62)
    return .94*curl
  }
  if(/_CMC$/i.test(n))return .33*curl
  if(/mcp/i.test(n))return (hook?.13:1.33)*curl
  return (/pip/i.test(n)?1.53:1.16)*curl
}

export function prepare(cfg,engine,mapping,prior,cmd) {
  const rate=rates[cmd.rate]
  const posture=structuredClone(prior)
  const {pose,grasp}=posture
  let limited=false
  if(cmd.kind==='joint'){
    for(const [index,v] of Object.entries(cmd.values)){
      const i=Number(index)
      if(!Number.isInteger(i)||i<0||i>=pose.length||!Number.isFinite(v))throw Error('Invalid motor target')
      if(cfg.locked&&mapping.right.arm.includes(i))throw Error('Wrist locked by the task')
      pose[i]=clamp(v,...cfg.control[i])
    }
  } else if (cmd.kind!=='hold'){
    const sides=cmd.side==='both'?Object.keys(mapping):[cmd.side]
    for(const side of sides){
      const map=mapping[side],g=grasp[side]
      if(cmd.kind==='wrist'){
        if(!Number.isInteger(cmd.axis)||cmd.axis<0||cmd.axis>5)throw Error('Invalid wrist axis')
        const delta=cmd.sign*(cmd.axis<3?rate.translation:rate.rotation)
        const r=wrist(cfg,engine,map,pose,cmd.axis,delta,cmd.local)
        limited ||= r.limited
        for(const i of map.arm)pose[i]=r.out[i]
      } else if(cmd.kind==='preset'||cmd.kind==='curl'){
        if(cmd.kind==='preset'){
          g.shape=cmd.shape
          g.curl=.35
        } else if(cmd.sign===0){
          g.curl=0
        } else {
          g.curl=clamp(g.curl+cmd.sign*rate.curl,0,1)
        }
        map.fingers.forEach((joints,j)=>{
          const value=shapes[g.shape][j]*g.curl
          for(const i of joints)pose[i]=clamp(target(cfg,cfg.labels[i],value,j===0,g.shape==='hook'),...cfg.control[i])
        })
      } else if(cmd.kind==='trim'){
        const group=map.fingers[cmd.finger]
        for(const i of group){
          const n=cfg.labels[i]
          if(cmd.base!==spread(n))continue
          pose[i]=clamp(pose[i]+rate.trim*cmd.sign,...cfg.control[i])
          if(cmd.base)break
        }
      } else throw Error('Unknown action')
    }
  }
  if(!pose.every((x,i)=>Number.isFinite(x)&&x>=cfg.control[i][0]-1e-9&&x<=cfg.control[i][1]+1e-9))
    throw Error('Actuator range')
  if(cfg.locked && mapping.right.arm.some(i=>pose[i]!==cfg.initial[i]))throw Error('Wrist lock')
  if(!Number.isInteger(cmd.steps)||cmd.steps<1||cmd.steps>cfg.budget)throw Error('Invalid duration')
  return {posture,limited}
}

export function initial(cfg,mapping) {
  return {pose:cfg.initial.slice(),grasp:Object.fromEntries(Object.keys(mapping).map(side=>[side,{shape:'wrap',curl:0}]))}
}

export function segment(from,to,start,end,length) {
  const nu=from.length
  const block=new Float64Array((end-start)*nu)
  for(let j=start;j<end;j++){
    const t=(j+1)/length
    const w=t*t*(3-2*t)
    for(let i=0;i<nu;i++)block[(j-start)*nu+i]=j===length-1?to[i]:from[i]+w*(to[i]-from[i])
  }
  return block
}

export function contactMap(checkpoint) {
  const m=checkpoint.model,ids=m.data.geom_bodyid
  return ids.map(b=>{
    const seen=new Set()
    while(b>0&&!seen.has(b)){
      seen.add(b)
      const n=m.names.body[b],f=finger(n)
      if(f>=0)return {side:identify(n),finger:f}
      if(/hand_C_MC|hand_palm|wuji_[lr]_wrist/.test(n))return {side:identify(n),finger:5}
      b=m.data.body_parentid[b]
    }
    return null
  })
}
export function forceReadout(contactList,owners) {
  const out={left:[0,0,0,0,0,0],right:[0,0,0,0,0,0]}
  for(const [a,b,,fn] of contactList){
    const first=owners[a],second=owners[b]
    if(first&&second&&first.side===second.side)continue
    for(const m of [first,second])if(m)out[m.side][m.finger]+=Math.max(0,fn)
  }
  return out
}
