import {DockViews} from './dock-views.js?v=30'
import {axes,digits,jogAmount,jog,directRect} from './direct-motion.js?v=30'

const $=id=>document.getElementById(id)
const num=n=>Number(n.toFixed(2))
const show=v=>v.map(num).join('  ')
function el(base,type,cls='',text=''){
  const n=document.createElement(type)
  n.className=cls
  n.textContent=text
  base.append(n)
  return n
}
function button(base,id,label,onClick){
  const b=el(base,'button','',label)
  b.type='button'
  b.dataset.direct=id
  b.onclick=onClick
  return b
}
function pressed(b,on){b.setAttribute('aria-pressed',String(on))}
function label(base,title){
  const box=el(base,'div','rdBox')
  el(box,'strong','',title)
  return el(box,'div','rdLine')
}

export class DirectControl {
  constructor(context){
    Object.assign(this,context)
    const {studio,details,settings,t}=this
    this.pair=!!details.dock.views.left
    this.hand=this.pair&&settings.team&&settings.task!=='pan_to_stove'?
      (settings.task==='pack_groceries'?'right':'left'):'both'
    this.touch=settings.mode==='touch'
    document.body.classList.add('graspdock','rbDirect')
    $('wrist').dataset.mode='direct'
    $('wristInputs').replaceChildren()
    this.wall=studio.wall=new DockViews(studio,t,null)
    this.wall.rectangle=(i,w,h)=>directRect(i,w,h,this.wall.focus,this.tactile)
    const nav=this.bar=el($('view'),'div','rdHeader')
    $('view').prepend(nav)
    const bar=el(nav,'div','rdMain')
    el(bar,'strong','',t('视口','Viewport'))
    this.status=el(bar,'output')
    bar.append($('progress'))
    const pane=el(nav,'div','rdSide')
    el(pane,'strong','','RevoBench')
    this.cameras=button(pane,'cameras',t('相机','Cameras'),()=>this.view(false))
    if(this.touch)this.setupTouch(pane)
    this.view(false)
    this.panel=el($('wristInputs'),'div','rdPanel')
    const cluster=el(this.panel,'div','rdControls')
    const hands=label(cluster,t('手','HAND'))
    this.sides=[]
    for(const [k,name] of [['left','L'],['right','R'],['both','L+R']]){
      if(k==='both'&&!this.pair)continue
      const available=this.pair||(details.leftOnly?k==='left':k==='right')
      const b=button(hands,k,name,()=>{
        if(!this.pair||this.locked())return
        this.cancel()
        this.hand=k
        this.sync(this.read(),true)
      })
      b.disabled=!available
      b.title=k==='both'?t('同步','Both'):k==='left'?t('左手','Left hand'):t('右手','Right hand')
      this.sides.push({b,k,available})
    }
    this.keys=[]
    for(const [title,keys] of [
      [t('位置 (mm)','POSITION (mm)'),axes.slice(0,3)],
      [t('旋转 (°)','ROTATION (deg)'),axes.slice(3)],
      [t('手指  − 张开   + 弯曲','FINGERS   − Open   + Close'),digits]
    ]){
      const row=label(cluster,title)
      if(keys===digits)row.parentElement.classList.add('rdFingers')
      for(const key of keys)this.bind(row,key)
    }
    const section=el(this.panel,'div','rdActions')
    const row=label(section,t('整手握合 (%)','GRIP (%)'))
    this.grip=el(row,'input')
    Object.assign(this.grip,{type:'number',min:0,max:100,step:'any',value:'0',required:true})
    this.grip.setAttribute('aria-label',t('整手握合百分比','Grip percentage'))
    const apply=()=>{if(this.grip.reportValidity())this.action({type:'grip',percent:this.grip.valueAsNumber})}
    this.grip.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();apply()}}
    button(row,'grip',t('握合','Apply'),apply)
    button(row,'wait',t('保持 0.5 秒','Hold 0.5 s'),()=>this.action({type:'wait'}))
    this.info=el($('wristInputs'),'div','rdInfo')
    this.note=el(this.info,'output')
    this.note.setAttribute('aria-live','polite')
    this.combine=button(this.info,'combine',t('组合移动','Combine axes'),()=>{
      if(this.locked()||this.drag)return
      this.cancel()
      this.grouped=!this.grouped
      pressed(this.combine,this.grouped)
    })
    pressed(this.combine,false)
    this.move=button(this.info,'move',t('执行','Move'),()=>this.apply())
    this.discard=button(this.info,'discard',t('取消','Cancel'),()=>this.cancel())
    this.move.hidden=this.discard.hidden=true
    this.position=el(this.info,'output')
    this.blocked=[this.grip,...section.querySelectorAll('button'),...this.keys.slice(6)]
    const size=()=>$('main').style.setProperty('--rd-toolbar',$('toolbar').offsetHeight+'px')
    this.observer=new ResizeObserver(size)
    this.observer.observe($('toolbar'))
    size()
    this.abort=new AbortController()
    const cancel=()=>this.cancel()
    window.addEventListener('blur',cancel,{signal:this.abort.signal})
    window.addEventListener('keydown',e=>{
      if(e.key==='Escape')cancel()
      if(e.key==='Enter'&&this.pending&&!this.drag&&this.keys.includes(e.target)){
        e.preventDefault()
        if(!e.repeat)this.apply()
      }
    },{signal:this.abort.signal})
    document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel()},{signal:this.abort.signal})
  }
  setupTouch(pane){
    const {t,details}=this
    this.load=button(pane,'tactile',t('触觉','Tactile'),()=>this.view(true))
    this.touchPanel=el($('stage'),'aside','rdTouch')
    this.outputs=[]
    for(const side of this.pair?['left','right']:[details.leftOnly?'left':'right']){
      const block=el(this.touchPanel,'div','rdLoad')
      el(block,'strong','',(side==='left'?t('左手','Left hand'):t('右手','Right hand'))+' · '+t('物体接触力','Object contact')+' (N)')
      const values=digits.map((name,i)=>{
        const item=el(block,'div','rdReading')
        el(item,'span','',t(['拇指','食指','中指','无名指','小指'][i],name))
        const bar=el(el(item,'div','rdScale'),'i')
        const out=el(item,'output')
        return {bar,out}
      })
      this.outputs.push({key:this.pair&&side==='left'?'leftLoad':'digitLoad',values})
    }
  }
  view(tactile){
    this.tactile=tactile
    this.wall.focus=null
    this.wall.items.forEach(({plate})=>pressed(plate.querySelector('.dockZoom'),false))
    pressed(this.cameras,!tactile)
    if(this.touch){
      pressed(this.load,tactile)
      this.touchPanel.hidden=!tactile
    }
    this.wall.wall.classList.toggle('tactile',tactile)
    this.studio.render()
  }
  stage(next){
    this.pending=next
    this.move.hidden=this.discard.hidden=!next
    this.info.classList.toggle('rdPending',!!next)
    for(const b of this.blocked)b.disabled=!!next
    for(const {b,available} of this.sides)b.disabled=!available||!!next
    this.note.textContent=''
    this.sync(this.read(),true)
  }
  apply(){
    if(!this.pending||this.locked()||this.drag)return
    const next=this.pending
    this.stage(null)
    this.action(next)
  }
  action(a){
    if(this.locked()||this.pending)return
    this.cancel()
    this.send({...a,via:'direct',...(this.hand!=='both'&&a.type!=='wait'?{hand:this.hand}:{})})
  }
  bind(row,key){
    const b=button(row,key,'',null)
    this.keys.push(b)
    const {t}=this,i=axes.indexOf(key)
    const unit=i>=0&&i<3?' mm':'°'
    const name=i>=0?key:t(['拇指','食指','中指','无名指','小指'][digits.indexOf(key)],key)
    for(const sign of ['−',name,'+'])el(b,'span','',sign)
    b.title=name+' · '+t('点左半减少，点右半增加，或水平拖动','Click either half or drag horizontally')+' · ±'+(i>=3?1:2)+unit
    b.setAttribute('aria-label',b.title)
    const caption=row.parentElement.firstElementChild
    const value=dx=>jogAmount(key,dx,this.drag.side)
    const update=dx=>{
      const n=value(dx)
      caption.textContent=name+'  '+(n>0?'+':'')+n+unit
      b.dataset.sign=n<0?'minus':'plus'
    }
    const commit=n=>{
      this.cancel(true)
      if(this.locked()||b.disabled)return
      try{
        const act=jog(this.read(),this.details,this.hand,key,n,this.pending)
        if(this.grouped&&i>=0)return this.stage(act)
        this.note.textContent=name+'  '+(n>0?'+':'')+n+unit
        this.action(act)
      }catch(e){
        this.toast(e.message==='reach'?t('手腕超出范围','Outside wrist range'):t('已到关节限位','Joint limit'))
      }
    }
    b.onpointerdown=e=>{
      if(this.locked()||this.drag||b.disabled||!e.isPrimary||e.button!==0)return
      const box=b.getBoundingClientRect()
      b.setPointerCapture(e.pointerId)
      this.drag={b,id:e.pointerId,x:e.clientX,side:e.clientX<box.x+box.width*.5?-1:1,caption,old:caption.textContent}
      update(0)
    }
    const owns=e=>this.drag?.b===b&&e.pointerId===this.drag.id
    b.onpointermove=e=>{if(owns(e))update(e.clientX-this.drag.x)}
    b.onpointerup=e=>{if(owns(e))commit(value(e.clientX-this.drag.x))}
    b.onpointercancel=b.onlostpointercapture=e=>{if(owns(e))this.cancel(true)}
    b.onkeydown=e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        e.preventDefault()
        if(!e.repeat&&!this.drag)commit(jogAmount(key,0,e.key==='ArrowLeft'?-1:1))
      }
    }
    b.onclick=e=>{if(e.detail===0&&!this.drag)commit(jogAmount(key,0,e.shiftKey?-1:1))}
  }
  sync(s,final){
    if(this.touch&&s.touch)for(const {key,values} of this.outputs){
      const readings=s.touch[key]
      for(const [i,{out,bar}] of values.entries()){
        const v=readings[i]
        out.textContent=v.toFixed(2)
        bar.style.width=Math.min(100,v*10)+'%'
      }
    }
    if(!final)return
    for(const {b,k,available} of this.sides)pressed(b,this.pair?k===this.hand:available)
    const v=this.hand==='left'?s.left:s
    const side=this.pair?(this.hand==='both'?'L+R':this.hand==='left'?'L':'R'):this.details.leftOnly?'L':'R'
    this.status.textContent=side+' · '+this.t('位置','XYZ')+'  '+show(v.offset)+' mm'
    this.position.textContent=side+' · XYZ  '+show(v.offset)+' mm    R  '+show(v.rotation)+'°'+(this.hand==='both'&&this.pair?'    L · XYZ  '+show(s.left.offset)+' mm':'')
    if(this.pending){
      const {mm,deg}=this.pending
      this.position.textContent=side+' → XYZ  '+show(mm)+' mm    R  '+show(deg)+'°'
    }
  }
  reject(){this.cancel();this.note.textContent=''}
  cancel(dragOnly=false){
    if(this.pending&&!dragOnly)this.stage(null)
    const d=this.drag
    if(!d)return
    this.drag=null
    d.caption.textContent=d.old
    delete d.b.dataset.sign
    if(d.b.hasPointerCapture(d.id))d.b.releasePointerCapture(d.id)
  }
  dispose(){
    this.cancel()
    this.abort.abort()
    this.observer.disconnect()
    $('main').style.removeProperty('--rd-toolbar')
    this.wall.dispose()
    this.studio.wall=null
    this.touchPanel?.remove()
    $('stage').append($('progress'))
    this.bar.remove()
    this.panel.remove()
    this.info.remove()
    $('wristUI').onchange=null
    document.body.classList.remove('graspdock','rbDirect')
  }
}
