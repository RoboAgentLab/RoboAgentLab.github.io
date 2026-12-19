// Render the moving and stationary bodies separately. Decorative grooves,
// ticks and enamel follow body transforms and never feed back into MuJoCo.
import {potLoops} from './revo-pot.js?v=31'
import {fittings,kettlePoint} from './revo-fixtures.js?v=34'
import {stationNames,station} from './revo-stations.js?v=34'
const T=window.THREE
const tau=2*Math.PI
function legend(group,p,size,label,ink){
  const canvas=document.createElement('canvas')
  canvas.height=128
  canvas.width=Math.round(canvas.height*size[1]/size[0])
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#'+ink.toString(16).padStart(6,'0')
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  ctx.font='bold '+(label.length===1?88:58)+'px system-ui, sans-serif'
  ctx.fillText(label,canvas.width/2,64,canvas.width*.91)
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=4
  const mark=new T.Mesh(new T.PlaneGeometry(2*size[1],2*size[0]),
    new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}))
  mark.rotation.z=-Math.PI/2
  mark.position.set(p[0],p[1],p[2]+size[2]+.00012)
  group.add(mark)
}
export function addFixture(studio) {
  const {bodies,fixture}=studio.config
  const dial=fixture==='rotate_knob',pot=fixture==='lift_pot_lid'
  const radius=pot ? .036 : .033
  const rotating=new T.Group(),base=new T.Group()
  function shape(group,geometry,color,x,y,z,metal=.18,rough=.44){
    const part=new T.Mesh(geometry,new T.MeshStandardMaterial({color,metalness:metal,roughness:rough}))
    part.position.set(x,y,z)
    part.castShadow=part.receiveShadow=true
    group.add(part)
    return part
  }
  if(Object.hasOwn(stationNames,fixture)) {
    const {moving,fixed,extra=[]}=station(fixture,studio.config.team,studio.config.leftOnly)
    for(const [i,parts] of [moving,fixed,...extra.map(e=>e.parts)].entries()) {
      const group=i>1?new T.Group():i?base:rotating
      for(const {shape:kind,p,size,color,rx,rz,label,inkColor} of parts) {
        if(label)legend(group,p,size,label,inkColor)
        const cylinder=kind==='cylinder'
        const geometry=kind==='sphere'?new T.SphereGeometry(size[0],14,10):cylinder?new T.CylinderGeometry(size[0],size[0],size[1]*2,56):
          new T.BoxGeometry(...size.map(half=>2*half))
        const mesh=shape(group,geometry,color,...p)
        mesh.rotation.set(rx+(cylinder?Math.PI/2:0),0,rz,'ZYX')
      }
      group.matrixAutoUpdate=false
      studio.attach(group,bodies.length-2-extra.length+i)
    }
    return
  }
  function drum(group,r,h,z,color,metal,rough){
    const item=shape(group,new T.CylinderGeometry(r,r,h,80),color,0,0,z,metal,rough)
    item.rotation.x=Math.PI/2
    return item
  }
  function ring(group,r,s,z,color) {
    return shape(group,new T.TorusGeometry(r,s,10,80),color,0,0,z,.44)
  }
  function tick(group,r,len,width,z,a,color){
    const pt=shape(group,new T.BoxGeometry(len,width,.00044),color,r*Math.cos(a),r*Math.sin(a),z,.08)
    pt.rotation.z=a
  }
  const graphite=0x243041,chrome=0xbecbd1,sun=0xffac2c,light=0xf1f8ff,teal=0x147181
  const h=dial ? .102 : .120,top=dial ? .051 : .054,mid=top-h/2
  drum(rotating,radius-.00015,h-.002,mid,graphite)
  ring(rotating,radius-.0014,.0013,top-.0014,graphite)
  ring(rotating,radius-.0014,.0013,top-h+.0014,graphite)
  for(let k=0;k<72;k++){
    const a=k*tau/72
    const rib=shape(rotating,new T.BoxGeometry(.0005,.001,h-.011),
      k%3?0x354453:0x46576a,(radius-.0002)*Math.cos(a),(radius-.0002)*Math.sin(a),mid)
    rib.rotation.z=a
  }
  drum(rotating,radius-.0014,.0016,top-.0008,dial?0x206aae:graphite)
  if(dial){
    drum(base,.066,.006,.003,0x253548)
    drum(base,.015,.024,.018,chrome,.54)
    ring(base,.064,.0008,.006,chrome)
    const zero=studio.config.leftOnly?tau/4:-tau/4, goal=zero+35*tau/360
    for(let k=-8;k<=12;k++) {
      const target=k===7
      tick(base,.054,k%2&&!target?.006:.011,target?.003:.00125,.0062,zero+k*tau/72,target?sun:light)
    }
    const arc=shape(base,new T.RingGeometry(.046,.048,48,1,zero,goal-zero),sun,0,0,.0062)
    arc.castShadow=false
    tick(rotating,.020,.022,.003,top+.00025,zero,sun)
    ring(rotating,.008,.0006,top,chrome)
    drum(rotating,.0074,.0003,top+.00016,graphite)
    for(let k=0;k<3;k++)tick(rotating,.017,.023,.001,top+.00023,tau*k/3+.29,0x2875b5)
  }else if(pot){
    const copper=0xbf562b, glaze=0xe17b40
    const side=new T.CylinderGeometry(.089,.089,.077,80,1,true)
    const coat=shape(base,side,copper,0,0,.041,.35,.26)
    coat.rotation.x=Math.PI/2
    coat.material.side=T.DoubleSide
    const inside=shape(base,new T.CylinderGeometry(.083,.083,.074,80,1,true),graphite,0,0,.043)
    inside.rotation.x=Math.PI/2
    inside.material.side=T.BackSide
    drum(base,.089,.006,.003,graphite)
    drum(base,.083,.001,.006,0x171e28)
    ring(base,.086,.003,.077,chrome)
    ring(base,.088,.0014,.013,glaze)
    for(const [a,b] of potLoops){
      const p=new T.Vector3(...a),q=new T.Vector3(...b),mid=p.clone().lerp(q,.5)
      const edge=shape(base,new T.CylinderGeometry(.006,.006,p.distanceTo(q),20),graphite,...mid.toArray())
      edge.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),q.clone().sub(p).normalize())
      for(const x of [p,q])shape(base,new T.SphereGeometry(.006,16,8),graphite,...x.toArray())
    }
    drum(rotating,.091,.008,-.070,copper,.37,.24)
    ring(rotating,.089,.0016,-.067,chrome)
    ring(rotating,.058,.0008,-.0657,glaze)
    ring(rotating,.037,.0014,-.066,chrome)
    ring(rotating,.028,.001,top,chrome)
    drum(rotating,.026,.0006,top,copper,.41)
    for(let i=0;i<3;i++){
      const a=.2+.13*i
      const vent=shape(rotating,new T.CylinderGeometry(.002,.002,.0005,16),graphite,.073*Math.cos(a),.073*Math.sin(a),-.0658)
      vent.rotation.x=Math.PI/2
    }
  }else{
    drum(base,.071,.08,.04,teal,.39,.31)
    const along=new T.Vector3(0,1,0)
    fittings.forEach(([r,z,x,h,a,b],i)=>{
      const p=new T.Vector3(...kettlePoint(r,z)),q=new T.Vector3(...kettlePoint(x,h))
      const axis=q.clone().sub(p).normalize(),mid=p.clone().lerp(q,.5)
      const pipe=shape(base,new T.CylinderGeometry(b,a,p.distanceTo(q),32),
        i<2?teal:graphite,...mid.toArray(),i<2?.34:.12,.38)
      pipe.quaternion.setFromUnitVectors(along,axis)
      if(i===1) {
        const rim=shape(base,new T.CylinderGeometry(b+.001,b+.001,.005,32),chrome,...q.toArray(),.51)
        rim.quaternion.copy(pipe.quaternion)
        const hole=shape(base,new T.CylinderGeometry(b-.001,b-.001,.001,32),0x162836,
          ...q.addScaledVector(axis,.00225).toArray())
        hole.quaternion.copy(pipe.quaternion)
      } else if(i!==4)shape(base,new T.SphereGeometry(b,20,12),i===0?teal:graphite,...q.toArray())
    })
    drum(base,.0714,.008,.005,graphite)
    ring(base,.0704,.0011,.077,chrome)
    ring(base,.0698,.0014,.012,0x114957)
    drum(base,.062,.00045,.08,0x182832)
    drum(rotating,.073,.008,-.070,teal,.38,.29)
    ring(rotating,.0715,.0016,-.067,chrome)
    ring(rotating,.035,.0012,-.066,chrome)
    drum(rotating,.028,.00024,top+.00013,chrome,.4,.34)
    ring(rotating,.024,.0006,top+.0003,graphite)
    for(let i=0;i<3;i++) {
      const a=i*.13+.2
      const vent=shape(rotating,new T.CylinderGeometry(.002,.002,.0004,18),graphite,.051*Math.cos(a),.051*Math.sin(a),-.0658)
      vent.rotation.x=Math.PI/2
    }
  }
  for(const [i,group] of [rotating,base].entries()){
    group.matrixAutoUpdate=false
    studio.attach(group,bodies.length-2+i)
  }
}
