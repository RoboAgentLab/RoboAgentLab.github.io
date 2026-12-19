import { Dock,dockOption,wristId } from './dock.js?v=35'
import { HandConsole } from './hand-console.js?v=35'
import { DirectControl } from './direct.js?v=34'
import { TacDive } from './tacdive.js?v=34'
import {pattern,targetText} from './revo-panel.js?v=34'
import { Wrist } from './wrist.js?v=34'
import { selectView, wireViews, feedbackStrip } from './panels.js'
import { addInspectors } from './inspect.js'
import { Studio } from './scene.js?v=34'
import { Editor } from './editor.js?v=9'
import { GENTLE_LIMIT_N } from './contacts.js?v=34'
import { Sensors, Palm, forceCells } from './touch.js'
import { duration, phases } from './sweep.js'
import { controlText, goal, handName, note, phaseNames, promptText } from './tasks.js?v=35'

const $=id=>document.getElementById(id)
const params=new URLSearchParams(location.search)
let zh=/^zh(?:-|$)/i.test(params.get('lang')||''), lang=zh?'zh':'en'
const t=(a,b)=>zh?a:b
const choose=(id,key,otherwise)=>{
  const value=params.get(key)
  $(id).value=Array.from($(id).options).some(o=>o.value===value)?value:otherwise
}
import {stationNames,teamTasks,leftTasks} from './revo-stations.js?v=34'
const adapted=params.get('suite')==='revobench'
document.body.classList.toggle('adapted',adapted)
if(adapted) {
  $('task').replaceChildren()
  for(const [id,en,cn] of [['rotate_knob','Turn the knob','五指转动旋钮'],['lift_kettle_lid','Lift the kettle lid','提放壶盖'],['lift_pot_lid','Lift the pot lid','三指提放锅盖'],...Object.entries(stationNames).map(([id,pair])=>[id,...pair])]){
    const option=new Option(en,id)
    option.dataset.zh=cn
    $('task').add(option)
  }
}
choose('robot','robot',adapted?'sharpa':'revo')
if ($('robot').value==='revo'&&params.get('variant')==='MX') $('robot').value='mx'
choose('task','task',adapted?'rotate_knob':'lift')
choose('mode','mode','touch')
const words=[...document.querySelectorAll('[data-zh]')].map(el=>[el,el.textContent])
function translate() {
  document.documentElement.lang=zh?'zh-CN':'en'
  for(const [el,en] of words)el.textContent=t(el.dataset.zh,en)
  $('back').href='../?lang='+lang
  const back=new URL('../play/',location.href)
  if(document.referrer) {
    const source=new URL(document.referrer)
    if(source.origin===back.origin && source.pathname===back.pathname) {
      for(const key of ['ui','arm','task']) {
        const v=source.searchParams.get(key)
        if(v && /^[\w-]{1,64}$/.test(v))back.searchParams.set(key,v)
      }
    }
  }
  back.searchParams.set('lang',lang)
  $('arms').href=back.href
  $('lang').textContent=t('EN','中文')
  $('dismiss').setAttribute('aria-label',t('关闭','Close'))
  $('preview').setAttribute('aria-label',t('预览 Skydive 提示词','Preview Skydive prompt'))
  $('curve').setAttribute('aria-label',t('手型曲线','Joint curve'))
  for (const [id,a,b] of [['robot','灵巧手','Hand'],['task','任务','Task'],['mode','反馈','Feedback'],
      ['angles','整组角度','Joint targets'],['seek','仿真时间','Time'],
      ['rate','速度','Speed'],['adjust','勾选关节联动','Adjust linked joints'],['grip','抓握比例','Grip percentage']]) {
    $(id).setAttribute('aria-label',t(a,b))
  }
}
translate()

let settings, worker, studio, editor, sensors, palms, forces, state, details, result, pending
let sessionId, historyLog, ready=false, working=false, dual=false, desk=false
let panel='both', strip, beforeAction, wrist
let playing=false, requested=false, cursor=0, lastTick=0, lastFrame=0, animation, toastTimer
const locked=()=>!ready||working||state?.busy||!!result||(!dual&&state?.score.outcome!=='running')
const terminal=()=>!dual&&state?.score.outcome!=='running'
const format=x=>(Math.abs(x)<.05?0:Number(x)).toFixed(1)
const elapsed=x=>(x/1000).toFixed(2)+' s'

function makeButton(caption,click,holder,style='') {
  const button=document.createElement('button')
  button.textContent=caption
  button.className=style
  button.onclick=click
  holder.append(button)
  return button
}
function active(btn,isOn) {
  btn.classList.toggle('on',isOn)
  btn.setAttribute('aria-pressed',String(isOn))
}
function toast(message) {
  clearTimeout(toastTimer)
  $('toast').hidden=false
  $('toast').textContent=message
  toastTimer=setTimeout(()=>{$('toast').hidden=true},3000)
}
function invalid(error) {
  const [key,n]=error.split(':')
  if(key==='range'&&n!==undefined) {
    const {j,g}=editor.rows[n]
    toast(editor.names[g]+' J'+j+t(' 的范围为 ',' range ')+details.ranges[n].join(' … ')+'°')
    return
  }
  const messages={
    reach:t('手腕超出可达范围。请缩小步长或改变方向。','Outside wrist range. Try a smaller step or a different direction.'),
    vector:t('请输入 '+details.joints.length+' 个角度，用空格或逗号分隔。','Enter '+details.joints.length+' angles separated by spaces or commas.'),
    range:t('动作超出范围。','Command outside limits.'),
    unchanged:t('手腕已在目标位置。','The wrist is at this target.'),
    closed:t('回合已结束。','This attempt is closed.')
  }
  toast(messages[key]||error)
}

