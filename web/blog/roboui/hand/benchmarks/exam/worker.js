import {newSession} from './session.js'
import {physicsAssets} from './loader.js'
import {initial,maps,prepare,segment,contactMap,forceReadout} from './control.js'

let cfg,sim,posture,hands,owners,touch,stopped=false
const startPy=async()=>{
  const indexURL=new URL('../../media/benchmarks/exam/py/',import.meta.url).href
  const {loadPyodide}=await import('../../media/benchmarks/exam/py/pyodide.mjs')
  const py=await loadPyodide({indexURL})
  await py.loadPackage('numpy')
  return py
}
const ended=()=>sim.result.done||sim.result.failed||sim.result.success
function frame(progress,extra={}) {
  const {success,done,failed,stage,total_stages,reason,failure}=sim.result
  // Vision-only episodes never leave the worker with contact measurements.
  const output={type:'frame',progress,n:sim.n,time:sim.time,posture,
    status:{success,done,failed,stage,total_stages,reason:reason||failure||''},
    xpos:sim.read('xpos'),xmat:sim.read('xmat'),flex:sim.read('flex'),...extra}
  if(touch)output.force=forceReadout(sim.contacts(),owners)
  postMessage(output)
}
async function load({entry,index,mode}) {
  const [py,pack]=await Promise.all([startPy(),physicsAssets(index,entry)])
  const {config,checkpoint,visuals,kernel,modelBytes,bindings,hash}=pack
  cfg=config
  sim=await newSession(py,kernel,modelBytes,checkpoint,bindings)
  hands=maps(cfg)
  owners=contactMap(checkpoint)
  touch=mode==='touch'
  posture=initial(cfg,hands)
  postMessage({type:'scene',cfg,visuals,hash})
  frame(false)
}
let busy=false
async function act(cmd){
  if(busy||!sim||ended())return
  busy=true
  stopped=false
  try {
    const current=posture.pose
    const {posture:next,limited}=prepare(cfg,sim,hands,posture,cmd)
    const count=Math.max(1,Math.min(64,Math.round(.04/(cfg.dt*cfg.substeps))))
    const base=sim.n
    let sent=performance.now()
    while(!ended()&&!stopped&&sim.n-base<cmd.steps&&sim.n<cfg.budget){
      const offset=sim.n-base
      const end=Math.min(offset+count,cmd.steps,cfg.budget-base)
      const block=segment(current,next.pose,offset,end,cmd.steps)
      const n=sim.run(block)
      if(n<1)throw Error('No control tick')
      posture={pose:Array.from(block.subarray((n-1)*cfg.components,n*cfg.components)),grasp:next.grasp}
      if(performance.now()-sent>=40 && sim.n-base<cmd.steps && !ended()){
        frame(true)
        sent=performance.now()
        await new Promise(r=>setTimeout(r,0))
      }
    }
    frame(false,{event:{cmd,from:base,used:sim.n-base,goal:next.pose,limited,stopped}})
  }finally{busy=false}
}
self.onmessage=async ({data})=>{
  try {
    if(data.type==='load'&&!sim)await load(data)
    else if(data.type==='stop')stopped=true
    else if(data.type==='reset'&&!busy&&sim){
      sim.reset()
      posture=initial(cfg,hands)
      frame(false,{reset:true})
    }else if(data.type==='act')await act(data.command)
  }catch(e){
    console.error(e)
    postMessage({type:'fault',error:String(e?.message||e).slice(-450)})
  }
}
