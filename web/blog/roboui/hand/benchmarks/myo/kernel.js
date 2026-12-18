// MyoSuite 3.1.0 on the MuJoCo CPU backend. Keep native solved per frame,
// native termination and the Gymnasium time limit as three separate flags.
import {sub, length, dot, rot, mat} from '../../math.js'
const xyz=(v,i)=>Array.from(v.subarray(i*3,i*3+3))
const norm=a=>Math.hypot(...a)
const range=(values,a,b)=>Array.from(values.subarray(a,b))
const within=(x,t)=>Number(x<t)

export function judge(cfg,d){
  const {ref:r,family:kind}=cfg
  const site=i=>xyz(d.site_xpos,i)
  const {near,far}=r
  const terms={act_reg:-norm(d.act)/d.act.length}
  let error,solved,done,sparse,progress
  if(kind==='KeyTurn'){
    const angle=d.qpos.at(-1)
    const [thumb,index]=r.tips.slice(0,2).map(i=>Math.abs(length(sub(site(r.site),site(i)))-.030))
    error=Math.max(thumb,index)
    sparse=angle
    solved=angle>near
    done=error>far
    progress={thumb,index,angle}
    Object.assign(terms,{key_turn:angle,IFtip_approach:-index,THtip_approach:-thumb,
      bonus:Number(angle>Math.PI/2)+Number(angle>Math.PI),
      penalty:-Number(index>far/2)-Number(thumb>far/2)})
  }else if(kind==='ObjHold'){
    error=length(sub(site(r.site),site(r.goal)))
    solved=error<near
    done=error>far
    sparse=-error
    Object.assign(terms,{goal_dist:sparse,bonus:within(error,2*near)+Number(solved),penalty:-Number(done)})
  }else if(kind==='Pose'){
    error=norm(sub(r.angles,d.qpos))
    sparse=-error
    solved=error<near
    done=error>far
    Object.assign(terms,{pose:sparse,bonus:Number(solved)+within(error,1.5*near),penalty:-Number(done)})
  }else if(kind==='Reach'){
    const distances=r.tips.map((id,j)=>length(sub(site(id),site(r.targets[j]))))
    error=norm(distances)
    sparse=-error
    solved=error<near
    done=d.time>2*cfg.substeps*cfg.timestep&&error>far
    progress={distances}
    Object.assign(terms,{reach:sparse,bonus:within(error,2*near)+Number(solved),penalty:-Number(done)})
  }else if(kind==='Reorient'||kind==='PenTwirl'){
    error=length(sub(xyz(d.xpos,r.obj),site(r.goal)))
    const axis=(id,start)=>r.ends?
      rot(mat(d,id),sub(r.ends[start],r.ends[start+1])):
      sub(site(r.sites[start]),site(r.sites[start+1]))
    const a=axis(r.obj,0),b=axis(r.ref,2)
    const cosine=dot(a,b)/(length(a)*length(b)||1)
    done=error>far
    solved=cosine>near&&!done
    progress={cosine,axis:a,reference:b}
    sparse=cosine-error
    Object.assign(terms,{pos_align:-error,rot_align:cosine,drop:-Number(done),
      bonus:error<far?Number(cosine>.9)+5*Number(cosine>.95):0})
  }else throw Error('Unknown MyoHand task')
  const reward=Object.entries(r.weights).reduce((sum,[k,w])=>sum+terms[k]*w,0)
  if(![error,sparse,reward].every(Number.isFinite))throw Error('Invalid hand observation')
  return {error,sparse,reward,solved,done,...progress}
}

