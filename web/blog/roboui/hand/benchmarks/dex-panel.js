import { wristModes } from '../wrist-modes.js?v=9'
import { CameraWall } from './dex-views.js'
import { decks, setupControls, compose, increments, strides } from './dex-controls.js'
import { shiftWrist } from './dex.js?v=2'
import { node } from './readings.js?v=8'

const $=key=>document.getElementById(key)
const magnitudes=['4','5','6']
const digits=['c','v','b','n']
const arms=['1','2','3']
const grips=['7','8','9','0']
const names=['Dex RUA','RUA Cockpit']

// Switch views without resetting the episode or changing the native budget.
export function deckOptions({settings,t},change){
  const list=$('wristUI')
  $('wrist').querySelector('label strong').textContent=t('界面','Interface')
  const choice=settings.wrist
  if(decks.includes(choice)){
    list.replaceChildren(...Object.keys(wristModes).map(k=>new Option(wristModes[k][settings.zh?0:1],k)))
    list.title=names[decks.indexOf(choice)]
  }
  list.append(...decks.map((k,i)=>new Option(names[i],k)))
  list.value=choice
  list.setAttribute('aria-label',t('控制界面','Control interface'))
  const original=list.onchange
  list.onchange=()=>{
    list.blur()
    if(decks.includes(list.value)||decks.includes(settings.wrist))change(list.value)
    else original.call(list)
  }
}

