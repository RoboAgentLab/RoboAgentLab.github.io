import { wristText } from './wrist-modes.js?v=9'
import {stationNames} from './revo-stations.js?v=34'
const goals={
  tray_carry:[
    '双手将托盘平稳提起 75 mm 以上，放到标记区后松开，两份食物都要留在原位。',
    'Lift the tray at least 75 mm with both hands. Keep both portions in place. Set it down on the marked area and release.'
  ],
  lift_carton:[
    '双手从两侧提起纸箱至少 75 mm，水平移到标记区，放稳后松手。',
    'Lift the carton at least 75 mm by gripping both ends. Carry it level to the marked area, set it down and release.'
  ],
  carry_dutch_oven:[
    '双手握住双耳锅提起至少 75 mm，水平移到标记区，放稳后松手。',
    'Use both handles to lift the Dutch oven at least 75 mm. Move it level to the marked area, set it down and release.'
  ],
  stack_blocks:[
    '把黄色方块放到橙色方块上，再叠上蓝色圆柱。两次松手后都需要保持稳定 0.7 秒。',
    'Stack the yellow cube on the orange cube, then add the blue cylinder on top. Release and let the tower stand for 0.7 s at each level.'
  ],
  kitchen:[
    '将土豆和两块肉从锅里依次移进碗里。每块都提起超过 110 mm，松手后确保三块都在碗内。',
    'Move the potato and both meat pieces from the pan to the bowl, nearest first. Lift each over 110 mm and release in the bowl.'
  ],
  pack_groceries:[
    '依次提起易拉罐、牛奶和零食罐，直立装入篮子的近、中、远三处。松手后都要稳定。',
    'Pack the can, milk and snack jar upright in the near, middle and far ends of the basket, in order. Release and settle all three.'
  ],
  set_table:[
    '先将马克杯放到青环，再将高脚杯放到蓝环。两个杯子都须直立，松手后停稳。',
    'Move the mug to the teal ring, then the goblet to the blue ring. Release both upright and let them settle.'
  ],
  arrange_condiments:[
    '将白色盐瓶放到青环，再将黑色胡椒瓶放到金环。两瓶都须直立，松手后停稳。',
    'Move white salt to the teal ring, then black pepper to the gold ring. Release both upright and let them settle.'
  ],
  pour_can:[
    '提起罐子超过 75 mm，向碗内倾倒。放回原位并松手，至少 52 / 64 颗在碗内静置 1 秒。',
    'Lift the can over 75 mm. Pour into the bowl, return it upright and release. Settle at least 52 of 64 grains inside for 1 s.'
  ],
  kettle_pour:[
    '提壶超过 75 mm，从壶嘴倒入杯中。放回原位并松手，至少 26 / 32 颗在杯内静置 1 秒。',
    'Lift the kettle over 75 mm. Pour through the spout into the cup, return upright and release. Settle at least 26 of 32 grains for 1 s.'
  ],
  cup_hang:[
    '提起杯子超过 70 mm，杯口朝向下层支杆，套入至少 50 mm。松手撤离，保持悬挂 5 秒。',
    'Lift the cup over 70 mm. Slide its mouth at least 50 mm over the lower branch. Release, withdraw and leave the cup hanging for 5 s.'
  ],
  hammer:[
    '举锤超过 150 mm，锤面正对钉帽，向下敲入 70 mm。抬离钉帽超过 45 mm 并停稳。',
    'Lift the hammer over 150 mm. Center the face over the nail and strike down to drive it 70 mm. Raise the face over 45 mm and hold.'
  ],
  pan_to_stove:[
    '握住侧柄提起锅超过 50 mm。移至灶台正中，平放并松手，保持 0.35 秒。',
    'Lift the pan over 50 mm by the side handle. Center it above the burner, set it down flat, release and wait 0.35 s.'
  ],
  insert_pipette:[
    '三指提起移液管，扶正管尖并对准。插入 50 mm（±5 mm），保持握稳 0.3 秒，不要碰管壁。',
    'Lift with three fingers. Point the tip down, center it and insert 50 mm (±5 mm). Hold for 0.3 s without touching the tube.'
  ],
  power_drill:[
    '电钻朝下对准红点，在板上方 50 mm（±7 mm）悬停 0.3 秒。立回原处，松手并撤离。',
    'Aim down at the red dot. Hover 50 mm (±7 mm) above the board for 0.3 s. Return the drill upright, release and withdraw.'
  ],
  insert_peg:[
    '提起圆销，对准孔口，沿 +Y 插入至少 60 mm。松手后稳定 0.3 秒。',
    'Lift the peg. Align the tip and insert at least 60 mm along +Y. Release and let it settle for 0.3 s.'
  ],
  plug_charger:[
    '提起充电器，沿 +Y 将两脚插入对应插孔至少 32 mm。松手后稳定 0.3 秒。',
    'Lift the charger. Insert both pins at least 32 mm along +Y into their own slots. Release and let it settle for 0.3 s.'
  ],
  insert_pen:[
    '将笔提至筒口上方，竖直插入至少 48 mm，松手后稳定 0.3 秒。',
    'Lift the pen above the rim. Insert it upright at least 48 mm. Release and let it settle for 0.3 s.'
  ],
  coffee_handle_turn:[
    '拇指配合另一指握稳手柄。逆时针转至 30°（±3°），保持 0.18 秒，再握住转回零位并稳定 0.25 秒。',
    'Grip with the thumb and another finger. Turn the portafilter 30° counterclockwise (±3°). Hold for 0.18 s, then turn it back to zero and settle for 0.25 s.'
  ],
  open_stapler:[
    '用拇指和另一指握住上盖把手。将上盖掀开至少 23°，保持 0.18 秒。轻合上盖，在底座上静置 0.25 秒。',
    'Grip the lid handle with the thumb and another finger. Open the stapler at least 23°. Hold for 0.18 s. Close gently and rest it on the base for 0.25 s.'
  ],
  pose:[
    '食指与拇指指腹中心距保持在 25–35 mm，静止 0.3 秒。',
    'Set the index–thumb distance to 25–35 mm and hold still for 0.3 s.'
  ],
  lift:[
    '用拇指和另一根手指竖直提起蓝杯至少 60 mm，稳定保持 1 秒。',
    'Lift the blue cup at least 60 mm with the thumb and another finger. Hold it upright and steady for 1 s.'
  ],
  gentle:[
    '竖直提起蓝杯至少 60 mm，稳定保持 1 秒。保持期间每个指尖受力不超过 6 N。',
    'Lift the blue cup at least 60 mm. Hold upright for 1 s with at most 6 N per fingertip during the hold.'
  ],
  nest:[
    '先提起蓝杯至少 60 mm，再套入白杯，松手后静置 0.5 秒。',
    'Lift the blue cup at least 60 mm, nest it inside the white cup, release and let it settle for 0.5 s.'
  ],
  insert:[
    '提起圆销至少 60 mm，竖直插到孔底，松手后稳定 0.5 秒。',
    'Raise the peg by at least 60 mm, seat it upright at the bottom of the socket, release and let it settle for 0.5 s.'
  ],
  rotate_knob:[
    '五指握住旋钮，逆时针转至 35°（±2°）并稳定 0.2 秒。松手，让旋钮自行回零，手撤离至少 50 mm。',
    'Grip the dial with all five fingers. Turn counterclockwise to 35° (±2°) and hold for 0.2 s. Release, let the spring return the dial to zero and withdraw at least 50 mm.'
  ],
  install_dimm_power_on:[
    '用双手提起内存条，装入插槽。松手后用右手食指按电源键，再松开，等风扇转稳。',
    'Install the RAM module with both hands. Release it, press the power button with your right index finger and lift off. Let the fan spin up.'
  ],
  type_text:[
    '用两手的食指敲出 Sharpa，大写 S 要同时按住 Shift，最后松开所有键。',
    'Type Sharpa with both index fingers. Hold Shift for the capital S and finish with all keys released.'
  ],
  dj_turntable:[
    '左手搓碟，右手敲鼓。每拍来回搓一次，再依次按 1 2 3 4 3 1 4 2。',
    'Scratch with the left index and drum with the right. Scratch both ways before each pad in 1 2 3 4 3 1 4 2.'
  ],
  double_dice_reorient:[
    '双手各握一枚骰子，左手 2 点、右手 5 点朝上，稳定保持 0.25 秒。',
    'Hold one die per hand with 2 up on the left and 5 up on the right. Keep both steady for 0.25 s.'
  ],
  lift_pot_lid:[
    '拇指、食指和中指指尖同时各施力至少 1.95 N，提起锅盖至少 45 mm 并保持 0.15 秒。慢慢放回，松开并静置 1 秒。',
    'Press the lid knob with the thumb, index and middle fingertips at 1.95 N each or more. Lift at least 45 mm for 0.15 s. Lower gently, release and wait 1 s.'
  ],
  lift_kettle_lid:[
    '用拇指和另一根手指提起壶盖至少 60 mm，稳定 0.15 秒。控制壶盖落回壶口，静置 0.25 秒。',
    'Lift the guided lid at least 60 mm with the thumb and another finger. Hold for 0.15 s, lower it under control and leave it seated for 0.25 s.'
  ],
  probes:[
    '双手各 5 个半径 4 mm 的探针沿指尖、指节、指侧和手掌往返扫过。',
    'Five probes per hand, each with a 4 mm radius, sweep the tips, finger pads, sides and palms.'
  ]
}

