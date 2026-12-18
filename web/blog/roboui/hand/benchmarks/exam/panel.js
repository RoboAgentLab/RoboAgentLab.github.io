import {parked} from './prompts.js'
import {factor,sliderUnits} from './control.js'
const $=id=>document.getElementById(id)
const button=(key,text,title)=>'<button type="button" data-key="'+key+'" title="'+(title||text)+'">' +
  (key.length===1?'<kbd>'+key+'</kbd>':'')+'<span>'+text+'</span></button>'
const set=(name,items,side='')=>'<section><h3>'+name+'<small>'+side+'</small></h3><div class="ex-set columns-'+items.length+'">'+
  items.map(args=>button(...args)).join('')+'</div></section>'
const more=items=>'<div class="ex-set columns-'+items.length+'">'+items.map(x=>button(...x)).join('')+'</div>'
const movement={a:[1,1],d:[1,-1],w:[0,1],s:[0,-1],q:[2,-1],e:[2,1],j:[3,-1],l:[3,1],k:[4,-1],i:[4,1],u:[5,-1],o:[5,1]}
const grip={'7':'pinch','8':'tripod','9':'wrap','0':'hook'}
const tabs=['thumb','index','middle','ring','pinky']
const shortcuts=['N','C','V','B','P']
const gripName={pinch:'Pinch',tripod:'Tripod',wrap:'Wrap',hook:'Hook'}
const escapeName=n=>n.replace(/^(?:right|left|[lr])_(?:hand_|wuji_[lr]_)?/i,'')
  .replace(/^(?:thumb|index|middle|ring|pinky)_(?:finger_)?/i,'')
  .replace(/_[LR]_J\d+$/,'').replaceAll('_',' ').toUpperCase()

