import {renderAssets} from './loader.js'
import {Views} from './views.js'
import {Controls} from './panel.js'
import {maps} from './control.js'
import {promptFor,taskTitles,robots,summaries} from './prompts.js'

const $=id=>document.getElementById(id)
const query=new URLSearchParams(location.search)
const zh=query.get('lang')==='zh',t=(a,b)=>zh?a:b
const hand=query.get('robot')==='wuji'?'wuji':'sharpa'
const layout=query.get('wrist')==='sliders'?'sliders':'keys'
const touch=query.get('mode')!=='vision'
const task=Object.hasOwn(taskTitles,query.get('task'))?query.get('task'):'essential_cube_layer'
const key=task+'-'+hand
const params={suite:'dexhand',robot:hand,task,mode:touch?'touch':'vision',wrist:layout,lang:zh?'zh':'en'}
const url=diff=>'?'+new URLSearchParams({...params,...diff})
const title=k=>taskTitles[k][zh?1:0]
let index,entry,sim,views,pad,frame,cfg,meshData,scene,assetHash,session,start,trace=[]
let ready=false,done=false,failed=false,busy=false,timer,launching=false

function toast(s){
  clearTimeout(timer)
  $('toast').textContent=s
  $('toast').hidden=false
  timer=setTimeout(()=>$('toast').hidden=true,2700)
}
function modal(head,text,actions=[],prompt=false){
  $('title').textContent=head
  $('content').replaceChildren()
  if(prompt){
    const area=document.createElement('textarea')
    area.readOnly=true
    area.value=text
    area.setAttribute('aria-label','Skydive prompt')
    $('content').append(area)
    area.onclick=()=>area.select()
  } else $('content').textContent=text
  $('actions').replaceChildren()
  for(const [caption,callback] of actions){
    const b=document.createElement('button')
    b.textContent=caption
    b.onclick=()=>{$('dialog').close();callback()}
    $('actions').append(b)
  }
  if(!$('dialog').open)$('dialog').showModal()
}
function prompt(){return promptFor(cfg,{layout,touch,dual:!!pad.hands.left})}
function preview(){modal('Skydive · '+title(task),prompt(),[[t('复制','Copy'),copy]],true)}
async function copy(){
  try{await navigator.clipboard.writeText(prompt());toast(t('已复制提示词','Prompt copied'))}
  catch{preview();$('content').querySelector('textarea').select()}
}
function guide(){
  modal('DexHand · '+title(task),cfg.instruction.trim()+'\n\n'+
    t('此场景使用原任务的控制接口和判定逻辑。每步持续 ','Each control tick lasts ')+
    Number((cfg.dt*cfg.substeps*1000).toFixed(3))+' ms. '+
    t('命令之间暂停。此处的网页复现结果只用于本地测试。','The simulation pauses between commands. Scores apply to this browser session. ')+
    (touch?t('触觉条显示手指与外界接触时的法向力总和。','The bars show summed normal contact force, including incidental contact. '):'')+
    t('不同平台的长轨迹可能产生不同的最终结果。','Long contact sequences can diverge across platforms.'),
    [[t('查看提示词','Skydive prompt'),preview]])
}
function resetTrace(){
  trace=[]
  start=new Date().toISOString()
  session=crypto.randomUUID()
  done=false
  $('trail').dataset.count='0'
  $('trail').textContent=''
  $('verdict').hidden=true
}
function outcome(){
  if(frame.status.success)return 'success'
  if(frame.status.failed)return 'failed'
  return frame.status.done||frame.n>=cfg.budget?'ended':done?'submitted':'running'
}
function download(){
  const report={schema:'roboui-dexhand-v1',run_id:session,started_at:start,exported_at:new Date().toISOString(),
    settings:params,instance:'i00',revision:index.source,model:assetHash,engine:'MuJoCo 3.4.0 / WASM',
    control_dt:cfg.dt*cfg.substeps,actuator_names:cfg.labels,initial_targets:cfg.initial,interpolation:'smoothstep',
    ticks:frame.n,sim_seconds:frame.time,result:frame.status,verdict:outcome(),trace}
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(report)],{type:'application/json'}))
  a.download='roboui-'+key+'-'+session+'.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
