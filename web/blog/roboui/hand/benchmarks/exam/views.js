import {mesh,move} from '../../scene.js?v=6'
import {maps} from './control.js'

const T=window.THREE
const vec=(...v)=>new T.Vector3(...v)
const color=a=>new T.Color().setRGB(...a.slice(0,3)).convertSRGBToLinear()
const titles={
  work:['Work surface','工作区'],pan:['Dustpan','簸箕'],shelf:['Shelf','架子'],socket:['Slot','插槽'],
  socket_side:['Slot side','插槽侧面'],holder:['Holder','托架'],hook_closeup:['Hook','挂钩'],
  mouth:['Envelope','信封口'],throat:['Stapler','订书钉'],handle_left:['Left handle','左把手'],
  rings:['Rings','活页环'],pages:['Pages','纸张'],
  overview:['Overview','全景'],closeup:['Close-up','近景'],front:['Front','正面'],side:['Side','侧面'],
  top:['Overhead','俯视'],palm:['Palm','手掌'],inhand_top:['Overhead','掌上方'],inhand_side:['Fingers','手指侧面'],
  left:['Left fingers','左指'],right:['Right fingers','右指'],wide:['Wide','全景'],fronthand:['Fingertips','指尖']
}
const mat=(r,p)=>new T.Matrix4().set(r[0],r[1],r[2],p[0],r[3],r[4],r[5],p[1],r[6],r[7],r[8],p[2],0,0,0,1)
const transform=(state,id)=>mat(state.xmat.subarray(9*id,9*id+9),state.xpos.subarray(3*id,3*id+3))
const xyz=(state,id)=>vec().fromArray(state.xpos,3*id)
function shape(g,material) {
  const [x,y,z]=g.size
  let geo
  switch(g.type){
    case 2:geo=new T.SphereGeometry(x,24,18);break
    case 3:geo=new T.CapsuleGeometry(x,2*y,8,18).rotateX(Math.PI/2);break
    case 4:geo=new T.SphereGeometry(1,24,18).scale(x,y,z);break
    case 5:geo=new T.CylinderGeometry(x,x,2*y,36).rotateX(Math.PI/2);break
    case 6:geo=new T.BoxGeometry(2*x,2*y,2*z);break
    default:throw Error('Unsupported object shape')
  }
  return new T.Mesh(geo,new T.MeshStandardMaterial(material))
}

