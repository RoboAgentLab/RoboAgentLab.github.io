// Replay the same pad, grip and wait commands available to users. Only the
// script knows the dimensions in advance. These runs do not measure an agent.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import init from '../../web/blog/roboui/hand/media/mujoco.js'
import {Rig} from '../../web/blog/roboui/hand/engine.js'
import {fixture,fixtureIds} from '../../web/blog/roboui/hand/revo-fixtures.js'
import {promptText} from '../../web/blog/roboui/hand/tasks.js'
import {teamTasks} from '../../web/blog/roboui/hand/revo-stations.js'
import {moveWrist,stepMM} from '../../web/blog/roboui/hand/dock-motion.js'
import {writeFileSync} from 'node:fs'

const base=new URL('../../web/blog/roboui/hand/media/',import.meta.url)
const file=name=>gunzipSync(readFileSync(new URL(name+'.gz',base)))
const read=id=>JSON.parse(file(id+'.json'))
const wasmBinary=file('mujoco.wasm')
const layout=read('revo-layout')
const place=(x,y,z,hand)=>({type:'wrist',mm:[x,y,z],deg:[0,0,0],hand})
const grip=(percent,hand)=>({type:'grip',percent,hand})
const wait={type:'wait'}
function moves(task,robot){
  if(task==='pan_to_stove')return [grip(80,'both'),wait,place(0,0,95,'both'),wait,place(195,0,95,'both'),place(195,0,35,'both'),place(195,0,30,'both'),place(195,0,27,'both'),wait,place(195,0,25,'both'),wait,grip(0,'both'),wait,wait]
  const set=(hand)=>[grip(80,hand),wait,place(0,0,80,hand),wait,place(145,0,80,hand),place(145,0,10,hand),place(145,0,0,hand),wait,grip(0,hand),wait,wait]
  if(task!=='pack_groceries') return [...set('left'),...set('right')]
  const deposit=(hand,y)=>[grip(80,hand),wait,place(0,y,85,hand),wait,place(165,y,85,hand),place(165,y,hand==='both'&&robot==='sharpa'?25:20,hand),wait,grip(0,hand),wait,wait,place(165,y,130,hand)]
  return [place(0,-80,130,'right'),place(0,-80,0,'right'),...deposit('right',-80),
    place(0,195,130,'right'),place(0,45,130,'left'),place(0,195,5,'both'),...deposit('both',195),
    place(0,45,130,'right'),place(0,45,0,'right'),...deposit('right',45)]
}

