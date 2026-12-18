import {mesh,move} from '../../scene.js?v=14'
const T=window.THREE
const v=(...arr)=>new T.Vector3(...arr)
const aqua=0x50e5e2
const warm=0xffa540
const palette=[0xffae4b,0xb3b6ff,0x8ddd91,0xf594b0,0x87c5ff]
const targetMaterial=()=>new T.MeshBasicMaterial({
  color:aqua,transparent:true,opacity:.16,depthWrite:false,side:T.DoubleSide
})

function primitive(type,size){
  const [r,h,z]=size
  if(type===4)return new T.SphereGeometry(1,36,24).scale(r,h,z)
  if(type===5)return new T.CylinderGeometry(r,r,2*h,36).rotateX(Math.PI/2)
  if(type===6)return new T.BoxGeometry(r*2,h*2,z*2)
  if(type===3){
    if(T.CapsuleGeometry)return new T.CapsuleGeometry(r,h*2,8,20).rotateX(Math.PI/2)
    const points=[]
    for(const sign of [-1,1])for(let k=0;k<=8;k++){
      const a=(k-4+sign*4)*Math.PI/16
      points.push(new T.Vector2(r*Math.cos(a),h*sign+r*Math.sin(a)))
    }
    return new T.LatheGeometry(points,24).rotateX(Math.PI/2)
  }
  if(type===2)return new T.SphereGeometry(r,24,16)
  throw Error('Unknown hand geometry '+type)
}
function rig(cfg,data,scene){
  const hand=new Map(),r=cfg.ref
  const ghost=r.ghost?{xpos:new Float64Array(r.ghost.xpos),xmat:new Float64Array(r.ghost.xmat)}:null
  function joint(id){
    if(!hand.has(id)){
      const group=new T.Group()
      group.matrixAutoUpdate=false
      scene.add(group)
      hand.set(id,group)
    }
    return hand.get(id)
  }
  const ghostHand=new T.Group()
  scene.add(ghostHand)
  for(const g of cfg.shapes){
    const item=g.id===r.obj,ref=g.id===r.ref
    const cap=['top','cli'].includes(g.name)
    const color=cap?0xf66232:item?0xffb04a:g.id<12?0xa8b7bd:0xf9f3e7
    const mat={color,roughness:.56,metalness:item?.27:.04}
    const part=g.mesh?mesh(data[g.mesh],1e-5,mat):new T.Mesh(primitive(g.type,g.size),new T.MeshStandardMaterial(mat))
    part.position.fromArray(g.pos)
    const [w,x,y,z]=g.quat
    part.quaternion.set(x,y,z,w)
    part.updateMatrix()
    if(ref){
      part.material=targetMaterial()
      part.material.opacity=.12
      part.add(new T.LineSegments(new T.EdgesGeometry(part.geometry,27),new T.LineBasicMaterial({color:aqua,opacity:.67,transparent:true})))
    }
    joint(g.id).add(part)
    if(ghost&&g.id>=11){
      const pose=new T.Group()
      pose.matrixAutoUpdate=false
      move(pose,ghost,g.id)
      pose.matrixWorldNeedsUpdate=true
      const copy=part.clone()
      copy.material=targetMaterial()
      pose.add(copy)
      ghostHand.add(pose)
    }
  }
  const show=s=>{
    for(const [id,group] of hand){
      move(group,s,id)
      // The task stores the orientation reference away from the hand.
      // Display its orientation at the native goal, leaving physics unchanged.
      if(id===r.ref)group.matrix.setPosition(...s.goals[0])
      group.matrixWorldNeedsUpdate=true
    }
  }
  return {show,hand,ghostHand}
}

function muscles(scene){
  const shaft=new T.CylinderGeometry(1,1,1,8)
  const strokes=new T.InstancedMesh(shaft,new T.MeshStandardMaterial({roughness:.56}),1024)
  strokes.frustumCulled=false
  scene.add(strokes)
  const y=v(0,1,0),direction=v(),a=v(),b=v(),pen=new T.Object3D()
  const orange=new T.Color(0xf35d39),mute=new T.Color(0x936157),focus=new T.Color(0xffcb62)
  function show(s,selected,visible){
    let count=0
    strokes.visible=visible
    if(!visible)return
    s.paths.forEach((path,i)=>{
      const lit=selected.includes(i)
      const value=Math.min(1,s.act[i])
      const color=lit?focus:mute.clone().lerp(orange,value)
      const r=lit?.00145:.00054+.00061*value
      for(let j=3;j+2<path.length;j+=3){
        a.fromArray(path,j-3)
        b.fromArray(path,j)
        direction.subVectors(b,a)
        const len=direction.length()
        if(len<1e-7)continue
        pen.position.addVectors(a,b).multiplyScalar(.5)
        pen.scale.set(r,len+.00012,r)
        pen.quaternion.setFromUnitVectors(y,direction.normalize())
        pen.updateMatrix()
        strokes.setMatrixAt(count,pen.matrix)
        strokes.setColorAt(count++,color)
      }
    })
    strokes.count=count
    strokes.instanceMatrix.needsUpdate=true
    if(strokes.instanceColor)strokes.instanceColor.needsUpdate=true
  }
  return show
}
function markers(cfg,scene){
  const layer=new T.Group()
  scene.add(layer)
  const point=(r,color,wire=false)=>{
    const dot=new T.Mesh(new T.SphereGeometry(r,wire?13:18,wire?9:12),new T.MeshBasicMaterial({color,wireframe:wire}))
    layer.add(dot)
    return dot
  }
  const arrows=[]
  const addAxis=(color)=>{
    const arrow=new T.ArrowHelper(v(0,0,1),v(),.105,color,.012,.008)
    for(const part of [arrow.line,arrow.cone]){
      part.material.depthTest=false
      part.material.depthWrite=false
      part.material.transparent=true
      part.renderOrder=8
    }
    layer.add(arrow)
    arrows.push(arrow)
  }
  const {family,ref:r}=cfg
  if(r.ref!==undefined){addAxis(warm);addAxis(aqua)}
  const ends=family==='Reach'||family==='Pose'?palette.map((c,i)=>{
    const start=point(.003,c),end=point(.0044,aqua,true)
    const line=new T.Line(new T.BufferGeometry().setFromPoints([v(),v()]),new T.LineDashedMaterial({color:c,dashSize:.003,gapSize:.002}))
    line.frustumCulled=false
    layer.add(line)
    return {start,end,line}
  }):[]
  const halo=family==='ObjHold'?point(r.near,aqua,true):null
  if(halo){
    halo.material.depthTest=false
    halo.material.transparent=true
    halo.material.opacity=.9
    halo.renderOrder=9
  }
  const show=s=>{
    if(halo)halo.position.fromArray(s.goals[0])
    ends.forEach(({start,end,line},i)=>{
      start.position.fromArray(s.tips[i])
      end.position.fromArray((r.ghost?.targets||s.goals)[i])
      const a=line.geometry.attributes.position
      a.setXYZ(0,...start.position.toArray())
      a.setXYZ(1,...end.position.toArray())
      a.needsUpdate=true
      line.computeLineDistances()
    })
    arrows.forEach((arrow,i)=>{
      const axis=v(...(i?s.status.reference:s.status.axis)).normalize()
      const center=i?v(...s.goals[0]):v().fromArray(s.xpos,3*r.obj)
      const length=family==='PenTwirl'?.201:.129
      arrow.position.copy(center).addScaledVector(axis,-length*.5)
      arrow.setDirection(axis)
      arrow.setLength(length,.015,.01)
    })
  }
  return {show,layer}
}

