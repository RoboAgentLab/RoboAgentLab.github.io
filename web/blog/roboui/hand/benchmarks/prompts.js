import { wristText } from '../wrist-modes.js?v=8'
import { nativeGuide } from './joint-wrist.js'
import { goalText,suites } from './catalog.js'

export function description(cfg,t) {
  const suite=suites[cfg.suite]
  const original=suite.note?t(...suite.note):t(
    '使用原版 MuJoCo 模型、seed '+cfg.seed+' 的固定初态和原任务成功条件。首次达标即停止。渲染与 GUI 动作封装由 RoboUI 提供，单次运行不代表基准成绩。',
    'Original MuJoCo model, fixed reset with seed '+cfg.seed+' and original success conditions. Stops on first success. RoboUI supplies rendering and GUI controls. One run is not a benchmark score.')
  return [cfg.native,goalText(cfg,t),original].join('\n\n')
}
export function guide(cfg,settings,details,t) {
  const {mode,view,wrist,side}=settings
  const piano=cfg.family==='piano', xy=!!details.bounds
  const role=cfg.hands.length>1?t(['左手','右手','双手联动'][side],['left','right','linked hands'][side]):''
  const elements=[
    t('你是 Skydive。只操作当前 RoboUI 网页上可见的控件。不要使用代码、开发工具、页面内部状态或改动验收规则。',
      'You are Skydive. Use only the visible controls in this RoboUI tab. Do not use code, developer tools, hidden state or change the acceptance criteria.'),
    suites[cfg.suite].name+' · '+cfg.native+' · '+suites[cfg.suite].hand+' '+role,
    goalText(cfg,t),
    t('画面可以拖动和滚轮缩放。手型曲线上从左至右为食指、中指、无名指、'+(details.groups?.length===4?'':'小指、')+'拇指，每列独立映射到该轴的上、下限。拖动横跨目标关节，松开执行，Esc 取消。实心点是目标，空心点是实测。也可在整组框输入 '+details.joints.length+' 个角度，按回车执行。',
      'Orbit and zoom the camera. Curve groups run left to right: index, middle, ring, '+(details.groups?.length===4?'':'little, ')+'thumb. Each column goes from its lower to upper limit. Drag across joints and release to apply, Esc cancels. Solid dots are targets, outlines show actual values. Or enter '+details.joints.length+' angles and press Enter.'),
    details.joints.map((a,i)=>a.replace(/^.*:A_|^A_|^R_right_|_joint$/g,'')+' ['+details.ranges[i].join(', ')+']°').join(' · '),
    xy?wristText(settings,details.bounds):nativeGuide(cfg,wrist,t)
  ]
  if(piano)elements.push(t('两排音符分别是左右声部，彩色键标出下一音，橙色表示已压下。观察按键行程并释放后再重复。可通过手腕或食指曲线按键。食指预设只调屈曲，不移动手腕。双手联动时曲线取右手目标，各指读数分 L 左手和 R 右手，每个命令给两手相同的相对目标。切换左右手可以分别观察和控制。两边可独立完成，错键不清空进度。',
    'The two rows show left and right parts. Colored keys indicate the next notes, orange keys are depressed. Check travel and release before repeating. Press with the wrist or index curve. The index preset only bends one joint. Linked mode shows right-hand targets and separate L/R loads. It sends the same relative targets to both sides. Select either side for independent readings and control. Wrong notes do not erase progress.'))
  else elements.push(t('原生上限 '+cfg.budget+' 步。当前每次操作执行 '+settings.steps+' 步，可修改步数或保持当前目标。等待期间暂停仿真。'+(cfg.suite==='shadow'?'非拇指的 J1 与 J0 由同一根肌腱驱动。':''),
    'Native budget '+cfg.budget+' steps. Commands currently run '+settings.steps+' step(s). Adjust this or hold the current targets. Simulation pauses between commands.'+(cfg.suite==='shadow'?' Non-thumb J1 and J0 share one tendon.':'')))
  if(cfg.family==='dexjoco')elements.push(t(
    '控制的是 Franka 法兰相对初始姿态的位置和转角。先小幅调整并观察实测位置，使用保持目标让手臂跟上。每步 20 ms。'+(cfg.hands.length>1?'左右手可独立切换。联动时以右手目标显示曲线，命令会同时设置双手目标，L/R 为左右手各自接触力。':''),
    'Move the Franka flange relative to its reset pose. Check measured travel, use small corrections and hold to let the arm catch up. Each step is 20 ms.'+(cfg.hands.length>1?' Select left or right to move independently. Linked mode displays right-hand targets, sends targets to both hands and shows L/R loads separately.':'')))
  if(cfg.native==='bimanual_photograph')elements.push(t(
    '绿色圆柱是镜头目标区，虚线指示镜头朝向。点「镜头」查看取景窗。移动相机后同时核对目标区、偏角和快门。',
    'The green cylinder marks the lens target. The dashed line shows its direction. Toggle Lens to see the viewfinder. Check position, angle and shutter together.'))
  if(mode==='vision')elements.push(t('仅视觉。根据画面和任务读数调整。','Vision only. Adjust using the scene and task indicators.'))
  else elements.push(t((view==='both'?'曲线和触觉同时可见。':'点「曲线 + 触觉」可同时查看。')+
    (xy?'查看各指模拟法向力和局部三轴力。':'查看各指传感器读数之和与接触分布。')+
    'Δ 是上次命令前后之差。先读数，再小幅调整对应曲线，松手后看实际变化。不要假设预览值产生了接触。',
    (view==='both'?'Curve and touch share the screen. ':'Select Curve + touch. ')+
    (xy?'Read normal loads and local three-axis forces. ':'Inspect sums per digit and the contact pattern. ')+
    'Delta is relative to the previous command. Read the values, make small curve corrections, release, and recheck. A preview does not cause contact.'))
  elements.push(t('每次动作后等到就绪。完成或无法继续时点「结束并验收」，以页面的判定和原生步数为准，不要自行宣布成功。',
    'Wait for Ready after each action. Click Finish when done or unable to proceed. Report only the simulator verdict and step count.'))
  return elements.join('\n\n')
}