function syncToolbar() {
  $('phase').className=''
  $('copy').disabled=$('preview').disabled=$('reset').disabled=!ready
  $('finish').hidden=dual||!!result
  $('finish').disabled=!ready||working
  $('export').hidden=!dual&&!result
  $('export').disabled=!ready||dual&&requested&&!playing
  $('joints').disabled=locked()
  if(wrist?.chooser)wrist.chooser.disabled=locked()
  if(wrist instanceof TacDive){
    $('command').disabled=!ready
    wrist.toolbar(locked())
  }else $('command').disabled=locked()
  if(wrist instanceof HandConsole)wrist.toolbar()
  document.body.classList.toggle('busy',working)
  document.body.classList.toggle('ended',!!result||terminal())
  $('goal').disabled=$('help').disabled=!ready
  if(!ready){ $('phase').textContent=t('加载中','Loading'); return }
  if(dual) {
    $('phase').textContent=t('传感演示','Sensor demo')
    $('steps').textContent='MuJoCo · '+settings.variant
    return
  }
  const success=state.score.achieved&&!working
  $('phase').classList.toggle('success',success)
  $('phase').classList.toggle('end',!success&&(!!result||terminal()))
  $('phase').textContent=result?result.score+' / 100':
    working?t('执行中','Moving'):success?t('已达标','Goal met'):
    state?.score?.outcome==='wrongKey'?t('按错键','Wrong key'):
    state?.score?.outcome==='wrongPad'?t('打错鼓垫','Wrong pad'):
    state?.score?.outcome==='spill'?t('提前洒出','Spilled early'):
    state?.score?.outcome==='miss'?t('敲击偏离','Missed strike'):
    state?.score?.outcome==='collision'?t('碰撞','Collision'):
    state?.score?.outcome==='tool_hit'?t('碰到装置','Tool hit stand'):
    state?.score?.outcome==='overload'?t('过载','Overload'):
    terminal()?t('物体掉落','Dropped'):t('就绪','Ready')
  $('steps').textContent=state.steps+t(' 次动作',state.steps===1?' action':' actions')+' · '+elapsed(state.ms)
}
function tab(view) {
  panel=selectView(view,settings,desk)
  if(!state)return
  if(panel!=='curve')updateSensors()
  if(panel!=='touch')editor?.draw()
}
function updateSensors() {
  if(!state.touch||settings.leftOnly)return
  forces(state.touch)
  if(settings.task==='gentle') {
    sensors[0].rows.forEach(({row},i)=>{
      const high=state.touch.force[i]>GENTLE_LIMIT_N
      row.classList.toggle('overLimit',high)
      $('forces').children[i].classList.toggle('overLimit',high)
    })
  }
  if(panel!=='curve') {
    sensors[0].update(state.touch)
    strip(state.touch.force,beforeAction)
    if(panel==='touch')palms[0]?.update(state.touch.pressure)
  }
}

function setGrip(p) {
  if (p!==null) $('grip').value=p
  $('gripValue').textContent=p===null?t('自定','Edit'):p+'%'
  for(const el of $('grips').children)active(el,Number(el.value)===p)
}

function send(action) {
  if(locked()||dual)return
  working=true
  beforeAction=state.touch?.force.slice()
  if(wrist instanceof Wrist&&wrist.hand&&action.type!=='wait')action={...action,hand:wrist.hand}
  pending=action
  syncToolbar()
  worker.postMessage({type:'act',action})
}
function connectWrist() {
  wrist?.dispose()
  const change=id=>{
    params.set('wrist',id)
    $('source').textContent=note(settings)
    updateLink()
  }
  const Driver=adapted&&settings.wrist==='workbench'?HandConsole:adapted&&settings.wrist==='direct'?DirectControl:adapted&&settings.wrist==='tacdive'?TacDive:adapted&&settings.wrist==='dock'?Dock:Wrist
  const onHand=()=>{
    const active=wrist.hand==='left'?state.left:state
    wrist.sync(state,true)
    editor.set(active.target,active.measured)
    setGrip(null)
  }
  wrist=new Driver({studio,settings,details,locked,toast,send,change,t,read:()=>state,onHand})
  if(adapted)dockOption(settings,id=>{
    if(locked())return
    if(id.endsWith('-pair')!==!!settings.team||id.endsWith('-left')!==!!settings.leftOnly){
      const reset=()=>{
        $('dialog').close()
        params.set('wrist',id)
        start('hands')
      }
      if(state.steps&&!result){
        $('wristUI').value=wristId(settings)
        dialog(t('切换操作方式？','Change hand setup?'),t('更换单手或双手布局会重新开始任务。','Changing the hand layout restarts this task.'),
          [[t('重新开始','Restart'),reset],[t('取消','Cancel'),()=>$('dialog').close()]])
      }else reset()
      return
    }
    settings.wrist=id.replace(/-(pair|left)$/,'')
    change(id)
    connectWrist()
    studio.size()
    wrist.sync(state,true)
  },t)
}
function buildControls() {
  const canSense=settings.mode==='touch'&&!settings.leftOnly
  $('liveMap').hidden=!canSense||settings.robot==='sharpa'
  if(canSense) {
    sensors.push(new Sensors($('liveSensors'),settings))
    if(details.map) {
      palms.push(new Palm($('liveMap'),details.map,1,zh))
      $('mapLabel').textContent=settings.variant+' · '+details.map.at(-1).stop
    }
    strip=feedbackStrip(sensors[0].rows)
    forces=forceCells($('forces'),zh)
  }
  editor=new Editor(details,settings,send,invalid,locked)
  tab(params.get('view'))
  if(desk)connectWrist()
  $('grips').replaceChildren()
  for(const percent of [0,50,80,100])
    makeButton(percent+'%',()=>send({type:'grip',percent}),$('grips')).value=percent
  setGrip(0)
}
function buildProbes() {
  for (let i=0;i<2;i++) {
    const side=i?'right':'left',holder=$(side+'Map')
    sensors.push(new Sensors($(side+'Side'),settings,i))
    palms.push(new Palm(holder,details.map[i],i,zh))
    holder.querySelector('header').textContent=(i?t('右手','Right hand'):t('左手','Left hand'))+' · '+settings.variant
  }
  $('stops').replaceChildren()
  let start=0
  for(const [key,travel,press] of [...phases,['release',0,1.8]]) {
    const target=start+travel+Math.min(press*.5,1.75)
    const btn=makeButton(phaseNames[key][zh?0:1],()=>{setPlaying(false);seek(target)},$('stops'))
    btn.value=key
    start+=travel+press
  }
}
function cameraButtons() {
  const names=dual?t(['掌心','斜视'],['Palm','Oblique']):desk?
    t(['斜视','俯视','侧面','全景'],['Oblique','Top','Side','Wide']):
    t(['斜视','掌心','侧面'],['Oblique','Palm','Side'])
  const holder=$('camera')
  holder.replaceChildren()
  names.forEach((name,i)=>{
    const btn=makeButton(name,()=>{
      studio.view(i)
      for(const other of holder.children)active(other,other===btn)
    },holder)
    active(btn,i===(studio.viewIndex||0))
  })
}
function updateProbe() {
  const {hands,time}=state
  $('seek').value=time
  $('time').textContent=time.toFixed(2)+' / 41 s'
  const loads=hands.flatMap(h=>h.loads)
  const count=loads.filter(x=>x>.0001).length
  $('probeStatus').innerHTML=t('接触探针 ','In contact ')+'<b>'+count+' / 10</b> · '+
    t('最大载荷 ','Max load ')+Math.max(...loads).toFixed(2)+' N'
  for(const node of $('stops').children)active(node,node.value===hands[0].key)
  hands.forEach((data,i)=>{
    sensors[i].update(data)
    palms[i].update(data.pressure)
  })
}

