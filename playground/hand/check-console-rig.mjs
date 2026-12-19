// Regression checks for the browser reconstructions. Do not mix with agent trials.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import init from '../../web/blog/roboui/hand/media/mujoco.js'
import {Rig} from '../../web/blog/roboui/hand/engine.js'
import {fixture} from '../../web/blog/roboui/hand/revo-fixtures.js'

import {consoleRig,forward} from '../../web/blog/roboui/hand/console-rig.js'
import {grasps} from '../../web/blog/roboui/hand/console-poses.js'
import vm from 'node:vm'
const base=new URL('../../web/blog/roboui/hand/media/',import.meta.url)
const file=name=>gunzipSync(readFileSync(new URL(name+'.gz',base)))
const read=id=>JSON.parse(file(id+'.json'))
const wasmBinary=file('mujoco.wasm')
const layout=read('revo-layout')
const c={}
vm.runInNewContext(readFileSync(new URL('../vendor/skydive/three.min.js',import.meta.url),'utf8'),c)
const T=c.THREE, mj=await init({wasmBinary})
let count=0,max=0
for(const robot of ['sharpa','revo'])for(const [task,left] of [['install_dimm_power_on',false],['rotate_knob',true],['rotate_knob',false]]){
 const rig=new Rig(mj,fixture(read(robot+'-cups'),task,false,left),layout)
 const state=rig.reset(task,'vision','MT')
 const {m,d,cfg}=rig,live=d.qpos.slice(),time=d.time
 const tree=consoleRig(rig)
 assert.deepEqual(d.qpos,live);assert.equal(d.time,time)
 for(const [side,hand] of Object.entries(tree)){
  const target=cfg.order.map(i=>i+(side==='left'&&cfg.pair?(rig.revo?27:29):0))
  const poses=grasps(rig)
  assert.equal(poses.length,39)
  for(const {deg} of poses){
    const fk=forward(T,hand,deg)
    target.forEach((j,i)=>{d.qpos[j]=deg[i]*Math.PI/180})
    mj.mj_kinematics(m,d)
    for(const {id,axes} of hand.rows){
      const e=fk.map.get(id).world.elements
      const delta=Math.max(...[0,1,2].flatMap(i=>[Math.abs(e[12+i]-d.xpos[id*3+i]),...[0,1,2].map(j=>Math.abs(e[j*4+i]-d.xmat[id*9+i*3+j]))]))
      max=Math.max(max,delta)
      assert.ok(delta<1e-9,robot+' '+side+' '+cfg.bodies[id]+' '+delta)
      for(const {n} of axes){
        const j=m.jnt_qposadr.indexOf(target[n])
        assert.ok(fk.anchors[n].distanceTo(new T.Vector3().fromArray(d.xanchor,3*j))<1e-9)
      }
    }
    count++
  }
 }
 rig.dispose()
}
console.log({count,max})
