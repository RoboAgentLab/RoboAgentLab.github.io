import { RAD, length, mat, pos, sub, local } from './math.js'
import {mountRevo} from './mount.js?v=28'
import {ink,bright,orange,steel,steelDark,aqua,red,gold,disc,box,handle} from './revo-parts.js?v=8'

export const pairNames={
  tray_carry:['Carry a loaded tray','双手端托盘'],
  lift_carton:['Move the carton','双手搬纸箱'],
  carry_dutch_oven:['Carry the Dutch oven','双手搬双耳锅']
}

const mirror=p=>[p[0],-p[1],p[2]]
// Sharpa has two articulated arms. For the single-hand Revo export, reflect
// the right model at build time. The extra stage has its own qpos, motors,
// contacts and inertial tensors. The reflection is local X (world Y at rest).
function reflectedRevo(source,solo=false){
  const cfg=mountRevo(source), text=cfg.xml, start=text.indexOf('<body name="right_hand_base_link"')
  const stop=text.lastIndexOf('</body>',text.indexOf('<body name="blue_cup"'))+7
  const rename=s=>s.replaceAll('right_','left_').replaceAll('stage_','left_stage_')
  const motors=text.match(/<actuator>(.*?)<\/actuator>/s)?.[1]
  if(start<0||stop<=start||!motors||cfg.kp.length!==27)throw Error('Hand mount mismatch')
  const flip=(values,mask)=>values.trim().split(/\s+/).map((v,i)=>mask(i)?-Number(v):v).join(' ')
  const left=rename(text.slice(start,stop).replace(/<[^>]+>/g,tag=>{
    if(tag.startsWith('<body name="right_hand_base_link"'))return tag.replace(/pos="([^"]+)"/,(_,a)=>'pos="'+flip(a,i=>i===1)+'"')
    if(tag.includes('name="stage_'))return tag
    return tag.replace(/(pos|axis|quat|fullinertia)="([^"]+)"/g,(_,name,a)=>{
      const indices={pos:[0],axis:[1,2],quat:[2,3],fullinertia:[3,4]}[name]
      return name+'="'+flip(a,i=>indices.includes(i))+'"'
    })
  }))
  const meshes=(text.match(/<mesh name="right_[^>]*>/g)||[]).map(m=>rename(m).replace(/vertex="([^"]+)"/,(_,v)=>
    'vertex="'+flip(v,i=>i%3===0)+'"')).join('')
  if(solo){
    const xml=(text.slice(0,start)+left+text.slice(stop)).replace('</asset>',meshes+'</asset>').replace(motors,rename(motors))
    return {...cfg,xml,bodies:cfg.bodies.map(rename)}
  }
  const xml=(text.slice(0,stop)+left+text.slice(stop)).replace('</asset>',meshes+'</asset>').replace('</actuator>',rename(motors)+'</actuator>')
  const copy=a=>a.slice(0,27).concat(a.slice(0,27))
  const bodies=cfg.bodies.slice(0,-2).concat(cfg.bodies.slice(1,-2).map(rename),cfg.bodies.slice(-2))
  return {...cfg,xml,bodies,kp:copy(cfg.kp),ranges:copy(cfg.ranges),start:copy(cfg.start),
    damping:copy(cfg.damping),inertia:copy(cfg.inertia)}
}
// A one-hand station uses the left arm and contact links only. The D01-S
// already includes both arms. Its right-only optical patch is not mirrored.
export function leftRig(base,id){
  const revo=base.robot==='revo',rename=s=>s.replace('right_','left_')
  const cfg=revo?reflectedRevo(id==='power_drill'?{...base,free:{roll:110}}:base,true):{...base,start:base.start.slice()}
  if(!revo){
    if(cfg.kp.length!==66)throw Error('Arm mount mismatch')
    cfg.start.splice(5,29,...base.start.slice(34,63))
    cfg.start.splice(34,29,...base.start.slice(5,34))
    cfg.order=base.order.map(j=>j+29)
  }
  const link=i=>cfg.bodies.indexOf(rename(base.bodies[i]))
  const palm=link(base.palm),tips=base.tips.map(link)
  if([palm,...tips].some(index=>index<1))throw Error('Left hand links missing')
  return {...cfg,leftOnly:true,palm,tips,joints:base.joints.map(rename),mount:mirror(base.mount)}
}
export function pairedRig(base){
  const cfg=base.robot==='revo'?reflectedRevo(base):{...base,start:base.start.slice()}
  const palm=cfg.bodies.indexOf('left_hand_base_link')
  if(palm<0)throw Error('Second palm missing')
  if(cfg.robot==='sharpa'){
    if(cfg.kp.length!==66)throw Error('Arm mount mismatch')
    cfg.start.splice(34,29,...cfg.start.slice(5,34))
  }
  return {...cfg,pair:{palm,mount:mirror(cfg.mount)}}
}

// Wide handles join the payload below the fingertips. The food on the tray
// consists of two more free bodies with independent friction and support.
export function carrier(id){
  const tray=id==='tray_carry', pot=id==='carry_dutch_oven'
  const color=tray?red:pot?0xe6ddc8:0xba844f, shadow=0x7a4e2a
  const moving=[],fixed=[],extra=[]
  const distance=.143
  const parcel=!pot&&!tray
  let dx=0, halfX=.102, halfY=.112, com=[0,0,tray?-.074:-.034], inertia=[.0025,.00096,.0029]
  if(!parcel)for(const s of [-1,1]){
    for(const piece of handle(tray?ink:steelDark)){
      piece.p[1]+=s*.17
      moving.push(piece)
    }
    moving.push(disc(0,s*.17,-.074,.024,.044,color),
      box(0,s*.125,-.090,.043,.104,.014,color))
  }
  if(tray){
    moving.push(box(0,0,-.097,.18,.196,.012,color))
    for(const s of [-1,1]){
      moving.push(box(s*.087,0,-.081,.006,.196,.020,ink),box(0,s*.095,-.081,.168,.006,.020,ink))
      const at=[s*.029,s*.039,-.075]
      const parts=[disc(0,0,0,.026,.032,s>0?gold:0x54924e),disc(0,0,.016,.024,.002,s>0?orange:0x92bf57,false),
        ...[-1,0,1].map(j=>box(.01*j,0,.0172,.002,.031,.0005,bright,false,0,.4))]
      extra.push({key:'snack_'+(s>0?'a':'b'),at,parts,mass:.026,inertia:[.000007,.000007,.000009]})
    }
  }else if(pot){
    moving.push(disc(0,0,-.051,.089,.104,color),disc(0,0,-.099,.0893,.006,ink,false),
      disc(0,0,.003,.092,.008,ink),disc(0,0,.010,.091,.009,color),
      disc(0,0,.016,.082,.004,color),disc(0,0,.019,.066,.004,color),
      disc(0,0,.028,.012,.016,steelDark),disc(0,0,.038,.02,.006,steel))
    for(const s of [-1,1])moving.push(box(0,s*.087,-.076,.056,.013,.041,color,false))
  }else{
    const start=-0.018, end=0.039, y=0.192, height=0.158, x=(start+end)/2, width=end-start, z=height-.103
    dx=x; halfX=width/2+.02; halfY=y+.02
    com=[x,0,height/2-.103]
    const l2=4*y*y, w2=width*width, h2=height*height
    inertia=[l2+h2,w2+h2,w2+l2].map(v=>.182*v/12)
    moving.push(box(x,0,-.103+height/2,width,y*2,height,color),
      box(x,0,z+.00025,.015,y*2,.0005,0x8b5623,false),
      box(x,0,z+.00055,.0008,y*2,.0003,shadow,false),
      box(x,-.06,z+.0009,.034,.052,.0005,bright,false))
    for(const s of [-1,1])moving.push(box(x,(y+.00025)*s,z-.025,.015,.0005,.05,0x8b5623,false))
    for(const [index,w] of [1,2,2,1,1,1,2,2].entries())
      moving.push(box(x+(index-3.5)*.0035,-.06,z+.0014,w*.001,.030,.0004,ink,false))
  }
  for(const s of [-1,1]){
    fixed.push(box(distance+dx+s*halfX,0,-.1027,.004,2*halfY,.0005,aqua,false),
      box(distance+dx,s*halfY,-.1027,2*halfX+.004,.004,.0005,aqua,false))
    for(const t of [-1,1])fixed.push(box(distance+dx+halfX*s,(halfY-.004)*t,-.1024,.009,.011,.0005,orange,false))
  }
  return {moving,fixed,extra,rise:.042,mass:pot?.235:tray?.14:.182,com,inertia,free:{kind:'pair',distance,lift:75,cargo:extra.map(e=>e.at),pivot:true}}
}
export function deliver(s,cfg,d,c,grip,v,w,center){
  const b=cfg.item, p=cfg.free
  const R=mat(d,b)
  const tilt=Math.acos(Math.min(1,Math.max(-1,R[8])))/RAD
  s.angle=tilt
  s.offset=[1000*(center[0]-p.distance),1000*center[1]]
  s.drift=0
  let supported=true
  for(const [j,at] of p.cargo.entries()){
    const point=local(d,b,pos(d,b+2+j))
    s.drift=Math.max(s.drift,1000*length(sub(point,at)))
    supported&&=c.pairs.some(([a,k,f])=>((a===0&&k===j+2)||(a===j+2&&k===0))&&f>.001)
  }
  if(s.drift>22||tilt>16||s.height< -10){s.outcome='dropped';return}
  const atRest=p.platform?c.nested&&!c.onDesk&&Math.abs(s.height-p.platform)<2:c.onDesk&&Math.abs(s.height)<2
  const both=grip&&c.leftLoad[0]>=.05&&c.leftLoad.slice(1).some(v=>v>=.05)
  const target=length(s.offset)<=19&&R[0]>Math.cos(8*RAD)
  const stable=tilt<5&&v<.016&&w<.2&&supported&&s.drift<12
  if(s.phase==='grasp'){
    s.held=both&&s.height>=p.lift&&!c.onDesk&&stable?s.held+5:0
    if(s.held>=s.required){s.lifted=true;s.change('carry',200)}
  }else if(s.phase==='carry'){
    if(!both||s.height<45||c.onDesk){s.lifted=false;s.change('grasp',150);return}
    s.held=target&&stable?s.held+5:0
    if(s.held>=s.required)s.change('lower',200)
  }else if(s.phase==='lower'){
    if(!target||(!both&&s.height>(p.platform||0)+7)){s.lifted=false;s.change('grasp',150);return}
    s.held=atRest&&stable?s.held+5:0
    if(s.held>=s.required)s.change('release',p.platform?1000:400)
  }else if(s.phase==='release'){
    s.held=target&&!c.touching&&atRest&&stable?s.held+5:0
    if(s.held>=s.required)s.outcome='success'
  }
}