function record(action) {
  const {steps,ms,score,target,measured,offset,distance,touch}=state
  const entry={steps,ms,action,score,offset_mm:offset,rotation_deg:state.rotation,wrist_measured_mm:state.wrist_mm,
    wrist_ui:wristId(settings),targets_deg:target,measured_deg:measured,span_mm:distance}
  if(state.left)entry.left={offset_mm:state.left.offset,rotation_deg:state.left.rotation,
    wrist_measured_mm:state.left.wrist_mm,targets_deg:state.left.target,measured_deg:state.left.measured}
  if(touch?.digitLoad)entry.digit_load_N=touch.digitLoad
  if(touch?.leftLoad)entry.left_digit_load_N=touch.leftLoad
  if(touch) Object.assign(entry,{force_N:touch.force,non_tip_N:touch.nonTip,peak_N:touch.peak,wrench:touch.axes})
  historyLog.push(entry)
}
function update(snapshot) {
  state=snapshot
  studio.update(state)
  if(dual){updateProbe();return}
  if (settings.mode==='touch')updateSensors()
  const {score,busy}=state
  if(!desk) $('dist').textContent=format(state.distance)
  else {
    const dial=settings.task==='rotate_knob'
    const stapler=settings.task==='open_stapler',hinge=stapler||settings.task==='coffee_handle_turn'
    $('objectZ').innerHTML=hinge?(stapler?t('上盖 ','Lid '):t('手柄 ','Handle '))+'<b>'+format(score.angle)+'°</b>':
      dial?t('旋钮 ','Dial ')+'<b>'+format(score.angle)+'°</b> / 35°':
      t('提起 ','Lift ')+'<b>'+format(Math.max(0,score.height))+'</b> mm'
    const show=['nest','insert'].includes(settings.task)
    const load=adapted&&state.touch?.digitLoad
    $('delta').hidden=!show&&!load
    if(load) {
      $('delta').textContent=t('接触手指 ','Loaded digits ')+load.filter(f=>f>=.05).length+' / 5'
      $('delta').title=t('各指与物体接触力，拇指到小指（N）','Object contact per digit, thumb to little finger (N)')+' · '+load.map(x=>x.toFixed(2)).join(' / ')
    } else $('delta').removeAttribute('title')
    if(show) $('delta').innerHTML='ΔX <b>'+format(score.offset[0])+'</b>  ΔY <b>'+format(score.offset[1])+'</b>'
    const phase={grasp:hinge?t('握稳把手','Hold grip'):dial?t('五指抓握','Grip with five fingers'):t('提起 60 mm','Lift 60 mm'),
      open:t('掀开 ≥23°','Open ≥23°'),rotate:t('转至 30°','Turn to 30°'),
      close:t('轻轻合上','Close gently'),return:t('回到 0°','Return to 0°'),
      turn:t('逆时针旋转','Turn CCW'),lower:t('放回壶盖','Lower lid'),release:t('松手','Release'),withdraw:t('撤离 50 mm','Withdraw 50 mm')}
    if(settings.task==='lift_pot_lid'){
      phase.grasp=t('三指各 ≥1.95 N','Three tips ≥1.95 N each')
      phase.raise=t('提起 ≥45 mm','Lift ≥45 mm')
      phase.lower=t('放回锅盖','Lower lid')
      phase.unpinch=t('松手并等待 1 秒','Release and wait 1 s')
      if(state.touch?.lidLoad){
        $('delta').textContent=t('拇 / 食 / 中 ','Thumb / index / middle ')+state.touch.lidLoad.map(f=>f.toFixed(2)).join(' / ')+' N'
        $('delta').title=t('三根指尖与锅盖之间的合力','Resultant force on the lid per fingertip')
      }
    }
    if(settings.task==='type_text'||settings.task==='dj_turntable'){
      $('delta').hidden=false
      if(settings.task==='type_text'){
        $('objectZ').textContent=(score.text||'')+(score.achieved?'':'▏')+' / '+targetText
        $('delta').textContent=score.modifier?t('Shift 已按下','Shift down'):t('Shift 已松开','Shift up')
        const next=targetText[score.text?.length||0]
        phase.type=score.outcome==='wrongKey'?t('按错键','Wrong key'):next?t('下一个 ','Next ')+next:t('松开所有键','Release all keys')
      }else{
        const beat=score.beats||0,stroke=state.touch?.strokes
        $('objectZ').textContent=t('节拍 ','Beat ')+beat+' / '+pattern.length
        $('delta').textContent=pattern.map((n,i)=>i===beat?'['+n+']':n).join(' ')
        phase.beat=score.outcome==='wrongPad'?t('鼓垫错误','Wrong pad'):
          stroke===3?t('敲击 ','Strike ')+pattern[beat]:stroke===1?t('顺时针搓碟','Scratch CW'):
          stroke===2?t('逆时针搓碟','Scratch CCW'):t('来回搓碟','Scratch both ways')
      }
    }else if(settings.task==='install_dimm_power_on'){
      const power=score.phase==='power'||score.phase==='fan'
      $('delta').hidden=false
      $('delta').textContent=power?t('风扇 ','Fan ')+format(score.speed)+' rad/s':
        'ΔXYZ '+score.offset.map(format).join(' ')+' mm'
      $('objectZ').textContent=power?t('按键行程 ','Switch ')+format(score.travel)+' mm':
        'DIMM · '+format(score.angle)+'°'
      Object.assign(phase,{lift:t('两端夹住并提起','Pinch both ends and lift'),seat:t('竖直插到底','Press straight into socket'),
        unload:t('松手，等 0.5 秒','Release and wait 0.5 s'),power:t('右食指按电源键','Press with right index'),
        fan:t('松开，等待风扇转稳','Release and let fan spin up')})
    }else if(settings.task==='double_dice_reorient'){
      const [l,r]=score.tilt.map(format)
      $('objectZ').textContent=t('左 2','L 2')+' · '+l+'°   '+t('右 5','R 5')+' · '+r+'°'
      $('delta').hidden=false
      $('delta').textContent=t('提起 ','Lift ')+format(Math.max(0,score.height))+' mm'
      if(state.touch?.diceLoad){
        const rows=state.touch.diceLoad
        $('delta').textContent+=' · '+rows.map((forces,i)=>(i?'R ':'L ')+forces.filter(f=>f>.05).length+'/3').join('  ')
        $('delta').title=t('拇指、食指、中指指尖力','Thumb, index and middle fingertip forces')+' (N) · '+rows.map(f=>f.map(format).join(' / ')).join(' · ')
      }
      phase.grasp=t('每手两指握稳','Grip with two tips per hand')
      phase.turn=t('橙色点朝上','Orange pips up')
      phase.hold=t('保持 0.25 秒','Hold 0.25 s')
    }else if(adapted&&score.offset){
      const drill=settings.task==='power_drill',pipette=settings.task==='insert_pipette'
      const pan=settings.task==='pan_to_stove'&&!settings.team
      const pen=settings.task==='insert_pen'||pipette||drill||pan
      if(score.phase!=='grasp')$('objectZ').innerHTML=t('深度 ','Depth ')+'<b>'+format(score.depth)+'</b> mm'
      $('delta').hidden=false
      $('delta').textContent='ΔX '+format(score.offset[0])+(pen?'  ΔY ':'  ΔZ ')+format(score.offset[1])+' mm'
      phase.grasp=pen?t('提起 >65 mm','Lift >65 mm'):t('提起 >25 mm','Lift >25 mm')
      phase.align=t('移至筒口上方','Align above rim')
      phase.insert=t('插入并停稳','Insert and hold')
      phase.release=t('松手并等待','Release and settle')
      if(['tray_carry','lift_carton','carry_dutch_oven'].includes(settings.task)||(settings.team&&settings.task==='pan_to_stove')){
        const left=state.touch?.leftLoad, count=a=>a.filter(v=>v>=.05).length
        $('objectZ').textContent=t('提起 ','Lift ')+format(Math.max(0,score.height))+' mm · '+format(score.angle)+'°'
        $('delta').textContent='ΔXY '+score.offset.map(Math.round).join(' ')+' mm'+(left?' · '+t('左','L')+count(left)+' '+t('右','R')+count(load):'')
        if(left)$('delta').title=t('各指接触力（N） 左 / 右','Digit contact (N), left / right')+' · '+[left,load].map(a=>a.map(v=>v.toFixed(2)).join(' ')).join(' / ')
        phase.grasp=t('双手提起 ≥75 mm','Lift both ≥75 mm')
        phase.carry=t('对齐框心 ≤19 mm','Center within 19 mm')
        phase.lower=t('平稳放下','Set down level')
        phase.release=t('松开双手','Release both')
      }
      if(score.which){
        const stacking=settings.task==='stack_blocks',cooking=settings.task==='kitchen'
        const label={cube:t('方块','Cube'),cylinder:t('圆柱','Cylinder'),potato:t('土豆','Potato'),
          meat1:t('肉块 1','Meat 1'),meat2:t('肉块 2','Meat 2'),can:t('易拉罐','Can'),milk:t('牛奶','Milk'),snacks:t('零食','Snacks'),mug:t('马克杯','Mug'),
          goblet:t('高脚杯','Goblet'),salt:t('盐','Salt'),pepper:t('胡椒','Pepper')}
        const vec=v=>v.map(Math.round).join(' ')
        $('objectZ').textContent=(score.slot+1)+'/'+score.overall.length+' '+label[score.which]+' · XYZ '+vec(score.from)
        $('delta').textContent='ΔXYZ '+vec(score.offset)+' mm'
        const lift=stacking?60:cooking?110:45
        phase.grasp=t('提起 >','Lift >')+lift+' mm'
        if(score.expectedHand){
          const who={left:t('左手','Left'),right:t('右手','Right'),both:t('双手','Both')}[score.expectedHand]
          $('objectZ').textContent=who+' · '+$('objectZ').textContent
        }
        phase.carry=t('移至落点上方','Center above goal')
        phase.seat=stacking?t('降低至间隙 <37 mm','Lower to gap <37 mm'):cooking?t('降至碗底上方 46 mm 内','Lower to <46 mm'):settings.task==='pack_groceries'?t('降至篮底上方 46 mm 内','Lower to <46 mm'):t('轻放到圈内','Set down on ring')
        phase.release=t('松手并停稳','Release and settle')
      }
      if(settings.task==='pour_can'||settings.task==='kettle_pour'){
        const kettle=settings.task==='kettle_pour',returning=['restore','release'].includes(score.phase)
        const total=kettle?32:64
        const n=score.phase==='release'?score.steady:score.collected
        $('delta').textContent=(returning?t('原位 ','Home '):'')+'ΔX '+format(score.offset[0])+'  ΔY '+format(score.offset[1])+' mm'
        if(score.phase!=='grasp')$('objectZ').textContent=(score.phase==='release'?t('稳定 ','Settled '):t('接住 ','Inside '))+
          (n||0)+' / '+total+' · '+(score.phase==='release'?(score.held/1000).toFixed(2)+' / 1 s':format(score.angle)+'°')
        phase.grasp=t('提起 >75 mm','Lift >75 mm')
        phase.pour=t('倾倒 ≥','Pour ≥')+(kettle?26:52)
        phase.restore=t('扶正放回','Return upright')
        phase.release=t('松手静置 1 秒','Release and wait 1 s')
      }
      if(settings.task==='hammer'){
        $('delta').textContent='ΔX '+format(score.offset[0])+'  ΔY '+format(score.offset[1])+' mm'
        if(score.phase!=='grasp')$('objectZ').textContent=t('钉入 ','Driven ')+format(score.travel||0)+' / 70 mm · '+t('间隙 ','Gap ')+format(-score.depth)+' mm'
        phase.grasp=t('举锤 >150 mm','Lift >150 mm')
        phase.strike=t('对准并下击','Aim and strike')
        phase.raise=t('抬起 >45 mm','Raise >45 mm')
      }
      if(settings.task==='cup_hang'){
        const [x,y,z]=score.offset
        $('delta').textContent=score.phase==='release'?t('架偏移 ','Rack drift ')+format(score.drift||0)+' mm':
          'ΔX '+format(x)+'  ΔY '+format(y)+'  ΔZ '+format(z||0)+' mm'
        if(score.phase!=='grasp')$('objectZ').textContent=score.phase==='release'?
          t('撤离 ','Clear ')+format(score.clearance)+' mm · '+(score.held/1000).toFixed(2)+' / 5 s':
          t('深度 ','Depth ')+format(score.depth)+' mm · '+t('偏角 ','Off axis ')+format(score.angle)+'°'
        phase.grasp=t('提杯 >70 mm','Lift >70 mm')
        phase.align=t('杯口朝架尖','Align with tip')
        phase.insert=t('挂入 ≥50 mm','Slide on ≥50 mm')
        phase.release=t('松手撤离并等 5 秒','Release, clear, wait 5 s')
      }
      if(pan){
        if(score.phase!=='grasp')$('objectZ').textContent=t('间隙 ','Gap ')+format(-score.depth)+' mm · '+format(score.angle)+'°'
        phase.grasp=t('提起 >50 mm','Lift >50 mm')
        phase.carry=t('对准炉心','Center over stove')
        phase.seat=t('轻放锅底','Set down gently')
      }
      if(pipette||drill){
        if(score.phase!=='grasp'){
          const restoring=drill&&['restore','release'].includes(score.phase)
          const label=restoring?t('高度 ','Lift '):drill?t('间距 ','Gap '):t('深度 ','Depth ')
          const value=restoring?score.height:drill?-score.depth:score.depth
          $('objectZ').textContent=label+format(value)+' mm · '+format(score.angle)+'°'
        }
        phase.grasp=drill?t('提起 >45 mm','Lift >45 mm'):t('三指提起 >35 mm','Lift >35 mm')
        phase.tilt=t('扶正至 <6°','Tilt to <6°')
        phase.aim=t('悬停 50 mm','Hover at 50 mm')
        phase.restore=t('立回原处','Set upright at home')
        phase.release=t('松手并撤离 >50 mm','Release and withdraw >50 mm')
      }
    }
    $('hold').textContent=adapted?(score.achieved?t('完成','Done'):phase[score.phase]):
      t('稳定 ','Stable ')+(score.held/1000).toFixed(2)+' / '+score.required/1000+' s'
    $('fill').style.transform='scaleX('+Math.min(1,score.held/score.required)+')'
  }
  if(!busy) {
    working=false
    const active=wrist instanceof Wrist&&wrist.hand==='left'?state.left:state
    editor.set(active.target,active.measured)
    if(pending) {
      if(pending.type==='grip')setGrip(pending.percent)
      if(pending.type==='angles')setGrip(null)
      record(pending)
      pending=null
    }
    syncToolbar()
  }
  wrist?.sync(state,!busy)
}