export class Views {
  constructor(wrap,cfg,t,refresh) {
    this.wrap=wrap
    this.cfg=cfg
    this.t=t
    this.refresh=refresh
    this.hands=maps(cfg)
    this.dual=!!this.hands.left
    this.tips=false
    this.focus=-1
    this.offsets=[]
    this.labels=[]
    this.renderer=new T.WebGLRenderer({alpha:false,antialias:true,preserveDrawingBuffer:true})
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.5))
    this.renderer.setClearColor(0x0e131b)
    this.renderer.shadowMap.enabled=true
    this.renderer.shadowMap.autoUpdate=false
    this.renderer.shadowMap.type=T.PCFSoftShadowMap
    wrap.append(this.renderer.domElement)
    this.scene=new T.Scene()
    this.scene.background=new T.Color(0xe5ebed)
    this.scene.add(new T.HemisphereLight(0xfff9ef,0xebf1ff,1.46))
    const key=new T.DirectionalLight(0xfff8ee,1.91)
    key.castShadow=true
    key.shadow.mapSize.set(1024,1024)
    key.shadow.normalBias=.0008
    key.shadow.bias=-.00022
    this.key=key
    this.scene.add(key,key.target)
    const fill=new T.DirectionalLight(0xc9ddff,.92)
    fill.position.set(-1,1,1.15)
    this.scene.add(fill)
    const rim=new T.DirectionalLight(0xe9fcff,.72)
    rim.position.set(0,-1,-.4)
    this.scene.add(rim)
    this.camera=new T.PerspectiveCamera(40,1,.002,20)
    this.camera.up.set(0,0,1)
    this.groups=new Map()
    for(let i=0;i<4;i++){
      const button=document.createElement('button')
      button.type='button'
      button.className='ex-cam'
      button.onclick=()=>this.select(this.focus===i?-1:i)
      this.labels.push(button)
      wrap.append(button)
    }
    this.gestures()
    this.observer=new ResizeObserver(()=>this.size())
    this.observer.observe(wrap)
  }

  async create(geoms,assets,first) {
    const textures={},loader=new T.TextureLoader()
    await Promise.all([...new Set(geoms.map(g=>g.texture).filter(Boolean))].map(async file=>{
      if(!/^[a-f\d]{20}\.png$/.test(file))throw Error('Unexpected texture name')
      const map=await loader.loadAsync(new URL('../../media/benchmarks/exam/art/'+file,import.meta.url).href)
      map.flipY=false
      map.colorSpace=T.SRGBColorSpace
      map.wrapS=map.wrapT=T.RepeatWrapping
      textures[file]=map
    }))
    for(const g of geoms) {
      if(!this.groups.has(g.id)){
        const group=new T.Group()
        group.matrixAutoUpdate=false
        this.groups.set(g.id,group)
        this.scene.add(group)
      }
      const alpha=g.color[3]
      const metal=/steel|stainless|metal|silver|chrome|shaft/.test(g.material)
      const material={color:color(g.color),metalness:metal?.44:.08,roughness:metal?.36:.63,
        side:g.texture||alpha<1?T.DoubleSide:T.FrontSide,transparent:alpha<1,opacity:alpha,depthWrite:alpha>=.99}
      if(g.texture)material.map=textures[g.texture]
      const item=g.type===7?mesh(assets[g.mesh],1e-5,material):shape(g,material)
      item.castShadow=alpha>.65
      item.receiveShadow=alpha>=.99
      item.position.fromArray(g.pos)
      item.quaternion.set(g.quat[1],g.quat[2],g.quat[3],g.quat[0])
      item.updateMatrix()
      this.groups.get(g.id).add(item)
    }
    if(this.cfg.paper){
      const geo=new T.BufferGeometry()
      geo.setAttribute('position',new T.Float32BufferAttribute(new Float32Array(first.flex.length),3))
      geo.setIndex(this.cfg.paper.faces)
      this.paper=new T.Mesh(geo,new T.MeshStandardMaterial({side:T.DoubleSide,color:color(this.cfg.paper.color),roughness:.91}))
      this.paper.castShadow=this.paper.receiveShadow=true
      this.scene.add(this.paper)
    }
    this.sources={}
    for(const pose of this.cfg.cameras){
      const world=mat(pose.matrix,pose.origin)
      const local=transform(first,pose.body).invert().multiply(world)
      this.sources[pose.name]={...pose,local}
    }
    this.fingers={}
    for(const [side,hand] of Object.entries(this.hands)){
      this.fingers[side]=this.cfg.bodyNames.flatMap((n,i)=>
        n.startsWith(side==='left'?'l':'r')&&/(?:_DP|tip_sensor_frame)$/i.test(n)?[i]:[])
      if(!this.fingers[side].length)this.fingers[side]=[hand.palm]
    }
    this.state=first
    const base=this.sources.closeup||this.sources.socket||this.sources.work||this.sources.inhand_top||this.sources.overview||Object.values(this.sources)[0]
    const from=vec(...base.origin)
    const along=vec(-base.matrix[2],-base.matrix[5],-base.matrix[8])
    let center=vec()
    for(const h of Object.values(this.hands))center.add(xyz(first,h.palm))
    center.multiplyScalar(1/Object.keys(this.hands).length)
    const depth=Math.max(.06,center.clone().sub(from).dot(along))
    this.at=from.clone().addScaledVector(along,depth)
    if(this.cfg.locked)this.at=xyz(first,this.hands.right.palm).lerp(this.fingerCenter('right'),.72)
    this.key.target.position.copy(this.at)
    this.key.position.copy(this.at).add(vec(.65,-.77,1.35))
    const size=this.cfg.locked?.32:this.dual?1.2:.7
    Object.assign(this.key.shadow.camera,{left:-size,right:size,bottom:-size,top:size,near:.04,far:5})
    this.key.shadow.camera.updateProjectionMatrix()
    this.pick()
    this.update(first)
    this.size()
  }

  pick(){
    const s=this.sources
    const top=s.inhand_top?'inhand_top':s.hook_closeup?'hook_closeup':'top'
    const near=['socket','work','handle_left','closeup','inhand_side','front'].find(k=>s[k])||'right'
    const alt=['throat','rings','socket_side','mouth','pan','shelf','side','front'].find(k=>s[k]&&k!==near)
    const far=this.cfg.task==='bicycle_pump_stroke'?'wide':'overview'
    this.names=[far,top,this.tips&&this.dual?'left':near,
      this.tips?(this.dual?'right':'fronthand'):alt||(this.dual&&near!=='right'?'right':'side')]
    this.offsets=[]
    this.select(-1)
  }
  toggle(){this.tips=!this.tips;this.pick()}
  select(n){this.focus=n;this.labels.forEach((button,i)=>{
    const name=this.names[i],label=titles[name]
    button.hidden=n!==-1&&i!==n
    button.textContent=n===i?this.t('返回四视图','Back to grid'):('0'+(i+1)+'  '+(label?this.t(label[1],label[0]):name.replaceAll('_',' ')))
  });this.render();this.refresh?.()}
  update(state){
    this.state=state
    for(const [id,group] of this.groups){
      move(group,state,id)
      group.matrixWorldNeedsUpdate=true
    }
    if(this.paper){
      const geo=this.paper.geometry
      geo.attributes.position.array.set(state.flex)
      geo.attributes.position.needsUpdate=true
      geo.computeVertexNormals()
      geo.computeBoundingSphere()
    }
    this.renderer.shadowMap.needsUpdate=true
    this.render()
  }

  cameraAt(i,w,h){
    const name=this.names[i],c=this.camera,pose=this.sources[name]
    c.aspect=w/h
    let center=this.at.clone()
    if(this.cfg.locked&&(name==='overview'||name==='side')){
      c.position.copy(center).add(name==='overview'?vec(.19,-.21,.18):vec(.03,-.345,.018))
      c.fov=36
      c.lookAt(center)
    } else if(pose){
      const matrix=transform(this.state,pose.body).multiply(pose.local)
      c.position.setFromMatrixPosition(matrix)
      c.quaternion.setFromRotationMatrix(matrix)
      c.fov=pose.fov
      // The wrist-mounted views are already centered on the fingertips.
      if(name==='inhand_top'||name==='inhand_side')c.fov+=6
      const d=pose.body?this.fingerCenter('right'):center
      const dir=c.getWorldDirection(vec())
      center=c.position.clone().addScaledVector(dir,Math.max(.07,d.sub(c.position).dot(dir)))
    } else {
      c.fov=40
      if(name==='left'||name==='right'||name==='fronthand') {
        const which=name==='left'?'left':'right'
        center=this.fingerCenter(which)
        const along=center.clone().sub(xyz(this.state,this.hands[which].palm)).normalize()
        const dir=name==='fronthand'?vec(-.64,.72,.72):vec(.74,which==='left'?.65:-.65,.9)
        c.position.copy(center).addScaledVector(dir.addScaledVector(along,.8).normalize(),.34)
      } else if(name==='top'){
        const h=this.cfg.task==='paper_half_fold'?.52:this.cfg.task==='drying_rack_unfold'?1.7:this.dual?1.45:.91
        c.position.copy(center).add(vec(.001,-.0001,h))
      } else {
        c.position.copy(center).add(vec(.18,this.dual?-1.46:-.86,.22))
      }
      c.lookAt(center)
    }
    if(c.aspect<1.15)c.fov=Math.min(105,2*Math.atan(Math.tan(c.fov*Math.PI/360)*1.15/c.aspect)*180/Math.PI)
    const p=this.offsets[i]
    c.zoom=p?.zoom||1
    if(p&&(p.x||p.y)){
      const delta=c.position.clone().sub(center)
      delta.applyAxisAngle(vec(0,0,1),-p.x)
      const axis=vec(0,0,1).cross(delta).normalize()
      delta.applyAxisAngle(axis,-p.y)
      c.position.copy(center).add(delta)
      c.lookAt(center)
    }
    c.updateProjectionMatrix()
  }
  fingerCenter(which){
    const tips=this.fingers[which]
    return tips.reduce((a,i)=>a.add(xyz(this.state,i)),vec()).multiplyScalar(1/tips.length)
  }
  size(){
    const w=this.wrap.clientWidth,h=this.wrap.clientHeight
    if(w<6||h<6)return
    this.w=w;this.h=h
    this.renderer.setSize(w,h,false)
    this.render()
  }
  render(){
    if(!this.state||!this.w||!this.names)return
    const {w,h,renderer:r,focus}=this
    r.setScissorTest(false)
    r.clear()
    r.setScissorTest(true)
    for(let i=0;i<4;i++){
      if(focus!==-1&&focus!==i)continue
      const cols=focus===-1?2:1, gap=cols===2?5:0
      const cw=Math.floor((w-gap)/cols),ch=Math.floor((h-gap)/cols)
      const x=i%cols*(cw+gap),y=cols===2&&i>1?ch+gap:0
      const tag=this.labels[i]
      tag.style.left=x+9+'px'
      tag.style.top=y+9+'px'
      r.setViewport(x,h-y-ch,cw,ch)
      r.setScissor(x,h-y-ch,cw,ch)
      this.cameraAt(i,cw,ch)
      r.render(this.scene,this.camera)
    }
    r.setScissorTest(false)
  }
  gestures(){
    const canvas=this.renderer.domElement
    const which=e=>this.focus!==-1?this.focus:(e.offsetX>this.w/2?1:0)+(e.offsetY>this.h/2?2:0)
    const offset=i=>this.offsets[i]??={x:0,y:0,zoom:1}
    let drag
    canvas.onpointerdown=e=>{
      drag={i:which(e),x:e.clientX,y:e.clientY,id:e.pointerId,moved:false}
      canvas.setPointerCapture(e.pointerId)
    }
    canvas.onpointermove=e=>{
      if(!drag||e.pointerId!==drag.id)return
      const x=e.clientX-drag.x,y=e.clientY-drag.y
      if(!drag.moved&&Math.abs(x)+Math.abs(y)<4)return
      drag.moved=true
      const p=offset(drag.i)
      p.x+=x*.01;p.y=Math.min(1.44,Math.max(-1.44,p.y+y*.01))
      drag.x=e.clientX;drag.y=e.clientY
      this.render()
    }
    canvas.onpointerup=e=>{
      if(!drag||drag.id!==e.pointerId)return
      if(!drag.moved)this.select(this.focus===-1?drag.i:-1)
      drag=null
    }
    canvas.onpointercancel=()=>{drag=null}
    canvas.addEventListener('wheel',e=>{
      e.preventDefault()
      const p=offset(which(e))
      p.zoom=Math.min(6,Math.max(.45,p.zoom*Math.exp(-e.deltaY*.002)))
      this.render()
    },{passive:false})
  }
}