export const phaseNames={
  tip:['指尖','Tips'],pip:['中节','Middle'],mcp:['近节','Proximal'],
  pip_side_A:['中节 A 侧','Side A'],pip_side_B:['中节 B 侧','Side B'],
  mcp_side:['近节侧','Prox. side'],palm:['手掌','Palm'],release:['抬起','Release']
}

const pairedGoals={
  arrange_condiments:['左手放盐瓶，右手放胡椒瓶，分别直立放稳。','Place the salt with the left hand, then the pepper with the right. Keep both upright.'],
  set_table:['左手摆放马克杯，再用右手摆放高脚杯。','Place the mug with the left hand, then the wine glass with the right.'],
  pan_to_stove:['双手提起平底锅，轻放在灶面中心后松开。','Lift the pan with both hands. Set it on the burner and release.'],
  pack_groceries:['右手放饮料，双手放零食罐，右手放牛奶。三件都要在篮内放稳。','Pack the can with the right hand, the snack tin with both, then the milk with the right.']
}
export function goal({task,zh,team,leftOnly}) {
  const text=(team?pairedGoals:goals)[task][zh?0:1]
  if(!leftOnly)return text
  return (zh?'左手 · ':'Left hand · ')+text.replaceAll('+Y','−Y')
}

export function handName({robot,variant}) {
  return robot==='revo'?'Revo 3 '+variant:'Sharpa D01-S · W01'
}

export function note({robot,mode,zh,variant,task,wrist}) {
  if(wrist==='workbench')return zh?'Hand Console · RoboUI 根据 Agents for Dexterous Hands 的界面独立实现，手型角度由本站设定。':'Hand Console · RoboUI adaptation of Agents for Dexterous Hands with original RoboUI joint targets.'
  if(wrist==='direct')return zh?'RevoBench 手动控制适配 · MuJoCo 重建场景':'RevoBench Direct Control · RoboUI reconstruction in MuJoCo'
  if(wrist==='tacdive')return zh?'TacDive 五指适配。抓握参考点由腕部标定得到。':'TacDive for five fingers. The grip guide uses a fixed wrist calibration.'
  if(wrist==='dock')return mode==='touch'?
    (zh?'物体接触力来自 MuJoCo。点选距离从相机量到可见表面。':'MuJoCo contact loads. Distances run from the camera to the visible surface.'):
    (zh?'隐藏接触力。可在相机画面里点选测距。':'Contact loads hidden. Click a camera view to measure surface distance.')
  if(mode==='vision') return zh?'仅显示视觉反馈，评分条件保持一致。':'Vision only. Scoring rules are unchanged.'
  if(robot==='sharpa')return zh?'MuJoCo 指尖触觉阵列与接触力，速度取接触区域的峰值。':'MuJoCo fingertip arrays and contact wrenches. Slip is the peak speed on the contact patch.'
  const n=variant==='MT'?519:387
  const scope=task==='probes'
    ?zh?'左手使用镜像模型和独立的左手路径。':'The left hand uses mirrored geometry and its own paths.'
    :''
  return zh?'RevoSim 每手 '+n+' 个采样点。力与力矩由 MuJoCo 求解，光学、压深、位移和阵列响应为估算。'+scope:
    'RevoSim · '+n+' samples per hand. MuJoCo contact wrenches. RGB, indentation, marker motion and array response are estimates. '+scope
}