function updateLink() {
  if(!ready)return
  const next=address()
  if(next!==location.href)history.replaceState(null,'',next)
  $('lang').href=address(zh?'en':'zh')
}
function freeze(side) {
  if(!ready || working)return
  if(!dual)return {data:state.touch,time:elapsed(state.ms)}
  cursor=state.time
  setPlaying(false)
  return {data:state.hands[side],time:state.time.toFixed(2)+' s'}
}

function setPlaying(on) {
  playing=on
  $('play').textContent=on?t('暂停','Pause'):t('播放','Play')
  cancelAnimationFrame(animation)
  if(dual){
    if(ready)$('export').disabled=!playing&&requested
    updateLink()
  }
  if(on) {
    if(cursor>=duration)cursor=0
    lastTick=performance.now()
    animation=requestAnimationFrame(animate)
  }
}
function seek(time) {
  cursor=time
  if(requested||!ready||!dual)return
  requested=true
  if(!playing)$('export').disabled=true
  worker.postMessage({type:'seek',time})
}
function animate(now) {
  if(!playing)return
  const dt=document.hidden?0:Math.min(.1,(now-lastTick)/1000)
  lastTick=now
  cursor=Math.min(duration,cursor+dt*Number($('rate').value))
  if(!requested && (now-lastFrame>=1000/30 || cursor>=duration)) {
    seek(cursor)
    lastFrame=now
  }
  if(cursor>=duration){setPlaying(false);return}
  animation=requestAnimationFrame(animate)
}

