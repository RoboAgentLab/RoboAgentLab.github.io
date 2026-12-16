// Keep one set of sensor canvases. The combined view docks them at the
// camera so the curve keeps its full input resolution even on a laptop.
import { colours } from './scene.js'

const $=id=>document.getElementById(id)
const tabs={both:'bothTab',curve:'drawTab',touch:'touchTab'}
export function selectView(requested,settings,showMini=true) {
  const tactile=settings.mode==='touch'
  const name=tactile&&Object.hasOwn(tabs,requested)?requested:tactile?'both':'curve'
  const combined=name==='both'
  for(const [key,id] of Object.entries(tabs)){
    const el=$(id)
    el.hidden=key!=='curve'&&!tactile
    el.classList.toggle('on',name===key)
    el.setAttribute('aria-pressed',String(name===key))
  }
  const live=$('live')
  const dock=combined?$('view'):$('bodyCard')
  if(live.parentElement!==dock)dock.append(live)
  live.hidden=name==='curve'
  $('chart').hidden=name==='touch'
  $('mini').hidden=!tactile||combined||!showMini
  const zh=settings.zh
  $('caption').textContent=name==='touch'
    ?(zh?'法向力 · 六轴力矩 · 触觉响应':'Normal load · Wrench · Touch')
    :(zh?'横向画线，松手执行 · Esc 取消':'Draw across joints · Release to apply · Esc cancels')
  return name
}

export function wireViews(select) {
  for(const [key,id] of Object.entries(tabs))$(id).onclick=()=>select(key)
}

// The reference is sampled once before a command, never from a draft curve.
// Delta remains visible while the next stroke is drawn, then tracks live load.
export function feedbackStrip(rows) {
  const nodes=rows.map(({row},i)=>{
    row.dataset.finger=i
    row.style.setProperty('--digit',colours[i])
    const delta=document.createElement('output')
    delta.className='loadDelta'
    row.append(delta)
    return delta
  })
  return (force,reference)=>nodes.forEach((node,i)=>{
    const d=force[i]-(reference?.[i]??force[i])
    node.textContent='Δ '+(d>.00499?'+':'')+(Math.abs(d)<.005?'0.00':d.toFixed(2))+' N'
    node.classList.toggle('change',Math.abs(d)>=.005)
  })
}
