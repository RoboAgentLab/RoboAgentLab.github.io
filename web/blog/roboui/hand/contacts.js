import { RAD, add, clip, cross, digits, dot, inv, length, local, mat, pos, scale, sub, unit, world } from './math.js'

export const DESK = 0.735
export const GENTLE_LIMIT_N = 6
const OBJECT = 5, RECEIVER = 6, TABLE = 7, ROBOT = 8

function part(b, g, cfg) {
  if (cfg.probes) {
    if (b>=cfg.bodies.length) return OBJECT
  } else {
    const first=cfg.item??cfg.bodies.length-2
    if (b===first||b>first+1) return OBJECT
    if (b===first+1) return RECEIVER
  }
  if (g === cfg.table) return TABLE
  const name = cfg.bodies[b].replace('_pinky_', '_little_')
  const i = digits.findIndex(x => name.startsWith((cfg.leftOnly?'left_':'right_')+x+'_'))
  return i < 0 ? ROBOT : i
}

// These offsets measure the central area of the pad, not the wrist joint or the
// outermost point of a changing contact patch. Values in the rig link frame.
export function centers(cfg, d) {
  return cfg.tips.map((b,i) => world(d, b, cfg.robot==='sharpa'
    ? (i ? [0,-.0172,-.0011] : [0,-.021,-.0008])
    : (i ? [0,0,.020] : [0,.022,0])))
}

