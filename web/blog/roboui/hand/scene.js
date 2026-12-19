import { asset, clip, pos } from './math.js'
import {stationNames} from './revo-stations.js?v=34'
import { addFixture } from './revo-display.js?v=34'

const T=window.THREE
export const colours=['#ce752d','#325dd7','#1e927d','#8b58be','#cb5487']
const v=(x,y,z)=>new T.Vector3(x,y,z)
export function mesh({p,t,uv},scale,options) {
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.BufferAttribute(Float32Array.from(p,x=>x*scale),3))
  if(uv) geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(t)
  geo.computeVertexNormals()
  const item=new T.Mesh(geo,new T.MeshStandardMaterial(options))
  item.matrixAutoUpdate=false
  item.castShadow=item.receiveShadow=true
  return item
}

export function move({matrix:e},state,id) {
  const r=state.xmat, o=id*9, p=pos(state,id)
  e.set(r[o],r[o+1],r[o+2],p[0],r[o+3],r[o+4],r[o+5],p[1],
        r[o+6],r[o+7],r[o+8],p[2],0,0,0,1)
}

export class Studio {
  constructor(wrap,settings,config) {
    this.wrap=wrap
    this.config=config
    this.pose=settings.task==='pose'
    this.dual=settings.task==='probes'
    this.desk=!this.dual&&!this.pose
    this.sharpa=settings.robot==='sharpa'
    this.permit=settings.mode==='touch'
    this.renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true})
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,2))
    this.renderer.shadowMap.enabled=this.desk
    this.renderer.shadowMap.type=T.PCFSoftShadowMap
    this.scene=new T.Scene()
    this.camera=new T.PerspectiveCamera(31,1,.004,8)
    this.entries=[]
    this.root=new T.Group()
    this.scene.add(this.root)
    this.target=v(0,0,0)
    this.camera.up.set(...(this.desk?[0,0,1]:[1,0,0]))
    this.scene.add(new T.HemisphereLight(0xf4f8ff,0xdbe5ff,1.26))
    this.lamp=this.light(0xfff8eb,2.4,this.desk?[.45,-.5,1]:[.8,.62,-.56])
    this.light(0xc9e6ff,1.65,this.desk?[-.56,.15,.55]:[.6,-.5,.65])
    this.light(0xd9e5ff,.68,this.desk?[.2,.5,.08]:[-.1,.35,.7])
    this.ready=false
  }
  light(color,intensity,delta) {
    const light=new T.DirectionalLight(color,intensity)
    const target=this.desk?[.47,-.12,.81]:[.45,-.2,.97]
    light.target.position.set(...target)
    light.position.copy(light.target.position).add(v(...delta))
    this.scene.add(light,light.target)
    return light
  }
  async load() {
    const [shapes,objects]=await Promise.all([
      asset((this.sharpa?'sharpa':'revo')+'-meshes.json.gz'),this.desk&&!this.config.fixture?asset('objects.json.gz'):null
    ])
    if(this.gone) return
    const {tips,bodies}=this.config
    for(const s of shapes) {
      if(!s.hand&&!this.desk) continue
      const name=bodies[s.id], dark=/rubber|touch|elastomer/.test(name)
      const tip=tips.indexOf(bodies.indexOf(name.replace('_DIP_rubber_','_DIP_')))
      let color='rgb('+s.color.join(',')+')'
      if(s.hand && this.pose) color=dark?'#293852':'#51617c'
      if(s.hand && dark) color=this.pose?'#374666':'#353f50'
      if(tip>=0 && (dark||this.pose)) color=this.dual?'#47556b':colours[tip]
      if(this.dual) {
        const joint=/MPR|CMP|CMR|base/.test(name)
        color=joint?'#1b2027':dark?'#d2d7dc':s.color[0]>170?'#333d47':'#a6b2bc'
      }
      if(name.includes('palm_led'))color='#8ddefd'
      const options={color,metalness:dark?.03:this.dual?.32:.23,roughness:dark?.74:this.dual?.32:.46}
      if(!this.sharpa&&this.config.leftOnly&&name.startsWith('left_')){
        const p=s.p.map((x,i)=>i%3?x:-x)
        const t=s.t.map((index,i)=>s.t[i-i%3+2-i%3])
        this.attach(mesh({...s,p,t},1e-5,options),s.id)
        continue
      }
      this.attach(mesh(s,1e-5,options),s.id)
      if(!this.sharpa&&this.config.freeKind==='pair'&&name.startsWith('right_')){
        const id=bodies.indexOf(name.replace('right_','left_'))
        if(id<0)throw Error('Missing reflected mesh link')
        const p=s.p.map((x,i)=>i%3?x:-x)
        const t=s.t.map((index,i)=>s.t[i-i%3+2-i%3])
        this.attach(mesh({...s,p,t},1e-5,options),id)
      }
    }
    if(this.dual) {
      this.other=this.root.clone(true)
      this.other.scale.z=-1
      this.scene.add(this.other)
      this.probes=Array.from({length:10},()=>{
        const sphere=new T.Mesh(new T.SphereGeometry(.004,18,14),
          new T.MeshStandardMaterial({color:0x3dc8fc,emissive:0x195f9e,metalness:.1,roughness:.3}))
        this.scene.add(sphere)
        return sphere
      })
    } else if(this.pose) {
      const line=new T.BufferGeometry().setFromPoints([v(0,0,0),v(0,0,0)])
      this.line=new T.Line(line,new T.LineDashedMaterial({color:0x4f637e,dashSize:.004,gapSize:.002,
        transparent:true,opacity:.85}))
      this.line.frustumCulled=false
      this.scene.add(this.line)
    } else {
      if(this.config.fixture)addFixture(this)
      const names=this.config.fixture?[]:this.config.pin?['peg','hole_block']:['blue','white']
      const loader=new T.TextureLoader()
      await Promise.all(names.map(async(name,i)=>{
        const map=await loader.loadAsync(new URL('media/'+name+'.webp',import.meta.url).href)
        if(this.gone) { map.dispose(); return }
        map.colorSpace=T.SRGBColorSpace
        map.anisotropy=4
        this.attach(mesh(objects[name],1,{map,roughness:.61,side:T.DoubleSide}),bodies.length-2+i)
      }))
      if(this.gone)return
      this.lamp.castShadow=true
      this.lamp.shadow.mapSize.set(1024,1024)
      Object.assign(this.lamp.shadow.camera,{near:.03,far:2.5,left:-.43,right:.43,top:.43,bottom:-.43})
      this.lamp.shadow.normalBias=.0005
      this.lamp.shadow.bias=-.00014
      const table=new T.Mesh(new T.BoxGeometry(.62,.86,.048),new T.MeshStandardMaterial({color:0xd4dce0,roughness:.84}))
      table.position.set(.57,-.04,.711)
      table.receiveShadow=true
      this.scene.add(table)
      const grid=new T.GridHelper(.6,12,0x7ea3b5,0x7ea3b5)
      grid.rotation.x=Math.PI/2
      grid.position.set(.57,-.04,.7351)
      Object.assign(grid.material,{transparent:true,opacity:.22,depthWrite:false})
      this.scene.add(grid)
    }
    this.mount()
  }
  attach(object,id) {
    this.entries.push({object,id})
    this.root.add(object)
  }
  mount() {
    const canvas=this.renderer.domElement
    this.wrap.prepend(canvas)
    canvas.setAttribute('aria-hidden','true')
    let drag
    canvas.onpointerdown=e=>{
      if(e.button!==0) return
      canvas.setPointerCapture(e.pointerId)
      drag=[e.clientX,e.clientY]
    }
    canvas.onpointermove=e=>{
      if(!drag) return
      this.yaw-=(e.clientX-drag[0])*.009
      this.pitch=clip(this.pitch+(e.clientY-drag[1])*.009,-1.555,1.555)
      drag=[e.clientX,e.clientY]
      this.render()
    }
    canvas.onlostpointercapture=()=>{drag=null}
    canvas.onwheel=e=>{
      e.preventDefault()
      this.zoom=clip(this.zoom*Math.exp(e.deltaY*.001),.37,2.8)
      this.render()
    }
    this.resize=new ResizeObserver(()=>this.size())
    this.resize.observe(this.wrap)
    this.size()
  }
  size() {
    const {clientWidth:w,clientHeight:h}=this.wrap
    if (w<1||h<1) return
    this.camera.aspect=w/h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w,h,false)
    this.render()
  }
  view(i) {
    this.viewIndex=i
    this.zoom=1
    const presets=this.desk
      ? [[.58,.58,.36,.5],[0,1.55,.365,.39],[-.05,.17,.33,.39],[1.19,.36,1.14,1.13]]
      : this.dual ? [[0,.05,.38,.6],[-.46,.34,.47,.66]]
      : [[-.56,.19,.3,.31],[0,0,.295,.32],[1.5,.05,.3,.23]]
    if(this.config.fixture){
      presets[0]=[1.10,.82,.318,.405]
      presets[1]=[0,1.56,.30,.39]
      presets[2]=[-.12,.14,.338,.40]
      if(Object.hasOwn(stationNames,this.config.fixture)){
        const tall=this.config.fixture==='coffee_handle_turn'||this.config.fixture==='plug_charger'||this.config.fixture==='insert_peg'
        presets[0]=[.9,.57,tall?.425:.35,tall?.55:.46]
        presets[1]=[0,1.56,.44,.5]
        presets[2]=[1.48,.19,.42,.535]
        if(this.config.wrists){
          const dj=this.config.fixture==='dj_turntable'
          const dimm=this.config.fixture==='install_dimm_power_on'
          presets[0]=dimm?[-1.57,1.02,.515,.68]:dj?[-1.57,1.17,.445,.70]:[-1.57,1.23,.34,.55]
          presets[1]=[0,1.56,.68,.58]
          presets[2]=[1.57,.26,.39,.65]
        }else if(this.config.freeKind==='pair'){
          presets[0]=[1.29,.81,.48,.80]
          presets[1]=[0,1.56,.77,.64]
          presets[2]=[1.57,.14,.46,.82]
        }else if(this.config.freeKind==='multi'){
          presets[0]=[.84,.88,.58,.75]
          presets[1]=[0,1.56,.65,.71]
          presets[2]=[1.56,.28,.58,.68]
        }else if(['pour_can','kettle_pour'].includes(this.config.fixture)){
          presets[0]=[.81,.74,.49,.66]
          presets[1]=[0,1.56,.52,.59]
          presets[2]=[1.56,.23,.46,.59]
        }else if(this.config.fixture==='hammer'||this.config.fixture==='cup_hang'){
          presets[0]=this.config.fixture==='cup_hang'?[.92,.65,.54,.692]:[1.05,.60,.47,.59]
          presets[1]=[0,1.56,.49,.59]
          presets[2]=[1.53,.15,.49,.58]
        }else if(this.config.fixture==='pan_to_stove'){
          presets[0]=[1.1,.75,.47,.586]
          presets[1]=[0,1.56,.47,.56]
          presets[2]=[1.51,.14,.42,.57]
        }else if(this.config.fixture==='power_drill'){
          presets[0]=[.72,.56,.47,.59]
          presets[1]=[0,1.56,.47,.56]
          presets[2]=[1.51,.14,.49,.57]
        }else if(this.config.fixture==='insert_pipette'){
          presets[0]=[1.18,.39,.434,.47]
          presets[2]=[1.56,.14,.43,.49]
        }
      }
    }
    ;[this.yaw,this.pitch,this.height,this.width]=presets[i]||presets[0]
    if(this.config.leftOnly)this.yaw=Math.PI-this.yaw
    this.render()
  }
  update(state) {
    this.frame=state
    if(!this.ready) {
      this.ready=true
      const p=pos(state,this.config.palm)
      if(!this.desk) this.target.set(p[0]+.109,p[1]+.006,p[2])
      if(this.dual) {
        this.root.position.z=.135
        this.other.position.z=2*p[2]-.135
      }
      this.view(0)
    }
    this.entries.forEach(({object,id},i)=>{
      move(object,state,id)
      object.matrixWorldNeedsUpdate=true
      if(this.dual) {
        const mirrored=this.other.children[i]
        mirrored.matrix.copy(object.matrix)
        mirrored.matrixWorldNeedsUpdate=true
      }
    })
    if(this.dual) {
      state.hands.forEach(({xyz,loads},side)=>{
        xyz.forEach(([x,y,z],i)=>{
          const ball=this.probes[side*5+i]
          ball.position.set(x,y,z)
          ball.material.emissive.setHex(loads[i]>.0001?0x0091bb:0x15466c)
        })
      })
    }
    if(this.pose) {
      const a=this.line.geometry.attributes.position
      for(let i=0;i<2;i++) a.setXYZ(i,...state.tip[i])
      a.needsUpdate=true
      this.line.computeLineDistances()
    }
    this.render()
  }
  render() {
    if(!this.ready||this.gone)return
    if(this.desk&&!this.customCamera) {
      if (this.viewIndex===3) this.target.set(this.sharpa?.28:.49,-.06,this.sharpa?.87:.76)
      else if(Object.hasOwn(stationNames,this.config.fixture)){
        const horizontal=['insert_peg','plug_charger'].includes(this.config.fixture)
        if(this.config.wrists)this.target.set(this.config.fixture==='install_dimm_power_on'?.505:.494,this.config.fixture==='dj_turntable'?.04:0,this.config.fixture==='install_dimm_power_on'?.875:.797)
        else if(this.config.freeKind==='pair')this.target.set(.523,0,.843)
        else if(this.config.freeKind==='multi')this.target.set(.551,-.061,.831)
        else if(['pour_can','kettle_pour'].includes(this.config.fixture))this.target.set(.529,-.077,.834)
        else if(this.config.fixture==='hammer')this.target.set(.547,-.093,.827)
        else if(this.config.fixture==='cup_hang')this.target.set(.539,-.046,.86)
        else if(this.config.fixture==='pan_to_stove')this.target.set(.552,-.071,.815)
        else if(this.config.fixture==='power_drill')this.target.set(.538,-.092,.871)
        else if(this.config.fixture==='insert_pipette')this.target.set(.478,-.096,.888)
        else this.target.set(.464,horizontal?-.063:-.113,this.config.fixture==='coffee_handle_turn'?.898:.86)
      }
      else if(this.config.fixture)this.target.set(.454,-.18,this.config.fixture==='rotate_knob'?.82:.866)
      else this.target.set(this.config.pin?.45:.464,-.109,.807)
      if(this.config.leftOnly)this.target.y*=-1
    }
    if(this.wall)return this.wall.draw()
    const {camera,pitch:p,yaw:a}=this
    const dist=Math.max(this.height,this.width/camera.aspect)*this.zoom*.5/Math.tan(camera.fov*Math.PI/360)
    const c=Math.cos(p)
    const dir=this.desk?v(Math.sin(a)*c,-Math.cos(a)*c,Math.sin(p)):v(Math.sin(p),Math.cos(a)*c,Math.sin(a)*c)
    camera.position.copy(this.target).addScaledVector(dir,dist)
    camera.lookAt(this.target)
    this.renderer.render(this.scene,camera)
    this.onRender?.()
  }
  dispose() {
    this.gone=true
    this.resize?.disconnect()
    this.renderer.domElement.remove()
    this.scene.traverse(o=>{
      o.geometry?.dispose()
      o.material?.map?.dispose()
      o.material?.dispose()
      o.shadow?.dispose()
    })
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}
