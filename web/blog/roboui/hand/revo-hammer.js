import {RAD,mat,sub} from './math.js'
import {ink,steel,steelDark,orange,red,box,disc,handle} from './revo-parts.js?v=6'

// The striking face sits below a short offset mallet.
// The nail has one passive sliding degree of freedom, resisted by friction.
export function hammer(){
  const x=.141,y=.157,l=.155,z=-.103,wood=0xc48148
  const moving=[...handle(wood),
    disc(0,0,-.062,.022,.023,wood),
    box(0,.072,-.076,.033,.178,.024,wood),
    box(0,l,-.067,.048,.054,.058,steelDark),
    disc(0,l,-.094,.026,.018,steel),disc(0,l,-.037,.023,.006,steel),
    box(0,l,-.065,.049,.018,.011,orange,false),
    box(0,.012,-.094,.046,.042,.018,ink)]
  const fixed=[box(x,y,z+.04,.12,.18,.08,wood),
    ...Array.from({length:18},(_,i)=>box(x-.053+i*.0062,y,z+.0802,.0006,.177,.0003,0x9a593a,false)),
    disc(x,y,z+.0804,.022,.0006,0x995536,false),disc(x,y,z+.0808,.020,.0005,wood,false)]
  const top=z+.08+.07+.008
  const extra=[{key:'nail',at:[x,y,top],mass:.016,slide:{max:.07,damping:1.35,friction:.85},
    inertia:[1.3e-5,1.3e-5,9e-7],com:[0,0,-.038],
    parts:[disc(0,0,-.004,.011,.008,steelDark),disc(0,0,-.047,.004,.081,steel,false),
      disc(0,0,.0002,.005,.0004,red,false)]}]
  return {moving,fixed,extra,rise:.042,mass:.071,com:[0,.062,-.049],inertia:[.000531,.000161,.00046],
    free:{kind:'hammer',face:[0,l,z],nail:[x,y,top],pivot:true,lift:150}}
}
export function drive(s,cfg,d,c,grip,v,w,local){
  s.travel=d.qpos[cfg.kp.length+7]*1000
  const [x,y,z]=sub(local(cfg.free.face),cfg.free.nail)
  s.depth=-1000*z-s.travel
  // Estimate the face speed from a trailing 15 ms window at the 200 Hz readout.
  s.zSamples??=[]
  s.zSamples.push(z)
  const down=s.zSamples.length===4?(s.zSamples.shift()-z)/.015:0
  s.angle=Math.acos(Math.min(1,Math.max(-1,mat(d,cfg.item)[8])))/RAD
  s.offset=[1000*x,1000*y]
  const touch=c.pairs.filter(([a,b])=>a===0&&b===2||a===2&&b===0).reduce((m,t)=>m+t[2],0)
  if(c.pairs.some(([a,b,f])=>(a===2&&b<=-2||b===2&&a<=-2)&&f>.01)){s.outcome='collision';return}
  if(s.phase==='grasp'){
    if(s.travel>2){s.outcome='miss';return}
    s.held=grip&&!c.onDesk&&!c.nested&&s.height>150&&s.angle<10?s.held+5:0
    if(s.held>=s.required){s.change('strike',5);s.lifted=true}
  }else if(!grip||c.onDesk){s.outcome='dropped';return}
  else if(s.phase==='strike'){
    if(touch>.1&&Math.hypot(x,y)<.024&&s.angle<17){
      s.strike=Math.max(s.strike||0,touch)
      s.impact=Math.max(s.impact||0,down)
    }
    if(s.travel>2&&!s.strike){s.outcome='miss';return}
    if(s.travel>=69&&s.strike>=.8&&s.impact>=.065)s.change('raise',250)
  }else{
    s.held=s.travel>68&&touch===0&&s.depth< -45&&v<.025&&w<.20?s.held+5:0
    if(s.held>=s.required)s.outcome='success'
  }
}
