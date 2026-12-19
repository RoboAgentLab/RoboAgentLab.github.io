// Regression checks for the browser reconstructions. Do not mix with agent trials.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import init from '../../web/blog/roboui/hand/media/mujoco.js'
import {Rig} from '../../web/blog/roboui/hand/engine.js'
import {fixture,fixtureIds} from '../../web/blog/roboui/hand/revo-fixtures.js'
import {keys as board,pattern,targetText,isPanel} from '../../web/blog/roboui/hand/revo-panel.js'
import {promptText} from '../../web/blog/roboui/hand/tasks.js'

const base=new URL('../../web/blog/roboui/hand/media/',import.meta.url)
const file=name=>gunzipSync(readFileSync(new URL(name+'.gz',base)))
const read=id=>JSON.parse(file(id+'.json'))
const wasmBinary=file('mujoco.wasm')
const layout=read('revo-layout')
const wrist=(z,yaw=0)=>({type:'wrist',mm:[0,0,z],deg:[0,0,yaw]})
const grip=percent=>({type:'grip',percent})
const wait={type:'wait'}
const place=(x,y,z)=>({...wrist(z),mm:[x,y,z]})
function install(){
  const right=(x,y,z)=>({...place(x,y,z),hand:'right'})
  return [grip(100),place(0,0,24),place(84,0,24),place(84,0,-46),grip(0),place(84,0,66),
    right(84,-136,66),right(0,-136,66),right(0,-136,0),right(0,-136,-19),right(0,-136,66),wait]
}
function insert(task,robot){
  const z=robot==='sharpa'?60:56,y=task==='insert_peg'?115:78
  const path=task==='insert_pen'?
    [place(0,0,80),place(10,30,80),place(10,100,80),place(10,100,10)]:
    [place(0,0,z),...[25,50,70,y].map(j=>place(-4,j,z))]
  const depart=task==='insert_pen'?place(10,90,20):place(-4,y-10,z+10)
  return [grip(80),wait,...path,wait,grip(0),depart,...Array(6).fill(wait)]
}
const carryGrip=(task,robot)=>task==='lift_carton'?(robot==='sharpa'?50:43):80
function tilt(task,robot){
  if(['tray_carry','lift_carton','carry_dutch_oven'].includes(task))
    return [grip(carryGrip(task,robot)),wait,wrist(98),wait,place(140,0,98),place(140,0,12),place(140,0,0),wait,grip(0),wait,wait]
  if(task==='kitchen')return [place(0,0,20),grip(80),wait,place(0,0,141),place(175,0,144),place(175,0,41),
      wait,grip(0),wait,place(175,0,135),place(0,112,135),place(0,112,20),
      grip(80),wait,place(0,112,145),place(175,112,143),place(175,112,41),wait,
      grip(0),wait,place(175,112,146),place(12,224,139),place(0,224,134),place(0,224,20),
      grip(80),place(5,224,139),place(170,224,139),place(170,224,141),place(170,224,41),wait,
      grip(0),wait,wait]
  if(task==='stack_blocks')return robot==='sharpa'?
    [grip(45),wait,place(0,0,92),place(148,46,92),place(148,46,65),wait,
      grip(0),place(148,46,142),wait,wait,place(33,160,133),place(0,160,130),
      place(0,160,2),grip(80),wait,place(0,160,137),place(47,147,144),place(148,46,152),
      place(148,46,132),wait,grip(0),place(148,46,203),wait,wait]:
    [place(0,0,18),grip(70),wait,place(0,0,92),place(148,46,92),place(148,46,64),
      wait,grip(0),place(148,46,142),wait,wait,place(33,160,133),
      place(0,160,130),place(0,160,18),grip(70),wait,place(0,160,137),place(47,147,144),
      place(148,46,152),place(148,46,130),wait,grip(0),place(148,46,203),wait,
      wait]
  if(task==='pack_groceries'){
    return [grip(80),wait,wrist(83),place(175,-27,83),place(175,-27,44),wait,grip(0),wait,
      place(175,-27,149),place(12,120,136),place(12,120,0),grip(80),wait,
      place(12,120,87),place(175,105,87),place(175,105,44),wait,grip(0),wait,
      place(175,105,155),place(12,240,141),place(12,240,0),grip(80),wait,
      place(12,240,85),place(169,237,77),place(169,237,44),wait,grip(0),wait,wait]
  }
  if(task==='set_table'||task==='arrange_condiments'){
    return [grip(80),wait,place(10,0,78),place(142,24,78),place(142,24,12),place(142,24,0),wait,grip(0),wait,
      place(142,24,138),place(33,160,138),place(0,160,138),place(0,160,2),grip(80),wait,
      place(0,160,89),place(142,191,78),place(142,191,12),place(142,191,0),wait,grip(0),wait,wait]
  }
  if(task==='pour_can'||task==='kettle_pour'){
    const roll=(x,y,z,rx)=>({...place(x,y,z),deg:[rx,0,0]})
    const approach=[place(42,12,85),place(140,61,108),roll(140,61,108,-45)]
    const pour=task==='pour_can'?
      [roll(140,61,108,-90),roll(137,109,104,-103),roll(134,128,107,-115)]:
      [roll(140,61,108,-80),roll(140,106,108,-90),roll(140,112,110,-103),roll(140,121,118,-113)]
    return [grip(80),wait,...approach,...pour,wait,wait,roll(140,61,108,-90),
      ...approach.reverse(),wrist(18),wrist(0),wait,grip(0),wait,wait,wait]
  }
  if(task==='hammer')return [grip(80),wait,place(40,0,110),place(90,0,180),
    place(141,2,180),place(141,2,86),place(141,2,165),wait]
  if(task==='cup_hang'){
    const tip=(x,y,z,rx=-102)=>({...place(x,y,z),deg:[rx,0,0]})
    return [grip(80),wait,place(42,12,80),place(140,61,108),tip(140,61,108,-45),tip(140,61,108,-90),
      tip(140,61,108),tip(143,110,98),tip(143,165,86),tip(143,181,80),
      wait,grip(0),tip(82,171,80),...Array(13).fill(wait)]
  }
  if(task==='pan_to_stove')return [grip(80),wait,wrist(85),place(85,26,85),place(181,47,85),
    place(181,47,32),place(181,47,24),wait,grip(0),place(144,16,45),wait]
  const pipette=task==='insert_pipette',sharpa=robot==='sharpa'
  const x=pipette?(sharpa?4:10):(sharpa?155:137)
  const roll=(x,y,z,rx)=>({...place(x,y,z),deg:[rx,0,0]})
  if(pipette){
    const y=sharpa?117:123
    return [grip(80),wait,wrist(90),roll(0,0,90,25),roll(x,60,90,25),roll(x,y,90,25),roll(x,y,21,25),wait]
  }
  const approach=[place(70,20,70),place(x,70,90),roll(x,75,85,-50)]
  return [grip(80),wait,...approach,roll(x,sharpa?78:74,105,-90),wait,...approach.reverse(),
    wrist(12),wrist(0),wait,grip(0),place(-45,-30,0),wait,wait]
}
function panelTrial(task){
  const act=(hand,x,y,z)=>({...place(x,y,z),hand})
  if(task==='type_text'){
    const letter=(ch,hand)=>{const k=typeof ch==='number'?board[ch]:board.find(x=>x.label===ch.toUpperCase())
    const side=k.y<0?'right':'left';return [hand||side,k.x,Math.round(k.y+(side==='right'?110:-110))]}
    const hover=(...p)=>act(...p,0), down=(...p)=>act(...p,-29)
    const shift=letter(52), S=letter('s')
    const seq=[hover(...shift),down(...shift),hover(...S),down(...S),hover(...S),hover(...shift),act('right',0,0,0),act('left',0,0,0)]
    for(const ch of 'harpa'){
     const x=letter(ch)
     seq.push(hover(...x),down(...x),hover(...x),act(x[0],0,0,0))
    }
    return seq
  }
  const scratch=(x,z)=>act("left",x,0,z),pad=(i,z)=>act("right",i>2?-56:0,i%2?0:-58,z)
  const seq=[scratch(0,-25)]
  for(const [k,i] of pattern.entries()){
   if(k)seq.push(pad(i,0))
   seq.push(scratch(58,-25),scratch(0,-25),pad(i,-27),pad(i,0))
  }
  return seq
}
const done=[]
let prompts=0
for(const robot of ['sharpa','revo'])for(const task of fixtureIds){
  // Match the browser worker lifetime. A single heap for the entire suite
  // accumulates MuJoCo mesh allocations until the wasm32 ceiling is hit.
  const mj=await init({wasmBinary})
  const cfg=fixture(read(robot+'-cups'),task)
  const desktop=task==='install_dimm_power_on'
  const panel=isPanel(task)
  const dice=task==='double_dice_reorient'
  const dial=task==='rotate_knob',pot=task==='lift_pot_lid',stapler=task==='open_stapler',hinge=!!cfg.pivot
  const turn=stapler?{...wrist(0),deg:[-27,0,0]}:wrist(0,30)
  const r=new Rig(mj,cfg,layout)
  const yaw=robot==='sharpa'?35:37
  const reps=robot==='sharpa'?['MT']:['MT','MX']
  const move=(action,run)=>{
    r.plan(action)
    while(r.busy) {
      r.advance(20)
      if(run) {
        run.high=Math.max(run.high,r.score.height)
        run.peak=Math.max(run.peak,r.score.peak)
      }
    }
    return r.frame()
  }
  try{
    for(const variant of reps)for(const mode of ['touch','vision']){
      const state=r.reset(task,mode,variant)
      assert.deepEqual(r.contact.objectLoad,[0,0,0,0,0])
      assert.ok(!r.contact.touching)
      assert.equal(r.finish().score,0)
      assert.throws(()=>r.plan(wait),/closed/)
      for(const zh of [false,true])for(const ui of ['jog','keys','drag','gizmo','point','path','pose','sliders']){
        const prompt=promptText({task,robot,zh,mode,variant,wrist:ui},
          {joints:cfg.joints,ranges:r.ranges,bounds:r.bounds})
        assert.ok(prompt.includes('RevoBench')&&prompt.includes(desktop?'3.4 mm':panel?'2 mm':dice?'28 mm':cfg.free?Math.round(cfg.free.lift??cfg.free.depth*1000)+' mm':hinge?(stapler?'23°':'30°'):dial?'35°':pot?'45 mm':'60 mm')&&!prompt.includes('undefined'))
        prompts++
      }
      const run={task,robot,variant,mode,peak:0,high:0}
      r.reset(task,mode,variant)
      const steps=desktop?install():panel?panelTrial(task):dice?[grip(80),wrist(64),{...wrist(64),deg:[-90,0,0]},wait]:pot?[grip(80),wait,wrist(53),wait,wrist(0),wait,grip(0),wait,wait]:cfg.free?.pivot?tilt(task,robot):cfg.free?insert(task,robot):hinge?[grip(80),wait,turn,wait,wrist(0),wait]:dial?[grip(80),wait,wrist(0,yaw),wait,grip(0),wrist(90,yaw),wait]:
        [grip(80),wrist(80),wait,wrist(0),wait,grip(0),wait]
      for(const step of steps){
        const s=move(step,run)
        assert.equal(!!s.touch,mode==='touch')
        assert.equal('turnContact' in s.score || 'peak' in s.score,false)
        if(s.touch) assert.deepEqual(s.touch.digitLoad,r.contact.objectLoad)
        if(cfg.pair&&s.touch)assert.deepEqual(s.touch.leftLoad,r.contact.leftLoad)
        assert.ok(r.d.qpos.every(Number.isFinite))
        if(desktop){
          assert.ok(!('keyForce' in s.score||'pinch' in s.score))
          if(steps.indexOf(step)<9)assert.ok(s.score.travel<1 && !r.score.powered)
          run.switch=Math.max(run.switch||0,s.score.travel)
        }
        if(panel){
          for(const key of ['keysHeld','pads','signs','travelBySign','padForce','vinylForce'])
            assert.equal(key in s.score,false)
          assert.equal(s.touch?.strokes!==undefined,task==='dj_turntable'&&mode==='touch')
        }
        if(pot){
          assert.equal(!!s.touch?.lidLoad,mode==='touch')
          if(step.type==='grip'&&step.percent)assert.ok(Math.min(...r.contact.lidLoad.slice(0,3))>=1.95)
        }
        if(s.score.achieved)break
      }
      if(desktop){
        assert.ok(r.score.seated&&r.score.lifted&&r.score.locked&&r.score.powered)
        assert.ok(run.switch>=3.4&&r.score.speed>32.3&&r.score.travel<1&&r.score.held>=500)
        run.speed=r.score.speed
      }else if(panel){
        if(task==='type_text'){
          assert.equal(r.score.text,targetText)
          assert.ok(r.score.keysHeld.every(x=>!x))
          run.text=r.score.text
        }else{
          assert.equal(r.score.beats,8)
          run.beats=r.score.beats
        }
      }else if(cfg.free?.pivot){
        if(dice){
          assert.ok(r.score.held>=250&&r.score.height>45)
          assert.ok(r.score.tilt.every(v=>Math.cos(v*Math.PI/180)>=.985))
          assert.ok(r.contact.diceLoad.every(a=>a.filter(v=>v>.05).length>=2))
          const result=r.frame()
          assert.equal(!!result.touch?.diceLoad,mode==='touch')
          assert.ok(!('pads' in result.score))
          run.tilt=r.score.tilt
        }else if(cfg.pair){
          assert.equal(r.score.phase,'release')
          assert.ok(run.high>=75&&r.score.lifted&&r.score.drift<12&&r.score.held>=400)
          assert.ok(!r.contact.touching&&r.contact.onDesk&&Math.hypot(...r.score.offset)<=19)
        }else if(cfg.free.kind==='multi'){
          run.placed=r.score.overall.filter(Boolean).length
          assert.equal(run.placed,cfg.free.items.length)
          assert.ok(r.score.held>=(task==='stack_blocks'?700:350)&&run.high>cfg.free.lift&&r.score.slot===run.placed-1)
        }else if(task==='pour_can'||task==='kettle_pour'){
          run.settled=r.score.steady
          assert.equal(r.score.rest.length,cfg.free.count)
          assert.ok(r.score.initialChecked&&run.high>75&&run.settled>=cfg.free.count*.8)
          assert.ok(Math.hypot(...r.score.offset)<=40&&r.score.angle<=15&&r.score.held>=1000)
          assert.ok(!r.contact.touching&&r.contact.onDesk)
        }else if(task==='hammer'){
          run.travel=r.score.travel
          run.speed=r.score.impact
          assert.ok(run.high>150&&run.travel>=68&&run.speed>=.065&&r.score.strike>=.8)
          assert.ok(r.score.depth< -45&&r.score.held>=250&&!r.contact.onDesk)
        }else if(task==='cup_hang'){
          run.depth=r.score.depth
          run.support=r.score.support
          assert.ok(run.high>70&&run.depth>34&&run.support>.1&&r.score.held>=5000&&r.score.drift<=20)
          assert.ok(!r.contact.touching&&!r.contact.onDesk&&r.score.clearance>45)
        }else if(task==='pan_to_stove'){
          run.offset=r.score.offset
          assert.ok(run.high>50 && Math.hypot(...run.offset)<15 && r.score.angle<6)
          assert.ok(!r.contact.touching&&!r.contact.onDesk&&r.contact.nested)
        }else if(task==='insert_pipette'){
          run.depth=r.score.depth
          run.angle=r.score.angle
          assert.ok(Math.abs(run.depth-50)<=5 && run.angle<6 && Math.hypot(...r.score.offset)<8)
          assert.ok(r.contact.objectLoad.slice(0,3).every(f=>f>=.05)&&!r.contact.nested)
        }else{
          run.aim=r.score.aim
          const [x,y,gap,angle]=run.aim
          assert.ok(Math.hypot(x,y)<=9 && Math.abs(gap-50)<=7 && angle<=6)
          assert.ok(r.contact.onDesk&&!r.contact.touching&&r.score.clearance>50)
        }
        assert.ok(r.score.bump<=.1&&r.score.held>=r.score.required)
      }else if(cfg.free){
        run.depth=r.score.depth
        run.max_load=r.score.load
        assert.ok(r.score.depth>=cfg.free.depth*1000 && !r.contact.touching && r.contact.nested)
        assert.ok(r.score.load<=20&&r.score.bump<=.1&&r.score.held>=300)
      }else if(hinge){
        run.opened=r.score.heldAngle
        run.closed=r.score.angle
        assert.ok(stapler?run.opened>=23:Math.abs(run.opened-30)<=3)
        assert.ok(Math.abs(run.closed)<=2.5)
      }else if(dial){
        run.held=r.score.heldAngle
        run.released=r.score.releaseAngle
        run.returned=r.score.angle
        run.load=r.score.turnContact.map(n=>n/r.score.turnSamples)
        assert.ok(Math.abs(run.held-35)<=2 && run.released>=29)
        assert.ok(run.load.every(v=>v>=.8))
        assert.ok(Math.abs(run.returned)<1 && r.score.clearance>=50)
      }else{
        assert.ok(run.high>=(pot?45:60) && r.contact.nested && r.score.height<2)
        if(pot)assert.ok(r.score.held>=1000&&!r.contact.touching)
      }
      assert.ok(run.peak>0&&run.peak<10)
      assert.equal(r.finish().score,100)
      console.log(JSON.stringify(run))
      done.push(run)
    }
    const reset=()=>r.reset(task,'vision')
    reset()
    if(desktop){
      const seq=install()
      for(const cmds of [
        seq.slice(0,6), // the DIMM alone does not power on the computer
        seq.slice(0,10).concat([wait,wait,wait]), // hold rather than release the button
        seq.slice(6), // press the switch without seating the memory
      ]){
        reset()
        for(const cmd of cmds) move(cmd)
        assert.equal(r.finish().score,0)
      }
    }else if(panel){
      const seq=panelTrial(task)
      const reject=(moves,reason)=>{
        reset()
        for(const action of moves){
          if(r.score.outcome!=='running')break
          move(action)
        }
        assert.deepEqual(r.finish(),{score:0,outcome:reason})
      }
      if(task==='type_text'){
        reject(seq.slice(0,2),'incomplete') // Shift alone
        reject(seq.slice(2,4),'wrongKey') // lowercase s
        reject([seq[0],seq[2],seq[8]],'incomplete') // no presses
      }else{
        reject(seq.slice(0,3),'incomplete') // scratching alone
        reject([seq[0],seq[1],seq[3]],'incomplete')
        assert.equal(r.score.beats,0)
        reject([seq[3]],'incomplete') // pressing alone cannot count
        assert.equal(r.score.beats,0)
        reject([...seq.slice(0,3),seq[5],seq[8]],'wrongPad')
      }
    }else if(dice){
      for(const commands of [
        [grip(80),wrist(64)], // both lifted but the top faces are wrong
        [grip(80),wrist(64),{...wrist(64),deg:[-40,0,0]}],
        [grip(80),wrist(64),{...wrist(64),deg:[-90,0,0],hand:'right'}],
        [wrist(64),{...wrist(64),deg:[-90,0,0]}]
      ]){
        reset()
        for(const cmd of commands){
          if(r.score.outcome!=='running')break
          move(cmd)
        }
        assert.equal(r.finish().score,0)
      }
    }else if(cfg.pair){
      for(const cmd of [wrist(98),place(140,0,98),wait]){
        if(r.score.outcome!=='running')break
        move(cmd)
      }
      assert.equal(r.score.lifted,false)
      assert.equal(r.finish().score,0)
      reset()
      for(const cmd of [grip(carryGrip(task,robot)),wait,wrist(98),wait])move(cmd)
      assert.equal(r.score.phase,'carry')
      for(const load of [r.contact.leftLoad,r.contact.objectLoad]){
        assert.ok(load[0]>=.05&&load.slice(1).some(v=>v>=.05))
      }
      assert.equal(r.finish().score,0)
    }else if(cfg.free?.kind==='multi'){
      const steps=tilt(task,robot)
      for(const cmd of steps){
        if(r.score.slot===1)break
        move(cmd)
      }
      assert.equal(r.score.slot,1)
      assert.equal(r.finish().score,0)
      reset()
      for(const cmd of steps.slice(0,4))move(cmd)
      assert.equal(r.finish().score,0)
    }else if(task==='pour_can'||task==='kettle_pour'){
      for(const cmd of [grip(80),place(42,12,85),wait])move(cmd)
      assert.equal(r.score.phase,'pour')
      assert.equal(r.score.collected,0)
      assert.equal(r.finish().score,0)
      reset()
      for(const cmd of [grip(80),place(42,12,85),grip(0),wait]){
        if(r.score.outcome==='running')move(cmd)
      }
      assert.equal(r.finish().score,0)
    }else if(task==='hammer'||task==='cup_hang'){
      const steps=tilt(task,robot),hammer=task==='hammer'
      for(const cmd of steps.slice(0,hammer?5:11))move(cmd)
      assert.equal(r.score.phase,hammer?'strike':'release')
      assert.equal(r.finish().score,0)
      reset()
      for(const cmd of steps.slice(0,hammer?6:16))move(cmd)
      assert.equal(r.finish().score,0) // no follow-through lift or insufficient dwell
      reset()
      for(const cmd of [...steps.slice(0,4),grip(0),wait]){
        if(r.score.outcome==='running')move(cmd)
      }
      assert.equal(r.finish().score,0) // prematurely released
    }else if(task==='pan_to_stove'){
      const steps=tilt(task,robot)
      for(const cmd of steps.slice(0,8))move(cmd)
      assert.equal(r.score.phase,'release')
      assert.equal(r.finish().score,0) // hand still holding
      reset()
      for(const cmd of [...steps.slice(0,3),wrist(0),grip(0),wait])move(cmd)
      assert.equal(r.finish().score,0) // left on original table
      reset()
      for(const cmd of [...steps.slice(0,5),grip(0),wait]){
        if(r.score.outcome==='running')move(cmd)
      }
      assert.equal(r.finish().score,0) // dropped from above
    }else if(cfg.free?.pivot){
      const steps=tilt(task,robot),pipette=task==='insert_pipette'
      const start=steps.slice(0,pipette?6:7)
      const check=commands=>{
        reset()
        for(const command of commands){
          if(r.score.outcome!=='running')break
          move(command)
        }
        assert.equal(r.finish().score,0)
      }
      check(start)
      assert.equal(r.score.phase,pipette?'insert':'restore')
      check([...start,grip(0),wait]) // loses the grip before finishing
      check([...start.slice(0,pipette?6:5),{...steps[pipette?6:5],mm:[...steps[pipette?6:5].mm.slice(0,2),pipette?42:128]},wait]) // wrong height
      check([wrist(85),wait]) // moves an empty hand
      if(!pipette){
        check([...start,{...steps[5],mm:[...steps[5].mm.slice(0,2),40]}])
        assert.ok(r.score.load>.1)
        assert.equal(r.score.outcome,r.score.load>20?'overload':'tool_hit')
        check(steps.slice(0,13))
        assert.equal(r.score.phase,'release')
      }
    }else if(cfg.free){
      const steps=insert(task,robot)
      const j=steps.findIndex(a=>a.percent===0)
      for (const command of steps.slice(0,j))move(command)
      assert.equal(r.score.phase,'release')
      assert.equal(r.finish().score,0) // still in hand
      reset()
      for(const command of steps.slice(0,j-3))move(command)
      assert.equal(r.finish().score,0) // shallow or not inserted
      reset()
      for(const command of [steps[0],wait,steps[2],grip(0),wait])move(command)
      assert.equal(r.finish().score,0) // dropped on desk
      reset()
      for(const command of [steps[2],wait,wrist(0),wait])move(command)
      assert.equal(r.finish().score,0) // no grip
    }else if(hinge){
      for(const command of [turn,wait,wrist(0),wait])move(command)
      assert.equal(r.finish().score,0) // wrist movement alone
      reset()
      for(const command of [grip(80),wait,turn,wait])move(command)
      assert.equal(r.score.phase,stapler?'close':'return')
      assert.equal(r.finish().score,0) // second phase required
      reset()
      for(const command of [grip(80),wait,wait])move(command)
      assert.equal(r.finish().score,0) // stationary grip
    }else if(dial){
      move(wrist(0,yaw))
      assert.equal(r.finish().score,0) // reporting the nominal angle with open fingers
      reset()
      for(const command of [grip(80),wait,wrist(0,yaw),wait])move(command)
      assert.equal(r.score.phase,'release')
      assert.equal(r.score.achieved,false)
      move(wrist(0,0))
      move(grip(0))
      move(wrist(90))
      assert.equal(r.finish().score,0) // turning the mechanism back by hand
      reset()
      move(grip(80))
      move(wrist(0,-10))
      move(grip(0))
      assert.equal(r.finish().score,0)
    }else if(pot){
      for(const commands of [
        [wrist(53),wait,wrist(0)], // no grip
        [grip(80),wait,wrist(32),wait,wrist(0),grip(0),wait,wait], // short lift
        [grip(80),wait,wrist(53),wait,wrist(0),wait,wait], // held after seating
        [grip(80),wait,wrist(53),wait,grip(0),wait,wait,wait], // dropped
        [grip(80),wait,wrist(53),wait,wrist(0),wait,grip(0)] // too early
      ]){
        reset()
        for(const cmd of commands)move(cmd)
        assert.equal(r.finish().score,0)
      }
    }else {
      move(wrist(80))
      move(wrist(0))
      assert.equal(r.finish().score,0)
      reset()
      for(const command of [grip(80),wrist(80),wait,grip(0),wait])move(command)
      assert.equal(r.finish().score,0) // dropped before seating
    }
  }finally{r.dispose()}
}
console.log('Reconstructed fixtures:',done.length,'passes, rejection checks passed,',prompts,'localized prompts')
