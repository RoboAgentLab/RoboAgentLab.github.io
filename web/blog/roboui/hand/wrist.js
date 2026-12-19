import { wristModes } from './wrist-modes.js?v=9'
import { clip } from './math.js'
import { WristOverlay } from './wrist-overlay.js'

const $=id=>document.getElementById(id)
const axes=['X','Y','Z','Rx','Ry','Rz']
const keyPairs=['a','d','s','w','q','e']
const equal=(a,b)=>a.every((x,i)=>Math.abs(x-b[i])<1e-5)
const fmt=v=>Math.round(v*10)/10
function node(parent,tag,id,label) {
  const el=document.createElement(tag)
  if(id)el.id=id
  if(label)el.textContent=label
  parent.append(el)
  return el
}
function btn(parent,id,label,fn) {
  const el=node(parent,'button',id,label)
  el.type='button'
  el.onclick=fn
  return el
}
function box(el,values,selected,fn) {
  el.replaceChildren(...values.map(([id,label])=>new Option(label,id)))
  el.value=selected
  el.onchange=()=>{el.blur();fn(el.value)}
}

// UI adapters share a target but never step the solver until committed.
// Units at this boundary are mm relative to home and degrees, not pixels.
export class Wrist {
  constructor({studio,settings,details,locked,send,change,toast,onHand}) {
    this.t=(a,b)=>settings.zh?a:b
    this.settings=settings
    this.send=send
    this.change=change
    this.locked=locked
    this.toast=toast
    this.bounds=details.bounds
    this.steps=[settings.wristStep??40,settings.rotationStep??5]
    this.rotate=!!settings.rotate
    this.target=[0,0,0,0,0,0]
    this.draft=null
    this.pending=[]
    this.queue=[]
    this.container=$('wristInputs')
    this.alert=node(studio.wrap,'output','wristReport')
    this.alert.hidden=true
    this.stage=new WristOverlay(this,studio,details.mount)
    const select=$('wristUI')
    select.setAttribute('aria-label',this.t('腕部控制方式','Wrist control'))
    const current=Object.hasOwn(wristModes,settings.wrist)?settings.wrist:'jog'
    box(select,Object.entries(wristModes).map(([id,n])=>[id,n[settings.zh?0:1]]),current,value=>{
      this.select(value)
      this.change(value)
    })
    if(details.wrists){
      const paired=details.fixture==='install_dimm_power_on'
      this.hand=paired?'both':'right'
      const picker=this.chooser=document.createElement('select')
      picker.id='wristHand'
      picker.setAttribute('aria-label',this.t('操作手','Active hand'))
      select.after(picker)
      const choices=[['right',this.t('右手','Right')],['left',this.t('左手','Left')]]
      if(paired)choices.unshift(['both',this.t('双手','Both')])
      box(picker,choices,this.hand,id=>{
        if(this.locked()){picker.value=this.hand;return}
        this.cancel()
        this.hand=id
        this.stage.origin.set(...details.wrists[Number(id==='left')])
        onHand()
      })
    }
    this.select(current)
    this.onKey=e=>this.key(e)
    window.addEventListener('keydown',this.onKey)
  }
  select(id) {
    this.mode=this.settings.wrist=id
    this.fineAxis=2
    this.rotate=!!this.settings.rotate
    $('wristUI').title=wristModes[id][2]+' · '+wristModes[id][this.settings.zh?3:4]
    this.stage.drag=null
    this.draft=null
    this.queue=[]
    this.pending=[]
    this.running=false
    this.build()
  }
  dispose() {
    window.removeEventListener('keydown',this.onKey)
    this.chooser?.remove()
    this.alert.remove()
    this.stage.dispose()
    $('wristUI').onchange=null
    this.container.replaceChildren()
    this.pending=[]
    this.running=false
  }
  get preview(){return this.draft||this.queue.at(-1)||this.target}
  get inc(){return this.steps[this.rotate?1:0]}
  get base(){return this.rotate?3:0}
  sync(state,finished=false) {
    if(!state.offset)return
    const active=this.hand==='left'?state.left:state
    this.target=active.offset.concat(active.rotation||[0,0,0])
    this.measured=active.wrist_mm
    const notes=[]
    if(!state.busy&&this.measured?.some((x,i)=>Math.abs(x-this.target[i])>=1))
      notes.push(this.t('实测腕位 ','Wrist measured ')+this.measured.map(fmt).join(' / ')+' mm')
    const fingers=this.t(['拇指','食指','中指','无名指','小指'],['Thumb','Index','Middle','Ring','Little'])
    const hit=state.touch?.nonTip?.flatMap((n,i)=>n>=.05?[fingers[i]+' '+fmt(n)+' N']:[])||[]
    if(this.hand!=='left'&&hit.length)notes.push(this.t('非指尖接触 ','Off-pad ')+hit.join(' · '))
    this.alert.hidden=!notes.length
    this.alert.textContent=notes.join('\n')
    if(finished)this.draft=null
    this.display()
    if(!finished||!this.running)return
    if(this.locked()||!this.pending.length) {
      this.running=false
      this.pending=[]
      this.display()
    } else this.next()
  }
  cancel() {
    if(this.running)this.toast(this.t('当前段结束后停止','Stopping after this segment'))
    this.draft=null
    this.stage.drag=null
    this.running=false
    this.pending=[]
    this.queue=[]
    this.display()
  }
  reject(){this.cancel()}
  warn() {
    this.toast(this.t('请检查目标范围或减小位移。','Check target limits or reduce the motion.'))
  }
  highlight(v) {
    this.draft=v.map(fmt)
    this.display()
  }
  commit(v) {
    if(this.locked())return
    this.draft=null
    if(v.length!==6||!v.every((x,i)=>Number.isFinite(x)&&x>=this.bounds[i][0]&&x<=this.bounds[i][1])) {
      this.warn()
      this.cancel()
      return
    }
    if(equal(v,this.target)) {
      this.display()
      if(this.running)this.next()
      return
    }
    this.send({type:'wrist',mm:v.slice(0,3),deg:v.slice(3),via:this.mode})
  }
  next() {
    if(this.locked()||this.pending.length===0){this.running=false;this.display();return}
    this.commit(this.pending.shift())
  }
  jog(i,sign,preview=false) {
    if(this.locked())return
    const next=(preview?this.preview:this.target).slice()
    next[i]=fmt(next[i]+sign*this.steps[Number(i>=3)])
    if(preview)this.highlight(next)
    else this.commit(next)
  }
  key(e) {
    if(e.ctrlKey||e.metaKey||e.altKey||$('dialog').open)return
    if(e.key==='Escape'){this.cancel();return}
    if(this.locked()||e.repeat||e.isComposing)return
    const input=e.target.closest('textarea,input,select,[contenteditable]')
    if(e.key==='Enter'&&(e.target.id==='wristPose'||(!input&&e.target.tagName!=='BUTTON'&&['path','point'].includes(this.mode)))){
      e.preventDefault()
      $('wristApply')?.click()
      return
    }
    if(this.mode!=='keys'||input)return
    const i=keyPairs.indexOf(e.key.toLowerCase())
    if(i<0)return
    e.preventDefault()
    this.jog(this.base+Math.floor(i/2),i%2?1:-1)
  }
  build() {
    const {mode,t,container:c}=this
    const point=mode==='point'||mode==='path'
    if(point)this.rotate=this.fineAxis>=3
    $('wrist').dataset.mode=mode
    c.replaceChildren()
    this.inputs=[]
    this.stage.reset()
    if(!point&&mode!=='pose') {
      const toggle=btn(c,'wristTurn',(this.rotate?t('旋转','Rotate'):t('平移','Move'))+' ⇄',()=>{
        this.rotate=this.settings.rotate=!this.rotate
        this.draft=null
        this.build()
        this.change(mode)
      })
      toggle.setAttribute('aria-pressed',String(this.rotate))
      toggle.title=t('切换平移 / 旋转','Switch move / rotate')
    }
    if(['jog','keys','path','point'].includes(mode)){
      if(point){
        const axis=node(c,'select','wristAxis')
        axis.setAttribute('aria-label',t('微调轴','Fine adjustment axis'))
        box(axis,[2,0,1,3,4,5].map(i=>[axes[i],axes[i]]),axes[this.fineAxis],v=>{
          this.fineAxis=axes.indexOf(v)
          this.build()
        })
      }
      const step=node(c,'select','increment')
      step.setAttribute('aria-label',t('腕部步长','Wrist step'))
      const choices=this.rotate?[1,2,5,10,15,30]:[1,5,10,20,40]
      box(step,choices.map(n=>[n,n+(this.rotate?'°':' mm')]),this.inc,v=>{
        this.steps[+this.rotate]=Number(v)
        this.settings[this.rotate?'rotationStep':'wristStep']=Number(v)
      })
      const bar=node(c,'div','axes')
      bar.className='row'
      for(let i=point?2:0;i<3;i++)for(const sign of [-1,1]){
        const j=point?this.fineAxis:i+this.base
        const key=keyPairs[2*i+(sign===1?1:0)]
        const label=axes[j]+(sign===1?'+':'−')
        const button=btn(bar,'',point?label.slice(-1):label,()=>this.jog(j,sign,point))
        button.setAttribute('aria-label',label)
        if(mode==='keys')node(button,'kbd','',key.toUpperCase())
      }
      if(point) {
        if(mode==='path'){
          btn(c,'addPoint',t('记点','Add'),()=>{
            if(this.queue.length>=24){this.toast(t('最多 24 个航点','Up to 24 points'));return}
            if(!this.draft||equal(this.draft,this.queue.at(-1)||this.target))return
            if(!this.valid())return this.warn()
            this.queue.push(this.draft)
            this.draft=null
            this.display()
          })
          btn(c,'undoPoint','↶',()=>{if(this.draft)this.draft=null;else this.queue.pop();this.display()}).title=t('撤销','Undo')
        }
        btn(c,'wristApply',t('执行','Execute'),()=>{
          if(mode==='point') {if(this.draft)this.commit(this.draft);return}
          if(!this.queue.length)return
          this.draft=null
          this.pending=this.queue.splice(0)
          this.running=true
          this.next()
        })
        btn(c,'clearPath','×',()=>this.cancel()).title=t('清空','Clear')
      }
    }else if(mode==='pose'){
      const field=node(c,'input','wristPose')
      const label='X Y Z (mm) · Rx Ry Rz (°)'
      node(c,'span','poseLabel',label)
      field.setAttribute('aria-label',label)
      field.autocomplete='off'
      field.spellcheck=false
      field.oninput=()=>{
        const v=field.value.trim().split(/[\s,，]+/).map(Number)
        this.draft=v.length===6&&v.every(Number.isFinite)?v:null
        this.display(true)
      }
      btn(c,'wristHome',t('归零','Zero'),()=>this.highlight([0,0,0,0,0,0]))
      btn(c,'wristApply',t('执行','Apply'),()=>{
        if(!this.draft){this.toast(t('输入 6 个数，先 XYZ 再 Rx Ry Rz','Enter six numbers, XYZ then Rx Ry Rz'));return}
        this.commit(this.draft)
      })
    }else if(mode==='sliders'){
      for(let i=this.base;i<this.base+3;i++) {
        const label=node(c,'label','',axes[i])
        const range=node(label,'input','wrist'+axes[i])
        range.setAttribute('aria-label',axes[i])
        range.type='range'
        ;[range.min,range.max]=this.bounds[i]
        range.step=1
        range.oninput=()=>{
          const v=this.target.slice()
          v[i]=Number(range.value)
          this.highlight(v)
        }
        range.onchange=()=>{if(this.draft)this.commit(this.draft)}
        range.onpointercancel=()=>this.cancel()
        this.inputs.push({range,i})
      }
    }else {
      const drag=mode==='drag'
      node(c,'span','wristHint',drag?
        this.rotate?t('拖动旋转 · 右侧调 Rz','Drag to rotate · Right rail for Rz'):t('画面拖动 XY · 右侧调 Z','Drag XY · Right rail for Z'):
        this.rotate?t('左右拖动圆弧端点','Drag arc ends horizontally'):t('沿彩色箭头拖动端点','Drag the colored handles'))
    }
    this.display()
  }
  valid() { return this.preview.every((n,i)=>n>=this.bounds[i][0]&&n<=this.bounds[i][1]) }
  display(editing=false) {
    const v=this.preview
    const fmt3=(p,u)=>p.map(x=>fmt(x)).join(' / ')+u
    const text=fmt3(v.slice(0,3),' mm')+' · '+fmt3(v.slice(3),'°')
    const out=$('offset')
    const showBoth=this.mode==='pose'||this.mode==='gizmo'||this.mode==='drag'
      ||(['point','path'].includes(this.mode)&&v.slice(3).some(r=>r!==0))
    out.textContent=showBoth?text:this.rotate?fmt3(v.slice(3),'°'):fmt3(v.slice(0,3),' mm')
    out.title=text+(this.measured?'\n'+this.t('实测 ','Measured ')+fmt3(this.measured,' mm'):'')
    out.classList.toggle('preview',!!this.draft)
    out.classList.toggle('outside',!this.valid())
    if(this.mode==='pose'&&!editing)$('wristPose').value=v.map(fmt).join(' ')
    if(this.mode==='path'){
      $('wristApply').textContent=this.t('执行','Run')+' '+(this.running?this.pending:this.queue).length
      $('addPoint').disabled=!this.draft||!this.valid()
      $('undoPoint').disabled=!this.draft&&!this.queue.length
      $('wristApply').disabled=!this.queue.length||!!this.draft
    }
    if(this.mode==='point')$('wristApply').disabled=!this.draft||!this.valid()
    for(const {range,i} of this.inputs)range.value=v[i]
    this.stage.paint()
  }
}
