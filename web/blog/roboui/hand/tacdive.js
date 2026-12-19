// A five-finger version of the TacDive console. Every command uses the
// existing simulation worker, time budget, contact model and fixture judge.
import {sub,clip} from './math.js'
import {readMix,pinch} from './dock-motion.js?v=28'
import {Cameras,node,button} from './tacdive-views.js?v=34'
import {nudge,delta,targetPose,readPose,command,hover,nextClosure} from './tacdive-motion.js?v=34'

const $=id=>document.getElementById(id)
const fmt=v=>Number(v.toFixed(2))
const xyz=v=>v.map(fmt).join('  ')
function line(p,label){
  const row=node(p,'div','tcLine')
  node(row,'strong','',label)
  return row
}
function fields(p,data,columns=3){
  const grid=node(p,'div','tcFields')
  grid.style.setProperty('--n',columns)
  return data.map(([id,text,min,max,initial=0])=>{
    const lab=node(grid,'label','',text)
    const f=node(lab,'input')
    Object.assign(f,{type:'number',min,max,step:'any',required:true,value:initial})
    f.dataset.tac=id
    f.autocomplete='off'
    return f
  })
}
function read(inputs){
  return inputs.map(f=>{
    if(!f.checkValidity()){f.reportValidity();throw Error('field')}
    return f.valueAsNumber
  })
}
function group(p,id,options,initial,select){
  const row=node(p,'div','tcGroup')
  for(const [k,name] of options){
    const key=button(row,id+'-'+k,name,b=>{
      for(const other of row.children)other.setAttribute('aria-pressed',String(other===b))
      select(k)
    })
    key.setAttribute('aria-pressed',String(k===initial))
  }
}
export class TacDive{
  constructor(context){
    Object.assign(this,context)
    const {t,settings,studio,details}=this
    this.pair=!!details.dock.views.left
    this.g=details.dock.tool
    this.touch=settings.mode==='touch'
    this.hand=settings.team&&settings.task!=='pan_to_stove'?(settings.task==='pack_groceries'?'right':'left'):'both'
    this.names={both:t('双手','Both'),left:t('左手','Left'),right:t('右手','Right')}
    document.body.classList.add('graspdock','tacdive')
    $('wrist').dataset.mode='tacdive'
    $('wristInputs').replaceChildren()
    this.wall=studio.wall=new Cameras(this)
    const panel=this.panel=node($('wristInputs'),'fieldset','tcPanel')
    this.foot=node($('view'),'div','dockFoot')
    this.foot.append($('progress'))
    this.stop=button(this.foot,'stop',t('停止后续动作','Stop sequence'),()=>this.cancel())
    this.stop.hidden=true
    this.reviewBox=node(document.body,'dialog','tcReview')
    this.reviewBox.setAttribute('aria-label',t('检查动作','Review action'))
    const head=line(panel,t('手部控制','Hand control'))
    if(this.pair)group(head,'hand',Object.entries(this.names),this.hand,k=>{
      this.cancel()
      this.hand=k
      this.wall.clear()
      studio.render()
      this.sync(this.read(),true)
      this.currentPose()
      this.getGrip()
    })
    this.status=node(head,'span','tcStatus')
    const data=node(panel,'div','tcRead')
    this.targets=['X · mm','Y · mm','Z · mm',t('握合 · %','Grip · %')].map(name=>{
      const box=node(data,'div')
      node(box,'small','',name)
      return node(box,'output')
    })
    data.title=t('当前控制目标。双手模式以右侧为准。','Current targets. Both uses the right reference.')
    group(panel,'tab',[['move',t('移动','Move')],['pose',t('位姿','Pose')],['grip',t('抓握','Gripper')]],'move',k=>this.tab(k))
    this.pages={}
    for(const id of ['move','pose','grip']){
      this.pages[id]=node(panel,'div','tcPage')
      this.pages[id].dataset.tab=id
    }
    this.moves(this.pages.move)
    this.pose(this.pages.pose)
    this.gripper(this.pages.grip)
    this.tab('move')
    const footer=this.footer=node($('wristInputs'),'div','tcBottom')
    this.last=node(footer,'output','tcShift',t('等待动作','Waiting for a move'))
    const actions=node(footer,'div','tcRow')
    button(actions,'reset',t('重置','Reset'),()=>$('reset').click())
    this.hold=button(actions,'hold',t('保持 0.5 s','Hold 0.5 s'),()=>this.issue({type:'wait',via:'tacdive'},t('保持','Hold')))
    this.finish=button(actions,'finish',t('结束并验收','Finish task'),()=>$('finish').click(),'tcPrimary')
    this.cancelOnBlur=()=>this.cancel()
    this.onHidden=()=>{if(document.hidden)this.cancel()}
    window.addEventListener('blur',this.cancelOnBlur)
    document.addEventListener('visibilitychange',this.onHidden)
  }
  toolbar(locked){
    this.panel.disabled=this.hold.disabled=$('wristUI').disabled=locked
    this.finish.disabled=$('finish').disabled
    this.finish.hidden=$('finish').hidden
    if(this.finish.hidden)this.status.textContent=this.t('已结束','Ended')
  }
  tab(id){
    this.cancel()
    for(const k in this.pages)this.pages[k].hidden=id!==k
    if(this.read()){
      if(id==='pose')this.currentPose()
      if(id==='grip')this.getGrip()
    }
  }
  view(s=this.read()){return this.hand==='left'?s.left:s}
  moves(p){
    const {t}=this
    node(line(p,t('快速移动','Quick move')),'small','',t('点击立即执行','Executes immediately'))
    this.mm=5
    this.deg=5
    const bars=[[t('世界平移','World translation'),[2,5,10,50],'mm',['X','Y','Z']],
      [t('工具旋转','Tool rotation'),[5,15],'°',[t('滚转','Roll'),t('俯仰','Pitch'),t('偏航','Yaw')]]]
    bars.forEach(([title,steps,unit,names],i)=>{
      const r=node(p,'div','tcLine')
      node(r,'small','',title)
      group(r,i?'deg':'mm',steps.map(v=>[v,v+unit]),5,v=>{this[i?'deg':'mm']=v})
      const buttons=node(p,'div','tcRow tcJog')
      names.forEach((label,k)=>{
        for(const sign of [-1,1]){
          const index=k+3*i
          button(buttons,'jog-'+index+(sign>0?'+':'-'),label+(sign>0?'+':'−'),()=>this.attempt(()=>{
            const amount=sign*(i?this.deg:this.mm)
            const action=this.move(nudge(this.view(),index,amount),'quick')
            this.issue(action,label+' '+(amount>0?'+':'')+amount+unit)
          }))
        }
      })
    })
    const head=line(p,t('自定移动','Custom move'))
    head.classList.add('tcRule')
    const axes=node(head,'select')
    axes.dataset.tac='axes'
    axes.setAttribute('aria-label',t('坐标系','Coordinate frame'))
    axes.add(new Option(t('世界坐标','World axes'),'world'))
    axes.add(new Option(t('工具坐标','Tool axes'),'tool'))
    const input=fields(p,['X','Y','Z','Rx','Ry','Rz'].map((v,i)=>{
      const m=i<3?100:.5
      return ['d'+v,'Δ'+v+' · '+(i<3?'mm':'rad'),-m,m]
    }))
    node(p,'small','',t('至少一轴达到 2 mm 或 0.02 rad','At least one axis must reach 2 mm or 0.02 rad.'))
    const row=node(p,'div','tcRow')
    button(row,'zero',t('清零','Zero fields'),()=>input.forEach(f=>{f.value=0}))
    button(row,'review-move',t('检查移动','Review move'),()=>this.attempt(()=>{
      const a=this.move(delta(this.view(),read(input),axes.value),axes.value)
      this.review([a],axes.selectedOptions[0].text)
    }),'tcApply')
  }
  pose(p){
    const {t}=this
    const head=line(p,t('目标位姿','Target pose'))
    this.ref=node(head,'select')
    this.ref.dataset.tac='reference'
    this.ref.setAttribute('aria-label',t('位姿参考点','Pose reference'))
    this.ref.add(new Option(t('控制点','Control point'),'control'))
    this.ref.add(new Option(t('抓握参考点','Grip guide'),'guide'))
    this.ref.add(new Option(t('手腕','Wrist'),'wrist'))
    this.ref.onchange=()=>this.currentPose()
    this.pos=fields(p,['X','Y','Z'].map(x=>['p'+x,x+' · mm',-1500,1500]))
    this.pos.push(...fields(p,[...'WXYZ'].map(x=>['q'+x,'Q'+x,-1,1]),4))
    node(p,'small','',t('以工作台原点为基准。工具在初始朝向的四元数为 1 0 0 0。','Relative to the task origin. Home orientation is 1 0 0 0.'))
    const row=node(p,'div','tcRow')
    button(row,'use-current',t('读取目标','Use current'),()=>this.currentPose())
    button(row,'review-pose',t('检查位姿','Review pose'),()=>this.attempt(()=>{
      const a=this.move(targetPose(this.g,read(this.pos),this.ref.value,this.hand==='left'),'pose')
      this.review([a],this.ref.selectedOptions[0].text)
    }),'tcApply')
    this.measured=node(p,'div','tcPose')
  }
  currentPose(){
    const values=readPose(this.g,this.view(),this.ref.value,this.hand==='left')
    this.pos.forEach((el,i)=>{el.value=Number(values[i].toFixed(9))})
  }
  gripValue(s=this.view()){
    const mix=readMix(s,this.details)
    return mix.some(p=>p.manual||p.percent!==mix[0].percent)?null:mix[0].percent
  }
  gripper(p){
    const {t,touch}=this
    node(line(p,t('快速抓握','Quick grip')),'small','',t('点击立即执行','Executes immediately'))
    const row=node(p,'div','tcRow')
    for(const val of [0,50,80,100]){
      const name=val===0?t('全开','Open'):val+'%'
      button(row,'grip-'+val,name,()=>this.issue(this.grasp(val),name))
    }
    line(p,t('五指握合度 · %','Set closure · %')).classList.add('tcRule')
    const r=node(p,'div','tcRow')
    const adjust=d=>{
      const v=this.gripField.valueAsNumber
      this.gripField.value=clip((Number.isFinite(v)?v:0)+d,0,100)
    }
    button(r,'less','−2%',()=>adjust(-2))
    this.gripField=fields(r,[['closure',t('握合度','Closure'),0,100]],1)[0]
    this.gripField.step='1'
    button(r,'more','+2%',()=>adjust(2))
    button(r,'use-grip',t('读取目标','Use current'),()=>this.getGrip())
    node(p,'small','',t('整数目标。0% 张开，100% 最紧。','Whole percentages. 0% open, 100% tight. Grip shows the target.'))
    button(p,'review-grip',t('检查握合度','Review closure'),()=>this.attempt(()=>{
      const [v]=read([this.gripField])
      this.review([this.grasp(v)],t('五指握合','Finger closure'))
    }),'tcApply')
    if(touch){
      const adaptive=line(p,t('闭合至接触','Close to contact'))
      adaptive.classList.add('tcRule')
      this.step=5
      group(adaptive,'step',[2,5,10].map(v=>[v,'+'+v+'%']),5,v=>{this.step=v})
      node(p,'small','',t('拇指和另一指同时受力时停止。每次递增都计作动作。','Stops at thumb and finger contact. Each increment counts as a move.'))
      button(p,'adaptive',t('自动闭合','Auto close'),()=>this.startClose(),'tcApply')
    }
  }
  getGrip(){
    this.gripField.value=this.gripValue()??''
  }
  grasp(percent,hand=this.hand){
    return {type:'grip',via:'tacdive',percent,...(hand==='both'?{}:{hand})}
  }
  move(target,kind){
    return command(target,this.read(),this.details.bounds,this.hand,kind)
  }
  attempt(fn){
    if(this.locked())return
    this.cancel()
    try{fn()}catch(err){
      const {t}=this
      const labels={
        small:t('至少一轴需要 2 mm 或 0.02 rad','Set at least 2 mm or 0.02 rad on one axis.'),
        range:t('数值超限','Check the input limits.'),
        reach:t('目标超出范围','Target outside the workspace.'),
        unchanged:t('已在此位置','Already at target.'),
        quaternion:t('四元数不能为零','The quaternion cannot be zero.'),
        single:t('请先选择单手','Choose one hand to use a surface point.'),
        stale:t('请重新选择表面','Select a surface again.')
      }
      if(err.message==='field')return
      if(!labels[err.message])throw err
      this.toast(labels[err.message])
    }
  }
  reviewHover(pick){
    this.attempt(()=>{
      const s=this.read()
      if(!pick||pick.at_ms!==s.ms)throw Error('stale')
      const list=hover(this.g,s,pick.point_mm,this.hand)
      this.review(list.map(v=>this.move(v,'hover')),this.t('选点上方 40 mm','Hover 40 mm above point'))
    })
  }
  review(actions,label){
    const {t,reviewBox:d}=this
    const s=this.read()
    d.replaceChildren()
    node(d,'h2','',label+(this.pair?' · '+this.names[this.hand]:''))
    for(const a of actions){
      const section=node(d,'div','tcPreview')
      if(a.type==='grip')node(section,'strong','',t('目标握合度 ','Target closure ')+a.percent+'%')
      else {
        const g=readPose(this.g,{offset:a.mm,rotation:a.deg},'guide',this.hand==='left')
        node(section,'b','',t('控制点 ','Control ')+xyz(a.mm)+' mm')
        node(section,'span','',t('转角 ','XYZ turns ')+xyz(a.deg)+'°')
        node(section,'span','',t('抓握参考点 ','Grip guide ')+xyz(g.slice(0,3))+' mm')
        if(this.pair&&this.hand==='both'){
          const l=a.mm.map((v,i)=>v+s.left.offset[i]-s.offset[i])
          node(section,'span','',t('左侧控制点 ','Left control ')+xyz(l)+' mm')
        }
      }
    }
    if(actions[0].type==='wrist')node(d,'p','',t('显示目标位置。不会自动绕开障碍物。','These are targets. Check the path for obstacles.'))
    const row=node(d,'div','tcRow')
    button(row,'cancel',t('取消','Cancel'),()=>d.close())
    button(row,'execute',t('执行','Execute'),()=>{
      if(!d.open)return
      d.close()
      if(this.read()!==s||this.locked()||document.hidden)return
      this.queue=actions.map(action=>({action,label}))
      this.next()
    },'tcPrimary')
    d.showModal()
  }
  startClose(){
    this.cancel()
    if(this.locked()||!this.touch)return
    const s=this.read()
    this.auto=this.pair&&this.hand==='both'
      ? [{hand:'right',percent:this.gripValue(s)},{hand:'left',percent:this.gripValue(s.left)}]
      : [{hand:this.hand,percent:this.gripValue()}]
    if(this.auto.some(x=>x.percent===null)){
      this.cancel()
      this.toast(this.t('当前手指目标不一致，请先设置整手握合度','Set a whole-hand closure first. Finger targets differ.'))
      return
    }
    this.next()
  }
  next(){
    if(this.locked()||document.hidden){this.cancel();return}
    if(this.auto!==undefined){
      const {touch}=this.read()
      if(!touch){this.cancel();return}
      for(const side of this.auto){
        side.contact=pinch(side.hand==='left'?touch.leftLoad:touch.digitLoad)
      }
      const plan=nextClosure(this.auto,this.step)
      if(!plan){
        const done=this.auto.every(x=>x.contact)
        this.cancel()
        this.toast(done?this.t('已检测到对握接触','Thumb and finger contact'):this.t('已达握合上限','Closure at limit'))
        return
      }
      for(const side of this.auto){
        if(plan.hand==='both'||side.hand===plan.hand)side.percent=plan.percent
      }
      const action={...this.grasp(plan.percent,plan.hand),control:'close-to-contact'}
      this.queue=[{action,label:this.t('自动闭合','Auto close')}]
    }
    const item=this.queue?.shift()
    if(!item){this.cancel();return}
    this.issue(item.action,item.label,true)
  }
  issue(action,label,queued=false){
    if(this.locked())return
    if(!queued)this.cancel()
    this.wall.clear()
    this.stop.hidden=!this.queue?.length&&this.auto===undefined
    this.sent={action,label,ms:this.read().ms,start:this.view().wrist_mm}
    this.send(action)
  }
  sync(s,final){
    const {t,wall}=this
    wall.sync(s)
    this.status.textContent=s.busy?t('执行中','Moving'):s.score.achieved?t('已达标','Goal met'):s.score.outcome!=='running'?t('已结束','Ended'):t('就绪','Ready')
    if(!final)return
    this.toolbar(this.locked())
    const v=this.view(s),p=this.gripValue(v)
    this.targets.forEach((o,i)=>{o.textContent=i<3?fmt(v.offset[i]):p??'—'})
    if(this.pair&&this.hand==='both'){
      const left=this.gripValue(s.left)
      if(left!==p)this.targets[3].textContent=(left??'—')+' / '+(p??'—')
    }
    this.measured.textContent=t('实测腕部位移 ','Wrist shift ')+xyz(v.wrist_mm)+' mm\n'+
      t('目标转角 ','Target XYZ ')+xyz(v.rotation)+'°'+(this.pair&&this.hand==='both'?
      '\n'+t('左侧目标 ','Left target ')+xyz(s.left.offset)+' mm':'')
    if(!this.sent)return
    const {action:a,label,ms,start}=this.sent
    const shift=sub(v.wrist_mm,start)
    this.last.textContent=t('腕部实测变化 ','Last wrist shift ')+xyz(shift)+' mm'
    const diff=a.type==='grip'?a.percent+'%':a.type==='wait'?'':xyz(shift)+' mm'
    wall.addLog((this.pair?this.names[a.hand||'both']+' · ':'')+label,diff,((s.ms-ms)/1000).toFixed(2)+' s')
    this.sent=null
    if(this.auto!==undefined||this.queue?.length)this.timer=setTimeout(()=>this.next(),160)
    else this.cancel()
  }
  reject(){
    this.sent=null
    this.cancel()
    this.sync(this.read(),true)
  }
  cancel(){
    clearTimeout(this.timer)
    this.queue=null
    this.auto=undefined
    this.stop.hidden=true
    if(this.reviewBox.open)this.reviewBox.close()
  }
  dispose(){
    this.cancel()
    this.reviewBox.remove()
    window.removeEventListener('blur',this.cancelOnBlur)
    document.removeEventListener('visibilitychange',this.onHidden)
    this.wall.dispose()
    this.studio.wall=null
    $('stage').append($('progress'))
    this.foot.remove()
    this.panel.remove()
    this.footer.remove()
    $('wristUI').disabled=false
    $('wristUI').onchange=null
    document.body.classList.remove('graspdock','tacdive')
  }
}