export function controlText(settings,details) {
  const {task,mode,zh}=settings
  const t=(a,b)=>zh?a:b
  if(task==='probes') return [
    t('暂停后可拖动时间轴，或点选指尖、指节、指侧和手掌。左、右面板分别对应左手和右手。可拖动视角，滚轮缩放。',
      'Pause to scrub or jump to a region. The two side panels correspond to the left and right hands. Drag to orbit and scroll to zoom.'),
    t('每排显示同一指尖的估算光学图、放大 4 倍的标记点位移、压深和六轴力。接触数按实际承受法向力的探针计算。手掌受压时，指尖读数可以为零。',
      'Each row shows the estimated optical image, marker motion at 4×, indentation and contact wrench of one fingertip. Only force-bearing probes count. Palm contact can leave every fingertip unloaded.'),
    t('点指尖放大四组信号，点掌面图查看每个点的编号和扩散前后响应。张手投影按 0 到 1 着色。JSON 保留当前帧两手全部读数。',
      'Select a fingertip to enlarge its four channels or a map to inspect sample IDs and responses before and after diffusion. Color spans 0 to 1. JSON saves the selected frame for both hands.')
  ]
  const pose=task==='pose'
  const message=[
    t('拖动三维画面转动视角，滚轮缩放。每次操作后等待「就绪」。仿真按动作推进，等待推理时保持当前状态。点「保持 0.5 s」让时间继续推进。',
      'Drag the 3D view to orbit and scroll to zoom. Wait for Ready after each action. Physics advances on commands and freezes between them. Use Hold 0.5 s to advance time.'),
    t('在手型曲线上横向画一笔，松手同步执行，Esc 取消。每列独立映射到对应关节限位。实心点为目标，空心点表示实测角度或画线前的目标。可用下方滑块、角度框或 ±5° 联动勾选的关节。',
      'Draw horizontally across the joint curve and release to apply. Esc cancels. Each column spans that joint’s limits. Solid dots are targets. Hollow dots show measured angles or the previous targets during a stroke. Edit one angle with a slider or number box. The ±5° controls affect checked joints.'),
    t('曲线下方可整组输入角度。依次填写食指、中指、无名指、小指、拇指，每指从 J0 开始，合计 '+details.joints.length+' 项。用空格或逗号分隔，点「同步执行」。',
      'Below the curve, All joints takes '+details.joints.length+' angles in degrees. Enter index, middle, ring, little, then thumb, starting each at J0. Separate with spaces or commas and choose Apply.')
  ]
  const tac=settings.wrist==='tacdive'&&!!details.fixture
  const direct=settings.wrist==='direct'&&!!details.fixture
  const consoleUI=settings.wrist==='workbench'&&!!details.fixture
  const dock=consoleUI||direct||tac||settings.wrist==='dock'&&!!details.fixture
  if(dock)message.length=0
  if(!pose) message.unshift(wristText(settings,details.bounds),t(
    '高度和目标偏差以毫米显示。偏差为物体中心减去目标中心。抓握比例控制手型，0% 回到初始手型，100% 收紧。保持当前腕部控制方式。',
    'Heights and errors are in mm. Errors equal object minus destination. Grip controls the hand shape from the start at 0% to tight at 100%. Keep the selected wrist control.'))
  if(task==='rotate_knob'||task==='lift_kettle_lid'||task==='lift_pot_lid'||Object.hasOwn(stationNames,task)){
    message[1]=t('RevoBench 任务改编。RoboUI 使用重建的装置和独立判分规则。抓握比例调节五指，0% 张开，100% 最紧。',
      'RevoBench adaptation with a reconstructed fixture and RoboUI scoring. Grip adjusts all five fingers, from open at 0% to tight at 100%.')
    if(['tray_carry','lift_carton','carry_dutch_oven'].includes(task)){
      message[0]=message[0].replace('The marker denotes the wrist base. Account for the fingertip offset.','The marker denotes the shared grip midpoint.').replace('圆点是腕部基点，保留腕部到指尖的偏移。','圆点是双手抓握中点。')
      const pairHelp=consoleUI||direct?'':tac?t('选左手或右手可单独微调。双手模式保留腕部差值，握合度会同时应用。','Choose Left or Right for individual adjustments. Both preserves wrist offsets and applies one closure to both hands. '):dock?t('默认选「双手」。选「左手」或「右手」可单独微调手腕和手指，切换本身不会移动机械臂。切回「双手」会保留腕部差值。整手滑杆同时设定两手握力，各指滑杆只改对应的关节。',
        'Both is selected at the start. Select Left or Right to trim just that wrist and hand. Switching has no motion. Both moves the wrists together while keeping their offsets. Grip sets both hands to one percentage. Finger controls affect only their own joints. '):
        t('双手同步，手指目标左右镜像，腕部控制共同的抓握中点。','Grip and joint controls mirror both hands. Wrist controls move the shared midpoint. ')
      message.splice(2,0,pairHelp+t('双手都要用拇指与其他手指对握。提稳 0.15 秒，再移到目标中心 19 mm 内停稳 0.2 秒，倾角低于 5°。ΔXY 是物体中心减目标中心。保持抓握直到放稳，松手静置 0.4 秒。',
        'Use the thumb and another digit on each hand. Steady the lift for 0.15 s. Align within 19 mm for 0.2 s with less than 5° tilt. ΔXY is object minus goal. Keep holding until resting on the table, then release for 0.4 s.'))
      if(task==='tray_carry')message.push(t('每份食物相对托盘的偏移须小于 12 mm。','Keep both portions within 12 mm of their starting points on the tray.'))
      if(mode==='touch'&&!dock)message.push(t('L 和 R 是左右手承力的手指数。指尖面板显示右手。','L and R count loaded digits on each hand. The fingertip panels show the right hand.'))
    }
    if(settings.team){
      message.push(t('选择左手、右手或双手。切换本身不移动手。双手以相同增量移动，保留先前的间距。每只指定的手都要用拇指和另一指夹稳。方向按俯视图，误差是物体减去目标的距离，单位为毫米。',
        'Choose Left, Right or Both. Switching hands causes no motion. Both applies the same displacement to each wrist and preserves their spacing. Pinch with the thumb and another finger on each required hand. Read directions in the overhead view. Errors show object minus goal in mm.'))
      if(task==='pan_to_stove')message.push(t('同时抓住两个把手。平稳提起至少 75 mm 后再移动，倾角保持在 5° 内。使锅底中心离灶心不超过 19 mm，慢慢放在高 24 mm 的灶面。接近时使用 1 mm 微调。看到松手提示后再松开，停稳 1 秒。',
        'Use both handles. Lift at least 75 mm before moving across, with under 5° of tilt. Center the pan within 19 mm of the burner. The cooktop is 24 mm high. Lower slowly in 1 mm increments near contact. At Release, open both hands and wait one second.'))
      else{
        message.push(t('依次按指示的手取物，先提起超过 45 mm 并保持 0.15 秒。保持直立，看到松手提示后张手。每次放下后保持至少 1 秒，等下一件提示出现。XYZ 以两个抓取起点的中点为原点。',
          'Follow the indicated hand for each item. Lift over 45 mm for 0.15 s before translating. Stay upright. Open only at Release. Allow one second to settle before the next item. XYZ is measured from the midpoint of the initial grip centers.'))
        message.push(task==='pack_groceries'?t('张手从上方接近，勿碰到旁边的物品。初始左右握持中心的 Y 坐标分别是 +170 和 −170 mm。零食罐的两个握把离罐中心各 95 mm，先分别对齐，再用双手同步提放。篮内 X 和 Y 的误差各要小于 38 mm，放到离篮底不足 46 mm。换物前先竖直提起空手。',
          'Approach from above with open hands. Left and right grip centers start at Y = +170 and −170 mm. The snack tin grips are 95 mm either side of its center along Y. Align each wrist separately, then use Both. Keep each placement error below 38 mm in X and Y. Lower to less than 46 mm above the basket floor. Raise open hands before switching items.'):
          t('两只手起初分别对着物体，轻放至环心 16 mm 内，倾角小于 10°。','Each hand starts around its item. Place within 16 mm of the ring center with less than 10° of tilt.'))
      }
    }
    if(task==='kitchen'||task==='stack_blocks'){
      message[0]=message[0].replace('The marker denotes the wrist base. Account for the fingertip offset.','The marker denotes the starting grip reference.').replace('圆点是腕部基点，保留腕部到指尖的偏移。','圆点是初始握持参考位置。')
      message.splice(2,0,t('XYZ 为当前物体相对参考位置的毫米坐标，Δ 是物体减目标。拇指与其他手指对握提稳 0.15 秒，水平对齐后再降低。到达松手提示时张开，垂直抬高空手，再移到下一件物体上方。',
        'XYZ locates the active piece relative to the reference. Δ is piece minus goal in mm. Pinch with the thumb and an opposing finger, lift for 0.15 s and align before lowering. Open at the release cue. Raise the empty hand before crossing to the next piece.'),
        task==='kitchen'?t('从锅上方靠近，不要碰到锅沿。碗里从近到远分三处，横纵各误差小于 38 mm，在底部上方 46 mm 内松手。每放好一件，松开静置至少 0.35 秒。',
        'Approach from above and keep fingers clear of the rim. Use the near, middle and far ends of the bowl. Align within 38 mm per axis, lower to less than 46 mm above the floor and release. Allow 0.35 s to settle each time.'):
        t('先提起超过 60 mm，保持直立。对准下方积木中心 12 mm 内，垂直间隙降至 37 mm 以内再松开，避免撞到下层。等完全停稳再继续。',
        'Lift over 60 mm and stay upright. Align within 12 mm of the center below. Lower to a gap under 37 mm before releasing. Do not bump the supporting blocks. Let them settle before continuing.'))
    }
    if(!settings.team&&['pack_groceries','arrange_condiments','set_table'].includes(task)){
      message[0]=message[0].replace('The marker denotes the wrist base. Account for the fingertip offset.','The marker denotes the starting grip center.').replace('圆点是腕部基点，保留腕部到指尖的偏移。','圆点是初始握持中心。')
      message.splice(2,0,t('XYZ 为当前物体相对初始握持中心的坐标，Δ 为物体减目标的距离，单位为毫米。张手从上方接近。以拇指和另一指握住，提起超过 45 mm 并稳定 0.15 秒，再对准落点。松手后保持 0.35 秒，换物时先抬高空手，避免碰倒之前的物品。',
      'XYZ locates the active item relative to the starting grip center. Δ is item minus goal in mm. Approach open from above. Grip with opposing fingers, lift over 45 mm for 0.15 s, then center over the destination. After release, wait 0.35 s. Raise the open hand before moving to the next item. Keep previous items in place.'),
      task==='pack_groceries'?t('对准篮内区域，横纵各误差小于 38 mm，降到离底部 46 mm 内再松开。','Align within 38 mm per axis. Lower to less than 46 mm above the basket floor before releasing.'):
      t('轻放到离环心 16 mm 以内，倾角小于 10°。','Set down within 16 mm of the ring center and 10° of upright.'))
    }
    if(task==='pour_can'||task==='kettle_pour'){
      message[0]=message[0].replace('The marker denotes the wrist base. Account for the fingertip offset.','The marker denotes the starting grip center.').replace('圆点是腕部基点，保留腕部到指尖的偏移。','圆点是初始握持中心。')
      message.splice(2,0,t('握住容器外壁。提稳 0.15 秒，负向调 Rx 让开口朝前并向下。ΔX、ΔY 是倾倒口减去接收容器中心的偏差，单位为 mm。先在上方对齐再继续倾倒，等颗粒落定。回程时偏差切换为容器相对原位的距离。扶正到 15° 以内，放到距原位 40 mm 以内。显示松手提示后张开，按保持推进计时。手不要接触颗粒。',
        'Grip the body. Lift steadily for 0.15 s, then use negative Rx to tip the mouth forward and down. ΔX and ΔY show the lip minus target center in mm. Aim from above before tipping further. Let the grains land. On return, the offsets switch to the vessel relative to its home. Set it down within 40 mm and 15° of upright. Open at the release cue and use Hold to advance time. Keep fingers off the grains.'))
    }
    if(task==='hammer'||task==='cup_hang'){
      message[0]=message[0].replace('The marker denotes the wrist base. Account for the fingertip offset.','The marker denotes the starting grip center.').replace('圆点是腕部基点，保留腕部到指尖的偏移。','圆点是初始握持中心。')
      message.splice(2,0,task==='hammer'?
        t('拇指与另一指握紧，保持锤面水平。先举过钉子再横移。ΔX、ΔY 是锤面中心减去钉帽中心，间隙是锤面到钉帽的垂直距离，单位为 mm。对准后单次只沿 Z 轴向下至少 25 mm 以加快下击，每次确认实际钉入进度。锤头抬起后停稳 0.25 秒。手不能碰到木板、钉子或桌面。',
          'Grip with the thumb and another finger. Keep level. Clear the nail before moving across. ΔX and ΔY measure face center minus nail center in mm. Gap is face height above the nail head. For a faster strike, command only a vertical downstroke of at least 25 mm. Check the driven distance. Hold still for 0.25 s after raising. Keep the hand clear of the block, nail and table.'):
        t('拇指和另一指握杯。ΔX、ΔY、ΔZ 是杯口中心减去橙色杆尖的偏差，单位为 mm。绕 X 轴负向倾斜杯口，先让杯口对准斜杆，偏角小于 10°。沿杆向前并略微向下套入。松手后撤离超过 45 mm，不碰支架。反复点保持 0.5 s，直到悬挂计时满 5 秒。',
          'Grip with the thumb and another finger. ΔX, ΔY and ΔZ measure cup mouth minus orange tip in mm. Roll toward negative Rx until the mouth faces the inclined branch within 10°. Align in front of the tip before sliding forward and slightly down. Release, move over 45 mm clear without touching the rack, then repeat Hold 0.5 s until the hanging timer reaches 5 s.'))
    }
    if(task==='pan_to_stove'&&!settings.team){
      message[0]=message[0].replace('The marker denotes the wrist base. Account for the fingertip offset.','The marker denotes the starting grip center.').replace('圆点是腕部基点，保留腕部到指尖的偏移。','圆点是初始握持中心。')
      message.splice(2,0,t('用拇指和另一指握住侧柄。提稳 0.15 秒后移动。ΔX 和 ΔY 是锅底中心减去炉心，间隙是锅底相对灶面的高度，单位为 mm。将水平偏差调到 15 mm 以内，倾角保持小于 6°，在灶面上方至少 10 mm 对齐再下降。看到松手提示后张开。不要让手碰灶台或桌面。',
        'Grip the side handle with the thumb and another finger. Hold for 0.15 s after lifting. ΔX and ΔY show pan center minus burner center. Gap is pan bottom above stove in mm. Center within 15 mm with less than 6° of tilt and over 10 mm of clearance before lowering. Open only at Release. Keep your hand off the stove and the table.'))
    }
    if(task==='power_drill'||task==='insert_pipette'){
      message[0]=message[0].replace('The marker denotes the wrist base. Account for the fingertip offset.','The marker denotes the initial grip center.').replace('圆点是腕部基点，保留腕部到指尖的偏移。','圆点是初始握持中心。')
      message.splice(2,0,task==='power_drill'?
        t('用拇指配合另一指提起超过 45 mm，握稳 0.15 秒。Rx 负向转动使钻头朝下。钻尖到红点的水平偏差不能超过 9 mm，偏离竖直向下不超过 6°。不能碰板。对准后，偏差改为相对起点。直立放回起点 15 mm 内，看到松手提示后松开，腕部离开起点超过 50 mm 并等待 0.3 秒。',
          'Lift over 45 mm with the thumb and another finger. Hold for 0.15 s. Negative Rx turns the bit down. Bring the tip within 9 mm horizontally and 6° of straight down. Never touch the board. After aiming, offsets refer to the start. Set the drill upright within 15 mm of home. At Release, open and move the wrist over 50 mm from home. Wait 0.3 s.'):
        t('用拇指、食指和中指提起超过 35 mm，握稳 0.15 秒。沿 Rx 正向旋转，在筒口上方保持管尖偏离竖直向下小于 6°，再将管尖水平偏差调到 8 mm 以内。看到插入提示后下降，深度从筒口向下量。全程保持抓握。',
          'Lift over 35 mm for 0.15 s with thumb, index and middle fingers. Use positive Rx to bring the tip within 6° of straight down above the rim, then center it within 8 mm. Lower when Insert appears. Depth is measured down from the rim. Keep holding.'),
        t('腕部绕初始把手中心旋转。ΔX 和 ΔY 是实测位置减去目标，单位为 mm。手和机械臂不要碰装置或桌面。',
          'Wrist rotation pivots about the initial grip center. ΔX and ΔY are measured position minus target in mm. Keep your hand and arm clear of the stand and table.'))
    }
    if(['insert_peg','plug_charger','insert_pen'].includes(task)){
      message.splice(2,0,task==='insert_pen'?
        t('用拇指和另一指握住笔，提起超过 65 mm。先在筒口上方对齐 ΔX 和 ΔY，再竖直下降。笔尖低于筒口时深度为正，单位是 mm。',
          'Grip with the thumb and another finger. Lift more than 65 mm. Align ΔX and ΔY above the rim, then lower vertically. Positive depth means the tip is below the rim. Readings are in mm.'):
        t('用拇指和另一指握住，提起超过 25 mm。移动腕部使 ΔX 和 ΔZ 接近零，再向 +Y 推进。偏差是销尖或左插脚相对孔心的位置，深度取最浅的插脚。单位是 mm。',
          'Grip with the thumb and another finger. Lift more than 25 mm. Bring ΔX and ΔZ near zero before moving along +Y. Errors show the peg tip or left pin minus its hole center. Depth uses the shallowest tip. Units are mm.'),
        t('提起后握稳 0.15 秒，插入后握稳 0.1 秒。等到显示松手时再张开手指。手和机械臂不要碰装置或桌面。工具与装置间总法向力上限为 20 N。',
          'Hold for 0.15 s once lifted and 0.1 s once inserted. Open only at Release. Keep your hand and arm clear of the table and stand. Total normal force between tool and stand must stay at or below 20 N.'))
    }
    if(task==='open_stapler'||task==='coffee_handle_turn'){
      message[0]=message[0].replace('The marker denotes the wrist base. Account for the fingertip offset.','The marker denotes the hinge.').replace('圆点是腕部基点，保留腕部到指尖的偏移。','圆点是转轴。')
      message.splice(2,0,task==='open_stapler'?
        t('把手已对准。腕部绕上盖转轴转动，Rx 负向掀开。等阶段更新后再合盖。显示角度取自上盖。',
          'The hand starts around the grip. Wrist rotation is relative to the hinge. Negative Rx raises the lid. Watch the measured lid angle and wait for the phase change before closing.'):
        t('把手已对准。腕部绕滤杯中心转动，Rz 正向为逆时针。观察手柄角度，阶段更新后再转回。',
          'The hand starts around the grip. Wrist rotation is relative to the brew head. Positive Rz turns counterclockwise. Watch the measured handle angle and wait for the phase change before returning.'))
    }
    if(task==='double_dice_reorient'){
      message.splice(2,0,t('两枚 28 mm 的骰子各自独立。握稳再抬起，让手掌和前臂避开支架。双手联动时 Rx 控制右腕，左腕反向转动，各自围绕起始抓握中心转动。每枚目标面的法线与竖直方向的夹角需在 9.9° 内。每手的拇指、食指、中指中至少两根指尖对各自的骰子施力超过 0.05 N。不要松手。',
        'Each 28 mm die moves independently. Grip before lifting. Clear the stands with your hands and forearms. With both hands selected, Rx rolls the right wrist and mirrors the left around separate grip centers. Keep each marked face within 9.9° of level. On each hand, two or more of the thumb, index and middle fingertips must each apply over 0.05 N to that die. Keep holding.'))
    }
    if(task==='lift_pot_lid'){
      message.splice(2,0,t('锅盖沿 60 mm 导轨上下移动。先在盖子落座时握紧，提放过程中持续接触。看到「松手」再张开手指，完全松开后等待。',
        'The lid slides along a 60 mm guide. Grip while seated and maintain contact on the way down. Open only at Release and wait for the lid to settle.'))
    }
    if(task==='rotate_knob'){
      message[0]=message[0].replace('The marker denotes the wrist base. Account for the fingertip offset.','The marker denotes the tool center.').replace('圆点是腕部基点，保留腕部到指尖的偏移。','圆点是工具中心。')
      message.splice(2,0,t('该任务以旋钮轴为工具中心。Rz 正方向为逆时针。控制值是手的目标，读数是旋钮的实测角。松开后不要用手带回原位。',
        'The wrist tool center starts on the dial axis. Positive Rz is counterclockwise. You command the hand. The dial readout shows the measured angle. Let go without turning it back.'))
    }
  }
  if(tac){
    message[0]=t('TacDive · 外部视图可拖动和缩放。点 ⇄ 交换腕部和外部相机。俯视图 +X 向右，+Y 向上，+Z 抬高。点击可见点只显示该处的相对坐标，可能点到手本身。选「移到点上方」并确认后，抓握参考点分段移到所选点上方 40 mm，请自行避障。',
      'TacDive · Drag and zoom the external view. Swap cameras with ⇄. In Top, +X is right, +Y up and +Z lifts. Click a visible surface to preview its coordinates. You can hit the hand itself. Hover above moves the grip guide to 40 mm over that point after review, in up to three steps. Check for obstacles.')
    message.push(t('移动 · 快速按键立即执行。先选毫米或度数。XYZ 沿世界轴平移，滚转、俯仰、偏航对应初始 Rx、Ry、Rz，随工具转动。自定移动用毫米和弧度。世界增量绕任务原点转动，工具增量绕控制点转动。「检查」后按「执行」才会运动。',
      'Move · Quick buttons act immediately. Select mm or degrees first. XYZ follows world axes. Roll, pitch and yaw follow the tool axes, initially Rx, Ry and Rz. Custom move takes mm and radians. World turns orbit the task origin. Tool turns pivot at the control point. Click Review then Execute for numeric edits.'))
    message.push(t('位姿 · 选择控制点、抓握参考点或手腕。读取目标后编辑绝对 XYZ 和 WXYZ 四元数。初始朝向为 1 0 0 0。上方显示 XYZ 控制目标，下方显示上一次实测的手腕变化量。小幅修正可直接在位姿页设置。',
      'Pose · Choose Control point, Grip guide or Wrist. Use current fills the command target. Edit absolute XYZ and a WXYZ quaternion relative to home (1 0 0 0). The header shows control targets. Last wrist shift shows measured displacement. Use Pose for small corrections.'))
    message.push(t('抓握 · 整手握合度为整数目标，0% 张开，100% 最紧。等就绪后再操作。仿真在指令间暂停，用「保持 0.5 s」推进。',
      'Gripper · Grip shows commanded closure in whole percentages, from 0% open to 100% tight. Wait for Ready before acting. Physics pauses between actions. Hold 0.5 s advances time.'))
    if(settings.team||details.dock?.views?.left||details.freeKind==='pair')message.push(t(
      '双手联动时 XYZ 以右侧为准，左侧跟随相同的指令增量。选点移动须先指定单手。',
      'Both applies the same command increment to each wrist using the right as reference. Choose one hand to hover above a point.'))
    if(mode==='touch')message.push(t('曲线为近期各手指相对物体的法向接触力，单位 N。自动闭合按所选步长递增，每次都算作一次动作。每只手拇指和另一指同时接触物体后，或到达握合上限后，该手停止递增。可取消后续动作。',
      'Traces show recent simulated normal loads on the object in N. Auto close takes one action per increment on the selected hands. Each hand stops closing when its thumb and another digit make contact or Grip reaches its limit. Stop sequence cancels pending increments.'))
  }
  if(direct){
    message[0]=t('RevoBench Direct Control · 左边拖动或滚轮查看，右上为俯视相机，右下为腕部与辅助视图。⛶ 切换放大。俯视图中 +X 向右、+Y 向上，+Z 抬高。',
      'RevoBench Direct Control · Orbit or zoom the main view. The top view is at upper right, with wrist and auxiliary views below. Toggle ⛶ to enlarge. In Top, +X goes right, +Y up and +Z lifts.')
    message.push(t('点轴键左半减少，右半增加。单击平移 2 mm 或旋转 1°。按住水平拖动后松开，平移每像素 0.5 mm、旋转每像素 0.25°。Esc 取消。旋转使用世界轴。',
      'Click the left half of a key to decrease or its right half to increase. One click translates 2 mm or rotates 1° about a world axis. Drag horizontally for 0.5 mm or 0.25° per pixel, then release. Escape cancels.'))
    message.push(t('需要斜向移动时先开启「组合移动」，用几个轴键设置下一步的目标，再点「执行」。Esc 清除未执行的目标。再点「组合移动」可恢复即时移动。',
      'For a diagonal move, turn on Combine axes, adjust several wrist axes, then click Move. Escape discards the target. Turn off Combine axes for immediate motion.'))
    message.push(t('点击单指键左半张开、右半弯曲，每次 2°。水平拖动每像素 0.5°。在整手握合栏填 0 至 100 后点「握合」会覆盖单指微调。动作间物理暂停，用「保持 0.5 秒」推进时间。',
      'For one finger click left to open or right to curl by 2°, or drag at 0.5° per pixel. Enter 0 to 100 under GRIP and click Apply for the whole hand, replacing individual adjustments. Physics pauses between commands. Hold 0.5 s advances time.'))
    if(details.dock?.views?.left)message.push(t('先确认选中的是 L、R 或 L+R。L+R 保留两腕相对偏差。','Check the selected hand before moving. L controls left, R right, and L+R moves both while keeping the wrist offsets.'))
    if(mode==='touch')message.push(t('切换到「触觉」查看每指对物体的模拟接触力（N）。点「相机」返回。','Select Tactile for each finger’s simulated load on the object in N. Select Cameras to return.'))
  }
  if(consoleUI){
    message[0]=t('Hand Console · 左上全景可拖动和缩放，右上俯视图中 +X 向右，+Y 向上。下排是辅助和腕部视图。每个视图可单独放大。',
      'Hand Console · Orbit and zoom Overview at top left. In Top at upper right, +X is right and +Y is up. Check the two lower cameras. Each view can be expanded.')
    message.push(t('选毫米和角度步长后按键或点击。W/S 为 ±X，A/D 为 ±Y，Q/E 为 ±Z。I/K、J/L、U/O 绕世界 X、Y、Z 轴正反向转动。',
      'Set mm and degree steps. Click or press W/S for ±X, A/D for ±Y, Q/E for ±Z. I/K, J/L and U/O rotate about world X, Y and Z.'))
    if(details.dock?.views?.left)message.push(t('先看选中的是左手、右手还是双手。双手保持相对平移差。三维编辑器只提交选中的一只手，提交后这只手会被选中。',
      'Check Left hand, Right hand or Both before moving. Both preserves wrist separation. The 3D editor applies to and selects only its current hand.'))
    message.push(t('需要同时调整多个轴时，先点「合并移动」，设置各方向后点「执行」。清除或 Esc 可撤销待执行的移动。再次点「合并移动」回到单键执行。',
      'For a diagonal movement, toggle Combine axes, adjust several axes, then click Move. Clear or Escape discards the target. Toggle Combine axes again to restore immediate movement.'))
    message.push(t('手型缩略图立即执行整手动作。任务建议的握合度用下方百分比按钮或填入数值后点执行。松开回到任务的 0%。三维手可预览关节修改，点提交手型才执行。关闭丢弃修改。动作间仿真暂停，等待推进 0.5 秒。',
      'A pose tile immediately moves all fingers. For task grip percentages use Grip presets or enter a number and click Apply. Release returns to 0% grip. In 3D hand, select a finger and adjust a joint. Apply pose commits the preview. Close discards it. Physics pauses between actions. Wait advances 0.5 s.'))
    if(mode==='touch')message.push(t('在左侧查看各指的模拟物体接触力，单位 N。','Check the left panel for each digit’s simulated object contact in N.'))
  }
  if(dock&&!tac&&!direct&&!consoleUI){
    message[0]=t('GraspDock · 点「开启控制」。上方全景可拖动和缩放，下面的相机可点选可见表面测距（mm），有可能点到手本身。双击清除。⛶ 切换放大。俯视图 +X 向右、+Y 向上、+Z 升高。',
      'GraspDock · Select Enable control. Drag and zoom the overview. Click a visible surface in a lower view for its camera distance in mm. Double-click to clear. You may hit the hand itself. Use ⛶ to enlarge a view. In Top, +X is right, +Y up and +Z lifts.')
    message.push(t('平移与旋转分别选步长。U/I/O 为 +Z/+X/−Z，J/K/L 为 +Y/−X/−Y。按住 Shift 时，上排变为 −Rx/−Ry/+Rx，下排为 +Rz/+Ry/−Rz。按钮跟随面板上选中的模式。目标相对起始位姿。',
      'Move and Rotate have separate steps. U/I/O move +Z/+X/−Z and J/K/L move +Y/−X/−Y. With Shift, the top row turns −Rx/−Ry/+Rx and the bottom row +Rz/+Ry/−Rz. The on-screen buttons follow the selected mode. Targets are relative to the initial pose.'))
    message.push(t('整手滑杆控制全部手指。下方四个滑杆独立调整指根、指尖、拇指对掌、拇指弯曲。松开执行。可展开独立关节，横线表示手型来自混合调节。等待就绪再动。仿真按动作推进，用「保持 0.5 s」推进时间。',
      'Grip drives the whole hand. The four sliders below adjust knuckles, fingertips, thumb opposition and thumb curl separately. Release to apply. Expand Individual joints for fine control. A dash marks a custom mix. Wait for Ready between commands. Time advances only on actions. Use Hold 0.5 s to settle.'))
    if(mode==='touch')message.push(t('物体接触力按手和手指显示。点「闭合至接触」会按选中比例逐次增加整手握力，每次都计入动作。选中的每只手都由拇指和另一指同时接触或达到 100% 时停止。出现接触不能保证夹稳。可点停止闭合取消后续动作。',
      'The contact table shows each finger’s simulated load on the object in N. Close to contact increases Grip by the chosen step until thumb and another digit on each selected hand register contact or Grip reaches 100%. Each increment counts. Stop closing cancels pending increments. Contact alone does not prove a stable grasp.'))
  }
  if(task==='install_dimm_power_on'){
    message[1]=t('RevoBench 任务改编，由 RoboUI 判分。默认双手联动。两手在内存条两端，用拇指和食指同时捏紧，再提起越过支架。保持手腕角度，沿 +X 平移。ΔXYZ 是内存条中心减插槽目标位置，单位毫米。',
      'RevoBench adaptation scored by RoboUI. Start in Both. Pinch each end between thumb and index, then lift clear of the stand. Keep both wrists level and move along +X. ΔXYZ is the module center minus the seated target in millimeters.')
    message.splice(2,0,t('两端横向误差小于 1.9 mm，高度误差小于 1.2 mm，中心沿插槽误差小于 1.6 mm，倾角小于 3.5°。压到底再松手，静置 0.5 秒。先把双腕抬到 +60 mm 以上，再切换为右手。向 −Y 移到橙色开关上方，用食指尖下压至少 3.4 mm，松开后等待。',
      'Keep both ends within 1.9 mm across the slot and 1.2 mm in height, the center within 1.6 mm along the slot and tilt below 3.5°. Press down before opening. Let go for 0.5 s. Clear the switch by raising both wrists above +60 mm. Select Right. Move toward −Y to the orange switch. Press it at least 3.4 mm with the index fingertip, lift off and wait.'))
  }
  if(task==='type_text'||task==='dj_turntable'){
    message[1]=t('RevoBench 任务改编，由 RoboUI 判分。选单手控制，另一只手保持当前目标。两只食指已伸出，无需抓握。腕部位移都相对于各自的起点。先横移至正上方，再下压，松开后再横移。',
      'RevoBench adaptation with RoboUI scoring. Select one hand at a time. The other holds its last target. Both index fingers start extended. Grip is unnecessary. Each wrist has its own origin. Move above the target before pressing and lift clear before moving sideways.')
    if(task==='type_text')message.splice(2,0,t('用食指按三维键盘，电脑键盘不能直接打字。键距 25 mm，向数字行是 +X，向 Esc 是 +Y，向下是 −Z。按下 2 mm 触发，回弹到 0.8 mm 内才能再次触发。先用一手压住 Shift，用另一手按 S。松开 Shift 后继续小写。输错即结束。',
      'Use the fingertips on the 3D keyboard. Physical keyboard input does not type text. Keys are spaced 25 mm apart. +X points to the number row, +Y toward the Esc side and −Z presses. Travel of 2 mm registers a key. Release to 0.8 mm or less to re-arm. Hold Shift with one hand, type S with the other and release Shift before the lowercase letters. A wrong key ends the attempt.'))
    else message.splice(2,0,t('左食指在唱片边缘轻压，沿切线来回滑动。每个方向需在接触时达到 0.5 rad/s 以上，累计转过 0.08 rad。再用右食指压下目标鼓垫超过 2 mm 并抬起。空转不计，打错即结束。',
      'Rest the left index near the rim and slide along the tangent in both directions. For each direction, turn at least 0.08 rad while in contact above 0.5 rad/s. Then press the highlighted pad more than 2 mm with the right index and lift. Free spin does not count. A wrong pad ends the attempt.'))
  }
  if(dock){
    if(settings.leftOnly){
      message.unshift(t('仅操作左手。俯视图的方向与坐标轴保持一致。','Control only the left hand. The top view stays in world coordinates.'))
      if(settings.robot==='revo')message.push(t('Revo 左手由右手模型镜像得到。','The left Revo hand uses reflected right-hand geometry.'))
      return message.map(line=>line
        .replace('沿 Rx 正向旋转','沿 Rx 负向旋转').replace('Use positive Rx','Use negative Rx')
        .replace('Rx 负向转动使钻头朝下','Rx 正向转动使钻头朝下').replace('Negative Rx turns the bit down','Positive Rx turns the bit down')
        .replace('向 +Y 推进','向 −Y 推进').replace('moving along +Y','moving along −Y'))
    }
    return message
  }
  if(mode==='touch'&&settings.robot==='revo')message.push(t(
    '点掌面图查看原始编号和局部响应。指尖压深按接触重叠和局部弹簧估算，图像上限 4 mm。阵列颜色反映归一化响应。',
    'Select the hand map for sample IDs and regional readings. Estimated indentation uses contact overlap and local spring compression, displayed up to 4 mm. Color denotes normalized response.'))
  if(mode==='touch')message.push(t(
    '选「曲线 + 触觉」。相机下的指尖与曲线同色同序。先看各指法向力和 Δ（相对上次动作前的变化），再只改对应手指的曲线。悬空的手指可小幅屈曲，受力陡增或杯子倾倒时回退。画线中保留实测读数，松手才执行并更新触觉。等就绪后再比较。',
    'Choose Curve + touch. Match fingertip tiles below the camera to the curve by color and order. Check normal load and Δ (change since the last command began). Adjust only the relevant finger, flexing slightly if clear of the object or backing off if load jumps or the object tips. Drawing keeps the last measured contact. Release to move and update touch, then compare when Ready.'))
  if(mode==='touch')message.push(t(
    '触觉页显示每指法向力和指节局部坐标中的三轴力与力矩。力的单位是 N，力矩是 N·mm。点指尖可放大查看。离散采样点可能漏掉窄接触，请同时看指尖力。非指尖接触单独显示。',
    'Touch displays normal load and three force and three torque components per fingertip in link coordinates. Forces are in N, torques in N·mm. Select any fingertip for a close-up. Discrete samples can miss narrow contacts. Check the load as well. Off-pad finger contacts are separate.'))
  return message
}

