import {RAD,mat,sub,pos,length} from './math.js'
import {ink,bright,aqua,blue,gold,orange,red,steel,disc,box,tau} from './revo-parts.js?v=8'

import {kitchen} from './revo-kitchen.js?v=8'
import {stack,stackScore} from './revo-stack.js?v=8'

const names={
  kitchen:['From pot to bowl','食材分装'],
  stack_blocks:['Stack the blocks','叠放积木'],
  pack_groceries:['Pack the groceries','购物装篮'],
  set_table:['Set the table','摆放杯具'],
  arrange_condiments:['Arrange salt and pepper','摆放调味瓶']
}
export {names as multiNames}
function shaker(dark){
  const color=dark?ink:bright
  const list=[disc(0,0,-.011,.033,.10,color),disc(0,0,.041,.0335,.016,steel),
    disc(0,0,.050,.030,.002,steel),disc(0,0,-.048,.0334,.006,dark?gold:aqua,false)]
  for(let i=0;i<7;i++){
    const a=tau*i/7
    list.push(disc(.016*Math.cos(a),.016*Math.sin(a),.0512,.0022,.0004,ink,false))
  }
  return list
}
function basket(fixed){
  const x=.175,y=.103,b=-.061,wood=0xc08140
  fixed.push(box(x,y,b+.003,.158,.416,.006,wood))
  for(const sign of [-1,1]){
    fixed.push(box(x+sign*.077,y,b+.014,.004,.416,.028,wood),box(x,y+sign*.206,b+.014,.158,.004,.028,wood))
    for(let j=-3;j<=3;j++)fixed.push(box(x+sign*.078,y+j*.058,b+.016,.005,.006,.032,ink,false))
    fixed.push(box(x,y+sign*.205,b+.028,.082,.006,.006,ink))
  }
  for(let i=0;i<19;i++)fixed.push(box(x,y+.019*(i-9),b+.00615,.149,.001,.0002,gold,false))
}
function groceries(i){
  if(i===0)return [disc(0,0,-.006,.033,.110,red),disc(0,0,.049,.031,.003,steel,false),
    disc(0,0,-.059,.0334,.004,steel,false),box(.006,0,.051,.019,.009,.002,ink,false),
    disc(0,0,.009,.0335,.016,bright,false)]
  if(i===1)return [disc(0,0,-.011,.033,.1,bright),disc(0,0,.042,.028,.012,bright),
    disc(0,0,.053,.019,.014,blue),disc(0,0,0,.0334,.037,blue,false)]
  return [disc(0,0,-.012,.033,.098,gold),disc(0,0,.037,.034,.01,ink),disc(0,0,-.024,.0333,.033,orange,false)]
}
function mug(){
  const parts=[disc(0,0,-.058,.033,.006,aqua),
    box(0,.054,.028,.013,.048,.011,aqua),box(0,.054,-.037,.013,.048,.011,aqua),
    box(0,.075,-.0045,.013,.011,.075,aqua)]
  for(let i=0;i<18;i++){
    const a=tau*i/18,c=Math.cos(a),s=Math.sin(a)
    parts.push(box(c*.031,s*.031,-.006,.004,.0116,.1,aqua,true,0,a),
      box(c*.031,s*.031,.044,.0043,.0117,.002,bright,false,0,a))
  }
  return parts
}
function glass(){
  const color=0x94b8ce
  return [disc(0,0,-.059,.030,.004,color),disc(0,0,-.045,.004,.028,steel),
    disc(0,0,-.027,.02,.01,color),disc(0,0,-.02,.029,.008,color),
    disc(0,0,.019,.033,.071,color),disc(0,0,.055,.033,.002,bright,false),
    disc(0,0,.0561,.030,.0004,0x4f859d,false)]
}
function mark(fixed,x,y,col){
  fixed.push(disc(x,y,-.0608,.05,.0004,col,false),disc(x,y,-.0605,.038,.0004,0xc1d6e1,false))
}
// Match the target / hand sequence recorded by RevoTac_OXT. These are
// separate tabletop layouts, with local contact and placement criteria.
function coordinated(id,fixed,items){
  const packing=id==='pack_groceries'
  if(packing){
    // A segmented basket and a broad snack tin. The two end grips are
    // rigid parts of one freely moving body. No grasp or weld constraint.
    const x=.165,y=-.020
    fixed.push(box(x,y,-.058,.152,.578,.006,0xb77743))
    for(const sign of [-1,1]){
      fixed.push(box(x+sign*.074,y,-.052,.004,.578,.018,0xc08140),
        box(x,y+sign*.287,-.052,.152,.004,.018,0xc08140))
      for(let i=-4;i<=4;i++)fixed.push(box(x+sign*.075,y+.058*i,-.051,.005,.006,.020,ink,false))
    }
    for(let i=-12;i<=12;i++)fixed.push(box(x,y+.019*i,-.0548,.142,.001,.0002,gold,false))
    const [can,milk,snacks]=items
    const p=groceries(2)
    snacks.parts=[...[-.095,.095].flatMap(d=>p.map(g=>({...g,p:[g.p[0],d+g.p[1],g.p[2]]}))),
      box(0,0,-.052,.054,.159,.018,gold),box(0,0,-.021,.060,.068,.044,orange),
      box(0,0,.003,.062,.070,.005,ink),disc(0,0,.006,.019,.001,gold,false)]
    snacks.mass=.117
    snacks.inertia=[.00084,.00011,.00086]
    items.splice(0,3,can,snacks,milk)
    for(const [i,item] of items.entries()){
      const y=[-.250,.120,-.125][i]
      item.at=[0,y,0]
      item.to=[x,y,.006]
      item.hand=i===1?'both':'right'
    }
  }else{
    const [first,last]=items
    // The mug handle faces inward, away from the left wrist.
    if(id==='set_table')first.parts=first.parts.map(g=>({...g,p:[g.p[0],-g.p[1],g.p[2]],rx:-g.rx,rz:-g.rz}))
    for(const [item,y,side,col] of [[first,.17,'left',aqua],[last,-.17,'right',id==='set_table'?blue:gold]]){
      item.at=[0,y,0];item.to=[.145,y,0];item.hand=side
      mark(fixed,...item.to,col)
    }
  }
}

