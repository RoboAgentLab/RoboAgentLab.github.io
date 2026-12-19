// Mechanics of the tabletop variants in RoboUI. Lengths are metres, local
// to the grip at reset. The rendering and collision models share dimensions.
import { RAD, add, sub } from './math.js'

export const stationNames={
  ...objectNames,
  coffee_handle_turn:['Turn the portafilter','旋转咖啡机手柄'],
  open_stapler:['Open the stapler','开合订书机']
}
import {ink,bright,orange,steel,steelDark,aqua,disc,box,handle} from './revo-parts.js?v=8'
import {objectNames,objectStation} from './revo-objects.js?v=34'
function espresso(){
  const y=.138
  const moving=[...handle(ink),disc(0,0,.062,.013,.018,steel),
    box(0,y/2,.077,.033,y+.029,.019,ink),box(0,y/2,.086,.027,y+.015,.003,steel,false),
    disc(0,y,.078,.041,.035,steel),disc(0,y,.065,.043,.006,steelDark,false),
    disc(0,y,.048,.014,.024,steelDark),box(0,.045,.088,.006,.037,.002,orange,false)]
  const fixed=[box(0,.132,-.133,.220,.298,.014,ink),
    box(0,.238,.013,.212,.079,.288,aqua),
    box(0,.167,.136,.22,.216,.075,bright),
    box(0,.167,.175,.22,.216,.008,ink,false),
    box(0,.058,.135,.192,.005,.052,steelDark,false),
    disc(0,y,.097,.044,.002,ink,false),
    box(0,.063,-.115,.188,.139,.022,steelDark),
    box(0,.204,.026,.181,.022,.146,steel),
    disc(0,.051,.135,.020,.015,ink,false,Math.PI/2),
    box(0,.043,.143,.002,.002,.013,bright,false),
    ...[-1,1].flatMap(s=>[.045,.071].flatMap(x=>[
      disc(s*x,.053,.136,.010,.006,ink,false,Math.PI/2),
      disc(s*x,.049,.136,.007,.004,x===.071?orange:bright,false,Math.PI/2)])),
    ...Array.from({length:15},(_,i)=>box((i-7)*.012,.064,-.103,.008,.119,.002,steel,false))]
  for(let k=-2;k<8;k++){
    const a=k*5*RAD
    fixed.push(box(.09*Math.sin(a),y-.09*Math.cos(a),-.1015,.003,k===6||k===0?.024:.011,.001,k===6?orange:k===0?bright:ink,false,0,a))
  }
  return {moving,fixed,rise:.079,pivot:[0,y,0],axis:[0,0,1],range:[-.24,.76],friction:.002,
    damping:.032,mass:.093,com:[0,.055,.035],inertia:[.00066,.00037,.00053]}
}
function stapler(){
  const y=.144,z=-.069
  const moving=[...handle(aqua),disc(0,0,-.058,.016,.010,steel),
    box(0,.052,z,.049,.173,.012,aqua),box(0,.058,z-.006,.041,.160,.003,steel,false),
    box(0,-.024,z+.0065,.043,.019,.002,orange,false),
    box(0,y,z,.061,.017,.015,steel)]
  const fixed=[box(0,.056,-.101,.079,.206,.012,ink),
    box(0,.056,-.088,.068,.202,.014,steelDark),
    box(0,-.011,-.078,.044,.036,.006,steel),
    box(0,-.011,-.0749,.021,.003,.0005,ink,false),
    ...[-1,1].flatMap(side=>[
      box(side*.035,y,-.078,.007,.027,.040,ink),
      box(side*.039,y,-.069,.002,.015,.015,orange,false)]),
    ...Array.from({length:8},(_,i)=>box(.027,.02+i*.013,-.0806,.009,.001,.001,bright,false))]
  return {moving,fixed,rise:.046,pivot:[0,y,z],axis:[-1,0,0],range:[0,.76],
    damping:.045,mass:.079,com:[0,.036,-.026],inertia:[.00046,.00034,.00029]}
}
export const leftTasks=['rotate_knob','power_drill','insert_pipette','insert_peg','plug_charger']
export const teamTasks=['arrange_condiments','set_table','pack_groceries','pan_to_stove']
export function station(id,team=false,leftOnly=false){
  if(leftOnly){
    if(!leftTasks.includes(id)||team)throw Error('Unsupported left hand station')
    // Reflect in the XZ plane. Collision primitives and visible meshes use
    // the same transform. Angles about X and Z are axial, not polar.
    const s=objectStation(id,false)
    for(const g of [...s.moving,...s.fixed]){
      g.p[1]*=-1
      g.rx*=-1
      g.rz*=-1
    }
    s.com[1]*=-1
    if(s.free.kind!=='slot'){
      for(const v of [s.free.axis,s.free.tip,s.free.goal])v[1]*=-1
    }
    return s
  }
  if(team&&!teamTasks.includes(id))throw Error('Unsupported bimanual profile')
  switch(id){
    case 'coffee_handle_turn':return espresso()
    case 'open_stapler':return stapler()
    default:return objectStation(id,team)
  }
}
function body(list,material){
  return list.filter(q=>q.hit).map(({shape,p,size,rx,rz})=>
    '<geom type="'+shape+'" pos="'+p.join(' ')+'" size="'+size.join(' ')+
    '" quat="'+[Math.cos(rx/2)*Math.cos(rz/2),Math.sin(rx/2)*Math.cos(rz/2),
      Math.sin(rx/2)*Math.sin(rz/2),Math.cos(rx/2)*Math.sin(rz/2)].join(' ')+'" '+material+'/>').join('')
}
import {deskConfig} from './revo-desktop.js?v=34'
import {panelConfig} from './revo-panel.js?v=34'
const springKey=slide=>'<joint type="slide" axis="0 0 -1" range="0 '+slide.max+'" stiffness="'+slide.spring+'" springref="-.0006" solreflimit=".003 1" frictionloss="'+slide.friction+'"/>'
import {pairedRig} from './revo-bimanual.js?v=28'
export function mechanism(cfg,id,center,surface,team=false){
  const s=station(id,team,cfg.leftOnly)
  if(s.free?.kind==='pair'){
    cfg=pairedRig(s.free.dice||s.free.panel||s.free.desktop?{...cfg,free:s.free}:cfg)
    center=[center[0],0,center[2]]
  }
  if(s.free?.panel)center=[.501,0,center[2]]
  const origin=add(center,[0,0,s.rise]), pos=origin.join(' ')
  const joint=s.free?.panel?(s.slide?springKey(s.slide):'<joint type="hinge" axis="0 0 1" limited="false"/>'):s.free?'<freejoint name="object"/>':'<joint name="axle" pos="'+s.pivot.join(' ')+'" type="hinge" axis="'+s.axis.join(' ')+
    '" range="'+s.range.join(' ')+'" damping="'+s.damping+'" frictionloss="'+(s.friction||0)+'" solreflimit=".004 1"/>'
  const extras=s.extra||[]
  const loadCenter=(team||s.free?.dice||s.free?.panel)&&s.at?add(origin,s.at):origin
  const points=s.free?.panel?[0]:[...loadCenter,1,0,0,0],drag=s.free?.panel?[s.slide?.damping||s.damping]:Array(6).fill(0)
  const payloadSurface=s.free?.dice||s.free?.desktop?surface.replace('condim="3"','condim="6" priority="1"').replace('1 .001 .0001','1.25 .006 .0015'):surface
  const aux=extras.map(({key,at,parts,mass,inertia,com=[0,0,0],slide,material,hinge})=>{
    const p=add(origin,at)
    if(slide||hinge){points.push(0);drag.push(slide?.damping||0)}
    else{points.push(...p,1,0,0,0);drag.push(...(material==='grain'?[.003,.003,.003,0,0,0]:Array(6).fill(0)))}
    return '<body name="'+key+'" pos="'+p.join(' ')+'">'+
      (hinge?'<joint type="hinge" axis="0 0 1" limited="false"/>':slide?.spring?springKey(slide):slide?'<joint type="slide" axis="0 0 -1" range="0 '+slide.max+'" frictionloss="'+slide.friction+
        '" solreffriction=".002 1" solimpfriction=".9999 .9999 .001" solreflimit=".004 1" />':'<freejoint/>')+
      '<inertial pos="'+com.join(' ')+'" mass="'+mass+'" diaginertia="'+inertia.join(' ')+'"/>'+
      body(parts,material==='grain'?surface.replace('condim="3"','condim="1" priority="2"'):material==='rubber'?surface.replace('condim="3"','condim="6"').replace('1 .001 .0001','1 .001 .0009'):payloadSurface)+'</body>'
  }).join('')
  const parts='<body name="load" pos="'+loadCenter.join(' ')+'">'+joint+
    '<inertial pos="'+s.com.join(' ')+'" mass="'+s.mass+'" diaginertia="'+s.inertia.join(' ')+'"/>'+
    body(s.moving,payloadSurface)+'</body><body name="base" pos="'+pos+'">'+body(s.fixed,s.free?.kind==='pen'?surface.replace('condim="3"','condim="6"').replace('1 .001 .0001','1 .001 .0008'):surface)+'</body>'
  const a=cfg.xml.indexOf('<body name="blue_cup"'),b=cfg.xml.indexOf('</worldbody>',a)
  if(a<0||b<a)throw Error('Fixture mount missing')
  const xml=cfg.xml.slice(0,a)+parts+aux+cfg.xml.slice(b)
  const n=cfg.kp.length
  if(s.free){
    const out={...cfg,xml,item:cfg.bodies.length-2,
    bodies:cfg.bodies.slice(0,-2).concat('load','base',extras.map(e=>e.key)),fixture:id,origin,
    rise:s.rise,free:s.free,passive:points.length,mount:add(cfg.mount,[0,0,s.rise]),
    start:cfg.start.slice(0,n).concat(points),inertia:cfg.inertia.slice(0,n).concat(drag.map(()=>0)),
    damping:cfg.damping.slice(0,n).concat(drag),sdf:[]}
    return s.free.desktop?deskConfig(out):s.free.panel?panelConfig(out):out
  }
  return {...cfg,xml,bodies:cfg.bodies.slice(0,-2).concat('load','base'),fixture:id,origin,
    rise:s.rise,pivot:add(origin,s.pivot),axis:s.axis,passive:1,mount:add(cfg.mount,[0,0,s.rise]),
    start:cfg.start.slice(0,n).concat(0),inertia:cfg.inertia.slice(0,n).concat(0),
    damping:cfg.damping.slice(0,n).concat(s.damping),sdf:[]}
}

