import {asset} from '../../math.js'
import {pitch,names,chinese,stepTime} from './kernel.js'
import {songs,choose,command,estimate,prompt} from './controls.js'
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
const scores=await asset('benchmarks/robopianist-scores.json.gz')
const settings=choose(new URLSearchParams(location.search),scores)
const {zh,task}=settings
const L=(en,cn)=>zh?cn:en
const track=scores[task]
const total=track.notes.length
const cfg=await asset('benchmarks/robopianist-'+track.config+'.json.gz')
const targetName=songs[task][+zh]
const tickCount=n=>(n*stepTime).toFixed(2)+' s'
const notes=arr=>arr.length?arr.map(pitch).join(' '):L('Rest','休止')
const fmt=x=>x===null?'—':x.toFixed(3)
const metadata=()=>{
  const q=new URLSearchParams({suite:'robopianist',task,wrist:settings.wrist,mode:settings.mode,lang:zh?'zh':'en'})
  history.replaceState(null,'','?'+q)
}

let active=null,staged=[],busy=true,stop=false,final=false
let ticks=3,shift=.0235
const watched=[],events=[],rows=[]
let audio
const keys=new Map()
function playSound(snapshot){
  if(!audio)return
  const t=audio.currentTime
  for(const [k,voice] of keys)if(!snapshot.pressed.includes(k)&&!snapshot.pedal){
    voice.gain.gain.setTargetAtTime(.00001,t,.045)
    voice.osc.stop(t+.3)
    keys.delete(k)
  }
  for(const k of snapshot.pressed){
    if(keys.has(k))continue
    const osc=audio.createOscillator(),gain=audio.createGain()
    osc.frequency.value=440*2**((k-48)/12)
    osc.type='triangle'
    gain.gain.setValueAtTime(.00001,t)
    gain.gain.exponentialRampToValueAtTime(.045,t+.008)
    gain.gain.setTargetAtTime(.00001,t+.013,.24)
    osc.connect(gain).connect(audio.destination)
    osc.start(t)
    keys.set(k,{gain,osc})
  }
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
  else job?.resolve(data.state)
}
worker.onerror=e=>{
  waiter?.reject(Error(e.message))
  waiter=null
}
const [initial,meshes]=await Promise.all([
  request({type:'open',cfg,track,touch:settings.mode==='touch'}),
  asset('benchmarks/recital-visuals.json.gz')
])
const style=UI('link',document.head)
const ready=new Promise((yes,no)=>{style.onload=yes;style.onerror=no})
style.rel='stylesheet'
style.href=new URL('./recital.css',import.meta.url).href
await ready
document.querySelectorAll('link[rel="stylesheet"]').forEach(a=>{if(a!==style)a.disabled=true})
document.body.className='recital'
document.documentElement.lang=zh?'zh-CN':'en'
document.title=targetName+' · RoboPianist · RoboUI'
document.querySelector('meta[name="theme-color"]').content='#10151c'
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
const taskBox=pick(toolbar,L('Piece','曲目'),Object.fromEntries(Object.entries(songs).map(([k,v])=>[k,v[+zh]])),task,t=>{
  const url=new URL(location.href)
  url.searchParams.set('task',t)
  navigate(url,taskBox,task)
})
taskBox.id='task'
const wrist=pick(toolbar,L('Interface','界面'),{piano:L('Piano Desk','钢琴台'),sliders:L('Joint targets','关节目标')},settings.wrist,w=>{
  if(busy||final){wrist.value=settings.wrist;return}
  events.push({tick:active.steps,from:settings.wrist,to:w})
  settings.wrist=w
  staged=active.target.slice()
  metadata()
  setup()
  render(active)
})
wrist.id='wristUI'
const feedback=pick(toolbar,L('Feedback','反馈'),{touch:L('Vision + touch','视觉与触觉'),vision:L('Vision only','仅视觉')},settings.mode,m=>{
  const url=new URL(location.href)
  url.searchParams.set('mode',m)
  navigate(url,feedback,settings.mode)
})
feedback.id='mode'
function navigate(url,input,original){
  if(!active||!active.steps||final||confirm(L('Start a new performance? This will clear the current take.','开启新一轮演奏会清除当前记录，继续吗？')))location.assign(url)
  else if(input)input.value=original
}
const leave=suite.onchange
suite.onchange=()=>{
  if(final||!active?.steps||confirm(L('Leave this performance?','退出当前演奏？')))leave()
  else suite.value='robopianist'
}
toolbar.append(phase)
const sound=button(toolbar,L('Sound off','声音关'),async()=>{
  if(audio){
    const old=audio;audio=null
    keys.clear();sound.textContent=L('Sound off','声音关');sound.setAttribute('aria-pressed','false')
    await old.close()
  }else{
    try{
      audio=new AudioContext()
      await audio.resume()
      sound.textContent=L('Sound on','声音开');sound.setAttribute('aria-pressed','true')
      playSound(active)
    }catch{sound.textContent=L('No audio','音频不可用');sound.disabled=true}
  }
})
const copy=button(toolbar,L('Copy prompt','复制提示词'),async()=>{
  const contents=prompt(settings,track)
  try{
    await navigator.clipboard.writeText(contents)
    copy.textContent=L('Copied','已复制')
    setTimeout(()=>copy.textContent=L('Copy prompt','复制提示词'),1550)
  }catch{window.prompt(L('Copy the instructions','复制操作说明'),contents)}
},'primary')
copy.id='copy'
const reset=button(toolbar,L('Reset','重置'),async()=>{
  if(busy||(!final&&active.steps&&!confirm(L('Clear this take and restart?','清除记录并重新演奏？'))))return
  busy=true;controls()
  try{
    const data=await request({type:'reset'})
    events.length=rows.length=0
    final=stop=false
    result.hidden=true
    staged=data.target.slice()
    render(data)
    playSound(data)
    busy=false
    controls()
  }catch(e){fault(e)}
})
const finish=button(toolbar,L('Finish','结束'),()=>{
  if(final||busy)return
  if(confirm(L('End early? The take will be saved as incomplete with no final score.','提前结束？本轮将标记为未完成，不计最终成绩。')))complete()
})
finish.id='finish'
const lang=button(toolbar,L('中文','EN'),()=>{
  const url=new URL(location.href)
  url.searchParams.set('lang',L('zh','en'))
  navigate(url)
})
metadata()

