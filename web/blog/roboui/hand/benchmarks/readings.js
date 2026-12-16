import {dexReport} from './dex-report.js'
import { colours } from '../scene.js'

export function node(parent,tag,text='',className='') {
  const el=document.createElement(tag)
  el.className=className
  el.textContent=text
  parent.append(el)
  return el
}
export function button(parent,label,fn,className='') {
  const btn=node(parent,'button',label,className)
  btn.onclick=fn
  return btn
}

const names=['th','ff','mf','rf','lf','pa']
const labelFor=(t,i)=>t(['拇指','食指','中指','无名指','小指','掌心'],['Thumb','Index','Middle','Ring','Little','Palm'])[i]
const norm=x=>Math.min(1,Math.log1p(x*7)/Math.log(40))
const fmt=x=>Math.abs(x)<.005?'0.00':x.toFixed(2)

export class Readings {
  constructor(cfg,t) {
    this.t=t
    this.vectors=['piano','dexjoco'].includes(cfg.family)
    this.dual=cfg.hands.length===2
    const parent=document.getElementById('liveSensors')
    parent.replaceChildren()
    parent.className='tactileGrid'
    const groups=cfg.hands[0].fingers?.slice()||[1,2,3,4,0]
    if(cfg.sensors?.some(s=>s.name.startsWith('palm')))groups.push(5)
    this.groups=groups.map(i=>{
      const row=node(parent,'article','','pad')
      row.dataset.finger=i
      row.style.setProperty('--digit',colours[i]||'#7e92ab')
      const head=node(row,'header')
      node(head,'b',labelFor(t,i))
      const amount=node(head,'strong')
      const body=node(row,'div','','squares')
      const channels=[]
      for(const [k,{name}] of (cfg.sensors||[]).entries()) {
        if(!name.startsWith(names[i]))continue
        channels.push({k,name,tick:node(body,'span')})
      }
      if(this.vectors)for(let k=0;k<3;k++)channels.push({k,name:'F'+'xyz'[k],tick:node(body,'span')})
      const single=channels.length<=5
      body.classList.toggle('few',single)
      body.style.setProperty('--columns',single?1:Math.ceil(channels.length/3))
      const delta=node(row,'small')
      const note=node(row,'output')
      const pair=this.dual?['L','R'].map(code=>{
        const part=node(row,'div','','handhalf')
        node(part,'b',code)
        const value=node(part,'strong')
        const diff=node(part,'small')
        const axes=node(part,'div','','squares few')
        const xyz=[0,1,2].map(()=>node(axes,'span'))
        return {value,diff,xyz,part}
      }):[]
      return {i,amount,channels,delta,row,note,single,pair}
    })
    parent.style.setProperty('--pads',groups.length)
  }
  draw(hands,baseline,side) {
    const linked=this.dual&&side===2
    const touch=hands[Math.min(side,hands.length-1)].touch
    if(!touch)return
    const t=this.t
    const deltaText=n=>'Δ '+(n>=.005?'+':'')+fmt(n)+' N'
    for(const {i,amount,channels,delta,row,note,single,pair} of this.groups) {
      row.classList.toggle('linked',linked)
      if(linked) {
        row.classList.toggle('loaded',hands.some(h=>h.touch.loads[i]>.005))
        for(const [j,{value,diff,xyz,part}] of pair.entries()) {
          const {loads,vectors}=hands[j].touch
          value.textContent=fmt(loads[i])+' N'
          diff.textContent=deltaText(loads[i]-(baseline?.[j]?.[i]??loads[i]))
          part.style.setProperty('--gain',norm(loads[i]))
          const components=vectors[i].map((v,k)=>{
            const label='F'+'xyz'[k]+' '+fmt(v)
            xyz[k].textContent=label
            xyz[k].style.setProperty('--gain',norm(Math.abs(v)))
            return label
          })
          part.title=components.join(' · ')+' N'
        }
        continue
      }
      const n=touch.loads[i], change=n-(baseline?.[side]?.[i]??n)
      amount.textContent=fmt(n)+' N'
      delta.textContent=deltaText(change)
      row.classList.toggle('loaded',n>.005)
      const labels=[]
      for(const {tick,name,k} of channels) {
        const v=this.vectors?touch.vectors[i][k]:touch.values[k]
        tick.style.setProperty('--gain',norm(Math.abs(v)))
        tick.title=name+'  '+fmt(v)+' N'
        tick.textContent=single?(this.vectors?name:name.slice(2,5))+' '+fmt(v):''
        if(Math.abs(v)>.005)labels.push(tick.title)
      }
      note.textContent=labels.join(' · ')||t('无接触','No contact')
    }
  }
}

export function scorer(cfg,t) {
  const out=document.getElementById('progress')
  out.replaceChildren()
  out.hidden=false
  if(cfg.family==='dexjoco')return dexReport(cfg,t,out)
  if(cfg.family==='piano') {
    out.className='readout duet'
    const rows=['L','R'].map(l=>{
      const r=node(out,'div')
      node(r,'b',l)
      const notes=[...'CCGGAAG'].map(note=>node(r,'i',note))
      return {notes,mm:node(r,'span')}
    })
    return state=>{
      const m=state.metrics
      rows.forEach(({notes,mm},i)=>{
        notes.forEach((el,j)=>el.className=j<m.notes[i]?'played':j===m.notes[i]?'next':'')
        mm.textContent=m.notes[i]===7?'7 / 7':(Math.max(...m.depth[i])*1000).toFixed(1)+' mm'
      })
    }
  }
  const nail=cfg.sensors?.findIndex(s=>s.name==='S_nail')??-1
  const rows=[
    ['nail',t('钉子受力','Nail force'),1,'N'],
    ['distance',t('误差','Distance'),1000,'mm'],
    ['angle',t('转角差','Rotation'),1,'rad'],
    ['hinge',t('门铰链','Hinge'),1,'rad'],
    ['alignment',t('方向相似度','Alignment'),1,'']
  ].map(([key,label,scale,unit])=>{
    const row=node(out,'div',label+' ')
    const value=node(row,'b')
    node(row,'span',' '+unit)
    return {key,row,value,scale}
  })
  return state=>{
    const m={...state.metrics,nail:nail>=0?state.hands[0].touch?.values[nail]:undefined}
    for(const {key,row,value,scale} of rows) {
      row.hidden=m[key]===undefined||(key==='distance'&&cfg.rotation&&!cfg.position)
      if(!row.hidden)value.textContent=(m[key]*scale).toFixed(scale>1?1:3)
    }
  }
}
