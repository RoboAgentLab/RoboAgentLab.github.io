import {asset} from '../../math.js'
import {frames} from './kernel.js'
import {muscles,sections,groups,edit,level,choose,title,goal,prompt,modes,fingers,digits} from './controls.js'
import {studio} from './studio.js'

const get=id=>document.getElementById(id)
const UI=(tag,parent,cls='',text='')=>{
  const item=document.createElement(tag)
  if(cls)item.className=cls
  if(text)item.textContent=text
  parent.append(item)
  return item
}
const button=(el,label,act,cls='',title)=>{
  const b=UI('button',el,cls,label)
  b.type='button'
  b.onclick=act
  if(title)b.title=b.ariaLabel=title
  return b
}
const pick=(el,aria,items,value,change)=>{
  const box=UI('select',el)
  box.ariaLabel=aria
  for(const [id,title] of Object.entries(items))box.add(new Option(title,id))
  box.value=value
  box.onchange=()=>change(box.value)
  return box
}
const index=await asset('benchmarks/myo-catalog.json.gz')
const settings=choose(new URLSearchParams(location.search),index)
const {zh,task,mode}=settings
const L=(en,cn)=>zh?cn:en
const cfg=await asset('benchmarks/myo-'+task+'.json.gz')
const name=title(cfg,zh)
const labels=zh?digits:fingers
const frame=Math.round(1000*cfg.timestep*cfg.substeps)
const fmt=(n,k=2)=>n==null?'—':n.toFixed(k)
const signed=n=>n===0?'0.00':(n>0?'+':'−')+fmt(Math.abs(n))
const percent=x=>Math.round(x*100)+'%'
const rows=[],events=[]
let active,final=false,busy=true,staged=Array(39).fill(0),duration=1,section=0,selected=[],commands=0
function metadata(){
  const p=new URLSearchParams({suite:'myosuite',task,mode,wrist:settings.wrist,lang:zh?'zh':'en'})
  history.replaceState(null,'','?'+p)
}
const worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'})
let waiter
const request=payload=>new Promise((resolve,reject)=>{
  if(waiter)return reject(Error('Pending action'))
  waiter={resolve,reject}
  worker.postMessage(payload)
})
worker.onmessage=({data})=>{
  const job=waiter
  waiter=null
  if(data.error)job?.reject(Error(data.error))
  else job?.resolve(data.states)
}
worker.onerror=e=>{
  waiter?.reject(Error(e.message))
  waiter=null
}
const [[initial],meshes]=await Promise.all([
  request({type:'open',cfg,touch:mode==='touch'}),
  asset('benchmarks/myo-visuals.json.gz')
])
const style=UI('link',document.head)
const ready=new Promise((yes,no)=>{style.onload=yes;style.onerror=no})
style.rel='stylesheet'
style.href=new URL('./myo.css',import.meta.url).href
await ready
document.querySelectorAll('link[rel="stylesheet"]').forEach(a=>{if(a!==style)a.disabled=true})
document.body.className='myo'
document.documentElement.lang=zh?'zh-CN':'en'
document.title=name+' · MyoSuite · RoboUI'
document.querySelector('meta[name="theme-color"]').content='#10181c'
const root=get('main'),toolbar=get('toolbar')
const back=get('back'),suite=get('suite'),phase=get('phase')
get('load').hidden=true
toolbar.replaceChildren(back,suite)
root.replaceChildren()
root.hidden=false
back.href='../?lang='+L('en','zh')
if(zh){
  for(const opt of suite.options)if(opt.dataset.zh)opt.textContent=opt.dataset.zh
}
const taskBox=pick(toolbar,L('Task','任务'),Object.fromEntries(Object.entries(index).map(([k,item])=>[k,title(item,zh)])),task,t=>{
  const url=new URL(location.href)
  url.searchParams.set('task',t)
  navigate(url,taskBox,task)
})
taskBox.id='task'
const wrist=pick(toolbar,L('Interface','控制方式'),Object.fromEntries(Object.entries(modes).map(([k,item])=>[k,item[+zh]])),settings.wrist,w=>{
  if(busy||final){wrist.value=settings.wrist;return}
  events.push({frame:active.count,from:settings.wrist,to:w})
  settings.wrist=w
  metadata()
  setup()
})
wrist.id='wristUI'
const feedback=pick(toolbar,L('Feedback','反馈'),{vision:L('Vision','视觉'),...(cfg.contact?{touch:L('Vision + contact','视觉与接触力')}:{})},mode,m=>{
  const url=new URL(location.href)
  url.searchParams.set('mode',m)
  navigate(url,feedback,mode)
})
feedback.id='mode'
suite.setAttribute('aria-label',L('Suite','套件'))
feedback.disabled=!cfg.contact
function canLeave(){
  return !busy&&(final||!active?.count||confirm(L('Leave this trial and clear its controls?','离开本轮并清除控制记录？')))
}
function navigate(url,input,original){
  if(canLeave())location.assign(url)
  else if(input)input.value=original
}
const leave=suite.onchange
suite.onchange=()=>{
  if(canLeave())leave()
  else suite.value='myosuite'
}
back.onclick=e=>{if(!canLeave())e.preventDefault()}
toolbar.append(phase)
const copy=button(toolbar,L('Copy prompt','复制提示词'),async()=>{
  const contents=prompt(cfg,settings)
  try{
    await navigator.clipboard.writeText(contents)
    copy.textContent=L('Copied','已复制')
    setTimeout(()=>copy.textContent=L('Copy prompt','复制提示词'),1550)
  }catch{window.prompt(L('Copy the instructions','复制操作说明'),contents)}
},'primary')
copy.id='copy'
const reset=button(toolbar,L('Reset','重置'),async()=>{
  if(!canLeave())return
  busy=true
  lock()
  try{
    const [s]=await request({type:'reset'})
    rows.length=events.length=commands=0
    final=false
    result.hidden=true
    staged=Array(39).fill(0)
    timeline.replaceChildren()
    busy=false
    render(s)
    setup()
  }catch(e){fail(e)}
})
const finish=button(toolbar,L('Finish','结束'),()=>{
  if(final||busy)return
  if(confirm(L('Stop here and save as an incomplete episode?','现在结束并记作未完成回合？')))complete()
})
finish.id='finish'
button(toolbar,L('中文','EN'),()=>{
  const url=new URL(location.href)
  url.searchParams.set('lang',L('zh','en'))
  navigate(url)
})
metadata()
const visual=UI('section',root,'visual')
const info=UI('div',visual,'identity')
const cap=UI('div',info,'tag')
UI('strong',cap,'','MyoHand')
UI('span',cap,'',cfg.native+' · '+L('Seed ','种子 ')+cfg.seed)
UI('h1',info,'',name)
UI('p',info,'',goal(cfg,zh))
const wrap=UI('div',visual,'lens')
const view=studio(wrap,cfg,meshes)
const cams=UI('div',wrap,'camera')
for(const [id,label] of [['paths',L('Tendons','肌腱')],['goal',L('Target','目标')]]){
  if(id==='goal'&&cfg.family==='KeyTurn')continue
  const opt=button(cams,label,()=>opt.setAttribute('aria-pressed',String(view.toggle(id))))
  opt.setAttribute('aria-pressed','true')
}
button(cams,'−',()=>view.scale(.84),'',L('Zoom out','缩小'))
button(cams,'+',()=>view.scale(1/.84),'',L('Zoom in','放大'))
button(cams,'↺',view.home,'',L('Reset view','恢复视角'))
const signals=UI('div',wrap,'telemetry')
const values=UI('div',visual,'meters')
const stats=UI('div',visual,'trail')
const summary=UI('div',stats,'status')
const timeline=UI('div',stats,'timeline')
timeline.setAttribute('aria-hidden','true')
const result=UI('div',visual,'outcome')
result.hidden=true
result.setAttribute('role','status')
const controls=UI('section',root,'controls')
const heading=UI('header',controls,'bar')
const now=UI('strong',heading,'')
const zero=button(heading,L('Zero inputs','输入归零'),()=>{
  staged.fill(0)
  refresh()
})
const selector=UI('div',controls,'tabs')
const rack=UI('div',controls,'rack')
const detail=UI('div',controls,'detail')
const transport=UI('div',controls,'send')
const steps=UI('div',transport,'ticks')
UI('span',steps,'',L('Frames','帧数'))
const lengthButtons=frames.map(n=>button(steps,String(n),()=>{duration=n;lock()}))
const apply=button(transport,'',advance,'primary')
apply.id='apply'
const foot=UI('footer',controls,'foot')
const save=button(foot,L('Save JSON','导出 JSON'),download)
UI('span',foot,'','MyoSuite 3.1.0 · MuJoCo '+cfg.version)
const credit=UI('a',foot,'',L('Credits','来源'))
credit.href='benchmarks/licenses.txt'
credit.target='_blank';credit.rel='noopener'
let cards=[]
function inspect(ids){
  selected=ids
  view.highlight(ids)
  describe()
}
function describe(){
  detail.replaceChildren()
  if(!active||!selected.length)return
  const values=selected.map(i=>muscles[i]+' '+percent(active.act[i]))
  UI('span',detail,'',L('Activation','当前激活'))
  UI('b',detail,'',values.join('  ·  '))
  if(selected.length===1){
    UI('span',detail,'',L('Tension','张力'))
    UI('b',detail,'',fmt(Math.abs(active.force[selected[0]]))+' N')
  }
}
function setup(){
  const grouped=settings.wrist==='synergy'
  now.textContent=modes[settings.wrist][+zh]
  selector.replaceChildren()
  selector.hidden=grouped
  if(!grouped)sections.forEach((v,i)=>{
    const b=button(selector,v[+zh],()=>{section=i;setup()})
    b.setAttribute('aria-pressed',String(i===section))
    b.dataset.section=i
  })
  rack.replaceChildren()
  rack.classList.toggle('solo',!grouped)
  const ids=grouped?groups.map((_,i)=>i):sections[section][2]
  cards=ids.map(i=>{
    const entry=grouped?groups[i]:null
    const affected=grouped?[...entry[2],...entry[3]]:[i]
    const name=grouped?entry[+zh]:muscles[i]
    const item=UI('div',rack,'strip')
    item.dataset.control=(grouped?'group-':'muscle-')+i
    item.onpointerenter=()=>inspect(affected)
    const line=UI('div',item,'line')
    UI('strong',line,'',name)
    if(!grouped)UI('span',line,'',cfg.controls[i])
    const out=UI('output',line)
    const row=UI('div',item,'slider')
    const change=value=>{
      if(busy||final)return
      const next=Math.round(Math.max(-1,Math.min(1,value))*100)/100
      if(grouped)staged=edit(staged,i,next)
      else staged[i]=next
      inspect(affected)
      refresh()
    }
    const bump=sign=>change(+slider.value+sign*.05)
    const minus=grouped?entry[zh?6:4]:'−'
    const plus=grouped?entry[zh?7:5]:'+'
    button(row,minus,()=>bump(-1),'',name+' · '+minus+' −0.05')
    const slider=UI('input',row)
    Object.assign(slider,{type:'range',min:'-1',max:'1',step:'0.01',value:'0'})
    slider.setAttribute('aria-label',name)
    slider.onfocus=()=>inspect(affected)
    slider.oninput=()=>change(+slider.value)
    button(row,plus,()=>bump(1),'',name+' · '+plus+' +0.05')
    return {i,out,slider,item,affected}
  })
  inspect(cards[0].affected)
  refresh()
  lock()
}
function refresh(){
  const grouped=settings.wrist==='synergy'
  for(const {i,slider,out,item} of cards){
    const {n,mixed}=grouped?level(staged,i):{n:staged[i],mixed:false}
    slider.value=mixed?0:n
    slider.style.setProperty('--thumb',((+slider.value+1)*50)+'%')
    slider.setAttribute('aria-valuetext',mixed?L('Mixed','混合'):signed(n))
    item.classList.toggle('nonzero',mixed||n!==0)
    out.textContent=mixed?'—':signed(n)
  }
}
function lock(){
  const disabled=busy||final
  for(const el of [taskBox,suite,reset])el.disabled=busy
  feedback.disabled=busy||!cfg.contact
  for(const el of [wrist,finish,apply,zero,...rack.querySelectorAll('input,button'),...selector.children])el.disabled=disabled
  for(const [i,btn] of lengthButtons.entries()){
    btn.setAttribute('aria-pressed',String(duration===frames[i]))
    btn.disabled=disabled
  }
  finish.disabled=disabled||!active.count
  save.disabled=busy||!active.count
  const count=Math.min(duration,cfg.frames-active.count)
  apply.textContent=busy?L('Applying…','执行中…'):final?L('Ended','已结束'):L('Apply','执行')+' · '+count*frame+' ms'
}
function showReadouts(s){
  const z=s.status,mm=n=>fmt(n*1000,1)+' mm'
  signals.replaceChildren()
  const add=(name,reading)=>{
    const item=UI('div',signals)
    UI('small',item,'',name)
    UI('strong',item,'',reading)
  }
  if(cfg.family==='KeyTurn'){
    add(L('Angle','角度'),fmt(z.angle,3)+' rad')
    add(L('Threshold','阈值'),'> '+(cfg.ref.near===Math.PI*2?'2π':fmt(cfg.ref.near)))
    add(L('Thumb error','拇指偏差'),mm(z.thumb))
    add(L('Index error','食指偏差'),mm(z.index))
  }else if(cfg.family==='Pose'){
    add(L('Joint error','关节总误差'),fmt(z.error,3)+' rad')
    add(L('Threshold','阈值'),'< '+cfg.ref.near)
  }else{
    if(z.cosine!==undefined)add(L('Cosine','余弦'),fmt(z.cosine,4))
    add(cfg.family==='Reach'?L('Combined error','合计误差'):L('Offset','位置偏差'),mm(z.error))
  }
  values.replaceChildren()
  const addRow=(name,readings,extra='')=>{
    const box=UI('div',values,'meter '+extra)
    UI('b',box,'',name)
    for(const [key,n] of readings){
      const card=UI('span',box)
      UI('small',card,'',key)
      UI('strong',card,'',n)
    }
  }
  if(z.distances)addRow(L('Tips · mm','指尖 · mm'),z.distances.map((v,i)=>[labels[i],fmt(v*1000,1)]),'fingers')
  else if(cfg.family==='Pose'){
    const joints=cfg.ref.joints.map((name,i)=>[name,s.qpos[i]-cfg.ref.angles[i]])
    joints.sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]))
    addRow(L('Largest Δ · rad','最大偏差 · rad'),joints.slice(0,3).map(([key,n])=>[key,signed(n)]))
  }
  if(s.loads)addRow(L('Contact · N','接触力 · N'),s.loads.map((n,i)=>[labels[i],fmt(n)]))
  if(!values.childElementCount){
    const ix=[0,1,2,3]
    addRow(L('Joint · rad','关节 · rad'),ix.map(i=>[cfg.ref.joints[i],signed(s.qpos[i])]))
  }
  summary.replaceChildren()
  UI('b',summary,'',s.count+' / '+cfg.frames+L(' frames',' 帧')+' · '+fmt(s.time)+' s')
  UI('span',summary,'',L('Reward ','回报 ')+(s.count?fmt(z.reward,3):'—'))
  UI('strong',summary,s.hits?'hits':'',s.hits+L(' solved',' 帧达标'))
  phase.textContent=final?L('Ended','结束'):s.count?z.solved?L('Solved frame','当前帧达标'):L('Running','进行中'):L('Ready','就绪')
  phase.className=s.count&&z.solved?'hits':''
  describe()
}
function render(s){
  active=s
  view.update(s)
  showReadouts(s)
}
function complete(){
  final=true
  const s=active,z=s.status
  result.hidden=false
  result.replaceChildren()
  UI('b',result,'',z.done?L('Native stop','原生终止'):z.truncated?L('Frame limit','到达帧数上限'):L('Incomplete','未完成'))
  UI('span',result,'',s.hits+' / '+s.count+L(' solved frames',' 帧达标')+' · '+
    (s.first?L('First at #','首次达标 #')+s.first:L('No solved frame','无达标帧'))+' · '+L('Return ','总回报 ')+fmt(s.total))
  phase.textContent=L('Ended','已结束')
  lock()
}
function fail(error){
  busy=false;final=true
  phase.textContent=L('Error','错误')
  result.hidden=false
  result.textContent=String(error.message||error)
  lock()
  reset.onclick=()=>location.reload()
}
async function advance(){
  if(busy||final||active.stopped)return
  busy=true
  lock()
  try{
    const input=staged.slice()
    const batch=await request({type:'step',input,length:duration,expected:active.count})
    commands++
    for(const s of batch){
      const z=s.status
      const {count,time,qpos,ctrl,act,loads,force}=s
      rows.push({count,time,command:commands,ui:settings.wrist,input,ctrl,act,force,qpos,loads,...z})
      const bar=UI('span',timeline,z.solved?'solved':'')
      bar.style.width=(100/cfg.frames)+'%'
      render(s)
      if(s!==batch.at(-1))await new Promise(r=>setTimeout(r,frame))
    }
    busy=false
    if(active.stopped)complete()
    else lock()
  }catch(e){fail(e)}
}
function download(){
  const data={suite:'myosuite',source:cfg.source,native:cfg.native,seed:cfg.seed,model:cfg.model,mujoco:cfg.version,
    mode,interface:settings.wrist,status:active.stopped?'ended':final?'incomplete':'in-progress',
    frame_ms:frame,limit:cfg.frames,frames:active.count,commands,first_solved:active.first,
    solved_frames:active.hits,return:active.total,controls:cfg.controls,events,rows}
  const a=UI('a',document.body)
  a.download='myo-'+task+'-'+Date.now()+'.json'
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),8000)
}
busy=false
render(initial)
setup()
