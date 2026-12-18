import {RAD,mat,length,local,pos,world,sub,rot} from './math.js'
import {bright,aqua,orange,disc,box,tau} from './revo-parts.js?v=6'

// Model the inner wall as well as the outside. The rack is a second free
// body with a weighted base and an upward-sloping lower branch.
export function cup(){
  const x=.143,y=.291,z=-.065,b=.118,a=12*RAD
  const rod=[0,-b,.149]
  const moving=[
    disc(0,0,-.062,.0328,.006,aqua),
    disc(0,0,-.05899,.028,.00025,bright,false)]
  for(let i=0;i<24;i++){
    const t=i*tau/24,c=Math.cos(t),s=Math.sin(t)
    moving.push(box(.031*c,.031*s,-.003,.004,.00865,.112,aqua,true,0,t),
      box(.031*c,.031*s,.052,.0042,.0087,.002,bright,false,0,t),
      box(.033*c,.033*s,-.052,.0008,.0087,.002,bright,false,0,t))
  }
  const wood=0xb8773b
  const extra=[{key:'rack',material:'rubber',at:[x,y,z],mass:.54,inertia:[.0024,.0024,.0012],com:[0,0,.022],
    parts:[disc(0,0,.009,.071,.018,wood),
      disc(0,0,.103,.013,.18,wood),disc(0,0,.196,.014,.008,orange),
      disc(0,-b/2,rod[2]-b*Math.tan(a)/2,.006,b/Math.cos(a),wood,true,Math.PI/2-a),
      disc(...rod,.007,.008,orange,true,Math.PI/2-a),
      disc(0,.034,.172,.006,.084,wood,true,-1.05)]}]
  return {moving,fixed:[],extra,rise:.004,mass:.063,com:[0,0,-.008],inertia:[.00011,.00011,.000063],
    free:{kind:'cup',rod,axis:[0,Math.cos(a),-Math.sin(a)],at:[x,y,z],depth:.05,pivot:true,roll:115}}
}
export function hang(s,cfg,d,c,grip,v,w){
  const p=cfg.free,b=cfg.item,r=b+2
  const tip=world(d,r,p.rod)
  const [x,y,z]=local(d,b,tip)
  // Report the mouth error in the same fixed axes as the wrist controls.
  s.offset=sub(world(d,b,[0,0,.053]),tip).map(v=>v*1000)
  s.depth=(.053-z)*1000
  s.angle=Math.acos(Math.min(1,Math.max(-1,rot(mat(d,b),[0,0,1]).reduce((t,v,i)=>t+v*p.axis[i],0))))/RAD
  const reach=length(sub(Array.from(pos(d,cfg.palm)),cfg.mount))
  s.clearance=1000*reach
  s.drift=1000*length(sub(sub(pos(d,r),cfg.origin),p.at))
  const load=c.pairs.filter(([a,b])=>a===0&&b===2||a===2&&b===0).reduce((m,t)=>m+t[2],0)
  s.support=load
  if(s.drift>20||c.pairs.some(([a,b,f])=>(a===2&&b<=-2||b===2&&a<=-2)&&f>.1)){s.outcome='collision';return}
  if(load>20){s.outcome='overload';return}
  if(s.phase==='grasp'){
    s.held=grip&&!c.onDesk&&s.height>70?s.held+5:0
    if(s.held>=s.required){s.change('align',75);s.lifted=true}
  }else if(s.phase==='release'){
    const sep=length(sub(pos(d,cfg.palm),s.home))
    s.clearance=1000*sep
    const steady=s.depth>34&&s.depth<116&&Math.hypot(x,y)<.03&&s.height>45&&load>.1&&s.clearance>45
    s.held=steady&&!c.touching&&!c.onDesk&&v<.012&&w<.22?s.held+5:0
    if(s.held>=s.required)s.outcome='success'
    if(c.onDesk)s.outcome='dropped'
  }else if(!grip||c.onDesk)s.outcome='dropped'
  else if(s.phase==='align'){
    s.held=s.depth<0&&s.angle<10&&Math.hypot(x,y)<.017?s.held+5:0
    if(s.held>=s.required)s.change('insert',100)
  }else{
    s.held=s.depth>=50&&s.angle<15&&Math.hypot(x,y)<.024?s.held+5:0
    if(s.held>=s.required){s.change('release',5000);s.home=Array.from(pos(d,cfg.palm))}
  }
}
