const T=window.THREE
const aim={
  click_mouse:[[-.176,-.1,.99],.58,.81,1.21,1.02],
  water_plant:[[-.192,-.017,1.106],.51,.95,1.3,.88],
  fold_glasses:[[-.29,0,1.05],.45,1.08,1.37,1.13],
  pick_bucket:[[-.26,-.062,1.05],.58,1.02,1.65,.91],
  pinch_tongs:[[-.307,-.237,1.0],.401,.57,1.56,1.29],
  hammer_nail:[[-.23,-.236,1.038],.59,1.12,1.44,.91],
  bimanual_assembly:[[-.261,-.053,.975],.56,.97,1.53,1.26],
  bimanual_hanoi:[[-.23,0,1.05],.39,.77,1.52,1],
  bimanual_unlock_ipad:[[-.286,.045,1.09],.405,.53,-1.57,.53],
  bimanual_microwave_cook:[[-.14,-.032,1.118],.704,1.32,-1.87,.61],
  bimanual_photograph:[[-.28,.165,1.058],.43,.62,1.66,.76]
}
export function dexViews(c) {
  const duo=c.hands.length===2, close=aim[c.native], reverse=close[3]<0||c.native==='click_mouse'
  const center=c.ref.lens?[-.18,.01,1.232]:[-.28,c.native==='hammer_nail'?-.2:0,1.232]
  const yaw=c.native==='bimanual_microwave_cook'?-2.09:c.native==='click_mouse'?-2.32:reverse?-1.25:1.33
  return [
    [center,1.18,duo?1.58:1.38,c.ref.lens?-1.05:yaw,reverse?.91:.8],
    [[-.25,center[1],1.14],1.57,1.3,0,1.564],
    [center,1.08,1.5,reverse?-.32:.32,.38],
    [[-.35,0,1.08],1.81,2.14,.98,.5],
    close
  ]
}
const table={table_ceramic:'#b8cadd',wood_mat:'#bd8247',dark_wood_mat:'#8b5a32',
  metal_mat:'#59657a',steel_head_mat:'#4e5f72',steel_mat:'#7c8699',pink_plastic_tex:'#de5895',
  Oven:'#616b74','aiStandardSurface1.001':'#da7a43',auto:'#e9aa36'}
export function dexColor(g,body,original) {
  if(g.texture)return '#fff'
  if(g.name==='bucket_bottom')return '#53748b'
  if(g.name==='table_visual')return '#b7c8d7'
  if(g.material in table)return table[g.material]
  if(g.name==='photograph_logo_disk')return '#42a8a0'
  if(g.name==='mousepad')return '#7656ac'
  if(g.name==='camera_live_screen')return '#273745'
  if(/^bucket_/.test(g.material))return '#4c89ac'
  if(/^glass_/.test(g.material))return g.material.includes('_1_1')?'#5187a3':'#182537'
  if(/^display_original/.test(g.material)&&g.name!=='display_geom')return '#37485e'
  if(/^hanoi_post/.test(g.name))return '#796044'
  if(/^hanoi_base/.test(g.name))return '#c89961'
  if(/^white/.test(g.material)&&body.includes('tip'))return '#ede7dc'
  return original
}

