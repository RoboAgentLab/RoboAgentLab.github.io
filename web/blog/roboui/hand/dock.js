import { clip } from './math.js'
import { wristModes } from './wrist-modes.js?v=9'
import { stepMM,stepDeg,stepGrip,moveWrist,mixCommand,readMix,contact,pinch } from './dock-motion.js?v=28'
import { DockViews } from './dock-views.js?v=34'

const $=key=>document.getElementById(key)
const add=(base,tag,cls='',text='')=>{
  const e=document.createElement(tag)
  e.className=cls
  e.textContent=text
  base.append(e)
  return e
}
const key=(base,cmd,text,fn)=>{
  const b=add(base,'button','',text)
  b.type='button'
  b.dataset.dock=cmd
  b.onclick=()=>{b.blur();fn()}
  return b
}
const active=(b,value)=>b.setAttribute('aria-pressed',String(value))
const each=(container,fn)=>Array.from(container.children).forEach(fn)

export function wristId(settings){
  return settings.wrist+(settings.team?'-pair':settings.leftOnly?'-left':'')
}
export function dockOption(settings,switchUI,t){
  const el=$('wristUI')
  const current=settings.wrist
  const custom=id=>/^(?:dock|tacdive|direct|workbench)(?:-left|-pair)?$/.test(id)
  const original=custom(current)?null:el.onchange
  if(!original){
    el.replaceChildren(...Object.entries(wristModes).map(([id,v])=>new Option(v[settings.zh?0:1],id)))
    el.title=current==='workbench'?'Hand Console':current==='direct'?'RevoBench Direct Control':current==='tacdive'?'TacDive':'GraspDock'
  }
  el.add(new Option('GraspDock','dock'))
  if(settings.canTeam)el.add(new Option(t('GraspDock · 双手','GraspDock · Two hands'),'dock-pair'))
  if(settings.canLeft)el.add(new Option(t('GraspDock · 左手','GraspDock · Left hand'),'dock-left'))
  el.add(new Option('TacDive','tacdive'))
  if(settings.canTeam)el.add(new Option(t('TacDive · 双手','TacDive · Two hands'),'tacdive-pair'))
  if(settings.canLeft)el.add(new Option(t('TacDive · 左手','TacDive · Left hand'),'tacdive-left'))
  el.add(new Option('RevoBench Direct Control','direct'))
  if(settings.canTeam)el.add(new Option(t('RevoBench Direct · 双手','RevoBench Direct · Two hands'),'direct-pair'))
  if(settings.canLeft)el.add(new Option(t('RevoBench Direct · 左手','RevoBench Direct · Left hand'),'direct-left'))
  el.add(new Option('Hand Console','workbench'))
  if(settings.canTeam)el.add(new Option(t('Hand Console · 双手','Hand Console · Two hands'),'workbench-pair'))
  if(settings.canLeft)el.add(new Option(t('Hand Console · 左手','Hand Console · Left hand'),'workbench-left'))
  el.value=wristId(settings)
  el.setAttribute('aria-label',t('控制界面','Control interface'))
  $('wrist').querySelector('label strong').textContent=t('界面','Interface')
  el.onchange=()=>{
    el.blur()
    if(custom(el.value)||custom(current))switchUI(el.value)
    else original.call(el)
  }
}