export function multiple(id,team=false){
  if(id==='stack_blocks')return stack()
  const fixed=[],items=[]
  function body(key,parts,at,to,color){
    if(color&&!team)mark(fixed,...to,color)
    items.push({key,parts,at,to,mass:id==='kitchen'?.045:.069,inertia:id==='kitchen'?[.000059,.000059,.000025]:[.000101,.000101,.000047],com:[0,0,-.01]})
  }
  if(id==='kitchen')kitchen(fixed,body)
  if(id==='pack_groceries'){
    if(!team)basket(fixed)
    for(let i=0;i<3;i++)body(['can','milk','snacks'][i],groceries(i),[i?.012:0,.12*i,0],
      [.175,-.027+.132*i,.006],null)
  }
  if(id==='set_table'){
    body('mug',mug(),[0,0,0],[.142,.024,0],aqua)
    body('goblet',glass(),[0,.16,0],[.142,.191,0],blue)
  }
  if(id==='arrange_condiments'){
    body('salt',shaker(false),[0,0,0],[.142,.024,0],aqua)
    body('pepper',shaker(true),[0,.16,0],[.142,.191,0],gold)
  }
  if(team)coordinated(id,fixed,items)
  const [first,...extra]=items
  return {at:first.at,moving:first.parts,fixed,extra,rise:0,mass:first.mass,inertia:first.inertia,com:first.com,
    free:{kind:team?'pair':'multi',team,id,pivot:true,lift:id==='kitchen'?110:45,
      startLift:team&&id==='pack_groceries'?130:id==='kitchen'?60:0,
      items:items.map(({key,to,at,hand},i)=>({key,to,at,hand,index:i?i+1:0}))}}
}
export function arrange(s,cfg,d,c){
  if(cfg.free.id==='stack_blocks')return stackScore(s,cfg,d,c)
  const {items,lift}=cfg.free
  s.depth=0
  s.slot??=0
  const track=items.map(({key,index,at,to,hand},i)=>{
    const b=cfg.item+index,a=cfg.kp.length+6*i
    const center=sub(pos(d,b),cfg.origin), delta=sub(center,to)
    const loads=Array(5).fill(0), left=Array(5).fill(0)
    let onDesk=false,arm=false,base=false
    for(const [x,y,f] of c.pairs){
      const other=x===index?y:y===index?x:null
      if(other===null)continue
      if(other===-1)onDesk=true
      if(other===-2)arm=true
      if(other===1)base=true
      if(other<=-8)left[-other-8]+=f
      else if(other<=-3)loads[-other-3]+=f
    }
    const pinch=a=>a[0]>=.05&&a.slice(1).some(n=>n>=.05)
    const grip=hand==='both'?pinch(left)&&pinch(loads):
      hand==='left'?pinch(left)&&!loads.some(f=>f>=.05):pinch(loads)&&!left.some(f=>f>=.05)
    const angle=Math.acos(Math.min(1,Math.max(-1,mat(d,b)[8])))/RAD
    const still=length(d.qvel.slice(a,a+3))<.015&&length(d.qvel.slice(a+3,a+6))<.18
    const touched=arm||loads.some(n=>n>0)||left.some(n=>n>0)
    const bin=cfg.free.id==='pack_groceries'||cfg.free.id==='kitchen'
    const aligned=(bin?Math.abs(delta[0])<.038&&Math.abs(delta[1])<.038:Math.hypot(delta[0],delta[1])<.016)&&angle<10
    const seated=aligned&&(bin?base:onDesk)&&Math.abs(delta[2])<.008
    const safe=seated&&!touched&&still
    return {key,hand,grip,angle,aligned,seated,onDesk,touched,safe,center,delta,still}
  })
  const active=track[s.slot]
  s.offset=active.delta.map(x=>1000*x)
  s.height=active.center[2]*1000
  s.angle=active.angle
  s.which=active.key
  s.expectedHand=active.hand
  s.from=active.center.map(x=>1000*x)
  s.overall=track.map(x=>x.safe)
  if(track.some(x=>x.angle>48||x.center[2]<-.03)){s.outcome='dropped';return}
  if(s.phase==='grasp'){
    s.held=active.grip&&!active.onDesk&&s.height>lift?s.held+5:0
    if(s.held>=s.required)s.change('carry',50)
  }else if(s.phase==='release'){
    s.held=track.slice(0,s.slot+1).every(x=>x.safe)?s.held+5:0
    if(s.held>=s.required){
      if(s.slot===track.length-1)s.outcome='success'
      else{s.slot++;s.change('grasp',150)}
    }
  }else if(!active.grip&&!(s.phase==='seat'&&active.seated))s.outcome='dropped'
  else if(s.phase==='carry'){
    s.held=active.aligned&&active.delta[2]>.012?s.held+5:0
    if(s.held>=s.required)s.change('seat',100)
  }else{
    const aboveBin=['pack_groceries','kitchen'].includes(cfg.free.id)&&active.aligned&&active.delta[2]<.046&&active.delta[2]>0&&active.still
    s.held=(active.seated||aboveBin)?s.held+5:0
    if(s.held>=s.required)s.change('release',cfg.free.team?1000:350)
  }
}