export class DexScene {
  constructor(cfg,label) {
    Object.assign(this,{cfg,label})
    this.buttons=[]
    this.textures={}
  }
  async load() {
    const loader=new T.TextureLoader()
    await Promise.all([...new Set(this.cfg.geoms.map(g=>g.texture).filter(Boolean))].map(async file=>{
      const texture=await loader.loadAsync(new URL(`../media/benchmarks/${file}`,import.meta.url).href)
      texture.colorSpace=T.SRGBColorSpace
      texture.wrapS=texture.wrapT=T.RepeatWrapping
      texture.flipY=false
      this.textures[file]=texture
    }))
  }
  badge(item,text,color,size,z) {
    const temp=this.label(text,color,size)
    const sprite=new T.Sprite(new T.SpriteMaterial({map:temp.material.map,depthWrite:false}))
    temp.geometry.dispose()
    temp.material.dispose()
    sprite.scale.set(size,size,1)
    sprite.position.set(0,0,z)
    item.add(sprite)
    return sprite
  }
  part(item,g) {
    if(g.name==='camera_live_screen')this.lcd=item
    if(g.name==='cone_visual')this.cone=item
    if(g.texture&&g.type===7)item.material.map=this.textures[g.texture]
    if(g.name==='photograph_logo_disk'){
      const face=new T.Mesh(new T.CircleGeometry(g.size[0],60),new T.MeshBasicMaterial({
        map:this.textures[g.texture],side:T.DoubleSide}))
      face.position.z=g.size[1]+.00008
      item.add(face)
    }
    if(g.material==='display_new-0_material-0')this.display=item
    if(g.name==='ipad_screen')this.screen=item
    if(/^btn\d_cyl$/.test(g.name)) {
      const digit=Number(g.name[3])
      const face=this.label(String(digit),'#31508a',g.size[0]*1.77)
      face.position.z=g.size[1]+.00045
      face.rotation.z=Math.PI/2
      item.add(face)
      this.buttons.push({item,digit,face})
    }
    if(/^hanoi_post/.test(g.name)) {
      const letter=g.name[11].toUpperCase()
      this.badge(item,letter,'#344659',.042,g.size[1]+.027)
    }
  }
  setupLens(add) {
    if(!this.lcd)return
    const {region,lens}=this.cfg.ref, [r,h]=region.size
    // The target region belongs to the movable goal, not the world origin.
    const shell=new T.CylinderGeometry(r,r,2*h,48,1,true).rotateX(Math.PI/2)
    const tint=new T.MeshBasicMaterial({color:0x189578,opacity:.08,transparent:true,side:T.DoubleSide,depthWrite:false})
    const zone=this.zone=new T.Mesh(shell,tint)
    zone.position.set(...region.pos)
    zone.quaternion.set(...region.quat.slice(1),region.quat[0])
    for(const z of [-h,h]){
      const ring=new T.Mesh(new T.TorusGeometry(r,.00175,6,64),new T.MeshBasicMaterial({color:0x1e9875}))
      ring.position.z=z
      zone.add(ring)
    }
    add(region.body,zone)
    const cam=this.lens=new T.PerspectiveCamera(lens.fovy,1.5,.018,8)
    cam.position.set(...lens.pos)
    cam.quaternion.set(...lens.quat.slice(1),lens.quat[0])
    add(lens.body,cam)
    this.target=new T.WebGLRenderTarget(384,256)
    const panel=new T.Mesh(new T.PlaneGeometry(.121,.0805),new T.MeshBasicMaterial({map:this.target.texture}))
    panel.position.z=-.0011
    panel.rotation.y=Math.PI
    this.lcd.add(panel)
    // Optical axis projected forward from the view site.
    const line=new T.BufferGeometry().setFromPoints([new T.Vector3(0,0,-.06),new T.Vector3(0,0,-.28)])
    const guide=this.guide=new T.Line(line,new T.LineDashedMaterial({color:0xd67719,dashSize:.012,gapSize:.006}))
    guide.computeLineDistances()
    cam.add(guide)
    this.overlay=new T.Scene()
    this.flat=new T.OrthographicCamera(-1,1,1,-1,0,2)
    this.flat.position.z=1
    this.preview=new T.Mesh(new T.PlaneGeometry(2,2),new T.MeshBasicMaterial({map:this.target.texture,depthTest:false}))
    this.overlay.add(this.preview)
    this.overlay.background=new T.Color(0x18263b)
  }
  capture({renderer,scene},state) {
    if(!this.lens)return
    if(!state.steps)this.captured=false
    this.zone.material.opacity=state.metrics.inside?.16:.08
    this.guide.material.color.set(state.metrics.angle<=10?0x11955c:0xd67719)
    if(this.captured)return
    const housing=this.lcd.parent
    const background=scene.background
    const previous=renderer.getRenderTarget()
    // Omit the camera itself and the control guides from the photograph.
    housing.visible=this.zone.visible=false
    scene.background=new T.Color(0xd5e7f6)
    try {
      renderer.setRenderTarget(this.target)
      renderer.render(scene,this.lens)
    } finally {
      renderer.setRenderTarget(previous)
      housing.visible=this.zone.visible=true
      scene.background=background
    }
    this.captured=state.metrics.shutter
  }
  inset(renderer) {
    if(!this.showLens||!this.lens)return
    const {x:w,y:h}=renderer.getSize(new T.Vector2())
    const width=Math.floor(Math.min(w*.32,h*.54,219)), height=Math.floor(width/1.5)
    const x=w-width-9
    renderer.setScissorTest(true)
    try {
      renderer.setScissor(x-2,7,width+4,height+4)
      renderer.setViewport(x,9,width,height)
      renderer.render(this.overlay,this.flat)
    } finally {
      renderer.setScissorTest(false)
      renderer.setViewport(0,0,w,h)
    }
  }
  dispose(){
    this.target?.dispose()
    this.preview?.geometry.dispose()
    this.preview?.material.dispose()
  }
  update(metrics) {
    if(this.cone)this.cone.visible=!!metrics.cone
    if(this.display)this.display.material.color.set(metrics.blue?'#2468ec':'#142035')
    if(this.screen) {
      const unlocked=metrics.animation>=30
      this.screen.material.color.set(unlocked?'#178565':'#182334')
      for(const {item,digit} of this.buttons) {
        item.visible=!unlocked
        item.material.color.set(metrics.pressed?.includes(digit)?'#efaa34':
          metrics.entered?.includes(digit)?'#51dba9':'#e3f0ff')
      }
    }
  }
}
