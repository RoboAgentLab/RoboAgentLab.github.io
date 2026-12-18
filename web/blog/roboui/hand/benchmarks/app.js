import { decks } from './dex-controls.js'
import { DexPanel,deckOptions } from './dex-panel.js'
import { asset } from '../math.js'
import { Editor } from '../editor.js?v=9'
import { Wrist } from '../wrist.js?v=8'
import { selectView,wireViews } from '../panels.js'
import { JointWrist } from './joint-wrist.js'
import { suites,goalText } from './catalog.js?v=8'
import { rangeDegrees } from './engine.js?v=9'
import { TaskScene } from './scene.js?v=9'
import { Readings,scorer,button,node } from './readings.js?v=8'
import { description,guide } from './prompts.js?v=9'

const $=id=>document.getElementById(id)
const query=new URLSearchParams(location.search)
const zh=/^zh/i.test(query.get('lang')), t=(ch,en)=>zh?ch:en
const suite=query.get('suite'), def=suites[suite]
const id=Object.hasOwn(def.tasks,query.get('task'))?query.get('task'):Object.keys(def.tasks)[0]
const settings={zh,task:id,robot:suite,mode:query.get('mode')==='vision'?'vision':'touch',
  wrist:query.get('wrist')||'',wristStep:20,view:query.get('view')||'both',side:2,steps:1}
