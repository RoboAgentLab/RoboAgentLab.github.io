import {goal} from './tasks.js?v=35'
import {DockViews} from './dock-views.js?v=34'
import {HandPreview} from './console-preview.js?v=35'
import {grasps,jogs,jog,consoleAction} from './console-poses.js?v=35'

const $=id=>document.getElementById(id)
const tidy=x=>Number(x.toFixed(2))
const set=(b,on)=>b.setAttribute('aria-pressed',String(on))
const add=(base,tag,cls='',text='')=>{
  const node=document.createElement(tag)
  node.className=cls
  node.textContent=text
  base.append(node)
  return node
}
function key(base,id,name,fn){
  const b=add(base,'button','',name)
  b.type='button'
  b.dataset.console=id
  b.onclick=fn
  return b
}
function number(node,name,val,min,max,step=1){
  const x=add(node,'input')
  Object.assign(x,{type:'number',min,max,step,value:val})
  x.setAttribute('aria-label',name)
  return x
}
function choices(base,rows,initial,run){
  const opts=rows.map(([id,title])=>[key(base,id,title,()=>{
    if(run(id)!==false)select(id)
  }),id])
  const select=active=>{for(const [b,id] of opts)set(b,id===active)}
  select(initial)
  return select
}

export class HandConsole {
  constructor(context){
    Object.assign(this,context)
    const {studio,settings,details,t}=this
    this.pair=!!details.dock.views.left
    this.hand=this.pair&&settings.team&&settings.task!=='pan_to_stove'?
      (settings.task==='pack_groceries'?'right':'left'):'both'
    this.touch=settings.mode==='touch'
    this.sideNames={left:t('左手','Left hand'),right:t('右手','Right hand'),both:t('双手','Both')}
    this.digits=[['thumb',t('拇指','Thumb')],['index',t('食指','Index')],['middle',t('中指','Middle')],
      ['ring',t('无名指','Ring')],['little',t('小指','Little')]]
    document.body.classList.add('graspdock','handConsole')
    $('wrist').dataset.mode='workbench'
    $('wristInputs').replaceChildren()
    this.wall=studio.wall=new DockViews(studio,t,null)
    this.wall.rectangle=(i,w,h)=>{
      if(this.wall.focus)return [0,0,w,h]
      const x=Math.floor((w-3)/2),y=Math.floor((h-3)/2)
      return [i<2?0:x+3,i%2?0:y+3,i<2?x:w-x-3,i%2?y:h-y-3]
    }
    this.abort=new AbortController()
    const {signal}=this.abort
    const resize=()=>{$('main').style.setProperty('--hc-toolbar',$('toolbar').offsetHeight+'px')}
    this.observer=new ResizeObserver(resize)
    this.observer.observe($('toolbar'))
    resize()
    const tools=this.tools=add($('top'),'aside','hcTools')
    $('top').prepend(tools)
    const title=add(tools,'div','hcTitle')
    add(title,'strong','',t('工具','Tools'))
    add(title,'span','','MuJoCo')
    const runs=add(tools,'div','hcRun')
    this.release=key(runs,'release',t('松开','Release'),()=>this.act({type:'grip',percent:0}))
    this.hold=key(runs,'wait',t('等待 0.5 秒','Wait 0.5 s'),()=>this.act({type:'wait'}))
    this.finish=key(runs,'finish',t('结束并验收','End run'),()=>$('finish').click())
    add(tools,'strong','',t('任务目标','Task goal'))
    add(tools,'p','hcGoal',goal(settings))
    this.foot=add($('view'),'div','dockFoot hcProgress')
    this.foot.append($('progress'))
    if(this.touch)this.loadPanel()
    const panel=this.panel=add($('wristInputs'),'div','hcPanel')
    const row=add(panel,'div','hcHeader')
    add(row,'strong','',t('腕与手','Wrist & hand'))
    const options=Object.keys(details.consoleRig)
    if(this.pair)options.sort().push('both')
    this.choose=choices(row,options.map(k=>[k,this.sideNames[k]]),this.side(),id=>{
      if(!this.pair||this.locked())return false
      this.hand=id
      this.sync(this.read(),true)
    })
    this.open=key(row,'edit',t('三维手','3D hand'),()=>this.edit())
    const steps=add(panel,'div','hcSteps')
    const input=(units,nums,val,name)=>{
      const group=add(steps,'div','hcGroup')
      const sync=choices(group,nums.map(k=>[units+k,k]),units+val,k=>{field.value=k.slice(units.length)})
      const field=number(group,name,val,.1,180,.1)
      field.oninput=()=>sync(units+field.value)
      add(group,'span','',units)
      return field
    }
    this.mm=input('mm',[1,5,10,20,40],10,t('步长（毫米）','Step in mm'))
    this.deg=input('°',[1,2,5,10,20],5,t('步长（度）','Step in degrees'))
    const jogpad=add(panel,'div','hcJogs')
    for(const [en,cn,letter] of jogs){
      const b=key(jogpad,letter,t(cn,en),()=>this.nudge(letter))
      b.setAttribute('aria-keyshortcuts',letter)
      add(b,'kbd','',letter)
    }
    const staged=add(panel,'div','hcStage')
    this.group=key(staged,'combo',t('合并移动','Combine axes'),()=>{
      if(this.locked())return
      this.combined=!this.combined
      set(this.group,this.combined)
      this.stage(null)
    })
    set(this.group,false)
    this.target=add(staged,'output')
    this.discard=key(staged,'discard',t('清除','Clear'),()=>this.stage(null))
    this.move=key(staged,'move',t('执行','Move'),()=>{
      const pending=this.pending
      if(!pending||this.locked())return
      this.stage(null)
      this.act(pending)
    })
    const basic=add(panel,'div','hcTiles hcBasic')
    const nav=add(panel,'div','hcTabs')
    add(nav,'strong','',t('抓握','Grasps'))
    const poses=grasps(details,settings.zh)
    const tabs=[['all',t('全部','All')],['power',t('力量','Power')],['hybrid',t('混合','Hybrid')],['precision',t('精细','Precision')]]
    const grid=add(panel,'div','hcTiles hcGrasps')
    choices(nav,tabs.map(([k,s])=>[k,s+' '+poses.filter(p=>p.category!=='basic'&&(p.category===k||k==='all')).length]),'all',k=>{
      for(const b of grid.children)b.hidden=k!=='all'&&b.dataset.family!==k
      grid.scrollTop=0
    })
    this.preview=new HandPreview(studio,details.consoleRig)
    this.tiles=poses.map(p=>{
      const b=key(p.category==='basic'?basic:grid,'pose-'+p.id,'',()=>{
        this.act({type:'angles',pose:p.id,deg:p.deg.slice()})
      })
      b.title=p.id+' · '+p.label
      b.setAttribute('aria-label',b.title)
      b.dataset.family=p.category
      const thumb=add(b,'canvas')
      add(b,'small','',p.id)
      add(b,'span','',p.label)
      return {b,thumb,p}
    })
    const grip=add(panel,'div','hcGrip')
    add(grip,'strong','',t('握合度','Grip'))
    for(const value of [0,50,80,100])key(grip,'grip'+value,value+'%',()=>{
      this.grip.value=value
      this.act({type:'grip',percent:value})
    })
    this.grip=number(grip,t('握合度百分比','Grip percentage'),80,0,100,.1)
    key(grip,'apply',t('执行','Apply'),()=>{
      if(this.grip.value!==''&&this.grip.reportValidity())this.act({type:'grip',percent:this.grip.valueAsNumber})
    })
    const feedback=add(panel,'div','hcFeed')
    this.wristOut=add(feedback,'output')
    add(feedback,'small','',t('前进 +X · 左移 +Y · 上升 +Z','Fwd +X · Left +Y · Up +Z'))
    this.onlyWhenIdle=[...panel.querySelectorAll('.hcHeader button,.hcTiles button,.hcGrip button,.hcGrip input')]
    this.stage(null)
    window.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&this.pending&&!document.querySelector('dialog[open]')){
        e.preventDefault()
        this.stage(null)
        return
      }
      if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.isComposing||e.repeat||e.defaultPrevented||
         this.locked()||e.target.closest('input,select,textarea,[contenteditable]')||document.querySelector('dialog[open]'))return
      const k=e.key.toUpperCase()
      if(jogs.some(row=>row[2]===k)){
        e.preventDefault()
        this.nudge(k)
      }
    },{signal})
    studio.size()
  }
  side(){
    return this.pair?this.hand:this.details.leftOnly?'left':'right'
  }
  act(a){
    if(!this.locked()&&!this.pending)this.send(consoleAction(a,this.hand,this.pair))
  }
  nudge(k){
    if(!this.mm.reportValidity()||!this.deg.reportValidity())return
    try{
      const next=jog(k,this.mm.valueAsNumber,this.deg.valueAsNumber,this.read(),this.details,this.hand,this.pending)
      if(this.combined)this.stage(next)
      else this.act(next)
    }catch{
      this.toast(this.t('超出范围，请减小步长。','Outside wrist limits. Try a smaller step.'))
    }
  }
  stage(next){
    this.pending=next
    this.target.textContent=next?next.mm.map(tidy).join(' ')+' mm · '+next.deg.map(tidy).join(' ')+'°':
      this.combined?this.t('选择多个轴，执行前均可清除','Adjust axes, then click Move'):this.t('按键立即执行','Keys move immediately')
    for(const b of this.onlyWhenIdle)b.disabled=!!next
    this.move.hidden=this.discard.hidden=!next
    this.toolbar()
  }
  loadPanel(){
    const {tools,t}=this
    add(tools,'strong','',t('接触力 · N','Contact · N'))
    const loads=add(tools,'div','hcLoad')
    this.loads=[]
    const span=Object.keys(this.details.consoleRig).sort()
    loads.style.setProperty('--columns',span.length)
    add(loads,'span')
    for(const side of span)add(loads,'span','',side==='left'?'L':'R')
    for(const [i,[,label]] of this.digits.entries()){
      add(loads,'span','',label)
      for(const side of span){
        const key=this.pair&&side==='left'?'leftLoad':'digitLoad'
        this.loads.push({key,i,out:add(loads,'output')})
      }
    }
  }
  sync(s,final){
    for(const {key,i,out} of this.loads??[]){
      const value=s.touch?.[key]?.[i]
      out.textContent=value==null?'—':value.toFixed(2)
      out.classList.toggle('hcActive',value>.05)
    }
    this.toolbar()
    if(!final)return
    const side=this.side(),which=side==='both'?'right':side
    this.choose(side)
    if(this.tileHand!==which){
      this.tileHand=which
      this.preview.select(which)
      for(const {p,thumb} of this.tiles)this.preview.thumbnail(thumb,p.deg)
    }
    const v=this.hand==='left'?s.left:s
    for(const {b,p} of this.tiles)set(b,p.deg.every((x,n)=>Math.abs(x-v.target[n])<.02&&
      (side!=='both'||Math.abs(x-s.left.target[n])<.02)))
    const pos=x=>x.offset.map(tidy).join(' ')+' mm · '+x.rotation.map(tidy).join(' ')+'°'
    this.wristOut.textContent=s.left?'L  '+pos(s.left)+'\nR  '+pos(s):pos(v)
  }
  toolbar(){
    for(const b of [this.hold,this.release])b.disabled=this.locked()||!!this.pending
    this.finish.disabled=$('finish').disabled
  }
  edit(){
    if(this.locked()||this.dialog)return
    const {preview,t,details,sideNames}=this
    const sides=Object.keys(details.consoleRig).sort()
    let side=this.side()==='both'?'right':this.side()
    const target=k=>this.pair&&k==='left'?this.read().left.target:this.read().target
    const drafts=Object.fromEntries(sides.map(k=>[k,target(k).slice()]))
    const d=this.dialog=add(document.body,'dialog','hcEditor')
    d.setAttribute('aria-label',t('三维手型编辑器','3D Hand editor'))
    const header=add(d,'div','hcHeader')
    add(header,'strong','',t('三维手型编辑器','3D Hand editor'))
    choices(header,sides.map(k=>['edit-'+k,sideNames[k]]),'edit-'+side,k=>{
      side=k.slice(5)
      select()
    })
    key(header,'close',t('关闭 ×','Close ×'),()=>this.cancel())
    const tabs=add(d,'div','hcFingers')
    let finger='index',indices=[],cursor=0
    choices(tabs,this.digits,finger,k=>{
      finger=k
      showFinger()
    })
    const view=add(d,'div','hcPreview')
    view.append(preview.canvas)
    const status=add(view,'output','hcDraft')
    const angles=add(view,'div','hcCamera')
    key(angles,'palm',t('手心','Palm'),()=>{preview.reset(false);preview.paint()})
    key(angles,'back',t('手背','Back'),()=>{preview.reset(true);preview.paint()})
    const markers=add(view,'div','hcMarkers')
    const joint=add(view,'output','hcName')
    add(view,'small','',t('拖动旋转 · 滚动缩放','Drag to orbit · Scroll to zoom'))
    const sliders=add(d,'div','hcSliders')
    const bar=add(d,'div','hcHeader hcApply')
    add(bar,'span','',t('提交只影响当前手。','Apply moves only this hand.'))
    key(bar,'restore',t('还原','Reset hand'),()=>{
      drafts[side]=target(side).slice()
      showFinger()
    })
    const apply=key(bar,'commit','',()=>{
      if(this.locked()||!dirty().length)return
      const a={type:'angles',deg:drafts[side].slice(),via:'workbench',editor:true}
      if(this.pair)a.hand=side
      this.cancel()
      if(this.pair)this.hand=side
      this.send(a)
    })
    const dirty=()=>drafts[side].filter((x,i)=>Math.abs(target(side)[i]-x)>1e-5)
    const label=i=>details.joints[i].replace(/^(right_|left_)/,'').replace(/_joint$/,'')
    const update=()=>{
      const n=dirty().length
      status.textContent=t('本地预览 · '+n+' 处修改','Local preview · '+n+(n===1?' change':' changes'))
      joint.textContent=side+'_'+label(cursor)
      apply.textContent=t('提交手型','Apply pose')+' · '+sideNames[side]
      apply.disabled=!n
      for(const [k,b] of [...markers.children].entries()){
        set(b,indices[k]===cursor)
        sliders.children[k].classList.toggle('hcCurrent',indices[k]===cursor)
      }
      preview.update(drafts[side],indices,cursor)
      preview.paint()
    }
    const showFinger=()=>{
      const pattern=new RegExp('_(?:'+(finger==='little'?'little|pinky':finger)+')_')
      indices=details.joints.flatMap((k,n)=>pattern.test(k)?[n]:[])
      cursor=indices[0]
      sliders.replaceChildren()
      markers.replaceChildren()
      for(const [k,n] of indices.entries()){
        const name=label(n).split('_').slice(1).join(' ')
        const b=key(markers,'joint-'+k,k+1,()=>{cursor=n;update();range.focus()})
        b.title=label(n)
        const line=add(sliders,'div','hcSlider')
        key(line,'select-'+k,(k+1)+'  '+name,()=>{cursor=n;update();range.focus()})
        const [min,max]=details.ranges[n]
        add(line,'small','',tidy(min)+'°')
        const range=add(line,'input')
        Object.assign(range,{type:'range',min,max,step:'any',value:drafts[side][n]})
        range.setAttribute('aria-label',label(n))
        add(line,'small','',tidy(max)+'°')
        const field=number(line,label(n)+' °',tidy(drafts[side][n]),min,max,'any')
        const selectRow=()=>{cursor=n;update()}
        range.onfocus=field.onfocus=selectRow
        range.oninput=()=>{
          const next=tidy(range.valueAsNumber)
          field.value=next
          drafts[side][n]=next
          selectRow()
        }
        field.oninput=()=>{
          if(field.value===''||!field.validity.valid)return
          range.value=drafts[side][n]=field.valueAsNumber
          selectRow()
        }
        field.onchange=field.onblur=()=>{field.value=tidy(drafts[side][n])}
      }
      update()
    }
    preview.markers=points=>{
      const placed=[]
      for(const [k,p] of points.entries()){
        const e=markers.children[k]
        const x=(p.x+1)*view.clientWidth/2,y=(1-p.y)*view.clientHeight/2
        const right=k%2===1
        const offset=right?32:-32
        let dy=0
        for(const q of placed)if(Math.abs(q[0]-(x+offset))<24&&Math.abs(q[1]-y)<26)dy+=k%2?25:-25
        placed.push([x+offset,y+dy])
        e.style.left=x+offset+'px'
        e.style.top=y+dy+'px'
        e.style.setProperty('--hc-reach',Math.hypot(offset,dy)+'px')
        e.style.setProperty('--angle',Math.atan2(-dy,-offset)+'rad')
      }
    }
    const select=()=>{
      preview.select(side)
      preview.reset(false)
      showFinger()
    }
    d.oncancel=e=>{e.preventDefault();this.cancel()}
    d.showModal()
    select()
    this.viewer=new ResizeObserver(()=>preview.paint())
    this.viewer.observe(view)
  }
  cancel(){
    if(this.pending)this.stage(null)
    if(!this.dialog)return
    this.viewer?.disconnect()
    this.preview.markers=null
    this.preview.canvas.remove()
    this.dialog.close()
    this.dialog.remove()
    this.dialog=null
  }
  reject(){this.sync(this.read(),true)}
  dispose(){
    this.cancel()
    this.observer.disconnect()
    this.abort.abort()
    this.preview.dispose()
    this.wall.dispose()
    this.studio.wall=null
    $('main').style.removeProperty('--hc-toolbar')
    $('stage').append($('progress'))
    this.foot.remove()
    this.tools.remove()
    this.panel.remove()
    $('wristUI').onchange=null
    document.body.classList.remove('handConsole','graspdock')
  }
}
