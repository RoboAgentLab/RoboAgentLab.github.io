import { node } from './readings.js?v=8'
import { pos, mat, world } from '../math.js'

const T=window.THREE
const vector=(...values)=>new T.Vector3(...values)
const quat=([w,x,y,z])=>new T.Quaternion(x,y,z,w)

// Camera mounts read from the published DexJoCo MJBs. Hand cameras are
// relative to the moving attachment body, not to the requested wrist pose.
const handView={
  solo:[-.3536781757,.6125888108,-.6125888108,.3526778217],
  dual:[-.3535532863,.6123724959,-.6123724959,.3535532863]
}
function follow(c,body,d,dual) {
  c.position.set(...world(d,body,[.14,.03,.04]))
  const r=mat(d,body)
  c.quaternion.setFromRotationMatrix(new T.Matrix4().set(
    ...r.slice(0,3),0,...r.slice(3,6),0,...r.slice(6),0,0,0,0,1
  )).multiply(quat(dual?handView.dual:handView.solo))
}
function look(c,x,y,z,d,pan,pitch){
  const a=pan*Math.PI/180,b=pitch*Math.PI/180
  c.position.set(x-Math.cos(a)*d*Math.cos(b),y-Math.sin(a)*d*Math.cos(b),z-d*Math.sin(b))
  c.up.set(0,0,1)
  c.lookAt(x,y,z)
}
function position(c,view,cfg,d) {
  const dual=cfg.hands.length===2
  if(view==='wide'&&dual) {
    c.position.set(-1.3,0,2.2)
    c.quaternion.copy(quat([.6532815,.2705981,-.2705981,-.6532815]).normalize())
  }else if(view==='wide')look(c,-.23,0,1.13,1.18,42,-32)
  else if(view==='side')look(c,-.185,-.084,1.07,.9,90,-38)
  else if(view==='front'){
    c.position.set(1.3,0,1.6)
    c.quaternion.copy(quat([.5963678,.3799282,.3799282,.5963678]).normalize())
  }else if(view==='top')look(c,-.25,0,1.02,1.11,0,-89.9)
  else{
    const i=view.endsWith('L')?0:cfg.hands.length-1
    if(view.startsWith('wrist')){
      const body=cfg.bodies.indexOf('attachment'+(dual?'_'+cfg.hands[i].side:''))
      follow(c,body,d,dual)
    }else{
      const [a,b]=cfg.hands[i].tips
      const p=vector(...pos(d,a)).lerp(vector(...pos(d,b)),.5)
      look(c,p.x,p.y,p.z,.32,view.endsWith('L')?-80:80,-17)
    }
  }
}

export class CameraWall {
  constructor(studio,cfg,ui,t){
    Object.assign(this,{studio,cfg,ui,t})
    this.views=node(studio.wrap,'div','','wallTags')
    this.cameras=Array.from({length:4},()=>new T.PerspectiveCamera(45,1,.011,12))
    this.label()
  }
  label(){
    const {cfg,ui,t}=this
    const dual=cfg.hands.length>1
    const names={wide:t('外部','Overview'),top:t('俯视','Overhead · ↑ +X  → −Y'),front:t('前方','Front'),side:t('侧面','Side'),
      wristL:t('左腕','Left wrist'),wristR:dual?t('右腕','Right wrist'):t('腕部','Wrist'),
      closeL:t('左手指尖','Left fingers'),closeR:dual?t('右手指尖','Right fingers'):t('指尖','Fingers')}
    const pair=dual?['wristL','wristR']:[cfg.native==='click_mouse'?'side':'front','wristR']
    if(ui.close)pair.splice(0,2,...dual?['closeL','closeR']:['wristR','closeR'])
    this.panes=ui.key==='dexrua'?['wide','top',...pair]:['wide',...(dual?pair:['wristR','top'])]
    this.views.replaceChildren()
    this.tags=this.panes.map((name,i)=>node(this.views,'span',
      (ui.key==='dexrua'?'0'+(i+1)+'   ':'')+names[name]))
  }
  draw(){
    const {frame,studio,cfg,ui}=this
    if(!frame)return
    const r=studio.renderer,{x:w,y:h}=r.getSize(new T.Vector2())
    if(w<20||h<20)return
    const y=Math.floor(h/2)
    const matrix=ui.key==='dexrua'
    const x=Math.floor(w*(matrix ? .5 : .68))
    const panes=matrix?[[0,y,x,h-y],[x,y,w-x,h-y],[0,0,x,y],[x,0,w-x,y]]:
      [[0,0,x,h],[x,y,w-x,h-y],[x,0,w-x,y]]
    const old=r.shadowMap.autoUpdate
    r.setScissorTest(false)
    r.clear()
    r.setScissorTest(true)
    try{
      this.panes.forEach((view,i)=>{
        const [l,b,width,height]=panes[i],camera=this.cameras[i]
        position(camera,view,cfg,frame)
        const f=view.startsWith('wrist')?60:45
        camera.aspect=width/height
        // Keep the horizontal work area when the viewport is narrow.
        const scale=Math.max(1,(view==='wide'?1.34:1.15)/camera.aspect)
        camera.fov=360/Math.PI*Math.atan(scale*Math.tan(f*Math.PI/360))
        camera.updateProjectionMatrix()
        r.setScissor(l+2,b+2,width-4,height-4)
        r.setViewport(l+2,b+2,width-4,height-4)
        r.render(studio.scene,camera)
        r.shadowMap.autoUpdate=false
        const tag=this.tags[i]
        tag.style.left=(l+8)+'px'
        tag.style.top=(h-b-height+8)+'px'
      })
    }finally{
      r.shadowMap.autoUpdate=old
      r.setScissorTest(false)
      r.setViewport(0,0,w,h)
    }
  }
  dispose(){this.views.remove()}
}