function status(){
  const s=frame.status,success=s.success
  $('steps').textContent=frame.n.toLocaleString('en-US')+' / '+cfg.budget.toLocaleString('en-US')+
    t(' 步 · ',' ticks · ')+frame.time.toFixed(2)+' s'
  const stage=t('阶段 ','Stage ')+s.stage+' / '+s.total_stages
  const text=done?(success?t('成功','Success'):s.failed?t('失败','Failed'):t('未完成','Incomplete')):busy?t('执行中','Moving'):stage
  $('phase').textContent=text
  $('phase').className=success?'success':done?'end':''
  $('phase').title=stage
  $('finish').disabled=done||busy
  $('reset').disabled=$('export').disabled=busy
  if(done){
    const reason=typeof s.reason==='string'?s.reason.replaceAll('_',' '):JSON.stringify(s.reason)
    $('verdict').className=success?'passed':''
    $('verdict').textContent=text+' · '+stage+' · '+trace.length+t(' 次操作',trace.length===1?' command':' commands')+
      (reason&&reason!=='success'?' · '+reason:'')
    $('verdict').hidden=false
  }
  pad.update(frame,done,busy)
}
function reset(){
  if(busy||!ready)return
  busy=true;status()
  sim.postMessage({type:'reset'})
}
function finish(){
  if(!ready||busy||done)return
  done=true;status()
}
function act(command){
  if(!command){sim.postMessage({type:'stop'});return}
  if(!ready||busy||done)return
  busy=true
  status()
  sim.postMessage({type:'act',command})
}
function showControls(){
  const hands=maps(cfg)
  const section=side=>'<section id="ex-'+side+'"><div><b>'+(side==='left'?t('左手','Left'):t('右手','Right'))+
    '</b><span></span></div><div class="ex-force"></div></section>'
  $('ex-feedback').innerHTML=Object.keys(hands).map(section).join('')
  for(const side of Object.keys(hands)){
    const group=$('ex-'+side).querySelector('.ex-force')
    if(touch){
      group.innerHTML=t(['拇指','食指','中指','无名指','小指','掌心'],['Thumb','Index','Middle','Ring','Pinky','Palm'])
        .map(d=>'<div><label>'+d+'</label><output></output><i></i></div>').join('')
    }
  }
  pad=new Controls(cfg,hands,layout,t,act)
  $('layout').onchange=()=>{location.search=url({wrist:$('layout').value})}
  for(const id of ['copy','preview','reset','finish','export'])$(id).disabled=false
  $('copy').onclick=copy
  $('preview').onclick=preview
  $('reset').onclick=reset
  $('export').onclick=download
  $('finish').onclick=finish
  $('help').onclick=$('goal').onclick=guide
  $('goal').textContent=zh?title(task):summaries[task]||cfg.title
  $('goal').title=cfg.instruction
  $('dismiss').onclick=()=>$('dialog').close()
  $('ex-tips').onclick=()=>views.toggle()
  $('ex-grid').onclick=()=>{views.offsets=[];views.select(-1)}
  $('ex-data').textContent=touch?t('法向接触力 · N','Normal contact · N'):t('仅视觉','Vision only')
  document.addEventListener('keydown',e=>{
    if(!ready||e.ctrlKey||e.metaKey||e.altKey||e.repeat||$('dialog').open||e.target.closest('input,textarea'))return
    if(e.target.tagName==='SELECT'&&['ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Enter',' '].includes(e.key))return
    const k=e.key.toLowerCase()
    if(k==='escape'){if(busy)act(null);else views.select(-1)}
    else if(k==='h')views.toggle()
    else if(k==='tab'&&!e.shiftKey&&e.target===document.body)views.select((views.focus+1)%4)
    else if(k===' '||/^[1234567890mwasdqejlkiuoxzycvbnpfgrt]$/.test(k))pad.press(k)
    else return
    e.preventDefault()
  })
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&busy)act(null)})
  window.addEventListener('blur',()=>{if(busy)act(null)})
}
function meters(){
  for(const [side,h] of Object.entries(pad.hands)){
    const card=$('ex-'+side)
    const mark=card.querySelector('span')
    const x=frame.xpos.subarray(h.palm*3,h.palm*3+3)
    mark.textContent=touch?'XYZ '+Array.from(x,a=>Math.round(1000*a)).join('  ')+' mm':''
    const group=card.querySelector('.ex-force')
    if(!touch) {
      group.textContent=cfg.locked?t('手腕固定','Fixed wrist'):h.arm.length===7?'Tianji Marvin · 7 DoF':t('六轴手腕','6 DoF wrist')
      continue
    }
    frame.force[side].forEach((v,j)=>{
      const s=group.children[j]
      s.querySelector('output').textContent=v>=1000?'>999':v.toFixed(v>=10?1:2)
      s.querySelector('i').style.setProperty('--pct',Math.min(100,100*Math.log1p(v)/Math.log(21))+'%')
      s.classList.toggle('hit',v>=.02)
    })
  }
}
function show(data) {
  if(data.reset)resetTrace()
  busy=data.progress
  frame=data
  if(data.event){
    const {cmd,used,goal,limited,stopped,from}=data.event
    trace.push({cmd,from,used,goal,limited,stopped,status:data.status,...(touch?{force:data.force}:{})})
    $('trail').dataset.count=String(trace.length)
    $('trail').textContent=trace.slice(-18).map(({cmd:c})=>(c.key||c.kind).toUpperCase()).join('  ')
    if(limited)toast(t('目标超出可达范围，已移至最近可达点。','Wrist motion limited by joint range.'))
    if(stopped)toast(t('已暂停','Motion stopped'))
  }
  if(data.status.success||data.status.failed||data.status.done||data.n>=cfg.budget)done=true
  views.update(data)
  meters()
  status()
}
function fault(error){
  console.error(error)
  if(failed)return
  failed=true
  sim?.terminate()
  ready=false
  $('main').hidden=true
  $('phase').textContent=t('加载失败','Unavailable')
  $('load').hidden=false
  $('load').querySelector('.spinner').hidden=true
  $('load').querySelector('b').textContent=t('仿真未能继续','Simulation interrupted')
  $('loadInfo').textContent=String(error?.message||error).slice(-185)
  $('retry').hidden=false
  $('retry').onclick=()=>location.reload()
  for(const id of ['copy','preview','reset','finish','export'])$(id).disabled=true
}
async function mount(){
  if(!meshData||!scene||!frame||launching)return
  launching=true
  $('loadInfo').textContent=t('加载相机…','Preparing views…')
  views=new Views($('ex-cameras'),cfg,t,()=>{
    $('ex-tips').classList.toggle('sel',views.tips)
  })
  await views.create(scene,meshData,frame)
  resetTrace()
  showControls()
  $('main').hidden=false
  $('load').hidden=true
  ready=true
  views.size()
  show(frame)
  meshData=scene=null
}
function header(){
  document.documentElement.lang=zh?'zh-CN':'en'
  document.body.classList.add('exam')
  document.title=title(task)+' · '+robots[hand]+' · RoboUI'
  if(zh)document.querySelectorAll('[data-zh]').forEach(el=>{el.textContent=el.dataset.zh})
  $('back').href=zh?'../?lang=zh':'../'
  $('arms').href=zh?'../play/?lang=zh':'../play/'
  $('lang').href=url({lang:zh?'en':'zh'})
  $('lang').textContent=zh?'English':'中文'
  $('robot').replaceChildren(...Object.entries(robots).map(([k,n])=>new Option(n,k)))
  $('task').replaceChildren()
  for(const [label,test] of [[t('固定手腕','In hand'),true],[t('桌面与生活任务','Household'),false]]){
    const group=document.createElement('optgroup')
    group.label=label
    for(const k of Object.keys(taskTitles))if(k.startsWith('essential_')===test)group.append(new Option(title(k),k))
    $('task').append(group)
  }
  for(const id of ['task','mode','robot']){
    $(id).value=params[id]
    $(id).onchange=()=>{location.search=url({[id]:$(id).value})}
  }
  history.replaceState(null,'',url({}))
  $('main').innerHTML='<div id="ex-board"><div id="ex-viewport"><div id="ex-cameras"></div>'+
    '<div id="verdict" role="status" hidden></div><div id="ex-feedback"></div>'+
    '<div id="ex-bottom"><button id="ex-tips"><kbd>H</kbd>'+t('指尖视角','Fingertips')+'</button>'+
    '<button id="ex-grid">'+t('恢复视角','Reset views')+'</button><output id="trail"></output>'+
    '<span id="ex-data"></span></div></div><aside id="ex-pad"></aside></div>'+
    '<footer><span>DexHand · MuJoCo 3.4.0 · '+t('浏览器复现','Browser edition')+'</span>'+
    '<a href="benchmarks.csv" download>'+t('组合清单','Cases CSV')+'</a>'+
    '<a href="media/benchmarks/exam/credits.txt">'+t('来源与许可','Credits')+'</a></footer>'
}
async function startApp(){
  header()
  index=await (await fetch(new URL('./catalog.json',import.meta.url))).json()
  entry=index.entries[key]
  if(!entry)throw Error('Unknown task')
  const bytes=[entry.reset,...entry.model,...entry.render].reduce((sum,f)=>sum+index.assets[f][2],0)
  $('loadInfo').textContent=robots[hand]+' · '+title(task)+' · '+(bytes/1e6).toFixed(1)+' MB + MuJoCo / Python'
  sim=new Worker(new URL('./worker.js',import.meta.url),{type:'module'})
  sim.onerror=e=>fault(e.message)
  sim.onmessage=({data})=>{
    if(data.type==='fault')return fault(data.error)
    if(data.type==='scene'){cfg=data.cfg;scene=data.visuals;assetHash=data.hash;return}
    if(data.type==='frame'){
      if(ready)show(data)
      else {frame=data;mount().catch(fault)}
    }
  }
  sim.postMessage({type:'load',entry,index,mode:params.mode})
  meshData=await renderAssets(index,entry)
  await mount()
}
startApp().catch(fault)