export const activate=v=>1/(1+Math.exp(-5*(v-.5)))
export const frames=[1,2,5,10]
export class Myo{
  constructor(mj,m,cfg,excitation,contact=false){
    if(mj.mj_versionString()!==cfg.version||m.nu!==39||m.na!==39||
       m.opt.timestep!==cfg.timestep||cfg.frames<1||cfg.ref.tendons.length!==m.nu||
       (contact&&!cfg.contact))throw Error('MyoHand configuration mismatch')
    // A one-ULP change in Math.exp can accumulate during sustained contacts.
    // Use the same MyoSuite excitation for every value the editors can send.
    if(excitation.length!==2001||excitation.some((x,i)=>Math.abs(activate((i-1000)/1000)-x)>1e-12||!Number.isFinite(x)))
      throw Error('MyoHand excitation table mismatch')
    this.excitation=excitation
    this.mj=mj
    this.m=m
    this.cfg=cfg
    this.d=new mj.MjData(m)
    this.wrench=contact?new mj.DoubleBuffer(6):null
    this.reset()
  }
  reset(){
    const {mj,m,d,cfg}=this
    mj.mj_resetData(m,d)
    const {time,qacc_warmstart,...state}=cfg.start
    for(const [k,v] of Object.entries(state))if(v.length)d[k].set(v.flat())
    d.time=time
    mj.mj_forward(m,d)
    d.qacc_warmstart.set(qacc_warmstart)
    this.count=0
    this.ever=0
    this.first=null
    this.total=0
    this.stopped=false
    this.status=judge(cfg,d)
  }
  sense(){
    const {m,d,mj,cfg,wrench}=this
    const loads=Array(6).fill(0)
    const list=d.contact
    try{
      for(let k=0;k<d.ncon;k++){
        const c=list.get(k)
        try{
          const a=m.geom_bodyid[c.geom1],b=m.geom_bodyid[c.geom2]
          const other=a===cfg.ref.obj?b:b===cfg.ref.obj?a:null
          if(other===null||!other||other===cfg.ref.ref||other===cfg.ref.obj)continue
          const i=cfg.ref.segments.findIndex(ids=>ids.includes(other))
          mj.mj_contactForce(m,d,k,wrench)
          loads[i<0?5:i]+=Math.max(0,wrench.GetView()[0])
        }finally{c.delete()}
      }
    }finally{list.delete()}
    return loads
  }
  snapshot(){
    const {cfg,d,status}=this
    const {tips,targets,goal,tendons}=cfg.ref
    const site=i=>xyz(d.site_xpos,i)
    const paths=tendons.map(id=>{
      const index=d.ten_wrapadr[id],size=d.ten_wrapnum[id]
      return range(d.wrap_xpos,index*3,(index+size)*3)
    })
    return {xpos:d.xpos.slice(),xmat:d.xmat.slice(),time:d.time,
      qpos:Array.from(d.qpos),act:Array.from(d.act),ctrl:Array.from(d.ctrl),
      force:Array.from(d.actuator_force),paths,tips:tips.map(site),
      goals:targets?targets.map(site):goal!==undefined?[site(goal)]:[],
      count:this.count,hits:this.ever,first:this.first,status,total:this.total,stopped:this.stopped,
      ...(this.wrench?{loads:this.sense()}:{})}
  }
  frame(input){
    if(this.stopped)throw Error('Episode ended')
    if(!Array.isArray(input)||input.length!==39||
       input.some(x=>!Number.isFinite(x)||x< -1||x>1))throw Error('Expected 39 controls in [−1, 1]')
    const {mj,m,d,cfg}=this
    d.ctrl.set(input.map(x=>{
      const n=Math.round(x*1000)
      return Math.abs(x-n/1000)<1e-12?this.excitation[n+1000]:activate(x)
    }))
    for(let i=0;i<cfg.substeps;i++)mj.mj_step(m,d)
    mj.mj_forward(m,d)
    this.count++
    if(!d.qpos.every(Number.isFinite)||Math.abs(d.time-this.count*cfg.timestep*cfg.substeps)>1e-7)
      throw Error('MyoHand solver reset')
    const sample=judge(cfg,d)
    sample.truncated=this.count>=cfg.frames
    this.status=sample
    this.stopped=sample.done||sample.truncated
    if(sample.solved){this.ever++;this.first??=this.count}
    this.total+=sample.reward
    return sample
  }
  dispose(){this.wrench?.delete();this.d.delete();this.m.delete()}
}
