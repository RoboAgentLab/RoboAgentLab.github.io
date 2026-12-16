import { clip } from '../math.js'
import { wristModes } from '../wrist-modes.js'

const $=id=>document.getElementById(id)
const pair=['a','d','s','w','q','e','j','l','k','i','u','o','f','h','v','b']
export const nativeModes=['sliders','jog','keys','drag','pose','path']
export function axisSpecs(cfg) {
  return cfg.hands[0].wrist.map(({id,axis,linear})=>({
    axis,unit:linear?'mm':'°',range:cfg.control[id].map((n,i)=>
      (i?Math.floor:Math.ceil)(n*(linear?1000:180/Math.PI)*100+(i?1e-7:-1e-7))/100)
  }))
}
export function nativeGuide(cfg,mode,t) {
  const summary=axisSpecs(cfg).map(({axis,unit,range:[a,b]},i)=>axis+' ['+a+', '+b+'] '+unit+
    (mode==='keys'?' '+pair[i*2].toUpperCase()+'/'+pair[i*2+1].toUpperCase():'')).join(' · ')
  const text={
    sliders:['从下拉框选择轴，拖动滑杆，松开执行。','Choose an axis, drag the slider, then release.'],
    jog:['选增量，按对应轴的 − 或 +。','Choose the increment and press − or + for the chosen axis.'],
    keys:['选步长，用各轴旁的按键对减小或增加。','Use the displayed key pairs to decrease or increase individual targets.'],
    drag:['拖动二维面板同时控制两根腕轴，横向调 WRJ1，向上增大 WRJ0。其余臂轴用数值输入。','Drag the pad to adjust both wrist axes together. Right increases WRJ1 and up increases WRJ0. Use numeric targets for arm axes.'],
    pose:['输入各轴绝对目标，点击执行。','Enter absolute axis targets and click Execute.'],
    path:['输入各轴目标并记点，依次执行。Esc 取消剩余点。','Enter targets, queue points, then execute in order. Esc cancels the remaining queue.']
  }
  return wristModes[mode][t(0,1)]+' · '+t(...text[mode])+'\n'+summary
}

