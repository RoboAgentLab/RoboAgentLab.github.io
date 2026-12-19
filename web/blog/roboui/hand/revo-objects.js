import {RAD,sub,length,world,mat,pos} from './math.js'
import {ink,bright,orange,steel,steelDark,blue,red,gold,disc,box,tau,handle} from './revo-parts.js?v=8'

import {drill,pipette,tiltCheck} from './revo-lab.js?v=8'
import {pan,seatPan} from './revo-special.js?v=28'
import {hammer,drive} from './revo-hammer.js?v=8'
import {cup,hang} from './revo-cup.js?v=8'
import {pour,measurePour} from './revo-pour.js?v=8'
import {multiNames,multiple,arrange} from './revo-multi.js?v=28'
import {desktop} from './revo-desktop.js?v=34'
import {panel,isPanel} from './revo-panel.js?v=34'
import {dice,checkDice} from './revo-dice.js?v=32'
import {pairNames,carrier,deliver} from './revo-bimanual.js?v=28'
export const objectNames={
  ...pairNames,
  install_dimm_power_on:['Install RAM and power on','装内存条并开机'],
  type_text:['Type on a keyboard','用键盘打字'],
  dj_turntable:['Scratch and drum','搓碟与打鼓'],
  double_dice_reorient:['Turn two dice','双手翻骰子'],
  ...multiNames,
  kettle_pour:['Pour from the kettle','水壶倾倒'],
  pour_can:['Pour from a can','罐中倾倒'],
  cup_hang:['Hang the cup','挂杯'],
  hammer:['Drive in a nail','锤钉'],
  pan_to_stove:['Put the pan on the stove','平底锅上灶'],
  power_drill:['Aim the power drill','电钻悬停对准'],
  insert_pipette:['Insert the pipette','插入移液管'],
  insert_pen:['Put the pen in its holder','笔插入笔筒'],
  insert_peg:['Insert the peg','插入圆销'],
  plug_charger:['Plug in the charger','插入充电器']
}

// Horizontal insertion. The cavity walls and backstop collide with the tool.
// No aligner, weld, teleport, external force or constraint holds the tool in.
function plug(double){
  const z=-.084, tip=.145, rise=.042, h=.060, y=.185
  const r=double?.006:.016
  const end=double?.044:.086
  const xs=double?[-.018,.018]:[0]
  const a=r+(double?.003:.0035)
  const y0=y+end/2
  const moving=[...handle(double?ink:red),
    box(0,0,-.068,.045,.048,.036,steelDark),
    box(0,.005,z,.056,.064,.03799,double?bright:red)]
  const fixed=[
    box(0,y0,h+z+(.090+a)/2,.174,end,.090-a,double?bright:gold),
    box(0,y0,h+z-(.079-a)/2-a,.174,end,.079-a,double?bright:gold),
    box(0,y+end+.006,h+z,.174,.012,.167,ink),
    ...[-1,1].map(sign=>box(sign*(.087+a+xs.at(-1))/2,y0,h+z,.087-a-xs.at(-1),end,2*a,double?bright:gold)),
    box(0,y-.0005,h+z+.059,.101,.001,.012,steelDark,false),
    box(0,y-.001,h+z+.059,.022,.001,.003,orange,false)]
  if(double){
    moving.push(box(0,.063,z,.065,.074,.03798,bright),box(0,.098,z,.062,.004,.039,steelDark,false))
    fixed.push(box(0,y0,h+z,2*(xs.at(-1)-a),end,2*a,bright))
    for(const x of [-.068,.068]){
      fixed.push(disc(x,y-.001,h+z,.006,.002,steelDark,false,Math.PI/2),
        box(x,y-.002,h+z,.008,.001,.001,steel,false))
    }
  }
  const root=double?.100:.035
  for(const x of xs){
    moving.push(disc(x,(root+tip)/2,z,r,tip-root,double?steel:orange,true,-Math.PI/2))
    if(!double)moving.push(disc(0,tip-.06,z,r+.0002,.002,ink,false,-Math.PI/2))
    const bg=double?blue:red
    for(const sign of [-1,1])fixed.push(box(x,y-.0005,h+z+sign*(a+.002),a*2+.008,.001,.004,bg,false),
      box(x+sign*(a+.002),y-.0005,h+z,.004,.001,a*2,bg,false))
  }
  return {moving,fixed,rise,mass:.056,com:[0,.006,-.026],inertia:[.000213,.000166,.000073],
    free:{kind:'slot',xs,z,tip,x:0,y,zGoal:h+z,r,a,depth:double?.032:.06}}
}
export function objectStation(id,team=false){
  if(id==='install_dimm_power_on')return desktop()
  if(isPanel(id))return panel(id)
  if(id==='double_dice_reorient')return dice()
  if(Object.hasOwn(pairNames,id))return carrier(id)
  if(Object.hasOwn(multiNames,id))return multiple(id,team)
  if(id==='kettle_pour')return pour(true)
  if(id==='pour_can')return pour()
  if(id==='cup_hang')return cup()
  if(id==='hammer')return hammer()
  if(id==='pan_to_stove')return pan(team)
  if(id==='power_drill')return drill()
  if(id==='insert_pipette')return pipette(vessel)
  if(id==='insert_pen')return marker()
  if(id==='insert_peg'||id==='plug_charger')return plug(id==='plug_charger')
  throw Error('Unknown station')
}
export function checkObject(s,cfg,d,c,grip){
  const b=cfg.item, p=cfg.free, k=cfg.kp.length
  const v=length(d.qvel.slice(k,k+3)),w=length(d.qvel.slice(k+3,k+6))
  const local=q=>sub(world(d,b,q),cfg.origin)
  const center=sub(pos(d,b),cfg.origin)
  s.height=center[2]*1000
  s.speed=v
  s.bump=Math.max(s.bump||0,c.bump)
  s.load=Math.max(s.load||0,c.fixtureLoad)
  if(p.dice)return checkDice(s,cfg,d,c)
  if(s.bump>.1||s.load>20){
    s.outcome=s.bump>.1?'collision':'overload'
    return
  }
  if(p.items)return arrange(s,cfg,d,c)
  if(p.kind==='pair')return deliver(s,cfg,d,c,grip,v,w,center)
  if(p.kind==='multi')return arrange(s,cfg,d,c)
  if(p.kind==='pour')return measurePour(s,cfg,d,c,grip,v,w,local)
  if(p.kind==='cup')return hang(s,cfg,d,c,grip,v,w)
  if(p.kind==='hammer')return drive(s,cfg,d,c,grip,v,w,local)
  if(p.kind==='pan')return seatPan(s,cfg,d,c,grip,v,w,local)
  if(p.pivot)return tiltCheck(s,cfg,d,c,grip,v,w,local)
  if(p.kind==='pen')return down(s,cfg,d,c,grip,v,w,local)
  const sign=cfg.leftOnly?-1:1
  const tips=p.xs.map(x=>local([x,sign*p.tip,p.z]))
  const err=tips.map(([x,y,z],i)=>[x-p.xs[i]-p.x,y-sign*p.y,z-p.zGoal])
  s.offset=[err[0][0]*1000,err[0][2]*1000]
  s.depth=Math.min(...err.map(e=>sign*e[1]))*1000
  s.angle=Math.acos(Math.min(1,Math.max(-1,mat(d,b)[4])))/RAD
  // The tip and the shaft at the mouth must both be inside each assigned opening.
  const R=mat(d,b), limit=p.a-p.r+.0008
  const inside=s.depth>=p.depth*1000&&s.angle<14&&err.every(([x,y,z])=>
    Math.max(Math.abs(x),Math.abs(z),Math.abs(x-R[1]*y/R[4]),Math.abs(z-R[7]*y/R[4]))<=limit)
  if(s.phase==='grasp'){
    s.held=grip&&!c.onDesk&&s.height>25?s.held+5:0
    if(s.held>=s.required){s.change('insert',100);s.lifted=true}
  }else if(s.phase==='insert'){
    if(!grip||c.onDesk){s.change('grasp',150);return}
    s.held=inside&&v<.03?s.held+5:0
    if(s.held>=s.required)s.change('release',300)
  }else{
    if(!inside||c.onDesk){s.change('grasp',150);return}
    s.held=!c.touching&&c.nested&&v<.012&&w<.20?s.held+5:0
    if(s.held>=s.required)s.outcome='success'
  }
}