export class Controls {
  constructor(cfg,hands,layout,t,act){
    Object.assign(this,{cfg,hands,layout,t,act,active:'right',speed:0,finger:1,local:false,busy:false,
      edits:{},posture:{pose:cfg.initial},jointTab:cfg.locked?1:-1})
    this.dual=!!hands.left
    this.keyboard=layout==='keys'
    this.names=t(['拇指','食指','中指','无名指','小指'],['Thumb','Index','Middle','Ring','Pinky'])
    const pad=$('ex-pad')
    const choose=this.dual?set(t('操作侧','Hand'),[['1',t('左手','Left')],['2',t('右手','Right')],...(this.keyboard?[['3',t('双手','Both')]]:[])],
      parked.has(cfg.task)?t('左臂停放','Leave left parked'):cfg.hand==='sharpa'?'Sharpa · 22':'Wuji · 20'):''
    const settings='<div class="ex-tabs"><select id="layout" aria-label="Control layout"><option value="keys">Dex RUA</option>'+
      '<option value="sliders">'+t('关节目标','Joint targets')+'</option></select><select id="duration" aria-label="Motion duration"></select></div>'
    const lock=cfg.locked?'<div class="ex-lock">'+t('任务锁定手腕 · 仅手指','Fixed wrist · fingers only')+'</div>':''
    let html=settings+choose+lock
    if(this.keyboard){
      html+=set(t('步幅','Step size'),[['4',t('精细','Fine')],['5',t('中等','Medium')],['6',t('大步','Coarse')]],'<b id="ex-units"></b>')
      if(!cfg.locked){
        html+=set(t('平移','Translation'),[['A','← +Y'],['D','−Y →']],button('M','World'))
        html+=more([['S','↓ −X'],['W','↑ +X']])+more([['Q','−Z '+t('下','Down')],['E','+Z '+t('上','Up')]])
        html+=set(t('转动','Rotation'),[['J','−X '+t('滚转','Roll')],['L','+X '+t('滚转','Roll')]])
        html+=more([['K','−Y '+t('俯仰','Pitch')],['I','+Y '+t('俯仰','Pitch')]])
        html+=more([['U','−Z '+t('偏航','Yaw')],['O','+Z '+t('偏航','Yaw')]])
      }
      html+=set(t('抓型','Grasp'),[['7',t('捏持','Pinch')],['8',t('三指','Tripod')]],t('预设 35%','Presets · 35%'))
      html+=more([['9',t('包握','Wrap')],['0',t('钩握','Hook')]])+more([['Z',t('放松','Loosen')],['X',t('弯曲','Curl')],['Y',t('张开','Open')]])
      html+=set(t('单指微调','Finger trim'),[1,2,3,0,4].map(f=>[shortcuts[f],t(this.names[f],['Thm','Idx','Mid','Ring','Pky'][f]),this.names[f]]),
        '<b id="ex-active"></b>')
      html+=more([['F',t('伸直','Extend')],['G',t('屈曲','Flex')]])+more([['R',t('基部 −','Base −')],['T',t('基部 +','Base +')]])
    } else {
      html+='<div id="joint-groups"></div><div id="targets"></div><div class="ex-set columns-2"><button id="discard">'+
        t('放弃修改','Discard')+'</button><button id="apply">'+t('执行','Apply')+'</button></div>'
    }
    pad.innerHTML=html+'<div class="ex-bottom"><button id="hold"><kbd>Space</kbd>'+t('保持','Hold')+
      '</button><button id="pause" disabled>'+t('停止动作','Stop motion')+'</button></div>'
    $('layout').value=layout
    const tick=cfg.dt*cfg.substeps*1000
    for(const ms of [...new Set([tick,20,100,250,500,1000,2000].map(d=>Math.max(1,Math.round(d/tick))))]){
      const duration=ms*tick
      const opt=new Option((duration>=1e3?duration/1e3+' s':Number(duration.toFixed(1))+' ms')+' · '+ms+' '+t('步',ms===1?'tick':'ticks'),ms)
      opt.selected=cfg.locked?ms===1:duration===100
      $('duration').add(opt)
    }
    pad.querySelectorAll('[data-key]').forEach(b=>b.onclick=()=>this.press(b.dataset.key))
    $('hold').onclick=()=>this.press(' ')
    $('pause').onclick=()=>act(null)
    if(!this.keyboard){
      $('apply').onclick=()=>this.submit({kind:'joint',values:{...this.edits}})
      $('discard').onclick=()=>{this.edits={};this.joints()}
      this.joints()
    }
    this.paint()
  }

