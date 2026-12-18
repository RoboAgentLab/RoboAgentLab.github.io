// The browser sends normalized muscle actions only. Both editors produce the
// same 39-element vector and leave the environment clock paused between sends.
export const muscles=['ECRL','ECRB','ECU','FCR','FCU','PL','PT','PQ',
  'FDS5','FDS4','FDS3','FDS2','FDP5','FDP4','FDP3','FDP2','EDC5','EDC4','EDC3','EDC2','EDM','EIP',
  'EPL','EPB','FPL','APL','OP','RI2','LU_RB2','UI_UB2','RI3','LU_RB3','UI_UB3',
  'RI4','LU_RB4','UI_UB4','RI5','LU_RB5','UI_UB5']
export const fingers=['Thumb','Index','Middle','Ring','Little','Other']
export const digits=['拇指','食指','中指','无名指','小指','其他']
export const sections=[
  ['Wrist','手腕',[0,1,2,3,4,5,6,7]],['Thumb','拇指',[22,23,24,25,26]],
  ['Index','食指',[11,15,19,21,27,28,29]],['Middle','中指',[10,14,18,30,31,32]],
  ['Ring','无名指',[9,13,17,33,34,35]],['Little','小指',[8,12,16,20,36,37,38]]
]
// Each row owns disjoint muscles. Names describe the excitation bias, not
// a guarantee of joint motion under contact or co-contraction.
export const groups=[
  ['Wrist bend','手腕屈伸',[0,1,2],[3,4,5],'Extend','Flex','伸','屈'],
  ['Pronators','旋前肌',[],[6,7],'Less','More','减弱','增强'],
  ['Thumb bend','拇指屈伸',[22,23],[24],'Extend','Flex','伸','屈'],
  ['Opposition','拇指对掌',[25],[26],'Spread','Oppose','外展','对掌'],
  ...sections.slice(2).flatMap(([en,zh],j)=>[
    [en+' curl',zh+'屈伸',[19-j,...(j===0?[21]:j===3?[20]:[])],[11-j,15-j],
      'Extend','Flex','伸','屈'],
    [en+' base',zh+'指根',[29+j*3],[27+j*3],'Ulnar','Radial','尺侧','桡侧'],
    [en+' lumbrical',zh+'蚓状肌',[],[28+j*3],'Less','More','减弱','增强']
  ])
]
export function edit(vector,idx,v){
  if(!Number.isFinite(v)||Math.abs(v)>1||!Object.hasOwn(groups,idx))throw Error('Invalid muscle group')
  const out=vector.slice()
  const [,,minus,plus]=groups[idx]
  for(const j of minus)out[j]=-v
  for(const j of plus)out[j]=v
  return out
}
export function level(vector,idx){
  const [,,minus,plus]=groups[idx]
  const n=vector[plus[0]]
  return {n,mixed:plus.some(j=>vector[j]!==n)||minus.some(j=>vector[j]!==-n)}
}
export const modes={synergy:['Muscle groups','肌群'],muscles:['39 muscles','逐肌控制']}
export function choose(params,index){
  const task=Object.hasOwn(index,params.get('task'))?params.get('task'):'reach-fixed'
  const wrist=Object.hasOwn(modes,params.get('wrist'))?params.get('wrist'):'synergy'
  const mode=index[task].contact&&params.get('mode')==='touch'?'touch':'vision'
  return {task,wrist,mode,zh:params.get('lang')==='zh'}
}
export function title(item,zh){
  const {family,variant}=item
  const label={Pose:['Pose','手型'],Reach:['Fingertip reach','指尖到达'],KeyTurn:['Turn the key','转钥匙'],
    ObjHold:['Hold the ball','持球'],PenTwirl:['Twirl the pen','转笔'],Reorient:['Reorient','掌内转动']}[family][+zh]
  const suffix=/^\dFixed$/.test(variant)?variant[0]:zh?({Fixed:'固定',Random:'随机'}[variant]||variant):variant
  return label+' · '+suffix
}
export function goal(cfg,zh){
  const t=cfg.ref.near===2*Math.PI?'2π':cfg.ref.near
  return {
    Pose:['Match the cyan pose. Joint error < '+t+' rad.','对齐青色手型，关节总误差 < '+t+' rad。'],
    Reach:['Move all five tips to their targets. Combined error < '+t*1000+' mm.','五指对准各自目标，合计误差 < '+t*1000+' mm。'],
    KeyTurn:['Turn past '+t+' rad. Keep thumb and index within 130 mm of the key.','转动钥匙超过 '+t+' rad。拇指和食指距钥匙各不超过 130 mm。'],
    ObjHold:['Keep the ball center within 10 mm of the target.','将球心保持在目标 10 mm 以内。'],
    PenTwirl:['Match the target pen direction. Cosine > 0.95 and offset ≤ 75 mm.','对齐目标笔方向。余弦 > 0.95，位置偏差 ≤ 75 mm。'],
    Reorient:['Align the object axis with the target. Cosine > 0.95 and offset ≤ 75 mm.','对齐物体与目标轴。余弦 > 0.95，位置偏差 ≤ 75 mm。']
  }[cfg.family][+zh]
}