export function studio(wrap,cfg,data){
  const scene=new T.Scene()
  scene.add(new T.HemisphereLight(0xfffafa,0x8396ac,1.14))
  for(const [c,i,x,y,z] of [[0xffead5,1.12,.3,-.15,.44],[0xc4e9ff,1.22,-.2,-.38,.1],[0xafd9ff,.6,.02,.16,-.24]]){
    const key=new T.DirectionalLight(c,i)
    key.position.set(x,y,z)
    scene.add(key)
  }
  const body=rig(cfg,data,scene),lines=muscles(scene),target=markers(cfg,scene)
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true})
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.65))
  const canvas=renderer.domElement
  canvas.setAttribute('aria-hidden','true')
  wrap.prepend(canvas)
  const flat=['ObjHold','PenTwirl','Reorient'].includes(cfg.family)
  const center=flat?v(-.247,-.526,1.44):v(-.18,-.529,1.434)
  const camera=new T.OrthographicCamera(-1,1,1,-1,.02,2.1)
  camera.up.set(0,0,1)
  let theta=0,phi=0,zoom=1,tendons=true,guide=true,state,focus=[],drag
  const draw=()=>{
    if(!state||!wrap.clientWidth||!wrap.clientHeight)return
    const w=wrap.clientWidth,h=wrap.clientHeight
    const view=.298/zoom
    const scale=view/2/Math.min(w,h)
    camera.left=-w*scale
    camera.right=w*scale
    camera.top=h*scale
    camera.bottom=-h*scale
    camera.position.set(Math.cos(theta)*Math.cos(phi),Math.sin(theta)*Math.cos(phi),Math.sin(phi))
    camera.position.multiplyScalar(.68).add(center)
    camera.lookAt(center)
    camera.updateProjectionMatrix()
    renderer.render(scene,camera)
  }
  const resize=()=>{
    if(!wrap.clientWidth||!wrap.clientHeight)return
    renderer.setSize(wrap.clientWidth,wrap.clientHeight,false)
    draw()
  }
  const update=s=>{
    state=s
    body.show(s)
    target.show(s)
    lines(s,focus,tendons)
    body.ghostHand.visible=guide
    target.layer.visible=guide
    if(cfg.ref.ref!==undefined)body.hand.get(cfg.ref.ref).visible=guide
    draw()
  }
  function home(){
    theta=flat?1.11:-.59
    phi=flat?1.0:.45
    zoom=flat?1.09:1.17
    draw()
  }
  function turn(dx,dy){
    theta+=dx
    phi=Math.min(1.54,Math.max(-1.54,phi+dy))
    draw()
  }
  function scale(n){
    zoom=Math.min(3,Math.max(.47,zoom*n))
    draw()
  }
  canvas.onpointerdown=e=>{
    if(drag||e.button!==0)return
    drag={id:e.pointerId,x:e.clientX,y:e.clientY}
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    drag.x=e.clientX;drag.y=e.clientY
    turn(-dx*.012,dy*.012)
  }
  canvas.onlostpointercapture=canvas.onpointercancel=e=>{if(drag?.id===e.pointerId)drag=null}
  canvas.addEventListener('wheel',e=>{
    e.preventDefault()
    scale(Math.exp(-Math.max(-100,Math.min(100,e.deltaY))*.002))
  },{passive:false})
  canvas.ondblclick=home
  home()
  resize()
  new ResizeObserver(resize).observe(wrap)
  return {update,home,turn,scale,
    highlight(ids){focus=ids;if(state){lines(state,focus,tendons);draw()}},
    toggle(key){
      if(key==='paths')tendons=!tendons
      if(key==='goal')guide=!guide
      if(state)update(state)
      return key==='paths'?tendons:guide
    }
  }
}