// Shadow and Adroit have a fixed base or constrained arm. No Cartesian
// teleports. Every interface here targets the actuators in the original XML.
export class JointWrist {
  constructor(options) {
    Object.assign(this,options)
    this.axes=axisSpecs(this.cfg)
    this.unit=5
    this.activeAxis=this.axes.length-2
    this.arr=Array(this.axes.length).fill(0)
    this.parent=$('wristInputs')
    this.queue=[]
    this.ui=$('wristUI')
    this.ui.replaceChildren(...nativeModes.map(id=>new Option(wristModes[id][this.t(0,1)],id)))
    this.ui.onchange=()=>{this.ui.blur();this.select(this.ui.value);this.change(this.mode)}
    this.select(nativeModes.includes(this.settings.wrist)?this.settings.wrist:'sliders')
    this.onKey=e=>{
      if(e.key==='Escape')this.cancel()
      if(this.mode!=='keys'||this.locked()||$('dialog').open||e.ctrlKey||e.altKey||e.metaKey||e.repeat)return
      if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return
      const i=pair.indexOf(e.key.toLowerCase())
      if(i<0||i>=this.axes.length*2)return
      e.preventDefault()
      this.adjust(i>>1,i%2?1:-1)
    }
    window.addEventListener('keydown',this.onKey)
  }
  cancel() {
    this.queue=[]
    this.running=false
    if(this.add)this.add.textContent=this.t('记点','Add')
    this.show()
  }
  select(mode) {
    this.cancel()
    this.mode=this.ui.value=this.settings.wrist=mode
    this.ui.title=nativeGuide(this.cfg,mode,this.t)
    $('wrist').dataset.mode=mode
    this.parent.replaceChildren()
    this.add=this.axis=this.slider=this.pad=this.point=null
    this.fields=[]
    const el=(tag,text='',parent=this.parent)=>{
      const item=document.createElement(tag)
      item.textContent=text
      parent.append(item)
      return item
    }
    if(['jog','keys'].includes(mode)) {
      const step=el('select')
      step.add(new Option('1','1'));step.add(new Option('5','5'));step.add(new Option('10','10'))
      step.value=String(this.unit)
      step.onchange=()=>{this.unit=Number(step.value);step.blur()}
      step.setAttribute('aria-label',this.t('步长','Step'))
      const grid=el('div')
      grid.className='axisPairs'
      this.axes.forEach(({axis,unit,range},i)=>{
        const wrap=el('div','',grid)
        wrap.title=axis+' · '+range.join(' … ')+unit
        const a=el('button','−',wrap)
        const v=el('small',axis,wrap)
        const b=el('button','+',wrap)
        this.fields.push(v)
        a.onclick=()=>this.adjust(i,-1)
        b.onclick=()=>this.adjust(i,1)
        for(const [button,k] of [[a,0],[b,1]]) {
          button.setAttribute('aria-label',axis+' '+button.textContent)
          if(mode==='keys')button.textContent=pair[i*2+k].toUpperCase()
        }
      })
    } else if(mode==='sliders') {
      this.axis=el('select')
      this.axis.setAttribute('aria-label',this.t('控制轴','Axis'))
      this.axes.forEach((a,i)=>this.axis.add(new Option(a.axis+(a.unit==='mm'?' (mm)':' (°)'),i)))
      this.axis.value=String(this.activeAxis)
      this.slider=el('input')
      this.slider.type='range'
      this.slider.step='0.01'
      this.slider.id='nativeSlider'
      this.axis.onchange=()=>{this.activeAxis=Number(this.axis.value);this.show()}
      this.slider.oninput=()=>{this.readout(Number(this.slider.value))}
      this.slider.onchange=()=>{
        const target=this.arr.slice()
        target[this.activeAxis]=Number(this.slider.value)
        this.apply(target)
      }
    } else {
      const last=mode==='drag'?this.axes.length-2:this.axes.length
      this.axes.slice(0,last).forEach(({axis,unit,range},i)=>{
        const label=el('label',axis)
        label.title=range.join(' … ')+' '+unit
        const field=el('input','',label)
        this.fields.push(field)
        field.type='number'
        field.step='any'
        field.min=range[0]
        field.max=range[1]
        field.setAttribute('aria-label',axis+' '+unit)
        field.onkeydown=e=>{if(e.key==='Enter')this.next()}
      })
      if(mode==='drag') {
        const pad=this.pad=el('div','WRJ1 →    WRJ0 ↑')
        pad.id='nativePad'
        this.point=el('i','',pad)
        const draw=e=>{
          const r=pad.getBoundingClientRect()
          const uv=[(e.clientX-r.left)/r.width,1-(e.clientY-r.top)/r.height].map(x=>clip(x,0,1))
          this.point.style.left=uv[0]*100+'%'
          this.point.style.bottom=uv[1]*100+'%'
          return uv.map((x,i)=>{
            const [a,b]=this.axes[last+i].range
            return Math.round(100*(a+x*(b-a)))/100
          })
        }
        pad.onpointerdown=e=>{if(!this.locked()){pad.setPointerCapture(e.pointerId);draw(e)}}
        pad.onpointermove=e=>{if(pad.hasPointerCapture(e.pointerId))draw(e)}
        pad.onpointerup=e=>{if(pad.hasPointerCapture(e.pointerId))this.apply(this.values().concat(draw(e)))}
        pad.onlostpointercapture=()=>this.show()
      }
      if(mode==='path') {
        this.add=el('button',this.t('记点','Add'))
        this.add.id='addPoint'
        this.add.onclick=()=>{
          if(!this.valid(this.values()))return
          this.queue.push(this.values())
          this.add.textContent=this.t('记点','Add')+' '+this.queue.length
        }
      }
      if(mode!=='drag'||last) {
        const go=el('button',this.t('执行','Execute'))
        go.id='wristApply'
        go.className='primaryBtn'
        go.onclick=()=>this.next()
      }
    }
    this.show()
  }
  valid(target) {
    const match=target.every((x,i)=>Number.isFinite(x)&&x>=this.axes[i].range[0]&&x<=this.axes[i].range[1])
    if(!match)this.toast(this.t('请检查各轴范围','Check the limits of each axis'))
    return match
  }
  values(){return this.fields.map(el=>el.valueAsNumber)}
  next() {
    if(this.locked())return
    this.running=!!this.queue.length
    const point=this.queue.shift()||this.values()
    if(this.add)this.add.textContent=this.t('记点','Add')+(this.queue.length?' '+this.queue.length:'')
    this.apply(point.concat(this.arr.slice(point.length)))
  }
  adjust(i,s) {
    if(this.locked())return
    const target=this.arr.slice()
    target[i]=clip(target[i]+s*this.unit,...this.axes[i].range)
    this.apply(target)
  }
  apply(base) {
    if(this.locked()||!this.valid(base))return
    this.send({type:'native',base,via:this.mode})
  }
  readout(v) {
    const i=this.activeAxis
    $('offset').textContent=v.toFixed(1)+this.axes[i].unit+'   ·   '+this.t('实测 ','actual ')+
      (this.measured?.[i]||0).toFixed(1)+this.axes[i].unit
  }
  show() {
    $('offset').hidden=!this.slider
    if(this.slider) {
      const i=this.activeAxis
      const {axis,range:[lo,hi]}=this.axes[i]
      Object.assign(this.slider,{min:lo,max:hi,value:this.arr[i]})
      this.slider.setAttribute('aria-label',axis)
      this.readout(this.arr[i])
    }
    this.fields?.forEach((field,i)=>{
      const v=Math.round(100*this.arr[i])/100
      if(field.tagName==='INPUT')field.value=v
      else field.textContent=this.axes[i].axis+' '+Math.round(v)
    })
    if(this.point)for(let i=0;i<2;i++) {
      const k=this.axes.length-2+i, [a,b]=this.axes[k].range
      this.point.style[i?'bottom':'left']=(this.arr[k]-a)/(b-a)*100+'%'
    }
  }
  sync(hand,finished) {
    if(!finished)return
    this.arr=hand.base.slice()
    this.measured=hand.current
    this.show()
    if(this.running) {
      if(!this.locked()&&this.queue.length)this.next()
      else this.cancel()
    }
  }
  dispose(){window.removeEventListener('keydown',this.onKey)}
}
