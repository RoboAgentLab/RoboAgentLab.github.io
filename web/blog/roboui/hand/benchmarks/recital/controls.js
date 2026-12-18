import {pitch, stepTime} from './kernel.js'

export const songs={
  twinkle:['Twinkle, Twinkle','小星星'],
  'c-major':['C major · scale','C 大调音阶'],
  'c-major-duet':['C major · two hands','C 大调双手音阶'],
  'd-major':['D major · scale','D 大调音阶'],
  'd-major-duet':['D major · two hands','D 大调双手音阶'],
  chords:['C major · chords','C 大调和弦'],
  'twinkle-rousseau':['Twinkle · Rousseau','小星星 · Rousseau'],
  nocturne:['Nocturne · Rousseau','夜曲 · Rousseau'],
  'twinkle-left':['Twinkle · left only','小星星 · 仅左手'],
  'twinkle-right':['Twinkle · right only','小星星 · 仅右手']
}

export function choose(url,scores){
  const t=url.get('task')
  return {
    task:Object.hasOwn(songs,t)&&Object.hasOwn(scores,t)?t:'twinkle',
    zh:url.get('lang')==='zh',
    mode:url.get('mode')==='vision'?'vision':'touch',
    wrist:url.get('wrist')==='sliders'?'sliders':'piano'
  }
}

// The common controller accepts just the native actuator targets. Press poses
// are independent of the score, contact state, key locations and piece.
const controls=[1,8,11,14,18]
const presets={
  r:[[.36,0],[.12,1],[.12,1.05],[.16,1.10],[.26,.8]],
  l:[[.36,0],[.20,.8],[.12,1.05],[.16,1.10],[.12,1]]
}
export function command(cfg,current,hand,op,index=0,amount=0,ticks=1){
  if(!Number.isInteger(ticks)||ticks<1||ticks>16)throw Error('Tick count')
  const row=[...current]
  const hold=Array(ticks).fill(row)
  if(op==='send')return hold
  if(op==='pedal'){
    row[row.length-1]=row.at(-1)>=.5?0:1
    return [row]
  }
  if(!cfg.hands.includes(hand))throw Error('No hand')
  const s=hand.start
  if(op==='change'){
    if(![0,1,20,21].includes(index)||!Number.isFinite(amount))throw Error('Joint delta')
    const j=s+index,[low,high]=cfg.control[j]
    row[j]=Math.min(high,Math.max(low,row[j]+amount))
    return hold
  }
  if(op==='ready'){
    row.fill(0,s,s+20)
    return hold
  }
  if(!Number.isInteger(index)||index<0||index>4||!['lift','press','tap'].includes(op))throw Error('Unknown gesture')
  const [pitchAngle,bend]=presets[hand.side][index],j=s+controls[index]
  if(op==='lift'){
    if(index)row[j]=row[j+1]=0
    else row.fill(0,s+2,s+7)
    row[s+1]=0
    return hold
  }
  row[s+1]=pitchAngle
  if(!index)row.splice(s+2,5,.7,1.05,0,.45,.15)
  else{row[j]=bend;row[j+1]=.12}
  if(op==='tap')return [...hold,...command(cfg,row,hand,'lift',index,0,2)]
  return hold
}

export function estimate(cfg,state,tip){
  // Label the nearest key center on the lateral axis. The estimate does
  // not drive control or scoring. The real note comes from key travel.
  const y=state.xpos[tip*3+1]+state.xmat[tip*9+5]*.022
  let best=0
  for(let k=1;k<88;k++)if(Math.abs(cfg.keyY[k]-y)<Math.abs(cfg.keyY[best]-y))best=k
  return Math.abs(cfg.keyY[best]-y)>.018?'—':pitch(best)
}

export function prompt(options,track){
  const {zh,wrist,mode}=options
  const span=track.notes.length
  const label=track.config==='dual'?(zh?'双手':'both hands'):track.config==='right'?(zh?'只用右手':'right hand only'):(zh?'只用左手':'left hand only')
  const press=wrist==='piano'
  const touch=mode==='touch'
  const name=track.native
  return zh?[
    '只操作本页模拟的 Shadow Hand，'+label+'，完成 '+name+'。全曲 '+span+' 拍格，每格 '+(1000*stepTime)+' 毫秒。每次指令后画面会停下，观察后再继续。',
    '按谱带从左到右弹奏。蓝色标出下一格目标，橙色是已压下的琴键，绿色表示两者重合。无音符时松键，踏板按谱带指示切换。只有仿真接触才能触发琴键。',
    press?'按左右键平移手腕，每个白键间距为 23.5 mm。指旁音名仅估计横向位置。Press 保持，Lift 抬指并归正腕俯仰，Tap 在动作后再用两格抬指。可分手操作。':'拖动滑条先预设各手关节，确认数值后按「应用」同时执行。前臂按毫米，手指和手腕按弧度设置。',
    '可选每次推进的格数，单独切换延音踏板推进一格。'+(touch?'指尖读数为与琴键的接触法向力。':'根据视角和琴键颜色判断接触。'),
    '只用可见界面，禁止代码、外部工具、重置、换曲和切换设置。弹完全曲后报告音符 F1 和踏板 F1。提前结束为未完成。'
  ].join('\n'):[
    'Use only this simulated Shadow Hand interface ('+label+') to play '+name+'. There are '+span+' ticks of '+(1000*stepTime)+' ms each. Time pauses for observation between commands.',
    'Read the score from left to right. Blue keys are the next target, amber keys are down and green keys overlap. Release keys for rests. Match the pedal markings. Only physical key travel plays a note.',
    press?'Shift each hand left or right. White keys are 23.5 mm apart. Finger note labels estimate lateral alignment only. Press keeps a finger flexed. Lift extends it and levels wrist pitch. Tap adds two release ticks after the chosen duration.':'Stage targets for all hands with sliders, then Apply together. Forearm travel is in mm, wrist and finger joints in radians.',
    'Choose the duration in ticks. Toggling sustain separately advances one tick. '+(touch?'Finger values show normal contact force against keys.':'Use the views and key colors to judge contact.'),
    'Use only visible controls. No code, outside tools, resets or changes of piece or interface. At the end report both note F1 and sustain F1. Stopping early is incomplete.'
  ].join('\n')
}
