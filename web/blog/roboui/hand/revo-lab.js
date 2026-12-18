import {RAD,add,scale,rot,mat,length,sub} from './math.js'
import {ink,bright,steel,steelDark,aqua,blue,red,disc,box,handle} from './revo-parts.js?v=7'

export function pipette(vessel){
  // Angled barrel, its two shoulders resting on the fork of a lab stand.
  const rise=.081,x=.010,y=.146,r=.021
  const a=-25*RAD,start=[0,0,-.055],u=[0,Math.sin(a),-Math.cos(a)]
  const point=t=>add(start,scale(u,t))
  const part=(t,z,r,col,hit=true)=>disc(...point((t+z)/2),r,z-t,col,hit,a)
  const moving=[...handle(bright),disc(0,0,.060,.009,.014,steel),disc(0,0,.070,.015,.006,blue),
    disc(0,0,.049,.035,.006,blue,false),box(0,-.033,.025,.011,.002,.021,ink,false),
    box(0,-.0341,.026,.008,.0005,.003,bright,false),
    box(0,0,-.055,.058,.042,.006,aqua),
    part(.003,.044,.007,aqua),part(.044,.084,.0045,blue),part(.081,.086,.003,bright),
    ...[.05,.056,.062,.068,.074].map(m=>part(m,m+.0008,.0046,bright,false))]
  const fixed=[box(0,0,-.138,.083,.066,.008,ink),
    ...[-.023,.023].flatMap(q=>[box(q,0,-.098,.014,.041,.072,steel),box(q,0,-.060,.014,.041,.004,steelDark)]),
    ...vessel(x,y,-.142,r,.071,aqua)]
  return {moving,fixed,rise,mass:.041,com:[0,-.003,-.018],inertia:[.000131,.000144,.00003],
    free:{kind:'pipette',tip:point(.086),axis:u,goal:[x,y,-.065],r,depth:.05,pivot:true}}
}
export function tiltCheck(s,cfg,d,c,grip,v,w,local){
  const p=cfg.free,b=cfg.bodies.length-2
  const [x,y,z]=sub(local(p.tip),p.goal)
  const axis=rot(mat(d,b),p.axis)
  s.offset=[x*1000,y*1000]
  s.depth=-z*1000
  s.angle=Math.acos(Math.max(-1,Math.min(1,-axis[2])))/RAD
  if(p.kind==='drill')return checkDrill(s,cfg,d,c,grip,v,w,local)
  const near=Math.hypot(x,y)<.008
  if(p.kind==='pipette'){
    const three=grip&&c.objectLoad[1]>=.05&&c.objectLoad[2]>=.05
    if(s.lifted&&c.fixtureLoad>.1){s.outcome='tool_hit';return}
    if(s.phase==='grasp'){
      s.held=three&&!c.nested&&!c.onDesk&&s.height>35?s.held+5:0
      if(s.held>=s.required){s.change('tilt',100);s.lifted=true}
    }else if(!three||c.onDesk){s.change('grasp',150)}
    else if(s.phase==='tilt'){
      s.held=s.angle<6&&z>.002?s.held+5:0
      if(s.held>=s.required)s.change('align',50)
    }else if(s.phase==='align'){
      s.held=near&&z>.001&&s.angle<6?s.held+5:0
      if(s.held>=s.required)s.change('insert',300)
    }else{
      s.held=near&&Math.abs(s.depth-50)<=5&&s.angle<6&&v<.012&&w<.2&&!c.nested?s.held+5:0
      if(s.held>=s.required)s.outcome='success'
    }
  }
}


export function drill(){
  const rise=.028,x=.145,y=.161
  const moving=[...handle(red),
    // battery pack, trigger, forward motor, knurled chuck and steel bit
    box(0,.009,-.073,.067,.092,.032,ink),box(0,0,-.055,.053,.056,.017,red),
    box(0,.009,-.065,.068,.093,.006,red,false),
    box(0,.055,-.073,.038,.001,.009,steelDark,false),box(0,.0557,-.073,.016,.001,.003,bright,false),
    box(0,.007,.056,.045,.052,.026,red),
    box(0,.035,.043,.016,.016,.027,ink),
    disc(0,.013,.083,.031,.108,red,true,Math.PI/2),
    disc(0,-.044,.083,.030,.011,ink,true,Math.PI/2),
    disc(0,.070,.083,.027,.015,steelDark,true,Math.PI/2),
    disc(0,.091,.083,.021,.031,ink,true,Math.PI/2),
    disc(0,.109,.083,.015,.007,steel,true,Math.PI/2),
    disc(0,.119,.083,.004,.014,ink,true,Math.PI/2)]
  for(const f of [-1,1]){
    for(let j=0;j<5;j++)moving.push(box(f*.0307,-.028+.006*j,.083,.002,.003,.014,ink,false))
  }
  const wood=0xbd8758
  const fixed=[box(x,y,-.079,.167,.127,.020,wood)]
  for(let i=0;i<16;i++)fixed.push(box(x,y-.058+i*.0077,-.0689,.162,.0005,.0001,0x9d653c,false))
  for(const r of [.033,.018])fixed.push(disc(x,y,-.0688,.001+r,.0005,bright,false),disc(x,y,-.0684,r,.0004,wood,false))
  fixed.push(disc(x,y,-.068,.006,.0006,red,false))
  return {moving,fixed,rise,mass:.087,com:[0,.011,.005],inertia:[.000398,.000354,.000107],
    free:{kind:'drill',tip:[0,.126,.083],axis:[0,1,0],goal:[x,y,-.069],depth:.05,pivot:true,roll:110}}
}
function checkDrill(s,cfg,d,c,grip,v,w,local){
  const home=local([0,0,0]),up=mat(d,cfg.bodies.length-2)[8]
  if(c.fixtureLoad>.1){s.outcome='tool_hit';return}
  if(s.phase==='restore'||s.phase==='release'){
    s.offset=home.slice(0,2).map(x=>x*1000)
    s.angle=Math.acos(Math.min(1,Math.max(-1,up)))/RAD
  }
  if(s.phase==='grasp'){
    s.held=grip&&!c.onDesk&&s.height>45?s.held+5:0
    if(s.held>=s.required){s.change('aim',300);s.lifted=true}
  }else if(s.phase==='aim'){
    if(!grip||c.onDesk){s.change('grasp',150);return}
    const centered=Math.hypot(...s.offset)<=9&&s.angle<=6
    s.held=centered&&Math.abs(s.depth+50)<=7&&v<.015&&w<.2?s.held+5:0
    if(s.held>=s.required){s.change('restore',100);s.aim=[...s.offset,-s.depth,s.angle]}
  }else if(s.phase==='restore'){
    if(!grip){s.change('grasp',150);return}
    s.held=length(home)<.015&&up>.99&&c.onDesk&&v<.03?s.held+5:0
    if(s.held>=s.required)s.change('release',300)
  }else{
    if(length(home)>.018||up<.99){s.change('grasp',150);return}
    const sep=length(sub(Array.from(d.xpos.subarray(3*cfg.palm,3*cfg.palm+3)),cfg.mount))
    s.clearance=1000*sep
    s.held=c.onDesk&&!c.touching&&s.clearance>50&&v<.012&&w<.20?s.held+5:0
    if(s.held>=s.required)s.outcome='success'
  }
}