export function prompt(cfg,settings){
  const {zh,mode,wrist}=settings
  const L=(en,cn)=>zh?cn:en
  const lines=[cfg.native+' · MyoSuite 3.1.0 · MyoHand · '+modes[wrist][+zh],
    goal(cfg,zh),L('Use only the visible simulated hand controls. Keep the assigned interface and task. No scripts, APIs, reset or external tools.',
    '只操作当前页面的仿真手控件。保持指定界面和任务，不用脚本、API、重置或外部工具。'),
    L('Drag to orbit, scroll to zoom. The tendons can be hidden. Read the task measurements after each command.',
      '拖动旋转，滚轮缩放。肌腱可隐藏。每次操作后读取任务指标。'),
    wrist==='synergy'?L('Use the muscle groups. Negative and positive values bias the muscles named at the ends. A dash means the individual targets differ. Start with small changes.',
      '用肌群控制。正负方向对应滑杆两端的肌肉偏置。横线表示该组内各肌肉目标不一致。先小幅调节。'):
      L('Set individual muscle inputs from −1 to +1. Positive values increase excitation. Watch the selected muscle path and joint readout.',
        '按肌肉名称调节 −1 至 +1 的输入。正值会增加兴奋。观察选中肌肉的路径与关节读数。'),
    L('Sliders stage your inputs. Choose 1, 2, 5 or 10 frames, then press Apply to advance. Each frame lasts ',
      '滑杆只修改待执行输入。选 1、2、5 或 10 帧，点「执行」推进。每帧 ')+
      Math.round(cfg.timestep*cfg.substeps*1000)+' ms. '+L('The native budget is ','原生上限为 ')+cfg.frames+L(' frames.',' 帧。')]
  if(cfg.family!=='KeyTurn')lines.push(L('The ivory hand is live. Cyan marks the target.','米白色为当前手型，青色为目标。'))
  else lines.push(L('Read the absolute angle. Each tip error is the deviation from 30 mm, and cannot exceed 100 mm.','读钥匙的绝对角度。指尖偏差以 30 mm 为基准，不能超过 100 mm。'))
  if(mode==='touch')lines.push(L('The force row reports normal contact loads between the hand and object in N.',
    '接触栏显示手与物体之间的法向接触力，单位为 N。'))
  lines.push(L('The green frames met the native criterion. Try to keep it satisfied. Finish ends this attempt and shows the number of solved frames. Do not count an early stop as completing the full episode.',
    '绿色帧满足原生条件。尽量持续满足条件。点「结束」查看达标帧数。提前结束不能算完成整个回合。'))
  return lines.join('\n')
}