function* jog(r,route){
  for(const a of route){
    if(a.type!=='wrist'){
      if(a.hand==='both')delete a.hand
      yield {...a,via:'dock'}
      continue
    }
    for(const i of [0,1,2]){
      for(let retries=0;retries<=55;retries++){
        const frame=r.frame(),view=a.hand==='left'?frame.left:frame
        const d=a.mm[i]-view.offset[i]
        if(Math.abs(d)<.01)break
        assert.ok(retries<55)
        const step=stepMM.filter(x=>x<=Math.abs(d)+.001).at(-1)
        const pad=[[1,3,0],[4,5,2]][Number(d<0)][i]
        const cmd=moveWrist(view,false,pad,step,r.bounds)
        if(a.hand!=='both')cmd.hand=a.hand
        yield cmd
      }
    }
  }
}
const order={
  set_table:['mug:left','goblet:right'],
  arrange_condiments:['salt:left','pepper:right'],
  pack_groceries:['can:right','snacks:both','milk:right'],
  pan_to_stove:['pan:both']
}
const filter=process.argv.slice(2)
assert.deepEqual(teamTasks.toSorted(),Object.keys(order).sort())
let cases=0, prompts=0
for(const robot of ['sharpa','revo']){
  if(filter.length&&!filter.includes(robot))continue
  for(const task of ['set_table','pan_to_stove','arrange_condiments','pack_groceries']){
    const source=read(robot+'-cups')
    const original=fixture(source,task)
    assert.ok(!original.pair)
    assert.throws(()=>fixture(source,'insert_peg',true),/Unsupported/)
    const mj=await init({wasmBinary})
    const r=new Rig(mj,fixture(source,task,true),layout)
    const {cfg}=r
    assert.ok(cfg.free.team&&cfg.pair)
    const drive=(a,snap)=>{
      r.plan(a)
      while(r.busy){
        r.advance(Math.min(20,40-r.ms%40))
        if(snap&&r.ms%40===0)snap()
      }
    }
    try{
      for(const variant of robot==='sharpa'?['MT']:['MT','MX'])for(const mode of ['touch','vision']){
        const initial=r.reset(task,mode,variant)
        assert.ok(initial.left)
        assert.equal(r.finish().score,0)
        const settings={robot,variant,mode,task,wrist:'dock',team:true}
        for(const zh of [false,true]){
          const p=promptText({...settings,zh},{joints:cfg.joints,ranges:r.ranges,bounds:r.bounds,fixture:task})
          assert.ok(p.includes('RevoBench')&&p.includes('GraspDock')&&!p.includes('undefined'),p.slice(0,130))
          assert.ok(p.includes(zh?'双手':'Both'))
          if(task==='pack_groceries')assert.ok(p.includes('95 mm')&&p.includes(zh?'牛奶':'milk'))
          prompts++
        }
        const dest=process.env.TRACES&&variant==='MT'&&mode==='touch'?process.env.TRACES+'/'+task+'_team_'+robot:null
        const video=[],labels=[],controls=[],sequence=[]
        let high=0,peak=0
        const snap=()=>{
          high=Math.max(high,r.score.height)
          peak=Math.max(peak,r.score.peak||0)
          if(!dest||labels.at(-1)?.t===r.ms)return
          video.push(Buffer.from(Float32Array.from([...r.d.xpos,...r.d.xmat]).buffer))
          const round=a=>Array.from(a,v=>Math.round(v*1e2)/1e2)
          labels.push({t:r.ms,p:r.score.phase,outcome:r.score.outcome,load:round(r.contact.objectLoad),
            other:round(r.contact.leftLoad),xyz:round(r.score.offset||[]),degrees:r.score.angle,z:r.score.height,
            item:r.score.which||'pan',hand:r.score.expectedHand||'both'})
        }
        r.reset(task,mode,variant)
        snap()
        for(const step of jog(r,moves(task,robot))){
          if(r.score.outcome!=='running')break
          controls.push({...step,t:r.ms})
          const f=r.frame()
          assert.equal(!!f.touch,mode==='touch')
          if(f.touch)assert.equal(f.touch.leftLoad.length,5)
          const phase=f.score.phase
          drive(step,snap)
          if(phase==='grasp'&&r.score.phase==='carry'){
            const held=x=>x[0]>=.05&&x.slice(1).some(n=>n>=.05)
            const l=held(r.contact.leftLoad),right=held(r.contact.objectLoad)
            const key=r.score.which||'pan', side=r.score.expectedHand||'both'
            assert.equal(l,side!=='right')
            assert.equal(right,side!=='left')
            sequence.push(key+':'+side)
          }
        }
        const result=r.finish()
        assert.equal(result.score,100,JSON.stringify({robot,task,variant,mode,result,step:controls.at(-1)}))
        assert.deepEqual(sequence,order[task])
        assert.ok(r.score.held>=1000&&r.score.bump<=.1&&r.score.load<=20)
        if(cfg.free.items)assert.ok(r.score.overall.every(Boolean))
        else assert.ok(r.score.lifted&&r.contact.nested&&!r.contact.onDesk&&!r.contact.touching)
        assert.throws(()=>r.plan(wait),/closed/)
        snap()
        if(dest){
          const {bodies,tips,palm,version,fixture}=cfg
          const meta={...settings,protocol:'roboui-bimanual-v1',bodies,tips,palm,version,fixture,
            freeKind:cfg.free.kind,controls,labels,duration:r.ms,high,peak,sequence,
            origin:'RoboUI scripted replay',source:process.env.SOURCE||'workspace',score:result.score,official:false}
          writeFileSync(dest+'.bin',Buffer.concat(video))
          writeFileSync(dest+'.json',JSON.stringify(meta))
        }
        console.log('passed',robot,task,variant,mode,controls.length,r.ms)
        cases++
      }
      r.reset(task,'touch','MT')
      // Wrong order or only one hand. Completing an isolated lift never suffices.
      const bad=task==='pack_groceries'?[place(0,45,130,'right'),place(0,45,0,'right'),grip(80,'right'),wait,place(0,45,80,'right'),wait]:
        [grip(80,'right'),wait,place(0,0,80,'right'),wait]
      for(const a of bad)if(r.score.outcome==='running')drive(a)
      assert.equal(r.score.phase,'grasp')
      assert.equal(r.finish().score,0)
      r.reset(task,'touch','MT')
      // Even a correct grasp, released outside the goal, must fail.
      for(const a of moves(task,robot)){
        drive(a)
        if(r.score.phase==='carry')break
      }
      assert.equal(r.score.phase,'carry')
      drive(grip(0,'both'))
      if(r.score.outcome==='running')drive(wait)
      assert.equal(r.finish().score,0)
    }finally{r.dispose()}
  }
}
assert.ok(cases>0&&prompts===cases*2)
if(!filter.length)assert.equal(cases,24)
console.log('Bimanual controls',cases,'prompts',prompts)