export class DexPanel {
  constructor({cfg,settings,studio,details,locked,send,t,toast,change,read}) {
    Object.assign(this,{cfg,settings,studio,details,locked,send,t,toast,change,read})
    const {wrist}=settings
    this.ui=setupControls(cfg,wrist,read(),settings.lastPose)
    this.cockpit=wrist==='cockpit'
    this.dual=cfg.hands.length===2
    this.buttons=new Map()
    document.body.classList.add('deck',wrist)
    $('wrist').dataset.mode=wrist
    if(this.cockpit&&this.dual){
      $('robot').options[2].disabled=true
      if(settings.side===2)this.side(1)
    }
    this.names=t(['食指','中指','无名指','拇指'],['Index','Middle','Ring','Thumb'])
    this.wrapper=node($('wristInputs'),'div','','deckPad')
    this.telemetry=node($('view'),'div','','deckBottom')
    this.readouts=cfg.hands.map(()=>node(this.telemetry,'div','','deckHand'))
    this.report=node($('view'),'div','','deckTrace')
    this.report.append($('progress'))
    this.history=node(this.report,'output')
    this.history.setAttribute('aria-live','polite')
    studio.deck=new CameraWall(studio,cfg,this.ui,t)
    if(this.cockpit)this.ownership()
    if(this.dual)this.sides()
    if(this.cockpit)this.jog()
    else this.rua()
    this.onKey=e=>{
      if(this.locked()||e.metaKey||e.altKey||e.ctrlKey||$('dialog').open||
         e.target.closest('textarea,select,input,[contenteditable=true]'))return
      const code=e.key.toLowerCase()
      const b=code===' '?$('pause'):this.buttons.get(code)
      if(!b||b.disabled||code===' '&&e.target.closest('button,summary,a'))return
      e.preventDefault()
      if(!e.repeat)b.click()
    }
    window.addEventListener('keydown',this.onKey)
    this.paint()
  }
  title(text,detail=''){
    const title=node(this.wrapper,'div',text,'deckTitle')
    return node(title,'span',detail)
  }
  row(cols=2,parent=this.wrapper){
    const el=node(parent,'div','','deckRow')
    el.style.setProperty('--cols',cols)
    return el
  }
  button(row,id,caption,shortcut='',switcher=false){
    const b=node(row,'button')
    b.type='button'
    b.dataset.command=id
    if(!shortcut)b.setAttribute('aria-label',caption)
    if(shortcut){
      node(b,'kbd',shortcut.toUpperCase())
      b.setAttribute('aria-keyshortcuts',shortcut)
    }
    node(b,'span',caption)
    b.onclick=()=>{
      b.blur()
      if(!b.disabled&&!this.locked())this.press(id)
    }
    if(switcher)b.setAttribute('aria-pressed','false')
    this.buttons.set(id,b)
    return b
  }
  choices(keys,labels,cols=keys.length,show=true){
    const row=this.row(cols)
    labels.forEach((l,i)=>this.button(row,keys[i],l,show?keys[i]:'',true))
  }
  ownership(){
    const {t}=this
    this.armLabel=this.title(t('机械臂操控','Arm control'))
    const row=this.row()
    this.button(row,'claim',t('取得控制权','Take control'))
    this.button(row,'enable',t('开始操控','Enable'))
    this.button(this.row(1),'release',t('释放控制权','Release control'))
  }
  sides(){
    const {t,cockpit}=this
    this.title(t('当前手臂','Arm'),t('独立的关节目标','Independent targets'))
    const labels=t(['左手','右手','双手'],['Left','Right','Both'])
    this.choices(arms,labels.slice(0,cockpit?2:3),cockpit?2:3,!cockpit)
  }
  rua(){
    const {t}=this
    this.stepLabel=this.title(t('档位','Step size'))
    this.choices(magnitudes,strides.map(v=>v[0]+' mm'))
    const target=this.title(t('平移','Translation'))
    this.button(target,'m',t('世界','World'),'m',true)
    const keyRow=(keys,labels,cols=2)=>{
      const row=this.row(cols)
      labels.forEach((a,i)=>this.button(row,keys[i],a,keys[i]))
    }
    keyRow('adswqe',['← +Y','−Y →','↓ −X','+X ↑',t('−Z 降','−Z Down'),t('+Z 升','+Z Up')])
    this.rotLabel=this.title(t('转动','Rotation'))
    keyRow('jlkiuo',t(['−X 横滚','+X 横滚','−Y 俯仰','+Y 俯仰','−Z 偏航','+Z 偏航'],
      ['−X Roll','+X Roll','−Y Pitch','+Y Pitch','−Z Yaw','+Z Yaw']))
    this.title(t('握姿','Grasp'),t('初始弯曲 35%','Starts at 35% curl'))
    this.graspNames=t(['捏合','三指','包握','钩握'],['Pinch','Tripod','Wrap','Hook'])
    this.choices(grips,this.graspNames,2)
    keyRow('zxy',t(['松开','收紧','张开'],['Loosen','Curl','Open']),3)
    this.trimLabel=this.title(t('单指调节','Finger trim'))
    this.choices(digits,this.names)
    keyRow('fgrt',t(['伸直','弯曲','指根 −','指根 +'],['Extend','Flex','Base −','Base +']))
    const row=this.row()
    this.button(row,'h',t('指尖特写','Fingertips'),'h',true)
    this.button(row,' ',t('保持','Hold'),'Space')
    if(this.studio.dex.lens)this.button(this.row(1),'lens',t('镜头','Lens'))
  }
  jog(){
    const {t}=this
    this.title(t('每次移动','Travel'),t('世界坐标','World axes'))
    this.choices(magnitudes,increments.map(v=>v+' mm'),3,false)
    const shift=this.row()
    for(const [i,k] of [...'adswqe'].entries())
      this.button(shift,k,'XYZ'[i>>1]+(i%2?'+':'−'),k)
    this.title(t('旋转','Rotation'),'5°')
    const turn=this.row(6)
    for(const j of 'xyz')for(const sign of '-+')
      this.button(turn,'r'+j+sign,'R'+j+(sign==='-'?'−':'+'))
    this.title('Allegro',t('手型预设','Fixed poses'))
    const pose=this.row()
    this.button(pose,'f',t('张开','Open'),'f')
    this.button(pose,'g',t('收拢','Close'),'g')
    this.names.forEach((name,i)=>{
      const row=this.row(3)
      node(row,'span',name)
      this.button(row,'finger'+i+'-',t('伸展 −5°','Extend −5°')).setAttribute('aria-label',name+' −5°')
      this.button(row,'finger'+i+'+',t('弯曲 +5°','Flex +5°')).setAttribute('aria-label',name+' +5°')
    })
    const d=node(this.wrapper,'details')
    node(d,'summary',t('独立关节微调 · 16','Individual joints · 16'))
    this.outputs=Array.from({length:16},(_,i)=>{
      const row=this.row(4,d)
      node(row,'span',this.names[i>>2]+' '+i%4)
      const output=node(row,'output')
      for(const sign of '-+')this.button(row,'joint'+i+sign,sign+'5°').setAttribute('aria-label',this.names[i>>2]+' J'+i%4+' '+sign+'5°')
      return output
    })
    if(this.studio.dex.lens)this.button(this.row(1),'lens',t('镜头','Lens'))
  }
  side(i){
    this.settings.side=i
    $('robot').value=['left','right','both'][i]
    this.change()
    if(this.ui&&this.readouts)this.sync()
  }
  press(key){
    const {ui,cfg,details,t,settings}=this
    const frame=this.read()
    if(!frame||frame.ended)return
    if(arms.includes(key))return this.side(arms.indexOf(key))
    if(key==='claim')ui.owner=true
    else if(key==='release')ui.armed=ui.owner=false
    else if(key==='enable')ui.armed=!ui.armed
    else if(key==='m')ui.local=!ui.local
    else if(key==='lens')$('lens').click()
    else if(key==='h'){
      ui.close=!ui.close
      this.studio.deck.label()
      this.studio.render()
    }else if(magnitudes.includes(key))ui.step=magnitudes.indexOf(key)
    else if(digits.includes(key))ui.digit=digits.indexOf(key)
    else{
      try{
        const {action,shapes}=compose(cfg,frame,settings.side,ui,key,details.ranges,shiftWrist)
        this.send(action)
        ui.shapes=shapes
        ui.keys.push(key===' '?'⎵':key.toUpperCase())
        ui.keys=ui.keys.slice(-20)
      }catch(e){
        if(e.message==='workspace')return this.toast(t('超出工作空间','Outside the workspace'))
        if(e.message==='joint stop')return this.toast(t('关节到达限位，请反向调整','Joint limit reached. Try the opposite direction.'))
        throw e
      }
    }
    this.paint()
  }
  paint(){
    const {settings,ui,t,cockpit}=this
    const armed=ui.owner&&ui.armed
    const active=[arms[settings.side],magnitudes[ui.step],digits[ui.digit],
      ...ui.shapes.flatMap((s,i)=>settings.side===2||i===settings.side?[grips[s.kind]]:[])]
    if(ui.local)active.push('m')
    if(ui.close)active.push('h')
    for(const [key,b] of this.buttons){
      if(b.hasAttribute('aria-pressed'))b.setAttribute('aria-pressed',String(active.includes(key)))
      if(cockpit){
        b.disabled=key==='claim'?ui.owner:key==='release'||key==='enable'?!ui.owner:
          !armed&&![...arms,...magnitudes,'lens'].includes(key)
      }
    }
    $('pause').disabled=cockpit&&!armed
    if(cockpit){
      this.armLabel.textContent=armed?t('已启用','Enabled'):ui.owner?t('暂停','Paused'):t('观察模式','Observe')
      this.buttons.get('enable').lastChild.textContent=armed?t('暂停','Pause'):t('开始操控','Enable')
    }else{
      const [_,deg,amount,trim]=strides[ui.step]
      this.stepLabel.textContent=deg+'° · '+Math.round(amount*100)+t('% 弯曲','% curl')
      const space=ui.local?t('工具','Tool'):t('世界','World')
      this.buttons.get('m').lastChild.textContent=space
      this.buttons.get('h').lastChild.textContent=ui.close?t('腕部相机','Wrist cams'):t('指尖特写','Fingertips')
      this.rotLabel.textContent=space+' · '+deg+'°'
      this.trimLabel.textContent=this.names[ui.digit]+' · '+trim+' rad'
    }
    this.history.textContent=ui.keys.join('  ')
  }
  sync(){
    const f=this.read()
    if(!f)return
    const {settings,ui,cfg,t}=this
    this.readouts.forEach((el,i)=>{
      const h=f.hands[i],selected=settings.side===i||settings.side===2
      const hand=cfg.hands[i]
      const name=hand.side==='left'?t('左','LEFT'):t('右','RIGHT')
      const shape=ui.shapes[i]
      const label=this.cockpit?'':shape.custom?t('手动','Manual'):this.graspNames[shape.kind]+' '+Math.round(shape.curl*100)+'%'
      const group=hand.mount.map((p,k)=>Math.round(1000*p+h.wrist_mm[k]))
      el.replaceChildren()
      el.classList.toggle('selected',selected)
      const line=node(el,'div','','deckLine')
      node(line,'b',name)
      node(line,'span',label)
      node(line,'span','XYZ  '+group.join('  ')+' mm')
      if(h.touch){
        const forces=node(el,'div','','deckForces')
        hand.fingers.forEach((j,k)=>{
          const value=h.touch.loads[j]
          const c=node(forces,'span',this.names[k]+' '+value.toFixed(1)+' N')
          c.style.setProperty('--force',Math.min(1,value/10)*100+'%')
        })
      }
      if(this.outputs&&selected)this.outputs.forEach((v,k)=>v.textContent=h.measured[k].toFixed(1)+'°')
    })
    this.paint()
  }
  cancel(){
    Object.assign(this.ui,setupControls(this.cfg,this.settings.wrist))
    this.studio.deck.label()
    this.paint()
  }
  dispose(){
    if(!this.cockpit) {
      this.settings.lastPose=this.read()?.hands.map((h,i)=>({target:h.target,shape:this.ui.shapes[i]}))
    }
    window.removeEventListener('keydown',this.onKey)
    this.studio.deck.dispose()
    this.studio.deck=null
    $('stage').append($('progress'))
    $('pause').disabled=false
    this.wrapper.remove()
    this.telemetry.remove()
    this.report.remove()
    $('wristUI').onchange=null
    document.body.classList.remove('deck',...decks)
    if(this.dual)$('robot').options[2].disabled=false
  }
}
