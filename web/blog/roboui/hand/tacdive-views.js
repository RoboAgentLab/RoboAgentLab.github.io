import {cameraPose} from './dock-views.js?v=34'
import {scale,sub} from './math.js'

export function node(parent,tag,cls='',text=''){
  const a=document.createElement(tag)
  a.className=cls
  a.textContent=text
  parent.append(a)
  return a
}
export function button(parent,id,label,onClick,cls=''){
  const b=node(parent,'button',cls,label)
  b.type='button'
  b.dataset.tac=id
  b.onclick=()=>{if(!b.disabled)onClick(b)}
  return b
}
const num=x=>Number(x.toFixed(1))
const xyz=a=>a.map(num).join('  ')

// Both cameras share the live WebGL surface. Use the scissor of the clicked
// view, including after a swap or resize, for the pixel -> depth conversion.
export class Cameras{
  constructor(controller){
    this.ctrl=controller
    const {studio,details,t,touch,pair}=controller
    const T=window.THREE
    this.ray=new T.Raycaster()
    const wrap=this.wrap=node(studio.wrap,'div','tcShots'+(touch?' hasTouch':''))
    this.frames=[0,1].map(i=>{
      const tile=node(wrap,'div','tcPicture '+(i?'small':'large'))
      const slot=node(tile,'div','tcFrame')
      const label=node(slot,'span','tcTag')
      const cursor=node(slot,'span','tcCursor','＋')
      cursor.hidden=true
      const cam=new T.PerspectiveCamera(31,1,.004,8)
      if(i){
        const swap=button(slot,'swap','⇄',()=>{this.swap=!this.swap;this.clear();studio.render()},'tcSwap')
        swap.setAttribute('aria-label',t('交换相机','Swap cameras'))
      }else{
        this.count=node(slot,'span','tcTag tcCount')
        const row=node(tile,'div','tcAim')
        const view=button(row,'overhead',t('俯视','Top'),()=>{
          this.top=!this.top
          view.textContent=this.top?t('外部','Orbit'):t('俯视','Top')
          this.clear()
          studio.render()
        })
        this.info=node(row,'output','tcPoint')
        this.go=button(row,'hover',t('移到点上方','Hover above'),()=>controller.reviewHover(this.pick))
        this.clear()
      }
      return {slot,cam,label,cursor}
    })
    const hist=node(wrap,'div','tcHist')
    const head=node(hist,'div','tcLine')
    node(head,'b','',t('操作历史','Action history'))
    this.steps=node(head,'small')
    this.list=node(hist,'ol')
    this.addLog(t('控制台已就绪','Console ready'),'',controller.settings.robot==='revo'?'Revo':'Sharpa')
    if(touch){
      const contact=node(wrap,'div','tcContact')
      const row=node(contact,'div','tcLine')
      node(row,'b','',t('各指接触力','Finger loads'))
      node(row,'small','',t('物体法向力 · N','Object normal force · N'))
      const cells=node(contact,'div','tcSignals')
      this.charts=[]
      const names=controller.settings.zh?['拇指','食指','中指','无名指','小指']:['Thumb','Index','Middle','Ring','Little']
      for(const side of pair?['left','right']:[details.leftOnly?'left':'right']){
        const label=side==='left'?t('左','L'):t('右','R')
        const line=node(cells,'div','tcTrace')
        if(pair)node(line,'b','',label)
        this.charts.push(names.map((name,i)=>{
          const cell=node(line,'div','tcCell')
          const top=node(cell,'div','tcLine')
          node(top,'span','',name)
          const value=node(top,'output')
          const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
          svg.setAttribute('viewBox','0 0 128 40')
          svg.setAttribute('aria-hidden','true')
          svg.setAttribute('preserveAspectRatio','none')
          const graph=document.createElementNS(svg.namespaceURI,'polyline')
          svg.append(graph)
          cell.append(svg)
          return {cell,value,graph,trace:[]}
        }))
      }
    }
    this.input=studio.renderer.domElement
    this.down=e=>{this.p0=e.button===0?[e.clientX,e.clientY]:null}
    this.up=e=>{
      if(!this.p0||Math.hypot(e.clientX-this.p0[0],e.clientY-this.p0[1])>3||controller.locked())return
      this.p0=null
      for(const item of this.frames) {
        const {x,y,width:w,height:h}=item.slot.getBoundingClientRect()
        const u=(e.clientX-x)/w,v=(e.clientY-y)/h
        if(u<0||u>1||v<0||v>1)continue
        this.clear()
        this.ray.setFromCamera({x:2*u-1,y:1-2*v},item.cam)
        const hit=this.ray.intersectObjects(studio.scene.children,true).find(p=>{
          if(!p.object.isMesh||!p.object.material?.visible||p.object.material.opacity===0)return false
          for(let o=p.object;o;o=o.parent)if(!o.visible)return false
          return true
        })
        if(!hit){this.info.textContent=t('未选中表面','No surface here');return}
        const point=sub(scale(hit.point.toArray(),1000),details.dock.tool.origin)
        this.pick={camera:item.key,uv:[u,v],range_mm:num(hit.distance*1000),point_mm:point,at_ms:studio.frame.ms}
        controller.settings.depthPicks.push(this.pick)
        this.info.textContent='XYZ  '+xyz(point)+' mm'
        this.go.disabled=false
        this.drawMarker()
      }
    }
    this.input.addEventListener('pointerdown',this.down)
    this.input.addEventListener('pointerup',this.up)
    this.resize=new ResizeObserver(()=>{if(studio.wall===this)studio.render()})
    for(const f of this.frames)this.resize.observe(f.slot)
  }
  clear(){
    this.pick=null
    for(const f of this.frames||[])f.cursor.hidden=true
    this.go.disabled=true
    this.info.textContent=this.ctrl.t('点击画面选取表面','Select a visible point')
  }
  drawMarker(){
    const {pick,ctrl:{details}}=this
    if(!pick)return
    const w=pick.point_mm.map((a,i)=>(a+details.dock.tool.origin[i])/1000)
    for(const {cam,key,cursor} of this.frames){
      const p=new window.THREE.Vector3(...w).project(cam)
      cursor.hidden=key!==pick.camera||Math.max(...p.toArray().map(Math.abs))>1
      cursor.style.left=(1+p.x)*50+'%'
      cursor.style.top=(1-p.y)*50+'%'
    }
  }
  addLog(label,value,duration){
    const line=document.createElement('li')
    node(line,'span','',label)
    node(line,'small','',value)
    node(line,'time','',duration)
    this.list.prepend(line)
    if(this.list.children.length>150)this.list.lastChild.remove()
    this.list.scrollTop=0
  }
  sync(s){
    this.count.textContent=(this.ctrl.t('步数 ','Step ')+s.steps)
    this.steps.textContent=(s.ms/1000).toFixed(2)+' s'
    if(!this.charts||!s.touch)return
    let max=1
    this.charts.forEach((row,i)=>{
      const loads=this.ctrl.pair&&i===0?s.touch.leftLoad:s.touch.digitLoad
      row.forEach(({value,trace,cell},j)=>{
        value.textContent=loads[j].toFixed(2)
        cell.classList.toggle('tcHit',loads[j]>=.05)
        if(this.last!==s.ms){
          trace.push(loads[j])
          if(trace.length>65)trace.shift()
        }
        max=Math.max(max,...trace)
      })
    })
    for(const {graph,trace} of this.charts.flat()){
      graph.setAttribute('points',trace.map((v,i)=>[128-(trace.length-1-i)*2,38-35*v/max].join(',')).join(' '))
    }
    this.last=s.ms
  }
  draw(){
    // Coalesce intermediate paints when WebGL is slower than the worker.
    // All load samples still reach the traces. Always render the final state.
    if(this.ctrl.studio.frame?.busy){
      if(!this.timer)this.timer=requestAnimationFrame(()=>{this.timer=0;this.paint()})
      return
    }
    cancelAnimationFrame(this.timer)
    this.timer=0
    this.paint()
  }
  paint(){
    const {ctrl,frames}=this,{studio:s,details,t}=ctrl,r=s.renderer
    if(!s.frame)return
    const wrist=ctrl.hand==='left'?'left':details.leftOnly?'solo':'right'
    const [k1,k2]=this.swap?[wrist,this.top?'top':'orbit']:[this.top?'top':'orbit',wrist]
    const names={orbit:t('外部相机','External camera'),top:t('俯视相机','Top camera'),solo:t('左腕','Left wrist'),left:t('左腕','Left wrist'),right:t('右腕','Right wrist')}
    const origin=s.wrap.getBoundingClientRect()
    const {x:w,y:h}=r.getSize(new window.THREE.Vector2())
    if(w<50||h<50)return
    const old=r.shadowMap.autoUpdate,color=r.getClearColor(new window.THREE.Color()),alpha=r.getClearAlpha()
    r.setScissorTest(false)
    r.setClearColor(0x0b1017,1)
    r.clear()
    r.setScissorTest(true)
    r.setClearColor(0xe0e6ec,1)
    try{
      frames.forEach((item,i)=>{
        const {slot,cam,label}=item
        const k=item.key=i?k2:k1
        if(label.textContent!==names[k])label.textContent=names[k]
        const b=slot.getBoundingClientRect()
        const x=Math.floor(b.x-origin.x),y=h-Math.ceil(b.bottom-origin.top)
        const width=Math.ceil(b.width),height=Math.ceil(b.height)
        if(!width||!height)return
        cam.aspect=width/height
        cam.fov=k==='orbit'?31:k==='top'?41:54
        cameraPose(k,cam,s)
        r.setViewport(x,y,width,height)
        r.setScissor(x,y,width,height)
        r.render(s.scene,cam)
        r.shadowMap.autoUpdate=false
      })
      this.drawMarker()
    }finally{
      r.setClearColor(color,alpha)
      r.shadowMap.autoUpdate=old
      r.setScissorTest(false)
      r.setViewport(0,0,w,h)
    }
  }
  dispose(){
    cancelAnimationFrame(this.timer)
    this.resize.disconnect()
    this.input.removeEventListener('pointerdown',this.down)
    this.input.removeEventListener('pointerup',this.up)
    this.wrap.remove()
  }
}
