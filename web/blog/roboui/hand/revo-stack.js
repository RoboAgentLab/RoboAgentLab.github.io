import {RAD,sub,length,mat,pos} from './math.js'
import {ink,aqua,bright,blue,gold,orange,disc,box} from './revo-parts.js?v=8'

// The three pieces are free bodies. The two pickup stands only lift the
// pieces clear of the fingertips during the initial approach.
const edge=.066,stand=.028,base=[.148,.046,-stand]
const levels=['cube','cylinder']
export function stack(){
  const fixed=[]
  for(const y of [0,.16]){
    fixed.push(disc(0,y,-.047,.019,stand,ink),
      disc(0,y,-.037,.0192,.003,bright,false))
  }
  const mass=.052,inertia=[.000038,.000038,.000038],com=[0,0,0]
  const extra=[
    {key:'cylinder',at:[0,.16,0],parts:[disc(0,0,0,.033,.066,blue),disc(0,0,0,.0333,.01,bright,false)],mass,
      inertia:[.000033,.000033,.000028],com},
    {key:'bottom',at:base,parts:[box(0,0,0,edge,edge,edge,orange)],mass:.089,inertia:[.000065,.000065,.000065],com}
  ]
  return {moving:[box(0,0,0,edge,edge,edge,gold)],fixed,extra,rise:0,mass,com,inertia,
    free:{kind:'multi',pivot:true,id:'stack_blocks',lift:60,items:levels}}
}
export function stackScore(s,cfg,d,c){
  s.slot??=0
  s.depth=0
  const parts=[0,2,3].map((idx,i)=>{
    const b=cfg.item+idx,a=cfg.kp.length+i*6
    const f=Array(5).fill(0)
    let support=false,arm=false,ground=false
    for(const [j,k,n] of c.pairs){
      const other=j===idx?k:k===idx?j:null
      if(other===null)continue
      if(other===[3,0,-1][i]&&n>.01)support=true
      if(other===-1||other===1)ground=true
      if(other===-2)arm=true
      if(other<=-3)f[-other-3]+=n
    }
    const center=sub(pos(d,b),cfg.origin)
    const angle=Math.acos(Math.max(-1,Math.min(1,mat(d,b)[8])))/RAD
    const still=length(d.qvel.slice(a,a+3))<.01&&length(d.qvel.slice(a+3,a+6))<.2
    const clear=!arm&&!f.some(n=>n>0)
    const grip=f[0]>.05&&f.slice(1).some(n=>n>.05)
    return {angle,center,still,clear,grip,ground,support}
  })
  const root=parts[2]
  const ok=root.support&&root.clear&&root.still&&root.angle<6&&length(sub(root.center,base))<.012
  for(const [i,p] of parts.slice(0,2).entries()){
    p.delta=sub(p.center,i?parts[0].center:root.center)
    p.delta[2]-=edge
    p.aligned=Math.hypot(...p.delta.slice(0,2))<.012&&p.angle<8
    p.seated=p.support&&p.aligned&&Math.abs(p.delta[2])<.003
    p.safe=p.seated&&p.clear&&p.still&&ok
  }
  const a=parts[s.slot]
  s.which=levels[s.slot]
  s.from=a.center.map(x=>x*1000)
  s.offset=a.delta.map(x=>x*1000)
  s.height=s.from[2]
  s.angle=a.angle
  s.overall=parts.slice(0,2).map(p=>p.safe)
  if(parts.some(p=>p.angle>45||p.center[2]<-.04)){s.outcome='dropped';return}
  if(s.phase==='grasp'){
    s.held=a.grip&&!a.ground&&s.height>60?s.held+5:0
    if(s.held>=s.required)s.change('carry',50)
  }else if(s.phase==='release'){
    s.held=s.overall.slice(0,s.slot+1).every(Boolean)?s.held+5:0
    if(s.held>=s.required){
      if(s.slot===1)s.outcome='success'
      else{s.slot++;s.change('grasp',150)}
    }
  }else if(!a.grip&&!a.seated)s.outcome='dropped'
  else if(s.phase==='carry'){
    s.held=a.aligned&&a.delta[2]>.012?s.held+5:0
    if(s.held>=s.required)s.change('seat',100)
  }else{
    s.held=a.aligned&&a.still&&a.delta[2]<.037&&a.delta[2]>-.001?s.held+5:0
    if(s.held>=s.required)s.change('release',700)
  }
}
