// GUI command adapters for the Franka + Allegro DexJoCo tasks.
// All targets are expressed in the same GUI order as the editor. dex.js is
// responsible for mapping these into the native right-first actuator order.
import { clip, RAD } from '../math.js'

export const decks=['dexrua','cockpit']
export const reachKeys=['sw','da','qe','jl','ki','uo']
export const taps=['ad','sw','qe']
export const strides=[[10,5,.05,.1],[30,15,.20,.3],[100,30,.50,.5]]
export const increments=[2,10,40]
export const presets=['7','8','9','0']
const radials=[
  [[-.29,1.46,1.53,.45],[0,.2,.2,.1],[0,.2,.2,.1],[1.39,.1,1.31,.5]],
  [[-.25,1.28,1.36,.5],[.12,1.28,1.36,.5],[0,.3,.2,.1],[1.39,.25,1.23,.5]],
  [[0,1.26,1.35,1.05],[0,1.26,1.35,1.05],[0,1.26,1.35,1.05],[1.28,.5,1.05,.7]],
  [[0,.34,1.56,1.3],[0,.34,1.56,1.3],[0,.34,1.56,1.3],[.55,.1,.25,.15]],
  [[0,.7,.9,.7],[0,.7,.9,.7],[0,.7,.9,.7],[1,.5,.5,.5]]
]
const palm=Array.from({length:16},(_,i)=>i===12?.263/RAD:0)

// The solver state survives a UI change. Preserve a matching preset or
// estimate the curl for incremental commands without overwriting the pose.
export function setupControls(cfg,key,frame,previous) {
  return {key,local:false,digit:0,step:1,armed:false,owner:false,close:false,keys:[],
    shapes:cfg.hands.map((_,i)=>{
      if(!frame?.commands)return {kind:2,curl:0}
      const {target}=frame.hands[i]
      const last=previous?.[i]
      if(last&&last.target.every((v,j)=>Math.abs(v-target[j])<1e-6))return {...last.shape}
      const wrap=radials[2].flat().map((a,k)=>a/RAD-palm[k])
      const dot=wrap.reduce((x,v,k)=>x+v*(target[k]-palm[k]),0)
      return {kind:2,curl:clip(dot/wrap.reduce((x,v)=>x+v*v,0),0,1),custom:true}
    })}
}

function fingers(target,index,left,key,u) {
  const q=target.slice(), shape={...u.shapes[index]}
  const [, ,amount,trim]=strides[u.step]
  const pose=p=>radials[p].flat().map((v,i)=>v/RAD*(left&&i<12&&i%4===0?-1:1))
  if(u.key==='cockpit'){
    if(key==='f')return [palm.slice(),shape]
    if(key==='g')return [pose(4),shape]
    const match=/^(finger|joint)(\d+)([+-])$/.exec(key)
    if(!match)throw Error('finger command')
    const [,part,num,sign]=match, j=Number(num)
    if(j>=(part==='finger'?4:16))throw Error('finger index')
    for(let i=0;i<q.length;i++)if(part==='finger'?(i>>2)===j&&i%4!==0:i===j)
      q[i]+=sign==='+'?5:-5
  }else if(presets.includes(key)) {
    shape.custom=false
    shape.kind=presets.indexOf(key)
    shape.curl=.35
    return [pose(shape.kind).map((p,i)=>palm[i]+shape.curl*(p-palm[i])),shape]
  }else if(['x','z','y'].includes(key)){
    const start=shape.curl
    shape.curl=key==='y'?0:clip(start+(key==='x'?amount:-amount),0,1)
    if(!shape.curl)return [palm.slice(),{...shape,custom:false}]
    const goal=pose(shape.kind)
    for(let i=0;i<16;i++)q[i]+=(goal[i]-palm[i])*(shape.curl-start)
  }else{
    shape.custom=true
    const k=u.digit*4
    if(key==='r'||key==='t')q[k]+=(key==='r'?-1:1)*trim/RAD*(left&&k<12?-1:1)
    else if(key==='f'||key==='g')for(let i=1;i<=3;i++)
      q[k+i]+=(key==='g'?1:-1)*trim/RAD*(i===3?.75:1)
    else throw Error('unknown command')
  }
  return [q,shape]
}

// Axes are +X, +Y, +Z followed by right-handed Rx, Ry, Rz. A keyboard
// shortcut in one layout can mean a different axis in another.
export function motionKey(key,ui) {
  const cockpit=ui.key==='cockpit'
  if(cockpit&&/^r[xyz][+-]$/.test(key))
    return [3+'xyz'.indexOf(key[1]),key[2]==='+'?5:-5]
  if(key.length!==1)return null
  const map=cockpit?taps:reachKeys
  const axis=map.findIndex(s=>s.includes(key))
  if(axis<0)return null
  const step=cockpit?increments[ui.step]:strides[ui.step][Number(axis>=3)]
  return [axis,map[axis][0]===key?-step:step]
}

// The conversion from world or tool frame to an absolute target is shared by
// the browser and headless tests. No camera, object pose or judge is consulted.
export function compose(cfg,frame,side,ui,key,ranges,transform) {
  const cockpit=ui.key==='cockpit'
  if(cockpit&&(!ui.armed||!ui.owner||side===2))throw Error('not armed')
  if(key===' ')return {action:{type:'hold',via:ui.key,key},shapes:ui.shapes}
  const move=motionKey(key,ui)
  const shapes=ui.shapes.slice()
  const targets=frame.hands.map((h,i)=>{
    if(side!==2&&side!==i)return null
    const hand=cfg.hands[i], left=hand.slot===1
    if(move){
      const [axis,delta]=move
      const pose=transform(hand,h,axis,delta,ui.local,cockpit)
      if(pose.some((x,j)=>!Number.isFinite(x)||x<hand.bounds[j][0]-1e-6||x>hand.bounds[j][1]+1e-6))
        throw Error('workspace')
      return [...pose,...h.target]
    }
    const [q,shape]=fingers(h.target,i,left,key,ui)
    shapes[i]=shape
    const valid=q.map((v,j)=>{
      if(cockpit&&v!==h.target[j]&&(v<ranges[j][0]-1e-6||v>ranges[j][1]+1e-6))throw Error('joint stop')
      return clip(v,...ranges[j])
    })
    return [...h.offset,...h.rotation,...valid]
  })
  return {action:{type:'deck',targets,key,via:ui.key,local:ui.local,stride:ui.step,digit:ui.digit},shapes}
}