// A segmented tube keeps the opening empty for contact dynamics.
function vessel(x,y,bottom,r,h,color){
  const n=24
  return [box(x,y,bottom+.003,2*r+.024,2*r+.024,.006,ink),
    ...Array.from({length:n},(_,i)=>{
      const a=i*tau/n,f=Math.cos(a),s=Math.sin(a)
      return box(x+(r+.003)*f,y+(r+.003)*s,bottom+.006+h/2,.006,2*(r+.006)*Math.tan(Math.PI/n),h,color,true,0,a)
    }),...Array.from({length:n},(_,i)=>{
      const a=i*tau/n
      return box(x+(r+.003)*Math.cos(a),y+(r+.003)*Math.sin(a),bottom+.005+h,.007,2*(r+.006)*Math.tan(Math.PI/n),.002,bright,false,0,a)
    })]
}
function marker(){
  const rise=.064,x=0.01,y=0.1,tip=-.125,r=.020,h=.059
  const moving=[...handle(blue),
    disc(0,0,.055,.026,.006,bright),box(0,0,.058,.028,.006,.001,blue,false),
    disc(0,0,-.057,.018,.008,steel),disc(0,0,-.086,.011,.057,bright),
    box(0,0,-.11975,.018,.018,.01048,blue),disc(0,0,-.103,.0111,.005,orange,false)]
  const fixed=vessel(x,y,tip,r,h,orange)
  return {moving,fixed,rise,mass:.041,com:[0,0,-.018],inertia:[.000131,.000131,.000022],
    free:{kind:'pen',tip:[0,0,tip],goal:[x,y,tip+h+.006],r,depth:.048}}
}
function down(s,cfg,d,c,grip,v,w,local){
  const b=cfg.item,p=cfg.free
  const [x,y,z]=sub(local(p.tip),p.goal)
  s.offset=[x*1000,y*1000]
  s.depth=-z*1000
  s.angle=Math.acos(Math.min(1,Math.max(-1,mat(d,b)[8])))/RAD
  const near=Math.hypot(x,y)<p.r-.010+.0008
  if(s.phase==='grasp'){
    s.held=grip&&!c.onDesk&&!c.nested&&s.height>65?s.held+5:0
    if(s.held>=s.required){s.change('align',5);s.lifted=true}
  }else if(s.phase==='align'){
    if(!grip||c.onDesk){s.change('grasp',150);return}
    if(near&&z>0&&s.angle<12)s.change('insert',100)
  }else if(s.phase==='insert'){
    if(!grip||c.onDesk){s.change('grasp',150);return}
    s.held=near&&-z>=p.depth&&s.angle<12&&v<.02?s.held+5:0
    if(s.held>=s.required)s.change('release',300)
  }else{
    if(!near||-z<p.depth||c.onDesk||s.angle>=20){s.change('grasp',150);return}
    s.held=!c.touching&&c.nested&&s.angle<20&&v<.012&&w<.20?s.held+5:0
    if(s.held>=s.required)s.outcome='success'
  }
}