const groups=['base','tips','opposition','thumb']
const letters='uiojkl'
export class Dock{
  constructor(context){
    Object.assign(this,context)
    const {settings,t,studio,details}=this
    if(!details.dock)throw Error('Hand control calibration missing')
    document.body.classList.add('graspdock')
    this.pair=!!details.dock.views.left
    this.touch=settings.mode==='touch'
    this.armed=false
    this.steps=[10,5]
    this.gripStep=5
    this.rotate=false
    this.run=false
    this.wall=studio.wall=new DockViews(studio,t,p=>{if(!this.locked())settings.depthPicks.push(p)})
    $('wrist').dataset.mode='dock'
    $('wristInputs').replaceChildren()
    this.panel=add($('wristInputs'),'div','dockPanel')
    const row=add(this.panel,'div','dockBar')
    this.hand=settings.team&&settings.task!=='pan_to_stove'?(settings.task==='pack_groceries'?'right':'left'):'both'
    if(this.pair){
      const select=add(row,'div','dockSegment dockSelect')
      select.setAttribute('role','group')
      select.setAttribute('aria-label',t('控制哪只手','Controlled hand'))
      for(const [side,label] of [['left',t('左手','Left')],['both',t('双手','Both')],['right',t('右手','Right')]]){
        const button=key(select,'hand-'+side,label,()=>{
          if(this.locked())return
          this.cancel()
          this.hand=side
          each(select,b=>active(b,b===button))
          this.sync(this.read(),true)
        })
        active(button,side===this.hand)
      }
    }else add(row,'strong','',settings.leftOnly?t('左手','Left hand'):t('右手','Right hand'))
    this.enable=key(row,'enable','',()=>this.unlock(!this.armed))
    this.enable.setAttribute('role','switch')
    this.body=add(this.panel,'fieldset','dockBody')
    const nav=add(this.body,'div','dockBar')
    const modes=add(nav,'div','dockSegment')
    this.space=key(modes,'translate',t('平移','Move'),()=>this.select(false))
    this.spin=key(modes,'rotate',t('旋转','Rotate'),()=>this.select(true))
    this.stride=add(nav,'div','dockSegment')
    this.xyz=add(this.body,'div','dockAxes')
    for(let i=0;i<3;i++)add(this.xyz,'output')
    this.pad=add(this.body,'div','dockPad')
    for(let i=0;i<6;i++){
      const b=key(this.pad,'pad-'+i,'',()=>this.jog(i))
      add(b,'kbd','',letters[i].toUpperCase())
      add(b,'span')
    }
    const head=add(this.body,'div','dockBar dockBreak')
    add(head,'strong','',t('手指协同','Finger control'))
    const size=add(head,'div','dockSegment')
    stepGrip.forEach(n=>key(size,'grip-step-'+n,n+'%',()=>{
      this.gripStep=n
      each(size,(b,j)=>active(b,n===stepGrip[j]))
    }))
    each(size,(b,j)=>active(b,this.gripStep===stepGrip[j]))
    this.sliders=t(['整手','四指弯曲','指尖内扣','拇指对掌','拇指弯曲'],
      ['Grip','Knuckles','Fingertips','Opposition','Thumb curl']).map((label,i)=>
      this.slider(this.body,i?groups[i-1]:'grip',label,0,100,p=>this.adjust(i-1,p)))
    const actions=add(this.body,'div','dockButtons')
    if(this.touch)this.close=key(actions,'contact',t('闭合至接触','Close to contact'),()=>this.closeStep(true))
    key(actions,'hold',t('保持 0.5 s','Hold 0.5 s'),()=>this.act({type:'wait',via:'dock'}))
    key(actions,'open',t('张开','Open'),()=>this.adjust(-1,0))
    if(this.touch){
      const fields=add(this.body,'div','dockBreak')
      const title=add(fields,'div','dockBar')
      add(title,'strong','',t('物体接触力 · N','Object contacts · N'))
      this.status=add(title,'output')
      const table=add(fields,'div','dockLoads')
      for(const name of t(['','拇指','食指','中指','无名指','小指'],['','Thumb','Index','Middle','Ring','Little']))add(table,'span','',name)
      this.loads=(this.pair?['L','R']:[settings.leftOnly?'L':'R']).map(id=>{
        add(table,'b','',id)
        return Array.from({length:5},()=>add(table,'output'))
      })
    }
    const extra=add(this.body,'details','dockExtra')
    const joints=t(['食指','中指','无名指','小指','拇指'],['Index','Middle','Ring','Little','Thumb'])
    add(extra,'summary','',t('独立关节','Individual joints')+' · '+details.ranges.length)
    let index=0
    this.fine=[]
    ;[4,4,4,settings.robot==='sharpa'?5:4,5].forEach((count,k)=>{
      for(let j=0;j<count;j++){
        const i=index++
        const [lo,hi]=details.ranges[i]
        const s=this.slider(extra,'joint-'+i,joints[k]+' '+j,lo,hi,v=>{
          const deg=this.current().target.slice()
          deg[i]=v
          this.act({type:'angles',deg,via:'dock',joint:i})
        },true)
        this.fine.push(s)
      }
    })
    this.foot=add($('view'),'div','dockFoot')
    this.foot.append($('progress'))
    this.cancelClose=key(this.foot,'stop',t('停止闭合','Stop closing'),()=>this.cancel())
    this.cancelClose.hidden=true
    this.keydown=e=>{
      if(!this.armed||this.locked()||e.repeat||e.ctrlKey||e.metaKey||e.altKey||$('dialog').open||
         e.target.closest('select,textarea,input,[contenteditable=true]'))return
      const j=letters.indexOf(e.key.toLowerCase())
      if(j<0||e.key.length!==1)return
      e.preventDefault()
      this.select(e.shiftKey)
      this.jog(j)
    }
    this.visibility=()=>{if(document.hidden)this.unlock(false)}
    this.blur=()=>this.cancel()
    window.addEventListener('blur',this.blur)
    document.addEventListener('visibilitychange',this.visibility)
    window.addEventListener('keydown',this.keydown)
    this.select(false)
    this.unlock(false)
  }
  slider(base,cmd,label,min,max,submit,joint=false){
    const row=add(base,'div','dockMix'+(cmd==='grip'?' master':''))
    const title=add(row,'label','',label)
    const shift=sign=>submit(clip(+slider.value+sign*(joint?1:this.gripStep),min,max))
    const minus=key(row,cmd+'-','−',()=>shift(-1))
    const slider=add(row,'input')
    slider.id='dock-'+cmd
    title.htmlFor=slider.id
    slider.type='range'
    slider.min=min
    slider.max=max
    slider.step=joint?'.01':'1'
    const plus=key(row,cmd+'+','+',()=>shift(1))
    minus.setAttribute('aria-label',label+' −')
    plus.setAttribute('aria-label',label+' +')
    const value=add(row,'output')
    const set=(n,manual=false)=>{
      slider.value=n
      value.textContent=manual?'—':(joint?Math.round(n)+'°':Math.round(n)+'%')
    }
    slider.oninput=()=>set(+slider.value)
    slider.onchange=()=>{submit(+slider.value);slider.blur()}
    return set
  }
  unlock(allow){
    if(!allow)this.cancel()
    this.armed=allow
    this.body.disabled=!allow
    this.enable.textContent=allow?this.t('已启用','Enabled'):this.t('开启控制','Enable control')
    this.enable.setAttribute('aria-checked',String(allow))
  }
  select(rotate){
    this.rotate=rotate
    active(this.spin,rotate)
    active(this.space,!rotate)
    const {t}=this
    const names=rotate?t(['滚转 −','俯仰 −','滚转 +','偏航 +','俯仰 +','偏航 −'],
      ['Roll −','Pitch −','Roll +','Yaw +','Pitch +','Yaw −']):
      t(['上升 +Z','前进 +X','下降 −Z','左移 +Y','后退 −X','右移 −Y'],
        ['Up +Z','Fwd +X','Down −Z','Left +Y','Back −X','Right −Y'])
    each(this.pad,(b,i)=>b.lastChild.textContent=names[i])
    const a=rotate?stepDeg:stepMM
    this.stride.replaceChildren()
    const index=Number(rotate)
    a.forEach(n=>key(this.stride,'step-'+n,n+(rotate?'°':' mm'),()=>{
      this.steps[index]=n
      each(this.stride,(b,i)=>active(b,n===a[i]))
    }))
    each(this.stride,(b,i)=>active(b,a[i]===this.steps[index]))
    if(this.read())this.position(this.read())
  }
  current(){
    const s=this.read()
    return this.hand==='left'?s.left:s
  }
  pinched(touch){
    if(this.hand==='both')return contact(touch)
    return pinch(this.hand==='left'?touch?.leftLoad:touch?.digitLoad)
  }
  dispatch(action){
    if(this.hand!=='both'&&action.type!=='wait')action.hand=this.hand
    if(this.pair&&this.hand==='both'&&action.type==='angles'){
      // A linked joint or synergy edit must preserve the other adjustments
      // of each hand, even after a single-hand command.
      const left=this.read().left
      if(action.joint!==undefined){
        action.leftDeg=left.target.slice()
        action.leftDeg[action.joint]=action.deg[action.joint]
      }else action.leftDeg=mixCommand(left,this.details,action.group,action.percent).deg
    }
    this.send(action)
  }
  jog(i){
    try{this.act(moveWrist(this.current(),this.rotate,i,this.steps[Number(this.rotate)],this.details.bounds))}
    catch(err){if(err.message!=='reach')throw err;this.toast(this.t('已到边界，请减小步长。','At the limit. Use a smaller step.'))}
  }
  adjust(group,p){
    const percent=clip(Math.round(p),0,100)
    this.act(group<0?{type:'grip',percent,via:'dock'}:mixCommand(this.current(),this.details,group,percent))
  }
  act(action){
    if(!this.armed||this.locked())return
    this.cancel()
    this.dispatch(action)
  }
  closeStep(first=false){
    const s=this.read()
    if(!this.armed||document.hidden||!s.touch||this.locked()||this.pinched(s.touch)){
      this.cancel()
      return
    }
    if(first){
      const hands=this.pair&&this.hand==='both'?[s,s.left]:[this.current()]
      this.percent=Math.max(...hands.flatMap(h=>readMix(h,this.details).map(x=>x.percent)))
    }
    if(this.percent>=100){this.cancel();return}
    this.run=true
    this.percent=Math.min(100,this.percent+this.gripStep)
    this.cancelClose.hidden=false
    this.dispatch({type:'grip',percent:this.percent,via:'dock',control:'close-to-contact'})
  }
  position(frame){
    const field=this.rotate?'rotation':'offset'
    const a=(this.hand==='left'?frame.left:frame)[field]
    const left=this.hand==='both'&&frame.left?.[field]
    each(this.xyz,(el,i)=>{
      const value=Number(a[i].toFixed(1))
      const text=left&&Math.abs(left[i]-a[i])>.01?'L'+Number(left[i].toFixed(1))+' R'+value:value
      el.textContent=(this.rotate?'R':'')+'XYZ'[i]+' '+text+(this.rotate?'°':' mm')
    })
  }
  sync(frame,final){
    this.position(frame)
    if(this.touch&&frame.touch){
      const {leftLoad,digitLoad}=frame.touch
      this.loads.forEach((row,i)=>row.forEach((o,j)=>{
        const force=(leftLoad&&i===0?leftLoad:digitLoad)[j]
        o.textContent=force.toFixed(2)
        o.classList.toggle('loaded',force>=.05)
      }))
      this.status.textContent=this.pinched(frame.touch)?this.t('拇指与手指接触物体','Thumb + finger'):''
    }
    if(!final)return
    const view=this.hand==='left'?frame.left:frame
    const second=this.hand==='both'&&frame.left
    const mix=readMix(view,this.details)
    const p=mix.reduce((a,u)=>a+u.percent,0)/4
    const split=i=>second&&Math.abs(second.target[i]-view.target[i])>.001
    this.sliders[0](p,mix.some(u=>u.manual||u.percent!==p)||view.target.some((_,i)=>split(i)))
    mix.forEach(({percent,manual},i)=>this.sliders[i+1](percent,manual||
      this.details.dock.group.some((g,j)=>i===g&&split(j))))
    this.fine.forEach((set,i)=>set(view.target[i],split(i)))
    if(this.run){
      this.timer=setTimeout(()=>{if(this.run)this.closeStep()},130)
    }
  }
  cancel(){
    clearTimeout(this.timer)
    this.run=false
    this.cancelClose.hidden=true
  }
  reject(){this.cancel();this.sync(this.read(),true)}
  dispose(){
    this.cancel()
    window.removeEventListener('blur',this.blur)
    window.removeEventListener('keydown',this.keydown)
    document.removeEventListener('visibilitychange',this.visibility)
    this.wall.dispose()
    this.studio.wall=null
    $('stage').append($('progress'))
    this.foot.remove()
    this.panel.remove()
    $('wristUI').onchange=null
    document.body.classList.remove('graspdock')
  }
}