const visual=UI('section',root,'visual')
const top=UI('div',visual,'topline')
const title=UI('div',top,'identity')
UI('strong',title,'','Shadow Hand')
UI('span',title,'',track.config==='dual'?L('Dual','双手'):track.config==='left'?L('Left only','仅左手'):L('Right only','仅右手'))
const legends=UI('div',top,'legends')
for(const [cls,en,cn] of [['next','Target','目标'],['down','Down','按下'],['match','Both','重合']])UI('span',legends,cls,L(en,cn))
const venue=UI('div',visual,'venue')
const mainView=UI('div',venue,'mainview',L('Overview','全景'))
const smallViews=UI('div',venue,'thumbnails')
const cameras=[['room','Overview','全景'],['above','Overhead','俯视']]
for(const h of cfg.hands)cameras.push(h.side==='l'?['l','Left hand','左手']:['r','Right hand','右手'])
const slots=cameras.map(([v,en,cn],i)=>{
  const b=button(smallViews,L(en,cn),null)
  b.dataset.view=v
  b.setAttribute('aria-pressed',String(i===0))
  return b
})
const display=studio(venue,[mainView,...slots],cfg,meshes)
const strip=UI('div',visual,'score')
const guide=UI('div',strip,'guide')
const target=UI('span',guide,'next')
const actual=UI('span',guide,'down')
const score=UI('div',strip,'timeline')
const clock=UI('div',strip,'clock')
const elapsed=UI('span',clock)
const progress=UI('progress',clock)
progress.max=total
progress.ariaLabel=L('Piece progress','进度')
const meter=UI('span',clock)
const result=UI('section',visual,'result')
result.hidden=true
const board=UI('section',root,'board')
const runBar=UI('div',board,'tools')
const group=UI('div',runBar,'tools-row')
UI('label',group,'',L('Duration','时长'))
const duration=pick(group,L('Step duration','指令时长'),Object.fromEntries([1,2,3,6,10,14].map(n=>[n,n+L(n===1?' tick':' ticks',' 格')+' · '+tickCount(n)])),ticks,n=>ticks=Number(n))
const stepSize=UI('div',group,'tools-row')
UI('label',stepSize,'',L('Shift','平移'))
const travel=pick(stepSize,L('Travel per move','平移步长'),{'1':'1 mm','5':'5 mm','11.75':'11.75 mm','23.5':'23.5 mm','164.5':L('Octave','八度')},23.5,n=>shift=Number(n)/1000)
const buttons=UI('div',runBar,'tools-row')
const sustain=button(buttons,'',()=>send(null,'pedal'))
const go=button(buttons,'',()=>send(null,'send'),'primary')
const halt=button(buttons,L('Stop','停止'),()=>stop=true)
const panel=UI('div',board,'panels')
const sounded=UI('div',board,'history')
const caption=UI('div',sounded,'tools-row')
UI('strong',caption,'',L('Played notes','实际琴键'))
const latest=UI('div',sounded,'strikes')
const saved=button(caption,L('Save JSON','保存 JSON'),save)
const more=UI('footer',root)
const source=UI('a',more,'',track.native)
source.href='https://github.com/google-research/robopianist'
source.target='_blank';source.rel='noopener'
const credit=UI('a',more,'',L('Credits','来源与许可'))
credit.href='benchmarks/licenses.txt'
const cases=UI('a',more,'',L('Cases CSV','任务清单'))
cases.href='benchmarks.csv';cases.download='benchmarks.csv'
function setup(){
  panel.replaceChildren()
  watched.length=0
  const sliders=settings.wrist==='sliders'
  panel.classList.toggle('joint',sliders)
  stepSize.hidden=sliders
  go.textContent=sliders?L('Apply','应用'):L('Hold','保持')
  for(const [ih,h] of cfg.hands.entries()){
    const card=UI('div',panel,'hand '+h.side)
    const side=h.side==='l'?L('Left','左手'):L('Right','右手')
    const title=UI('div',card,'heading')
    UI('strong',title,'',side)
    const xy=UI('span',title)
    watched.push(s=>{
      const x=s.target[h.start+20]*1000,y=s.target[h.start+21]*1000
      xy.textContent=x.toFixed(1)+' / '+y.toFixed(1)+' mm'
    })
    if(sliders){
      const rack=UI('div',card,'rack')
      for(const k of [20,21,...Array.from({length:20},(_,n)=>n)]){
        const id=h.start+k,scale=k>=20?1000:1
        const row=UI('label',rack)
        const label=k===20?L('Travel','平移'):k===21?L('Reach','前伸'):h.order[k]
        UI('span',row,'',label)
        const range=UI('input',row)
        range.type='range'
        range.min=cfg.control[id][0]
        range.max=cfg.control[id][1]
        range.step='any'
        range.ariaLabel=side+' '+label
        const value=UI('output',row)
        const paint=()=>{
          range.value=staged[id]
          value.textContent=(staged[id]*scale).toFixed(k>=20?1:3)
          range.ariaValueText=value.textContent+(k>=20?' mm':' rad')
          row.classList.toggle('changed',Math.abs(active.target[id]-staged[id])>1e-7)
        }
        range.oninput=()=>{staged[id]=+range.value;paint()}
        watched.push(paint)
      }
    }else{
      const actions=UI('div',card,'actions')
      for(const [key,cn,index,direction,unit] of [
        ['← Left','← 左',20,-1,0],['Right →','右 →',20,1,0],
        ['↑ In','↑ 前',21,1,.005],['↓ Out','↓ 后',21,-1,.005],
        ['Roll −','侧转 −',0,-1,.087266],['Roll +','侧转 +',0,1,.087266],
        ['Tilt −','俯仰 −',1,-1,.087266],['Tilt +','俯仰 +',1,1,.087266]
      ]){
        const label=L(key,cn)
        const b=button(actions,label,()=>send(h,'change',index,direction*(unit||shift)),'',side+' · '+label)
        if(unit)b.title+=index>=20?' · 5 mm':' · 5°'
      }
    }
    const info=UI('div',card,'tip-title')
    UI('span',info,'',sliders?L('mm · rad','毫米 · 弧度'):L('Finger · approx. key','手指 · 估计琴键'))
    if(settings.mode==='touch')UI('span',info,'',L('Force · N','接触力 · N'))
    const keys=UI('div',card,'digits')
    for(const [k,name] of (zh?chinese:names).entries()){
      const row=UI('div',keys,'finger')
      const finger=UI('span',row,'finger-id')
      UI('b',finger,'',name)
      const near=UI('span',finger,'note')
      const force=settings.mode==='touch'?UI('span',finger,'force'):null
      watched.push(s=>{
        near.textContent=estimate(cfg,s,h.tips[k])
        if(force){
          const n=s.loads[ih][k]
          force.textContent=n.toFixed(n<10?2:1)
          force.classList.toggle('active',n>.02)
        }
      })
      if(sliders)continue
      for(const [op,en,cn] of [['lift','Lift','抬起'],['press','Press','按住'],['tap','Tap','点按']]){
        const label=L(en,cn)
        button(row,label,()=>send(h,op,k),op,side+' · '+name+' · '+label)
      }
    }
    if(sliders){
      const cancel=button(card,L('Revert edits','撤销调整'),()=>{
        staged.splice(h.start,22,...active.target.slice(h.start,h.start+22))
        watched.forEach(f=>f(active))
      },'ready',side+' · '+L('Revert edits','撤销调整'))
      cancel.title=L('Keep the most recent applied targets','保留上次应用的目标')
    }else button(card,L('Ready pose','预备手型'),()=>send(h,'ready'),'ready',side+' · '+L('Ready pose','预备手型'))
  }
}

