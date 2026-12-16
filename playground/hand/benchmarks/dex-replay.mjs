// Run upstream float32 actions through the shipped WASM kernel and state
// machines. No demonstration trajectory or solver is loaded into the UI.
import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {kernel} from '../../../web/blog/roboui/hand/benchmarks/dex-kernel.js'
import {advance} from '../../../web/blog/roboui/hand/benchmarks/dex.js'
import {DexJudge} from '../../../web/blog/roboui/hand/benchmarks/dex-judge.js'

const dir=process.argv[2]
const media=new URL('../../../web/blog/roboui/hand/media/benchmarks/',import.meta.url)
const file=f=>gunzipSync(readFileSync(new URL(f+'.gz',media)))
const wasm=file('dex340.wasm')
const difference=(a,b)=>Math.max(...a.map((x,i)=>Math.abs(x-b[i])))
const rows=[]
for(const f of readdirSync(dir).sort().filter(k=>k.endsWith('.json'))) {
  const {frames,actions,result}=JSON.parse(readFileSync(join(dir,f)))
  const id='dexjoco-'+result.name
  const cfg=JSON.parse(file(id+'.json'))
  assert.equal(result.version,cfg.version)
  assert.equal(result.episode,cfg.episode)
  const {mj,model}=await kernel(wasm,file(id+'.mjb'))
  const d=new mj.MjData(model)
  mj.mj_resetData()
  const {time,qacc_warmstart,...other}=cfg.start
  for(const [key,v] of Object.entries(other))if(v.length)d[key].set(v.flat())
  d.time=time
  mj.mj_forward()
  d.qacc_warmstart.set(qacc_warmstart)
  const judge=new DexJudge(cfg,d)
  let initial=0, peak=0, measured=0, outcome
  for(let i=0;i<Math.min(cfg.budget,actions.length+60);i++) {
    const v=actions[Math.min(i,actions.length-1)]
    measured=i+1
    outcome=advance(cfg,mj,d,judge,v)
    if(frames[0]?.step===measured) {
      const q=difference(d.qpos,frames.shift().qpos)
      peak=Math.max(peak,q)
      if(i<10)initial=peak
    }
    if(outcome.success||outcome.failure)break
  }
  const row={task:cfg.native, episode:cfg.episode, initial,peak,upstream:result.n,measured,
    originalSuccess:result.success, outcome}
  rows.push(row)
  console.log(JSON.stringify(row))
  model.delete()
}
assert.ok(rows.length)
for(const row of rows) {
  assert.ok(row.initial<1e-6,row.task+' startup drift')
  assert.ok(row.originalSuccess&&row.outcome.success,row.task+' task outcome')
}
