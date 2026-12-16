import { clip } from './math.js'
import { colours } from './scene.js'

const by=id=>document.getElementById(id)
const round=v=>Math.round(v*100)/100
const order=[1,2,3,4,0]
const abbrev=['FF','MF','RF','LF','TH']

export function parseAngles(text,ranges) {
  const parts=text.trim().split(/[\s,，;；]+/)
  if (parts.length!==ranges.length || parts.some(v=>!/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(v))) {
    throw Error('vector')
  }
  return parts.map((s,i)=>{
    const n=Number(s)
    if(!Number.isFinite(n)||n<ranges[i][0]||n>ranges[i][1]) throw Error('range:'+i)
    return n
  })
}

export class Editor {
  constructor(details,settings,act,invalid,locked) {
    const {ranges,joints}=details
    this.zh=settings.zh
    this.sharpa=settings.robot==='sharpa'
    this.t=(ch,en)=>this.zh?ch:en
    this.act=deg=>act({type:'angles',deg})
    this.invalid=invalid
    this.locked=locked
    this.ranges=ranges
    this.n=ranges.length
    this.groupSizes=details.groups||[4,4,4,this.sharpa?5:4,5]
    this.labels=details.labels
    this.fingers=details.fingers||order
    this.names=this.zh?['食指','中指','无名指','小指','拇指']:['Index','Middle','Ring','Little','Thumb']
    this.names=this.fingers.map(i=>this.names[order.indexOf(i)])
    this.base=[]
    this.rows=[]
    this.selected=Array(this.n).fill(true)
    this.canvas=by('curve')
    const node=by('digits')
    node.replaceChildren()
    this.toggles=[]
    this.groupSizes.forEach((count,g)=>{
      const offset=this.rows.length
      const section=document.createElement('section')
      section.style.setProperty('--digit',colours[this.fingers[g]])
      section.innerHTML='<header><b>'+this.names[g]+' <small>'+abbrev[order.indexOf(this.fingers[g])]+'</small></b><button></button></header>'
      const toggle=section.querySelector('button')
      toggle.onclick=()=>{
        const all=this.selected.slice(offset,offset+count).every(Boolean)
        this.selected.fill(!all,offset,offset+count)
        this.refreshSelection()
      }
      this.toggles.push({toggle,offset,count})
      node.append(section)
      for(let j=0;j<count;j++){
        const i=offset+j
        const row=document.createElement('div')
        const label=this.names[g]+' J'+j
        const title=joints[i]+' · '+ranges[i][0]+'° – '+ranges[i][1]+'°'
        row.title=title
        row.innerHTML='<label><input type="checkbox" checked><span>J'+j+' '+this.axis(g,j)+'</span></label>'+
          '<input type="range" step="0.1"><input type="number" step="any">'
        const [check,slider,num]=row.querySelectorAll('input')
        check.setAttribute('aria-label',this.t('联动 ','Link ')+label)
        slider.setAttribute('aria-label',label)
        num.setAttribute('aria-label',label+this.t(' 角度',' degrees'))
        num.min=slider.min=ranges[i][0]
        num.max=slider.max=ranges[i][1]
        check.onchange=()=>{this.selected[i]=check.checked; this.refreshSelection()}
        slider.oninput=()=>this.draft(this.base.map((x,k)=>k===i?Number(slider.value):x))
        slider.onchange=()=>this.send()
        num.onchange=()=>{
          if(this.locked())return
          const x=num.valueAsNumber
          if(!Number.isFinite(x)||x<ranges[i][0]||x>ranges[i][1]) {
            num.value=round(this.base[i])
            this.invalid('range:'+i)
            return
          }
          this.draft(this.base.map((v,k)=>k===i?x:v))
          this.send()
        }
        num.onkeydown=e=>{
          if(e.key==='Enter') {e.preventDefault();num.blur()}
          if(e.key==='Escape') {num.value=round(this.base[i]);num.blur()}
        }
        this.rows.push({g,j,check,slider,num,row})
        section.append(row)
      }
    })
    this.refreshSelection()
    by('selectAll').onclick=()=>{this.selected.fill(true);this.refreshSelection()}
    by('clear').onclick=()=>{this.selected.fill(false);this.refreshSelection()}
    by('adjust').oninput=()=>this.offset(Number(by('adjust').value))
    by('adjust').onchange=()=>this.send()
    by('minus').onclick=()=>{this.offset(-5);this.send()}
    by('plus').onclick=()=>{this.offset(5);this.send()}
    by('execute').onclick=()=>this.submit()
    by('angles').oninput=()=>this.fit()
    by('angles').onkeydown=e=>{
      if(e.key==='Enter') {e.preventDefault();this.submit()}
      if(e.key==='Escape')this.cancel()
    }
    by('count').textContent=this.n+this.t(' 轴 · 单位 °',' axes · degrees')
    by('order').textContent=this.names.join('  →  ')
    this.canvas.onpointerdown=e=>{
      if(this.locked()||this.pen||e.button!==0||!e.isPrimary)return
      e.preventDefault()
      this.canvas.setPointerCapture(e.pointerId)
      this.pending=this.base.slice()
      this.pen={last:null,id:e.pointerId,path:[]}
      this.stroke(e)
    }
    this.canvas.onpointermove=e=>{
      if(!this.pen||this.pen.id!==e.pointerId)return
      const list=e.getCoalescedEvents?.()
      if(list?.length) list.forEach(p=>this.stroke(p))
      else this.stroke(e)
    }
    this.canvas.onpointerup=e=>{
      if(!this.pen||this.pen.id!==e.pointerId)return
      this.stroke(e)
      this.pen=null
      this.send()
    }
    this.canvas.onlostpointercapture=()=>{if(this.pen)this.cancel()}
    this.escape=e=>{if(e.key==='Escape'&&(this.pen||this.pending))this.cancel()}
    window.addEventListener('keydown',this.escape)
    this.resize=new ResizeObserver(()=>{this.draw();this.fit()})
    this.resize.observe(this.canvas)
  }
  axis(g,j) {
    if(this.labels)return this.labels[this.groupSizes.slice(0,g).reduce((a,b)=>a+b,0)+j]
    if(g===4) {
      const a=this.sharpa?['对掌','侧摆','近屈','侧摆','末屈']:['对掌','旋转','根屈','中屈','末屈']
      const b=this.sharpa?['CMC','Abd','MCP','Abd','IP']:['CMP','CMR','MCP','PIP','DIP']
      return this.zh?a[j]:b[j]
    }
    const list=this.zh?['侧摆','根屈','中屈','末屈']:['Abd','MCP','PIP','DIP']
    if(g===3&&this.sharpa) list.unshift(this.t('掌屈','CMC'))
    return list[j]
  }
  set(target,measured) {
    this.base=target.slice()
    this.measured=measured
    this.cancel()
  }
  refreshSelection() {
    const n=this.selected.filter(Boolean).length
    this.rows.forEach(({check},i)=>{check.checked=this.selected[i]})
    this.toggles.forEach(({toggle,offset,count},g)=>{
      const all=this.selected.slice(offset,offset+count).every(Boolean)
      toggle.textContent=all?this.t('取消整指','Unlink'):this.t('勾选整指','Link all')
      toggle.setAttribute('aria-label',this.names[g]+' '+toggle.textContent)
    })
    by('selected').textContent=n+' / '+this.n+this.t(' 已选',' linked')
    for(const name of ['adjust','minus','plus']) by(name).disabled=!n
  }
  offset(dx) {
    if(this.locked())return
    by('shift').textContent=(dx>0?'+':'')+dx+'°'
    this.draft(this.base.map((v,i)=>this.selected[i]?round(clip(v+dx,...this.ranges[i])):v))
  }
  draft(values) {
    this.pending=values
    this.fields(values)
    this.draw()
  }
  fields(values) {
    let block=''
    this.rows.forEach(({j,slider,num,row},i)=>{
      const n=round(values[i])
      num.value=n
      slider.value=n
      if(this.measured) row.dataset.current=this.measured[i].toFixed(1)
      block+=(i?j?' ':'   ':'')+n
    })
    by('angles').value=block
    if(!this.pen)this.fit()
  }
  fit() {
    const box=by('angles')
    if(!box.clientWidth)return
    box.style.height='auto'
    box.style.height=Math.min(108,box.scrollHeight+2)+'px'
  }
  send() {
    const next=this.pending
    this.cancel()
    if(next && !this.locked() && next.some((v,i)=>Math.abs(v-this.base[i])>1e-5)) this.act(next)
  }
  submit() {
    if(this.locked()) return
    let next
    try { next=parseAngles(by('angles').value,this.ranges) }
    catch(e) { this.invalid(e.message); return }
    this.act(next)
  }
  cancel() {
    this.pending=this.pen=null
    this.highlight?.classList.remove('drawing')
    this.highlight=null
    by('adjust').value=0
    by('shift').textContent='0°'
    if(this.base.length) this.fields(this.base)
    this.draw()
  }
  box() {
    const {width:w,height:h,left,top}=this.canvas.getBoundingClientRect()
    const x=w>500?30:12, y=46
    return {w,h,left,top,x,y,dx:(w-x-8)/this.n,dy:h-y-30}
  }
  stroke(e) {
    const {left,top,x,y,dx,dy}=this.box()
    const k=clip((e.clientX-left-x)/dx,0,this.n-.0001)
    const z=clip(1-(e.clientY-top-y)/dy,0,1)
    const finger=this.fingers[this.rows[Math.floor(k)].g]
    if(this.highlight?.dataset.finger!==String(finger)){
      this.highlight?.classList.remove('drawing')
      this.highlight=by('liveSensors').querySelector('[data-finger="'+finger+'"]')
      this.highlight?.classList.add('drawing')
    }
    const prev=this.pen.last||[k,z]
    for(let i=Math.floor(Math.min(k,prev[0]));i<=Math.floor(Math.max(k,prev[0]));i++) {
      const t=i===Math.floor(k)||k===prev[0]?1:clip((i+.5-prev[0])/(k-prev[0]),0,1)
      const v=prev[1]+(z-prev[1])*t,[a,b]=this.ranges[i]
      this.pending[i]=clip(Math.round(a+(b-a)*v),a,b)
    }
    this.pen.last=[k,z]
    this.pen.path.push([k,z])
    this.draft(this.pending)
  }
  draw() {
    if(!this.base.length)return
    const {w,h,x,y,dx,dy}=this.box()
    if (w<1||h<1)return
    const r=Math.min(devicePixelRatio,2)
    const canvas=this.canvas
    canvas.width=Math.round(r*w); canvas.height=Math.round(r*h)
    const ctx=canvas.getContext('2d')
    ctx.scale(r,r)
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.lineJoin='round'
    ctx.lineCap='round'
    const px=i=>x+(i+.5)*dx
    const py=(i,v)=>y+dy*(1-(v-this.ranges[i][0])/(this.ranges[i][1]-this.ranges[i][0]))
    for(const {offset,count} of this.toggles) {
      const g=this.rows[offset].g, col=colours[this.fingers[g]]
      ctx.fillStyle=col+'0c'
      ctx.fillRect(x+offset*dx,y-8,count*dx,dy+16)
      ctx.strokeStyle='#dae0e8'
      ctx.lineWidth=.7
      ctx.strokeRect(x+offset*dx,y-8,count*dx,dy+16)
      ctx.font='600 12px system-ui'
      ctx.fillStyle=col
      ctx.fillText(this.names[g],x+(offset+count/2)*dx,9)
    }
    ctx.setLineDash([3,4])
    ctx.strokeStyle='#d6dfe9'
    for (const yy of [y,y+dy]) {
      ctx.beginPath(); ctx.moveTo(x,yy); ctx.lineTo(x+dx*this.n,yy); ctx.stroke()
    }
    ctx.setLineDash([])
    if(w>500){
      ctx.font='10px system-ui'
      ctx.fillStyle='#647387'
      ctx.fillText(this.t('上限','max'),11,y)
      ctx.fillText(this.t('下限','min'),11,y+dy)
    }
    const line=(points,color,width)=>{
      ctx.beginPath()
      points.forEach(([a,b],i)=>i===0?ctx.moveTo(a,b):ctx.lineTo(a,b))
      ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke()
    }
    const vals=this.pending||this.base
    const trace=a=>a.map((v,i)=>[px(i),py(i,v)])
    if(this.pending) line(trace(this.base),'#bfcbd7',1)
    if(this.pen) line(this.pen.path.map(([k,z])=>[x+k*dx,y+dy*(1-z)]),'#182c42',2)
    else line(trace(vals),'#6f839b',1.45)
    this.rows.forEach(({g,j},i)=>{
      const col=colours[this.fingers[g]]
      ctx.fillStyle='#263d54'
      ctx.font='600 '+(dx<21?9:11)+'px system-ui'
      ctx.fillText(String(Math.round(vals[i])),px(i),28,dx-1)
      ctx.fillStyle='#607389'
      ctx.font='10px system-ui'
      ctx.fillText('J'+j,px(i),h-8)
      const point=(value,fg,bg,size)=>{
        ctx.beginPath()
        ctx.arc(px(i),py(i,value),size,0,Math.PI*2)
        ctx.lineWidth=1.25;ctx.fillStyle=fg;ctx.strokeStyle=bg;ctx.fill();ctx.stroke()
      }
      if(this.pending)point(this.base[i],'white',col,3.1)
      else if(this.measured && Math.abs(this.measured[i]-vals[i])>1)
        point(clip(this.measured[i],...this.ranges[i]),'white',col,3)
      point(vals[i],col,'white',3.75)
    })
  }
  dispose() {
    window.removeEventListener('keydown',this.escape)
    this.resize.disconnect()
  }
}
