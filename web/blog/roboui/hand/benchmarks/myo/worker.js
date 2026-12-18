import init from '../../media/mujoco.js'
import {asset} from '../../math.js'
import {loadModel} from '../engine.js'
import {Myo,frames} from './kernel.js'

let run
self.onmessage=async({data:req})=>{
  try{
    const states=[]
    if(req.type==='open'){
      const {cfg,touch}=req
      const [mj,binary,excitation]=await Promise.all([
        asset('mujoco.wasm.gz').then(wasmBinary=>init({wasmBinary})),
        asset('benchmarks/'+cfg.model+'.mjb.gz'),
        asset('benchmarks/myo-excitation.json.gz')
      ])
      run?.dispose()
      run=new Myo(mj,loadModel(mj,binary),cfg,excitation,touch)
      states.push(run.snapshot())
    }else if(req.type==='step'){
      if(req.expected!==run.count||!frames.includes(req.length)||run.stopped)throw Error('Invalid step request')
      for(let i=0;i<req.length&&!run.stopped;i++){
        run.frame(req.input)
        states.push(run.snapshot())
      }
    }else if(req.type==='reset'){
      run.reset()
      states.push(run.snapshot())
    }else throw Error('Unknown request')
    self.postMessage({states})
  }catch(e){
    self.postMessage({error:String(e.message||e)})
  }
}