function controls(){
  const locked=busy||final
  for(const el of panel.querySelectorAll('button,input'))el.disabled=locked
  for(const el of [duration,travel,go,sustain,wrist,finish])el.disabled=locked
  for(const el of [feedback,taskBox,suite,reset,lang])el.disabled=busy
  halt.disabled=!busy||final
  saved.disabled=busy||!active?.steps
  phase.textContent=busy?L('Moving','执行中'):active?.ended?L('Complete','已完成'):final?L('Incomplete','未完成'):L('Ready','就绪')
}
function render(s){
  active=s
  const i=s.steps,next=track.notes[i]||[]
  display.frame(s,next)
  watched.forEach(f=>f(s))
  sustain.textContent=L('Sustain · ','踏板 · ')+(s.pedal?L('on','开'):L('off','关'))
  sustain.setAttribute('aria-pressed',String(s.pedal))
  target.textContent=L('Next  ','下一格  ')+(s.ended?'—':notes(next))
  actual.textContent=L('Down  ','已按  ')+notes(s.pressed)
  elapsed.textContent=i+' / '+total+'  ·  '+tickCount(i)
  meter.textContent=(final&&!s.ended?L('Incomplete','未完成'):L('Note F1  ','音符 F1  ')+fmt(s.metrics.f1))
  progress.value=i
  score.replaceChildren()
  for(let j=i;j<total;){
    let end=j+1
    while(end<total&&track.notes[end].join()===track.notes[j].join()&&track.sustain[end]===track.sustain[j])end++
    const chunk=UI('span',score,j===i?'current':'')
    UI('b',chunk,'',notes(track.notes[j]))
    UI('small',chunk,'','×'+(end-j)+(track.sustain[j]?L('  PED',' 延音'):''))
    if(score.children.length>=14)break
    j=end
  }
  if(s.ended)UI('strong',score,'',L('End of piece','全曲结束'))
  latest.replaceChildren()
  for(const r of rows.slice(-12).reverse()){
    const symbol=UI('span',latest,'',r.pressed.length?notes(r.pressed):'·')
    symbol.title='#'+r.tick+' · '+notes(r.pressed)
  }
  if(!rows.length)latest.textContent=L('—','—')
}
function complete(){
  final=true
  result.replaceChildren()
  const m=active.metrics
  if(active.ended){
    UI('strong',result,'',L('Note F1','音符 F1')+'  '+fmt(m.f1))
    UI('span',result,'',L('Sustain F1','踏板 F1')+'  '+fmt(m.sustain_f1))
    UI('span',result,'',L('Precision','精确率')+'  '+fmt(m.precision))
    UI('span',result,'',L('Recall','召回率')+'  '+fmt(m.recall))
  }else{meter.textContent=L('Incomplete','未完成');UI('strong',result,'',L('Incomplete · No final score','未完成 · 无最终成绩'))}
  result.hidden=false
  controls()
}
function fault(e){
  busy=false
  complete()
  result.textContent=L('Simulation interrupted. Reset to retry. ','仿真中断，请重置。')+e.message
}
async function send(h,op,index,value){
  if(final||busy)return
  const pending=command(cfg,op==='send'?staged:active.target,h,op,index,value,ticks)
  stop=false;busy=true;controls()
  try{
    for(const action of pending){
      if(active.ended||stop)break
      const t0=performance.now()
      const s=await request({type:'next',expected:active.steps,action})
      rows.push({tick:s.steps,action:[...action],pressed:s.pressed,sustain:s.pedal,ui:settings.wrist,...(s.loads?{loads:s.loads}:{})})
      if(op==='pedal')staged[staged.length-1]=s.target.at(-1)
      else staged=s.target.slice()
      render(s)
      playSound(s)
      const delay=1000*stepTime-performance.now()+t0
      if(delay>0)await new Promise(r=>setTimeout(r,delay))
    }
    busy=false
    if(active.ended)complete()
    else controls()
  }catch(e){fault(e)}
}
function save(){
  const body={suite:'robopianist',version:cfg.source_version,model:cfg.model,mujoco:cfg.version,
    native:track.native,seed:cfg.seed,step_seconds:stepTime,metrics:active.ended?active.metrics:null,
    status:active.ended?'complete':final?'incomplete':'in-progress',ui:settings.wrist,mode:settings.mode,
    key_index:'0=A0, 87=C8',controls:[...cfg.controls,'sustain'],total,rows,events}
  const a=document.createElement('a')
  a.download='robopianist-'+task+'-'+Date.now()+'.json'
  a.href=URL.createObjectURL(new Blob([JSON.stringify(body)],{type:'application/json'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),8000)
}
staged=initial.target.slice()
setup()
busy=false
render(initial)
controls()
