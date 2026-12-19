import { add,sub,world,pos,local } from './math.js'

// Each mount is fixed relative to the simulated palm. No object coordinates
// enter the cameras, even after selecting a different interface mid-trial.
export function mountViews(frame,cfg){
  function mount(id,sign){
    const anchor=pos(frame,id)
    const relative=p=>local(frame,id,add(p,anchor))
    if(cfg.guides){
      const aim=sub(cfg.guides[Number(sign===1)],anchor)
      return {id,eye:relative(add(aim,[.055,.012*sign,.166])),at:relative(add(aim,[0,0,-.025])),
        up:relative([1,0,0])}
    }
    return {id,eye:relative([.012,.034*sign,.184]),at:relative([.145,-.045*sign,-.010]),up:relative([0,0,1])}
  }
  if(cfg.leftOnly)return {solo:mount(cfg.palm,1)}
  return {right:mount(cfg.palm,-1),left:cfg.pair&&mount(cfg.pair.palm,1)}
}

export function cameraPose(key,c,studio) {
  const {config,frame}=studio
  if(key==='orbit') {
    const {yaw,pitch,zoom,width,height,target}=studio
    const distance=Math.max(height,width/c.aspect)*zoom*.5/Math.tan(c.fov*Math.PI/360)
    const xy=distance*Math.cos(pitch)
    c.position.set(Math.sin(yaw)*xy,-Math.cos(yaw)*xy,distance*Math.sin(pitch)).add(target)
    c.up.set(0,0,1)
    c.lookAt(target)
  }else if(key==='top'||key==='side') {
    const elev=key==='top'
    const height=config.wrists&&elev?studio.width:studio.height
    const distance=Math.max(studio.width*.55/c.aspect,height*.54)/Math.tan(c.fov*Math.PI/360)
    c.position.copy(studio.target)
    if(elev)c.position.z+=distance
    else c.position.y+=config.leftOnly?distance:-distance
    c.up.set(0,elev?1:0,elev?0:1)
    c.lookAt(studio.target)
  }else{
    const {id,eye,at,up}=config.dock.views[key]
    c.position.set(...world(frame,id,eye))
    c.up.set(...sub(world(frame,id,up),pos(frame,id)))
    c.lookAt(...world(frame,id,at))
  }
  c.updateProjectionMatrix()
}

const el=(p,tag,cls,text='')=>{
  const a=document.createElement(tag)
  a.className=cls
  a.textContent=text
  p.append(a)
  return a
}
export class DockViews{
  constructor(studio,t,pick){
    const T=window.THREE
    this.studio=studio
    this.wall=el(studio.wrap,'div','dockWall')
    this.ray=new T.Raycaster()
    const dual=!!studio.config.dock.views.left
    this.items=[['orbit',t('全景','Overview')],dual?['left',t('左腕','Left wrist')]:['side',t('侧面','Side')],
      ['top',t('俯视','Top')],studio.config.leftOnly?['solo',t('左腕','Left wrist')]:['right',t('右腕','Right wrist')]].map(([key,name])=>{
      const main=key==='orbit'
      const c=new T.PerspectiveCamera(main?31:key==='left'||key==='right'||key==='solo'?54:41,1,.004,8)
      const plate=el(this.wall,'div','dockTile '+key)
      el(plate,'span','dockTag',name)
      const zoom=el(plate,'button','dockZoom','⛶')
      zoom.type='button'
      zoom.setAttribute('aria-label',name+' · '+t('切换放大','Toggle view size'))
      zoom.setAttribute('aria-pressed','false')
      zoom.onclick=()=>{
        this.focus=this.focus===key?null:key
        zoom.setAttribute('aria-pressed',String(!!this.focus))
        studio.render()
      }
      const item={key,c,plate}
      if(!main&&pick){
        item.label=el(plate,'output','dockDepth')
        item.point=el(plate,'span','dockPoint','＋')
        item.point.hidden=true
        plate.title=t('点选可见表面测距，双击清除','Select a visible surface to measure distance. Double-click to clear.')
        plate.onclick=e=>{
          if(e.target.closest('button'))return
          const r=plate.getBoundingClientRect()
          item.pixel=[(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]
          item.point.style.left=item.pixel[0]*100+'%'
          item.point.style.top=item.pixel[1]*100+'%'
          item.point.hidden=false
          const mm=this.measure(item)
          pick({camera:key,uv:item.pixel,range_mm:mm,at_ms:studio.frame.ms})
        }
        plate.ondblclick=e=>{
          if(e.target.closest('button'))return
          item.pixel=null
          item.point.hidden=true
          item.label.textContent=''
        }
      }
      return item
    })
  }
  measure({c,pixel,label}){
    if(!pixel)return
    this.ray.setFromCamera({x:2*pixel[0]-1,y:1-2*pixel[1]},c)
    const hit=this.ray.intersectObjects(this.studio.scene.children,true).find(p=>{
      if(!p.object.isMesh||!p.object.material?.visible||p.object.material.opacity===0)return false
      for(let o=p.object;o;o=o.parent)if(!o.visible)return false
      return true
    })
    const distance=hit?Math.round(hit.distance*1000):null
    label.textContent=hit?distance+' mm':'—'
    return distance
  }
  draw(){
    const s=this.studio,r=s.renderer
    if(!s.frame)return
    const {x:w,y:h}=r.getSize(new window.THREE.Vector2())
    if(w<60||h<60)return
    const bottom=Math.round(h*.375)
    const old=r.shadowMap.autoUpdate, color=r.getClearColor(new window.THREE.Color()),alpha=r.getClearAlpha()
    r.setScissorTest(false)
    r.setClearColor(0x0b1119,1)
    r.clear()
    r.setClearColor(color,alpha)
    r.setScissorTest(true)
    try{
      this.items.forEach((item,i)=>{
        const {key,c,plate}=item
        plate.hidden=!!this.focus&&this.focus!==key
        if(plate.hidden)return
        const left=Math.floor((i-1)*w/3)
        const rect=this.rectangle?this.rectangle(i,w,h):this.focus?[0,0,w,h]:i===0?[0,bottom+3,w,h-bottom-3]:
          [left+(i>1?3:0),0,Math.floor(i*w/3)-left-(i===2?6:3),bottom-3]
        if(!rect){plate.hidden=true;return}
        const [x,y,d,b]=rect
        c.aspect=d/b
        cameraPose(key,c,s)
        r.setViewport(x,y,d,b)
        r.setScissor(x,y,d,b)
        r.render(s.scene,c)
        r.shadowMap.autoUpdate=false
        Object.assign(plate.style,{left:x+'px',top:h-y-b+'px',width:d+'px',height:b+'px'})
        if(!s.frame.busy)this.measure(item)
      })
    }finally{
      r.shadowMap.autoUpdate=old
      r.setScissorTest(false)
      r.setViewport(0,0,w,h)
    }
  }
  dispose(){this.wall.remove()}
}
