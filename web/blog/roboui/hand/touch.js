import { clip } from './math.js'
import { colours } from './scene.js'

const labels=['Fx','Fy','Fz','Tx','Ty','Tz']
const w=96,h=72
const bytes=n=>new Uint8ClampedArray(n)
const channel=bytes(w*h*4)
for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
  const u=2*i/w-1,v=2*j/h-1,s=clip(1.18-.45*u*u-.48*v*v,.12,1)
  const k=4*(i+j*w)
  channel[k]=(148+48*u-7*v)*s
  channel[k+1]=(179-23*u-30*v)*s
  channel[k+2]=(181-58*u+26*v)*s
  channel[k+3]=255
}

function dot(c,x,y,size,fill) {
  c.fillStyle=fill
  c.beginPath()
  c.arc(x,y,size,0,Math.PI*2)
  c.fill()
}

// Browser optical surrogate. Project contact points in pad coordinates and
// show the local indentation gradient and tangential force as marker motion.
// This is a qualitative visualization, not the Isaac/optical sensor pipeline.
class Optics {
  constructor(root,digit,left) {
    this.digit=digit
    this.left=left
    this.depth=new Float32Array(w*h)
    this.markers=[]
    const canvas=root.querySelectorAll('canvas')
    this.rgb=canvas[0].getContext('2d')
    this.field=canvas[1].getContext('2d')
    this.map=canvas[2].getContext('2d')
    this.image=this.rgb.createImageData(w,h)
    this.tint=this.map.createImageData(w,h)
  }
  draw(patches) {
    if(!patches.length && this.idle) return 0
    this.idle=!patches.length
    const d=this.depth, img=this.image.data, tint=this.tint.data
    d.fill(0)
    let peak=0, du=0,dv=0
    // For a firm grasp, the global collision tolerance can be much smaller
    // than elastomer compression. Pool nearby normal loads to estimate the
    // response of a 5 N/mm spring. Keep that estimate out of the referee.
    for(const {p,f,load,depth} of patches) {
      const localLoad=patches.reduce((sum,c)=>{
        const r2=(c.p[0]-p[0])**2+(c.p[1]-p[1])**2+(c.p[2]-p[2])**2
        return sum+c.load*Math.exp(-r2/.000018)
      },0)
      const px=this.digit?-p[1]:p[2]*(this.left?-1:1)
      const py=this.digit?p[2]:p[1]*(this.left?-1:1)
      const cx=w*clip(.5+px/.026,.08,.92)
      const cy=h*clip(.5-(py-(this.digit?.021:.023))/.031,.09,.91)
      const z=clip(Math.max(depth,localLoad/5),0,4), r2=65+z*116
      du+=clip((this.digit?-f[1]:f[2]*(this.left?-1:1))/(.1+load),-1,1)
      dv-=clip((this.digit?f[2]:f[1]*(this.left?-1:1))/(.1+load),-1,1)
      peak=Math.max(peak,z)
      for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
        const q=1-((i-cx)**2+.78*(j-cy)**2)/r2
        if(q>0) d[i+j*w]=Math.max(d[i+j*w],z*q*q)
      }
    }
    img.set(channel)
    tint.fill(0)
    const gain=295/Math.sqrt(clip(peak,.08,1.2))
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      const i=x+w*y,k=i*4,z=d[i]
      const value=Math.pow(clip(z/2,0,1),.42)
      tint[k]=6+116*value
      tint[k+1]=9+198*value
      tint[k+2]=35+91*value
      tint[k+3]=255
      if(!z)continue
      const u=gain*(d[x+1<w?i+1:i]-d[x?i-1:i])
      const v=gain*(d[y+1<h?i+w:i]-d[y?i-w:i])
      img[k]+=u+v*.36
      img[k+1]+=v*.88-u*.52
      img[k+2]-=v*.68+u*.53
    }
    this.rgb.putImageData(this.image,0,0)
    this.map.putImageData(this.tint,0,0)
    const c=this.field
    c.fillStyle='#08131f'
    c.fillRect(0,0,192,144)
    this.markers=[]
    for(let y=4;y<=67;y+=7) for(let x=7;x<w-3;x+=9) {
      const i=x+w*y,z=d[i]
      const dx=(d[i-1]-d[i+1])*4+clip(du,-1,1)*Math.sqrt(z)*1.25
      const dy=(d[i-w]-d[i+w])*4+clip(dv,-1,1)*Math.sqrt(z)*1.25
      this.markers.push([x,y,Number(dx.toFixed(3)),Number(dy.toFixed(3))])
      dot(this.rgb,x+dx,y+dy,1.16,'rgba(13,22,36,.38)')
      dot(c,2*x,2*y,1.55,'#87a1b7')
      if(z>.002) {
        c.strokeStyle='#f6c165'
        c.lineWidth=2.05
        c.beginPath()
        c.moveTo(2*x,2*y)
        c.lineTo(2*x+8*dx,2*y+8*dy)
        c.stroke()
        dot(c,2*x+8*dx,2*y+8*dy,1.6,'#ffca6b')
      }
    }
    return peak
  }
}

