// One environment action is 10 steps of 5 ms, followed by a MIDI evaluation.
// The native model has no keyboard actuators. Ctrl addresses only the hands.
const tol=.00872665
export const stepTime=.05
export const pitch=k=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][(k+21)%12]+(Math.floor((k+21)/12)-1)
export const fingers=['TH','FF','MF','RF','LF']
export const names=['Thumb','Index','Middle','Ring','Little']
export const chinese=['拇指','食指','中指','无名指','小指']

// RoboPianist 1.0.10 MidiEvaluationWrapper macro-averages *frames*, with
// zero_division=1. A silent frame earns F1=1 only when no keys are pressed.
export function compare(want,have){
  const matches=have.filter(v=>want.includes(v)).length
  return [have.length?matches/have.length:1, want.length?matches/want.length:1,
    want.length+have.length?2*matches/(want.length+have.length):1]
}

const fields=['precision','recall','f1','sustain_precision','sustain_recall','sustain_f1']
export class Recital{
  constructor(mj,m,cfg,track,touch){
    if(mj.mj_versionString()!==cfg.version||cfg.control.length!==m.nu||
       m.nu!==22*cfg.hands.length||cfg.frames!==10||cfg.timestep!==.005||
       !track.notes.length||track.notes.length!==track.sustain.length||
       cfg.model!=='robopianist-'+track.config)throw Error('Model or score mismatch')
    this.mj=mj
    this.m=m
    this.d=new mj.MjData(m)
    this.cfg=cfg
    this.track=track
    this.sensor=touch?new mj.DoubleBuffer(6):null
    this.contacts=new Map()
    if(touch)cfg.hands.forEach((h,i)=>{
      h.tips.forEach((id,k)=>this.contacts.set(id,[i,k]))
    })
    this.bounds=[...cfg.control,[0,1]]
    this.reset()
  }
  reset(){
    const {mj,m,d,cfg}=this
    mj.mj_resetData(m,d)
    const {time,qacc_warmstart,...other}=cfg.start
    for(const [k,v] of Object.entries(other))if(v.length)d[k].set(v.flat())
    d.time=time
    mj.mj_forward(m,d)
    d.qacc_warmstart.set(qacc_warmstart)
    this.steps=0
    this.pedal=false
    this.total=fields.map(()=>0)
    this.pressed=this.keys()
    this.target=[...d.ctrl,0]
    this.history=[]
    return this.snapshot()
  }
  sense(){
    // Only contacts between an actual distal finger link and a piano key.
    const {mj,m,d}=this
    const rows=this.cfg.hands.map(()=>[0,0,0,0,0])
    const cs=d.contact
    try{
      for(let i=0;i<d.ncon;i++){
        const c=cs.get(i)
        try{
          const a=m.geom_bodyid[c.geom1],b=m.geom_bodyid[c.geom2]
          const partner=a>=3&&a<=90?b:b>=3&&b<=90?a:-1
          if(!this.contacts.has(partner))continue
          const [hand,digit]=this.contacts.get(partner)
          mj.mj_contactForce(m,d,i,this.sensor)
          rows[hand][digit]+=Math.max(0,this.sensor.GetView()[0])
        }finally{c.delete()}
      }
    }finally{cs.delete()}
    return rows
  }
  keys(){
    const out=[]
    for(let k=0;k<88;k++)if(this.d.qpos[k]>=this.cfg.keyRanges[k][1]-tol)out.push(k)
    return out
  }
  metrics(){
    return Object.fromEntries(fields.map((s,i)=>[s,this.steps?this.total[i]/this.steps:null]))
  }
  snapshot(){
    const {d,steps,pedal,pressed,target}=this
    return {steps,pedal,pressed,target,ended:steps===this.track.notes.length,
      metrics:this.metrics(),q:d.qpos.slice(0,88),xpos:d.xpos.slice(),xmat:d.xmat.slice(),
      ...(this.sensor?{loads:this.sense()}:{})}
  }
  step(row){
    const {d,m,mj,cfg,track,steps:i}=this
    if(i>=track.notes.length)throw Error('Piece ended')
    if(!Array.isArray(row)||row.length!==this.bounds.length)throw Error('Action length')
    for(let j=0;j<row.length;j++){
      const [lo,hi]=this.bounds[j]
      if(!Number.isFinite(row[j])||row[j]<lo||row[j]>hi)throw Error('Out of range '+j)
    }
    this.target=[...row]
    d.ctrl.set(row.slice(0,-1))
    this.pedal=row.at(-1)>=.5
    for(let k=0;k<cfg.frames;k++)mj.mj_step(m,d)
    if(!d.qpos.every(Number.isFinite)||Math.abs(d.time-cfg.start.time-(i+1)*stepTime)>1e-6)throw Error('Solver failed')
    // Update poses and forces at the visible state without changing the next
    // integration's warm start. No key or hand coordinates are overwritten.
    const warm=d.qacc_warmstart.slice()
    mj.mj_forward(m,d)
    d.qacc_warmstart.set(warm)
    this.pressed=this.keys()
    const points=compare(track.notes[i],this.pressed).concat(compare(track.sustain[i]?[1]:[],this.pedal?[1]:[]))
    points.forEach((n,j)=>this.total[j]+=n)
    this.steps++
    this.history.push({tick:this.steps,action:this.target,pressed:this.pressed,sustain:this.pedal})
    return this.snapshot()
  }
  dispose(){
    this.sensor?.delete()
    this.d.delete()
    this.m.delete()
  }
}