export function promptText(settings,details) {
  const {task,zh,mode}=settings
  const t=(a,b)=>zh?a:b
  const header=handName(settings)+' · '+(task==='probes'?t('双手十探针','Ten probes'):mode==='touch'?t('视觉 + 触觉','Vision + touch'):t('仅视觉','Vision only'))
  if(task==='probes')return [header,t('请仅用当前网页的可见控件，分别观察指尖与掌面按压。暂停并记录两次观察的时刻、接触探针数、左右手采样响应和指尖受力差异。此演示不计分。',
    'Use the visible page controls to compare a fingertip press and a palm press. Pause at each, report the time, contact count, sample responses on both hands and the difference in fingertip forces. This demo is unscored.'),...controlText(settings,details),note(settings)].join('\n\n')
  const sizes=settings.robot==='sharpa'?[4,4,4,5,5]:[4,4,4,4,5]
  let offset=0
  const limits=sizes.map((n,i)=>{
    const group=(zh?['食指','中指','无名指','小指','拇指']:['Index','Middle','Ring','Little','Thumb'])[i]
    const line=details.ranges.slice(offset,offset+n).map(([lo,hi],k)=>'J'+k+' ['+Math.ceil(lo)+', '+Math.floor(hi)+']').join('  ')
    offset+=n
    return group+'  '+line
  })
  return [header,goal(settings),
    t('请以 Skydive 操作当前标签页的仿真。只看截图，只用可见鼠标、键盘控件。保持当前任务、本体和反馈模式，禁止重置、调用代码、读取页面内部状态或使用开发者工具。',
      'As Skydive, use only screenshots and visible mouse and keyboard controls in this tab. Keep the current task, hand and feedback mode. Do not reset, run code, read internal state or use developer tools.'),
    ...controlText(settings,details),...(['tacdive','direct','workbench'].includes(settings.wrist)?[]:[t('整度输入范围','Whole-degree limits')+'\n'+limits.join('\n')]),
    t('每次动作后观察结果再调整。达到目标后点击「结束并验收」，只报告页面给出的得分、动作数和最终状态。若无法完成，请如实说明。',
      'Observe the result after each action and adjust. When the goal is met, click Finish. Report the displayed score, action count and final status. If you cannot complete the task, say so.')
  ].join('\n\n')
}
