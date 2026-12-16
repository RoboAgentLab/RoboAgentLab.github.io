import { clip } from './math.js'

const T=window.THREE
const rgb=['#dc4944','#128e68','#285edf']
const xyz=['X','Y','Z']
const pt=(x,y)=>new T.Vector2(x,y)
const unit=i=>new T.Vector3(+(i===0),+(i===1),+(i===2))
const interactive=['drag','gizmo','point','path']
const value=n=>Math.round(n*10)/10

// Use the active camera's inverse projection. No privileged object poses,
// snapping to manipulands or image-space corrections enter a command.
export class WristOverlay {
  constructor(wrist,studio,origin) {
    this.w=wrist
    this.studio=studio
    this.origin=new T.Vector3(...origin)
    const layer=this.layer=document.createElement('canvas')
    layer.className='wristOverlay'
    layer.setAttribute('aria-hidden','true')
    studio.wrap.append(layer)
    this.canvas=studio.renderer.domElement
    this.abort=new AbortController()
    const bind=(el,type,fn)=>el.addEventListener(type,fn,{capture:true,signal:this.abort.signal})
    bind(this.canvas,'pointerdown',e=>this.down(e))
    bind(this.canvas,'pointermove',e=>this.move(e))
    bind(this.canvas,'pointerup',e=>this.up(e))
    bind(this.canvas,'lostpointercapture',()=>{if(this.drag)this.abortDrag()})
    bind(window,'blur',()=>{this.space=false;this.abortDrag()})
    bind(window,'keydown',e=>{
      if(e.code==='Space'&&interactive.includes(wrist.mode)&&['BODY','CANVAS'].includes(e.target.tagName)) {
        this.space=true
        e.preventDefault()
      }
    })
    bind(window,'keyup',e=>{if(e.code==='Space')this.space=false})
    studio.onRender=()=>this.paint()
  }
  reset(){
    this.layer.hidden=!interactive.includes(this.w.mode)&&this.w.mode!=='pose'&&this.w.mode!=='sliders'
    this.canvas.style.cursor=['drag','point','path'].includes(this.w.mode)?'crosshair':''
  }
  dispose() {
    this.abort.abort()
    this.studio.onRender=null
    this.canvas.style.cursor=''
    this.layer.remove()
  }
  abortDrag(){
    if(!this.drag)return
    this.drag=null
    this.w.draft=null
    this.paint()
  }
  project(p) {
    const q=p.clone().project(this.studio.camera)
    return pt(this.width*(1+q.x)/2,this.height*(1-q.y)/2)
  }
  position(v) {
    return this.origin.clone().add(new T.Vector3(...v.slice(0,3)).multiplyScalar(.001))
  }
  xy(pixel,z){
    const ray=new T.Raycaster()
    ray.setFromCamera(pt(2*pixel.x/this.width-1,1-2*pixel.y/this.height),this.studio.camera)
    if(Math.abs(ray.ray.direction.z)<.07)return null
    const hit=ray.ray.intersectPlane(new T.Plane(unit(2),-z),new T.Vector3())
    return hit?.sub(this.origin).multiplyScalar(1000)
  }
  pt(e){
    const r=this.canvas.getBoundingClientRect()
    return pt(e.clientX-r.left,e.clientY-r.top)
  }
  down(e) {
    const {w}=this
    if(!e.isPrimary||e.button!==0||!interactive.includes(w.mode)||this.space||this.drag||w.locked())return
    const pixel=this.pt(e),start=w.preview.slice()
    const handle=this.handles?.find(o=>o.end.distanceTo(pixel)<17)
    if(w.mode==='gizmo'&&!handle)return
    e.stopImmediatePropagation()
    e.preventDefault()
    this.canvas.setPointerCapture(e.pointerId)
    const z=this.position(start).z
    const xy=this.xy(pixel,z)
    const rail=w.mode==='drag'&&pixel.x>this.width-45
    if(!xy&&!rail&&w.mode!=='gizmo'&&!(w.mode==='drag'&&w.rotate)) {
      w.toast(w.t('请选择俯视或斜视','Choose Top or Oblique'))
      return
    }
    this.drag={start,pixel,id:e.pointerId,handle,rail,z,xy}
    this.move(e)
  }
  move(e) {
    if(!this.drag||e.pointerId!==this.drag.id)return
    e.stopImmediatePropagation()
    const {start,pixel,handle,rail,z,xy}=this.drag
    const v=start.slice()
    const {w}=this
    const now=this.pt(e),diff=now.clone().sub(pixel)
    if(handle){
      const {i,scale,dir}=handle
      v[i+w.base]+=w.rotate?diff.x/3:diff.dot(dir)/scale
    } else if(rail){
      v[2+w.base]-=diff.y*(w.rotate?.4:1/this.pixelsPerMM)
    } else if(w.mode==='drag'&&w.rotate) {
      v[3]-=diff.y/3
      v[4]+=diff.x/3
    } else {
      const hit=this.xy(now,z)
      if(!hit)return
      const relative=w.mode==='drag'
      v[0]=relative?start[0]+hit.x-xy.x:hit.x
      v[1]=relative?start[1]+hit.y-xy.y:hit.y
    }
    w.highlight(v)
  }
  up(e) {
    if(!this.drag||e.pointerId!==this.drag.id)return
    this.move(e)
    this.drag=null
    if(this.w.mode==='gizmo'||this.w.mode==='drag')this.w.commit(this.w.preview)
  }
  paint(){
    if(this.layer.hidden||!this.studio.ready)return
    const {layer,w}=this
    const W=this.width=this.canvas.clientWidth,H=this.height=this.canvas.clientHeight
    if(!W||!H)return
    const r=Math.min(devicePixelRatio,2)
    if(layer.width!==Math.round(W*r)||layer.height!==Math.round(H*r)){
      layer.width=Math.round(W*r);layer.height=Math.round(H*r)
    }
    const ctx=layer.getContext('2d')
    ctx.setTransform(r,0,0,r,0,0)
    ctx.clearRect(0,0,W,H)
    ctx.font='bold 11px system-ui,sans-serif'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    const circle=(p,r,fill,stroke='#fff')=>{
      ctx.beginPath();ctx.arc(p.x,p.y,r,0,2*Math.PI)
      ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=2;ctx.stroke()
    }
    const label=(p,text)=>{ctx.fillStyle='white';ctx.fillText(text,p.x,p.y+.5)}
    const line=(points,col,width=2)=>{
      ctx.beginPath()
      for(const p of points)ctx.lineTo(p.x,p.y)
      ctx.lineWidth=width;ctx.strokeStyle=col;ctx.stroke()
    }
    const center=this.position(w.preview),p=this.project(center),from=this.project(this.position(w.target))
    this.pixelsPerMM=Math.max(.1,...xyz.map((_,i)=>p.distanceTo(this.project(center.clone().addScaledVector(unit(i),.001)))))
    const show=w.draft||['path','point','drag','gizmo'].includes(w.mode)
    if(!show)return
    const queued=w.running?w.pending:w.queue
    const path=queued.map(v=>this.project(this.position(v)))
    const ink=w.valid()?'#1e58be':'#cc342d'
    if(w.draft||path.length) {
      ctx.setLineDash([5,3])
      line([from,...path,...w.draft?[p]:[]],ink,2)
      ctx.setLineDash([])
      path.forEach((q,i)=>{circle(q,10,'#0d7065');label(q,String(i+1))})
    }
    circle(from,5,'#10233e')
    if(w.draft) {
      circle(p,7,ink)
      const text=w.preview.slice(w.base,w.base+3).map(value).join('  ') + (w.rotate?'°':' mm')
      const a=ctx.measureText(text).width/2+9
      const tag=pt(clip(p.x,a+3,W-a-3),clip(p.y+29,18,H-14))
      ctx.fillStyle=ink;ctx.beginPath();ctx.roundRect(tag.x-a,tag.y-10,2*a,21,6);ctx.fill()
      label(tag,text)
    }
    this.handles=[]
    if(w.mode==='drag'){
      const q=pt(W-24,H/2)
      ctx.fillStyle='#173356d9';ctx.beginPath();ctx.roundRect(q.x-15,q.y-63,30,126,14);ctx.fill()
      label(q,w.rotate?'Rz':'Z')
      label(pt(q.x,q.y-46),'+')
      label(pt(q.x,q.y+46),'−')
      line([pt(q.x,q.y-34),pt(q.x,q.y-13)],'#9bb3d1')
      line([pt(q.x,q.y+34),pt(q.x,q.y+13)],'#9bb3d1')
    }
    if(w.mode!=='gizmo')return
    // Fan out an axis seen end-on (typically Z in Top) so all three
    // handles are selectable. A vertical drag then operates that axis.
    const hub=pt(clip(p.x,76,W-76),clip(p.y,78,H-78))
    if(hub.distanceTo(p)>1)line([hub,p],'#51647b')
    const dirs=[]
    xyz.forEach((name,i)=>{
      const q=this.project(center.clone().addScaledVector(unit(i),.02))
      let dir=q.sub(p),scale=dir.length()/20
      const fan=()=>{dir=pt(Math.cos(i*2.094-.52),Math.sin(i*2.094-.52));scale=this.pixelsPerMM}
      if(scale<.18*this.pixelsPerMM||w.rotate)fan()
      else dir.normalize()
      if(dirs.some(d=>d.dot(dir)>.82)) {
        for(let j=0;j<6&&dirs.some(d=>d.dot(dir)>.82);j++)dir.rotateAround(pt(0,0),Math.PI/3)
      }
      dirs.push(dir)
      const end=hub.clone().addScaledVector(dir,58)
      this.handles.push({end,i,dir,scale})
      if(w.rotate){
        const base=Math.atan2(dir.y,dir.x)
        ctx.beginPath();ctx.arc(hub.x,hub.y,58,base-1.45,base);ctx.strokeStyle=rgb[i];ctx.lineWidth=3;ctx.stroke()
      } else {
        line([hub,end],'#fff',5)
        line([hub,end],rgb[i],3)
      }
      circle(end,13,rgb[i]);label(end,(w.rotate?'R':'')+name)
    })
    circle(hub,4,'#0e233c')
  }
}