function paintSharpa(canvas,map) {
  const ctx=canvas.getContext('2d'),img=ctx.createImageData(30,30)
  for(let i=0;i<map.length;i++) {
    const c=map[i],s=c>0?Math.sqrt((c-1)/254):0
    const k=(899-i)*4
    img.data[k]=c?23+s*s*235:8
    img.data[k+1]=c?54+Math.min(s*325,191):17
    img.data[k+2]=c?76+(s<.65?s*225:147-(s-.65)*500):29
    img.data[k+3]=255
  }
  ctx.putImageData(img,0,0)
}

const fmt=(value,d=3)=>(Math.abs(value)<.5/10**d?0:value).toFixed(d)
const digitsEn=['Thumb','Index','Middle','Ring','Little']
const digitsZh=['拇指','食指','中指','无名指','小指']
const axesHtml=labels.map(k=>'<span>'+k+'</span><b></b><em><i></i></em>').join('')

export class Sensors {
  constructor(root,{zh,robot},side=1) {
    this.root=root
    const revo=robot==='revo', lang=(a,b)=>zh?a:b
    this.revo=revo
    root.classList.toggle('w01',!revo)
    root.innerHTML='<div class="labels">'+(revo
      ? '<span>'+lang('光学估算','Est. RGB')+'</span><span>'+lang('位移 ×4','Motion ×4')+'</span><span>'+lang('压深 mm','Depth mm')+'</span>'
      : '<span>'+lang('触觉阵列','Tactile map')+'</span><span>'+lang('压深与滑速','Depth & slip')+'</span>')+
      '<span>'+lang('六轴力','Wrench')+' · N / N·mm</span></div>'
    this.rows=(zh?digitsZh:digitsEn).map((digit,i)=>{
      const row=document.createElement('div')
      row.className='sensor'
      row.innerHTML='<header><span>'+digit+'</span><strong></strong><small></small></header>'+
        '<div class="readings">'+ (revo
          ? '<canvas width="96" height="72"></canvas><canvas width="192" height="144"></canvas><canvas width="96" height="72"></canvas>'
          : '<canvas width="30" height="30"></canvas><div class="slip"></div>')+
        '<div class="axes">'+axesHtml+'</div></div>'
      root.append(row)
      return {row,sim:revo?new Optics(row,i,side===0):null,map:row.querySelector('canvas'),
        values:row.querySelectorAll('.axes b'),bars:row.querySelectorAll('.axes i'),
        normal:row.querySelector('strong'),depth:row.querySelector('small'),slip:row.querySelector('.slip')}
    })
  }
  estimates() {
    if(!this.revo)return
    return this.rows.map(({sim})=>({
      image_png:sim.rgb.canvas.toDataURL(),width:w,height:h,
      depth_um:Uint16Array.from(sim.depth,v=>Math.round(v*1000)),
      markers_xy_dx_dy_px:sim.markers
    }))
  }
  update(data) {
    this.rows.forEach(({sim,map,values,bars,normal,depth,slip,row},i)=>{
      const f=data.force[i]
      row.classList.toggle('pressed',f>=.001)
      normal.textContent=fmt(f,2)+' N'
      if(this.revo) depth.textContent=fmt(sim.draw(data.patches[i]),2)+' mm'
      else {
        const t=data.fingers[i]
        paintSharpa(map,t.map)
        slip.innerHTML=fmt(t.depth,3)+' mm<br>'+fmt(t.speed,2)+' mm/s'
      }
      data.axes[i].forEach((n,k)=>{
        values[k].textContent=(n>=.0005?'+':'')+fmt(n)
        const value=clip(n/(k<3?Math.max(.4,f):Math.max(7,f*26)),-1,1)
        bars[k].style.transform='scaleX('+value+')'
      })
    })
  }
}

