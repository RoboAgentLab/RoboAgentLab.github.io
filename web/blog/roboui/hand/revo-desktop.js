// A RoboUI MuJoCo reconstruction of install_dimm_power_on. In this
// tabletop frame the socket is +X from the stand and the cap faces up.
// The module has six free degrees of freedom even with both hands closed.
import {RAD,sub,add,scale,mix,pos,mat} from './math.js'
import {ink,bright,orange,steel,steelDark,aqua,gold,disc,box} from './revo-parts.js?v=8'

export function desktop(){
 const rise=.094
 const moving=[box(0,0,0,.0062,.133,.044,aqua)]
 const fixed=[box(0,0,-.0228,.021,.040,.0016,ink),
   box(.085,0,-.067,.022,.138,.002,steelDark)]
 for(const s of [-1,1]){
   fixed.push(box(s*.0044,0,-.016,.002,.040,.012,ink))
   fixed.push(box(.085+s*.0049,0,-.061,.002,.137,.010,steelDark),
      box(.085+s*.0061,0,-.0529,.137,.007,.0012,orange,true,1.107,-s*Math.PI/2))
 }
 // Exposed edge contacts, two banks of chips and a marked socket.
 const pcb=0x195450,graphite=0x1b2531,coating=0x293d4b
 const stripe=(x,y,z,w,h,d,c)=>box(x,y,z,w,h,d,c,false)
 for(const side of [-1,1]){
   for(let i=-3;i<=3;i++){
     moving.push(stripe(side*.00314,.016*i,.003,.0002,.012,.017,graphite),
       stripe(side*.00329,.016*i,.007,.00015,.007,.0009,steelDark))
   }
   for(let i=-22;i<=22;i++)if(i!==3)
     moving.push(stripe(side*.00317,i*.00286,-.018,.0002,.00235,.006,gold))
   fixed.push(stripe(.085+side*.0049,0,-.05594,.002,.137,.0002,orange),
    stripe(.085,side*.072,-.058,.014,.006,.019,bright))
 }
 moving.push(stripe(0,0,.0221,.0062,.133,.00015,pcb))
 for(const i of [-1,1])moving.push(stripe(0,.047*i,.02222,.0062,.009,.0001,gold))
 fixed.push(stripe(.049,0,-.151,.228,.432,.008,ink),
   stripe(.049,0,-.111,.213,.419,.072,coating),
   stripe(.049,0,-.072,.210,.414,.006,pcb),
   stripe(0,0,-.047,.018,.036,.051,steelDark),
   stripe(.013,-.171,-.043,.045,.044,.054,graphite),
   disc(.013,-.171,-.014,.019,.004,steel,false),
   disc(.013,-.171,-.012,.017,.002,ink,false),
   stripe(.043,.140,-.060,.081,.081,.016,graphite),
   disc(.043,.140,-.049,.039,.008,steelDark,false),
   disc(.043,.140,-.045,.035,.002,ink,false))
 for(const s of [-1,1])for(const t of [-1,1]){
    fixed.push(disc(.049+s*.095,t*.196,-.068,.004,.003,steel,false),
     disc(.043+s*.035,.140+t*.035,-.050,.002,.004,steel,false))
 }
 for(let i=0;i<5;i++)fixed.push(stripe(.119+i*.004,0,-.0688,.001,.295,.00026,gold),
   stripe(-.028+.004*i,0,-.0688,.001,.244,.00026,gold))
 for(let i=-3;i<=3;i++){
   fixed.push(disc(.105,.022*i,-.063,.005,.014,steelDark,false),
     disc(.105,.022*i,-.055,.0044,.002,steel,false),
     stripe(-.042,i*.031,-.063,.013,.022,.010,ink))
 }
 const fan=[disc(0,0,0,.011,.010,ink,false),disc(0,0,.005,.008,.002,bright,false)]
 for(let i=0;i<9;i++){
   const a=i*2*Math.PI/9
   fan.push(box(.019*Math.cos(a),.019*Math.sin(a),0,.025,.009,.003,i?steel:orange,false,.26,a+.31))
 }
 const cap=disc(0,0,0,.012,.006,orange)
 const extra=[
  {key:'power',at:[.013,-.171,-.005],parts:[cap,{...stripe(0,0,.003,.019,.020,.0004,orange),label:'⏻',inkColor:ink}],
   mass:.012,inertia:[.000001,.000001,.000002],slide:{max:.005,damping:1,friction:.02,spring:200}},
  {key:'rotor',at:[.043,.140,-.039],parts:fan,
   mass:.026,inertia:[.000006,.000006,.000011],hinge:true}
 ]
 return {moving,fixed,rise,extra,mass:.024,com:[0,0,0],inertia:[.0000392,.00000398,.00003552],free:{kind:'pair',desktop:true}}
}
// Open and closing joint angles (degrees) in each rig's public joint order.
const targets={
 sharpa:{pad:[.109,.061,.006],
  open:[8.257,15.404,81.548,34.071,-2,2,5,3,7.84,-10,12.58,19.91,5.58,13.64,-1.61,0,5.59,48.285,-20.002,80.002,0.281,30.73],
  close:[9.143,19.214,85.767,35.676,-2,2,5,3,7.84,-10,12.58,19.91,5.58,13.64,-1.61,0,5.59,55.64,-18.834,77.559,5.847,20.046]},
 revo:{pad:[.144,.055,.005],
  open:[-10,25.862,51.859,11.663,-4,3,10,8,-15.76,-5,22.73,31.93,0.63,2,21.21,23.84,43.609,55.339,39.325,51.738,40.001],
  close:[-10,21.476,67.991,14.147,-4,3,10,8,-15.76,-5,22.73,31.93,0.63,2,21.21,23.84,49.451,60.11,45.968,41.896,32.219]},
}
export function deskConfig(cfg){
 const wave=cfg.robot==='sharpa'
 const {pad,open,close}=targets[cfg.robot]
 const first=wave?12:6, span=wave?29:27
 const posture=a=>{
   const v=cfg.grasps[0].slice()
   cfg.order.forEach((k,i)=>v[k-first]=a[i]*RAD)
   return v
 }
 const home=posture(open),pinch=posture(close)
 home.forEach((v,i)=>cfg.start[first+i]=cfg.start[first+i+span]=v)
 const grasps=[home,mix(home,pinch,.54),mix(home,pinch,.83),pinch]
 const right=add(cfg.origin,[0,-.047,0]),left=add(cfg.origin,[0,.047,0])
 const wrists=[sub(right,pad),sub(left,[pad[0],-pad[1],pad[2]])]
 return {...cfg,grasps,wrists,rollHome:0,bounds:[[-62,171],[-160,162],[-75,108],[-58,58],[-30,35],[-55,55]],guides:[right,left]}
}
// The long DIMM axis is local y here. Check the two physical ends, not just
// the centroid. All interlocks use measured state at the 5 ms scoring tick.
export function checkDesk(s,cfg,d,c){
 const [x,y,z]=scale(sub(pos(d,cfg.item),cfg.origin),1000)
 const M=mat(d,cfg.item),n=cfg.kp.length
 const fingers=[c.objectLoad[0],c.objectLoad[1],c.leftLoad[0],c.leftLoad[1]]
 s.height=z
 s.offset=[x-85,y,z+44]
 s.tilt=Math.acos(Math.min(1,Math.max(-1,(M[0]+M[4]+M[8]-1)/2)))/RAD
 s.seated=Math.abs(y)<1.6&&Math.abs(x-85)+66.5*Math.abs(M[1])<1.9&&
    Math.abs(z+44)+66.5*Math.abs(M[7])<1.2&&s.tilt<3.5
 s.pinch=Math.min(...fingers)
 if(s.pinch>=.04&&z>=3.5)s.lifted=true
 if(!s.seated){
   s.inserted=false;s.unloaded=0;s.locked=false;s.powered=false;s.powerMs=0
 }
 if(s.lifted&&s.seated&&s.pinch>=.04&&c.fixtureLoad>=.35)s.inserted=true
 if(!s.locked){
   s.unloaded=s.inserted&&Math.max(...fingers)<.04?(s.unloaded||0)+5:0
   if(s.unloaded>=500)s.locked=true
 }
 s.travel=1000*d.qpos[n+7]
 s.speed=d.qvel[n+7]
 s.keyForce=c.powerForce
 s.angle=s.tilt
 if(s.locked&&s.seated&&s.travel>=3.4&&s.keyForce>.15)s.powered=true
 if(s.powered)s.powerMs=(s.powerMs||0)+5
 const ready=s.powerMs>=450&&s.travel<1&&s.keyForce<.05&&s.speed>32.3
 s.required=500
 s.held=ready&&s.seated&&Math.max(...fingers)<.04?s.held+5:0
 s.phase=!s.lifted?'lift':!s.inserted?'seat':!s.locked?'unload':!s.powered?'power':'fan'
 if(s.held>=500)s.outcome='success'
}