function address(language=lang) {
  const uri=new URL('./',location.href)
  uri.search=new URLSearchParams({lang:language,robot:$('robot').value,task:$('task').value,mode:$('mode').value})
  if(adapted)uri.searchParams.set('suite','revobench')
  if(desk&&settings.wrist)uri.searchParams.set('wrist',wristId(settings))
  if(dual && !playing)uri.searchParams.set('time',String(Number(cursor.toFixed(5))))
  if(!dual && settings.mode==='touch')uri.searchParams.set('view',panel)
  return uri.href
}

function buildPanels() {
  if(dual)buildProbes()
  else buildControls()
  if(sensors.length)addInspectors(sensors,palms,freeze,title=>{
    dialog(title,'')
    return $('content')
  },t)
  cameraButtons()
}

function switchLanguage(event) {
  if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||!ready)return
  event.preventDefault()
  if(working){toast(t('动作结束后再切换语言。','Finish the movement before switching languages.'));return}
  const linked=editor?.selected, draft=$('angles').value
  const grip=$('gripValue').textContent.endsWith('%')?Number($('grip').value):null
  params.set('view',panel)
  zh=!zh
  settings.zh=zh
  lang=t('zh','en')
  translate()
  document.title=handName(settings)+' · '+$('task').selectedOptions[0].textContent+' · RoboUI'
  $('goal').textContent=goal(settings)
  $('source').textContent=note(settings)
  wrist?.dispose()
  wrist=null
  editor?.dispose()
  sensors=[];palms=[]
  buildPanels()
  if(dual) {
    $('play').textContent=playing?t('暂停','Pause'):t('播放','Play')
  } else {
    editor.selected=linked
    editor.refreshSelection()
    setGrip(grip)
  }
  update(state)
  if(!dual)$('angles').value=draft
  syncToolbar()
  updateLink()
}

