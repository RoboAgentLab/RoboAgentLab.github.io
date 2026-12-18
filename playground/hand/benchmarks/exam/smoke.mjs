// Test the published bytes, including path stripping and cross-task chunk reuse.
// Usage: node smoke.mjs [id] (omit id for the full 60-case sweep)
import { readFileSync as read } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
const root = new URL('../../../../web/blog/roboui/hand/',import.meta.url)
const web = new URL('benchmarks/exam/',root)
const py = new URL('media/benchmarks/exam/py/',root)
const catalog = JSON.parse(read(new URL('catalog.json',web)))
const bytes = async path=>new Uint8Array(gunzipSync(read(new URL('media/'+path,root))))
const key=process.argv[2]

if(!key) {
  let fail=0
  for(const id of Object.keys(catalog.entries)){
    const result=spawnSync(process.execPath,[fileURLToPath(import.meta.url),id], {stdio:'inherit'})
    if(result.status!==0)fail++
  }
  assert.equal(fail,0)
} else {
  const {physicsAssets,renderAssets}=await import(new URL('loader.js',web))
  const {newSession}=await import(new URL('session.js',web))
  const {maps,initial,prepare,segment,contactMap,forceReadout}=await import(new URL('control.js',web))
  const {loadPyodide}=await import(new URL('pyodide.mjs',py))
  const entry=catalog.entries[key]
  const bundle=await physicsAssets(catalog,entry,bytes)
  const {config:cfg,checkpoint,visuals,kernel,modelBytes,bindings}=bundle
  assert(!Buffer.from(modelBytes).includes('/Users/'))
  const meshes=await renderAssets(catalog,entry,bytes)
  for(const g of visuals)if(g.type===7)assert(meshes[g.mesh].t.length)
  const joints=maps(cfg)
  const begin=initial(cfg,joints)
  const {promptFor,taskTitles,robots}=await import(new URL('prompts.js',web))
  assert(taskTitles[cfg.task] && cfg.instruction?.trim())
  const prompts=new Set()
  for(const layout of ['keys','sliders'])for(const touch of [true,false]){
    const text=promptFor(cfg,{layout,touch,dual:!!joints.left})
    assert(text.includes(robots[cfg.hand]) && text.includes(cfg.instruction.trim()))
    assert(!/undefined|\bNaN\b|\/Users\/|\bnull\b/.test(text))
    assert.equal(text.includes('Vision only'),!touch)
    assert.equal(text.includes('Joint target panel'),layout==='sliders')
    prompts.add(text)
  }
  assert.equal(prompts.size,4)
  const owners=contactMap(checkpoint)
  const python=await loadPyodide({indexURL:fileURLToPath(py)})
  await python.loadPackage('numpy',{messageCallback:()=>{}})
  const sim=await newSession(python,kernel,modelBytes,checkpoint,bindings)
  const q=sim.read('qpos')
  const idle={}
  for (const steps of [2,3,5]){
    sim.run(segment(begin.pose,begin.pose,0,steps,steps))
    idle[steps]=sim.read('qpos')
    assert(!sim.result.success)
    sim.reset()
  }
  const one=(cmd,steps=1)=>{
    const {posture,limited}=prepare(cfg,sim,joints,begin,{side:'right',rate:0,steps,...cmd})
    assert.deepEqual(q,sim.read('qpos'),'IK affected physics')
    const block=segment(begin.pose,posture.pose,0,steps,steps)
    sim.run(block)
    assert(!sim.result.success && sim.n>=1 && sim.read('qpos').every(Number.isFinite))
    const delta=Math.max(...q.map((a,i)=>Math.abs(a-sim.read('qpos')[i])))
    const response=Math.max(...idle[steps].map((a,i)=>Math.abs(a-sim.read('qpos')[i])))
    assert(Number.isFinite(response)&&response>0,cmd.kind+' did not affect configuration')
    const measured=forceReadout(sim.contacts(),owners)
    assert(Object.values(measured).flat().every(Number.isFinite))
    sim.reset()
    assert.deepEqual(q,sim.read('qpos'))
    return {delta,response,limited,goalChange:Math.max(...posture.pose.map((a,i)=>Math.abs(a-begin.pose[i])))}
  }
  const c={kind:'wrist',axis:2,sign:1}
  if(cfg.locked)assert.throws(()=>one(c),/Wrist locked/)
  const exercise=one({kind:'trim',base:false,sign:1,finger:1},5)
  assert(exercise.goalChange>0)
  const wrist=cfg.locked?null:one(c,5)
  const joint=one({kind:'joint', values:{[joints.right.fingers[1][0]]:0.3}},2)
  const preset=one({kind:'preset',shape:'tripod',side:'both'},3)
  for(const e of Object.values(joints)){
    const p=sim.pose(e.palm,begin.pose)
    assert(p.every(Number.isFinite))
  }
  if(joints.left){
    const left=one({kind:'trim',side:'left',base:false,sign:1,finger:1},5)
    assert(left.goalChange>0)
  }
  sim.close()
  console.log(JSON.stringify({key,exercise,wrist,joint,preset}))
}