export class Contacts {
  constructor(mj,m,cfg) {
    this.mj=mj
    this.m=m
    this.cfg=cfg
    this.wrench=new mj.DoubleBuffer(6)
    this.parts=Array.from(m.geom_bodyid,(b,g)=>part(b,g,cfg))
    if(cfg.pair)this.left=Array.from(m.geom_bodyid,b=>{
      const name=cfg.bodies[b].replace('_pinky_','_little_')
      return digits.findIndex(x=>name.startsWith('left_'+x+'_'))
    })
    this.pads=Array.from(m.geom_bodyid,b=>cfg.tips.indexOf(b))
    if(cfg.free?.dice||cfg.free?.panel){
      const names=cfg.tips.slice(0,3).map(b=>cfg.bodies[b].replace('right_','left_'))
      this.leftPads=Array.from(m.geom_bodyid,b=>names.indexOf(cfg.bodies[b]))
    }
    this.peak=[0,0,0,0,0]
  }
  read(d) {
    const {mj,m,cfg}=this
    const dice=cfg.free?.dice?[0,1].map(()=>[0,1,2].map(()=>[0,0,0])):null
    if(cfg.free?.desktop)this.powerForce=0
    const deck=cfg.fixture==='dj_turntable'?Array.from({length:5},()=>[0,0,0]):null
    const lid=cfg.fixture==='lift_pot_lid'?digits.map(()=>[0,0,0]):null
    this.force=[0,0,0,0,0]
    this.nonTip=[0,0,0,0,0]
    this.axes=digits.map(()=>[0,0,0,0,0,0])
    this.patches=digits.map(()=>[])
    this.fingers=new Set()
    if(cfg.pair)this.leftLoad=[0,0,0,0,0]
    if(cfg.fixture)this.objectLoad=[0,0,0,0,0]
    if(cfg.free)this.fixtureLoad=this.bump=0
    const multi=cfg.item!==undefined&&cfg.item+2<cfg.bodies.length
    if(multi)this.pairs=[]
    if(cfg.free?.team&&multi)this.landing=new Map()
    this.probeLoads=[0,0,0,0,0]
    this.onDesk=this.support=this.touching=this.nested=this.bottomed=false
    // Embind contact handles and the vector are borrowed views with JS wrappers.
    const contacts=d.contact
    for (let i=0; i<d.ncon; i++) {
      const c=contacts.get(i)
      try {
        let g=c.geom1, h=c.geom2, a=this.parts[g], b=this.parts[h], sign=-1
        if (a>b) { [a,b]=[b,a]; [g,h]=[h,g]; sign=1 }
        const probe=Math.max(m.geom_bodyid[g],m.geom_bodyid[h])-cfg.bodies.length
        if (a>RECEIVER && !(cfg.free&&a===TABLE&&b===ROBOT) || b<OBJECT) continue
        mj.mj_contactForce(m,d,i,this.wrench)
        const w=this.wrench.GetView()
        if (w[0]<1e-4) continue
        const extra=multi&&(m.geom_bodyid[g]>cfg.item+1||m.geom_bodyid[h]>cfg.item+1)
        if(cfg.free?.desktop&&m.geom_bodyid[h]===cfg.item+2&&(this.pads[g]===1||cfg.bodies[m.geom_bodyid[g]]==='right_index_DP'))this.powerForce+=w[0]
        if(deck){
          const k=m.geom_bodyid[h]-cfg.item-1
          if(m.geom_bodyid[g]===cfg.item&&this.leftPads[h]===1)
            deck[0]=add(deck[0],scale(inv(c.frame,w),-sign))
          if(k>=1&&k<=4&&this.pads[g]===1)
            deck[k]=add(deck[k],scale(inv(c.frame,w),sign))
        }
        if(dice){
          const left=m.geom_bodyid[g]===cfg.item+2&&b===ROBOT
          const pad=left?this.leftPads[h]:m.geom_bodyid[h]===cfg.item?this.pads[g]:-1
          if(pad>=0&&pad<3){
            const row=dice[left?0:1]
            row[pad]=add(row[pad],scale(inv(c.frame,w),left?-sign:sign))
          }
        }
        if(multi){
          // 0 = primary body, 1 = stand, 2+ = independently moving bodies.
          // Negative keys identify table, arm and individual fingers.
          const which=(p,i)=>p===TABLE?-1:p===ROBOT?
            (cfg.free?.team&&this.left[i]>=0?-8-this.left[i]:-2):
            p<OBJECT?-3-p:m.geom_bodyid[i]-cfg.item
          this.pairs.push([which(a,g),which(b,h),w[0]])
          if(cfg.free?.team&&a===OBJECT&&b===RECEIVER){
            const item=which(a,g)
            const impact=(this.landing.get(item)||0)+w[0]
            this.landing.set(item,impact)
            this.fixtureLoad=Math.max(this.fixtureLoad,impact)
          }
        }
        if(cfg.pair&&(!extra||cfg.free.team||cfg.free.panel)&&a===OBJECT&&b===ROBOT){
          const digit=this.left[h]
          if(digit>=0)this.leftLoad[digit]+=w[0]
        }
        if(cfg.free&&!extra){
          if(a===OBJECT&&b===RECEIVER&&!this.landing)this.fixtureLoad+=w[0]
          if(((a===RECEIVER||a===TABLE)&&b===ROBOT) || (a<OBJECT&&(b===RECEIVER||b===TABLE)))this.bump+=w[0]
        }
        if (probe>=0 && (a<OBJECT || b===ROBOT)) this.probeLoads[probe]+=w[0]
        const pad=this.pads[g]
        // A proximal phalanx can hit the cup with a completely clear pad.
        if(a<OBJECT && pad<0 && b<=TABLE)this.nonTip[a]+=w[0]
        if (pad>=0 && b<=TABLE) {
          this.force[pad]+=w[0]
          const link=cfg.tips[pad], R=mat(d,link)
          const p=local(d,link,c.pos)
          const f=scale(inv(R,inv(c.frame,w)),sign)
          if(lid&&b===OBJECT)lid[pad]=add(lid[pad],f)
          const torque=add(cross(p,f),scale(inv(R,inv(c.frame,w.subarray(3))),sign))
          this.axes[pad]=add(this.axes[pad], [...f,...scale(torque,1000)])
          this.patches[pad].push({p,f,load:w[0],depth:Math.max(0,-c.dist*1000)})
        }
        if(extra){
          if((cfg.free.kind==='multi'||cfg.free.team||cfg.free.panel)&&a<OBJECT&&b===OBJECT)this.objectLoad[a]+=w[0]
          continue
        }
        if (a<OBJECT && b===OBJECT) {
          this.fingers.add(a)
          if(cfg.fixture)this.objectLoad[a]+=w[0]
        }
        if ((a===OBJECT||a===RECEIVER) && b===ROBOT ||
            a<OBJECT && (b===OBJECT||b===RECEIVER)) this.touching=true
        if (a===OBJECT && b===TABLE) this.onDesk=true
        if (a===RECEIVER && b===TABLE) this.support=true
        if (a===OBJECT && b===RECEIVER) {
          this.nested=true
          if (h===cfg.socket) this.bottomed=true
        }
      } finally { c.delete() }
    }
    if(deck){this.vinylForce=length(deck[0]);this.padForce=deck.slice(1).map(length)}
    if(dice)this.diceLoad=dice.map(row=>row.map(length))
    if(lid)this.lidLoad=lid.map(length)
    contacts.delete()
    this.peak=this.peak.map((p,i)=>Math.max(p,this.force[i]))
  }
  sharpa(d) {
    const data=d.sensordata
    return digits.map((_,i)=>{
      const ix=this.cfg.masks[i?'4F':'TH'], n=ix.length, start=this.m.sensor_adr[i]
      const map=new Uint8Array(900)
      let depth=0, speed=0
      for(let k=0;k<n;k++) {
        const z=Math.max(0,data[start+k]*1000)
        depth=Math.max(depth,z)
        if(z>.005) speed=Math.max(speed,Math.hypot(data[start+k+n],data[start+k+n+n])*1000)
        map[ix[k]]=1+Math.min(254,Math.round(z*254/.8))
      }
      return {map,depth,speed}
    })
  }
}