let cfg,editor,wrist,worker,studio,sensors,details,judge,frame,ready=false,session,log,trace,pending,grade,busy=false,baseline
const locked=()=>!ready||busy||!!grade||frame?.ended
const piano=suite==='bench2dex', dex=suite==='dexjoco'
const dual=piano||(dex&&id.startsWith('bimanual_'))
const side=()=>Math.min(settings.side,cfg.hands.length-1)
const hand=()=>frame.hands[side()]
const url=()=>{
  const q=new URLSearchParams({lang:t('zh','en'),suite,task:id,mode:settings.mode,view:settings.view,wrist:settings.wrist})
  if(dual)q.set('side',['left','right','both'][settings.side])
  if(!piano)q.set('steps',settings.steps)
  return q
}
function address() {
  const params=url()
  history.replaceState(null,'','?'+params)
  params.set('lang',t('en','zh'))
  $('lang').href='?'+params
}
function cases(id,val,rows) {
  const select=$(id)
  select.replaceChildren(...rows.map(([key,name])=>new Option(name,key)))
  select.value=val
  return select
}
let toastTimer
function toast(message) {
  clearTimeout(toastTimer)
  $('toast').hidden=false
  $('toast').textContent=message
  toastTimer=setTimeout(()=>$('toast').hidden=true,3400)
}
function modal(title,body,buttons=[],copy=false) {
  $('title').textContent=title
  const content=$('content'), actions=$('actions')
  content.replaceChildren()
  if(copy) {
    const area=node(content,'textarea')
    area.readOnly=true
    area.setAttribute('aria-label','Prompt')
    area.value=body
  } else content.textContent=body
  actions.replaceChildren()
  buttons.forEach(([title,fn])=>button(actions,title,fn,'primaryBtn'))
  if(!$('dialog').open)$('dialog').showModal()
  if(copy)content.firstChild.select()
}
function chooseView(v) {
  settings.view=selectView(v,settings,false)
  if(settings.view==='touch')$('caption').textContent=piano||dex?t('指端法向力与三轴分量 · N','Normal & local XYZ · N'):
    cfg.sensors.length+t(' 个原生触觉通道 · N',' native touch channels · N')
  address()
}
function status() {
  const done=frame.ended||!!grade
  const won=frame.metrics.success&&frame.motion
  document.body.classList.toggle('ended',done)
  document.body.classList.toggle('busy',busy)
  for(const id of ['command','joints'])$(id).disabled=locked()
  for(const id of ['finish','export','copy','preview'])$(id).disabled=!ready||busy
  $('reset').disabled=!ready||busy
  $('robot').disabled=busy
  $('phase').textContent=busy?t('执行中','Running'):done?won?t('成功','Success'):t('已结束','Ended'):t('就绪','Ready')
  $('phase').className=done?(won?'success':'end'):''
  $('steps').textContent=frame.commands+t(' 次动作 · ',frame.commands===1?' action · ':' actions · ')+
    (cfg.budget?frame.steps+' / '+cfg.budget+t(' 步',' steps'):frame.time.toFixed(2)+' s')
}
function send(action) {
  if(locked())return
  baseline=frame.hands.map(x=>x.touch?.loads.slice())
  busy=true
  pending={...action,side:settings.side,steps:settings.steps,via:action.via||action.type,
    wrist:settings.wrist,view:settings.view,begin:frame.steps}
  status()
  worker.postMessage({type:'run',action:pending})
}
function grip() {
  const value=hand().grip
  $('grip').value=value??0
  $('gripValue').textContent=value==null?t('手动','Edit'):value+'%'
  for(const btn of $('grips').children)btn.classList.toggle('on',value!=null&&+btn.value===value)
}
function rendered(final) {
  studio.update(frame)
  judge(frame)
  if(sensors)sensors.draw(frame.hands,baseline,settings.side)
  if(final) {
    busy=false
    editor.set(hand().target,hand().measured)
    if(piano)grip()
  }
  status()
  wrist.sync({...hand(),busy},final)
}
function setupWrist() {
  wrist?.dispose()
  details.mount=cfg.hands[side()].mount
  details.bounds=cfg.hands[side()].bounds
  if(dual&&settings.side===2)details.bounds=details.bounds.map(([a,b],i)=>
    [Math.max(a,cfg.hands[0].bounds[i][0]),Math.min(b,cfg.hands[0].bounds[i][1])])
  const Driver=dex&&decks.includes(settings.wrist)?DexPanel:details.bounds?Wrist:JointWrist
  const context={t,studio,settings,details,cfg,locked,toast,send,change:address,read:()=>frame}
  wrist=new Driver(context)
  if(dex)deckOptions(context,value=>{
    if(locked())return
    settings.wrist=value
    setupWrist()
    studio.size()
    rendered(true)
  })
  address()
}
function rig() {
  const h=cfg.hands[0]
  const joints=h.order.map(i=>cfg.controls[i].replace(/(_motor|_left|_right)$/,''))
  details={joints,fingers:h.fingers,groups:h.groups,ranges:h.order.map((i,k)=>rangeDegrees(cfg.ranges?cfg.ranges[k]:cfg.control[i])),
    labels:piano?null:joints.map(x=>x.split('A_').at(-1))}
  editor=new Editor(details,settings,send,problem=>{
    const i=Number(problem.split(':')[1])
    toast(details.ranges[i]?joints[i]+' · '+details.ranges[i].join(' … ')+'°':t('请输入 '+joints.length+' 个角度。','Enter '+joints.length+' targets.'))
  },locked)
  if(settings.mode==='touch')sensors=new Readings(cfg,t)
  $('distance').hidden=true
  $('liveMap').hidden=true
  $('motion').hidden=false
  judge=scorer(cfg,t)
  setupWrist()
  wireViews(chooseView)
  chooseView(settings.view)
  const names=t(['斜视','俯视','侧面','全景','左手','右手'],['Oblique','Top','Side','Wide','Left','Right'])
  if(dex)names[4]=t('近景','Detail')
  names.slice(0,studio.presets.length).forEach((label,i)=>{
    const el=button($('camera'),label,()=>{
      studio.view(i)
      for(const btn of $('camera').children)if(btn.id!=='lens')btn.classList.toggle('on',btn===el)
    })
    el.classList.toggle('on',i===0)
  })
  if(studio.dex?.lens) {
    const toggle=button($('camera'),t('镜头','Lens'),()=>{
      studio.dex.showLens=!studio.dex.showLens
      toggle.setAttribute('aria-pressed',String(studio.dex.showLens))
      toggle.classList.toggle('on',studio.dex.showLens)
      studio.render()
    })
    toggle.id='lens'
    toggle.setAttribute('aria-pressed','false')
  }
  if(piano) {
    $('grips').previousElementSibling.textContent=t('食指','Index')
    for(const percent of [0,50,80,100]) {
      const btn=button($('grips'),percent+'%',()=>send({type:'grip',percent}))
      btn.value=percent
    }
    $('grip').setAttribute('aria-label',t('食指弯曲','Index flexion'))
    $('grip').oninput=()=>$('gripValue').textContent=$('grip').value+'%'
    $('grip').onchange=()=>send({type:'grip',percent:+$('grip').value})
  } else {
    const row=$('grips').parentElement
    row.id='durationRow'
    const hold=$('pause')
    row.replaceChildren()
    node(row,'strong',t('每次动作','Per action'))
    const n=node(row,'select')
    n.id='nativeSteps'
    n.setAttribute('aria-label',t('每次步数','Steps per action'))
    const options=dex?[1,2,5,10,15,20,25,30,40,50]:[1,2,3,5,10,20]
    settings.steps=options.includes(+query.get('steps'))?+query.get('steps'):dex?20:1
    for(const k of options)n.add(new Option(k+t(' 步',' steps')+' · '+Math.round(k*cfg.timestep*cfg.frames*1000)+' ms',k))
    n.value=settings.steps
    n.onchange=()=>{settings.steps=+n.value;n.blur();address()}
    node(row,'span',cfg.controls.length+t(' 个驱动器',' actuators'),'push')
    row.append(hold)
    hold.textContent=t('保持目标','Hold target')
    address()
  }
  $('pause').onclick=()=>wrist instanceof DexPanel?wrist.press(' '):send({type:'hold'})
  $('still').hidden=$('export').hidden=true
}
function header() {
  document.documentElement.lang=t('zh-CN','en')
  document.querySelectorAll('[data-zh]').forEach(el=>{if(zh)el.textContent=el.dataset.zh})
  $('back').href='../?lang='+t('zh','en')
  $('arms').href='../play/?lang='+t('zh','en')
  $('dismiss').onclick=()=>$('dialog').close()
  $('lang').textContent=t('EN','中文')
  $('mode').value=settings.mode
  $('preview').setAttribute('aria-label',t('预览 Skydive 提示词','Preview Skydive prompt'))
  $('curve').setAttribute('aria-label',t('手型曲线','Joint curve'))
  $('robot').previousElementSibling.textContent=t('控制','Control')
  if(dual) {
    const sides=['left','right','both']
    const request=query.get('side')
    settings.side=sides.includes(request)?sides.indexOf(request):piano?2:1
    const names=t(['左手','右手','双手联动'],['Left','Right','Linked'])
    cases('robot',sides[settings.side],sides.map((v,i)=>[v,(dex?'Allegro':'Revo 3')+' · '+names[i]])).onchange=()=>{
      settings.side=sides.indexOf($('robot').value)
      if(ready){
        if(wrist instanceof DexPanel)wrist.side(settings.side)
        else setupWrist()
        rendered(true)
      }
    }
  } else {
    settings.side=0
    $('robot').closest('label').hidden=true
  }
  cases('task',id,Object.entries(def.tasks).map(([key,[a,b]])=>[key,t(a,b)])).onchange=()=>{
    const params=url()
    params.set('task',$('task').value)
    location.search=params
  }
  $('mode').onchange=()=>{
    const params=url()
    params.set('mode',$('mode').value)
    params.delete('view')
    location.search=params
  }
  $('loadInfo').textContent=def.name+' · '+t(...def.tasks[id].slice(0,2))
  $('retry').onclick=()=>location.reload()
  document.title=t(...def.tasks[id].slice(0,2))+' · '+def.name+' · RoboUI Hands'
}
function prompt(){return guide(cfg,settings,details,t)}
function preview(){
  modal('Skydive · '+cfg.native,prompt(),[[t('复制','Copy'),copy]],true)
}
async function copy(){
  try {await navigator.clipboard.writeText(prompt());toast(t('已复制','Copied'))}
  catch {preview()}
}
function reset() {
  if(busy)return
  $('dialog').close()
  wrist.cancel()
  busy=true
  status()
  worker.postMessage({type:'reset'})
}
function download() {
  const output={schema:'roboui.benchmarks.v1',session_id:session,case_url:location.href,
    source:def.source,suite,task:cfg.native,simulator:'MuJoCo '+cfg.version,seed:cfg.seed,episode:cfg.episode,
    key_ids:piano?[...new Set(cfg.tracks.flat())]:undefined,protocol:piano?'web-adaptation':'fixed-reset-first-success',feedback:settings.mode,hand:def.hand,
    native_action:dex?{format:'quaternion',hands:dual?['right','left']:['right'],
      fields:['position_m','quaternion_wxyz','finger_targets_rad'],dataset:'rand_obj'}:undefined,
    controls:cfg.controls,budget:cfg.budget,frames_per_step:cfg.frames,timestep:cfg.timestep,actions:log,trace,result:grade}
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([JSON.stringify(output)],{type:'application/json'}))
  link.download='roboui-'+cfg.id+'-'+session+'.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