async function start(change) {
  const idleRig=ready&&!working&&!dual&&settings
  ready=false
  setPlaying(false)
  wrist?.dispose()
  wrist=null
  editor?.dispose()
  studio?.dispose()
  editor=studio=pending=state=result=null
  historyLog=[];sensors=[];palms=[]
  ready=working=requested=false
  beforeAction=strip=null
  $('live').hidden=true
  $('bodyCard').append($('live'))
  cursor=lastFrame=0
  if($('task').value==='probes'&&$('robot').value==='sharpa') {
    if(change==='robot')$('task').value='lift'
    else $('robot').value='revo'
  }
  const model=$('robot').value
  dual=$('task').value==='probes'
  desk=!dual&&$('task').value!=='pose'
  if(dual)$('mode').value='touch'
  settings={robot:model==='sharpa'?'sharpa':'revo',variant:model==='mx'?'MX':'MT',
    task:$('task').value,mode:$('mode').value,zh,wrist:params.get('wrist')||'jog'}
  if(adapted){
    settings.canTeam=teamTasks.includes(settings.task)
    settings.canLeft=leftTasks.includes(settings.task)
  }
  const handSetup=/^(dock|tacdive|direct|workbench)-(left|pair)$/.exec(settings.wrist)
  if(handSetup){
    settings.leftOnly=!!settings.canLeft&&handSetup[2]==='left'
    settings.team=!!settings.canTeam&&handSetup[2]==='pair'
    settings.wrist=adapted?handSetup[1]:'jog'
    params.set('wrist',wristId(settings))
  }
  const reuse=idleRig&&!dual&&idleRig.robot===settings.robot&&!!idleRig.team===!!settings.team&&
    !!idleRig.leftOnly===!!settings.leftOnly&&
    (adapted?idleRig.task===settings.task:(idleRig.task==='insert')===(settings.task==='insert'))
  if(!reuse)worker?.terminate()
  sessionId=crypto.randomUUID()
  if(adapted)settings.depthPicks=[]
  // Remove the previous episode's readouts before entering vision-only mode.
  for(const key of ['liveSensors','leftSide','rightSide','forces'])$(key).replaceChildren()
  for(const key of ['leftMap','rightMap','liveMap']) {
    const map=$(key),canvas=map.querySelector('canvas')
    canvas.replaceWith(document.createElement('canvas'))
    map.querySelector('output').replaceChildren()
  }
  $('mapLabel').textContent=''
  document.body.classList.toggle('pose',!desk&&!dual)
  document.body.classList.toggle('probes',dual)
  $('modeLabel').hidden=dual
  $('goal').textContent=goal(settings)
  $('steps').textContent=''
  $('source').textContent=note(settings)
  for(const id of ['leftSide','rightSide','playback','probeStatus'])$(id).hidden=!dual
  for(const id of ['joints','workspace'])$(id).hidden=dual
  $('motion').hidden=$('progress').hidden=!desk
  $('distance').hidden=dual||desk
  $('still').hidden=desk
  $('mini').hidden=true
  $('load').hidden=false
  $('main').hidden=true
  $('retry').hidden=true
  $('load').querySelector('.spinner').hidden=false
  $('load').querySelector('b').textContent=t('正在载入 ','Loading ')+handName(settings)
  $('loadInfo').textContent='MuJoCo · WebAssembly'
  syncToolbar()
  document.title=handName(settings)+' · '+$('task').selectedOptions[0].textContent+' · RoboUI'
  if(!reuse)worker=new Worker(new URL('./worker.js?v=35',import.meta.url),{type:'module'})
  const activeWorker=worker
  function failure(message) {
    if(worker!==activeWorker)return
    ready=false
    setPlaying(false)
    worker.terminate()
    $('main').hidden=true
    $('load').hidden=false
    $('load').querySelector('.spinner').hidden=true
    $('load').querySelector('b').textContent=t('仿真无法启动，请重试。','Could not start the simulation. Try again.')
    $('loadInfo').textContent=message
    $('retry').hidden=false
    syncToolbar()
  }
  worker.onerror=e=>failure(e.message)
  worker.onmessage=async({data})=>{
    if(activeWorker!==worker)return
    try {
      if(data.type==='ready') {
        details=data.details
        const scene=studio=new Studio($('stage'),settings,details)
        await scene.load()
        if(activeWorker!==worker)return
        buildPanels()
        ready=true
        $('main').hidden=false
        $('load').hidden=true
        studio.size()
        update(data.state)
        if(!dual)record({type:'reset'})
        syncToolbar()
        updateLink()
        if(dual) {
          const startTime=Math.min(duration,Math.max(0,Number(params.get('time'))||0))
          if(startTime)seek(startTime)
          setPlaying(!matchMedia('(prefers-reduced-motion: reduce)').matches && !params.has('time'))
        }
      }
      if(data.type==='frame') {
        requested=false
        if(dual && !playing && Math.abs(cursor-data.state.time)>1/480+.00001)seek(cursor)
        else {
          update(data.state)
          if(dual&&!playing) {
            $('export').disabled=false
            cursor=state.time
            updateLink()
          }
        }
      }
      if(data.type==='result') {
        result=data.result
        working=false
        syncToolbar()
        showResult()
      }
      if(data.type==='error') {
        if(data.fatal)failure(data.error)
        else {pending=null;working=false;wrist?.reject();syncToolbar();invalid(data.error)}
      }
    } catch(e) { console.error(e);failure(e.message) }
  }
  worker.postMessage({type:reuse?'reset':'start',...settings})
}

