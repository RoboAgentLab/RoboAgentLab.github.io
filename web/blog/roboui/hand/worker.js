// Physics stays off the UI thread. One worker owns exactly one live session.
import init from './media/mujoco.js'
import { Rig } from './engine.js?v=34'
import { fixture } from './revo-fixtures.js?v=34'
import { calibrate } from './dock-motion.js?v=28'
import { mountViews } from './dock-views.js?v=34'
import {geometry} from './tacdive-motion.js?v=34'
import {consoleRig} from './console-rig.js?v=35'
import { asset } from './math.js'
import { Sweep, projection } from './sweep.js'

let simulation, details
async function start({robot,variant,task,mode,team=false,leftOnly=false}) {
  const revo=robot==='revo', probes=task==='probes'
  if ((!revo && robot!=='sharpa') || (!revo && probes)) throw Error('settings')
  const [mj, source, layout]=await Promise.all([
    asset('mujoco.wasm.gz').then(wasmBinary=>init({wasmBinary})),
    asset(robot+(probes?'-probes':task==='insert'?'-peg':'-cups')+'.json.gz'),
    revo?asset('revo-layout.json.gz'):null
  ])
  const cfg=fixture(source,task,team,leftOnly)
  const {palm, tips, bodies, order, joints, version, pin}=cfg
  details={palm,tips,bodies,order,joints,version,pin,fixture:cfg.fixture,freeKind:cfg.free?.kind,team,leftOnly}
  if (probes) {
    simulation=new Sweep(mj,cfg,layout[variant])
    details.map=simulation.projection
    postMessage({type:'ready',details,state:simulation.frame(0)})
  } else {
    simulation=new Rig(mj,cfg,layout)
    details.mount=task==='rotate_knob'||cfg.free?.pivot?cfg.origin:cfg.pivot||cfg.mount
    if(cfg.wrists){
      details.wrists=cfg.wrists
      details.mount=cfg.wrists[0]
    }
    details.bounds=simulation.bounds
    details.ranges=simulation.ranges
    reset({task,mode,variant})
  }
}

// Reuse a compiled rig across idle resets, feedback modes and compatible
// tasks. A new worker is created on a change of geometry or during motion.
function reset({task,mode,variant}) {
  const {cfg,mj,m,revo,layout}=simulation
  details.map=revo&&!cfg.leftOnly&&mode==='touch'?projection(mj,m,cfg,layout[variant])[1]:null
  const state=simulation.reset(task,mode,variant)
  if(cfg.fixture)details.consoleRig=consoleRig(simulation)
  if(cfg.fixture)details.dock={...calibrate(cfg),views:mountViews(state,cfg),tool:geometry(cfg)}
  postMessage({type:'ready',details,state})
}

function fail(error,fatal=true) {
  console.error(error)
  postMessage({type:'error',error:String(error.message||error),fatal})
}

function execute(action) {
  try { simulation.plan(action) }
  catch (e) { fail(e,false); return }
  const start=performance.now(), initial=simulation.ms
  function tick() {
    try {
      simulation.advance(20)
      postMessage({type:'frame',state:simulation.frame()})
      if (simulation.busy) setTimeout(tick, Math.max(0,start+simulation.ms-initial-performance.now()))
    } catch (e) { fail(e) }
  }
  tick()
}

self.onmessage=({data})=>{
  try {
    switch(data.type) {
      case 'start': start(data).catch(fail); break
      case 'reset': reset(data); break
      case 'act': execute(data.action); break
      case 'seek': postMessage({type:'frame',state:simulation.frame(data.time)}); break
      case 'finish': postMessage({type:'result',result:simulation.finish()}); break
      default: throw Error('command')
    }
  } catch(e) { fail(e) }
}
