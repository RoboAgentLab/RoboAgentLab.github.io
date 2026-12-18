import {mesh,move} from '../../scene.js?v=14'
const T=window.THREE
const colours={down:0xffa641,target:0x529aff,overlap:0x45e3b6}

function buildScene(cfg,shapes){
  const scene=new T.Scene()
  const roots=new Map(),keys=[]
  scene.background=new T.Color(0x1e2937)
  scene.add(new T.HemisphereLight(0xfafcff,0xc3d6ed,1.04))
  const key=new T.DirectionalLight(0xfff7e9,1.42)
  key.position.set(.31,-.45,.95)
  key.castShadow=true
  Object.assign(key.shadow.camera,{left:-.86,right:.86,bottom:-.6,top:.6,near:.02,far:2.8})
  key.shadow.mapSize.set(2048,1024)
  key.shadow.normalBias=.0008
  key.shadow.bias=-.00012
  key.shadow.camera.updateProjectionMatrix()
  scene.add(key)
  const rim=new T.DirectionalLight(0xcedfff,1.3)
  rim.position.set(-.4,.4,.36)
  scene.add(rim)
  const box=(w,d,h,x,y,z,color)=>{
    const b=new T.Mesh(new T.BoxGeometry(w,d,h),new T.MeshStandardMaterial({color,roughness:.8}))
    b.position.set(x,y,z)
    b.receiveShadow=true
    scene.add(b)
    return b
  }
  // Non-interactive stand and octave markers, behind the actual keyboard.
  box(4,4,.04,0,0,-.184,0x2a3442)
  box(.262,1.254,.052,-.05,0,-.030,0x151a22)
  box(.008,1.224,.004,-.076,0,.029,0x8b3a4e)
  for(let i=0;i<8;i++)box(.008,.001,.003,-.083,cfg.keyY[3+12*i],.041,0xa0adbe)
  for(const sign of [-1,1])box(.256,.014,.05,-.048,sign*.618,.012,0x202731)
  for(const g of cfg.geoms){
    if(!roots.has(g.id)){
      const root=new T.Group()
      root.matrixAutoUpdate=false
      roots.set(g.id,root)
      scene.add(root)
    }
    let part
    if(g.mesh){
      const shade=g.material.split('/').pop(),left=g.material.startsWith('lh_')
      const coloured=cfg.hands.some(h=>h.wrist===g.id)
      const color=coloured?(left?0x4494d4:0xee9954):({black:0x596879,metallic:0xabbac8,gray:0xdde3e6}[shade]??0x738090)
      part=mesh(shapes[g.mesh],1e-5,{color,roughness:.52,metalness:shade==='metallic'?.46:.18})
    }else{
      const base=g.material==='piano/white'?0xf8f5ea:0x20252e
      part=new T.Mesh(new T.BoxGeometry(...g.size.map(x=>2*x)),new T.MeshStandardMaterial({color:base,roughness:.56}))
      part.castShadow=part.receiveShadow=true
      part.matrixAutoUpdate=false
      if(g.id>=3&&g.id<91)keys[g.id-3]={material:part.material,base}
    }
    part.position.fromArray(g.pos)
    const [w,x,y,z]=g.quat
    part.quaternion.set(x,y,z,w)
    part.updateMatrix()
    roots.get(g.id).add(part)
  }
  return {scene,roots,keys}
}

export function studio(wrap,buttons,cfg,shapes){
  const {scene,roots,keys}=buildScene(cfg,shapes)
  const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
  renderer.setPixelRatio(Math.min(1.6,window.devicePixelRatio))
  renderer.shadowMap.enabled=true
  renderer.shadowMap.autoUpdate=false
  renderer.shadowMap.type=T.PCFSoftShadowMap
  renderer.domElement.setAttribute('aria-hidden','true')
  wrap.prepend(renderer.domElement)
  let current='room',state
  const camera=new T.OrthographicCamera(-1,1,1,-1,.01,5)
  const draw=()=>{
    if(!state||!wrap.clientWidth||!wrap.clientHeight)return
    const bounds=wrap.getBoundingClientRect()
    renderer.setSize(wrap.clientWidth,wrap.clientHeight,false)
    renderer.setScissorTest(true)
    renderer.shadowMap.needsUpdate=true
    buttons.forEach((slot,i)=>{
      const box=slot.getBoundingClientRect()
      const x=box.left-bounds.left,y=bounds.bottom-box.bottom,w=box.width,h=box.height
      if(w<1||h<1)return
      renderer.setViewport(x,y,w,h)
      renderer.setScissor(x,y,w,h)
      const type=i?slot.dataset.view:current
      const hand=cfg.hands.find(u=>u.side===type)
      const mid=hand?state.xpos[hand.palm*3+1]:0
      const close=!!hand,room=type==='room'
      const width=close?.326:1.332
      const height=close?.314:room?.407:.34
      const a=Math.max(width,h/w>0?height*w/h:0)*.5,b=a*h/w
      Object.assign(camera,{left:-a,right:a,bottom:-b,top:b})
      if(room){
        camera.position.set(.66,-.116,.67)
        camera.up.set(0,0,1)
      }else{
        camera.position.set(.032,mid,.82)
        camera.up.set(-1,0,0)
      }
      camera.lookAt(.032,mid,room?.04:0)
      camera.updateProjectionMatrix()
      renderer.render(scene,camera)
    })
    renderer.setScissorTest(false)
  }
  const observer=new ResizeObserver(draw)
  observer.observe(wrap)
  for(const b of buttons.slice(1))b.onclick=()=>{
    current=b.dataset.view
    buttons[0].textContent=b.textContent
    for(const c of buttons.slice(1))c.setAttribute('aria-pressed',String(c===b))
    draw()
  }
  return {
    frame(s,next){
      state=s
      for(const [id,group] of roots){
        move(group,s,id)
        group.matrixWorldNeedsUpdate=true
      }
      keys.forEach(({base,material},i)=>{
        const down=s.pressed.includes(i),target=next.includes(i)
        const tone=down?(target?colours.overlap:colours.down):target?colours.target:null
        material.color.setHex(tone||base)
        material.emissive.setHex(tone||0)
        material.emissiveIntensity=.23
      })
      draw()
    },
    dispose(){
      observer.disconnect()
      scene.traverse(o=>{o.geometry?.dispose();o.material?.dispose()})
      renderer.dispose()
    }
  }
}