function dialog(title,text,options=[],editable=false) {
  if(wrist instanceof HandConsole||wrist instanceof Dock||wrist instanceof DirectControl||wrist instanceof TacDive)wrist.cancel()
  const d=$('dialog'),body=$('content')
  $('title').textContent=title
  body.textContent=''
  if(editable) {
    const area=document.createElement('textarea')
    area.readOnly=true
    area.value=text
    area.setAttribute('aria-label','Prompt')
    body.append(area)
  } else body.textContent=text
  $('actions').replaceChildren()
  for(const [name,run] of options)makeButton(name,run,$('actions'),'primaryBtn')
  if(!d.open)d.showModal()
  if(editable)body.firstChild.select()
}
function showResult() {
  dialog(result.score?t('任务成功 · 100 / 100','Goal met · 100 / 100'):
    result.outcome==='wrongKey'?t('输入与目标不符 · 0 / 100','Typed text did not match · 0 / 100'):
    result.outcome==='wrongPad'?t('鼓垫次序不符 · 0 / 100','Pads struck out of order · 0 / 100'):
    result.outcome==='spill'?t('容器提起前已经洒出 · 0 / 100','Grains left the vessel before the lift · 0 / 100'):
    result.outcome==='miss'?t('钉子在正确敲击前发生了移动 · 0 / 100','Nail moved before a valid strike · 0 / 100'):
    result.outcome==='collision'?t('手或机械臂碰到装置或桌面 · 0 / 100','Hand or arm hit the stand or table · 0 / 100'):
    result.outcome==='tool_hit'?t('工具碰到装置 · 0 / 100','Tool touched the stand or board · 0 / 100'):
    result.outcome==='overload'?t('接触力超过 20 N · 0 / 100','Tool contact exceeded 20 N · 0 / 100'):
    result.outcome==='dropped'?t('物体掉落 · 0 / 100','Object dropped · 0 / 100'):t('未达标 · 0 / 100','Goal missed · 0 / 100'),
    [handName(settings)+' · '+$('task').selectedOptions[0].textContent,goal(settings),
      $('steps').textContent+' · '+(desk?$('objectZ').textContent:t('指距 ','Span ')+format(state.distance)+' mm'),
      adapted?t('RevoBench 换手改编 · 由 RoboUI 本地规则判定。','RevoBench adaptation · scored by RoboUI.'):
        t('成绩由本页练习规则判定。','Scored by the rules of this browser exercise.')].join('\n\n'),
    [[t('再试一次','Try again'),()=>{$('dialog').close();start()}],[t('下载 JSON','Save JSON'),save]])
}
function showGuide() {
  dialog(handName(settings),[goal(settings),...controlText(settings,details),note(settings)].join('\n\n'),
    [[t('明白了','Got it'),()=>$('dialog').close()]])
  const link=document.createElement('a')
  link.href='credits.txt'
  link.textContent=t('来源与许可','Credits')
  $('actions').prepend(link)
}
function promptPreview() {
  dialog('Skydive · '+handName(settings),promptText(settings,details),
    [[t('复制 Prompt','Copy prompt'),copyPrompt]],true)
}
async function copyPrompt() {
  try {
    await navigator.clipboard.writeText(promptText(settings,details))
    if($('dialog').open)$('dialog').close()
    toast(t('已复制当前任务的 Prompt','Task prompt copied'))
  } catch {
    promptPreview()
  }
}
function save() {
  if(dual)freeze(0)
  const meta={schema:'roboui.hands.v1',session_id:sessionId,simulator:'MuJoCo '+details.version,
    robot_id:$('robot').value,hand:handName(settings),case_url:address(),task:settings.task,feedback:settings.mode,lang,
    ...(adapted?{suite:'revobench',protocol:settings.team?'roboui-bimanual-v1':settings.leftOnly?'roboui-left-v1':'roboui-adaptation-v1',official:false}:{}),
    wrist_ui:desk?wristId(settings):null,
    ...(settings.leftOnly?{active_hand:'left'}:{}),
    ...(adapted&&(settings.wrist==='dock'||settings.wrist==='tacdive'||settings.depthPicks.length)?{surface_picks:settings.depthPicks}:{}),
    case_id:dual?null:[$('robot').value,settings.task,settings.mode,...(settings.team||settings.leftOnly||adapted&&['tacdive','direct','workbench'].includes(settings.wrist)?[wristId(settings)]:[])].join('__'),
    goal:goal(settings),description:note(settings),wrench_axes:['Fx_N','Fy_N','Fz_N','Tx_Nmm','Ty_Nmm','Tz_Nmm'],
    digits:['thumb','index','middle','ring','little']}
  if(settings.mode==='touch') {
    meta.units={force:'N, fingertip normal load',axes:'local link wrench',p:'local contact point, m',
      f:'local contact force, N',depth:'mm',peak:'N',speed:'mm/s'}
    if(settings.leftOnly){
      meta.units.digit_load_N='N, object contact per left finger, thumb to little'
    }else if(settings.robot==='revo') {
      meta.optics='Estimated from contact overlap and an effective 5 N/mm spring with a 3 mm local load kernel. Display capped at 4 mm.'
      Object.assign(meta.units,{pressure:'diffused, unitless',raw_pressure:'normalized sample before diffusion',
        markers_xy_dx_dy_px:'estimated image-plane displacements in px at 1x, displayed at 4x',
        depth_um:'estimated indentation in micrometers, row-major',xy:'open hand projection in mm'})
      meta.regions=details.map
    }
  }
  const channels=(sample,i)=>{
    if(!sample||settings.leftOnly)return sample
    sensors[i].update(sample)
    return {...sample,optical_estimate:sensors[i].estimates()}
  }
  if(dual)Object.assign(meta.units,{xyz:'world m',target:'world m',applied:'world N',loads:'probe normal N'})
  const data=dual?
    {...meta,kind:'sweep_sample',time_s:state.time,side_order:['left','right'],hands:state.hands.map(channels)}:
    {...meta,kind:'attempt',result,joints:details.joints,limits_deg:details.ranges,actions:historyLog.slice(1),
      initial:historyLog[0],final_touch:channels(state.touch,0)}
  const json=JSON.stringify(data,(_,x)=>ArrayBuffer.isView(x)?Array.from(x):x,2)
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([json],{type:'application/json'}))
  a.download='RoboUI-'+$('robot').value+'-'+settings.task+'-'+sessionId.slice(0,8)+'.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}