  joints(){
    const t=this.t
    const menu=$('joint-groups')
    menu.replaceChildren()
    const {fingers,arm}=this.hands[this.active]
    const ixs=this.jointTab===-1?arm:fingers[this.jointTab]
    for(let i=this.cfg.locked?0:-1;i<5;i++){
      const b=document.createElement('button')
      b.textContent=(i===-1?t('腕臂','Arm'):this.names[i])
      b.className=i===this.jointTab?'sel':''
      b.onclick=()=>{this.jointTab=i;this.joints()}
      b.disabled=this.busy||this.ended
      menu.append(b)
    }
    const panel=$('targets')
    panel.replaceChildren()
    for(const i of ixs){
      const name=this.cfg.labels[i], unit=sliderUnits(name),f=factor(name)
      const [lo,hi]=this.cfg.control[i]
      const row=document.createElement('div'),caption=document.createElement('label')
      caption.htmlFor='m-'+i;caption.textContent=escapeName(name)+' '+unit
      caption.title=name
      const slide=document.createElement('input'),box=document.createElement('input')
      slide.type='range';slide.id=caption.htmlFor;box.type='number'
      for(const node of [slide,box]){
        node.step='any';node.min=lo*f;node.max=hi*f;node.disabled=this.ended||this.busy
        node.setAttribute('aria-label',name+' '+unit+' '+node.type)
      }
      const value=(this.edits[i]??this.posture.pose[i])*f
      slide.value=value
      box.value=Number(value.toFixed(3))
      const update=(x,raw)=>{
        if(!Number.isFinite(x))return
        this.edits[i]=Math.max(lo,Math.min(x/f,hi))
        const show=this.edits[i]*f
        if(!raw)box.value=Number(show.toFixed(3))
        slide.value=show
        row.classList.add('changed')
        this.paint()
      }
      if(i in this.edits)row.classList.add('changed')
      slide.oninput=()=>update(slide.valueAsNumber,false)
      box.oninput=()=>update(box.valueAsNumber,true)
      box.onchange=()=>{box.value=Number(((this.edits[i]??this.posture.pose[i])*f).toFixed(3))}
      row.append(caption,box,slide);panel.append(row)
    }
    this.paint()
  }
  press(k){
    if(this.busy||this.ended)return
    const key=k.toLowerCase()
    if(key===' '){this.submit({kind:'hold'});return}
    if(this.dual&&['1','2','3'].includes(key)){
      if(key==='3'&&!this.keyboard)return
      this.active=['left','right','both'][Number(key)-1]
      if(!this.keyboard)this.joints()
    }else if(!this.keyboard)return
    else if(['4','5','6'].includes(key))this.speed=Number(key)-4
    else if(key==='m'&&!this.cfg.locked)this.local=!this.local
    else if(shortcuts.includes(k.toUpperCase()))this.finger=shortcuts.indexOf(k.toUpperCase())
    else if(Object.hasOwn(movement,key)&&!this.cfg.locked){
      const [axis,sign]=movement[key]
      this.submit({kind:'wrist',axis,sign,local:this.local,key})
    }else if(Object.hasOwn(grip,key))this.submit({kind:'preset',shape:grip[key],key})
    else if(['x','y','z'].includes(key))this.submit({kind:'curl',sign:{x:1,y:0,z:-1}[key],key})
    else if(['f','g','r','t'].includes(key))this.submit({kind:'trim',finger:this.finger,sign:'fr'.includes(key)?-1:1,base:'rt'.includes(key),key})
    else return
    this.paint()
  }
  submit(cmd){
    if(this.busy||this.ended)return
    this.act({...cmd,steps:Number($('duration').value),side:this.active,rate:this.speed})
  }
  update(frame,ended,busy) {
    this.posture=frame.posture
    this.ended=ended
    this.busy=busy
    if(!this.keyboard){
      if(frame.reset||frame.event?.cmd.kind==='joint')this.edits={}
      this.joints()
    }
    this.paint()
  }
  paint(){
    const t=this.t
    const disabled=this.busy||this.ended
    const selected=[{left:'1',right:'2',both:'3'}[this.active],String(this.speed+4),shortcuts[this.finger]]
    const g=this.posture.grasp?.[this.active==='both'?'right':this.active]
    if(g&&g.curl>0)selected.push(Object.keys(grip).find(k=>grip[k]===g.shape))
    $('ex-pad').querySelectorAll('[data-key]').forEach(b=>{
      b.classList.toggle('sel',selected.includes(b.dataset.key))
      b.disabled=disabled
      if(b.dataset.key==='M')b.querySelector('span').textContent=this.local?t('腕部','Wrist'):t('世界','World')
    })
    if(this.keyboard){
      $('ex-units').textContent=(this.cfg.locked?'':[10,30,100][this.speed]+' mm · '+[5,15,30][this.speed]+'° · ')+[5,20,50][this.speed]+'%'
      $('ex-active').textContent=this.names[this.finger]+' · '+[.1,.3,.5][this.speed]+' rad'
    }else{
      const count=Object.keys(this.edits).length
      $('apply').textContent=t('执行','Apply')+(count?' · '+count:'')
      $('discard').disabled=$('apply').disabled=disabled||!count
    }
    $('duration').disabled=$('hold').disabled=disabled
    $('pause').disabled=!this.busy
    $('layout').disabled=this.busy
    for(const name of ['left','right'])$('ex-'+name)?.classList.toggle('current',this.active===name||this.active==='both')
  }
}
