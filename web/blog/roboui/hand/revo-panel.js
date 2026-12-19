// Tabletop reconstructions of the two index-finger tasks. The order and
// pitch of the keyboard and the eight beats follow the upstream skills.
// All key travel, pad strokes and platter motion come from passive joints.
import {RAD,add,length,mix,scale,sub} from './math.js'
import {ink,bright,orange,steel,steelDark,aqua,blue,red,disc,box} from './revo-parts.js?v=8'

const rows=[
  ['Esc',...'1234567890-=', 'Back'],
  ['Tab',...'QWERTYUIOP[]\\'],
  ['Caps',..."ASDFGHJKL;'",'Enter'],
  ['Shift',...'ZXCVBNM,./','Shift'],
  ['Ctrl','Alt','Cmd','Space','Alt','Fn','Menu','Ctrl']
]
const spans=[[1,2],[1.5,1.5],[1.75,2.25],[2.25,2.75]]
export const keys=rows.flatMap((row,r)=>{
  let y=187.5
  return row.map((label,c)=>{
    const span=r===4?(c===3?6.25:1.25):!c?spans[r][0]:c===row.length-1?spans[r][1]:1
    const v={label,x:50-25*r,y:y-span*12.5,width:25*span-2.8}
    y-=span*25
    return v
  })
})
export const targetText='Sharpa'
export const pattern=[1,2,3,4,3,1,4,2]
const cap=(x,y,w,l,color,label,inkColor=ink)=>({
  ...box(x,y,0,w,l,.009,color),label,inkColor
})
const travel={max:.005,friction:.004,damping:1.35,spring:145}
const inertia=[.000002,.000002,.000002]
const zero=[0,0,0]

function keyboard(){
  const tokens=keys.map(({label,x,y,width},i)=>({
    at:[x*.001,y*.001,-.0045],key:'key_'+i,mass:.008,inertia,slide:travel,
    parts:[cap(0,0,.0222,width*.001,label==='Shift'?aqua:label==='Esc'?orange:bright,label)]
  }))
  const first=tokens.shift()
  const fixed=[box(0,0,-.026,.143,.389,.022,ink),
    box(0,0,-.042,.137,.380,.01,steelDark),
    ...[-1,1].flatMap(u=>[-1,1].map(v=>box(u*.053,v*.162,-.0585,.017,.035,.023,ink)))]
  return {moving:first.parts,at:first.at,slide:first.slide,mass:first.mass,inertia,
    com:zero,fixed,extra:tokens,rise:.009,free:{kind:'pair',id:'type_text',panel:true,roll:115}}
}

function deck(){
  const vinyl=[disc(0,0,0,.101,.012,0x18212e),disc(0,0,.0061,.036,.00035,aqua,false),
    disc(0,0,.0064,.006,.001,steel,false),box(0,-.065,.0061,.005,.057,.0004,orange,false)]
  for(let k=0;k<36;k++){
    const a=k*Math.PI/18
    vinyl.push(box(.096*Math.cos(a),.096*Math.sin(a),.0062,.006,k%3===0?.0025:.001,.0005,
      k%3===0?bright:steelDark,false,0,a))
  }
  const pads=pattern.slice(0,4).map((j,i)=>({
    at:[.02-.056*Math.floor(i/2),-.148-.058*(i%2),-.012],key:'pad_'+i,
    parts:[cap(0,0,.047,.049,[aqua,orange,blue,red][i],String(j),i<2?ink:bright)],
    mass:.016,inertia:[.000006,.000006,.000006],slide:{...travel,spring:245,damping:1.95}
  }))
  const fixed=[box(0,.042,-.042,.24,.58,.03,ink),
    disc(0,.215,-.021,.108,.012,steel),box(-.007,-.177,-.019,.121,.122,.002,steelDark,false),
    ...[-1,1].map(v=>box(0,.042+v*.245,-.067,.215,.035,.02,steelDark)),
    ...Array.from({length:6},(_,i)=>disc(.079,.061-i*.032,-.014,.011,.026,i===2?aqua:steelDark))]
  return {moving:vinyl,at:[0,.215,-.006],com:zero,mass:.27,inertia:[.00072,.00072,.0014],
    damping:.008,fixed,extra:pads,rise:.016,free:{kind:'pair',id:'dj_turntable',panel:true,roll:115}}
}
export const isPanel=id=>id==='type_text'||id==='dj_turntable'
export const panel=id=>id==='type_text'?keyboard():deck()

