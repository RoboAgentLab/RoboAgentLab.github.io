import { Studio, mesh, move, colours } from '../scene.js?v=6'
import { dexViews,dexColor,DexScene } from './dex-scene.js'
import { asset } from '../math.js'

const T=window.THREE
// target, minimum vertical extent, minimum horizontal extent, yaw, elevation
const framing={
  piano:[[0,.117,.84],.52,.99,0,1.02],
  reach:[[1.008,.889,.16],.263,.32,2.73,1.03],
  shadow:[[1.042,.891,.166],.29,.375,2.71,.97],
  'adroit-door':[[0,.01,.264],.88,.96,.86,.68],
  'adroit-pen':[[.057,-.217,.225],.385,.46,-.19,1.06],
  'adroit-hammer':[[.043,-.132,.139],.49,.635,.87,.62],
  'adroit-relocate':[[0,-.137,.163],.66,.73,.55,.73]
}
const wood={tablecube:'#b2bcc9',MatFoil:'#8f9fb0',MatWood:'#a06a41',MatWoodB:'#e37d37'}
const cyan='#217fd0'
function primitive({type,size:[x,y,z]},mat) {
  let geo
  switch(type) {
    case 2:geo=new T.SphereGeometry(x,32,18);break
    case 3:geo=new T.CapsuleGeometry(x,2*y,9,28).rotateX(Math.PI/2);break
    case 4:geo=new T.SphereGeometry(1,32,20).scale(x,y,z);break
    case 5:geo=new T.CylinderGeometry(x,x,2*y,36).rotateX(Math.PI/2);break
    case 6:geo=new T.BoxGeometry(2*x,2*y,2*z);break
    default:throw Error('Shape '+type)
  }
  return new T.Mesh(geo,new T.MeshStandardMaterial(mat))
}
function label(text,color,width) {
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=96
  const ctx=canvas.getContext('2d')
  ctx.fillStyle=color
  ctx.beginPath()
  ctx.arc(48,48,47,0,2*Math.PI)
  ctx.fill()
  ctx.fillStyle='#fff'
  ctx.font='700 67px system-ui'
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  ctx.fillText(text,48,51)
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  return new T.Mesh(new T.PlaneGeometry(width,width),new T.MeshBasicMaterial({
    map,transparent:true,depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1
  }))
}
function jointColor(body) {
  if(/distal$/.test(body))return colours[['th','ff','mf','rf','lf'].indexOf(body.split(':').at(-1).slice(0,2))]
  if(/wrist|forearm|middle$/.test(body))return '#536074'
  return '#d5dbe2'
}
function orientationMark(item,shape,alpha) {
  // Tangible and target shapes share exactly the same local orientation marks.
  // These are render-only and never contribute to contacts or goal distance.
  const [x,y,z]=shape.size
  const len=shape.type===3?x+y:z
  const w=[x,shape.type===3?x:y,len]
  for(let i=0;i<3;i++) {
    const geo=new T.SphereGeometry(.12*Math.min(...w),12,10)
    const mat=new T.MeshBasicMaterial({color:['#ec3c32','#08b06c','#2355ee'][i],
      transparent:alpha<1,opacity:alpha})
    const mark=new T.Mesh(geo,mat)
    mark.position.setComponent(i,w[i]*.978)
    item.add(mark)
  }
  if(shape.type===6) {
    const mark=label('Z','#2553cc',x*1.05)
    mark.position.z=z*1.002
    mark.material.opacity=alpha
    item.add(mark)
    const line=new T.LineSegments(new T.EdgesGeometry(item.geometry),
      new T.LineBasicMaterial({color:'#213047',opacity:.45,transparent:true}))
    item.add(line)
  } else {
    const ring=new T.Mesh(new T.TorusGeometry(x,.06*x,8,36),
      new T.MeshStandardMaterial({color:cyan,transparent:alpha<1,opacity:alpha}))
    ring.scale.y=shape.type===3?1:y/x
    item.add(ring)
  }
}
export class TaskScene extends Studio {
  async load() {
    const c=this.config
    this.customCamera=true
    this.piano=c.family==='piano'
    this.keys=new Map()
    const [center,h,w,yaw,pitch]=c.camera||framing[this.piano?'piano':c.tips?'reach':c.suite==='shadow'?'shadow':c.id]
    this.presets=[[center,h,w,yaw,pitch],[center,h,w,0,1.56],[center,h,w,1.28,.3],[center,h*1.65,w*1.6,yaw,.54]]
    if(this.piano)this.presets.push([[-.16,.081,.835],.32,.42,0,1.26],[[.286,.081,.835],.32,.42,0,1.26])
    if(c.family==='dexjoco') {
      this.presets=dexViews(c)
      this.dex=new DexScene(c,label)
      await this.dex.load()
      this.camera.near=.015
      this.camera.updateProjectionMatrix()
    }
    const lamp=this.lamp, l=Math.max(h,w)
    lamp.castShadow=true
    lamp.position.set(center[0]+.29,center[1]-.45,center[2]+.89)
    lamp.target.position.set(...center)
    lamp.shadow.mapSize.set(1024,1024)
    Object.assign(lamp.shadow.camera,{near:.04,far:3,left:-l*.8,right:l*.8,top:l*.8,bottom:-l*.8})
    lamp.shadow.normalBias=l*.0015
    lamp.shadow.bias=-.00012
    const parts=new Map()
    this.parts=parts
    const add=(id,obj)=>{
      if(!parts.has(id)) {
        const root=new T.Group()
        root.matrixAutoUpdate=false
        this.attach(root,id)
        parts.set(id,root)
      }
      parts.get(id).add(obj)
    }
    if(this.piano) {
      for(const s of await asset('revo-meshes.json.gz')) {
        if(s.id<1||s.id>57)continue
        const b=c.bodies[s.id], dark=/rubber|touch|elastomer/.test(b)
        const tip=c.hands[0].tips.indexOf(c.bodies.indexOf(b.replace('_DIP_rubber_','_DIP_')))
        const color=tip>=0&&dark?colours[tip]:dark?'#384357':'rgb('+s.color.join(',')+')'
        const a=mesh(s,1e-5,{color,metalness:.16,roughness:.5})
        a.matrixAutoUpdate=true
        add(s.id+57,a)
        const bimanual=a.clone()
        bimanual.scale.y=-1
        add(s.id,bimanual)
      }
    }
    const visuals=this.piano?null:await asset('benchmarks/'+c.family+'-visuals.json.gz')
    for(const g of c.geoms) {
      const body=c.bodies[g.id], name=g.name
      if(this.dex&&(/^(wall_|target)/.test(name)||/^target/.test(body)))continue
      const robot=g.material.endsWith('MatViz')
      let color=wood[g.material]|| (robot?jointColor(body):
        'rgb('+g.color.slice(0,3).map(v=>Math.round(255*v)).join(',')+')')
      const ghost=g.id===c.phantom
      if(body==='object')color='#e19238'
      if(this.dex)color=dexColor(g,body,color)
      if(ghost)color='#3ab577'
      const opacity=ghost?.43:g.color[3]
      const material={color,roughness:.55,metalness:robot?.26:.09,opacity,transparent:opacity<1,depthWrite:opacity>.8}
      const item=g.type===7?mesh(visuals[g.mesh],1e-5,material):primitive(g,material)
      item.matrixAutoUpdate=true
      item.position.set(...g.pos)
      item.quaternion.set(...g.quat.slice(1),g.quat[0])
      item.castShadow=!ghost&&opacity>.76
      item.receiveShadow=true
      if(c.suite==='shadow'&&(body==='object'||ghost))orientationMark(item,g,opacity)
      if(this.piano&&/^key\d+$/.test(name)) {
        const k=Number(name.slice(3))
        this.keys.set(k,[item,color,g.id])
        const n=[18,23,24,33,38,39].indexOf(k)
        if(n>=0) {
          const chip=label('CGA'[n%3],n>2?'#1d8772':'#3155b4',.022)
          chip.position.set(0,.011,g.size[2]+.0001)
          item.add(chip)
        }
      }
      this.dex?.part(item,g)
      add(g.id,item)
    }
    this.dex?.setupLens(add)
    if(c.tips)for(let i=0;i<5;i++) {
      const target=new T.Mesh(new T.SphereGeometry(.009,18,12),new T.MeshBasicMaterial({
        color:colours[[1,2,3,4,0][i]],opacity:.7,transparent:true,depthWrite:false,wireframe:true
      }))
      target.position.set(...c.goal.slice(3*i,3*i+3))
      this.scene.add(target)
    }
    if(c.id==='adroit-relocate') {
      const target=new T.Mesh(new T.SphereGeometry(.041,32,24),new T.MeshStandardMaterial({
        color:0x2edc92,transparent:true,opacity:.53,depthWrite:false}))
      target.position.set(...c.goal)
      this.scene.add(target)
    }
    if(c.suite==='shadow') {
      const floor=new T.Mesh(new T.PlaneGeometry(4,4),new T.MeshStandardMaterial({color:'#abbacf'}))
      floor.position.set(1,1,0)
      floor.receiveShadow=true
      this.scene.add(floor)
    }
    this.mount()
  }
  view(i) {
    const [center,h,w,a,p]=this.presets[i]||this.presets[0]
    this.target.set(...center)
    this.height=h;this.width=w;this.yaw=a;this.pitch=p
    this.viewIndex=i
    this.zoom=1
    this.render()
  }
  render() {
    if(this.ready&&!this.gone&&this.deck){
      this.deck.draw()
      if(this.dex?.showLens)this.dex.inset(this.renderer)
      return
    }
    super.render()
    if(this.ready&&!this.gone)this.dex?.inset(this.renderer)
  }
  dispose() {
    this.dex?.dispose()
    super.dispose()
  }
  update(state) {
    if(this.deck)this.deck.frame=state
    const cfg=this.config
    for(const {object,id} of this.entries) {
      if(id===cfg.phantom) {
        const g=cfg.goal
        object.matrix.compose(new T.Vector3(g[0]+(cfg.position?0:.15),g[1],g[2]),
          new T.Quaternion(g[4],g[5],g[6],g[3]),new T.Vector3(1,1,1))
      } else move(object,state,id)
      object.matrixWorldNeedsUpdate=true
    }
    if(this.piano) {
      const {notes}=state.metrics
      const current=cfg.tracks.map((a,i)=>a[notes[i]])
      for(const [k,[obj,color,id]] of this.keys) {
        const dz=state.xpos[id*3+2]
        const pressed=dz<.8172+(obj.geometry.parameters.width>.02?.0089:.0138)-.004
        obj.material.color.set(pressed?'#ffb84e':current.includes(k)?(k<30?'#a4c4ff':'#8ee4ce'):color)
      }
    }
    this.dex?.update(state.metrics)
    this.dex?.capture(this,state)
    if(!this.ready){this.ready=true;this.view(0)}
    else this.render()
  }
}