for (const name of ['task','robot','mode'])$(name).onchange=()=>{params.delete('time');params.delete('view');start(name)}
wireViews(view=>{
  tab(view)
  params.set('view',panel)
  updateLink()
})
$('grip').oninput=()=>setGrip(Number($('grip').value))
$('grip').onchange=()=>send({type:'grip',percent:Number($('grip').value)})
$('pause').onclick=$('still').onclick=()=>send({type:'wait'})
$('seek').oninput=()=>{if(playing)setPlaying(false);seek(Number($('seek').value))}
$('play').onclick=()=>playing?freeze(0):setPlaying(true)
$('reset').onclick=$('retry').onclick=()=>{params.delete('time');params.set('view',panel);start()}
$('finish').onclick=()=>{
  if(!ready||working||dual||result)return
  if(wrist instanceof HandConsole||wrist instanceof Dock||wrist instanceof DirectControl||wrist instanceof TacDive)wrist.cancel()
  working=true
  syncToolbar()
  worker.postMessage({type:'finish'})
}
$('lang').onclick=switchLanguage
$('copy').onclick=copyPrompt
$('preview').onclick=promptPreview
$('dismiss').onclick=()=>$('dialog').close()
$('goal').onclick=$('help').onclick=showGuide
$('export').onclick=save
start()