function finish() {
  if(busy)return
  grade??={success:!!(frame.metrics.success&&frame.motion),reason:!frame.motion?'no_action':frame.metrics.success?'success':
    frame.metrics.failure||(frame.steps>=cfg.budget?'time_limit':'submitted'),steps:frame.steps,commands:frame.commands,time_s:frame.time,metrics:frame.metrics}
  status()
  const title=grade.success?t('任务成功','Success'):grade.reason==='time_limit'?t('达到步数上限','Step limit reached'):t('未达标','Not solved')
  const summary=[cfg.native,$('steps').textContent+' · '+$('progress').innerText.replaceAll('\n',' '),goalText(cfg,t),piano?t('网页改编 · MuJoCo','Web adaptation · MuJoCo'):t('固定初态 · 原任务成功条件','Fixed reset · original success condition')].join('\n\n')
  modal(title,summary,[[t('再试一次','Try again'),reset],[t('下载 JSON','Download JSON'),download]])
}
function fail(error) {
  console.error(error)
  ready=false
  worker?.terminate()
  $('main').hidden=true
  $('load').hidden=false
  $('retry').hidden=false
  $('loadInfo').textContent=String(error.message||error).slice(0,230)
}
async function start() {
  document.body.classList.add('bench',suite)
  header()
  cfg=await asset('benchmarks/'+suite+'-'+id+'.json.gz')
  $('goal').textContent=goalText(cfg,t)
  $('goal').onclick=$('help').onclick=()=>modal(def.name,description(cfg,t)+'\n\n'+prompt())
  $('source').replaceChildren()
  const link=node($('source'),'a',cfg.native+(piano?t(' · 网页改编',' · Web adaptation'):dex?' · rand_obj '+cfg.episode:' · seed '+cfg.seed))
  link.href=def.source+(dex?'/src/dexjoco/envs/'+cfg.native+'.py':'')
  link.target='_blank'
  link.rel='noopener'
  $('cases').href='benchmarks.csv'
  $('cases').textContent=t('套件清单','Suites CSV')
  studio=new TaskScene($('stage'),settings,cfg)
  const loaded=studio.load()
  worker=new Worker(new URL('./worker.js?v=9',import.meta.url),{type:'module'})
  worker.onerror=fail
  worker.onmessage=async({data})=>{
    try {
      if(data.type==='error')throw Error(data.message)
      const first=data.type==='ready'
      const final=first||data.last
      if(first) {
        await loaded
        if(!ready)rig()
        ready=true
        session=crypto.randomUUID()
        log=[];trace=[];grade=null;pending=null;baseline=null
        $('load').hidden=true
        $('main').hidden=false
        studio.size()
      }
      frame=data.state
      const {steps,time,metrics,hands}=frame
      trace.push({steps,time,metrics,hands,qpos:data.qpos,keys:data.keys,native:data.native})
      if(!first&&final) {
        log.push({...pending,end:steps})
        pending=null
      }
      rendered(final)
    } catch(e){fail(e)}
  }
  worker.postMessage({type:'boot',cfg,tactile:settings.mode==='touch'})
  $('copy').onclick=copy
  $('preview').onclick=preview
  $('finish').onclick=finish
  $('reset').onclick=reset
  await loaded
}
start().catch(fail)
