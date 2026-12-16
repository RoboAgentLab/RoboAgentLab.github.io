import init from '../media/mujoco.js'
import { asset } from '../math.js'
import { loadModel, Session } from './engine.js?v=8'

let session,active=false
async function boot(cfg,tactile) {
  if(cfg.suite==='dexjoco') {
    const [{kernel},wasm,bytes]=await Promise.all([
      import('./dex-kernel.js'),asset('benchmarks/dex340.wasm.gz'),asset('benchmarks/'+cfg.model+'.mjb.gz')
    ])
    const {mj,model}=await kernel(wasm,bytes)
    session=new Session(mj,model,cfg,tactile)
    return
  }
  const [mj,bytes]=await Promise.all([
    asset('mujoco.wasm.gz').then(wasmBinary=>init({wasmBinary})),
    asset('benchmarks/'+cfg.model+'.mjb.gz')
  ])
  session=new Session(mj,loadModel(mj,bytes),cfg,tactile)
}
self.onmessage=async({data})=>{
  if(active)return
  active=true
  try {
    if(data.type==='run') {
      const start=performance.now()
      const t0=session.d.time
      for(const frame of session.execute(data.action)) {
        const delay=(session.d.time-t0)*1000-(performance.now()-start)
        if(delay>1)await new Promise(resolve=>setTimeout(resolve,delay))
        postMessage({type:'frame',...frame})
      }
    } else {
      if(data.type==='boot')await boot(data.cfg,data.tactile)
      else session.reset()
      postMessage({type:'ready',state:session.snapshot(),qpos:Array.from(session.d.qpos)})
    }
  } catch(e) {
    console.error(e)
    postMessage({type:'error',message:String(e.message||e)})
  } finally {active=false}
}
