// RevoBench's direct-control panel uses a split click or horizontal drag.
// These numbers mirror viewer.py. Commands actuate RoboUI's simulated joints.
import {quat,angles} from './tacdive-motion.js?v=34'
export const axes=['X','Y','Z','Rx','Ry','Rz']
export const digits=['Thumb','Index','Middle','Ring','Little']
const rounded=x=>Math.round(x*1e5)/1e5
export function jogAmount(key,dx,sign) {
  if(![...axes,...digits].includes(key)||!Number.isFinite(dx)||![1,-1].includes(sign))throw Error('range')
  const pixels=Math.abs(dx)<3?sign*4:dx
  return rounded(pixels*(axes.slice(3).includes(key)?.25:.5))
}
export function digitIndices(joints,key){
  const name=key==='Little'?'(?:pinky|little)':key.toLowerCase()
  const matcher=new RegExp('(?:^|_)'+name+'_(?:MCP_FE|CMC_FE|MCP|PIP|DIP|IP)(?:_joint)?$','i')
  const ids=joints.flatMap((k,i)=>matcher.test(k)?[i]:[])
  if(!digits.includes(key)||ids.length!==3)throw Error('digit')
  return ids
}
function worldTurn(current,i,amount) {
  // The wrist's XYZ origin stays fixed. Pre-multiply for world axes.
  const axis=[0,0,0]
  axis[i]=amount
  const [w,x,y,z]=quat(axis),[a,b,c,d]=quat(current)
  const q=angles([w*a-x*b-y*c-z*d,w*b+x*a+y*d-z*c,w*c-x*d+y*a+z*b,w*d+x*c-y*b+z*a])
  return q.map((v,k)=>rounded(v+360*Math.round((current[k]-v)/360)))
}
export function jog(state,details,hand,key,amount,preview=null){
  if(!Number.isFinite(amount)||!amount)throw Error('range')
  if(!['left','right','both'].includes(hand)||hand!=='both'&&!state.left)throw Error('hand')
  const which=hand==='both'?{}:{hand}
  const base={via:'direct',key,amount,...which}
  const frame=hand==='left'?state.left:state
  const axis=axes.indexOf(key)
  if(preview&&(axis<0||preview.type!=='wrist'||(preview.hand??'both')!==hand))throw Error('incompatible')
  if(axis!==-1){
    const mm=(preview?.mm??frame.offset).slice()
    const current=preview?.deg??frame.rotation
    const deg=axis<3?current.slice():worldTurn(current,axis-3,amount)
    if(axis<3)mm[axis]=rounded(mm[axis]+amount)
    const next=[...mm,...deg],old=[...frame.offset,...frame.rotation]
    const inside=(v,i)=>Number.isFinite(v)&&v>=details.bounds[i][0]&&v<=details.bounds[i][1]
    if(!next.every(inside))throw Error('reach')
    if(state.left&&hand==='both'&&![...state.left.offset,...state.left.rotation].every((v,k)=>inside(v+next[k]-old[k],k)))throw Error('reach')
    const out={...base,type:'wrist',mm,deg}
    if(preview)out.adjustments=[...(preview.adjustments??[[preview.key,preview.amount]]),[key,amount]]
    return out
  }
  const slots=digitIndices(details.joints,key)
  let changed=false
  const adjust=side=>side.target.map((v,j)=>{
    if(!slots.includes(j))return v
    const [lo,hi]=details.ranges[j]
    const x=Math.min(hi,Math.max(lo,rounded(v+amount)))
    if(Math.abs(v-x)>1e-5)changed=true
    return x
  })
  const action={...base,type:'angles',deg:adjust(frame)}
  if(state.left&&hand==='both')action.leftDeg=adjust(state.left)
  if(!changed)throw Error('limit')
  return action
}
// [x, y, width, height] in WebGL's bottom-left coordinate system.
export function directRect(i,w,h,focus,showTouch){
  if(focus)return [0,0,w,h]
  const cut=Math.round(w*.64),side=w-cut-4,foot=Math.round(h*.39),half=Math.floor((side-4)/2)
  if(i===0)return [0,0,cut,h]
  if(showTouch)return null
  if(i===2)return [cut+4,foot+4,side,h-foot-4]
  return i===1?[cut+4,0,half,foot]:[cut+8+half,0,side-half-4,foot]
}
