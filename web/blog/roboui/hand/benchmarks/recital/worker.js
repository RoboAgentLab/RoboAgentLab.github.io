import init from '../../media/mujoco.js'
import {asset} from '../../math.js'
import {loadModel} from '../engine.js'
import {Recital} from './kernel.js'

let episode
self.onmessage=async({data:msg})=>{
  try{
    if(msg.type==='open'){
      const {cfg,track,touch}=msg
      const [mj,binary]=await Promise.all([
        asset('mujoco.wasm.gz').then(wasmBinary=>init({wasmBinary})),
        asset('benchmarks/'+cfg.model+'.mjb.gz')
      ])
      episode?.dispose()
      episode=new Recital(mj,loadModel(mj,binary),cfg,track,touch)
    }else if(msg.type==='next'){
      if(msg.expected!==episode.steps)throw Error('Out of order')
      episode.step(msg.action)
    }else if(msg.type==='reset')episode.reset()
    else throw Error('Unknown request')
    self.postMessage({type:msg.type,state:episode.snapshot()})
  }catch(e){
    self.postMessage({error:String(e.message||e)})
  }
}
