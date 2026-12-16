// A close-up always refers to a single physics frame. Changing the selected
// taxel or finger never advances the simulated clock.
const tag=(type,parent,content)=>{
  const el=document.createElement(type)
  if(content!=null)el.textContent=content
  parent.append(el)
  return el
}

function zoomable(el,label,show) {
  el.setAttribute('role','button')
  el.setAttribute('aria-label',label)
  el.title=label
  el.tabIndex=0
  el.onclick=show
  el.onkeydown=e=>{
    if(e.key===' '||e.key==='Enter'){e.preventDefault();show()}
  }
}

function detail(root,readout,index) {
  const wrapper=tag('div',root)
  wrapper.className='magnified'+(readout.revo?'':' w01')
  const labels=readout.root.querySelector('.labels').cloneNode(true)
  const row=readout.rows[index].row
  const image=row.querySelector('.readings').cloneNode(true)
  image.querySelectorAll('canvas').forEach((c,k)=>{
    c.getContext('2d').drawImage(row.querySelectorAll('canvas')[k],0,0)
  })
  for(const [i,channel] of Array.from(image.children).entries()){
    const group=tag('section',wrapper)
    tag('header',group,labels.children[i].textContent)
    group.append(channel)
  }
}

function inspectMap(root,map,data,t) {
  const board=tag('div',root)
  board.className='taxels'
  const canvas=tag('canvas',board)
  canvas.width=map.canvas.width
  canvas.height=map.canvas.height
  canvas.tabIndex=0
  canvas.setAttribute('aria-label',t('采样点分布','Sample map'))
  const ctx=canvas.getContext('2d'), info=tag('section',board)
  const id=tag('strong',info)
  const response=tag('output',info)
  const points=map.dots.map(([x,y])=>[x*map.tx[0]+map.tx[4],y*map.tx[3]+map.tx[5]])
  const {pressure,raw_pressure:raw}=data
  const step=tag('input',info)
  step.type='range'
  step.setAttribute('aria-label',t('采样点序号','Sample index'))
  step.min=0
  step.max=pressure.length-1
  step.oninput=()=>show(Number(step.value))
  const labels=tag('div',info)
  labels.className='regions'
  const names=t(['拇指','食指','中指','无名指','小指'],['Thumb','Index','Middle','Ring','Little'])
  const part=['thumb','index','middle','ring','little']
  const regions=['tip','pip','mcp']
  const peak=r=>{
    let best=r.start
    for(let k=r.start+1;k<r.stop;k++)if(pressure[k]>pressure[best])best=k
    return best
  }
  tag('b',labels,t('峰值','Peak'))
  regions.forEach(k=>tag('b',labels,k.toUpperCase()))
  for(const [i,digit] of part.entries()){
    tag('span',labels,names[i])
    for(const r of regions){
      const sample=peak(map.regions.find(item=>item.region===digit+'_'+r))
      const value=pressure[sample]
      const btn=tag('button',labels,value.toFixed(3))
      btn.classList.toggle('hot',value>=.001)
      btn.onclick=()=>show(sample)
    }
  }
  const palmId=peak(map.palm)
  const palm=tag('button',info,t('掌面峰值 ','Palm peak ')+pressure[palmId].toFixed(3))
  palm.onclick=()=>show(palmId)
  tag('p',info,t('点选手上的采样点，或用方向键逐个查看。响应值无量纲。','Pick a point or use the arrow keys. Response values are unitless.'))
  function show(i) {
    step.value=i
    id.textContent=map.ids[i]
    response.textContent=t('原始 ','Raw ')+raw[i].toFixed(4)+t('   扩散后 ','   Diffused ')+pressure[i].toFixed(4)
    ctx.clearRect(0,0,canvas.width,canvas.height)
    ctx.drawImage(map.canvas,0,0)
    ctx.beginPath()
    ctx.arc(...points[i],11,0,2*Math.PI)
    ctx.strokeStyle='#fff'
    ctx.lineWidth=2.5
    ctx.stroke()
  }
  const point=event=>{
    const box=canvas.getBoundingClientRect()
    const x=(event.clientX-box.left)*canvas.width/box.width
    const y=(event.clientY-box.top)*canvas.height/box.height
    const dist=points.map(([u,v])=>Math.hypot(u-x,v-y))
    const nearest=Math.min(...dist)
    if(nearest<25)show(dist.indexOf(nearest))
  }
  canvas.onpointerdown=point
  canvas.onpointermove=e=>{if(e.buttons===1)point(e)}
  canvas.onkeydown=e=>{
    const direction={ArrowLeft:-1,ArrowRight:1,ArrowDown:-1,ArrowUp:1}[e.key]
    if(!direction)return
    e.preventDefault()
    show((Number(step.value)+direction+points.length)%points.length)
  }
  show(pressure.indexOf(Math.max(...pressure)))
}

export function addInspectors(sensors,palms,freeze,open,t) {
  sensors.forEach((readout,i)=>{
    const side=sensors.length===1||i?t('右手','Right hand'):t('左手','Left hand')
    const name=word=>side+' · '+word
    const map=palms[i]
    if(map)zoomable(map.canvas,name(t('放大采样阵列','Enlarge sample map')),()=>{
      const frame=freeze(i)
      if(frame)inspectMap(open(name(t('触觉阵列','Tactile array'))+' · '+frame.time),map,frame.data,t)
    })
    readout.rows.forEach(({row,normal,depth},k)=>{
      const label=name(row.querySelector('span').textContent)
      zoomable(row,label+t(' · 查看指尖',' · Inspect fingertip'),()=>{
        const frame=freeze(i)
        if(!frame)return
        const values=[normal.textContent,depth.textContent,frame.time].filter(Boolean)
        detail(open([label,...values].join(' · ')),readout,k)
      })
    })
  })
}
