import {RAD,mat,sub} from './math.js'
import {ink,bright,steel,steelDark,red,disc,box,handle,tau} from './revo-parts.js?v=8'

const circle=(x,y,z,r,h,t,n,color,hit)=>Array.from({length:n},(_,i)=>{
  const a=i*tau/n
  return box(x+r*Math.cos(a),y+r*Math.sin(a),z,t,2*(r+t*.5)*Math.tan(Math.PI/n),h,color,hit,0,a)
})

export function pan(paired=false){
  const x=paired?.195:.181,y=paired?0:.169,z=-.119,h=.024,center=paired?0:.122,r=.077
  const moving=[...handle(steelDark),
    disc(0,0,-.062,.021,.022,ink),box(0,.03,-.073,.032,.081,.015,ink),
    box(0,.052,-.082,.032,.043,.027,steelDark),
    disc(0,center,z+.003,r,.006,steelDark),
    disc(0,center,z+.006,r-.003,.0004,ink,false),
    ...circle(0,center,z+.024,r-.002,.040,.005,30,ink,true),
    ...circle(0,center,z+.044,r-.002,.001,.006,40,steel,false)]
  const fixed=[box(x,y,z+h/2,.188,.212,h,ink),
    box(x,y,z+h-.002,.189,.213,.002,steel,false),
    ...circle(x,y,z+h+.0004,.073,.0007,.002,52,bright,false),
    ...circle(x,y,z+h+.0004,.045,.0007,.002,42,red,false),
    ...[-1,0,1].map(i=>disc(x+i*.024,y-.091,z+h+.0006,.005,.0008,i?bright:red,false))]
  if(paired){
    moving.splice(0,handle(steelDark).length+3)
    for(const sign of [-1,1]){
      const offset=.17*sign, color=sign>0?steelDark:ink
      for(const piece of handle(color)){piece.p[1]+=offset;moving.push(piece)}
      moving.push(disc(0,offset,-.063,.021,.026,color),
        box(0,.123*sign,-.079,.031,.112,.015,color),box(0,.084*sign,-.084,.038,.02,.022,steel))
    }
    return {fixed,moving,rise:.058,mass:.154,com:[0,0,-.070],inertia:[.0026,.00055,.00256],
      free:{kind:'pair',team:true,distance:x,platform:1000*h,lift:75,pivot:true,cargo:[]}}
  }
  return {fixed,moving,rise:.058,mass:.069,com:[0,.068,-.063],inertia:[.000495,.00024,.000394],
    free:{kind:'pan',plate:[0,center,z],goal:[x,y,z+h],lift:50,pivot:true}}
}
export function seatPan(s,cfg,d,c,grip,v,w,local){
  const [x,y,z]=sub(local(cfg.free.plate),cfg.free.goal)
  s.offset=[x*1000,y*1000]
  s.depth=-z*1000
  s.angle=Math.acos(Math.min(1,Math.max(-1,mat(d,cfg.bodies.length-2)[8])))/RAD
  const centered=Math.hypot(x,y)<.015&&s.angle<6
  if(s.phase==='grasp'){
    s.held=grip&&!c.onDesk&&!c.nested&&s.height>50&&z>.015?s.held+5:0
    if(s.held>=s.required){s.change('carry',100);s.lifted=true}
  }else if(s.phase==='release'){
    const seated=centered&&Math.abs(z)<.003&&c.nested&&!c.onDesk
    s.held=seated&&v<.015&&w<.15&&!c.touching?s.held+5:0
    if(s.held>=s.required)s.outcome='success'
    if(!centered||c.onDesk||z>.015)s.change('grasp',150)
  }else if(!grip||c.onDesk)s.change('grasp',150)
  else if(s.phase==='carry'){
    s.held=centered&&z>.01&&!c.nested?s.held+5:0
    if(s.held>=s.required)s.change('seat',75)
  }else{
    s.held=centered&&Math.abs(z)<.008&&c.nested&&v<.03?s.held+5:0
    if(s.held>=s.required)s.change('release',350)
  }
}
