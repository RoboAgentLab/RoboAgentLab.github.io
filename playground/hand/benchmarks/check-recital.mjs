import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import init from '../../../web/blog/roboui/hand/media/mujoco.js'
import {loadModel} from '../../../web/blog/roboui/hand/benchmarks/engine.js'
import {Recital,compare,pitch} from '../../../web/blog/roboui/hand/benchmarks/recital/kernel.js'

const asset=name=>gunzipSync(readFileSync(new URL('../../../web/blog/roboui/hand/media/'+name+'.gz',import.meta.url)))
const config=name=>JSON.parse(asset('benchmarks/'+name+'.json'))
const scores=config('robopianist-scores')
const wasmBinary=asset('mujoco.wasm')
assert.deepEqual(compare([],[]),[1,1,1])
assert.deepEqual(compare([4],[]),[1,0,0])
assert.deepEqual(compare([],[4]),[0,1,0])
assert.deepEqual(compare([1,3],[3,7]),[.5,.5,.5])
assert.deepEqual([0,39,87].map(pitch),['A0','C4','C8'])
assert.equal(Object.keys(scores).length,10)
let worst=0,peak=0,total=0
for(const variant of ['dual','left','right']){
  const mj=await init({wasmBinary})
  const key='robopianist-'+variant
  const cfg=config(key)
  const bytes=asset('benchmarks/'+key+'.mjb')
  for(const [tag,track] of Object.entries(scores)){
    if(track.config!==variant)continue
    const oracle=JSON.parse(gunzipSync(readFileSync(new URL('fixtures/robopianist-'+tag+'.json.gz',import.meta.url))))
    for(const touch of [false,true]){
      const s=new Recital(mj,loadModel(mj,bytes),cfg,track,touch)
      try{
        assert.equal(s.snapshot().steps,0)
        assert.equal(s.metrics().f1,null)
        const invalid=s.target.slice()
        invalid[4]=NaN
        assert.throws(()=>s.step(invalid),/range/)
        assert.throws(()=>s.step(invalid.slice(1)),/length/)
        assert.equal(s.steps,0)
        let state
        for(let i=0;i<oracle.controls.length;i++){
          state=s.step(oracle.controls[i])
          assert.equal(!!state.loads,touch)
          if(touch)peak=Math.max(peak,...state.loads.flat())
          assert.deepEqual(state.pressed,oracle.keys[i],tag+' tick '+i)
          assert.equal(+state.pedal,oracle.sustain[i])
          assert.equal(state.ended,i===oracle.controls.length-1)
          const pose=oracle.poses.find(([k])=>k===i)
          if(pose){
            // Short transitions should match closely. Over a whole song, small
            // contact differences accumulate across >7,000 solver steps.
            for(const [actual,ref,limit] of [[s.d.qpos,pose[1],1e-4],[s.d.qvel,pose[2],5e-4]]){
              const error=Math.max(...actual.map((x,k)=>Math.abs(x-ref[k])))
              worst=Math.max(worst,error)
              assert.ok(error<(i<9?1e-6:limit),tag+' tick '+i+': '+error)
            }
          }
          total++
        }
        for(const [id,ref] of Object.entries(oracle.scores)){
          assert.ok(Math.abs(state.metrics[id]-ref)<1e-10,tag+' '+id)
        }
        assert.throws(()=>s.step(s.target),/ended/)
        assert.equal(s.reset().steps,0)
        assert.deepEqual(s.history,[])
      }finally{s.dispose()}
    }
    console.log(tag,track.notes.length,oracle.scores.f1.toFixed(6))
  }
}
assert.ok(peak>.01)
console.log('RoboPianist parity:',total,'ticks, max pose/speed difference',worst,'peak N',peak)
import {songs,choose,prompt,estimate,command} from '../../../web/blog/roboui/hand/benchmarks/recital/controls.js'
assert.deepEqual(Object.keys(scores).sort(),Object.keys(songs).sort())
const engine=await init({wasmBinary})
let combinations=0,taps=0
for(const [tag,song] of Object.entries(scores)){
  const id='robopianist-'+song.config,cfg=config(id)
  for(const mode of ['touch','vision']){
    const s=new Recital(engine,loadModel(engine,asset('benchmarks/'+id+'.mjb')),cfg,song,mode==='touch')
    try{
      for(const wrist of ['piano','sliders']){
        for(const lang of ['zh','en']){
          const query=choose(new URLSearchParams({task:tag,wrist,mode,lang}),scores)
          assert.deepEqual(query,{task:tag,wrist,mode,zh:lang==='zh'})
          const text=prompt(query,song)
          assert.ok(text.includes(song.native))
          assert.equal(/[\u4E00-\u9FFF]/.test(text),lang==='zh')
        }
        const run=action=>action.map(row=>s.step(row))
        for(const h of cfg.hands){
          for(let k=0;k<5;k++){
            const before=s.reset()
            const move=command(cfg,before.target,h,'tap',k,0,3)
            assert.deepEqual(s.target,cfg.start.ctrl.concat(0))
            const seq=run(wrist==='piano'?move:move.map(r=>command(cfg,r,null,'send')[0]))
            assert.equal(seq.length,5)
            assert.equal(seq[4].pressed.length,0)
            assert.equal(seq[2].pressed.length,1)
            if(mode==='touch')assert.ok(seq.slice(0,3).some(x=>x.loads[cfg.hands.indexOf(h)][k]>0),tag+' '+h.side+' '+k)
            else assert.ok(seq.every(x=>!('loads' in x)))
            assert.notEqual(estimate(cfg,before,h.tips[k]),'—')
            taps++
          }
          for(const index of [0,1,20,21]){
            const j=h.start+index
            for(const sign of [-1,1]){
              const end=command(cfg,s.target,h,'change',index,sign*1000)
              assert.equal(end[0][j],cfg.control[j][sign>0?1:0])
            }
          }
        }
        assert.equal(run(command(cfg,s.target,null,'pedal'))[0].pedal,true)
        assert.throws(()=>command(cfg,s.target,cfg.hands[0],'tap',6))
        assert.throws(()=>command(cfg,s.target,cfg.hands[0],'change',0,NaN))
        assert.throws(()=>command(cfg,s.target,null,'send',0,0,100))
        assert.equal(s.reset().steps,0)
        combinations++
      }
    }finally{s.dispose()}
  }
}
console.log('RoboPianist controls:',combinations,'cases,',2*combinations,'prompts,',taps,'physical tap / release sequences.')
