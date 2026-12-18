import {RAD,mat,pos,sub,local as localPoint} from './math.js'
import {bright,steel,orange,blue,red,gold,ink,disc,box,tau} from './revo-parts.js?v=7'

function wall(list,x,y,z,r,h,width,color,count=24){
  for(let i=0;i<count;i++){
    const a=i*tau/count, c=Math.cos(a),s=Math.sin(a)
    list.push(box(x+r*c,y+r*s,z,width,2*r*Math.tan(Math.PI/count)+.0006,h,color,true,0,a))
  }
}
function grains(count,r){
  const extra=[]
  for(let i=0;i<count;i++){
    const u=i%4-1.5,v=Math.floor(i/4)%4-1.5
    const d=2*r+.0006,z=-.0568+r+Math.floor(i/16)*d
    const m=.00081,I=.4*m*r*r
    extra.push({key:'grain_'+i,mass:m,inertia:[I,I,I],material:'grain',at:[d*u,d*v,z],
      parts:[{shape:'sphere',p:[0,0,0],size:[r],color:i%3===0?gold:orange,hit:true,rx:0,rz:0}]})
  }
  return extra
}
export function pour(kettle=false){
  const rise=.004,base=-.065,goal=kettle?[.14,.227,base]:[.127,.205,base],r=kettle?.044:.084,h=kettle?.069:.064
  const moving=[disc(0,0,-.061,.033,.008,steel)]
  wall(moving,0,0,.005,.031,.124,.004,kettle?blue:red)
  wall(moving,0,0,.067,.031,.002,.004,steel)
  if(kettle){
    // Sloped spout with a rectangular outlet, partial lid and side handle.
    moving.push(
      box(0,-.013,.068,.055,.037,.004,ink),
      disc(0,-.016,.074,.008,.010,steel),
      box(0,.041,.086,.05,.004,.047,blue,true,-.435),
      box(0,.009,.089,.052,.004,.048,steel,true,-.35),
      ...[-1,1].map(z=>box(z*.024,.024,.088,.004,.037,.048,blue,true,-.41)),
      box(.065,0,.065,.078,.013,.010,ink),box(.065,0,-.061,.078,.013,.007,ink),
      box(.1,0,.002,.011,.013,.130,ink))
  }
  const fixed=[disc(...goal.slice(0,2),base+.006,r+.005,.012,blue),
    disc(...goal.slice(0,2),base+.0122,r,.0004,bright,false)]
  wall(fixed,goal[0],goal[1],base+h*.5,r+.003,h,.006,blue,32)
  wall(fixed,goal[0],goal[1],base+h,r+.003,.002,.006,bright,32)
  if(kettle)fixed.push(box(.20,.227,-.006,.036,.012,.008,blue),box(.20,.227,-.05,.036,.012,.008,blue),box(.218,.227,-.028,.008,.012,.046,blue))
  const extra=grains(kettle?32:64,.0055)
  return {moving,fixed,extra,rise,mass:.055,com:[0,0,-.007],inertia:[.000126,.000126,.000057],
    free:{kind:'pour',pivot:true,roll:125,lift:75,r,h,goal,spout:kettle?[0,.034,.108]:[0,.029,.068],count:extra.length,radius:.0055,kettle}}
}
export function measurePour(s,cfg,d,c,grip,v,w,local){
  const p=cfg.free,b=cfg.item,k=cfg.kp.length
  if(c.pairs.some(([a,b,f])=>(a>=2&&b<=-2||b>=2&&a<=-2)&&f>.02)){
    s.outcome='collision';return
  }
  const center=sub(pos(d,b),cfg.origin)
  const exit=sub(local(p.spout),p.goal)
  s.depth=1000*(exit[2]-p.h)
  s.angle=Math.acos(Math.max(-1,Math.min(1,mat(d,b)[8])))/RAD
  const returning=s.phase==='restore'||s.phase==='release'
  s.offset=(returning?center:exit).slice(0,2).map(x=>x*1000)
  s.rest??=Array(p.count).fill(0)
  s.collected=s.steady=0
  const atHome=Math.hypot(center[0],center[1])<=.04&&Math.abs(center[2])<.025&&s.angle<=15&&c.onDesk
  const ok=atHome&&v<.009&&w<.15&&!c.touching
  for(let i=0;i<p.count;i++){
    if(!s.initialChecked){
      const [u,v,h]=localPoint(d,b,pos(d,b+2+i))
      if(Math.hypot(u,v)>.029-p.radius+.001||h<-.058+p.radius||h>.067-p.radius){
        s.outcome='spill';return
      }
    }
    const [x,y,z]=sub(sub(pos(d,b+2+i),cfg.origin),p.goal)
    const inside=Math.hypot(x,y)<p.r-p.radius+.001&&z>.012+p.radius-.001&&z<p.h
    if(inside)s.collected++
    const a=k+6+i*6
    const slow=inside&&Math.hypot(d.qvel[a],d.qvel[a+1],d.qvel[a+2])<=.02
    s.rest[i]=ok&&slow?s.rest[i]+5:0
    if(s.rest[i]>=1000)s.steady++
  }
  s.initialChecked=true
  const threshold=Math.ceil(p.count*.8)
  if(s.phase==='grasp'){
    if(s.collected>0){s.outcome='spill';return}
    s.held=grip&&!c.onDesk&&s.height>p.lift?s.held+5:0
    if(s.held>=s.required){s.change('pour',5);s.lifted=true}
  }else if(s.phase==='release'){
    s.held=s.rest.slice().sort((a,b)=>b-a)[threshold-1]
    if(s.steady>=threshold)s.outcome='success'
  }else if(!grip)s.outcome='dropped'
  else if(s.phase==='pour'){
    if(s.collected>=threshold&&s.angle>80)s.change('restore',100)
  }else{
    s.held=atHome?s.held+5:0
    if(s.held>=s.required)s.change('release',1000)
  }
}
