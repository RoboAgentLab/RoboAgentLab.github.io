// Exercise the same controller and MuJoCo worker interface as both visual decks.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { suites } from '../../../web/blog/roboui/hand/benchmarks/catalog.js'
import { kernel } from '../../../web/blog/roboui/hand/benchmarks/dex-kernel.js'
import { Session, rangeDegrees } from '../../../web/blog/roboui/hand/benchmarks/engine.js'
import { shiftWrist } from '../../../web/blog/roboui/hand/benchmarks/dex.js'
import { decks, setupControls, motionKey, compose } from '../../../web/blog/roboui/hand/benchmarks/dex-controls.js'
import { guide } from '../../../web/blog/roboui/hand/benchmarks/prompts.js'

const dir=new URL('../../../web/blog/roboui/hand/media/benchmarks/',import.meta.url)
const file=name=>gunzipSync(readFileSync(new URL(name+'.gz',dir)))
const wasm=file('dex340.wasm')
let total=0, shots=0, prompts=0
const near=(x,y,eps=1e-6)=>assert.ok(Math.abs(x-y)<eps,x+' != '+y)
const q=(a,b=1)=>near(Math.hypot(...a),b)
for(const name of Object.keys(suites.dexjoco.tasks)){
  const cfg=JSON.parse(file('dexjoco-'+name+'.json'))
  const {mj,model}=await kernel(wasm,file('dexjoco-'+name+'.mjb'))
  const s=new Session(mj,model,cfg,true)
  const n=cfg.hands.length, side=n-1
  const ranges=cfg.hands[0].order.map(i=>rangeDegrees(cfg.control[i]))
  try{
    for(const h of cfg.hands){
      assert.deepEqual(h.order.map(i=>rangeDegrees(cfg.control[i])),ranges)
      assert.notEqual(cfg.bodies.indexOf('attachment'+(n>1?'_'+h.side:'')),-1)
    }
    for(const wrist of decks){
      let baseline
      const rua=wrist==='dexrua'
      for(const mode of ['touch','vision']){
        s.tactile=mode==='touch'
        s.reset()
        const state=setupControls(cfg,wrist)
        for(const zh of [true,false]){
          const text=guide(cfg,{mode,side,wrist,steps:20},null,(a,b)=>zh?a:b)
          assert.ok(text.includes(name)&&text.includes(rua?'Dex RUA':'RUA Cockpit'))
          assert.ok(zh?text.includes('仿真'):!/[一-龥]/u.test(text))
          assert.ok(!/joint curve|undefined|NaN/i.test(text))
          prompts++
        }
        const command=(key,index=side)=>compose(cfg,s.snapshot(),index,state,key,ranges,shiftWrist)
        const run=(key,i=side)=>{
          const {action,shapes}=command(key,i)
          const list=[...s.execute({...action,side:i,steps:4})]
          state.shapes=shapes
          const native=list.flatMap(f=>f.native)
          assert.equal(native.length,4)
          for(const a of native){
            assert.equal(a.length,23*n)
            assert.ok(a.every(Number.isFinite))
            q(a.slice(3,7))
            if(n>1)q(a.slice(26,30))
          }
          shots++
          return native.at(-1)
        }
        if(!rua){
          assert.throws(()=>command('w'),/not armed/)
          state.owner=true
          assert.throws(()=>command('g'),/not armed/)
          state.armed=true
          assert.throws(()=>command('w',2),/not armed/)
        }
        assert.deepEqual(motionKey('w',state),rua?[0,30]:[1,10])
        const start=s.snapshot()
        const w=run('w')
        if(!baseline)baseline=w
        else assert.deepEqual(w,baseline)
        const mount=cfg.hands[side].mount
        near(w[rua?0:1],mount[rua?0:1]+(rua?.03:.01),2e-6)
        if(n>1)assert.deepEqual(w.slice(23,26),cfg.hands[0].mount)
        const hand=s.snapshot().hands[side]
        assert.equal(Boolean(hand.touch),s.tactile)
        assert.notDeepEqual(hand.wrist_mm,start.hands[side].wrist_mm)
        run(rua?'l':'rx+')
        const index=rua&&n===2?2:side
        run(rua?'7':'g',index)
        const out=s.snapshot()
        if(index===2){
          assert.deepEqual(out.hands[0].offset,[0,0,0])
          near(out.hands[1].offset[0],30)
          near(out.hands[0].target[0],-out.hands[1].target[0])
          assert.ok(out.hands[1].target[0]<0)
        }
        if(n===2&&!rua){
          assert.deepEqual(out.hands[0].target,start.hands[0].target)
          run('finger0+',0)
        }
        const before=s.snapshot().hands[side].target
        run(rua?'g':'finger0+')
        const after=s.snapshot().hands[side].target
        assert.deepEqual(after.slice(4),before.slice(4))
        assert.equal(after[0],before[0])
        near(after[1]-before[1],rua?.3*180/Math.PI:5)
        const f=s.snapshot()
        const previous=f.hands.map((h,i)=>({target:h.target,shape:state.shapes[i]}))
        assert.equal(setupControls(cfg,'dexrua',f).shapes[side].custom,true)
        assert.deepEqual(setupControls(cfg,wrist,f,previous).shapes,state.shapes)
        assert.ok(!setupControls(cfg,'cockpit',f).armed)
        assert.deepEqual(s.snapshot().hands,f.hands)
        if(!rua)run('joint12+')
        if(rua){
          state.local=true
          const step=command('w').action.targets[side].slice(0,3)
          q(step.map((x,i)=>x-out.hands[side].offset[i]),30)
          run('o')
          run('x')
          run('z')
          run('y')
        }
        const t=command('w').action
        t.targets[side][0]=10000
        const snap=s.snapshot()
        assert.throws(()=>[...s.execute({...t,side,steps:1})],/bounds/)
        assert.equal(s.steps,snap.steps)
        assert.deepEqual(s.snapshot().hands,snap.hands)
        run(' ')
        total++
      }
    }
  }finally{s.dispose()}
}
console.log('DexJoCo panels:',total,'task/UI/feedback sessions,',shots,'physical actions including holds,',prompts,'localized prompts')
