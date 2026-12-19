import {forward} from './console-rig.js'

const T=window.THREE
const v=(...xs)=>new T.Vector3(...xs)
const axis=(a,b)=>a.clone().sub(b).normalize()
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
function basis(tree){
  const {rows,tips,root}=tree,origin=i=>v(...rows.find(n=>n.id===i).origin)
  const palm=origin(root),mid=origin(tips[2])
  const up=axis(mid,palm)
  const across=axis(origin(tips[1]),origin(tips[4]))
  const front=up.clone().cross(across).normalize()
  // Use the side toward which the middle finger actually flexes as the palm.
  const test=Array(22).fill(0)
  test[5]=65
  const curled=forward(T,tree,test).map.get(tips[2]).world
  if(front.dot(v().setFromMatrixPosition(curled).sub(mid))<0)front.negate()
  return {up,front,across:up.clone().cross(front).normalize(),palm}
}

export class HandPreview {
  constructor(studio,trees){
    this.trees=trees
    this.scene=new T.Scene()
    this.camera=new T.OrthographicCamera(-1,1,1,-1,.001,5)
    this.renderer=new T.WebGLRenderer({alpha:true,antialias:true})
    if(T.SRGBColorSpace)this.renderer.outputColorSpace=T.SRGBColorSpace
    this.fill=new T.HemisphereLight(0xf2f8ff,0x91a5c8,1.02)
    this.key=new T.DirectionalLight(0xfff8ed,1.05)
    this.sideLight=new T.DirectionalLight(0xb5d6ff,.72)
    this.scene.add(this.fill,this.key,this.sideLight)
    this.materials=[0xdde5f2,0x49566e,0x4387ec,0x1ccab7].map(color=>
      new T.MeshStandardMaterial({color,roughness:.6,metalness:.14,side:T.DoubleSide}))
    this.entries=studio.entries
    this.canvas=this.renderer.domElement
    this.canvas.className='hcCanvas'
    this.canvas.setAttribute('aria-hidden','true')
    this.cursor=-1
    this.axisKeys=[]
    this.meshes=[]
    this.controls()
  }
  controls(){
    const c=this.canvas
    c.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return
      c.setPointerCapture(e.pointerId)
      this.last=[e.clientX,e.clientY]
    }
    c.onpointermove=e=>{
      if(!this.last||!c.hasPointerCapture(e.pointerId))return
      this.turn-=(e.clientX-this.last[0])*.009
      this.tilt=clamp(this.tilt+(e.clientY-this.last[1])*.009,-1.35,1.35)
      this.last=[e.clientX,e.clientY]
      this.paint()
    }
    c.onlostpointercapture=()=>{this.last=null}
    c.addEventListener('wheel',e=>{
      e.preventDefault()
      this.zoom=clamp(this.zoom*Math.exp(-e.deltaY*.0016),.55,2.8)
      this.paint()
    },{passive:false})
  }
  select(side){
    if(this.side===side)return
    this.side=side
    this.tree=this.trees[side]
    this.axes=basis(this.tree)
    for(const {mesh} of this.meshes)this.scene.remove(mesh)
    this.meshes=[]
    const keys=new Map()
    for(const row of this.tree.rows){
      const ids=row.axes.map(a=>a.n)
      keys.set(row.id,ids.length?ids:(keys.get(row.p)??[]))
    }
    for(const {id,object} of this.entries){
      if(!keys.has(id)||!object.isMesh)continue
      const mesh=new T.Mesh(object.geometry,this.materials[0])
      mesh.matrixAutoUpdate=false
      const color=object.material?.color
      this.meshes.push({mesh,id,keys:keys.get(id),shade:color&&color.r+color.g+color.b<.54?1:0})
      this.scene.add(mesh)
    }
    this.reset(false)
    this.axisKeys=[]
    this.update(Array(22).fill(0))
    this.fixed=this.bounds()
  }
  reset(back){
    this.turn=back?Math.PI:0
    this.tilt=0
    this.zoom=1
  }
  bounds(){
    const points=[]
    for(const {mesh} of this.meshes){
      const g=mesh.geometry
      if(!g.boundingBox)g.computeBoundingBox()
      const {min:a,max:b}=g.boundingBox
      for(const x of [a.x,b.x])for(const y of [a.y,b.y])for(const z of [a.z,b.z])
        points.push(v(x,y,z).applyMatrix4(mesh.matrix))
    }
    return points
  }
  update(deg,group=[],cursor=-1){
    this.axisKeys=group
    this.cursor=cursor
    const {map,anchors}=forward(T,this.tree,deg)
    this.anchors=anchors
    for(const {id,keys,mesh,shade} of this.meshes){
      mesh.matrix.copy(map.get(id).world)
      mesh.matrixWorldNeedsUpdate=true
      const i=keys.includes(cursor)?3:keys.some(k=>group.includes(k))?2:shade
      mesh.material=this.materials[i]
    }
  }
  render(w,h,box){
    const {up,across,front,palm}=this.axes,c=this.camera
    const face=front.clone().multiplyScalar(Math.cos(this.turn)).addScaledVector(across,Math.sin(this.turn))
    const view=face.clone().multiplyScalar(Math.cos(this.tilt)).addScaledVector(up,Math.sin(this.tilt))
    // Project the extended and live finger bounds into the camera's plane.
    // A narrow phone or side view must still fit a spread thumb at default zoom.
    const right=up.clone().cross(view).normalize(),above=view.clone().cross(right)
    const ext=new T.Box3()
    for(const point of box){
      const delta=point.clone().sub(palm)
      ext.expandByPoint(v(delta.dot(right),delta.dot(above),0))
    }
    const center=ext.getCenter(v()),dims=ext.getSize(v()).multiplyScalar(.5)
    const origin=palm.clone().addScaledVector(right,center.x).addScaledVector(above,center.y)
    const r=w/h,d=Math.max(dims.y,dims.x/r,.04)*1.13/this.zoom
    c.left=-d*r;c.right=d*r;c.top=d;c.bottom=-d
    c.position.copy(origin).add(view)
    c.up.copy(up)
    c.lookAt(origin)
    c.updateProjectionMatrix()
    this.key.position.copy(view).addScaledVector(up,1.0).addScaledVector(across,.6)
    this.sideLight.position.copy(view).multiplyScalar(-.65).addScaledVector(across,-1)
    if(w!==this.canvas.width||h!==this.canvas.height)this.renderer.setSize(w,h,false)
    this.renderer.render(this.scene,c)
  }
  thumbnail(canvas,deg){
    this.turn=this.side==='right'?-.82:.82
    this.tilt=.32
    this.update(deg)
    canvas.width=132
    canvas.height=92
    this.render(canvas.width,canvas.height,this.bounds())
    canvas.getContext('2d').drawImage(this.canvas,0,0)
  }
  paint(){
    const node=this.canvas.parentElement
    if(!node||!node.clientHeight)return
    const d=Math.min(2,window.devicePixelRatio||1)
    this.render(Math.round(node.clientWidth*d),Math.round(node.clientHeight*d),this.fixed.concat(this.bounds()))
    this.markers?.(this.axisKeys.map(i=>this.anchors[i].clone().project(this.camera)))
  }
  dispose(){
    this.canvas.remove()
    this.markers=null
    for(const m of this.materials)m.dispose()
    // Geometry belongs to the live scene and remains in use after switching panels.
    this.scene.clear()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}