function outline(ctx,points,left) {
  ctx.save()
  ctx.scale(left?-1:1,-1)
  ctx.lineCap='round'
  ctx.lineJoin='round'
  for (const [fill,pad] of [['#425a70',1.8],['#1b2a3a',0]]) {
    ctx.fillStyle=ctx.strokeStyle=fill
    ctx.beginPath()
    ctx.moveTo(-26,-3)
    for (const [x,y] of [[26,-3],[27,8],[41,24],[47,72],[40,99],[-40,99],[-48,62],[-40,20],[-26,6]])
      ctx.lineTo(x,y)
    ctx.closePath()
    ctx.lineWidth=pad+1
    ctx.stroke()
    ctx.fill()
    for (const side of ['thumb','index','middle','ring','little']) {
      const means=['mcp','pip','tip'].map(k=>{
        const xy=points.find(r=>r.region===side+'_'+k).xy
        return [xy.reduce((a,p)=>a+p[0],0)/xy.length*(left?-1:1),xy.reduce((a,p)=>a+p[1],0)/xy.length]
      })
      const [a,b,e]=means
      const dx=e[0]-a[0],dy=e[1]-a[1],l=Math.hypot(dx,dy)
      ctx.beginPath()
      ctx.moveTo(a[0]-dx/l*44,a[1]-dy/l*44)
      ctx.lineTo(...a)
      ctx.lineTo(...b)
      ctx.lineTo(...e)
      ctx.lineWidth=(side==='thumb'?26:22)+pad
      ctx.stroke()
    }
  }
  ctx.restore()
}

export class Palm {
  constructor(root,regions,side,zh) {
    this.regions=regions
    this.left=side===0
    this.zh=zh
    this.canvas=root.querySelector('canvas')
    this.info=root.querySelector('output')
    this.base=document.createElement('canvas')
    const W=this.canvas.width= this.base.width=880
    const H=this.canvas.height=this.base.height=700
    const ctx=this.base.getContext('2d')
    this.tx=[2.65,0,0,2.65,W/2+(this.left?42:-42),H-41]
    ctx.setTransform(...this.tx)
    outline(ctx,regions,this.left)
    this.dots=[]
    this.palm=regions.find(r=>r.region==='palm')
    ctx.strokeStyle='#57738a'
    ctx.lineWidth=.44
    for(const {xy,start} of regions) {
      const X=xy.map(v=>v[0]),Y=xy.map(v=>-v[1])
      ctx.beginPath()
      ctx.roundRect(Math.min(...X)-2,Math.min(...Y)-2,Math.max(...X)-Math.min(...X)+4,Math.max(...Y)-Math.min(...Y)+4,2)
      ctx.stroke()
      xy.forEach(([x,y],j)=>{
        this.dots[start+j]=[x,-y]
        dot(ctx,x,-y,1.42,'#47617b')
      })
    }
    this.ids=regions.flatMap(r=>r.ids)
    this.canvas.title=zh?'放大查看采样点':'Inspect individual samples'
  }
  update(values) {
    const ctx=this.canvas.getContext('2d')
    ctx.setTransform(1,0,0,1,0,0)
    ctx.clearRect(0,0,this.canvas.width,this.canvas.height)
    ctx.drawImage(this.base,0,0)
    ctx.setTransform(...this.tx)
    let count=0,palm=0,peak=0
    const {start,stop}=this.palm
    values.forEach((value,i)=>{
      if(value<.001)return
      count++
      if(i>=start && i<stop)palm++
      peak=Math.max(peak,value)
      const [x,y]=this.dots[i]
      dot(ctx,x,y,4.7,'rgba(69,249,203,.22)')
      dot(ctx,x,y,2.35,'hsl('+(171-165*Math.min(value,1))+',92%,65%)')
    })
    this.info.innerHTML=(this.zh?'响应':'Active')+' <b>'+count+' / '+values.length+'</b>'+
      '<br>'+(this.zh?'掌面':'Palm')+' <b>'+palm+' / '+(stop-start)+'</b>'+
      '<br>'+(this.zh?'最大值':'Max')+' <b>'+fmt(peak)+'</b>'
  }
}

export function forceCells(element,zh) {
  element.innerHTML=(zh?digitsZh:digitsEn).map((name,i)=>
    '<div style="--digit:'+colours[i]+'"><span>'+name+'</span><b>0.00</b><i></i></div>').join('')
  return touch=>Array.from(element.children).forEach((cell,i)=>{
    cell.children[1].textContent=fmt(touch.force[i],2)
    cell.children[2].style.transform='scaleX('+Math.min(touch.force[i]/6,1)+')'
    cell.title=(zh?'本次动作峰值 ':'Last action peak ')+fmt(touch.peak[i],2)+' N'
  })
}
