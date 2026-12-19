// GraspDock's controls must preserve each hand's native joint order and limits.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import init from '../../web/blog/roboui/hand/media/mujoco.js'
import {Rig} from '../../web/blog/roboui/hand/engine.js'
import {fixture,fixtureIds} from '../../web/blog/roboui/hand/revo-fixtures.js'
import {promptText} from '../../web/blog/roboui/hand/tasks.js'
import {mountViews} from '../../web/blog/roboui/hand/dock-views.js'
import {calibrate,contact,mixCommand,moveWrist,readMix} from '../../web/blog/roboui/hand/dock-motion.js'

const base=new URL('../../web/blog/roboui/hand/media/',import.meta.url)
const file=name=>gunzipSync(readFileSync(new URL(name+'.gz',base)))
const read=id=>JSON.parse(file(id+'.json'))
const wasmBinary=file('mujoco.wasm')
const layout=read('revo-layout')
const both=[.052,0,.05,0,0],one=[0,.15,.05,.07,0]
assert.equal(contact(undefined),false)
assert.equal(contact({digitLoad:both}),true)
assert.equal(contact({digitLoad:both,leftLoad:one}),false)
assert.equal(contact({digitLoad:one,leftLoad:both}),false)
assert.equal(contact({digitLoad:both,leftLoad:both}),true)
assert.equal(contact({digitLoad:[.05,.049,0,0,0]}),false)
let prompts=0,cases=0,movements=0
for(const robot of ['sharpa','revo'])for(const task of fixtureIds){
  const mj=await init({wasmBinary})
  const rig=new Rig(mj,fixture(read(robot+'-cups'),task),layout)
  const {cfg}=rig
  try{
    for(const variant of robot==='sharpa'?['MT']:['MT','MX'])for(const mode of ['touch','vision']){
      let frame=rig.reset(task,mode,variant)
      const dock={...calibrate(cfg),views:mountViews(frame,cfg)}
      const {ranges,bounds}=rig
      const details={dock,palm:cfg.palm,joints:cfg.joints,fixture:cfg.fixture,freeKind:cfg.free?.kind,ranges,bounds}
      assert.equal(!!dock.views.left,!!cfg.pair)
      assert.equal(dock.group.length,robot==='sharpa'?22:21)
      for(const c of Object.values(dock.views))if(c){
        assert.ok([...c.eye,...c.at,...c.up].every(Number.isFinite))
        assert.ok(Math.hypot(...c.eye.map((v,k)=>v-c.at[k]))>.05)
      }
      for(const zh of [false,true]){
        const prompt=promptText({robot,task,zh,mode,variant,wrist:'dock'},details)
        assert.ok(prompt.includes('GraspDock')&&prompt.includes(zh?'开启控制':'Enable control'))
        assert.ok(!/undefined|NaN/.test(prompt))
        assert.equal(prompt.includes(zh?'闭合至接触':'Close to contact'),mode==='touch')
        if(!zh)assert.ok(!/[\u3400-\u9fff]/.test(prompt),prompt)
        prompts++
      }
      const execute=a=>{
        rig.plan(a)
        while(rig.busy)rig.advance(20)
        frame=rig.frame()
        assert.equal(!!frame.touch,mode==='touch')
        assert.ok(frame.target.every(Number.isFinite))
        assert.ok(rig.d.qpos.every(Number.isFinite))
        movements++
      }
      assert.throws(()=>moveWrist(frame,false,0,1e4,bounds),/reach/)
      assert.throws(()=>mixCommand(frame,details,-1,80),/range/)
      assert.throws(()=>mixCommand(frame,details,0,101),/range/)
      assert.throws(()=>mixCommand(frame,details,2,NaN),/range/)
      const dz=frame.offset[2]>=bounds[2][1]-1?-1:1
      const pos=moveWrist(frame,false,dz<0?2:0,1,bounds)
      assert.deepEqual(pos.mm,frame.offset.map((x,i)=>x+(i===2?dz:0)))
      execute(pos)
      const rotation=moveWrist(frame,true,3,1,bounds)
      assert.deepEqual(rotation.deg,frame.rotation.map((x,i)=>x+(i===2?1:0)))
      execute(rotation)
      if(cfg.wrists){
        // Clear spring keys before testing the entire range of grip controls.
        execute(moveWrist(frame,false,0,10,bounds))
        assert.equal(rig.score.outcome,'running')
      }
      execute({type:'grip',percent:50,via:'dock'})
      for(const [g,v] of readMix(frame,details).entries()){
        assert.equal(v.manual,false,[robot,task,g,JSON.stringify(v)].join(' '))
        assert.equal(v.percent,50,[robot,task,g,JSON.stringify(v)].join(' '))
      }
      for(const g of [0,1,2,3]){
        const previous=[...frame.target],p=12+g*7
        const action=mixCommand(frame,details,g,p)
        assert.ok(action.deg.some((v,i)=>dock.group[i]===g&&Math.abs(v-previous[i])>.001))
        execute(action)
        for(let j=0;j<previous.length;j++){
          if(dock.group[j]!==g)assert.ok(Math.abs(frame.target[j]-previous[j])<.0001)
          assert.ok(frame.target[j]>=ranges[j][0]-.0001&&frame.target[j]<=ranges[j][1]+.0001)
        }
        assert.equal(readMix(frame,details)[g].percent,p)
      }
      assert.equal(rig.finish().score,0)
      assert.throws(()=>rig.plan(pos),/closed/)
      cases++
    }
  }finally{rig.dispose()}
}
assert.equal(cases,fixtureIds.length*6)
console.log('GraspDock:',cases,'hand / task / feedback combinations,',prompts,'prompts and',movements,'commands passed.')