// Home is a pointing posture. All subsequent hand motion uses the same
// joint, grip and Cartesian commands as the other stands.
export function panelConfig(cfg){
  const d01=cfg.robot==='sharpa'
  const scratch=d01&&cfg.fixture==='dj_turntable'
  const neutral=d01?[15,57,27,16,0,-4,10,7,0,-3,10,7,0,0,-2,11,8,14,0,12,0,5]:
    [-6,57,27,16,0,-4,10,7,0,-3,10,7,0,-2,11,8,14,4,9,1,4]
  if(scratch)neutral.splice(0,4,3,52,4,3)
  const first=d01?12:6, span=d01?29:27
  const home=cfg.grasps[0].slice()
  cfg.order.forEach((j,i)=>{
    home[j-first]=neutral[i]*RAD
    cfg.start[j]=cfg.start[j+span]=home[j-first]
  })
  const dj=cfg.fixture==='dj_turntable'
  const pad=scratch?[0.154,0.048,-0.076]:d01?[.122,.057,-.076]:[.143,.073,-.062]
  const right=add(cfg.origin,dj?[.020,-.148,.0145]:[0,-.110,.022])
  const left=add(cfg.origin,dj?[-.029,.151,.022]:[0,.110,.022])
  const wrists=[sub(right,pad),sub(left,[pad[0],-pad[1],pad[2]])]
  const bounds=[[-65,97],[-119,119],[-34,104],[-35,35],[-34,34],[-55,55]]
  return {...cfg,rollHome:scratch?73:55,grasps:[home,...cfg.grasps.slice(1)],wrists,bounds,guides:[right,left]}
}

export function panelPose(rig,prev,mm,deg,left){
  const {cfg,revo}=rig, angles=add(deg,[left?cfg.rollHome:-cfg.rollHome,0,0])
  const dest=add(cfg.wrists[Number(left)],scale(mm,.001))
  const q=prev.slice()
  if(revo){
    const home=left?cfg.pair.mount:sub(cfg.mount,[0,0,cfg.rise])
    const p=left?27:0, v=[...sub(dest,home),...scale(angles,RAD).reverse()]
    if(v.some((x,i)=>x<cfg.ranges[p+i][0]||x>cfg.ranges[p+i][1]))throw Error('reach')
    q.splice(p,6,...v)
  }else{
    const p=left?34:5
    q.splice(p,7,...rig.ik(dest,angles,q.slice(p,p+7),left))
  }
  return q
}

export function panelPath(rig,mm,deg,lmm,ldeg,hand){
  const n=Math.max(1,...[sub(mm,rig.offset),sub(lmm,rig.leftOffset)].map(u=>Math.ceil(length(u)/4)),
    ...[sub(deg,rig.rotation),sub(ldeg,rig.leftRotation)].map(u=>Math.ceil(length(u))))
  const path=[rig.target]
  let peak=0
  for(let i=1;i<=n;i++){
    const prev=path.at(-1),t=i/n
    let q=prev
    if(hand!=='left')q=panelPose(rig,q,mix(rig.offset,mm,t),mix(rig.rotation,deg,t),false)
    if(hand!=='right')q=panelPose(rig,q,mix(rig.leftOffset,lmm,t),mix(rig.leftRotation,ldeg,t),true)
    for(let j=0;j<q.length;j++)peak=Math.max(peak,Math.abs(prev[j]-q[j]))
    path.push(q)
  }
  return {path,ticks:Math.ceil(1.5*peak*n/.0004/5)*5}
}

export function checkPanel(s,cfg,d,c){
  const k=cfg.kp.length
  if(s.task==='type_text'){
    const held=s.keysHeld||[]
    const down=keys.map((_,i)=>d.qpos[k+i]>=.002||(!!held[i]&&d.qpos[k+i]>.0008))
    const shift=down[41]||down[52]
    s.text??=''
    for(let i=0;i<keys.length;i++)if(down[i]&&!held[i]&&i!==41&&i!==52){
      const key=keys[i].label
      s.text+=key==='Space'?' ':key.length===1?(shift?key:key.toLowerCase()):'['+key+']'
    }
    s.keysHeld=down
    s.modifier=shift
    s.phase='type'
    s.required=targetText.length
    s.held=targetText.startsWith(s.text)?s.text.length:0
    s.depth=Math.max(0,...d.qpos.subarray(k))*1000
    if(!targetText.startsWith(s.text))s.outcome='wrongKey'
    else if(s.text===targetText&&!down.includes(true))s.outcome='success'
    return
  }
  s.phase='beat'
  s.beats??=0
  s.signs??=0
  s.angle=d.qpos[k]/RAD
  s.depth=Math.max(0,...d.qpos.subarray(k+1))*1000
  const v=d.qvel[k]
  // Require travel while touching. A brief impact or a coasting vinyl
  // after the hand leaves cannot satisfy both strokes on its own.
  s.travelBySign??=[0,0]
  if(c.vinylForce>.1&&Math.abs(v)>.5){
    const sign=v>0?0:1
    s.travelBySign[sign]+=Math.abs(v)*.005
    if(s.travelBySign[sign]>=.08)s.signs|=1<<sign
  }
  const mask=pattern.slice(0,4).map((_,i)=>d.qpos[k+1+i]>.002||
    (!!s.pads?.[i]&&d.qpos[k+1+i]>.0008))
  for(let i=0;i<4;i++){
    if(!mask[i]||s.pads?.[i])continue
    if(pattern[s.beats]!==i+1){s.outcome='wrongPad';return}
    if(c.padForce[i]>.05&&s.signs===3){
      s.beats++
      s.signs=0
      s.travelBySign=[0,0]
    }
  }
  s.required=pattern.length
  s.held=s.beats
  s.pads=mask
  if(s.beats===pattern.length)s.outcome='success'
}