// The tool reference is part of the commanded wrist transform. There is no
// constraint between the hand and the tool and no object state in this path.
export function arcCenter(cfg,angles){
  const [x,y,z]=sub(cfg.mount,cfg.pivot)
  if(cfg.axis[0]){
    const a=angles[0]*RAD
    return add(cfg.pivot,[x,Math.cos(a)*y-Math.sin(a)*z,Math.sin(a)*y+Math.cos(a)*z])
  }
  const a=angles[2]*RAD
  return add(cfg.pivot,[Math.cos(a)*x-Math.sin(a)*y,Math.sin(a)*x+Math.cos(a)*y,z])
}

export function checkHinge(s,cfg,d,c,grip){
  const k=cfg.kp.length, v=Math.abs(d.qvel[k]), open=s.task==='open_stapler'
  const a=s.angle=d.qpos[k]/RAD
  const ready=open?'open':'rotate', back=open?'close':'return'
  if(s.phase==='grasp'){
    s.held=grip&&Math.abs(a)<4&&v<.16?s.held+5:0
    if(s.held>=s.required)s.change(ready,180)
  }else if(s.phase===ready){
    if(!grip||a>(open?42:38)){s.change('grasp',150);return}
    s.held=(open?a>=23:Math.abs(a-30)<=3)&&v<.1?s.held+5:0
    if(s.held>=s.required){s.heldAngle=a;s.change(back,250)}
  }else if(s.phase===back){
    if(!grip&&a>3){s.change('grasp',150);return}
    s.held=Math.abs(a)<=2.5&&v<.09&&(!open||c.nested)?s.held+5:0
    if(s.held>=s.required)s.outcome='success'
  }
}