// RevoSim's pressure presets (BrainCo, MIT). In each release region, a
// source sample shares 70% of its response with nearby points facing the
// same way. Weights sum to one per source, including at the edge of a pad.
export function buildDiffusion(regions) {
  const matrix=[]
  const sigma=.003
  for(const {points,normals,start} of regions) {
    const axis=normals.map(unit)
    points.forEach((p,j)=>{
      const weights=[]
      let sum=0
      points.forEach((q,i)=>{
        const u=axis[i],v=axis[j],a=sub(p,q)
        const proj=(dot(a,u)**2+dot(a,v)**2)/2
        const r2=Math.max(0,dot(a,a)-proj)/(sigma*sigma)
        if(r2>9)return
        const weight=i===j?1:clip(dot(u,v),0,1)*Math.exp(-r2/2)
        if(!weight)return
        sum+=weight
        weights.push([start+i,weight])
      })
      matrix[start+j]=weights.map(([index,w])=>[index,.7*w/sum])
    })
  }
  return values=>{
    const out=new Float32Array(values.length)
    for(let i=0;i<values.length;i++) {
      if(!values[i])continue
      out[i]+=.3*values[i]
      for(const [target,amount] of matrix[i])out[target]+=amount*values[i]
    }
    return {pressure:out,raw_pressure:values}
  }
}

// RevoSim release sampling points against the current object surfaces.
// A penetration-based pressure proxy is independent of MuJoCo force scoring.
export function revoSamples(cfg, regions, d) {
  const n=cfg.bodies.length, item=n-2, receiver=n-1
  const result=new Float32Array(regions[regions.length-1].stop)
  function depth(id,p) {
    const [x,y,z]=local(d,id,p), r=Math.hypot(x,y)
    if (cfg.pin) {
      if(id===item) return Math.min(.009141626-r,.049456358-Math.abs(z))
      const base=Math.min(.046513-Math.max(Math.abs(x),Math.abs(y)),z,.00690025-z)
      const wall=Math.min(r-.0097624,.02933-r,z,.056777-z)
      return Math.max(base,wall)
    }
    const [inner,foot,mouth,rim,height,floor]=cfg.cups[id===item?0:1]
    const ratio=clip(z/height,0,1)
    const radius=foot+(rim-foot)*ratio
    const bore=inner+(mouth-inner)*ratio
    return Math.min(z,height-z,radius-r,Math.max(z<floor?floor-z:0,r-bore))
  }
  for(const region of regions) {
    const b=region.bodyId
    for (let i=0;i<region.points.length;i++) {
      const point=world(d,b,region.points[i])
      const onTable=Math.abs(point[0]-.57)<=.31 && Math.abs(point[1]+.04)<=.43
      result[region.start+i]=clip(Math.max(depth(item,point),depth(receiver,point),
        onTable?DESK-point[2]:0)*500,0,1)
    }
  }
  return result
}

export class Score {
  constructor(task) {
    this.task=task
    this.outcome='running'
    this.held=0
    this.lifted=false
    this.required=task==='pose'?300:task==='nest'||task==='insert'?500:1000
  }
  update(cfg,d,c) {
    const pin=this.task==='insert'
    const a=cfg.bodies.length-2, b=a+1, off=cfg.kp.length
    const item=pos(d,a), dest=pos(d,b), rel=sub(item,dest)
    const R=mat(d,a), D=mat(d,b)
    const low=length(d.qvel.subarray(off,off+3))<.012
    const still=length(d.qvel.subarray(off+6,off+9))<.012
    this.height=(item[2]-DESK-(pin?.04945636:0))*1000
    this.offset=[1000*rel[0],1000*rel[1]]
    if (this.task==='pose') {
      const tips=centers(cfg,d)
      this.distance=1000*length(sub(tips[0],tips[1]))
      const stable=cfg.order.every(i=>Math.abs(d.qvel[i])<.05)
      this.held=stable && Math.abs(this.distance-30)<=5 ? this.held+5 : 0
      this.held=Math.min(this.required,this.held)
      // Permit further drawing even after the target has been reached.
      return
    }
    if (Math.min(item[2],dest[2]) < DESK-.16) { this.outcome='dropped'; return }
    const held=c.fingers.has(0) && c.fingers.size>=2 && !c.onDesk && !c.nested &&
      this.height>=60 && R[8]>=Math.cos(10*RAD)
    this.lifted ||= held
    const released=this.lifted && c.support && !c.touching && !c.onDesk && low && still
    let good=false
    if (pin) {
      const axis=[R[2],R[5],R[8]]
      const tip=inv(D,sub(rel,scale(axis,.04945636)))
      good=released && c.bottomed && Math.hypot(tip[0],tip[1])<.0009 &&
        Math.abs(tip[2]-.00690025)<.00045 && inv(D,axis)[2]>Math.cos(1.6*RAD) && D[8]>Math.cos(3*RAD)
    } else if (this.task==='nest') {
      good=released && c.nested && Math.hypot(rel[0],rel[1])<.008 && rel[2]>0 &&
        rel[2]<.02 && Math.min(R[8],D[8])>Math.cos(8*RAD)
    } else {
      good=held && low && (this.task==='lift'||Math.max(...c.force)<=GENTLE_LIMIT_N)
    }
    this.held=good?this.held+5:0
    if(this.held>=this.required) this.outcome='success'
  }
  get achieved() { return this.task==='pose' ? this.held===this.required : this.outcome==='success' }
}
